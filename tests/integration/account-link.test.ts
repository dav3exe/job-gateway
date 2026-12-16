import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { gatewayId } from '../../src/models/gateway-identity.model.js';
import { AccountLinkService } from '../../src/services/account-link.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const ACCOUNT = '3f0c2a52-6f0e-4a43-9d1a-0d3c5a1b2c3d';
const DAY = 24 * 60 * 60_000;

const website = generateKeyPairSync('ed25519');
const stranger = generateKeyPairSync('ed25519');
const spki = (key: KeyObject): Buffer => key.export({ type: 'spki', format: 'der' });

const stateBody = z.object({ data: z.object({ required: z.boolean(), linked: z.boolean(), reason: z.string(), expiresAt: z.string().nullable() }) });
const errorBody = z.object({ message: z.string(), code: z.string() });

let db: TestDb;
let now: number;
let id: string;
/** What the website answers the next renewal with; an Error stands for no connection. */
let answer: () => Response | Error;
let asked: { url: string; authorization: string | null }[];

/** A token as the website makes it (dashboard/src/lib/account-link-token.ts). */
function token(options: { gateway?: string; issued?: number; days?: number; key?: KeyObject; claims?: Record<string, unknown>; alg?: string } = {}): string {
  const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const issued = Math.floor((options.issued ?? now) / 1000);
  const kid = createHash('sha256').update(spki(website.publicKey)).digest('base64url').slice(0, 16);
  const body = `${part({ alg: options.alg ?? 'EdDSA', kid })}.${part({
    iss: 'job-gateway-dashboard',
    aud: 'job-gateway',
    sub: ACCOUNT,
    gid: options.gateway ?? id,
    iat: issued,
    exp: issued + (options.days ?? 8) * 86_400,
    ...options.claims,
  })}`;
  return `${body}.${sign(null, Buffer.from(body), options.key ?? website.privateKey).toString('base64url')}`;
}

async function service(): Promise<AccountLinkService> {
  const link = new AccountLinkService(db.prisma, silentLogger, {
    websiteUrl: 'https://app.example.com',
    publicKeys: [spki(website.publicKey).toString('base64')],
    now: () => now,
    fetch: (input, init) => {
      asked.push({ url: input instanceof Request ? input.url : input.toString(), authorization: new Headers(init?.headers).get('authorization') });
      const result = answer();
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
  });
  await link.init();
  return link;
}

const appWith = (accountLink?: AccountLinkService): Express =>
  createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-account-link-unused'),
    events: new GatewayEvents(),
    ...(accountLink ? { accountLink } : {}),
  });

const as = (app: Express, key: string) => ({
  jobs: () => request(app).get('/api/jobs').set('Authorization', `Bearer ${key}`),
  state: () => request(app).get('/api/account-link').set('Authorization', `Bearer ${key}`),
  link: (value: string) => request(app).put('/api/account-link').set('Authorization', `Bearer ${key}`).send({ token: value }),
});

beforeEach(async () => {
  db = createTestDb();
  now = Date.UTC(2026, 11, 16, 12);
  id = await gatewayId(db.prisma);
  asked = [];
  answer = () => new Error('not expected');
});

afterEach(async () => {
  await db.cleanup();
});

describe('signing in before the agent works', () => {
  it('refuses the agent key with its own code until linked, and never the owner key', async () => {
    const app = appWith(await service());

    const refused = await as(app, AGENT_KEY).jobs();
    expect(refused.status).toBe(403);
    expect(errorBody.parse(refused.body).code).toBe('ACCOUNT_LINK_REQUIRED');
    expect((await as(app, OWNER_KEY).jobs()).status).toBe(200);

    const linked = await as(app, OWNER_KEY).link(token());
    expect(linked.status).toBe(200);
    expect(stateBody.parse(linked.body).data).toMatchObject({ required: true, linked: true, reason: 'linked' });
    expect((await as(app, AGENT_KEY).jobs()).status).toBe(200);
  });

  it('a wrong key is still 401, and the guide stays open', async () => {
    const app = appWith(await service());
    expect((await as(app, 'wrong').jobs()).status).toBe(401);
    expect((await request(app).get('/api/guide')).status).toBe(200);
  });

  it('needs no account when the gateway runs from its code', async () => {
    const app = appWith();
    expect((await as(app, AGENT_KEY).jobs()).status).toBe(200);
    expect(stateBody.parse((await as(app, OWNER_KEY).state()).body).data.required).toBe(false);
    expect((await as(app, OWNER_KEY).link(token())).status).toBe(503);
  });

  it('only the owner may link or read the link, and the token never comes back', async () => {
    const link = await service();
    await link.set(token());
    const app = appWith(link);
    expect((await as(app, AGENT_KEY).link(token())).status).toBe(403);
    expect((await as(app, AGENT_KEY).state()).status).toBe(403);
    expect(JSON.stringify((await as(app, OWNER_KEY).state()).body)).not.toContain(token());
  });

  it.each([
    ['another gateway', () => token({ gateway: 'gw_00000000-0000-4000-8000-000000000000' })],
    ['a stranger’s key', () => token({ key: stranger.privateKey })],
    ['one that ran out', () => token({ issued: now - 9 * DAY })],
    ['another algorithm in its header', () => token({ alg: 'none' })],
    ['another audience', () => token({ claims: { aud: 'someone-else' } })],
    ['changed claims', () => token().replace(/\.[^.]+\./, `.${Buffer.from(JSON.stringify({ gid: id })).toString('base64url')}.`)],
  ])('refuses a token for or with %s', async (_what, make) => {
    const app = appWith(await service());
    expect((await as(app, OWNER_KEY).link(make())).status).toBe(400);
    expect((await as(app, AGENT_KEY).jobs()).status).toBe(403);
  });
});

describe('staying linked', () => {
  it('keeps the link over a restart', async () => {
    await (await service()).set(token());
    expect((await service()).state().linked).toBe(true);
  });

  it('does not ask the website on its first day, then renews and keeps the new token', async () => {
    const link = await service();
    await link.set(token());
    now += DAY - 1000;
    await link.renewIfDue();
    expect(asked).toEqual([]);

    const first = token({ issued: now - DAY + 1000 });
    now += 4 * 60 * 60_000;
    const fresh = token();
    answer = () => Response.json({ data: { token: fresh } });
    await link.renewIfDue();

    expect(asked).toEqual([{ url: 'https://app.example.com/api/account-links/renew', authorization: `Bearer ${first}` }]);
    expect(link.state().expiresAt).toBe(new Date(now + 8 * DAY).toISOString());
    await link.renewIfDue();
    expect(asked).toHaveLength(1);
  });

  it('stops the agent when the website says the gateway was removed, also after a restart', async () => {
    const link = await service();
    const app = appWith(link);
    await link.set(token());
    now += 2 * DAY;
    answer = () => Response.json({ message: 'Gone.', code: 'LINK_REMOVED' }, { status: 410 });
    await link.renewIfDue();

    expect(link.state().reason).toBe('removed');
    expect((await as(app, AGENT_KEY).jobs()).status).toBe(403);
    expect((await service()).state().reason).toBe('removed');
  });

  it.each([
    ['no connection', () => new Error('fetch failed')],
    ['a server error', () => Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 })],
    ['a refused token', () => Response.json({ code: 'UNAUTHORIZED' }, { status: 401 })],
    ['a 410 that is not ours', () => new Response('gone', { status: 410 })],
    ['a paused site', () => new Response('<html>', { status: 200 })],
    ['a token for another gateway', () => Response.json({ data: { token: token({ gateway: 'gw_other' }) } })],
  ])('keeps the agent working through %s until the token runs out, then recovers', async (_what, broken) => {
    const link = await service();
    await link.set(token());
    answer = broken;
    now += 7 * DAY;
    await link.renewIfDue();
    expect(link.state().linked).toBe(true);

    now += DAY;
    await link.renewIfDue();
    expect(link.state()).toMatchObject({ linked: false, reason: 'expired' });

    answer = () => Response.json({ data: { token: token() } });
    await link.renewIfDue();
    expect(link.state().linked).toBe(true);
  });
});
