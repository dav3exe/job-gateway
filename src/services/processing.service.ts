import type { Logger } from 'pino';
import type { EmbeddingService } from './embedding.service.js';
import type { JobService } from './job.service.js';
import type { MediaService } from './media.service.js';
import type { OcrService } from './ocr.service.js';
import type { TranscriptionService } from './transcription.service.js';

export interface ProcessingSteps {
  media: MediaService;
  ocr?: OcrService;
  transcription?: TranscriptionService;
  embeddings?: EmbeddingService;
  jobs: JobService;
}

/**
 * Runs the pipeline in order (download media, read images, transcribe voice notes, embed text,
 * detect jobs) after new messages arrive and on a timer. One run at a time; a request during a
 * run triggers one more run after it.
 */
export class ProcessingService {
  private running = false;
  private rerun = false;
  private debounce: NodeJS.Timeout | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly steps: ProcessingSteps,
    private readonly logger: Logger,
  ) {}

  start(intervalMs: number): void {
    this.timer = setInterval(() => {
      this.schedule();
    }, intervalMs);
    this.timer.unref();
    this.schedule();
  }

  /** Stops the timers and waits for a voice note being transcribed, so its text is saved. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    clearTimeout(this.debounce);
    await this.steps.transcription?.stop();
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
    const { media, ocr, transcription, embeddings, jobs } = this.steps;
    try {
      // Keep draining while each step makes progress, so a backlog clears in one go.
      for (let round = 0; round < 50; round += 1) {
        // Each step fails on its own (no progress), so one broken step cannot stop job detection.
        const downloaded = await this.step('media', { downloaded: 0, failed: 0 }, () => media.processPending());
        const read = await this.step('ocr', { done: 0, failed: 0 }, ocr && (() => ocr.processPending()));
        const heard = await this.step('transcription', { done: 0, otherLanguage: 0, failed: 0 }, transcription && (() => transcription.processPending()));
        const embedded = await this.step('embeddings', { embedded: 0 }, embeddings && (() => embeddings.processPending()));
        const detected = await this.step('jobs', { created: 0, duplicates: 0, notJobs: 0 }, () => jobs.detectNew());
        const progress =
          downloaded.downloaded + downloaded.failed + read.done + read.failed + heard.done + heard.otherLanguage + heard.failed +
          embedded.embedded + detected.created + detected.duplicates + detected.notJobs;
        if (downloaded.downloaded + read.done + heard.done + heard.otherLanguage > 0) {
          this.logger.info({ media: downloaded, ocr: read, transcription: heard }, 'Media processed');
        }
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

  /** Runs one step (none when it is switched off); a failure is logged and counts as no progress. */
  private async step<T>(name: string, none: T, run: (() => Promise<T>) | undefined): Promise<T> {
    if (!run) return none;
    try {
      return await run();
    } catch (error) {
      this.logger.error({ err: error, step: name }, 'Processing step failed');
      return none;
    }
  }
}
