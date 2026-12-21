// Puts test jobs into the throwaway test gateway made by `npm run gateway:test`, and only there: it refuses any
// folder that does not hold that command's keys.json, so it cannot touch the real gateway's data.
// Usage: npm run gateway:test:seed -- [--dir <folder>]   (the gateway may be running; the data is read live)
// It adds website jobs (with drafts in each state), chat jobs and email jobs, so the privacy rule can be seen
// working: only website jobs may ever be copied to the hosted site. Run it twice and it adds nothing the second time.
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fingerprint } from '../src/lib/job-text.js';
import { createPrismaClient } from '../src/lib/prisma.js';

const { values } = parseArgs({ options: { dir: { type: 'string', default: join(tmpdir(), 'job-gateway-test') } } });
const dir = resolve(values.dir);
if (!existsSync(join(dir, 'keys.json')) || !existsSync(join(dir, 'gateway.db'))) {
  throw new Error(`${dir} is not a test gateway folder. Start one first with: npm run gateway:test`);
}
const prisma = createPrismaClient(`file:${join(dir, 'gateway.db').replaceAll('\\', '/')}`);

const site =
  (await prisma.source.findFirst({ where: { url: { contains: 'remoteok.com' } } })) ??
  (await prisma.source.create({ data: { url: 'https://remoteok.com/remote-dev-jobs', name: 'remoteok.com', createdBy: 'owner', sweepEveryHours: 24 } }));

type Draft = 'pending' | 'approved' | 'changes_requested' | null;
interface Seed {
  key: string;
  origin: 'website' | 'chat' | 'email';
  title: string;
  company: string;
  kind?: 'job' | 'opportunity';
  draft: Draft;
}
const seeds: Seed[] = [
  { key: 'web-1', origin: 'website', title: 'Frontend Engineer', company: 'Northwind Test', draft: 'pending' },
  { key: 'web-2', origin: 'website', title: 'Full-stack Developer', company: 'Contoso Test', draft: 'approved' },
  { key: 'web-3', origin: 'website', title: 'React Native Developer', company: 'Fabrikam Test', draft: 'changes_requested' },
  { key: 'web-4', origin: 'website', title: 'Platform Engineer', company: 'Adatum Test', draft: null },
  { key: 'chat-1', origin: 'chat', title: 'Junior Web Developer (from a chat)', company: 'Chat Test Ltd', draft: 'pending' },
  { key: 'chat-2', origin: 'chat', title: 'New project looking for a developer', company: 'Chat Lead Test', kind: 'opportunity', draft: null },
  { key: 'mail-1', origin: 'email', title: 'Software Engineer (from an alert email)', company: 'Mail Test Plc', draft: 'pending' },
  { key: 'mail-2', origin: 'email', title: 'Backend Developer (from an alert email)', company: 'Mail Test Two', draft: null },
];

let added = 0;
for (const seed of seeds) {
  const url = `https://test.invalid/jobs/${seed.key}`;
  if (await prisma.jobPost.findUnique({ where: { url } })) continue;
  const text = `${seed.title} at ${seed.company}. A throwaway job made by the test seed (${seed.origin}). Build and ship web software with React and TypeScript.`;
  const draftText = `Hello, I saw the ${seed.title} role at ${seed.company} and I would like to apply. I build web apps with React and TypeScript and ship them to real users. Thank you for your time.`;
  await prisma.jobPost.create({
    data: {
      origin: seed.origin,
      createdBy: seed.origin === 'website' ? 'agent' : 'gateway',
      kind: seed.kind ?? 'job',
      contact: seed.kind === 'opportunity' ? '@test_project' : null,
      url,
      text,
      dedupeKey: fingerprint(text),
      extracted: { role: seed.title, company: seed.company },
      ...(seed.origin === 'website' ? { sourceId: site.id } : {}),
      ...(seed.draft
        ? {
            draftChannel: 'email',
            draftTo: 'jobs@example.test',
            draftSubject: `${seed.title} role`,
            draftText,
            draftStatus: seed.draft,
            draftNote: seed.draft === 'changes_requested' ? 'Make it shorter and name one project.' : null,
            draftVersion: 1,
            draftUpdatedAt: new Date(),
            ...(seed.draft === 'approved' ? { draftApprovedAt: new Date() } : {}),
          }
        : {}),
    },
  });
  added += 1;
}
console.log(`Added ${String(added)} test job${added === 1 ? '' : 's'} (${String(seeds.length - added)} already there) in ${dir}.`);
await prisma.$disconnect();
