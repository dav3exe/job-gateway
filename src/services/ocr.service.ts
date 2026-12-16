import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Logger } from 'pino';
import { safeReason } from '../lib/errors.js';
import { createWorker, type Worker } from 'tesseract.js';
import type { PrismaClient } from '../lib/prisma.js';

export interface OcrEngine {
  recognize(filePath: string): Promise<{ text: string; confidence: number }>;
  close(): Promise<void>;
}

/** Below this confidence the result is mostly noise (photos, logos), so no text is kept. */
const MIN_CONFIDENCE = 30;

/**
 * Where the English model is, found through its package so it does not depend on the working folder: the desktop
 * app runs the gateway in its data folder, where there is no node_modules.
 */
const ENGLISH_MODEL_DIR = join(dirname(createRequire(import.meta.url).resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');

/**
 * Local Tesseract OCR. The English model is read from the @tesseract.js-data/eng package,
 * so nothing is downloaded at runtime and no image leaves this machine.
 */
export function createTesseractEngine(projectRoot: string): OcrEngine {
  let worker: Promise<Worker> | undefined;
  const getWorker = () => {
    worker ??= createWorker('eng', 1, {
      langPath: ENGLISH_MODEL_DIR,
      cachePath: join(projectRoot, 'data/tesseract-cache'),
      gzip: true,
      logger: () => undefined,
      // Without a handler tesseract.js throws a failed job outside any promise, which stops the whole gateway.
      // The job's own promise still rejects, so the image is counted as failed.
      errorHandler: () => undefined,
    }).catch((error: unknown) => {
      // Try again next time instead of keeping a worker that never started.
      worker = undefined;
      throw error;
    });
    return worker;
  };
  return {
    async recognize(filePath) {
      const { data } = await (await getWorker()).recognize(filePath);
      return { text: data.text, confidence: data.confidence };
    },
    async close() {
      if (worker) await (await worker).terminate();
      worker = undefined;
    },
  };
}

export function cleanOcrText(text: string): string {
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Reads text from downloaded images, one at a time to keep CPU use low. */
export class OcrService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly engine: OcrEngine,
    private readonly mediaDir: string,
    private readonly logger: Logger,
  ) {}

  async processPending(limit = 5): Promise<{ done: number; failed: number }> {
    const rows = await this.prisma.message.findMany({
      where: { ocrStatus: 'pending', mediaPath: { not: null }, chat: { monitored: true } },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { id: true, mediaPath: true },
    });
    let done = 0;
    let failed = 0;
    for (const row of rows) {
      if (!row.mediaPath) continue;
      try {
        const result = await this.engine.recognize(join(this.mediaDir, row.mediaPath));
        const text = result.confidence >= MIN_CONFIDENCE ? cleanOcrText(result.text) : '';
        await this.prisma.message.update({
          where: { id: row.id },
          // processingStatus is reset so job detection looks again now that the image text is known
          // (it may have judged the post on its caption alone, or before the image was available).
          data: { ocrStatus: 'done', ocrText: text.length > 0 ? text : null, processingStatus: 'none', embeddedAt: null },
        });
        done += 1;
      } catch (error) {
        failed += 1;
        await this.prisma.message.update({ where: { id: row.id }, data: { ocrStatus: 'failed' } });
        this.logger.warn({ messageId: row.id, reason: safeReason(error) }, 'OCR failed');
      }
    }
    return { done, failed };
  }
}
