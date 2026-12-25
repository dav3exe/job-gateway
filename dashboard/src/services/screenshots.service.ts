import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { blobPath, canStoreScreenshots, deleteBlobs, listBlobs, readBlob, saveBlob } from '@/lib/blob-store';
import { inTransaction, type Db, type DbClient } from '@/lib/db';
import { sessionSecret } from '@/lib/env';
import { sniffImage } from '@/shared/image-type';
import type { CaptureStage } from '@/shared/website.schema';
import { getJob, type WebsiteJobDto } from './website-jobs.service';

/**
 * Screenshots of filled application forms on our server (docs/plans/mobile.md, M1-1), in a private Vercel Blob
 * store. Vercel's free plan allows 2,000 uploads and lists a month for the whole Vercel account, previews included,
 * and cuts Blob off for 30 days past that. So uploads stop well before it, and each account has a daily share.
 */
export const SCREENSHOT_MAX_BYTES = 2 * 1_048_576;
export const DAILY_UPLOADS_PER_ACCOUNT = 30;

/**
 * This deployment's uploads a month. Each database counts its own, but production, previews and local runs all
 * spend the one allowance, so only production gets the large share.
 */
export const monthlyUploads = (): number => (process.env.VERCEL_ENV === 'production' ? 1500 : 100);
/** The one-time upload link the MCP tool gives (an MCP call cannot carry the file). */
export const UPLOAD_LINK_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Kept 30 days after the application was sent, or 60 days after it came if the draft never was. */
export const KEEP_AFTER_SENT_DAYS = 30;
export const KEEP_UNSENT_DAYS = 60;

const conflict = (message: string) => new ApiError(409, 'CONFLICT', message);

const SCREENSHOT_TYPES = new Set(['png', 'jpg', 'webp']);
export const SCREENSHOT_FORMATS = 'PNG, JPEG or WebP';

/** The fields that say a capture has no screenshot. */
export const NO_SCREENSHOT = { screenshotPath: null, screenshotType: null, screenshotBytes: null, screenshotAt: null } as const;

/** The stored files of the captures that match, read before those rows are deleted or replaced. */
export async function screenshotPaths(db: DbClient, where: Prisma.WebsiteCaptureWhereInput): Promise<string[]> {
  const rows = await db.websiteCapture.findMany({ where: { AND: [where, { screenshotPath: { not: null } }] }, select: { screenshotPath: true } });
  return rows.map((row) => row.screenshotPath).filter((path): path is string => path !== null);
}

// The one-time upload link: which capture, for which draft version, and when it was made, signed.

const uploadClaimSchema = z.object({ c: z.string().min(1).max(64), u: z.uuid(), v: z.number().int().min(1), i: z.number().int() });
type UploadClaim = z.infer<typeof uploadClaimSchema>;

const sign = (body: string): string => createHmac('sha256', sessionSecret()).update(`screenshot-upload:${body}`).digest('base64url');

export function uploadToken(claim: UploadClaim): string {
  const body = Buffer.from(JSON.stringify(claim)).toString('base64url');
  return `${body}.${sign(body)}`;
}

/** The claim in a link, or why it no longer works. */
export function readUploadToken(token: string, now = Date.now()): UploadClaim {
  const [body = '', signature = ''] = token.split('.');
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  const refused = new ApiError(401, 'UNAUTHORIZED', 'This upload link is not valid. Attach the form again for a new one.');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw refused;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw refused;
  }
  const claim = uploadClaimSchema.safeParse(parsed);
  if (!claim.success) throw refused;
  if (now - claim.data.i > UPLOAD_LINK_MS) throw new ApiError(401, 'UNAUTHORIZED', 'This upload link has expired. Attach the form again for a new one.');
  return claim.data;
}

/** What attach_application answers about the screenshot: where to send it, or why it cannot be sent. */
export type ScreenshotUpload =
  | { method: 'PUT'; url: string; expiresAt: string; maxBytes: number; formats: string; howTo: string }
  | { unavailable: string };

export function screenshotUpload(origin: string, userId: string, job: WebsiteJobDto, stage: CaptureStage, now = Date.now()): ScreenshotUpload {
  if (!canStoreScreenshots()) return { unavailable: 'Screenshots are not set up on this site. The fields are attached; the owner reads them instead.' };
  const capture = job.draft?.captures.find((item) => item.stage === stage);
  if (!job.draft || !capture) return { unavailable: 'The form was not attached.' };
  const url = `${origin}/api/screenshot-uploads?t=${uploadToken({ c: capture.id, u: userId, v: job.draft.version, i: now })}`;
  return {
    method: 'PUT',
    url,
    expiresAt: new Date(now + UPLOAD_LINK_MS).toISOString(),
    maxBytes: SCREENSHOT_MAX_BYTES,
    formats: SCREENSHOT_FORMATS,
    howTo:
      'Send the image file as the whole request body, once, within 10 minutes, with its type: ' +
      'curl -X PUT -H "Content-Type: image/png" --data-binary @shot.png "<url>" (curl.exe in Windows PowerShell). Without a shell, skip it.',
  };
}

// Uploading.

/** Takes one upload from the account's share for today (UTC), in one statement; false once it is used up. */
async function claimDaily(db: DbClient, userId: string, now: Date): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  await db.screenshotDay.createMany({ data: [{ userId, day }], skipDuplicates: true });
  const { count } = await db.screenshotDay.updateMany({ where: { userId, day, uploads: { lt: DAILY_UPLOADS_PER_ACCOUNT } }, data: { uploads: { increment: 1 } } });
  return count === 1;
}

/**
 * Gives a claimed upload back when nothing was stored. Only ever lowers the count, so it cannot let anyone past the
 * limit; at most, an upload sent at the same moment is refused while this one is still on its way.
 */
async function returnDaily(db: DbClient, userId: string, now: Date): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  await db.screenshotDay.updateMany({ where: { userId, day, uploads: { gt: 0 } }, data: { uploads: { decrement: 1 } } });
}

/** Takes one upload from this month's allowance, in one statement; false once it is used up. */
async function claimMonthly(db: DbClient, now: Date): Promise<boolean> {
  const month = now.toISOString().slice(0, 7);
  await db.blobUsage.createMany({ data: [{ month }], skipDuplicates: true });
  const { count } = await db.blobUsage.updateMany({ where: { month, uploads: { lt: monthlyUploads() } }, data: { uploads: { increment: 1 } } });
  return count === 1;
}

type Target = { jobId: string; stage: CaptureStage } | { captureId: string; issuedAt: number };

/**
 * Stores the screenshot of a stage already attached, for the draft version the agent read: the agent's key with the
 * job and stage, or the one-time link with its capture. Replaces an earlier screenshot of the same stage.
 */
export async function attachScreenshot(db: Db, userId: string, target: Target, version: number, bytes: Buffer, now = new Date()): Promise<WebsiteJobDto> {
  const where: Prisma.WebsiteCaptureWhereInput =
    'captureId' in target ? { id: target.captureId, job: { userId } } : { stage: target.stage, job: { id: target.jobId, userId } };
  const capture = await db.websiteCapture.findFirst({
    where,
    select: { id: true, jobId: true, stage: true, draftVersion: true, screenshotAt: true, job: { select: { draftVersion: true } } },
  });
  if (!capture) {
    if ('captureId' in target) throw new ApiError(404, 'NOT_FOUND', 'That form is no longer attached. Attach it again for a new link.');
    if ((await db.websiteJob.count({ where: { id: target.jobId, userId } })) === 0) throw new ApiError(404, 'NOT_FOUND', 'Job not found.');
    throw conflict(`Attach the ${target.stage} fields first, then its screenshot.`);
  }
  if (!canStoreScreenshots()) throw new ApiError(503, 'SCREENSHOTS_OFF', 'Screenshots are not set up on this site. The fields are attached; the owner reads them instead.');
  if (capture.draftVersion !== version || capture.job.draftVersion !== version) {
    throw conflict(`The draft changed since you read it (now version ${String(capture.job.draftVersion)}). Read it again.`);
  }
  if ('issuedAt' in target && capture.screenshotAt && capture.screenshotAt.getTime() >= target.issuedAt) {
    throw conflict('This upload link was used already. Attach the form again for a new one.');
  }
  if (bytes.length === 0) throw new ApiError(400, 'VALIDATION_ERROR', 'Send the screenshot as the request body.');
  if (bytes.length > SCREENSHOT_MAX_BYTES) throw tooLarge();
  const type = sniffImage(bytes);
  if (!type || !SCREENSHOT_TYPES.has(type.ext)) throw new ApiError(415, 'VALIDATION_ERROR', `The screenshot must be a ${SCREENSHOT_FORMATS} image.`);
  // Counted per upload, not per capture, so sending to the same form over and over still runs out.
  if (!(await claimDaily(db, userId, now))) {
    throw new ApiError(429, 'TOO_MANY_SCREENSHOTS', `An account sends at most ${String(DAILY_UPLOADS_PER_ACCOUNT)} screenshots a day. Attach the fields only for now.`);
  }
  if (!(await claimMonthly(db, now))) {
    await returnDaily(db, userId, now);
    throw new ApiError(503, 'SCREENSHOTS_FULL', 'This site has used its screenshots for the month. The fields are attached; the owner reads them instead.');
  }

  const path = blobPath(userId, type.ext);
  try {
    await saveBlob(path, bytes, type.mime);
  } catch (error) {
    // The month's allowance stays spent: Vercel may have counted the upload that failed.
    await returnDaily(db, userId, now);
    throw error;
  }
  let replaced: string | null = null;
  try {
    await inTransaction(db, async (tx) => {
      // Writing the version back locks the job, so a draft saved at the same moment cannot keep this screenshot.
      const job = await tx.websiteJob.updateMany({ where: { id: capture.jobId, userId, draftVersion: version }, data: { draftVersion: version } });
      const current = await tx.websiteCapture.findFirst({ where: { id: capture.id, draftVersion: version }, select: { screenshotPath: true } });
      if (job.count === 0 || !current) throw conflict('The draft changed while the screenshot was uploading. Read it again.');
      replaced = current.screenshotPath;
      await tx.websiteCapture.update({
        where: { id: capture.id },
        data: { screenshotPath: path, screenshotType: type.mime, screenshotBytes: bytes.length, screenshotAt: now },
      });
    });
  } catch (error) {
    await deleteBlobs([path]);
    throw error;
  }
  await deleteBlobs([replaced]);
  return getJob(db, userId, capture.jobId);
}

export const tooLarge = (): ApiError => new ApiError(413, 'VALIDATION_ERROR', 'The screenshot is over 2 MB. Save it as a JPEG or WebP, or take the visible part only.');

/** Owner only: one capture's screenshot, for the dashboard. Another account's is not found. */
export async function screenshotFile(db: DbClient, userId: string, captureId: string): Promise<{ stream: ReadableStream<Uint8Array>; type: string; bytes: number | null }> {
  const capture = await db.websiteCapture.findFirst({ where: { id: captureId, job: { userId } }, select: { screenshotPath: true, screenshotType: true, screenshotBytes: true } });
  if (!capture?.screenshotPath || !capture.screenshotType || !canStoreScreenshots()) throw new ApiError(404, 'NOT_FOUND', 'Screenshot not found.');
  const stream = await readBlob(capture.screenshotPath);
  if (!stream) throw new ApiError(404, 'NOT_FOUND', 'Screenshot not found.');
  return { stream, type: capture.screenshotType, bytes: capture.screenshotBytes };
}

// The daily clean-up.

const CLEAN_PER_RUN = 500;
/** A file uploaded in the last hour may still be on its way to its row: never an orphan yet. */
const ORPHAN_AFTER_MS = 60 * 60_000;

/**
 * Deletes screenshots that are past keeping, and files no capture points to (left if a delete failed, or when
 * rows went with a job). One listing a day, as listing counts against the month's allowance: a page per 1,000 files.
 */
export async function sweepScreenshots(db: Db, now = new Date()): Promise<{ expired: number; orphans: number }> {
  if (!canStoreScreenshots()) return { expired: 0, orphans: 0 };
  const sentBefore = new Date(now.getTime() - KEEP_AFTER_SENT_DAYS * DAY_MS);
  const cameBefore = new Date(now.getTime() - KEEP_UNSENT_DAYS * DAY_MS);
  const old = await db.websiteCapture.findMany({
    where: { screenshotPath: { not: null }, OR: [{ job: { draftSentAt: { lt: sentBefore } } }, { screenshotAt: { lt: cameBefore } }] },
    select: { id: true, screenshotPath: true },
    take: CLEAN_PER_RUN,
  });
  if (old.length > 0) {
    await db.websiteCapture.updateMany({ where: { id: { in: old.map((row) => row.id) } }, data: NO_SCREENSHOT });
    await deleteBlobs(old.map((row) => row.screenshotPath));
  }

  const listed = (await listBlobs(`${process.env.VERCEL_ENV || 'local'}/screenshots/`)).filter((blob) => now.getTime() - blob.uploadedAt.getTime() > ORPHAN_AFTER_MS);
  const kept = new Set(await screenshotPaths(db, { screenshotPath: { in: listed.map((blob) => blob.pathname) } }));
  const orphans = listed.filter((blob) => !kept.has(blob.pathname)).map((blob) => blob.pathname);
  await deleteBlobs(orphans);
  return { expired: old.length, orphans: orphans.length };
}
