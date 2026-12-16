import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError } from './api-error';
import { db, type Db } from './db';
import { authMode, databaseUrl } from './env';
import { currentUserId } from './session';

/** Success: `{ data }`. Responses are per user, so never cached. */
export const ok = <T>(data: T, status = 200) => NextResponse.json({ data }, { status, headers: { 'Cache-Control': 'no-store' } });

export const noContent = () => new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

const MAX_BODY_CHARS = 1_000_000;

/** A request's JSON body, or null when it is not JSON. Postgres cannot store the NUL character, so it is dropped. */
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) throw new ApiError(413, 'TOO_LARGE', 'That is too much to send at once.');
  try {
    return JSON.parse(text, (_key, value: unknown) => (typeof value === 'string' ? value.replaceAll('\0', '') : value));
  } catch {
    return null;
  }
}

/** Neon stops answering for the rest of the month once the free plan is used up: 53000 (compute) or HTTP 402 (transfer). */
function isFreePlanUsedUp(error: unknown): boolean {
  for (let current = error, depth = 0; current instanceof Error && depth < 5; current = current.cause, depth += 1) {
    if ((current as { code?: unknown }).code === '53000' || /\b53000\b|\bstatus 402\b/.test(current.message)) return true;
  }
  return false;
}

/** The one place an error becomes `{ message, code }`: details stay in the server log. */
export function fail(error: unknown, action: string): NextResponse {
  if (error instanceof ApiError) return NextResponse.json({ message: error.message, code: error.code }, { status: error.status });
  if (error instanceof z.ZodError) {
    return NextResponse.json({ message: error.issues[0]?.message ?? 'Check the request.', code: 'VALIDATION_ERROR' }, { status: 400 });
  }
  console.error(`${action} failed:`, error instanceof Error ? `${error.name}: ${error.message}` : 'an unknown error');
  if (isFreePlanUsedUp(error)) {
    return NextResponse.json({ message: 'The free plan’s monthly limit is used up. This works again next month.', code: 'FREE_PLAN_LIMIT' }, { status: 503 });
  }
  return NextResponse.json({ message: 'Something went wrong on our side. Try again in a minute.', code: 'INTERNAL_ERROR' }, { status: 500 });
}

/**
 * For account routes: the signed-in account's id and the accounts database. Without accounts these routes
 * do not exist (404); signed out is 401.
 */
export async function requireAccount(): Promise<{ userId: string; db: Db }> {
  if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  const userId = await currentUserId();
  if (!userId) throw new ApiError(401, 'UNAUTHORIZED', 'Sign in first.');
  return { userId, db: db(databaseUrl()) };
}
