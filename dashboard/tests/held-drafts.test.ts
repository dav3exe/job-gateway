import { describe, expect, it } from 'vitest';
import { stillWaiting, withKept, type Hold } from '@/lib/held-drafts';
import type { Job } from '@/schemas/gateway.schema';

const job = (id: string, version = 1) => ({ id, draft: { version } }) as Job;
const hold = (state: Hold['state'], keep?: Hold['keep']): Hold => ({ version: 1, state, until: 0, edits: undefined, keep });

describe('drafts approved on the Agent page', () => {
  it('keeps each approved draft in its place once it leaves the waiting list', () => {
    const holds = { c: hold('approved', { job: job('c'), index: 2 }), a: hold('approved', { job: job('a'), index: 0 }) };
    expect(withKept([job('b')], holds).map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('shows the list’s own copy while the draft is still waiting there', () => {
    const newer = job('a', 2);
    expect(withKept([newer], { a: hold('holding', { job: job('a'), index: 0 }) })).toEqual([newer]);
  });

  it('counts only drafts that still need a decision', () => {
    const holds = { a: hold('holding'), b: hold('sending'), c: hold('approved'), d: hold('failed'), e: hold('approved') };
    const items = [job('a'), job('b'), job('c'), job('d'), job('e', 3), job('f')];
    expect(stillWaiting(items, holds).map((item) => item.id)).toEqual(['d', 'e', 'f']);
  });
});
