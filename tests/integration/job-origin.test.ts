import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJobBodySchema } from '../../src/schemas/api.schema.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { JobService } from '../../src/services/job.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const POST = 'We are hiring a backend engineer, remote role. Apply with your CV at https://jobs.example.com/backend-1';

let db: TestDb;
let jobs: JobQueryService;

beforeEach(() => {
  db = createTestDb();
  jobs = new JobQueryService(db.prisma);
});

afterEach(async () => {
  await db.cleanup();
});

async function message(id: string, text = POST) {
  const chat = await db.prisma.chat.upsert({
    where: { jid: '934ac5b5@g.us' },
    create: { jid: '934ac5b5@g.us', type: 'group', name: 'Jobs', monitored: true, role: 'job_source' },
    update: {},
  });
  return db.prisma.message.create({
    data: { id, chatId: chat.id, waMessageId: id, fromMe: false, type: 'text', text, sentAt: new Date(), origin: 'live' },
  });
}

const site = () => db.prisma.source.create({ data: { name: 'Site', url: 'https://site.example.com', createdBy: 'owner' } });
const inbox = () => db.prisma.emailAccount.create({ data: { address: 'me@example.com', password: 'x', senders: 'alerts@example.com' } });

const report = (fields: Record<string, unknown>) =>
  createJobBodySchema.parse({ url: 'https://lead.example.com/a', title: 'Backend engineer', description: 'A listing long enough to be kept.', ...fields });

const originOf = async (id: string) => (await db.prisma.jobPost.findUniqueOrThrow({ where: { id } })).origin;

describe('where a job came from is recorded when it is created', () => {
  it('a post the gateway finds in a chat is chat', async () => {
    await message('m1');
    await new JobService(db.prisma, silentLogger).detectNew();
    expect((await db.prisma.jobPost.findMany()).map((job) => job.origin)).toEqual(['chat']);
  });

  it('a message the agent lists is chat', async () => {
    await message('m1');
    const { job } = await jobs.create(createJobBodySchema.parse({ messageId: 'm1', title: 'Backend engineer' }), 'agent');
    expect(await originOf(job.id)).toBe('chat');
  });

  it('a job from an alert email is email', async () => {
    const { job } = await jobs.create(report({}), 'gateway', { emailAccountId: (await inbox()).id });
    expect(await originOf(job.id)).toBe('email');
  });

  it('a listing reported from one of the websites is website', async () => {
    const { job } = await jobs.create(report({ sourceId: (await site()).id }), 'agent');
    expect(await originOf(job.id)).toBe('website');
  });

  it('a report that names neither a website nor a message is unknown, so it stays private', async () => {
    const { job } = await jobs.create(report({}), 'agent');
    expect(await originOf(job.id)).toBe('unknown');
  });
});

describe('a deletion never changes it', () => {
  it('a chat lead stays chat when its message is deleted', async () => {
    await message('m1', 'A digest with several leads');
    const { job } = await jobs.create(report({ fromMessageId: 'm1' }), 'agent');
    await db.prisma.message.delete({ where: { id: 'm1' } });
    expect((await jobs.get(job.id)).post.originMessageId).toBeNull();
    expect(await originOf(job.id)).toBe('chat');
  });

  it('an email job stays email when its inbox is removed', async () => {
    const account = await inbox();
    const { job } = await jobs.create(report({}), 'gateway', { emailAccountId: account.id });
    await db.prisma.emailAccount.delete({ where: { id: account.id } });
    expect(await originOf(job.id)).toBe('email');
  });

  it('a website job stays website when its site is removed', async () => {
    const source = await site();
    const { job } = await jobs.create(report({ sourceId: source.id }), 'agent');
    await new SourceService(db.prisma).remove(source.id);
    expect(await originOf(job.id)).toBe('website');
  });
});

it('the migration sorts the jobs already there, and leaves unclear ones unknown', async () => {
  await message('m1');
  await message('m2');
  const [source, account] = [await site(), await inbox()];
  const rows = {
    'chat post': { messageId: 'm1', createdBy: 'gateway' },
    'chat lead': { originMessageId: 'm2', createdBy: 'agent' },
    'email with an inbox': { emailAccountId: account.id, createdBy: 'gateway' },
    'email from before inboxes were recorded': { createdBy: 'gateway' },
    'website listing': { sourceId: source.id, createdBy: 'agent' },
    'lead whose message was deleted, or job whose site was removed': { createdBy: 'agent' },
  };
  for (const [id, data] of Object.entries(rows)) await db.prisma.jobPost.create({ data: { id, dedupeKey: id, ...data } });

  await db.prisma.$executeRawUnsafe('ALTER TABLE "JobPost" DROP COLUMN "origin"');
  const sql = readFileSync('prisma/migrations/20261216230000_job_origin/migration.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const statement of sql.split(';').filter((part) => part.trim())) await db.prisma.$executeRawUnsafe(statement);

  const origins = Object.fromEntries((await db.prisma.jobPost.findMany()).map((job) => [job.id, job.origin]));
  expect(origins).toEqual({
    'chat post': 'chat',
    'chat lead': 'chat',
    'email with an inbox': 'email',
    'email from before inboxes were recorded': 'email',
    'website listing': 'website',
    'lead whose message was deleted, or job whose site was removed': 'unknown',
  });
});
