import type { Response } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';

export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFIRMATION_REQUIRED'
  | 'WHATSAPP_UNAVAILABLE'
  | 'TELEGRAM_UNAVAILABLE'
  | 'BUSY'
  | 'RATE_LIMITED'
  | 'PAIRING_FAILED'
  | 'ACCOUNT_LINK_REQUIRED'
  | 'FEATURE_UNAVAILABLE'
  | 'FEATURE_UNSUPPORTED'
  | 'INTERNAL_ERROR';

/** An error that is safe to show to the API caller. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found.`);

/**
 * An error message safe to log or store: URLs (WhatsApp media links carry file paths and tokens)
 * are replaced, and the text is cut to a readable length.
 */
export function safeReason(error: unknown, maxLength = 200): string {
  const message = error instanceof Error ? error.message : 'unknown error';
  return message.replace(/https?:\/\/\S+/gi, '[url]').slice(0, maxLength);
}

/**
 * The one place errors become responses: `{ message, code }` with the right status.
 * Unknown errors are logged in full and answered with a generic 500.
 */
export function sendError(res: Response, error: unknown, logger: Logger): void {
  if (error instanceof AppError) {
    res.status(error.status).json({ message: error.message, code: error.code });
    return;
  }
  if (error instanceof ZodError) {
    const fields = error.issues.map((issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`);
    res.status(400).json({ message: `Invalid request. ${fields.join('; ')}`, code: 'VALIDATION_ERROR' });
    return;
  }
  logger.error({ err: error }, 'Unhandled API error');
  res.status(500).json({ message: 'Something went wrong.', code: 'INTERNAL_ERROR' });
}
