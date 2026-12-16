'use server';

import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { authMode, passwordHash } from '@/lib/env';
import { createSession } from '@/lib/session';
import { loginSchema, type LoginInput, type LoginResult } from '@/schemas/login.schema';

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
/** One user on one machine, so an in-process counter is enough to slow down guessing. */
const failures: number[] = [];

/** Password mode: the one owner password from set-password. */
export async function login(input: LoginInput): Promise<LoginResult> {
  if (authMode() !== 'password') return { ok: false, message: 'Sign in with Google.' };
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
