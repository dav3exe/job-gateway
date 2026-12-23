import { z } from 'zod';
import type { PrismaClient } from '../lib/prisma.js';
import type { JobDto } from './job-dto.js';
import type { JobQueryService } from './job-query.service.js';

/** What needs the owner now, or is good news for them. The desktop app turns it into notifications. */
export interface AttentionDto {
  /** Drafts waiting for approval, newest first. onWebsite: a website job, which the owner's browser may tell them about too. */
  drafts: { jobId: string; version: number; title: string; company: string | null; onWebsite: boolean }[];
  /** Interviews and offers an agent read in the owner's email in the last day. */
  answers: { id: string; jobId: string; outcome: 'interview' | 'offer'; title: string; company: string | null }[];
  /** Watched websites that cannot be searched until the owner signs in. */
  sites: { id: string; name: string }[];
  /** Jobs found since `since`, reposts left out. */
  newJobs: number;
  /** A paired browser shows the website's own notifications. */
  browserTells: boolean;
}

const MAX_DRAFTS = 50;
const DAY_MS = 86_400_000;
const namesSchema = z.object({ role: z.string().trim().min(1).optional().catch(undefined), company: z.string().trim().min(1).optional().catch(undefined) });

function nameOf(extracted: unknown): { title: string; company: string | null } {
  const { data } = namesSchema.safeParse(extracted ?? {});
  return { title: data?.role ?? 'A job', company: data?.company ?? null };
}

export class AttentionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: Pick<JobQueryService, 'list' | 'summary'>,
  ) {}

  async get(since: Date, now = new Date()): Promise<AttentionDto> {
    const [drafts, answers, sites, summary, pushes] = await Promise.all([
      this.jobs.list({ draft: 'pending', sort: 'created', limit: MAX_DRAFTS }),
      this.prisma.jobEvent.findMany({
        where: { type: 'outcome', by: 'agent', to: { in: ['interview', 'offer'] }, replyId: { not: null }, at: { gte: new Date(now.getTime() - DAY_MS * 7) }, reply: { answeredAt: { gte: new Date(now.getTime() - DAY_MS) } } },
        orderBy: { id: 'desc' },
        take: 20,
        select: { id: true, to: true, job: { select: { id: true, outcome: true, extracted: true } } },
      }),
      this.prisma.source.findMany({ where: { enabled: true, needsOwner: true }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 50 }),
      this.jobs.summary(undefined, since),
      this.prisma.dashboardDevice.count({ where: { pushOn: true } }),
    ]);
    return {
      drafts: drafts.items.flatMap((job: JobDto) => (job.draft ? [{ jobId: job.id, version: job.draft.version, ...nameOf(job.extracted), onWebsite: job.post.platform === 'web' }] : [])),
      // One the owner has changed or taken back since is no longer news.
      answers: answers.flatMap(({ id, to, job }) =>
        job && job.outcome === to && (to === 'interview' || to === 'offer') ? [{ id: String(id), jobId: job.id, outcome: to, ...nameOf(job.extracted) }] : [],
      ),
      sites,
      newJobs: summary.since?.created ?? 0,
      browserTells: pushes > 0,
    };
  }
}
