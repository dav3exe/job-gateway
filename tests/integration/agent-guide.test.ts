import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const root = join(import.meta.dirname, '..', '..');
const guide = readFileSync(join(root, 'docs', 'agent-guide.md'), 'utf8');

let db: TestDb;
let app: Express;

beforeEach(() => {
  db = createTestDb();
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-guide-media-unused'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('GET /api/guide', () => {
  it('serves the agent guide to the agent key as Markdown', async () => {
    const response = await request(app).get('/api/guide').set('Authorization', `Bearer ${AGENT_KEY}`);
    expect(response.status).toBe(200);
    const body = z.object({ data: z.object({ format: z.literal('markdown'), guide: z.string() }) }).parse(response.body);
    expect(body.data.guide).toBe(guide);
  });

  it('is open without a key, since it explains how to get one', async () => {
    const response = await request(app).get('/api/guide');
    expect(response.status).toBe(200);
    expect(z.object({ data: z.object({ guide: z.string() }) }).parse(response.body).data.guide).toBe(guide);
  });

  it('opens nothing else without a key', async () => {
    const response = await request(app).get('/api/instructions');
    expect(response.status).toBe(401);
  });
});

/** The guide is only useful while it matches the code, so these fail when a tool or route is added without it. */
describe('agent guide coverage', () => {
  it('names every MCP tool', () => {
    const source = readFileSync(join(root, 'src', 'mcp', 'server.ts'), 'utf8');
    const tools = [...source.matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map((match) => match[1]);
    expect(tools.length).toBeGreaterThan(10);
    expect(tools.filter((tool) => !guide.includes(`\`${tool ?? ''}\``))).toEqual([]);
  });

  it('names every API route, as /api/<path> with <param> for each parameter', () => {
    const source = readFileSync(join(root, 'src', 'routes', 'index.ts'), 'utf8');
    const paths = [...source.matchAll(/router\.(?:get|post|put|patch|delete)\('([^']+)'/g)].map((match) =>
      `/api${(match[1] ?? '').replace(/:([a-z]+)/gi, '<$1>')}`,
    );
    // Mounted in app.ts, outside the router, so it can be read without a key.
    paths.push('/api/guide');
    expect(paths.length).toBeGreaterThan(20);
    expect(paths.filter((path) => !guide.includes(path))).toEqual([]);
  });
});

describe('MCP server', () => {
  it('sends instructions on initialize and offers get_guide without the gateway running', async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', join(root, 'src', 'mcp', 'server.ts')], {
      cwd: root,
      // A port nothing listens on: the handshake and get_guide must not need the gateway.
      env: { ...process.env, API_KEY: OWNER_KEY, AGENT_API_KEY: AGENT_KEY, HOST: '127.0.0.1', PORT: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const replies = new Map<number, unknown>();
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let end = buffer.indexOf('\n');
      while (end !== -1) {
        const parsed = z.object({ id: z.number() }).loose().safeParse(JSON.parse(buffer.slice(0, end)));
        if (parsed.success) replies.set(parsed.data.id, parsed.data);
        buffer = buffer.slice(end + 1);
        end = buffer.indexOf('\n');
      }
    });
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    const reply = async (id: number): Promise<unknown> => {
      for (let waited = 0; waited < 20_000; waited += 50) {
        if (replies.has(id)) return replies.get(id);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`no reply to request ${String(id)}`);
    };

    try {
      send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
      const init = z
        .object({ result: z.object({ instructions: z.string(), serverInfo: z.object({ name: z.string() }) }) })
        .parse(await reply(1));
      expect(init.result.serverInfo.name).toBe('job-gateway');
      for (const duty of ['get_instructions', 'general first', 'agent:wait', 'gateway not reachable', 'setup-guide.md', 'effectiveSendPolicy', 'save_draft', 'mark_draft_sent', 'fromMessageId', 'list_dictations', 'submit_dictation', '3 minutes', 'get_guide', 'CAPTCHAs']) {
        expect(init.result.instructions).toContain(duty);
      }
      send({ method: 'notifications/initialized' });

      send({ id: 2, method: 'tools/call', params: { name: 'get_guide', arguments: {} } });
      const call = z
        .object({ result: z.object({ content: z.array(z.object({ type: z.literal('text'), text: z.string() })) }) })
        .parse(await reply(2));
      expect(call.result.content[0]?.text).toBe(guide);
    } finally {
      child.kill();
    }
  }, 30_000);
});
