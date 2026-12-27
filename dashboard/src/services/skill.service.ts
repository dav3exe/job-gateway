import type { Prisma, SkillVersion } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { isUniqueViolation, type Db } from '@/lib/db';
import { skillHash } from '@/lib/skill-hash';
import { publishBlockers, readHead, SKILL_LICENCES, type SkillFile } from '@/lib/skill-rules';
import { MAIN_FILE } from '@/shared/skill-rules';
import { categoriesOf, type SkillCategory } from '@/lib/skill-categories';
import type { PublishedSkill, SkillDraftInput, SkillPackage } from '@/schemas/skill.schema';
import { linkToSkill, markAdded } from './skill-suggestion.service';

/**
 * The skill catalogue (docs/plans/skills-and-admin.md, S1). Admins write drafts and publish them once vetted; owners
 * only ever get published versions. Callers check who is asking (requireAdmin, requireAccount).
 */

export type SkillStatus = 'draft' | 'published' | 'retired';

const CHANGED = 'This draft was changed or published since you opened it. Reload the page and read it again.';
const notFound = () => new ApiError(404, 'NOT_FOUND', 'That skill is not here any more.');

/** The form's fields as they are stored. A skill the team wrote has no source, whatever was typed before. */
function draftData(input: SkillDraftInput) {
  const copied = input.origin === 'copied';
  const orNull = (value: string) => (copied && value ? value : null);
  return {
    name: input.name,
    summary: input.summary,
    whatItDoes: input.whatItDoes,
    files: input.files satisfies Prisma.InputJsonValue,
    contentHash: skillHash(input.files),
    sourceUrl: orNull(input.sourceUrl),
    sourceRef: orNull(input.sourceRef),
    author: orNull(input.author),
    licence: input.licence === 'none' ? null : orNull(input.licence === 'other' ? input.otherLicence : input.licence),
    changes: orNull(input.changes),
    permissionNote: orNull(input.permissionNote),
  };
}

/** The chosen categories as they are stored: known ones, once each. */
const categoryIds = (chosen: readonly string[]) => categoriesOf(chosen).map((category) => category.id);

/** The slug in SKILL.md; the schema already refused files without one. */
function slugOf(input: SkillDraftInput): string {
  const head = readHead(input.files.find((file) => file.path === MAIN_FILE)?.text ?? '');
  if ('problem' in head) throw new ApiError(400, 'VALIDATION_ERROR', head.problem);
  return head.slug;
}

export const filesOf = (version: Pick<SkillVersion, 'files'>): SkillFile[] => version.files as unknown as SkillFile[];

/** Adds a new skill as a draft, for the accepted suggestion it came from if any (S3); returns the draft's id. */
export async function addSkill(db: Db, input: SkillDraftInput, suggestionId?: string): Promise<string> {
  const slug = slugOf(input);
  const taken = new ApiError(409, 'CONFLICT', `There is already a skill called ${slug}. Change the name: line in SKILL.md, or make a new version of that skill.`);
  if (await db.skill.findUnique({ where: { slug }, select: { id: true } })) throw taken;
  try {
    return await db.$transaction(async (tx) => {
      const skill = await tx.skill.create({ data: { slug, categories: categoryIds(input.categories), versions: { create: { version: 1, ...draftData(input) } } }, select: { id: true, versions: { select: { id: true } } } });
      if (suggestionId) await linkToSkill(tx, suggestionId, skill.id);
      return skill.versions[0]!.id;
    });
  } catch (error) {
    throw isUniqueViolation(error) ? taken : error;
  }
}

/** Saves a draft, unless someone changed or published it since this admin opened it. */
export async function saveDraft(db: Db, id: string, revision: string, input: SkillDraftInput): Promise<void> {
  const current = await db.skillVersion.findUnique({ where: { id }, select: { skillId: true, skill: { select: { slug: true } } } });
  if (!current) throw notFound();
  if (slugOf(input) !== current.skill.slug) {
    throw new ApiError(400, 'VALIDATION_ERROR', `Keep "name: ${current.skill.slug}" in SKILL.md. Agents know the skill by it, so it cannot change.`);
  }
  await db.$transaction(async (tx) => {
    const { count } = await tx.skillVersion.updateMany({ where: { id, status: 'draft', updatedAt: new Date(revision) }, data: draftData(input) });
    if (count === 0) throw new ApiError(409, 'CONFLICT', CHANGED);
    // Owners see a published skill's categories now, so only moveSkill changes those.
    await tx.skill.updateMany({ where: { id: current.skillId, versions: { none: { status: 'published' } } }, data: { categories: categoryIds(input.categories) } });
  });
}

/** Changes the categories a skill is in, for owners at once: its files do not change, so it needs no new version. */
export async function moveSkill(db: Db, versionId: string, categories: readonly SkillCategory[]): Promise<void> {
  const { count } = await db.skill.updateMany({ where: { versions: { some: { id: versionId } } }, data: { categories: categoryIds(categories) } });
  if (count === 0) throw notFound();
}

/** The draft that will replace this skill's current version: the open one, or a new copy of this version. */
export async function newVersion(db: Db, fromId: string): Promise<string> {
  const from = await db.skillVersion.findUnique({ where: { id: fromId } });
  if (!from) throw notFound();
  const openDraft = () => db.skillVersion.findFirst({ where: { skillId: from.skillId, status: 'draft' }, select: { id: true } });
  const open = await openDraft();
  if (open) return open.id;
  const last = await db.skillVersion.aggregate({ where: { skillId: from.skillId }, _max: { version: true } });
  const { skillId, name, summary, whatItDoes, contentHash, sourceUrl, sourceRef, author, licence, changes, permissionNote } = from;
  try {
    const draft = await db.skillVersion.create({
      data: {
        skillId, name, summary, whatItDoes, contentHash, sourceUrl, sourceRef, author, licence, changes, permissionNote,
        files: filesOf(from) as unknown as Prisma.InputJsonValue,
        version: (last._max.version ?? 0) + 1,
      },
      select: { id: true },
    });
    return draft.id;
  } catch (error) {
    // Another admin started the next version at the same moment.
    if (isUniqueViolation(error)) throw new ApiError(409, 'CONFLICT', 'Someone else just started a new version. Reload the page to open it.');
    throw error;
  }
}

/** Publishes the exact draft this admin vetted; the version it replaces is retired in the same step. */
export async function publishDraft(db: Db, id: string, revision: string, adminId: string, now = new Date()): Promise<void> {
  const draft = await db.skillVersion.findUnique({ where: { id }, include: { skill: { select: { categories: true } } } });
  if (!draft) throw notFound();
  const blocker = publishBlockers({ ...draft, categories: draft.skill.categories }, filesOf(draft))[0];
  if (blocker) throw new ApiError(400, 'NOT_READY', blocker);
  await db.$transaction(async (tx) => {
    await tx.skillVersion.updateMany({ where: { skillId: draft.skillId, status: 'published' }, data: { status: 'retired' } });
    const { count } = await tx.skillVersion.updateMany({
      where: { id, status: 'draft', updatedAt: new Date(revision) },
      data: { status: 'published', vettedBy: adminId, vettedAt: now },
    });
    // Undoes the retirement above as well.
    if (count === 0) throw new ApiError(409, 'CONFLICT', CHANGED);
    await markAdded(tx, draft.skillId);
  });
}

/** Takes a published version off the Agent page. */
export async function retireVersion(db: Db, id: string): Promise<void> {
  const { count } = await db.skillVersion.updateMany({ where: { id, status: 'published' }, data: { status: 'retired' } });
  if (count === 0) throw new ApiError(409, 'CONFLICT', 'That version is not published any more. Reload the page.');
}

/** Deletes a draft, and the skill with it when it never had another version. Vetted versions are always kept. */
export async function deleteDraft(db: Db, id: string, revision: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const draft = await tx.skillVersion.findUnique({ where: { id }, select: { skillId: true } });
    if (!draft) throw notFound();
    const { count } = await tx.skillVersion.deleteMany({ where: { id, status: 'draft', updatedAt: new Date(revision) } });
    if (count === 0) throw new ApiError(409, 'CONFLICT', CHANGED);
    await tx.skill.deleteMany({ where: { id: draft.skillId, versions: { none: {} } } });
  });
}

export interface SkillListItem {
  slug: string;
  /** The version to open, newest first: what each is, in words. */
  versions: { id: string; version: number; status: SkillStatus; name: string; summary: string; updatedAt: string }[];
}

/** Every skill for the admin page, by slug, each with its versions newest first. */
export async function listSkills(db: Db): Promise<SkillListItem[]> {
  const skills = await db.skill.findMany({
    orderBy: { slug: 'asc' },
    select: {
      slug: true,
      versions: { orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, name: true, summary: true, updatedAt: true } },
    },
  });
  return skills.map((skill) => ({
    slug: skill.slug,
    versions: skill.versions.map((version) => ({ ...version, status: version.status as SkillStatus, updatedAt: version.updatedAt.toISOString() })),
  }));
}

/** One version in full for an admin, with the skill's other versions and who vetted it; null when there is none. */
export async function getVersion(db: Db, id: string) {
  const version = await db.skillVersion.findUnique({
    where: { id },
    include: { skill: { select: { slug: true, categories: true, versions: { orderBy: { version: 'desc' }, select: { id: true, version: true, status: true } } } } },
  });
  if (!version) return null;
  const vetter = version.vettedBy ? await db.user.findUnique({ where: { id: version.vettedBy }, select: { email: true } }) : null;
  const { skill, ...rest } = version;
  return {
    ...rest,
    status: version.status as SkillStatus,
    files: filesOf(version),
    slug: skill.slug,
    categories: skill.categories,
    versions: skill.versions.map((item) => ({ ...item, status: item.status as SkillStatus })),
    revision: version.updatedAt.toISOString(),
    vettedByEmail: vetter?.email ?? null,
  };
}

export type SkillVersionView = NonNullable<Awaited<ReturnType<typeof getVersion>>>;

/** A stored version as the form's starting values. */
export function toDraftInput(version: SkillVersionView): SkillDraftInput {
  const known = SKILL_LICENCES.find((licence) => licence.id === version.licence)?.id;
  return {
    name: version.name,
    summary: version.summary,
    whatItDoes: version.whatItDoes,
    categories: version.categories.length > 0 ? categoryIds(version.categories) : ['none'],
    files: version.files,
    origin: version.sourceUrl ? 'copied' : 'team',
    sourceUrl: version.sourceUrl ?? '',
    sourceRef: version.sourceRef ?? '',
    author: version.author ?? '',
    licence: known ?? (version.licence ? 'other' : 'none'),
    otherLicence: known ? '' : (version.licence ?? ''),
    changes: version.changes ?? '',
    permissionNote: version.permissionNote ?? '',
  };
}

/** What owners see: published versions only, with the credit but none of the admins' own notes. */
export async function publishedSkills(db: Db): Promise<PublishedSkill[]> {
  const versions = await db.skillVersion.findMany({
    where: { status: 'published' },
    orderBy: { name: 'asc' },
    select: { name: true, summary: true, whatItDoes: true, version: true, author: true, licence: true, sourceUrl: true, skill: { select: { slug: true, categories: true } } },
  });
  return versions.map(({ skill, author, licence, sourceUrl, ...version }) => ({
    slug: skill.slug,
    categories: skill.categories,
    ...version,
    credit: sourceUrl && author ? { author, licence, sourceUrl } : null,
  }));
}

/**
 * One published skill with its files and fingerprint, for an owner to offer to their own gateway (S2). Only the
 * published version, never a draft or a retired one; the gateway checks the files against contentHash again.
 */
export async function publishedSkillPackage(db: Db, slug: string): Promise<SkillPackage> {
  const version = await db.skillVersion.findFirst({
    where: { status: 'published', skill: { slug } },
    select: { version: true, name: true, whatItDoes: true, files: true, contentHash: true },
  });
  if (!version) throw notFound();
  return { slug, version: version.version, name: version.name, whatItDoes: version.whatItDoes, files: filesOf(version), contentHash: version.contentHash };
}
