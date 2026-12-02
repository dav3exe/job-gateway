import type { Logger } from 'pino';
import type { JobService } from './job.service.js';
import type { MediaService } from './media.service.js';
import type { OcrService } from './ocr.service.js';

/**
 * Runs the pipeline in order (download media, read images, detect jobs) after new messages
 * arrive and on a timer. One run at a time; a request during a run triggers one more run after it.
 */
export class ProcessingService {
  private running = false;
  private rerun = false;
  private debounce: NodeJS.Timeout | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly media: MediaService,
    private readonly ocr: OcrService | undefined,
    private readonly jobs: JobService,
    private readonly logger: Logger,
  ) {}

  start(intervalMs: number): void {
    this.timer = setInterval(() => {
      this.schedule();
    }, intervalMs);
    this.timer.unref();
    this.schedule();
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.debounce);
  }

  /** Coalesces bursts (a history batch arrives as many events) into one run. */
  schedule(delayMs = 2_000): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.runOnce(), delayMs);
    this.debounce.unref();
  }

  async runOnce(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    try {
      // Keep draining while each step makes progress, so a backlog clears in one go.
      for (let round = 0; round < 20; round += 1) {
        const media = await this.media.processPending();
        const ocr = this.ocr ? await this.ocr.processPending() : { done: 0, failed: 0 };
        const jobs = await this.jobs.detectNew();
        const progress = media.downloaded + media.failed + ocr.done + ocr.failed + jobs.created + jobs.duplicates + jobs.notJobs;
        if (media.downloaded + ocr.done > 0) this.logger.info({ media, ocr }, 'Media processed');
        if (progress === 0) break;
      }
    } catch (error) {
      this.logger.error({ err: error }, 'Processing run failed');
    } finally {
      this.running = false;
      if (this.rerun) {
        this.rerun = false;
        this.schedule();
      }
    }
  }
}
