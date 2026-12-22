import { ImapFlow } from 'imapflow';
import { decrypt } from '../lib/crypto.js';
import { safeReason } from '../lib/errors.js';
import type { EmailAccount } from '../models/email-account.model.js';

/** Signs in to an inbox. The caller logs out. */
export async function connectInbox(account: Pick<EmailAccount, 'address' | 'host' | 'port' | 'password'>, encryptionKey: Buffer): Promise<ImapFlow> {
  let password: string;
  try {
    password = decrypt(account.password, encryptionKey);
  } catch {
    // Happens when AUTH_ENCRYPTION_KEY changed after the password was saved.
    throw new Error('The saved app password cannot be read. Enter it again.');
  }
  const client = new ImapFlow({
    host: account.host,
    port: account.port,
    secure: true,
    auth: { user: account.address, pass: password },
    logger: false,
  });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(signInProblem(error), { cause: error });
  }
  return client;
}

/** Why signing in failed, in words for the owner: the mail library says "Command failed" or a network code. */
export function signInProblem(error: unknown): string {
  const { authenticationFailed, code } = (typeof error === 'object' && error !== null ? error : {}) as { authenticationFailed?: unknown; code?: unknown };
  if (authenticationFailed === true) return "Can't sign in. Your app password may have changed.";
  if (typeof code === 'string' && /^(?:E[A-Z_]+|CONNECT_TIMEOUT|GREETING_TIMEOUT|NoConnection)$/.test(code)) {
    return "Can't reach the mail server. Check your internet connection, or the mail server's name.";
  }
  return safeReason(error);
}
