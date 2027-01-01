import type { Logger } from 'pino';
import { z } from 'zod';
import { safeReason } from '../lib/errors.js';
import type { JobSummary } from './job-query.service.js';

const HOUR_MS = 60 * 60_000;
/** The website sends the daily emails at 17:00 UTC; the numbers go in the hour before. */
const RUN_HOUR_UTC = 17;
/** Within that hour gateways spread over this long, so they do not all ask at once. */
const SPREAD_MS = 45 * 60_000;
/** Also this long after the last time, for a computer that is off in the evening. */
const EVERY_MS = 20 * HOUR_MS;
const TIMEOUT_MS = 15_000;

const answerSchema = z.object({ data: z.object({ on: z.boolean(), since: z.iso.datetime().nullable() }) });
type Answer = z.infer<typeof answerSchema>['data'];

export interface DailyCountsOptions {
  /** The website's origin. */
  websiteUrl: string;
  /** The account link's token and this gateway's id, or null while it is not linked. */
  link: () => { token: string; gatewayId: string } | null;
  fetch?: typeof fetch;
  now?: () => number;
}

/**
 * Tells the website how many jobs, waiting drafts and applications there were since the owner's last daily email, so that
 * email can say so (docs/plans/daily-email-desktop.md). Three numbers, only while the owner wants the email; nothing
 * about any job ever goes. About twice a day, because every call wakes the website's database.
 */
export class DailyCountsService {
  private toldAt = Number.NEGATIVE_INFINITY;
  private telling = false;
  private readonly now: () => number;

  constructor(
    private readonly jobs: { summary(kind: 'job' | undefined, since: Date): Promise<JobSummary> },
    private readonly logger: Logger,
    private readonly options: DailyCountsOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  /** Called every few minutes; does nothing until it is time. Never throws. */
  async tick(): Promise<void> {
    const link = this.options.link();
    if (!link || this.telling || !this.isDue(link.gatewayId)) return;
    this.telling = true;
    try {
      // Asked first, so no number leaves while the owner has the email off.
      const answer = await this.send(link.token, {});
      if (answer?.on) await this.send(link.token, await this.count(answer.since));
      this.toldAt = this.now();
    } catch (error) {
      this.logger.warn({ reason: safeReason(error) }, 'The numbers for the daily email could not be sent; trying again in a few minutes');
    } finally {
      this.telling = false;
    }
  }

  private isDue(gatewayId: string): boolean {
    const now = this.now();
    if (now - this.toldAt >= EVERY_MS) return true;
    const run = new Date(now).setUTCHours(RUN_HOUR_UTC, 0, 0, 0);
    const from = run - HOUR_MS + (Number.parseInt(gatewayId.slice(-6), 16) / 0x1000000) * SPREAD_MS;
    return now >= from && now < run && this.toldAt < from;
  }

  private async count(since: string | null) {
    const from = new Date(since ?? this.now() - 24 * HOUR_MS);
    const [jobs, all] = await Promise.all([this.jobs.summary('job', from), this.jobs.summary(undefined, from)]);
    return { since, found: jobs.since?.created ?? 0, waiting: all.drafts.pending, applied: jobs.since?.decided.applied ?? 0 };
  }

  /** Null when the website will not take them (an older one, or this gateway is no longer in the account): left until next time. */
  private async send(token: string, body: object): Promise<Answer | null> {
    const response = await (this.options.fetch ?? fetch)(`${this.options.websiteUrl}/api/daily-counts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status >= 400 && response.status < 500) return null;
    if (!response.ok) throw new Error(`The website answered ${String(response.status)}.`);
    return answerSchema.parse(await response.json()).data;
  }
}
