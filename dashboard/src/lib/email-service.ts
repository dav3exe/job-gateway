/**
 * Which email service an alert inbox belongs to, so its row can show that service's logo
 * (dashboard/public/email-services/<service>.png, bundled at Tolu's choice on 10 Dec 2026). Any other
 * service, or a logo that fails to load, keeps the envelope icon.
 *
 * Where each logo came from (10 Dec 2026, resized to 64 px PNG; the services' own marks, used only to
 * name the service an inbox belongs to):
 * - gmail: www.gstatic.com/images/branding/product/2x/gmail_2020q4_48dp.png
 * - outlook: res.cdn.office.net/assets/mail/pwa/v1/pngs/apple-touch-icon.png
 * - yahoo: the icon of mail.yahoo.com (32 px source)
 * - icloud: the icon of www.icloud.com/mail
 * - proton: the icon of proton.me/mail
 * - zoho: the icon of www.zoho.com/mail/
 */
export type EmailService = 'gmail' | 'outlook' | 'yahoo' | 'icloud' | 'proton' | 'zoho';

/**
 * Mail servers, then address domains, of each service: only these exact names, so an unrelated domain that
 * merely starts the same way (zoho.example) keeps the envelope. Google Workspace and Microsoft 365 on their
 * own domains are found by the server.
 */
const SERVICES: Record<EmailService, { hosts: string[]; domains: string[] }> = {
  gmail: { hosts: ['imap.gmail.com', 'imap.googlemail.com'], domains: ['gmail.com', 'googlemail.com'] },
  outlook: {
    hosts: ['outlook.office365.com', 'outlook.office.com', 'imap-mail.outlook.com'],
    domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.co.uk', 'hotmail.co.uk', 'live.co.uk', 'hotmail.fr', 'live.fr', 'outlook.fr', 'hotmail.de', 'outlook.de'],
  },
  yahoo: {
    hosts: ['imap.mail.yahoo.com'],
    domains: ['yahoo.com', 'ymail.com', 'rocketmail.com', 'yahoo.co.uk', 'yahoo.fr', 'yahoo.de', 'yahoo.ca', 'yahoo.com.au', 'yahoo.co.in', 'yahoo.com.ng'],
  },
  icloud: { hosts: ['imap.mail.me.com'], domains: ['icloud.com', 'me.com', 'mac.com'] },
  // Proton Mail is read through Proton Bridge on this computer, so only the address says it is Proton.
  proton: { hosts: [], domains: ['proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me'] },
  zoho: { hosts: ['imap.zoho.com', 'imappro.zoho.com', 'imap.zoho.eu', 'imap.zoho.in', 'imap.zoho.com.au'], domains: ['zoho.com', 'zohomail.com', 'zoho.eu', 'zoho.in', 'zohomail.eu', 'zohomail.in'] },
};

/** The email service an inbox belongs to, from its mail server or else its address; null when unknown. */
export function emailServiceOf(host: string, address: string): EmailService | null {
  const server = host.trim().toLowerCase();
  const domain = address.trim().toLowerCase().split('@').pop() ?? '';
  const services = Object.keys(SERVICES) as EmailService[];
  return services.find((service) => SERVICES[service].hosts.includes(server)) ?? services.find((service) => SERVICES[service].domains.includes(domain)) ?? null;
}

/** The address of the service's bundled logo. */
export function emailServiceLogo(service: EmailService): string {
  return `/email-services/${service}.png`;
}
