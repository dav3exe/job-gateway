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

/** The one place an error becomes `{ message, code }`: details stay in the server log. */
export function fail(error: unknown, action: string): NextResponse {
  if (error instanceof ApiError) return NextResponse.json({ message: error.message, code: error.code }, { status: error.status });
  if (error instanceof z.ZodError) {
    return NextResponse.json({ message: error.issues[0]?.message ?? 'Check the request.', code: 'VALIDATION_ERROR' }, { status: 400 });
  }
  console.error(`${action} failed:`, error instanceof Error ? `${error.name}: ${error.message}` : 'an unknown error');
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
