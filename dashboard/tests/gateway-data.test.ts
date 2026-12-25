import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DraftCaptures } from '@/components/draft-capture';
import { jobPageSchema, type DraftCapture } from '@/schemas/gateway.schema';

const job = (id: string, status: string) => ({
  id,
  status,
  note: null,
  extracted: null,
  duplicateOfId: null,
  createdBy: 'gateway',
  sourceId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  statusChangedAt: null,
  post: {
    messageId: null,
    source: 'website',
    platform: 'web',
    type: 'text',
    text: 'Example role',
    ocrText: null,
    links: [],
    emails: [],
    isForwarded: false,
    sentAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    mediaUrl: null,
    url: null,
  },
});

describe('a page of jobs from the gateway', () => {
  it('leaves out a job it cannot read and keeps the rest', () => {
    const page = jobPageSchema.parse({ items: [job('a', 'new'), job('b', 'archived_by_a_newer_gateway'), job('c', 'applied')], nextCursor: null });
    expect(page.items.map((item) => item.id)).toEqual(['a', 'c']);
  });

  it('shows a source it does not know as "other", and an older gateway\'s job without one as WhatsApp', () => {
    const withoutPlatform: Record<string, unknown> = { ...job('b', 'new').post };
    delete withoutPlatform.platform;
    const page = jobPageSchema.parse({
      items: [job('a', 'new'), { ...job('b', 'new'), post: withoutPlatform }, { ...job('c', 'new'), post: { ...job('c', 'new').post, platform: 'signal' } }],
      nextCursor: null,
    });
    expect(page.items.map((item) => item.post.platform)).toEqual(['web', 'whatsapp', 'other']);
  });
});

describe('a filled form’s page link', () => {
  const capture = (pageUrl: string): DraftCapture => ({
    id: 'cap1',
    stage: 'before_submit',
    pageUrl,
    fields: [],
    hasScreenshot: false,
    draftVersion: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  const render = (pageUrl: string) => renderToStaticMarkup(createElement(DraftCaptures, { captures: [capture(pageUrl)], waiting: false }));

  it('links an http(s) page', () => {
    expect(render('https://jobs.example.com/apply')).toContain('href="https://jobs.example.com/apply"');
  });

  it('never makes a javascript: address a link', () => {
    expect(render('javascript:alert(1)')).not.toContain('href=');
  });
});
