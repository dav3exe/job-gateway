// Copied from src/lib/mail-servers.ts by scripts/copy-shared.mjs. Edit it there.
/**
 * Mail servers the gateway knows from an email address, so most people never type one. Only providers
 * whose IMAP server takes the full address and an app password are listed (checked 6 Dec 2026):
 * - Gmail: imap.gmail.com, 993 (Google app passwords).
 * - Yahoo: imap.mail.yahoo.com, 993 (help.yahoo.com/kb/SLN3697.html; Yahoo app passwords).
 * Left out on purpose: Outlook.com and Hotmail (Microsoft turned off password sign-in for IMAP; OAuth is
 * required, which the gateway does not do) and iCloud (Apple's usual IMAP username is the part before
 * the @, not the full address the gateway signs in with). Other addresses give their server themselves.
 * Copied to dashboard/src/shared by scripts/copy-shared.mjs, so the website suggests the same servers.
 */

export interface MailServer {
  provider: string;
  host: string;
  port: number;
}

const GMAIL: MailServer = { provider: 'Gmail', host: 'imap.gmail.com', port: 993 };
const YAHOO: MailServer = { provider: 'Yahoo', host: 'imap.mail.yahoo.com', port: 993 };

const BY_DOMAIN: Record<string, MailServer> = {
  'gmail.com': GMAIL,
  'googlemail.com': GMAIL,
  'yahoo.com': YAHOO,
  'ymail.com': YAHOO,
  'rocketmail.com': YAHOO,
};

/** The known mail server for an address, or null when the address's provider is not one of the above. */
export function mailServerFor(address: string): MailServer | null {
  const domain = address.trim().toLowerCase().split('@')[1];
  return (domain && BY_DOMAIN[domain]) || null;
}
