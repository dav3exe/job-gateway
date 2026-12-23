import 'server-only';

/**
 * The look of every email the site sends (M1-5), drawn to match the dashboard: the ink top bar with the JG logo,
 * one white module headed by the red tab, ruled rows, the red button. Mail apps ignore most CSS, so it is tables
 * and inline styles only, and the site's own font gives way to the system one (Segoe UI, Helvetica, Arial).
 */

const INK = '#111111';
const RED = '#e60012';
const PAGE = '#f7f8fa';
const LINE = '#d0d0d6';
const SOFT = '#e0e0e0';
const MUTED = '#6e6e6e';
const BAR_TEXT = '#c8c8cc';
const FONT = "'Segoe UI',Helvetica,Arial,sans-serif";

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

export interface EmailRow {
  title: string;
  meta?: string;
  badge?: 'waiting' | 'new';
}

export interface EmailButton {
  label: string;
  url: string;
  primary?: boolean;
}

/** The pieces an email's body is made of, in order. All text is plain and escaped here. */
export type EmailBlock =
  | { kind: 'text'; text: string }
  | { kind: 'rows'; rows: EmailRow[]; more?: string }
  | { kind: 'counts'; cells: { label: string; value: number; red?: boolean }[] }
  | { kind: 'box'; title: string; text: string; button?: EmailButton }
  | { kind: 'list'; title: string; items: string[] }
  | { kind: 'link'; label: string; url: string }
  | { kind: 'step'; title: string; text: string; button?: EmailButton; link?: { label: string; url: string } }
  | { kind: 'buttons'; buttons: EmailButton[] };

export interface EmailContent {
  /** The grey line mail apps show after the subject. */
  preheader: string;
  /** Small words at the right of the top bar, such as "Draft waiting". */
  label: string;
  /** The module's head, and an optional short aside at its right ("7 drafts"). Without one the headline starts it. */
  title?: string;
  aside?: string;
  headline: string;
  blocks: EmailBlock[];
  /** Why this person gets it, before the "turn off" links. */
  why: string;
}

const text = (value: string, style = '') =>
  `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.55;color:${INK};${style}">${escapeHtml(value)}</p>`;

function button({ label, url, primary = true }: EmailButton): string {
  const colours = primary ? `background:${RED};border:1px solid ${RED};color:#ffffff` : `background:#ffffff;border:1px solid ${INK};color:${INK}`;
  return `<a href="${escapeHtml(url)}" style="display:inline-block;${colours};border-radius:2px;padding:11px 20px;font-family:${FONT};font-size:14px;font-weight:700;line-height:1.2;text-decoration:none">${escapeHtml(label)}</a>`;
}

function badge(kind: EmailRow['badge'], rule: string): string {
  if (!kind) return '';
  const [word, colour] = kind === 'new' ? ['NEW', RED] : ['Waiting', INK];
  return `<td width="76" align="right" valign="middle" style="${rule}padding:10px 12px 10px 0"><span style="display:inline-block;min-width:60px;background:${colour};color:#ffffff;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.02em;padding:1px 6px;text-align:center">${word}</span></td>`;
}

function block(item: EmailBlock): string {
  switch (item.kind) {
    case 'text':
      return text(item.text);
    case 'rows': {
      const rows = item.rows.map((row, index) => {
        const rule = index === 0 ? '' : `border-top:1px solid ${SOFT};`;
        const meta = row.meta ? `<br><span style="font-size:13px;font-weight:400;color:${MUTED}">${escapeHtml(row.meta)}</span>` : '';
        return `<tr><td style="${rule}padding:10px 12px;font-family:${FONT};font-size:15px;line-height:1.4;font-weight:700;color:${INK}">${escapeHtml(row.title)}${meta}</td>${badge(row.badge, rule)}</tr>`;
      });
      if (item.more) rows.push(`<tr><td colspan="2" style="border-top:1px solid ${SOFT};padding:10px 12px;font-family:${FONT};font-size:13px;color:${MUTED}">${escapeHtml(item.more)}</td></tr>`);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-collapse:collapse">${rows.join('')}</table>`;
    }
    case 'counts': {
      const width = Math.floor(100 / item.cells.length);
      const cells = item.cells.map((cell, index) => {
        const colour = cell.red && cell.value > 0 ? RED : INK;
        const rule = index === 0 ? '' : `border-left:1px solid ${LINE};`;
        return `<td width="${String(width)}%" valign="top" style="${rule}padding:12px 14px;font-family:${FONT}"><span style="display:inline-block;width:4px;height:12px;background:${cell.red ? RED : INK};vertical-align:middle"></span> <span style="font-size:12px;font-weight:700;color:${INK};vertical-align:middle">${escapeHtml(cell.label)}</span><br><span style="font-size:28px;font-weight:700;line-height:1.3;color:${colour};font-variant-numeric:tabular-nums">${String(cell.value)}</span></td>`;
      });
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-collapse:collapse"><tr>${cells.join('')}</tr></table>`;
    }
    case 'box':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${INK};border-collapse:collapse"><tr><td style="padding:14px 16px">${text(item.title, 'font-weight:700')}${text(item.text, 'font-size:14px;line-height:1.5;padding-top:6px')}${item.button ? `<div style="padding-top:12px">${button(item.button)}</div>` : ''}</td></tr></table>`;
    case 'list': {
      const items = item.items.map((entry) => `<li style="margin:0 0 6px;font-family:${FONT};font-size:15px;line-height:1.5;color:${INK}">${escapeHtml(entry)}</li>`).join('');
      return `<p style="margin:0 0 8px;font-family:${FONT};font-size:16px;font-weight:700;color:${INK}"><span style="display:inline-block;width:4px;height:12px;background:${RED};vertical-align:middle"></span>&nbsp; ${escapeHtml(item.title)}</p><ul style="margin:0;padding-left:20px">${items}</ul>`;
    }
    case 'link':
      return `<p style="margin:0;font-family:${FONT};font-size:14px"><a href="${escapeHtml(item.url)}" style="color:${INK};font-weight:700;text-decoration:underline">${escapeHtml(item.label)}</a></p>`;
    case 'step': {
      const link = item.link ? `<p style="margin:0;padding-top:6px;font-family:${FONT};font-size:14px"><a href="${escapeHtml(item.link.url)}" style="color:${INK};text-decoration:underline">${escapeHtml(item.link.label)}</a></p>` : '';
      return `<div style="border-top:1px solid ${SOFT};padding-top:16px">${text(item.title, 'font-weight:700')}${text(item.text, 'font-size:14px;line-height:1.5;padding-top:2px')}${item.button ? `<div style="padding-top:12px">${button(item.button)}</div>` : ''}${link}</div>`;
    }
    case 'buttons':
      return `<div style="padding-top:4px">${item.buttons.map(button).join('&nbsp; ')}</div>`;
  }
}

/** The whole email. `site` is the site's address; the logo is served from it (public/logo.png). */
export function renderEmail(content: EmailContent, links: { site: string; unsubscribe: string | null; settings: string }): string {
  const body = [`<h1 style="margin:0;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:700;color:${INK}">${escapeHtml(content.headline)}</h1>`, ...content.blocks.map(block)]
    .map((part) => `<tr><td style="padding:0 16px 16px">${part}</td></tr>`)
    .join('');
  const aside = content.aside ? `<td align="right" style="padding:9px 16px;font-family:${FONT};font-size:12px;color:${MUTED};border-bottom:1px solid ${LINE}">${escapeHtml(content.aside)}</td>` : '';
  // An email sent once has nothing to turn off.
  const choices = links.unsubscribe === null ? '' : ` <a href="${escapeHtml(links.unsubscribe)}" style="color:${MUTED};text-decoration:underline">Turn these emails off</a> · <a href="${escapeHtml(links.settings)}" style="color:${MUTED};text-decoration:underline">Notification settings</a>`;
  const host = links.site.replace(/^https?:\/\//, '');
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta name="color-scheme" content="light"><title>${escapeHtml(content.headline)}</title></head>`,
    `<body style="margin:0;padding:0;background:${PAGE}">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preheader)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PAGE}" style="background:${PAGE}"><tr><td align="center" style="padding:24px 12px">`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;border-collapse:collapse">',
    // The top bar.
    `<tr><td bgcolor="${INK}" style="background:${INK};padding:10px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`,
    `<td valign="middle"><img src="${escapeHtml(links.site)}/logo.png" width="56" height="56" alt="" style="display:inline-block;vertical-align:middle;border:1px solid ${MUTED};border-radius:4px">&nbsp;&nbsp;<span style="font-family:${FONT};font-size:19px;font-weight:700;color:#ffffff;vertical-align:middle">Job Gateway</span></td>`,
    `<td align="right" valign="middle" style="font-family:${FONT};font-size:12px;color:${BAR_TEXT}">${escapeHtml(content.label)}</td>`,
    '</tr></table></td></tr>',
    // The module.
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${LINE};border-top:0">`,
    content.title === undefined ? '' : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td style="padding:9px 16px;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:14px;font-weight:700;color:${INK}"><span style="display:inline-block;width:4px;height:14px;background:${RED};vertical-align:middle"></span>&nbsp; <span style="vertical-align:middle">${escapeHtml(content.title)}</span></td>${aside}</tr></table>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td style="height:24px;line-height:24px;font-size:0">&nbsp;</td></tr>${body}<tr><td style="height:8px;line-height:8px;font-size:0">&nbsp;</td></tr></table>`,
    '</td></tr>',
    // The footer.
    `<tr><td style="padding:16px 4px 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED}">${escapeHtml(content.why)}${choices}<br>Job Gateway · ${escapeHtml(host)}</td></tr>`,
    '</table></td></tr></table></body></html>',
  ].join('');
}
