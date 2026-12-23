import 'server-only';

/**
 * The look of every email the site sends (M1-5, redrawn on 23 Dec 2026 to match the dashboard): the ink top bar with
 * the JG mark, one white module that opens on its headline, and parts set apart by thin rules. Mail apps ignore most
 * CSS, so it is tables and inline styles, and the site's own font gives way to the system one. The inline styles are
 * for a phone, where mail apps already leave their own room at the sides, so nothing here adds more outside the
 * module; WIDE gives it air where there is room, in the mail apps that read it.
 */

const INK = '#111111';
const RED = '#e60012';
const PAGE = '#f6f6f8';
const LINE = '#dedee4';
const SOFT = '#ebebef';
const EDGE = '#c2c2ca';
const MUTED = '#63636b';
const FONT = "'Segoe UI',-apple-system,Helvetica,Arial,sans-serif";
const WIDTH = 640;

const WIDE = [
  '@media (min-width:600px){',
  '.side{padding-left:40px!important;padding-right:40px!important}',
  '.top{padding-top:36px!important}',
  '.end{padding-bottom:40px!important}',
  '.around{padding-top:24px!important}',
  '.headline{font-size:28px!important}',
  '.button{width:auto!important}',
  '}',
].join('');

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

/** One job or draft. The whole row is its link, which also keeps mail apps from turning an address in it blue. */
export interface EmailRow {
  title: string;
  meta?: string;
  url: string;
}

export interface EmailLink {
  label: string;
  url: string;
}

export interface EmailButton extends EmailLink {
  /** False for the second one: white instead of red. */
  primary?: boolean;
}

/** The pieces an email's body is made of, in order. All text is plain and escaped here. */
export type EmailBlock =
  | { kind: 'text'; text: string }
  | { kind: 'rows'; rows: EmailRow[]; more?: string }
  | { kind: 'counts'; cells: { label: string; value: number; red?: boolean }[] }
  /** A part under its own small title: a step, a list, a note. */
  | { kind: 'part'; title: string; text?: string; items?: string[]; button?: EmailButton; links?: EmailLink[] }
  | { kind: 'buttons'; buttons: EmailButton[] };

export interface EmailContent {
  /** The grey line mail apps show after the subject. */
  preheader: string;
  headline: string;
  /** Something waits for the owner: the red line under the top bar, as on the dashboard. */
  needsOwner?: boolean;
  blocks: EmailBlock[];
  /** Why this person gets it, before the "turn off" links. */
  why: string;
}

const table = (inner: string, attributes = 'width="100%"', style = '') =>
  `<table role="presentation" ${attributes} cellpadding="0" cellspacing="0" style="border-collapse:collapse${style}">${inner}</table>`;

const paragraph = (value: string, style: string) => `<p style="margin:0;font-family:${FONT};color:${INK};${style}">${escapeHtml(value)}</p>`;

/** Fills the width on a phone, and is as wide as its words where there is room. */
function button({ label, url, primary = true }: EmailButton): string {
  const [fill, edge, colour] = primary ? [RED, RED, '#ffffff'] : ['#ffffff', EDGE, INK];
  const link = `<a href="${escapeHtml(url)}" style="display:block;padding:14px 22px;font-family:${FONT};font-size:15px;font-weight:700;line-height:1.2;color:${colour};text-align:center;text-decoration:none">${escapeHtml(label)}</a>`;
  return table(`<tr><td align="center" bgcolor="${fill}" style="background:${fill};border:1px solid ${edge};border-radius:2px">${link}</td></tr>`, 'width="100%" class="button"', ';border-collapse:separate');
}

const textLink = ({ label, url }: EmailLink) =>
  `<p style="margin:0;padding-top:8px;font-family:${FONT};font-size:15px;line-height:1.4"><a href="${escapeHtml(url)}" style="color:${INK};font-weight:600;text-decoration:underline">${escapeHtml(label)}</a></p>`;

function block(item: EmailBlock): string {
  switch (item.kind) {
    case 'text':
      return paragraph(item.text, 'font-size:16px;line-height:1.55');
    case 'rows': {
      const rows = item.rows.map((row) => {
        const meta = row.meta ? `<br><span style="font-size:14px;font-weight:400;color:${MUTED}">${escapeHtml(row.meta)}</span>` : '';
        return `<tr><td style="border-top:1px solid ${SOFT}"><a href="${escapeHtml(row.url)}" style="display:block;padding:14px 0;font-family:${FONT};font-size:16px;line-height:1.4;font-weight:700;color:${INK};text-decoration:none;word-break:break-word">${escapeHtml(row.title)}${meta}</a></td></tr>`;
      });
      if (item.more) rows.push(`<tr><td style="border-top:1px solid ${SOFT};padding:12px 0;font-family:${FONT};font-size:14px;color:${MUTED}">${escapeHtml(item.more)}</td></tr>`);
      return table(rows.join(''), 'width="100%"', `;border-bottom:1px solid ${SOFT}`);
    }
    case 'counts': {
      const width = Math.floor(100 / item.cells.length);
      const cells = item.cells.map((cell, index) => {
        const rule = index === 0 ? '' : `border-left:1px solid ${LINE};`;
        return `<td width="${String(width)}%" valign="top" style="${rule}padding:12px 14px;font-family:${FONT}"><span style="font-size:13px;color:${MUTED}">${escapeHtml(cell.label)}</span><br><span style="font-size:28px;font-weight:700;line-height:1.25;color:${cell.red && cell.value > 0 ? RED : INK};font-variant-numeric:tabular-nums">${String(cell.value)}</span></td>`;
      });
      return table(`<tr>${cells.join('')}</tr>`, 'width="100%"', `;border:1px solid ${LINE}`);
    }
    case 'part': {
      const items = item.items?.map((entry) => `<li style="margin:4px 0;font-family:${FONT};font-size:15px;line-height:1.5;color:${INK}">${escapeHtml(entry)}</li>`).join('');
      return [
        `<div style="border-top:1px solid ${SOFT};padding-top:20px">`,
        paragraph(item.title, 'padding-bottom:4px;font-size:16px;font-weight:700;line-height:1.4'),
        item.text ? paragraph(item.text, 'font-size:15px;line-height:1.5') : '',
        items ? `<ul style="margin:0;padding-left:20px">${items}</ul>` : '',
        item.button ? `<div style="padding-top:14px">${button(item.button)}</div>` : '',
        ...(item.links ?? []).map(textLink),
        '</div>',
      ].join('');
    }
    case 'buttons':
      return item.buttons.map((one, index) => (index === 0 ? button(one) : `<div style="padding-top:12px">${button(one)}</div>`)).join('');
  }
}

/** The whole email. `site` is the site's address; the mark is served from it (public/brand/jg-mark-email.png). */
export function renderEmail(content: EmailContent, links: { site: string; unsubscribe: string | null; settings: string }): string {
  const headline = `<h1 class="headline" style="margin:0;font-family:${FONT};font-size:25px;line-height:1.2;font-weight:700;letter-spacing:-0.02em;color:${INK}">${escapeHtml(content.headline)}</h1>`;
  const parts = content.blocks.map((item) => `<tr><td class="side" style="padding:20px 20px 0">${block(item)}</td></tr>`).join('');
  const muted = `color:${MUTED};text-decoration:underline`;
  // An email sent once has nothing to turn off.
  const choices = links.unsubscribe === null ? '' : ` <a href="${escapeHtml(links.unsubscribe)}" style="${muted}">Turn these emails off</a> · <a href="${escapeHtml(links.settings)}" style="${muted}">Choose your emails</a>`;
  const host = links.site.replace(/^https?:\/\//, '');
  const site = escapeHtml(links.site);
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta name="color-scheme" content="light"><title>${escapeHtml(content.headline)}</title><style>${WIDE}</style></head>`,
    `<body style="margin:0;padding:0;background:${PAGE}">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preheader)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PAGE}" style="background:${PAGE}"><tr><td class="around" align="center" style="padding:0 0 28px">`,
    // Outlook on Windows knows no max-width.
    `<!--[if mso]><table role="presentation" width="${String(WIDTH)}" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${String(WIDTH)}px;border-collapse:collapse;text-align:left">`,
    // The top bar.
    `<tr><td class="side" bgcolor="${INK}" style="background:${INK};padding:16px 20px"><a href="${site}" style="text-decoration:none"><img src="${site}/brand/jg-mark-email.png" width="36" height="24" alt="" style="display:inline-block;vertical-align:middle;border:0"><span style="padding-left:10px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;vertical-align:middle">Job Gateway</span></a></td></tr>`,
    // The module.
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${LINE};border-top:${content.needsOwner ? `3px solid ${RED}` : '0'}">`,
    table(`<tr><td class="side top" style="padding:26px 20px 0">${headline}</td></tr>${parts}<tr><td class="end" style="padding:0 0 26px;font-size:0;line-height:0">&nbsp;</td></tr>`),
    '</td></tr>',
    // The footer.
    `<tr><td class="side" style="padding:16px 20px 0;font-family:${FONT};font-size:13px;line-height:1.6;color:${MUTED}">${escapeHtml(content.why)}${choices}<br><a href="${site}" style="color:${MUTED};text-decoration:none">Job Gateway · ${escapeHtml(host)}</a></td></tr>`,
    '</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>',
  ].join('');
}
