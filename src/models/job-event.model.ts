import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

/** Who did a step: null when it is not known (a decision made before history was kept, or brought in by a sync). */
export type JobEventBy = 'owner' | 'agent' | 'gateway' | null;

/** What a step keeps about its job, so it still says where the job came from once the job is deleted. Ids only. */
export interface JobEventOrigin {
  kind: string;
  origin: string;
  chatId: string | null;
  sourceId: string | null;
  emailAccountId: string | null;
}

/** A step as written together with its job, in the same statement. */
export type NewJobEvent = Prisma.JobEventUncheckedCreateWithoutJobInput & JobEventOrigin & { type: 'found' | 'status' | 'outcome' };

/** With each step, the employer's email it was read from, if it was. */
const withReply = { reply: { select: { fromName: true, fromAddress: true, subject: true, receivedAt: true } } } satisfies Prisma.JobEventInclude;
export type JobEventWithReply = Prisma.JobEventGetPayload<{ include: typeof withReply }>;

/** One job's steps, oldest first. The id settles steps with the same time. */
export function findJobEvents(prisma: PrismaClient, jobId: string, limit: number): Promise<JobEventWithReply[]> {
  return prisma.jobEvent.findMany({ where: { jobId }, orderBy: [{ at: 'asc' }, { id: 'asc' }], take: limit, include: withReply });
}
