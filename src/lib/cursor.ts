import { z } from 'zod';
import { AppError } from './errors.js';

/** Position in a list sorted newest first: the last item's sort time and id (tie-breaker). */
export interface Cursor {
  at: Date;
  id: string;
}

const cursorSchema = z.object({ at: z.iso.datetime(), id: z.string().min(1).max(64) });

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ at: cursor.at.toISOString(), id: cursor.id })).toString('base64url');
}

export function decodeCursor(value: string): Cursor {
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
    return { at: new Date(parsed.at), id: parsed.id };
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid cursor. Use the nextCursor value from the previous page.');
  }
}
