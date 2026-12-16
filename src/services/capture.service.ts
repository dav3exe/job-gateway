import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from 'pino';
import { secretFieldMessage, stageMismatchMessage } from '../lib/capture-rules.js';
import { AppError, notFound } from '../lib/errors.js';
import { SCREENSHOT_MAX_BYTES, screenshotType } from '../lib/screenshot.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findJobById, type JobWithMessage } from '../models/job.model.js';
import type { CaptureBody, CaptureStage } from '../schemas/api.schema.js';
import type { JobDto } from './job-dto.js';
import type { JobQueryService } from './job-query.service.js';

/**
 * Removes screenshot files no capture points to: left when a job went with its chat or message, or when the
 * gateway stopped half-way through a replacement. Returns how many it removed. The server runs it on start and hourly.
 */
export async function removeOrphanScreenshots(prisma: PrismaClient, dir: string, logger: Logger, now = Date.now()): Promise<number> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return 0;
  }
  const kept = new Set(
    (await prisma.applicationCapture.findMany({ where: { fileName: { not: null } }, select: { fileName: true } })).map((row) => row.fileName),
  );
  let removed = 0;
  for (const file of files) {
    if (kept.has(file)) continue;
    // A file this new may be an upload whose capture row is being saved right now.
    const modified = await stat(join(dir, file)).then((info) => info.mtimeMs, () => now);
    if (now - modified < ORPHAN_GRACE_MS) continue;
    await rm(join(dir, file), { force: true, recursive: true });
    removed += 1;
  }
  if (removed > 0) logger.info({ removed }, 'Removed application screenshots no job points to');
  return removed;
}

const ORPHAN_GRACE_MS = 10 * 60_000;

export interface CaptureFile {
  path: string;
  mimetype: string;
}

/**
 * What an agent entered in a website application form (milestone P1), attached to the job's current draft.
 * Screenshots live in their own folder (data/applications), named by a random id: the message clean-up only
 * looks in the media folder, so it never touches them.
 */
export class CaptureService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
    private readonly dir: string,
    private readonly logger: Logger,
  ) {}

  /** Attaches (or replaces) one stage's fields for the draft version the agent read. A replaced screenshot is deleted. */
  async attach(jobId: string, body: CaptureBody): Promise<JobDto> {
    const job = await this.currentDraft(jobId, body.version, body.stage);
    const refused = secretFieldMessage(body.fields);
    if (refused) throw new AppError(400, 'VALIDATION_ERROR', refused);
    const old = job.captures.find((capture) => capture.stage === body.stage);
    await this.prisma.applicationCapture.upsert({
      where: { jobId_stage: { jobId, stage: body.stage } },
      create: { jobId, stage: body.stage, draftVersion: body.version, pageUrl: body.pageUrl, fields: body.fields },
      update: { draftVersion: body.version, pageUrl: body.pageUrl, fields: body.fields, fileName: null, mimetype: null, bytes: null },
    });
    if (old?.fileName) await this.removeFile(old.fileName);
    return this.jobs.get(jobId);
  }

  /** Stores the screenshot for a stage already attached for this draft version; the bytes must be a PNG, JPEG or WebP image. */
  async setScreenshot(jobId: string, stage: CaptureStage, version: number, bytes: Buffer): Promise<JobDto> {
    const job = await this.currentDraft(jobId, version, stage);
    const capture = job.captures.find((item) => item.stage === stage);
    if (!capture) throw new AppError(409, 'CONFLICT', `Attach the ${stage} fields first, then its screenshot.`);
    if (bytes.length === 0) throw new AppError(400, 'VALIDATION_ERROR', 'Send the screenshot as the request body.');
    if (bytes.length > SCREENSHOT_MAX_BYTES) throw new AppError(413, 'VALIDATION_ERROR', 'The screenshot is over 5 MB.');
    const type = screenshotType(bytes);
    if (!type) throw new AppError(400, 'VALIDATION_ERROR', 'The screenshot must be a PNG, JPEG or WebP image.');

    const fileName = `${randomUUID()}.${type.ext}`;
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, fileName), bytes);
    const updated = await this.prisma.applicationCapture.updateMany({
      where: { id: capture.id, draftVersion: version },
      data: { fileName, mimetype: type.mime, bytes: bytes.length },
    });
    if (updated.count !== 1) {
      // The capture was replaced or cleared while the file was written.
      await this.removeFile(fileName);
      throw new AppError(409, 'CONFLICT', 'The draft changed while the screenshot was uploading. Read it again.');
    }
    // The new file is in place: the one it replaced goes.
    if (capture.fileName) await this.removeFile(capture.fileName);
    return this.jobs.get(jobId);
  }

  /** A new draft was saved: its old form must not be approved, so its captures and their files go. */
  async clear(jobId: string): Promise<void> {
    const captures = await this.prisma.applicationCapture.findMany({ where: { jobId }, select: { fileName: true } });
    if (captures.length === 0) return;
    await this.prisma.applicationCapture.deleteMany({ where: { jobId } });
    for (const { fileName } of captures) if (fileName) await this.removeFile(fileName);
  }

  /** Owner only (through a signed link): the screenshot file of one capture. */
  async screenshot(captureId: string): Promise<CaptureFile> {
    const capture = await this.prisma.applicationCapture.findUnique({ where: { id: captureId }, select: { fileName: true, mimetype: true } });
    if (!capture?.fileName || !capture.mimetype) throw notFound('Screenshot');
    return { path: join(this.dir, capture.fileName), mimetype: capture.mimetype };
  }

  /** The job, with a draft at exactly this version in a state that takes this stage. */
  private async currentDraft(jobId: string, version: number, stage: CaptureStage): Promise<JobWithMessage> {
    const job = await findJobById(this.prisma, jobId);
    if (!job) throw notFound('Job');
    if (!job.draftStatus) throw new AppError(409, 'CONFLICT', 'Save the draft with save_draft first, then attach the filled form to it.');
    if (job.draftVersion !== version) {
      throw new AppError(409, 'CONFLICT', `The draft changed since you read it (now version ${String(job.draftVersion)}). Read it again.`);
    }
    const wrong = stageMismatchMessage(stage, job.draftStatus);
    if (wrong) throw new AppError(409, 'CONFLICT', wrong);
    return job;
  }

  private async removeFile(fileName: string): Promise<void> {
    await rm(join(this.dir, fileName), { force: true }).catch((error: unknown) => {
      this.logger.warn({ err: error, fileName }, 'Could not remove an application screenshot');
    });
  }
}
