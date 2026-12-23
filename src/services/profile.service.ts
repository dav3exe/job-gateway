import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Logger } from 'pino';
import type { ProfileChange, ProfileDocument } from '../generated/prisma/client.js';
import { Prisma } from '../generated/prisma/client.js';
import { secretFieldMessage } from '../lib/capture-rules.js';
import { safeDocumentName, sniffDocument } from '../lib/document-type.js';
import { AppError, notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { Caller } from '../middleware/api-key.js';
import { EMPTY_PROFILE, PROFILE_FIELDS, profileDataSchema, type DocumentKind, type ProfileData, type ProfileField, type UpdateProfileBody } from '../schemas/profile.schema.js';

export const DOCUMENT_MAX_BYTES = 10 * 1_048_576;
const MAX_DOCUMENTS = 30;
const MAX_CHANGES = 100;
const ID = 'self';

/** What the profile still needs before the setup step is done. experience: a CV, or one past job. */
export type ProfileNeed = 'fullName' | 'email' | 'experience';

export interface ProfileDocumentDto {
  id: string;
  kind: string;
  fileName: string;
  bytes: number;
  isMain: boolean;
  addedBy: string;
  createdAt: string;
}

export interface ProfileDto {
  profile: ProfileData;
  documents: ProfileDocumentDto[];
  missing: ProfileNeed[];
  /** An agent filled something in from what it knew: the owner has to say once that it is correct. */
  needsCheck: boolean;
  /** Nothing missing and nothing to check. */
  done: boolean;
  /** Nobody has filled in anything yet. */
  empty: boolean;
}

export interface ProfileChangeDto {
  id: string;
  field: string;
  before: unknown;
  after: unknown;
  ownerSaid: string | null;
  agentName: string | null;
  at: string;
  undone: boolean;
}

const isFilled = (value: ProfileData[ProfileField]): boolean => (Array.isArray(value) ? value.length > 0 : value !== null);

const toDocumentDto = (row: ProfileDocument): ProfileDocumentDto => ({
  id: row.id, kind: row.kind, fileName: row.fileName, bytes: row.bytes, isMain: row.isMain, addedBy: row.addedBy, createdAt: row.createdAt.toISOString(),
});
const toChangeDto = (row: ProfileChange): ProfileChangeDto => ({
  id: row.id, field: row.field, before: row.before, after: row.after, ownerSaid: row.ownerSaid, agentName: row.agentName, at: row.at.toISOString(), undone: row.undoneAt !== null,
});

/** Labels that must never be kept, looked for wherever an agent or the owner names something. */
function checkNoSecrets(body: UpdateProfileBody): void {
  const named = [
    ...(body.links ?? []).map((link) => ({ label: link.label, value: link.url })),
    ...(body.certificates ?? []).map((item) => ({ label: item.name, value: item.details ?? '' })),
  ];
  const refused = secretFieldMessage(named);
  if (refused) throw new AppError(400, 'VALIDATION_ERROR', refused);
}

/**
 * The owner's profile: facts agents use to fill in applications. The owner may change anything. An agent may change
 * anything the owner asked for, in the owner's words, and until the profile is done it may also fill in empty fields
 * from what it knows; the owner then checks those once. Every change by an agent is kept and can be taken back.
 */
export class ProfileService {
  /** One change at a time: each one reads the profile and writes it back whole. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaClient,
    /** Holds one folder for each document. */
    private readonly dir: string,
    private readonly logger: Logger,
  ) {}

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async read(): Promise<{ data: ProfileData; needsCheck: boolean }> {
    const row = await this.prisma.ownerProfile.findUnique({ where: { id: ID } });
    if (!row) return { data: EMPTY_PROFILE, needsCheck: false };
    const stored = typeof row.data === 'object' && row.data !== null ? row.data : {};
    // Over the empty profile, so a field added in a later version is simply not filled in yet.
    return { data: profileDataSchema.parse(Object.assign({}, EMPTY_PROFILE, stored)), needsCheck: row.needsCheck };
  }

  async get(): Promise<ProfileDto> {
    const [{ data, needsCheck }, documents] = await Promise.all([this.read(), this.prisma.profileDocument.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })]);
    const missing: ProfileNeed[] = [
      ...(data.fullName ? [] : (['fullName'] as const)),
      ...(data.email ? [] : (['email'] as const)),
      ...(data.work.length > 0 || documents.some((document) => document.kind === 'cv') ? [] : (['experience'] as const)),
    ];
    return {
      profile: data,
      documents: documents.map(toDocumentDto),
      missing,
      needsCheck,
      done: missing.length === 0 && !needsCheck,
      empty: documents.length === 0 && !PROFILE_FIELDS.some((field) => isFilled(data[field])),
    };
  }

  update(body: UpdateProfileBody, caller: Caller): Promise<ProfileDto> {
    return this.inTurn(async () => {
      checkNoSecrets(body);
      const { data, needsCheck } = await this.read();
      const changed = PROFILE_FIELDS.filter((field) => body[field] !== undefined && !isDeepStrictEqual(body[field], data[field]));
      if (changed.length === 0) return this.get();
      const byAgent = caller !== 'owner';
      const guessed = byAgent && body.ownerSaid === undefined;
      if (guessed) {
        const { done } = await this.get();
        const taken = changed.filter((field) => isFilled(data[field]));
        if (done || taken.length > 0) {
          throw new AppError(
            409,
            'CONFLICT',
            done
              ? 'The profile is finished, so change it only when the owner asks: send their words as ownerSaid. If it is your own idea, ask them in the chat first.'
              : `Already filled in: ${taken.join(', ')}. Without ownerSaid you may only fill in empty fields. Ask the owner before changing these.`,
          );
        }
      }
      const next: ProfileData = { ...data, ...Object.fromEntries(changed.map((field) => [field, body[field]])) };
      const check = guessed || needsCheck;
      await this.prisma.$transaction([
        this.prisma.ownerProfile.upsert({ where: { id: ID }, create: { id: ID, data: next, needsCheck: check }, update: { data: next, needsCheck: check } }),
        ...(byAgent
          ? changed.map((field) =>
              this.prisma.profileChange.create({
                data: { field, before: data[field] ?? Prisma.JsonNull, after: next[field] ?? Prisma.JsonNull, ownerSaid: body.ownerSaid ?? null, agentName: body.agentName ?? null },
              }),
            )
          : []),
      ]);
      return this.get();
    });
  }

  /** The owner says it is correct: on the page, or in the chat with an agent, which passes on their words. */
  check(caller: Caller, ownerSaid: string | undefined): Promise<ProfileDto> {
    return this.inTurn(async () => {
      if (caller !== 'owner' && ownerSaid === undefined) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Ask the owner to look through the profile first, then send what they said as ownerSaid.');
      }
      await this.prisma.ownerProfile.updateMany({ where: { id: ID }, data: { needsCheck: false, checkedAt: new Date() } });
      return this.get();
    });
  }

  /** What agents changed, newest first. */
  async changes(): Promise<{ items: ProfileChangeDto[] }> {
    const rows = await this.prisma.profileChange.findMany({ orderBy: [{ at: 'desc' }, { id: 'desc' }], take: MAX_CHANGES });
    return { items: rows.map(toChangeDto) };
  }

  /** Puts back what a field was before an agent changed it, unless it has been changed again since. */
  undo(id: string): Promise<ProfileDto> {
    return this.inTurn(async () => {
      const change = await this.prisma.profileChange.findUnique({ where: { id } });
      if (!change) throw notFound('Change');
      if (change.undoneAt) return this.get();
      const field = PROFILE_FIELDS.find((name) => name === change.field);
      const { data } = await this.read();
      if (!field || !isDeepStrictEqual(data[field], change.after)) {
        throw new AppError(409, 'CONFLICT', 'This was changed again later. Undo the later change first, or edit it yourself.');
      }
      const next = profileDataSchema.parse({ ...data, [field]: change.before });
      await this.prisma.$transaction([
        this.prisma.ownerProfile.update({ where: { id: ID }, data: { data: next } }),
        this.prisma.profileChange.update({ where: { id }, data: { undoneAt: new Date() } }),
      ]);
      return this.get();
    });
  }

  addDocument(input: { kind: DocumentKind; fileName: string }, bytes: Buffer, caller: Caller): Promise<ProfileDto> {
    return this.inTurn(async () => {
      if (bytes.length === 0) throw new AppError(400, 'VALIDATION_ERROR', 'The file is empty.');
      if (bytes.length > DOCUMENT_MAX_BYTES) throw new AppError(413, 'VALIDATION_ERROR', 'The file is over 10 MB.');
      const type = sniffDocument(bytes);
      if (!type) throw new AppError(400, 'VALIDATION_ERROR', 'Choose a PDF or a Word file (.docx).');
      if ((await this.prisma.profileDocument.count()) >= MAX_DOCUMENTS) throw new AppError(409, 'CONFLICT', `You can keep up to ${String(MAX_DOCUMENTS)} documents. Remove one first.`);
      const id = randomUUID();
      const fileName = safeDocumentName(input.fileName, type);
      const folder = join(this.dir, id);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, fileName), bytes);
      try {
        // The first CV is the main one.
        const isMain = input.kind === 'cv' && (await this.prisma.profileDocument.count({ where: { isMain: true } })) === 0;
        await this.prisma.profileDocument.create({ data: { id, kind: input.kind, fileName, mimetype: type.mime, bytes: bytes.length, isMain, addedBy: caller } });
      } catch (error) {
        await this.removeFolder(id);
        throw error;
      }
      return this.get();
    });
  }

  makeMain(id: string): Promise<ProfileDto> {
    return this.inTurn(async () => {
      const document = await this.prisma.profileDocument.findUnique({ where: { id } });
      if (!document) throw notFound('Document');
      if (document.kind !== 'cv') throw new AppError(400, 'VALIDATION_ERROR', 'Only a CV can be the main CV.');
      await this.prisma.$transaction([
        this.prisma.profileDocument.updateMany({ where: { isMain: true }, data: { isMain: false } }),
        this.prisma.profileDocument.update({ where: { id }, data: { isMain: true } }),
      ]);
      return this.get();
    });
  }

  /** Owner only. When the main CV goes, the newest other CV takes its place. */
  removeDocument(id: string): Promise<ProfileDto> {
    return this.inTurn(async () => {
      const document = await this.prisma.profileDocument.findUnique({ where: { id } });
      if (!document) throw notFound('Document');
      await this.prisma.profileDocument.delete({ where: { id } });
      await this.removeFolder(id);
      if (document.isMain) {
        const next = await this.prisma.profileDocument.findFirst({ where: { kind: 'cv' }, orderBy: { createdAt: 'desc' } });
        if (next) await this.prisma.profileDocument.update({ where: { id: next.id }, data: { isMain: true } });
      }
      return this.get();
    });
  }

  /** Where a document is on this computer, for an agent to attach it to a form. */
  async documentPath(id: string): Promise<ProfileDocumentDto & { path: string }> {
    const document = await this.prisma.profileDocument.findUnique({ where: { id } });
    if (!document) throw notFound('Document');
    return { ...toDocumentDto(document), path: join(this.dir, document.id, document.fileName) };
  }

  private async removeFolder(id: string): Promise<void> {
    await rm(join(this.dir, id), { recursive: true, force: true }).catch((error: unknown) => {
      this.logger.warn({ err: error }, 'Could not remove a profile document');
    });
  }
}
