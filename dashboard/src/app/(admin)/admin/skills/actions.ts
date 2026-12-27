'use server';

import { revalidatePath } from 'next/cache';
import { describeError } from '@/lib/api-response';
import { db, type Db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin, type Admin } from '@/lib/session';
import type { SkillCategory } from '@/lib/skill-categories';
import { categoriesSchema, publishSchema, revisionSchema, skillDraftSchema, versionIdSchema, type SkillDraftInput } from '@/schemas/skill.schema';
import { suggestionIdSchema } from '@/schemas/skill-suggestion.schema';
import { addSkill, deleteDraft, moveSkill, newVersion, publishDraft, retireVersion, saveDraft } from '@/services/skill.service';

/** What happened, in words; `id` is the version to open next. */
export type SkillActionResult = { ok: true; id?: string } | { ok: false; message: string };

/**
 * Each of these is a public endpoint of its own, so each checks the admin first (outside the try: its redirect and
 * 404 must get through) and reads its input as unknown.
 */
async function asAdmin(action: string, run: (accounts: Db, admin: Admin) => Promise<string | void>): Promise<SkillActionResult> {
  const admin = await requireAdmin();
  try {
    const id = await run(db(databaseUrl()), admin);
    revalidatePath('/admin', 'layout');
    return id ? { ok: true, id } : { ok: true };
  } catch (error) {
    return { ok: false, message: describeError(error, action).message };
  }
}

/** `suggestionId`: the accepted suggestion this skill is made from. */
export async function addSkillAction(input: SkillDraftInput, suggestionId?: string): Promise<SkillActionResult> {
  return asAdmin('Adding a skill', (accounts) => addSkill(accounts, skillDraftSchema.parse(input), suggestionIdSchema.optional().parse(suggestionId)));
}

export async function saveDraftAction(id: string, revision: string, input: SkillDraftInput): Promise<SkillActionResult> {
  return asAdmin('Saving a skill', (accounts) => saveDraft(accounts, versionIdSchema.parse(id), revisionSchema.parse(revision), skillDraftSchema.parse(input)));
}

export async function newVersionAction(fromId: string): Promise<SkillActionResult> {
  return asAdmin('Starting a new version', (accounts) => newVersion(accounts, versionIdSchema.parse(fromId)));
}

export async function publishAction(id: string, revision: string, checks: Record<string, boolean>): Promise<SkillActionResult> {
  return asAdmin('Publishing a skill', async (accounts, admin) => {
    const input = publishSchema.parse({ id, revision, checks });
    await publishDraft(accounts, input.id, input.revision, admin.userId);
  });
}

export async function retireAction(id: string): Promise<SkillActionResult> {
  return asAdmin('Retiring a skill', (accounts) => retireVersion(accounts, versionIdSchema.parse(id)));
}

export async function moveSkillAction(id: string, categories: SkillCategory[]): Promise<SkillActionResult> {
  return asAdmin('Moving a skill', (accounts) => moveSkill(accounts, versionIdSchema.parse(id), categoriesSchema.parse(categories)));
}

export async function deleteDraftAction(id: string, revision: string): Promise<SkillActionResult> {
  return asAdmin('Deleting a draft', (accounts) => deleteDraft(accounts, versionIdSchema.parse(id), revisionSchema.parse(revision)));
}
