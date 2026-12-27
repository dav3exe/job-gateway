import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, signSession, type SessionSubject } from '@/lib/session-token';
import { SKILL_CHECKS } from '@/lib/skill-rules';
import type { SkillDraftInput } from '@/schemas/skill.schema';
import type { MySuggestion } from '@/schemas/skill-suggestion.schema';
import { signInWithGoogle } from '@/services/account.service';
import { getVersion } from '@/services/skill.service';
import { countSuggestions, listSuggestions, suggestionToAdd } from '@/services/skill-suggestion.service';
import { createTestDb, type TestDb } from './helpers/test-db';

const SECRET = 'a-test-session-secret-of-more-than-32-characters';
const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, db: undefined as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === SESSION_COOKIE && request.cookie ? { name, value: request.cookie } : undefined) }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => request.db }));

const skillActions = await import('@/app/(admin)/admin/skills/actions');
const actions = await import('@/app/(admin)/admin/suggestions/actions');
const route = await import('@/app/api/skill-suggestions/route');

let test: TestDb;

beforeAll(async () => {
  test = await createTestDb();
  request.db = test.db;
});
afterAll(async () => {
  await test.close();
});
beforeEach(async () => {
  await test.reset();
  request.cookie = undefined;
  vi.stubEnv('SESSION_SECRET', SECRET);
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused.example/test');
  vi.stubEnv('ADMIN_EMAILS', 'admin@example.com');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const signInAs = async (subject: SessionSubject) => {
  request.cookie = await signSession(SECRET, subject);
};
async function signIn(name: string): Promise<string> {
  const email = `${name}@example.com`;
  const { userId } = await signInWithGoogle(test.db, { sub: `google-${email}`, email });
  await signInAs(`user:${userId}`);
  return userId;
}

const LINK = 'https://example.com/skills/cover';
const send = async (over: Record<string, unknown> = {}) => {
  const response = await route.POST(new Request('http://localhost/api/skill-suggestions', { method: 'POST', body: JSON.stringify({ name: 'Cover letter', sourceUrl: LINK, reason: 'Shorter letters.', ...over }) }));
  return { status: response.status, body: (await response.json()) as { data: MySuggestion; message: string } };
};
const suggest = async (over: Record<string, unknown> = {}) => {
  const { status, body } = await send(over);
  expect(status, body.message).toBe(201);
  return body.data.id;
};
const mine = async () => ((await (await route.GET()).json()) as { data: { items: MySuggestion[] } }).data.items;

const draft = (over: Partial<SkillDraftInput> = {}): SkillDraftInput => ({
  name: 'Cover letter', summary: 'Writes a short letter.', whatItDoes: 'Your agent writes a letter.', categories: ['applications'], origin: 'copied', sourceUrl: LINK, sourceRef: 'a1b2c3d', author: 'Ada Example', licence: 'MIT',
  otherLicence: '', changes: 'Removed an advert.', permissionNote: '',
  files: [{ path: 'SKILL.md', text: '---\nname: cover-letter\ndescription: Use for a cover letter.\n---\n\nWrite it.\n' }, { path: 'LICENSE', text: 'MIT License. Copyright Ada Example.' }],
  ...over,
});
async function addDraft(suggestionId?: string): Promise<string> {
  const result = await skillActions.addSkillAction(draft(), suggestionId);
  if (!result.ok || !result.id) throw new Error(result.ok ? 'no id' : result.message);
  return result.id;
}
const publish = async (id: string) => {
  const revision = (await getVersion(test.db, id))!.revision;
  expect(await skillActions.publishAction(id, revision, Object.fromEntries(SKILL_CHECKS.map((check) => [check.key, true])))).toEqual({ ok: true });
};

describe('suggesting a skill', () => {
  it('keeps it for the person who sent it, and nobody else sees it there', async () => {
    await signIn('ada');
    const id = await suggest();
    expect(await mine()).toMatchObject([{ id, name: 'Cover letter', sourceUrl: LINK, status: 'new', note: null, skillName: null }]);

    await signIn('ben');
    expect(await mine()).toEqual([]);
  });

  it('refuses the same link from one person in any spelling, and takes it from another', async () => {
    await signIn('ada');
    await suggest();
    for (const sourceUrl of [LINK, `${LINK}/`, 'https://www.EXAMPLE.com/skills/cover?utm_source=x#top']) {
      expect(await send({ sourceUrl })).toMatchObject({ status: 409, body: { message: expect.stringContaining('already suggested') } });
    }
    await signIn('ben');
    await suggest();
    expect(await test.rows('skill_suggestions')).toBe(2);
  });

  it('takes five in 24 hours, also when they come at once', async () => {
    await signIn('ada');
    const results = await Promise.all(Array.from({ length: 7 }, (_, index) => send({ sourceUrl: `${LINK}/${String(index)}` })));
    expect(results.map((result) => result.status).sort()).toEqual([201, 201, 201, 201, 201, 429, 429]);

    await test.db.skillSuggestion.updateMany({ data: { createdAt: new Date(Date.now() - 25 * 60 * 60_000) } });
    expect((await send({ sourceUrl: `${LINK}/next-day` })).status).toBe(201);
  });

  it('takes no more while 20 wait for an answer, and takes one again once the team answers', async () => {
    const userId = await signIn('ada');
    const old = new Date(Date.now() - 3 * 24 * 60 * 60_000);
    await test.db.skillSuggestion.createMany({
      data: Array.from({ length: 20 }, (_, index) => ({ userId, name: `Skill ${String(index)}`, sourceUrl: `${LINK}/waiting-${String(index)}`, reason: 'Useful.', createdAt: old })),
    });

    const refused = await send({ sourceUrl: `${LINK}/one-more` });
    expect([refused.status, refused.body.message]).toEqual([429, "You have 20 suggestions waiting for our team. You can send more once we've answered some."]);

    const first = await test.db.skillSuggestion.findFirstOrThrow({ where: { userId }, select: { id: true } });
    await test.db.skillSuggestion.update({ where: { id: first.id }, data: { status: 'declined' } });
    expect((await send({ sourceUrl: `${LINK}/one-more` })).status).toBe(201);
  });

  it('checks every field, and takes https links only', async () => {
    await signIn('ada');
    const bad = [
      { name: ' ' }, { name: 'x'.repeat(81) }, { name: 'two\nlines' }, { reason: '' }, { reason: 'x'.repeat(501) }, { sourceUrl: '' }, { sourceUrl: 'http://example.com/a' },
      { sourceUrl: 'javascript:alert(1)' }, { sourceUrl: 'https://me:secret@example.com/a' }, { sourceUrl: 'https://localhost/a' }, { sourceUrl: `https://example.com/${'é'.repeat(700)}` }, { sourceUrl: 5 },
    ];
    for (const over of bad) expect((await send(over)).status, JSON.stringify(over).slice(0, 60)).toBe(400);
    expect(await test.rows('skill_suggestions')).toBe(0);
  });

  it('ignores a status or owner that the browser sends', async () => {
    await signIn('ada');
    await suggest({ status: 'added', userId: '00000000-0000-4000-8000-000000000001', adminNote: 'Mine.' });
    expect(await mine()).toMatchObject([{ status: 'new', note: null }]);
  });

  it('needs an account, and does not exist in password mode', async () => {
    expect([(await route.GET()).status, (await send()).status]).toEqual([401, 401]);
    vi.stubEnv('AUTH_MODE', 'password');
    await signInAs('owner');
    expect([(await route.GET()).status, (await send()).status]).toEqual([404, 404]);
  });

  it('goes with the account', async () => {
    const userId = await signIn('ada');
    await suggest();
    await test.db.user.delete({ where: { id: userId } });
    expect(await test.rows('skill_suggestions')).toBe(0);
  });
});

describe('answering', () => {
  it('refuses a member and a signed-out visitor, and changes nothing', async () => {
    await signIn('ada');
    const id = await suggest();
    const calls = [() => actions.acceptSuggestionAction(id), () => actions.declineSuggestionAction(id, 'No.')];
    expect(calls).toHaveLength(Object.keys(actions).length);
    for (const call of calls) await expect(call()).rejects.toThrow('not found');
    request.cookie = undefined;
    for (const call of calls) await expect(call()).rejects.toThrow('redirect /login');
    expect(await countSuggestions(test.db)).toEqual({ new: 1, accepted: 0, added: 0, declined: 0 });
  });

  it('declines with a reason, which the person reads', async () => {
    await signIn('ada');
    const id = await suggest();
    await signIn('admin');
    expect(await actions.declineSuggestionAction(id, '  ')).toMatchObject({ ok: false });
    expect((await actions.declineSuggestionAction(id, 'It has no licence.')).ok).toBe(true);
    // Another admin with the old page open.
    expect(await actions.acceptSuggestionAction(id)).toMatchObject({ ok: false, message: expect.stringContaining('already answered') });

    await signIn('ada');
    expect(await mine()).toMatchObject([{ status: 'declined', note: 'It has no licence.' }]);
  });

  it('is accepted until its skill is published, for everyone who sent that link', async () => {
    await signIn('ada');
    const ada = await suggest();
    await signIn('ben');
    const ben = await suggest({ name: 'Letters' });
    await signIn('cara');
    const late = await suggest();

    await signIn('admin');
    expect(await suggestionToAdd(test.db, ada)).toBeNull();
    expect(await actions.acceptSuggestionAction(ada)).toEqual({ ok: true, toAdd: true });
    expect(await actions.acceptSuggestionAction(ben)).toEqual({ ok: true, toAdd: true });
    expect(await suggestionToAdd(test.db, ada)).toMatchObject({ name: 'Cover letter', sourceUrl: LINK });
    const version = await addDraft(ada);
    expect(await suggestionToAdd(test.db, ben)).toBeNull();
    expect((await listSuggestions(test.db, 'accepted')).items.map((item) => item.versionId)).toEqual([version, version]);

    await publish(version);
    expect(await countSuggestions(test.db)).toEqual({ new: 1, accepted: 0, added: 2, declined: 0 });
    // The skill is there already, so nothing is left to add.
    expect(await actions.acceptSuggestionAction(late)).toEqual({ ok: true, toAdd: false });

    await signIn('cara');
    expect(await mine()).toMatchObject([{ status: 'added', skillName: 'Cover letter' }]);
  });

  it('goes back to accepted when its draft is deleted, and can still be declined', async () => {
    await signIn('ada');
    const id = await suggest();
    await signIn('admin');
    await actions.acceptSuggestionAction(id);
    const version = await addDraft(id);
    expect(await skillActions.deleteDraftAction(version, (await getVersion(test.db, version))!.revision)).toEqual({ ok: true });
    expect(await suggestionToAdd(test.db, id)).toMatchObject({ id });
    expect((await actions.declineSuggestionAction(id, 'We found a better one.')).ok).toBe(true);
  });

  it('never shows an owner a draft’s name', async () => {
    await signIn('ada');
    const id = await suggest();
    await signIn('admin');
    await actions.acceptSuggestionAction(id);
    await addDraft(id);
    await signIn('ada');
    expect(await mine()).toMatchObject([{ status: 'accepted', skillName: null }]);
  });

  it('tells admins who suggested it, by their sign-in email', async () => {
    await signIn('ada');
    await suggest();
    expect((await listSuggestions(test.db, 'new')).items.map((item) => item.suggestedBy)).toEqual(['ada@example.com']);
  });

  it('lists a state newest first, page by page', async () => {
    const userId = await signIn('ada');
    const at = new Date('2026-12-18T10:00:00Z');
    await test.db.skillSuggestion.createMany({ data: Array.from({ length: 5 }, (_, index) => ({ userId, name: `S${String(index)}`, sourceUrl: `${LINK}/${String(index)}`, reason: 'r', createdAt: new Date(at.getTime() + Math.floor(index / 2) * 1000) })) });
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listSuggestions(test.db, 'new', cursor, 2);
      seen.push(...page.items.map((item) => item.name));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(seen[0]).toBe('S4');
  });
});
