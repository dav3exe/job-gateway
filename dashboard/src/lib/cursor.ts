import { z } from 'zod';
import { ApiError } from './api-error';

/** Position in a list sorted newest first: the last item's time and id (the gateway's cursor format). */
export interface Cursor {
  at: Date;
  id: string;
}

const cursorSchema = z.object({ at: z.iso.datetime(), id: z.string().min(1).max(64) });

export function encodeCursor({ at, id }: Cursor): string {
  return Buffer.from(JSON.stringify({ at: at.toISOString(), id })).toString('base64url');
}

export function decodeCursor(value: string): Cursor {
  try {
    const { at, id } = cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
    return { at: new Date(at), id };
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid cursor. Use the nextCursor value from the previous page.');
  }
}

/** One page out of `limit + 1` rows: the extra row only says that more exist. */
export function pageOf<Row extends { id: string }>(rows: Row[], limit: number, at: (row: Row) => Date): { page: Row[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { page, nextCursor: rows.length > limit && last ? encodeCursor({ at: at(last), id: last.id }) : null };
}
