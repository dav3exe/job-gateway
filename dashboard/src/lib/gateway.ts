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

export const gateway = createGatewayApi(call, remove);
