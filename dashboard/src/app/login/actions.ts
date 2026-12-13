'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError } from '@/lib/api-error';
import { db } from '@/lib/db';
import { authMode, databaseUrl, passwordHash } from '@/lib/env';
import { createSession } from '@/lib/session';
import { signInSchema, signUpSchema, type AccountFormResult, type SignInInput, type SignUpInput } from '@/schemas/account.schema';
import { loginSchema, type LoginInput, type LoginResult } from '@/schemas/login.schema';
import { signIn, signUp } from '@/services/account.service';
import { assertAttemptsLeft, clearAttempts, noteAttempt } from '@/services/auth-attempts.service';

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
/** One user on one machine, so an in-process counter is enough to slow down guessing. */
const failures: number[] = [];

/** Password mode: the one owner password from set-password. */
export async function login(input: LoginInput): Promise<LoginResult> {
  if (authMode() !== 'password') return { ok: false, message: 'Sign in with your email and password.' };
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the password.' };

  const now = Date.now();
  while (failures.length > 0 && (failures[0] ?? 0) < now - WINDOW_MS) failures.shift();
  if (failures.length >= MAX_ATTEMPTS) {
    return { ok: false, message: 'Too many wrong attempts. Wait 15 minutes, then try again.' };
  }

  const matches = await bcrypt.compare(parsed.data.password, passwordHash());
  if (!matches) {
    failures.push(now);
    return { ok: false, message: 'That password is not right.' };
  }

  failures.length = 0;
  await createSession('owner');
  redirect('/');
}

/** The visitor's address as the host reports it (Vercel sets x-forwarded-for), for rate limits only. */
async function clientAddress(): Promise<string> {
  const forwarded = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded && forwarded.length <= 64 ? forwarded : 'unknown';
}

/** What failed, for the server log, without dumping objects that may carry request data. */
function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  // The Neon driver reports a failed connection as a WebSocket ErrorEvent.
  if (typeof error === 'object' && error !== null && 'type' in error) return `the database connection failed (${String(error.type)})`;
  return 'an unknown error';
}

/** Turns a refusal into the form's message; anything unexpected is logged and shown plainly. */
function formError(error: unknown, action: string): AccountFormResult {
  if (error instanceof ApiError) return { ok: false, message: error.message };
  console.error(`${action} failed:`, describe(error));
  return { ok: false, message: 'Something went wrong on our side. Try again in a minute.' };
}

const SIGN_IN_LIMIT = 10;
const SIGN_UP_LIMIT = 5;

/** Accounts mode: email and password. */
export async function signInWithEmail(input: SignInInput): Promise<AccountFormResult> {
  if (authMode() !== 'accounts') return { ok: false, message: 'This dashboard signs in with its password.' };
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the email and password.' };

  const emailKey = `signin:email:${parsed.data.email}`;
  const keys = [emailKey, `signin:ip:${await clientAddress()}`];
  try {
    const accounts = db(databaseUrl());
    await assertAttemptsLeft(accounts, keys, SIGN_IN_LIMIT);
    let userId: string;
    try {
      ({ userId } = await signIn(accounts, parsed.data));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') await noteAttempt(accounts, keys);
      throw error;
    }
    await clearAttempts(accounts, emailKey);
    await createSession(`user:${userId}`);
  } catch (error) {
    return formError(error, 'Sign-in');
  }
  redirect('/');
}

/** Accounts mode: a new account, signed in at once. Every try counts toward the address's limit. */
export async function signUpWithEmail(input: SignUpInput): Promise<AccountFormResult> {
  if (authMode() !== 'accounts') return { ok: false, message: 'This dashboard has no accounts to create.' };
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the email and password.' };

  const keys = [`signup:ip:${await clientAddress()}`];
  try {
    const accounts = db(databaseUrl());
    await assertAttemptsLeft(accounts, keys, SIGN_UP_LIMIT);
    await noteAttempt(accounts, keys);
    const { userId } = await signUp(accounts, parsed.data);
    await createSession(`user:${userId}`);
  } catch (error) {
    return formError(error, 'Sign-up');
  }
  redirect('/');
}
