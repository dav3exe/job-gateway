import type { LearnedNote } from '../generated/prisma/client.js';
import { secretFieldMessage } from '../lib/capture-rules.js';
import { AppError, notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { jaccard, wordSet } from '../lib/similarity.js';
import type { Caller } from '../middleware/api-key.js';
import type { RemoveNoteBody, SaveNoteBody, UpdateNoteBody } from '../schemas/note.schema.js';

/** Enough for how one person likes things done; every agent reads all of them on every run. */
export const MAX_NOTES = 50;
/** Two notes that share this much of their words say the same thing. */
const SAME_NOTE = 0.75;
/** How long the owner sees that an agent removed one. */
const SHOW_REMOVED_DAYS = 14;
const DAY_MS = 86_400_000;

export interface NoteDto {
  id: string;
  text: string;
  scope: string;
  /** kept | removed */
  status: string;
  createdBy: string;
  ownerSaid: string | null;
  agentName: string | null;
  /** What it said before an agent reworded it. */
  replacedText: string | null;
  removedSaid: string | null;
  removedBy: string | null;
  /** An agent wrote it and the owner has not seen it yet. */
  isNew: boolean;
  changedAt: string;
}

const toDto = (note: LearnedNote): NoteDto => ({
  id: note.id,
  text: note.text,
  scope: note.scope,
  status: note.status,
  createdBy: note.createdBy,
  ownerSaid: note.ownerSaid,
  agentName: note.agentName,
  replacedText: note.replacedText,
  removedSaid: note.removedSaid,
  removedBy: note.removedBy,
  isNew: note.createdBy === 'agent' && note.seenAt === null && note.status === 'kept',
  changedAt: note.changedAt.toISOString(),
});

const NEEDS_WORDS = "Send the owner's own words as ownerSaid. If it is your own idea, ask them in the chat first.";

/**
 * How the owner likes things done. An agent saves, rewords or removes a note only with the owner's words, and nothing
 * waits for approval on the dashboard; the owner sees those words beside each note, and can edit it or put it back.
 */
export class NoteService {
  /** One change at a time, so the limit and the check for a near copy hold. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly prisma: PrismaClient) {}

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private kept(): Promise<LearnedNote[]> {
    return this.prisma.learnedNote.findMany({ where: { status: 'kept' }, orderBy: [{ changedAt: 'desc' }, { id: 'desc' }] });
  }

  /** Newest first. For the owner, also the ones an agent removed lately. */
  async list(caller: Caller, now = new Date()): Promise<{ items: NoteDto[] }> {
    if (caller !== 'owner') return { items: (await this.kept()).map(toDto) };
    const rows = await this.prisma.learnedNote.findMany({
      where: { OR: [{ status: 'kept' }, { status: 'removed', removedSaid: { not: null }, changedAt: { gt: new Date(now.getTime() - SHOW_REMOVED_DAYS * DAY_MS) } }] },
      orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    });
    return { items: rows.map(toDto) };
  }

  /** What get_instructions carries: only what an agent needs to follow them, and the id to reword or remove one. */
  async forAgents(): Promise<{ id: string; text: string; scope: string }[]> {
    return (await this.kept()).map(({ id, text, scope }) => ({ id, text, scope }));
  }

  private check(text: string, others: LearnedNote[], byAgent = false): void {
    // A note may mention a password ("never type my password"), but never hold one.
    if (/\d/.test(text) && secretFieldMessage([{ label: text, value: '' }])) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Never put a password, card or bank number or ID number in a note.');
    }
    const words = wordSet(text);
    const plain = text.toLowerCase();
    const same = others.find((note) => note.text.toLowerCase() === plain || jaccard(words, wordSet(note.text)) >= SAME_NOTE);
    if (!same) return;
    throw new AppError(
      409,
      'CONFLICT',
      byAgent ? `There is already a note like this: "${same.text}". To change its words, send its id as replaces: ${same.id}.` : `You already have a note like this: “${same.text}” Edit that one instead.`,
    );
  }

  save(body: SaveNoteBody, caller: Caller, now = new Date()): Promise<NoteDto> {
    return this.inTurn(async () => {
      const byAgent = caller !== 'owner';
      if (byAgent && body.ownerSaid === undefined) throw new AppError(400, 'VALIDATION_ERROR', NEEDS_WORDS);
      const kept = await this.kept();
      const said = byAgent ? { createdBy: caller, ownerSaid: body.ownerSaid ?? null, agentName: body.agentName ?? null, seenAt: null } : { createdBy: caller, ownerSaid: null, agentName: null, seenAt: now };
      if (body.replaces !== undefined) {
        const old = kept.find((note) => note.id === body.replaces);
        if (!old) throw notFound('Note');
        this.check(body.text, kept.filter((note) => note.id !== old.id), byAgent);
        return toDto(await this.prisma.learnedNote.update({ where: { id: old.id }, data: { ...said, text: body.text, ...(body.scope ? { scope: body.scope } : {}), replacedText: byAgent ? old.text : null, changedAt: now } }));
      }
      this.check(body.text, kept, byAgent);
      if (kept.length >= MAX_NOTES) throw new AppError(409, 'CONFLICT', `There are already ${String(MAX_NOTES)} notes. Remove one first.`);
      return toDto(await this.prisma.learnedNote.create({ data: { ...said, text: body.text, scope: body.scope ?? 'everything', createdAt: now, changedAt: now } }));
    });
  }

  /** Owner only: new words or where it applies. The note then counts as the owner's. */
  update(id: string, body: UpdateNoteBody, now = new Date()): Promise<NoteDto> {
    return this.inTurn(async () => {
      const kept = await this.kept();
      const note = kept.find((item) => item.id === id);
      if (!note) throw notFound('Note');
      if (body.text !== undefined && body.text !== note.text) {
        this.check(body.text, kept.filter((item) => item.id !== id));
        return toDto(await this.prisma.learnedNote.update({ where: { id }, data: { text: body.text, ...(body.scope ? { scope: body.scope } : {}), createdBy: 'owner', ownerSaid: null, agentName: null, replacedText: null, seenAt: now, changedAt: now } }));
      }
      return toDto(await this.prisma.learnedNote.update({ where: { id }, data: { scope: body.scope ?? note.scope } }));
    });
  }

  remove(id: string, body: RemoveNoteBody, caller: Caller, now = new Date()): Promise<NoteDto> {
    return this.inTurn(async () => {
      const byAgent = caller !== 'owner';
      if (byAgent && body.ownerSaid === undefined) throw new AppError(400, 'VALIDATION_ERROR', NEEDS_WORDS);
      const note = await this.prisma.learnedNote.findUnique({ where: { id } });
      if (note?.status !== 'kept') throw notFound('Note');
      return toDto(
        await this.prisma.learnedNote.update({
          where: { id },
          data: { status: 'removed', changedAt: now, removedSaid: byAgent ? (body.ownerSaid ?? null) : null, removedBy: byAgent ? (body.agentName ?? 'Your agent') : null },
        }),
      );
    });
  }

  /** Owner only: puts a removed note back. */
  restore(id: string): Promise<NoteDto> {
    return this.inTurn(async () => {
      const note = await this.prisma.learnedNote.findUnique({ where: { id } });
      if (!note) throw notFound('Note');
      if (note.status === 'kept') return toDto(note);
      const kept = await this.kept();
      this.check(note.text, kept);
      if (kept.length >= MAX_NOTES) throw new AppError(409, 'CONFLICT', `There are already ${String(MAX_NOTES)} notes. Remove one first.`);
      return toDto(await this.prisma.learnedNote.update({ where: { id }, data: { status: 'kept', removedSaid: null, removedBy: null, seenAt: note.seenAt ?? new Date() } }));
    });
  }

  /** The owner has looked at the list: nothing in it is new any more. */
  async markSeen(): Promise<{ seen: number }> {
    const { count } = await this.prisma.learnedNote.updateMany({ where: { seenAt: null }, data: { seenAt: new Date() } });
    return { seen: count };
  }
}
