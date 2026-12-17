import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hostedGateway, savedGateways } from '@/lib/hosted-client';
import { copyOnboarding, hostedOnboarding } from '@/lib/hosted-setup';
import { instructionsChoices, openingChoice } from '@/lib/instructions-for';
import { copySyncedAt, settledSource } from '@/lib/settled-source';
import type { SavedGatewayDto } from '@/schemas/account.schema';
import type { Instructions } from '@/schemas/gateway.schema';

const level = { instructions: null, sendPolicy: null, updatedAt: null, effectiveSendPolicy: 'draft' as const };
const instructions = (general: string | null = null): Instructions =>
  ({ general: { ...level, instructions: general }, platforms: [], chats: [], sources: [], inboxes: [] }) as unknown as Instructions;

describe('our server as the place to read from', () => {
  const fetched = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
  beforeEach(() => {
    fetched.mockReset();
    vi.stubGlobal('fetch', fetched);
  });

  it('asks /api/v1 on this site, with the session and never a key', async () => {
    fetched.mockImplementation(() => Promise.resolve(Response.json({ data: { items: [], nextCursor: null } })));
    await hostedGateway.jobs({ status: 'new', limit: 5 });
    const [path, init] = fetched.mock.calls[0]!;
    expect(path).toBe('/api/v1/jobs?status=new&limit=5');
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    expect(init.credentials).toBeUndefined();
  });

  it('refuses what only a gateway has, without asking', async () => {
    const calls = [hostedGateway.health(), hostedGateway.watchedChats(), hostedGateway.emailInboxes(), hostedGateway.messages({}), hostedGateway.search({ q: 'x' }), hostedGateway.retention()];
    for (const call of calls) await expect(call).rejects.toMatchObject({ status: 404, code: 'NEEDS_GATEWAY' });
    expect(fetched).not.toHaveBeenCalled();
  });

  it('says what went wrong in words the page can show', async () => {
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(hostedGateway.jobSites()).rejects.toMatchObject({ code: 'OFFLINE' });
    fetched.mockResolvedValueOnce(Response.json({ message: 'Sign in first.', code: 'UNAUTHORIZED' }, { status: 401 }));
    await expect(savedGateways()).rejects.toThrow('Reload the page to sign in again');
    fetched.mockResolvedValueOnce(Response.json({ message: 'That site is already a source.', code: 'CONFLICT' }, { status: 409 }));
    await expect(hostedGateway.addJobSite({ url: 'https://a.example.com' })).rejects.toMatchObject({ status: 409, message: 'That site is already a source.' });
  });
});

describe('where the pages read from', () => {
  const saved = (copy: SavedGatewayDto['copy']): SavedGatewayDto => ({ id: '1', gatewayId: 'gw_1', name: 'Chrome on Windows', pairedAt: '2026-12-01T00:00:00Z', lastSeenAt: '2026-12-01T00:00:00Z', copy });
  const copied = saved({ syncedAt: '2026-12-17T09:00:00Z', away: false });
  const phone = { device: null, accounts: true, answering: undefined, gateways: [copied], failed: false };

  it('is the copy on a phone, once the first sync is done', () => {
    expect(settledSource(phone)).toBe('copy');
    expect(settledSource({ ...phone, gateways: [saved(null), copied] })).toBe('copy');
    expect(settledSource({ ...phone, gateways: [saved({ syncedAt: null, away: false })] })).toBe('connect');
    expect(settledSource({ ...phone, gateways: [saved(null)] })).toBe('connect');
    expect(settledSource({ ...phone, gateways: [] })).toBe('hosted');
    expect(copySyncedAt([saved(null), copied])).toBe('2026-12-17T09:00:00Z');
  });

  it('is the gateway in a paired browser, and the copy by itself while that does not answer', () => {
    const paired = { ...phone, device: 'd1' };
    expect(settledSource(paired)).toBe('gateway');
    expect(settledSource({ ...paired, answering: true })).toBe('gateway');
    expect(settledSource({ ...paired, answering: false })).toBe('copy');
  });

  it('says the gateway is off when there is no copy, or it cannot be known', () => {
    const silent = { ...phone, device: 'd1', answering: false };
    expect(settledSource({ ...silent, gateways: [saved(null)] })).toBe('off');
    expect(settledSource({ ...silent, gateways: [saved({ syncedAt: null, away: false })] })).toBe('off');
    expect(settledSource({ ...silent, gateways: undefined })).toBe('unknown');
    expect(settledSource({ ...silent, gateways: undefined, failed: true })).toBe('off');
    expect(settledSource({ ...silent, accounts: false, gateways: undefined })).toBe('off');
  });

  it('asks nothing until it knows, and never uses our server without accounts', () => {
    expect(settledSource({ ...phone, device: undefined })).toBe('unknown');
    expect(settledSource({ ...phone, gateways: undefined })).toBe('unknown');
    expect(settledSource({ ...phone, gateways: undefined, failed: true })).toBe('failed');
    expect(settledSource({ ...phone, accounts: false, gateways: undefined })).toBe('connect');
  });

  it('has no agent step on a copy, whose agent works on the gateway', () => {
    const steps = copyOnboarding(0, instructions('Backend roles'));
    expect(steps.steps.map((step) => [step.id, step.state])).toEqual([['sites', 'optional'], ['instructions', 'done']]);
    // A gateway that reads only chats has no website, and its setup is finished all the same.
    expect(steps).toMatchObject({ done: 1, required: 1, firstJob: true, complete: true });
    expect(copyOnboarding(1, instructions())).toMatchObject({ done: 0, required: 1, complete: false });
  });
});

describe('setup without a gateway', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const key = (lastRunAt: string | null) => ({ madeAt: '2026-12-01T00:00:00Z', lastRunAt, runsPerDay: 1 as const, nextRunAt: null });
  const agentState = (agentKey: ReturnType<typeof key> | null) =>
    hostedOnboarding({ sites: 1, instructions: instructions(), agentKey, firstJob: false }, now).steps.find((step) => step.id === 'agent')?.state;

  it('is three steps, each from what is really there', () => {
    const empty = hostedOnboarding({ sites: 0, instructions: instructions(), agentKey: null, firstJob: false }, now);
    expect(empty.steps.map((step) => [step.id, step.state])).toEqual([['sites', 'needs_you'], ['instructions', 'needs_you'], ['agent', 'needs_you']]);
    expect(empty).toMatchObject({ done: 0, required: 3, complete: false });
    const full = hostedOnboarding({ sites: 2, instructions: instructions('Backend roles'), agentKey: key('2026-12-17T09:00:00Z'), firstJob: true }, now);
    expect(full).toMatchObject({ done: 3, complete: true });
  });

  it('notices an agent that was never started, and one that stopped', () => {
    expect(agentState(key(null))).toBe('waiting');
    expect(agentState(key('2026-12-15T12:00:00Z'))).toBe('done');
    expect(agentState(key('2026-12-14T11:00:00Z'))).toBe('needs_you');
  });
});

describe('the instructions editor’s opening choice', () => {
  const choices = instructionsChoices(instructions(), [], [], []);
  it('never shows General as if it were the website that was asked for', () => {
    expect(openingChoice(undefined, choices, {})).toEqual({ initial: 'general', notice: null });
    expect(openingChoice('web', choices, {})).toEqual({ initial: 'web', notice: null });
    expect(openingChoice('site:gone', choices, {}).notice).toContain('was removed');
    expect(openingChoice('site:gone', choices, { site: true }).notice).toContain('Could not load');
  });
});
