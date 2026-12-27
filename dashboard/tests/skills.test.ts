import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { skillHash } from '@/lib/skill-hash';
import { toggleCategory, type SkillCategory } from '@/lib/skill-categories';
import { publishBlockers, readHead, SKILL_CHECKS } from '@/lib/skill-rules';
import { pathProblem, textProblem } from '@/shared/skill-rules';
import { SESSION_COOKIE, signSession, type SessionSubject } from '@/lib/session-token';
import { skillDraftSchema, type SkillDraftInput } from '@/schemas/skill.schema';
import { signInWithGoogle } from '@/services/account.service';
import { getVersion, listSkills, publishedSkills, toDraftInput } from '@/services/skill.service';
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

const actions = await import('@/app/(admin)/admin/skills/actions');
const { GET } = await import('@/app/api/skills/route');
const skillRoute = await import('@/app/api/skills/[slug]/route');
const getSkill = (slug: string) => skillRoute.GET(new Request(`http://localhost/api/skills/${slug}`), { params: Promise.resolve({ slug }) });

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
async function signIn(email: string): Promise<string> {
  const { userId } = await signInWithGoogle(test.db, { sub: `google-${email}`, email });
  await signInAs(`user:${userId}`);
  return userId;
}

const main = (slug = 'cover-letter', body = 'Write a short cover letter.') => ({ path: 'SKILL.md', text: `---\nname: ${slug}\ndescription: Use when writing a cover letter.\n---\n\n${body}\n` });
const team = (over: Partial<SkillDraftInput> = {}): SkillDraftInput => ({
  name: 'Cover letter', summary: 'Writes a short cover letter.', whatItDoes: 'Your agent writes a letter from your own facts.', categories: ['applications'], files: [main()], origin: 'team',
  sourceUrl: '', sourceRef: '', author: '', licence: 'none', otherLicence: '', changes: '', permissionNote: '', ...over,
});
const licenceFile = { path: 'LICENSE', text: 'MIT License. Copyright Ada Example.' };
const copied = (over: Partial<SkillDraftInput> = {}): SkillDraftInput =>
  team({ origin: 'copied', sourceUrl: 'https://example.com/skills/cover', sourceRef: 'a1b2c3d', author: 'Ada Example', licence: 'MIT', changes: 'Removed an advert.', files: [main(), licenceFile], ...over });

const ALL_TICKED = Object.fromEntries(SKILL_CHECKS.map((check) => [check.key, true]));

async function add(input: SkillDraftInput): Promise<string> {
  const result = await actions.addSkillAction(input);
  if (!result.ok || !result.id) throw new Error(result.ok ? 'no id' : result.message);
  return result.id;
}
const view = async (id: string) => (await getVersion(test.db, id))!;
const publish = async (id: string, checks: Record<string, boolean> = ALL_TICKED) => actions.publishAction(id, (await view(id)).revision, checks);
const shown = async () => (await publishedSkills(test.db)).map((skill) => `${skill.slug} ${String(skill.version)}`);

describe('who may do what', () => {
  it('refuses every admin action to a member and to a signed-out visitor, and changes nothing', async () => {
    await signIn('admin@example.com');
    const id = await add(team());
    const { revision } = await view(id);
    const calls = [
      () => actions.addSkillAction(team({ files: [main('other')] })),
      () => actions.saveDraftAction(id, revision, team({ name: 'Changed' })),
      () => actions.newVersionAction(id),
      () => actions.publishAction(id, revision, ALL_TICKED),
      () => actions.retireAction(id),
      () => actions.deleteDraftAction(id, revision),
      () => actions.moveSkillAction(id, ['writing']),
    ];
    expect(calls).toHaveLength(Object.keys(actions).length);

    await signIn('member@example.com');
    for (const call of calls) await expect(call()).rejects.toThrow('not found');
    request.cookie = undefined;
    for (const call of calls) await expect(call()).rejects.toThrow('redirect /login');

    expect(await view(id)).toMatchObject({ status: 'draft', name: 'Cover letter', revision });
    expect(await test.rows('skills')).toBe(1);
  });

  it('shows owners published skills only, without the notes meant for admins', async () => {
    const adminId = await signIn('admin@example.com');
    await add(team({ files: [main('still-a-draft')] }));
    const retired = await add(team({ files: [main('retired-one')] }));
    await publish(retired);
    await actions.retireAction(retired);
    expect((await publish(await add(copied({ permissionNote: 'Ada said yes by email.' })))).ok).toBe(true);
    expect((await publish(await add(team({ name: 'Follow up', files: [main('follow-up')] })))).ok).toBe(true);

    await signIn('member@example.com');
    const response = await GET();
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(body)).toEqual({
      data: [
        {
          slug: 'cover-letter', name: 'Cover letter', summary: 'Writes a short cover letter.', whatItDoes: 'Your agent writes a letter from your own facts.', categories: ['applications'], version: 1,
          credit: { author: 'Ada Example', licence: 'MIT', sourceUrl: 'https://example.com/skills/cover' },
        },
        { slug: 'follow-up', name: 'Follow up', summary: 'Writes a short cover letter.', whatItDoes: 'Your agent writes a letter from your own facts.', categories: ['applications'], version: 1, credit: null },
      ],
    });
    for (const secret of [adminId, 'admin@example.com', 'Ada said yes', 'Removed an advert']) expect(body).not.toContain(secret);
  });

  it('asks a signed-out visitor to sign in, and has no skills in password mode', async () => {
    expect((await GET()).status).toBe(401);
    vi.stubEnv('AUTH_MODE', 'password');
    await signInAs('owner');
    expect((await GET()).status).toBe(404);
  });
});

it('chooses up to three categories, or none of them', () => {
  expect(toggleCategory(['none'], 'pay')).toEqual(['pay']);
  expect(toggleCategory(['pay', 'cvs'], 'pay')).toEqual(['cvs']);
  expect(toggleCategory(['pay', 'cvs', 'coding'], 'writing')).toEqual(['pay', 'cvs', 'coding']);
  expect(toggleCategory(['pay', 'cvs'], 'none')).toEqual(['none']);
});

describe('publishing', () => {
  beforeEach(async () => {
    await signIn('admin@example.com');
  });

  it('keeps a skill with no category a draft, and moves a published one at once, in up to three categories', async () => {
    const id = await add(team({ categories: ['none'] }));
    expect(await publish(id)).toMatchObject({ ok: false, message: expect.stringContaining('Choose a category') as string });
    await actions.saveDraftAction(id, (await view(id)).revision, team({ categories: ['writing'] }));
    expect((await publish(id)).ok).toBe(true);
    const categories = async () => (await publishedSkills(test.db))[0]?.categories;
    expect(await categories()).toEqual(['writing']);

    // A draft of the next version cannot move what owners see now.
    const next = await actions.newVersionAction(id);
    if (!next.ok || !next.id) throw new Error('no next version');
    await actions.saveDraftAction(next.id, (await view(next.id)).revision, team({ categories: ['pay'] }));
    expect(await categories()).toEqual(['writing']);
    expect((await actions.moveSkillAction(id, ['pay', 'writing', 'pay'])).ok).toBe(true);
    expect(await categories()).toEqual(['writing', 'pay']);
    for (const refused of [[], ['writing', 'pay', 'cvs', 'coding']] as SkillCategory[][]) expect((await actions.moveSkillAction(id, refused)).ok).toBe(false);
    expect(await categories()).toEqual(['writing', 'pay']);
  });

  it('needs every check ticked, and records who vetted it and when', async () => {
    const id = await add(team());
    for (const check of SKILL_CHECKS) {
      expect(await publish(id, { ...ALL_TICKED, [check.key]: false })).toMatchObject({ ok: false, message: 'Tick every check first.' });
    }
    expect((await publish(id, {})).ok).toBe(false);
    expect(await shown()).toEqual([]);

    expect(await publish(id)).toEqual({ ok: true });
    const published = await view(id);
    expect(published).toMatchObject({ status: 'published', vettedByEmail: 'admin@example.com' });
    expect(published.vettedAt).toBeInstanceOf(Date);
  });

  it('refuses a draft that changed after the admin read it', async () => {
    const id = await add(team());
    const { revision } = await view(id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await actions.saveDraftAction(id, revision, team({ files: [main('cover-letter', 'Something else entirely.')] }))).ok).toBe(true);

    expect(await actions.publishAction(id, revision, ALL_TICKED)).toMatchObject({ ok: false });
    expect(await actions.saveDraftAction(id, revision, team())).toMatchObject({ ok: false });
    expect(await actions.deleteDraftAction(id, revision)).toMatchObject({ ok: false });
    expect(await shown()).toEqual([]);
    expect((await publish(id)).ok).toBe(true);
  });

  it('holds a copied skill to the licence rule', async () => {
    const refused = async (over: Partial<SkillDraftInput>, slug: string) => {
      const files = (over.files ?? [main(), licenceFile]).map((file) => (file.path === 'SKILL.md' ? main(slug) : file));
      const result = await publish(await add(copied({ ...over, files })));
      return result.ok ? null : result.message;
    };
    expect(await refused({ licence: 'none' }, 'no-licence')).toContain('all rights are reserved');
    expect(await refused({ licence: 'other', otherLicence: 'CC-BY-ND-4.0' }, 'no-changes')).toContain('CC-BY-ND-4.0');
    expect(await refused({ files: [main()] }, 'no-notice')).toContain('LICENSE file');
    expect(await refused({ sourceRef: '' }, 'no-ref')).toContain('exact version');
    expect(await refused({ author: '' }, 'no-author')).toContain('who wrote');
    expect(await refused({ changes: '' }, 'no-changes-said')).toContain('what we changed');
    expect(await shown()).toEqual([]);

    expect(await refused({}, 'mit')).toBeNull();
    expect(await refused({ licence: 'CC0-1.0', files: [main()] }, 'cc-zero')).toBeNull();
    expect(await refused({ licence: 'none', permissionNote: 'Ada agreed by email on 3 Dec.', files: [main()] }, 'allowed')).toBeNull();
  });

  it('keeps the published version for owners until its replacement is vetted, then retires it', async () => {
    const first = await add(copied());
    await publish(first);
    const started = await actions.newVersionAction(first);
    const second = started.ok ? started.id! : '';
    expect(await view(second)).toMatchObject({ version: 2, status: 'draft', licence: 'MIT', vettedBy: null });
    // Asking again opens the same draft.
    expect(await actions.newVersionAction(first)).toEqual({ ok: true, id: second });

    expect((await actions.saveDraftAction(second, (await view(second)).revision, copied({ summary: 'A better one.' }))).ok).toBe(true);
    expect(await shown()).toEqual(['cover-letter 1']);

    expect((await publish(second)).ok).toBe(true);
    expect(await shown()).toEqual(['cover-letter 2']);
    expect((await view(first)).status).toBe('retired');
    expect((await listSkills(test.db))[0]!.versions.map((item) => `${String(item.version)} ${item.status}`)).toEqual(['2 published', '1 retired']);
  });

  it('never changes or deletes a version that was published', async () => {
    const id = await add(team());
    await publish(id);
    const { revision } = await view(id);

    expect((await actions.saveDraftAction(id, revision, team({ name: 'Changed' }))).ok).toBe(false);
    expect((await actions.deleteDraftAction(id, revision)).ok).toBe(false);
    expect(await view(id)).toMatchObject({ status: 'published', name: 'Cover letter' });
  });

  it('keeps a published skill when an admin account is deleted', async () => {
    const id = await add(team());
    await publish(id);
    await test.db.user.deleteMany();

    expect(await shown()).toEqual(['cover-letter 1']);
    expect((await view(id)).vettedByEmail).toBeNull();
  });
});

describe('drafts', () => {
  beforeEach(async () => {
    await signIn('admin@example.com');
  });

  it('keeps one skill per name, and a name for good', async () => {
    const id = await add(team());

    expect(await actions.addSkillAction(team())).toMatchObject({ ok: false, message: expect.stringContaining('already a skill called cover-letter') as string });
    expect(await actions.saveDraftAction(id, (await view(id)).revision, team({ files: [main('renamed')] }))).toMatchObject({ ok: false });
    expect(await test.rows('skill_versions')).toBe(1);
  });

  it('deletes a draft, and the skill with it only when nothing else is left', async () => {
    const id = await add(team());
    await actions.deleteDraftAction(id, (await view(id)).revision);
    expect(await test.rows('skills')).toBe(0);

    const first = await add(team());
    await publish(first);
    const started = await actions.newVersionAction(first);
    const second = started.ok ? started.id! : '';
    await actions.deleteDraftAction(second, (await view(second)).revision);
    expect(await shown()).toEqual(['cover-letter 1']);
  });

  it('gives the form back what was stored, and forgets the source of a skill the team wrote', async () => {
    const other = copied({ licence: 'other', otherLicence: 'My own licence', permissionNote: 'Yes.' });
    expect(toDraftInput(await view(await add(other)))).toEqual(other);

    const id = await add(copied({ origin: 'team', files: [main('ours')] }));
    expect(await view(id)).toMatchObject({ sourceUrl: null, author: null, licence: null });
  });

  it('refuses input that is not a skill', async () => {
    for (const input of [null, {}, team({ files: [] }), team({ files: [licenceFile] }), copied({ sourceUrl: 'http://example.com' }), copied({ sourceUrl: 'javascript:alert(1)' }), copied({ sourceUrl: '' })]) {
      expect(await actions.addSkillAction(input as SkillDraftInput)).toMatchObject({ ok: false });
    }
    expect(await test.rows('skills')).toBe(0);
  });
});

describe('the rules for files', () => {
  it('takes plain relative text files only', () => {
    for (const path of ['SKILL.md', 'examples/email.md', 'LICENSE', 'NOTICE.txt', 'a/b/c-d_e.txt']) expect(pathProblem(path), path).toBeNull();
    for (const path of ['', '/etc/passwd.md', '../up.md', 'a/../b.md', 'a//b.md', '.env', '.claude/settings.md', 'run.sh', 'code.js', 'settings.json', 'a\\b.md', 'C:/x.md', 'README', 'a b.md']) {
      expect(pathProblem(path), path).not.toBeNull();
    }
  });

  it('refuses hidden characters and commands that run as the skill loads', () => {
    for (const text of ['Plain text.', 'Café, naïve, 日本語 and 👩‍💻 ok', 'Wow! `code` here', 'Tabs\tare fine']) expect(textProblem(text), text).toBeNull();
    for (const text of ['', 'a\u200Bb', 'a\u202Eb', 'a\u{E0041}b', 'a\uFFFDb', 'a\u0000b', 'Run !`curl x`', '```!\nls\n```']) expect(textProblem(text), JSON.stringify(text)).not.toBeNull();
    expect(textProblem('one\ntwo\u200B')).toContain('Line 2');
    expect(skillDraftSchema.safeParse(team({ whatItDoes: 'Helps\u200B you' })).success).toBe(false);
  });

  it('reads the name from SKILL.md and refuses a head that could change what the agent may do', () => {
    expect(readHead(main('follow-up').text)).toEqual({ slug: 'follow-up' });
    expect(readHead('---\nname: "quoted"\ndescription: >\n  Long\n  text\nlicense: MIT\n---\n')).toEqual({ slug: 'quoted' });
    for (const head of ['allowed-tools: Bash', 'hooks:\n  PreToolUse: x', 'model: big', '"allowed-tools": Bash', 'name: twice']) {
      expect(readHead(`---\nname: ok\ndescription: d\n${head}\n---\n`), head).toHaveProperty('problem');
    }
    for (const text of ['no head', '---\nname: ok\n---\n', '---\nname: Not Ok\ndescription: d\n---\n']) expect(readHead(text), text).toHaveProperty('problem');
  });

  it('refuses two files of one name, and too much text', () => {
    expect(skillDraftSchema.safeParse(team({ files: [main(), { path: 'a.md', text: 'x' }, { path: 'A.md', text: 'y' }] })).success).toBe(false);
    expect(skillDraftSchema.safeParse(team({ files: [main(), { path: 'a.md', text: 'é'.repeat(150_001) }] })).success).toBe(false);
  });

  it('gives the same hash whatever the order or line endings, and another for any change', () => {
    const a = { path: 'a.md', text: 'one\ntwo' };
    const parsed = skillDraftSchema.parse(team({ files: [main(), { path: 'a.md', text: 'one\r\ntwo' }] }));
    expect(skillHash(parsed.files)).toBe(skillHash([a, main()]));
    expect(skillHash([{ ...a, text: 'one\ntwo ' }, main()])).not.toBe(skillHash([a, main()]));
    expect(skillHash([a])).toBe(createHash('sha256').update('[["a.md","one\\ntwo"]]').digest('hex'));
  });

  it('needs nothing more for a skill the team wrote', () => {
    expect(publishBlockers({ categories: ['writing'], sourceUrl: null, sourceRef: null, author: null, licence: null, changes: null, permissionNote: null }, [])).toEqual([]);
  });
});

describe('one skill for the owner to add to their agent (S2)', () => {
  it('gives a signed-in owner the published files and their fingerprint', async () => {
    await signIn('admin@example.com');
    const id = await add(copied({ permissionNote: 'Ada said yes by email.' }));
    expect((await publish(id)).ok).toBe(true);
    await actions.newVersionAction(id);

    await signIn('member@example.com');
    const response = await getSkill('cover-letter');
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(body)).toEqual({
      data: {
        slug: 'cover-letter', version: 1, name: 'Cover letter', whatItDoes: 'Your agent writes a letter from your own facts.',
        files: [main(), licenceFile], contentHash: skillHash([main(), licenceFile]),
      },
    });
    expect(body).not.toContain('Ada said yes');
  });

  it('gives nothing for a draft, a retired skill or a slug that is not there', async () => {
    await signIn('admin@example.com');
    await add(team({ files: [main('still-a-draft')] }));
    const retired = await add(team({ files: [main('retired-one')] }));
    await publish(retired);
    await actions.retireAction(retired);

    await signIn('member@example.com');
    for (const slug of ['still-a-draft', 'retired-one', 'nothing-here']) expect((await getSkill(slug)).status).toBe(404);
  });

  it('asks a signed-out visitor to sign in', async () => {
    expect((await getSkill('cover-letter')).status).toBe(401);
  });
});

/** The same files hashed by the gateway's own copy of skillHash must give this. */
const SHARED_HASH = '119665b8c3f131c7811f66c5350f2ff699a5e2f0df250c17b7b39cf121a53a51';

describe('the fingerprint the gateway checks', () => {
  it('is the same on both sides for the same files', () => {
    // The gateway's own test (tests/integration/skill-offers.test.ts) expects this same value for these files.
    const files = [
      { path: 'examples/good.md', text: 'Dear hiring team,\n' },
      { path: 'SKILL.md', text: '---\nname: cover-letters\n---\nKeep it under 200 words. Café ✓\n' },
    ];
    expect(skillHash(files)).toBe(SHARED_HASH);
  });
});
