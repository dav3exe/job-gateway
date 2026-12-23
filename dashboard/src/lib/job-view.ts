import { charCount, firstChars } from '@/lib/text';
import type { Job } from '@/schemas/gateway.schema';

/** A one-line title for a post: the agent's extracted role when it gave one, else the first meaningful line. */
export function jobTitle(job: Job): string {
  const role = job.extracted?.role;
  if (typeof role === 'string' && role.trim()) return role.trim();
  const source = [job.post.text, job.post.ocrText].find((text) => text?.trim()) ?? '';
  const line = source
    .split('\n')
    .map((part) => part.replace(/[*_~]/g, '').trim())
    .find((part) => part.length > 3);
  if (!line) return job.post.type === 'image' ? 'Image post without readable text' : 'Post without text';
  return charCount(line) > 90 ? `${firstChars(line, 88)}…` : line;
}

export function jobCompany(job: Job): string | null {
  const company = job.extracted?.company;
  return typeof company === 'string' && company.trim() ? company.trim() : null;
}

/** Where the job is (a city, "Remote"), when the agent or the listing gave one. */
export function jobLocation(job: Job): string | null {
  const location = job.extracted?.location;
  return typeof location === 'string' && location.trim() ? location.trim() : null;
}

/** How to apply, in the order a person would try it: the listing page first for website jobs. */
export function applyRoute(job: Job): { kind: 'link' | 'email' | 'none'; value: string } {
  if (job.post.url) return { kind: 'link', value: job.post.url };
  const [link] = job.post.links;
  if (link) return { kind: 'link', value: link };
  const [email] = job.post.emails;
  if (email) return { kind: 'email', value: email };
  return { kind: 'none', value: 'Not stated' };
}

/** The gateway names the linked number's own WhatsApp chat this (src/services/ingest.service.ts); Telegram has Saved Messages. */
const OWN_NUMBER = 'Yourself';

/** A chat with yourself: your own number, or another WhatsApp number of yours that you send things from. */
export function selfChatName(chat: { name: string | null; platform: string }): string {
  if (chat.platform === 'telegram') return chat.name ?? 'Saved Messages';
  return chat.name === OWN_NUMBER ? OWN_NUMBER : 'Your other number';
}

/** Where a post came from: the group's own name, or how the owner sent it to themselves. */
export function originLabel(origin: { role: string | null; chatName?: string | null; isForwarded: boolean }): string {
  if (origin.role === 'self') return origin.isForwarded ? 'Forwarded by you' : 'Your note';
  if (origin.role === 'website') return origin.chatName?.trim() || 'Website';
  return origin.chatName?.trim() || 'Group';
}

/** Where a post was found: the chat or site, and whether the agent found it or it was a flyer. */
export function foundIn(job: Job): string {
  const where = originLabel({ role: job.post.source, chatName: job.post.chatName, isForwarded: job.post.isForwarded });
  return job.post.type === 'image' ? `${where} · flyer` : where;
}

/** Where a post came from, led by "Opportunity" for a lead to reach out to rather than apply to. */
export function sourceLabel(job: Job): string {
  const label = foundIn(job);
  return job.kind === 'opportunity' ? `Opportunity · ${label}` : label;
}

/** A link for an opportunity's contact: an email, an X handle (@name) or a site. Anything else stays text. */
export function contactHref(contact: string): string | null {
  const value = contact.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  const handle = /^@([A-Za-z0-9_]{1,15})$/.exec(value);
  if (handle) return `https://x.com/${handle[1] ?? ''}`;
  return value.includes('.') && !/\s/.test(value) ? safeHref(value) : null;
}

/** Only http(s) links become anchors; anything else stays text. */
export function safeHref(link: string): string | null {
  const withScheme = /^https?:\/\//i.test(link) ? link : `https://${link}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
