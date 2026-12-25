import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
const setupGuide = readFileSync(join(root, 'docs', 'setup-guide.md'), 'utf8');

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

  it('serves the setup guide without a key', async () => {
    const response = await request(app).get('/api/setup-guide');
    expect(response.status).toBe(200);
    const body = z.object({ data: z.object({ format: z.literal('markdown'), guide: z.string() }) }).parse(response.body);
    expect(body.data.guide).toBe(setupGuide);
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
    // Mounted in app.ts, outside the router, so they can be read without a key.
    paths.push('/api/guide', '/api/setup-guide', '/api/pair/start', '/api/pair/confirm');
    // The file link routes are mounted in app.ts too, before the key check.
    paths.push('/api/files/message-media/<id>', '/api/files/chat-picture/<id>', '/api/files/source-logo/<id>');
    expect(paths.length).toBeGreaterThan(20);
    expect(paths.filter((path) => !guide.includes(path))).toEqual([]);
  });
});

const textContent = z.object({
  result: z.object({ content: z.array(z.object({ type: z.literal('text'), text: z.string() })), isError: z.boolean().optional() }),
});

/** Starts the MCP server from source with these settings and talks JSON-RPC to it over stdio. */
function startMcp(env: Record<string, string>, preload: string[] = []) {
  const child = spawn(process.execPath, [...preload.flatMap((module) => ['--import', module]), '--import', 'tsx', join(root, 'src', 'mcp', 'server.ts')], {
    cwd: root,
    env: { ...process.env, ...env },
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
  const initialize = async (): Promise<string> => {
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
    const init = z
      .object({ result: z.object({ instructions: z.string(), serverInfo: z.object({ name: z.string() }) }) })
      .parse(await reply(1));
    expect(init.result.serverInfo.name).toBe('job-gateway');
    send({ method: 'notifications/initialized' });
    return init.result.instructions;
  };
  let nextId = 2;
  const callTool = async (name: string) => {
    const id = nextId++;
    send({ id, method: 'tools/call', params: { name, arguments: {} } });
    return textContent.parse(await reply(id)).result;
  };
  return { initialize, callTool, stop: () => child.kill() };
}

describe('MCP server', () => {
  it('sends instructions on initialize and offers get_guide without the gateway running', async () => {
    // A port nothing listens on: the handshake and get_guide must not need the gateway.
    const mcp = startMcp({ API_KEY: OWNER_KEY, AGENT_API_KEY: AGENT_KEY, HOST: '127.0.0.1', PORT: '1' });
    try {
      const instructions = await mcp.initialize();
      for (const duty of ['get_instructions', 'general first', 'agent:wait', 'gateway not reachable', 'setup-guide.md', 'effectiveSendPolicy', 'save_draft', 'mark_draft_sent', 'fromMessageId', 'list_dictations', 'submit_dictation', '3 minutes', 'get_guide', 'CAPTCHAs']) {
        expect(instructions).toContain(duty);
      }
      expect(instructions).not.toMatch(/^The gateway is not set up/);
      expect((await mcp.callTool('get_guide')).content[0]?.text).toBe(guide);
      expect((await mcp.callTool('get_setup_guide')).content[0]?.text).toBe(setupGuide);
      const status = await mcp.callTool('gateway_status');
      expect(status.isError).toBe(true);
      expect(status.content[0]?.text).toContain('not running');
    } finally {
      mcp.stop();
    }
  }, 30_000);

  it('gives up on a gateway that takes the call but never answers, and says so plainly', async () => {
    // A gateway that is stuck: it accepts the connection and never replies.
    const stuck = createServer(() => undefined);
    await new Promise<void>((resolve) => stuck.listen(0, '127.0.0.1', resolve));
    const { port } = stuck.address() as AddressInfo;
    // The server's own 60 second limit, run as 300 ms so the test is quick; nothing else in the server changes.
    const shortLimit = `data:text/javascript,const timeout = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = (ms) => timeout(ms === 60000 ? 300 : ms);`;
    const mcp = startMcp({ API_KEY: OWNER_KEY, AGENT_API_KEY: AGENT_KEY, HOST: '127.0.0.1', PORT: String(port) }, [shortLimit]);
    try {
      await mcp.initialize();
      const status = await mcp.callTool('gateway_status');
      expect(status.isError).toBe(true);
      expect(status.content[0]?.text).toContain('did not answer within 60 seconds');
      expect(status.content[0]?.text).toContain('read it again before you repeat one');
    } finally {
      mcp.stop();
      stuck.closeAllConnections();
      stuck.close();
    }
  }, 30_000);

  it('names the setting that is wrong, without its value, when a key is set but invalid', async () => {
    const mcp = startMcp({ API_KEY: OWNER_KEY, AGENT_API_KEY: 'too-short', HOST: '127.0.0.1', PORT: '1' });
    try {
      const instructions = await mcp.initialize();
      expect(instructions).toMatch(/settings in .* are not valid: AGENT_API_KEY\./);
      expect(instructions).not.toContain('too-short');
      const result = await mcp.callTool('gateway_status');
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain('not valid: AGENT_API_KEY');
      expect(result.content[0]?.text).not.toContain(OWNER_KEY);
    } finally {
      mcp.stop();
    }
  }, 30_000);

  it('never falls back to the owner key: with only API_KEY set, tools that need the gateway say to set AGENT_API_KEY', async () => {
    const mcp = startMcp({ API_KEY: OWNER_KEY, AGENT_API_KEY: '', HOST: '127.0.0.1', PORT: '1' });
    try {
      const instructions = await mcp.initialize();
      expect(instructions).toMatch(/^AGENT_API_KEY is empty/);
      expect((await mcp.callTool('get_guide')).content[0]?.text).toBe(guide);
      for (const tool of ['gateway_status', 'list_jobs']) {
        const result = await mcp.callTool(tool);
        expect(result.isError).toBe(true);
        expect(result.content[0]?.text).toContain('set AGENT_API_KEY');
        expect(result.content[0]?.text).not.toContain(OWNER_KEY);
      }
    } finally {
      mcp.stop();
    }
  }, 30_000);

  it('starts before setup, offering the guides and saying setup is not done', async () => {
    // Variables already set are not replaced by the project's .env, so an empty key stands for "no keys yet".
    const mcp = startMcp({ API_KEY: '', AGENT_API_KEY: '', HOST: '127.0.0.1', PORT: '1' });
    try {
      const instructions = await mcp.initialize();
      expect(instructions).toMatch(/^The gateway is not set up on this computer yet/);
      expect(instructions).toContain('get_setup_guide');
      expect((await mcp.callTool('get_setup_guide')).content[0]?.text).toBe(setupGuide);
      expect((await mcp.callTool('get_guide')).content[0]?.text).toBe(guide);
      for (const tool of ['gateway_status', 'list_jobs']) {
        const result = await mcp.callTool(tool);
        expect(result.isError).toBe(true);
        expect(result.content[0]?.text).toContain('not set up');
      }
    } finally {
      mcp.stop();
    }
  }, 30_000);
});
