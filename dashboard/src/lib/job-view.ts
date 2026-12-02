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
  return line.length > 90 ? `${line.slice(0, 88)}…` : line;
}

export function jobCompany(job: Job): string | null {
  const company = job.extracted?.company;
  return typeof company === 'string' && company.trim() ? company.trim() : null;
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

/** Where a post came from: the group's own name, or how the user's second number sent it. */
export function originLabel(origin: { role: string | null; chatName?: string | null; isForwarded: boolean }): string {
  if (origin.role === 'self') return origin.isForwarded ? 'Forwarded by you' : 'Your note';
  if (origin.role === 'website') return origin.chatName?.trim() || 'Website';
  return origin.chatName?.trim() || 'Group';
}

export function sourceLabel(job: Job): string {
  const where = originLabel({ role: job.post.source, chatName: job.post.chatName, isForwarded: job.post.isForwarded });
  if (job.createdBy === 'agent') return `${where} · found by agent`;
  return job.post.type === 'image' ? `${where} · flyer` : where;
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
