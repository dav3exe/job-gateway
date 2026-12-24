import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ACCOUNT_DELETED, accountDeleted, ApiError } from './api-error';
import { db, type Db } from './db';
import { authMode, databaseUrl } from './env';
import type { SavedGateway } from '@/generated/prisma/client';
import { currentUserId } from './session';
import { SESSION_COOKIE } from './session-token';
import { agentOfKey, bearerToken, ranLately, startRun, type AgentKeyRow } from '@/services/agent-key.service';
import { gatewayOfKey } from '@/services/sync-key.service';
import { copyState, goToGateway } from '@/services/website-changes.service';
import type { Caller } from '@/services/website-sources.service';

/** Success: `{ data }`. Responses are per user, so never cached. */
export const ok = <T>(data: T, status = 200) => NextResponse.json({ data }, { status, headers: { 'Cache-Control': 'no-store' } });

export const noContent = () => new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

const MAX_BODY_CHARS = 1_000_000;

/** A request's JSON body, or null when it is not JSON. Postgres cannot store the NUL character, so it is dropped. */
export async function readJson(request: Request, maxChars = MAX_BODY_CHARS): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxChars) throw new ApiError(413, 'TOO_LARGE', 'That is too much to send at once.');
  try {
    return JSON.parse(text, (_key, value: unknown) => (typeof value === 'string' ? value.replaceAll('\0', '') : value));
  } catch {
    return null;
  }
}

/**
 * A request's raw body, refused past `max` bytes: by its Content-Length first, then while reading, since a caller
 * can leave the header out or send more than it says.
 */
export async function readBytes(request: Request, max: number, tooLarge: () => ApiError): Promise<Buffer> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > max) throw tooLarge();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Neon stops answering for the rest of the month once the free plan is used up: 53000 (compute) or HTTP 402 (transfer). */
function isFreePlanUsedUp(error: unknown): boolean {
  for (let current = error, depth = 0; current instanceof Error && depth < 5; current = current.cause, depth += 1) {
    if ((current as { code?: unknown }).code === '53000' || /\b53000\b|\bstatus 402\b/.test(current.message)) return true;
  }
  return false;
}

/** The one place an error becomes a message and a code: details stay in the server log. */
export function describeError(error: unknown, action: string): { status: number; code: string; message: string } {
  if (error instanceof ApiError) return { status: error.status, code: error.code, message: error.message };
  if (error instanceof z.ZodError) {
    return { status: 400, code: 'VALIDATION_ERROR', message: error.issues[0]?.message ?? 'Check the request.' };
  }
  console.error(`${action} failed:`, error instanceof Error ? `${error.name}: ${error.message}` : 'an unknown error');
  if (isFreePlanUsedUp(error)) {
    return { status: 503, code: 'FREE_PLAN_LIMIT', message: 'The free plan’s monthly limit is used up. This works again next month.' };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Try again in a minute.' };
}

/** An error as `{ message, code }`. */
export function fail(error: unknown, action: string): NextResponse {
  const { status, code, message } = describeError(error, action);
  const response = NextResponse.json({ message, code }, { status });
  if (code === ACCOUNT_DELETED) response.cookies.delete(SESSION_COOKIE);
  return response;
}

/**
 * For account routes: the signed-in account's id and the accounts database. Without accounts these routes
 * do not exist (404); signed out is 401, and so is a session whose account was deleted in another browser, which
 * `fail` then ends here too.
 */
export async function requireAccount(): Promise<{ userId: string; db: Db }> {
  if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  const userId = await currentUserId();
  if (!userId) throw new ApiError(401, 'UNAUTHORIZED', 'Sign in first.');
  const accounts = db(databaseUrl());
  if (!(await accounts.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw accountDeleted();
  return { userId, db: accounts };
}

/** An agent and what it may do now. */
interface Agent {
  agent: AgentKeyRow;
  db: Db;
  /** False once a gateway holds the jobs, unless that has been away for a day: only its last run may still be recorded. */
  mayWork: boolean;
  /** While a gateway is away: drafts approved before are its own agent's to send, so this one is not given them. */
  approvedAfter?: Date;
}

/** The agent whose key a request carries, and the accounts database. */
export async function requireAgent(header: string): Promise<Agent> {
  if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  const accounts = db(databaseUrl());
  const agent = await agentOfKey(accounts, bearerToken(header));
  const copy = await copyState(accounts, agent.userId);
  if (copy.state === 'own') return { agent, db: accounts, mayWork: true };
  if (copy.state === 'copy' && copy.away) return { agent, db: accounts, mayWork: true, approvedAfter: copy.gateway.syncedAt ?? undefined };
  // It was at work when the gateway came back: what it already did still has to be written down.
  if (!ranLately(agent)) throw goToGateway();
  return { agent, db: accounts, mayWork: false };
}

/** The gateway whose sync key a request carries (/api/sync). */
export async function requireGateway(request: Request): Promise<{ gateway: SavedGateway; db: Db }> {
  if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  const accounts = db(databaseUrl());
  return { gateway: await gatewayOfKey(accounts, bearerToken(request.headers.get('authorization') ?? '')), db: accounts };
}

/**
 * For /api/v1: the signed-in owner, or their agent with its key. A request that carries a key is judged by the key
 * alone, so a wrong key is never rescued by a session cookie.
 *
 * An agent's `work` belongs to a run, so it starts one or needs one open. A `record` says what was already done with
 * a job and is always accepted: refused, an application sent as the hour ended would be sent again the next day.
 */
export async function requireCaller(request: Request, use: 'work' | 'record' = 'work'): Promise<{ userId: string; db: Db; caller: Caller; approvedAfter?: Date }> {
  const header = request.headers.get('authorization');
  if (header === null) return { ...(await requireAccount()), caller: 'owner' };
  const { agent, db: accounts, mayWork, approvedAfter } = await requireAgent(header);
  if (use === 'work') {
    if (!mayWork) throw goToGateway();
    await startRun(accounts, agent);
  }
  return { userId: agent.userId, db: accounts, caller: 'agent', approvedAfter };
}

/** For what only the owner does: approving, removing, instructions. An agent's key is 403, whatever else it sends. */
export async function requireOwner(request: Request): Promise<{ userId: string; db: Db }> {
  const { userId, db: accounts, caller } = await requireCaller(request, 'record');
  if (caller !== 'owner') throw new ApiError(403, 'FORBIDDEN', 'Only the owner can do this, on the dashboard.');
  return { userId, db: accounts };
}
