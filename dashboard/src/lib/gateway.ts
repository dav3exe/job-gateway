import 'server-only';
import { z } from 'zod';
import { connection } from 'next/server';
import { gatewayEnv } from './env';
import { createGatewayApi, dataFrom, errorFrom, GatewayError } from './gateway-core';

export { GatewayError } from './gateway-core';

/** Calls the local gateway API with its key. The key never leaves the server. */
async function call<T extends z.ZodType>(path: string, schema: T, init: RequestInit = {}): Promise<z.infer<T>> {
  // Gateway data is live and per-request: never fetch it while prerendering at build time.
  await connection();
  const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
  let response: Response;
  try {
    response = await fetch(`${GATEWAY_URL}${path}`, {
      ...init,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GatewayError('The gateway is not running.', 503, 'GATEWAY_DOWN');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw errorFrom(response.status, body);
  return dataFrom(body, schema);
}

/** DELETE calls: the gateway answers 204 with no body, so they do not go through call(). */
async function remove(path: string): Promise<void> {
  await connection();
  const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
  const response = await fetch(`${GATEWAY_URL}${path}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${GATEWAY_API_KEY}` },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response) throw new GatewayError('The gateway is not running.', 503, 'GATEWAY_DOWN');
  if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
}

export const gateway = {
  ...createGatewayApi(call, remove),

  /**
   * Dictation: 16 kHz mono 16-bit audio to text, by the gateway's local Whisper model. Own fetch
   * because the body is binary and the first call loads the model, which takes longer than 10 s.
   */
  async transcribe(audio: ArrayBuffer): Promise<string> {
    await connection();
    const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
    const response = await fetch(`${GATEWAY_URL}/api/transcribe`, {
      method: 'POST',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}`, 'Content-Type': 'application/octet-stream' },
      body: audio,
      signal: AbortSignal.timeout(120_000),
    }).catch(() => null);
    if (!response) throw new GatewayError('The gateway is not running, or took too long to transcribe.', 503, 'GATEWAY_DOWN');
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw errorFrom(response.status, body);
    return dataFrom(body, z.object({ text: z.string() })).text;
  },

  /** Raw media bytes for the media route; returns null when the gateway has no file for it. */
  async media(messageId: string): Promise<{ body: ArrayBuffer; contentType: string } | null> {
    await connection();
    const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
    const response = await fetch(`${GATEWAY_URL}/api/messages/${encodeURIComponent(messageId)}/media`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}` },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) return null;
    return { body: await response.arrayBuffer(), contentType: response.headers.get('content-type') ?? 'application/octet-stream' };
  },

  /**
   * A watched chat's picture or a job site's logo for the picture routes; null when there is none (or the
   * gateway is older and has no such route), so the page shows the icon instead.
   */
  async picture(kind: 'chats' | 'sources', id: string): Promise<{ body: ArrayBuffer; contentType: string } | null> {
    await connection();
    const { GATEWAY_URL, GATEWAY_API_KEY } = gatewayEnv();
    const path = kind === 'chats' ? `/api/chats/${encodeURIComponent(id)}/picture` : `/api/sources/${encodeURIComponent(id)}/logo`;
    const response = await fetch(`${GATEWAY_URL}${path}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${GATEWAY_API_KEY}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const contentType = response?.headers.get('content-type') ?? '';
    // The gateway only keeps PNG, JPEG, GIF, WebP and ICO; anything else is not passed on.
    if (!response?.ok || !/^image\/(png|jpeg|gif|webp|x-icon)(;|$)/.test(contentType)) return null;
    // The body can still fail after the headers (the gateway closes a response whose file read failed).
    const body = await response.arrayBuffer().catch(() => null);
    return body ? { body, contentType } : null;
  },
};
