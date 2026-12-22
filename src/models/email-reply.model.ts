import type { EmailReply, Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

export type { EmailReply };

/** What the agent said an email was. The first four are outcomes; a receipt only confirms the application arrived. */
export type ReplyResult = 'replied' | 'interview' | 'offer' | 'not_selected' | 'receipt' | 'not_related';

/** Not answered yet: waiting for the agent, or asked (the agent is unsure and asked the owner). */
const OPEN = ['waiting', 'asked'];

/** Everything an email leaves behind once it turned out not to be an answer: only its fingerprint and dates. */
const EMPTIED = { fromName: null, fromAddress: null, subject: null, text: null, candidates: [] } satisfies Prisma.EmailReplyUpdateManyMutationInput;

/** Oldest first, so a run works through them in the order they came. */
export function findOpenReplies(prisma: PrismaClient, limit: number): Promise<EmailReply[]> {
  return prisma.emailReply.findMany({ where: { state: { in: OPEN } }, orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: limit });
}

export function countWaitingReplies(prisma: PrismaClient): Promise<number> {
  return prisma.emailReply.count({ where: { state: 'waiting' } });
}

export function findReplyById(prisma: PrismaClient, id: string): Promise<EmailReply | null> {
  return prisma.emailReply.findUnique({ where: { id } });
}

/** Which of these places in an inbox hold an email that was already looked at. */
export async function findKnownPlaces(prisma: PrismaClient, emailAccountId: string, folder: string): Promise<Set<string>> {
  const rows = await prisma.emailReply.findMany({ where: { emailAccountId, place: { startsWith: `${folder}|` } }, select: { place: true } });
  return new Set(rows.flatMap((row) => (row.place ? [row.place] : [])));
}

export async function hasFingerprint(prisma: PrismaClient, fingerprint: string): Promise<boolean> {
  return (await prisma.emailReply.count({ where: { fingerprint } })) > 0;
}

export function createReply(prisma: PrismaClient, data: Prisma.EmailReplyUncheckedCreateInput): Promise<EmailReply> {
  return prisma.emailReply.create({ data });
}

/** The agent is unsure: it stays listed, but no longer counts as waiting. */
export async function markReplyAsked(prisma: PrismaClient, id: string): Promise<void> {
  await prisma.emailReply.updateMany({ where: { id, state: { in: OPEN } }, data: { state: 'asked' } });
}

/** The text goes in every case. Only a real answer keeps who sent it, its subject and its job. */
export async function markReplyAnswered(prisma: PrismaClient, id: string, answer: { result: ReplyResult; jobId: string | null }, now: Date): Promise<void> {
  const isAnswer = answer.result !== 'receipt' && answer.result !== 'not_related';
  await prisma.emailReply.update({
    where: { id },
    data: { state: 'answered', answeredAt: now, ...answer, ...(isAnswer ? { text: null, candidates: [] } : EMPTIED) },
  });
}

/** Emails nobody answered in time lose everything but their fingerprint. */
export async function expireReplies(prisma: PrismaClient, foundBefore: Date): Promise<number> {
  const { count } = await prisma.emailReply.updateMany({ where: { state: { in: OPEN }, foundAt: { lt: foundBefore } }, data: { state: 'ignored', ...EMPTIED } });
  return count;
}

/** Fingerprints of emails older than any application still waited on: they cannot be found again. */
export async function deleteOldFingerprints(prisma: PrismaClient, receivedBefore: Date): Promise<void> {
  await prisma.emailReply.deleteMany({
    where: { receivedAt: { lt: receivedBefore }, OR: [{ state: 'ignored' }, { state: 'answered', result: { in: ['receipt', 'not_related'] } }] },
  });
}

/** The owner stopped the check for this inbox: what it found and nobody answered goes, and may be found again later. */
export async function deleteOpenReplies(prisma: PrismaClient, emailAccountId: string): Promise<void> {
  await prisma.emailReply.deleteMany({ where: { emailAccountId, state: { in: OPEN } } });
}

/** The clues changed, so emails passed over before are worth another look. */
export async function forgetIgnoredReplies(prisma: PrismaClient): Promise<void> {
  await prisma.emailReply.deleteMany({ where: { state: 'ignored' } });
}
