import 'server-only';
import { cookies } from 'next/headers';
import { sessionSecret } from '@/lib/env';
import { GatewayError } from '@/lib/gateway';
import { isValidSession, SESSION_COOKIE } from '@/lib/session-token';

/** For route handlers the browser calls: a 401 response when not signed in, otherwise null. */
export async function unauthorized(): Promise<Response | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (await isValidSession(token, sessionSecret())) return null;
  return Response.json({ message: 'Sign in first.', code: 'UNAUTHORIZED' }, { status: 401 });
}

/** A gateway error as `{ message, code }` with its status; anything else as a generic 500. */
export function errorResponse(error: unknown, fallback: string): Response {
  if (error instanceof GatewayError) return Response.json({ message: error.message, code: error.code }, { status: error.status });
  return Response.json({ message: fallback, code: 'INTERNAL_ERROR' }, { status: 500 });
}
