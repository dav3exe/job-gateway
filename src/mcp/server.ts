/**
 * MCP server for AI agents (stdio). A thin client of the running gateway's local API, so there is
 * one process writing to the database and the same validation applies. Reads API_KEY, HOST and
 * PORT from the project's .env. stdout carries the MCP protocol only; diagnostics go to stderr.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

const projectRoot = join(import.meta.dirname, '..', '..');
const envFile = join(projectRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = z
  .object({
    API_KEY: z.string().min(32),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().default(4100),
  })
  .parse(process.env);
const baseUrl = `http://${config.HOST === '0.0.0.0' ? '127.0.0.1' : config.HOST}:${String(config.PORT)}`;

const MAX_IMAGE_BYTES = 5 * 1_048_576;

function textResult(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Calls the gateway API and returns its `data`, or an MCP error result explaining what went wrong. */
async function callApi(path: string, init: RequestInit = {}): Promise<{ ok: true; data: unknown } | { ok: false; result: CallToolResult }> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${config.API_KEY}`, 'Content-Type': 'application/json' },
    });
  } catch {
    return {
      ok: false,
      result: errorResult('The WhatsApp gateway is not running. Ask Tolu to start it (npm.cmd run dev in the project folder).'),
    };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = z.object({ message: z.string(), code: z.string() }).safeParse(body);
    return { ok: false, result: errorResult(parsed.success ? `${parsed.data.code}: ${parsed.data.message}` : `HTTP ${String(response.status)}`) };
  }
  const parsed = z.object({ data: z.unknown() }).safeParse(body);
  return parsed.success ? { ok: true, data: parsed.data.data } : { ok: false, result: errorResult('Unexpected response from the gateway.') };
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
}

const server = new McpServer({ name: 'whatsapp-gateway', version: '0.1.0' });

server.registerTool(
  'gateway_status',
  {
    title: 'Gateway status',
    description: 'Whether the WhatsApp gateway is running and connected, and when it last stored a message.',
    annotations: { readOnlyHint: true },
  },
  async () => {
    const result = await callApi('/api/health');
    return result.ok ? textResult(result.data) : result.result;
  },
);

server.registerTool(
  'list_jobs',
  {
    title: 'List job posts',
    description:
      'Job posts found in the job WhatsApp group (source "job_source") and jobs Tolu forwarded from their other number (source "self"). ' +
      'Newest first. Without a status, every job except duplicates is listed; use status "new" for jobs not handled yet. ' +
      'Each job has the post text, text read from its image (ocrText), extracted links and emails, and a mediaUrl if there is an image.',
    inputSchema: {
      status: z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate']).optional(),
      source: z.enum(['job_source', 'self']).optional(),
      limit: z.number().int().min(1).max(200).optional(),
      cursor: z.string().optional().describe('nextCursor from the previous page'),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ status, source, limit, cursor }) => {
    const result = await callApi(`/api/jobs${query({ status, source, limit, cursor })}`);
    return result.ok ? textResult(result.data) : result.result;
  },
);

server.registerTool(
  'get_job',
  {
    title: 'Get one job post',
    description: 'One job post by id, with its full text and image text.',
    inputSchema: { id: z.string().min(1) },
    annotations: { readOnlyHint: true },
  },
  async ({ id }) => {
    const result = await callApi(`/api/jobs/${encodeURIComponent(id)}`);
    return result.ok ? textResult(result.data) : result.result;
  },
);

server.registerTool(
  'update_job',
  {
    title: 'Update a job post',
    description:
      'Record what was done with a job so it is not offered again: status (shortlisted, skipped, applied, or back to new), ' +
      'a note (why skipped, where applied), and extracted fields you worked out (role, company, deadline, ...).',
    inputSchema: {
      id: z.string().min(1),
      status: z.enum(['new', 'shortlisted', 'skipped', 'applied']).optional(),
      note: z.string().max(2000).nullable().optional(),
      extracted: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]))
        .nullable()
        .optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  async ({ id, ...body }) => {
    const result = await callApi(`/api/jobs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
    return result.ok ? textResult(result.data) : result.result;
  },
);

server.registerTool(
  'list_messages',
  {
    title: 'List stored WhatsApp messages',
    description:
      'Raw messages from the monitored chats. role "self" with forwarded false gives Tolu\'s own notes and preferences; ' +
      'role "job_source" gives every group post (including chatter). q searches text and image text.',
    inputSchema: {
      role: z.enum(['job_source', 'self']).optional(),
      q: z.string().min(1).max(200).optional(),
      forwarded: z.boolean().optional(),
      type: z.enum(['text', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'contact', 'poll', 'unsupported']).optional(),
      after: z.string().optional().describe('ISO 8601 time; only messages sent after it'),
      limit: z.number().int().min(1).max(200).optional(),
      cursor: z.string().optional(),
    },
    annotations: { readOnlyHint: true },
  },
  async (args) => {
    const result = await callApi(`/api/messages${query(args)}`);
    return result.ok ? textResult(result.data) : result.result;
  },
);

server.registerTool(
  'search_messages',
  {
    title: 'Search by meaning',
    description:
      'Finds stored messages closest in meaning to a query, for example "remote backend roles" or "what salary does Tolu want". ' +
      'Covers post text, text read from images and voice note transcripts. Returns the best matches with a score from -1 to 1.',
    inputSchema: {
      query: z.string().min(2).max(300),
      role: z.enum(['job_source', 'self']).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ query: q, role, limit }) => {
    const result = await callApi(`/api/search${query({ q, role, limit })}`);
    return result.ok ? textResult(result.data) : result.result;
  },
);

server.registerTool(
  'get_media',
  {
    title: 'Get a message image or document',
    description:
      'The original image of a post (for example a job flyer) so you can read it yourself when the OCR text is unclear. ' +
      'Use the messageId from a job (post.messageId) or a message (id). Documents are described, not returned.',
    inputSchema: { messageId: z.string().min(1) },
    annotations: { readOnlyHint: true },
  },
  async ({ messageId }) => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/messages/${encodeURIComponent(messageId)}/media`, {
        headers: { Authorization: `Bearer ${config.API_KEY}` },
      });
    } catch {
      return errorResult('The WhatsApp gateway is not running.');
    }
    if (!response.ok) return errorResult(response.status === 404 ? 'No downloaded media for that message.' : `HTTP ${String(response.status)}`);
    const mimeType = (response.headers.get('content-type') ?? 'application/octet-stream').split(';')[0] ?? 'application/octet-stream';
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!mimeType.startsWith('image/')) {
      return textResult({ mimeType, sizeBytes: bytes.length, note: 'Not an image. Fetch it from the gateway API if needed.' });
    }
    if (bytes.length > MAX_IMAGE_BYTES) return errorResult('Image is larger than 5 MB.');
    return { content: [{ type: 'image', data: bytes.toString('base64'), mimeType }] };
  },
);

await server.connect(new StdioServerTransport());
console.error(`whatsapp-gateway MCP server ready (gateway at ${baseUrl})`);
