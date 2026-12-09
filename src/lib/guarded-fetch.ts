import { lookup as dnsLookup, type LookupAddress, type LookupAllOptions } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/**
 * Fetching a page the gateway was given (a job website an agent or the owner added) must never reach this
 * computer or the local network: an address like http://127.0.0.1:4100 would otherwise let a site entry
 * read the gateway itself. Every hop is checked, at connect time, against these ranges.
 */
const PRIVATE = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  PRIVATE.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 127], // unspecified and loopback
  ['64:ff9b::', 96], // NAT64, which can lead to private IPv4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const) {
  PRIVATE.addSubnet(address, prefix, 'ipv6');
}

/** True for any address on this computer or a private, link-local, shared or reserved network, or not an IP at all. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return PRIVATE.check(address, 'ipv4');
  if (family !== 6) return true;
  // IPv4 written as IPv6 (::ffff:a.b.c.d) is judged as the IPv4 address. Not a BlockList rule: BlockList
  // also matches plain IPv4 addresses against such a rule, which would block every IPv4 address.
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (dotted?.[1]) return PRIVATE.check(dotted[1], 'ipv4');
  // The URL parser writes [::ffff:127.0.0.1] as [::ffff:7f00:1].
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
  if (hex?.[1] && hex[2]) {
    const high = parseInt(hex[1], 16);
    const low = parseInt(hex[2], 16);
    return PRIVATE.check(`${String(high >> 8)}.${String(high & 255)}.${String(low >> 8)}.${String(low & 255)}`, 'ipv4');
  }
  return PRIVATE.check(address, 'ipv6');
}

export class BlockedAddressError extends Error {
  constructor(host: string) {
    super(`${host} is on this computer or a private network, so it is not fetched.`);
    this.name = 'BlockedAddressError';
  }
}

type Resolver = (hostname: string, options: LookupAllOptions, callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

/** A DNS lookup that fails when any address the name resolves to is blocked (checked when connecting, so a name cannot switch addresses after a check). */
export function guardedLookup(resolve: Resolver = dnsLookup): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, '', 4);
        return;
      }
      const first = addresses[0];
      if (!first || addresses.some((entry) => isBlockedAddress(entry.address))) {
        callback(new BlockedAddressError(hostname), '', 4);
        return;
      }
      if (options.all) callback(null, addresses);
      else callback(null, first.address, first.family);
    });
  };
}

export class TooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`The response is larger than ${String(maxBytes)} bytes.`);
    this.name = 'TooLargeError';
  }
}

export interface GuardedResponse {
  /** Where the response came from, after redirects. */
  url: URL;
  status: number;
  contentType: string | null;
  body: Buffer;
}

export interface GuardedFetchOptions {
  maxBytes: number;
  /** Keep the first maxBytes of a longer body instead of failing (for a page whose head is all that is needed). */
  truncate?: boolean;
  accept: string;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Stops the fetch early too (for a deadline shared by several fetches). */
  signal?: AbortSignal;
}

function requestOnce(url: URL, options: GuardedFetchOptions, signal: AbortSignal): Promise<{ status: number; location: string | null; contentType: string | null; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(
      url,
      {
        method: 'GET',
        headers: { accept: options.accept, 'user-agent': 'Mozilla/5.0 (compatible; local job dashboard)' },
        lookup: guardedLookup(),
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = typeof response.headers.location === 'string' ? response.headers.location : null;
        const contentType = response.headers['content-type'] ?? null;
        if (status >= 300 && status < 400) {
          // Its body is not needed and is not size-checked, so it is closed, not read.
          response.destroy();
          resolve({ status, location, contentType, body: Buffer.alloc(0) });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > options.maxBytes) {
            if (options.truncate) {
              chunks.push(chunk.subarray(0, chunk.length - (size - options.maxBytes)));
              response.destroy();
              resolve({ status, location, contentType, body: Buffer.concat(chunks) });
              return;
            }
            response.destroy(new TooLargeError(options.maxBytes));
            return;
          }
          chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () => {
          resolve({ status, location, contentType, body: Buffer.concat(chunks) });
        });
      },
    );
    request.on('error', reject);
    // A site answering 101 (switching protocols) gets no response callback; without this the fetch would never settle.
    request.on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new Error('The site tried to switch protocols.'));
    });
    request.end();
  });
}

/**
 * GET over http or https that refuses private addresses on every hop, follows at most a few redirects by
 * hand, stops at `maxBytes` and gives up after `timeoutMs`. Network failures reject; HTTP errors resolve with
 * their status, for the caller to judge.
 */
export async function guardedFetch(target: string | URL, options: GuardedFetchOptions): Promise<GuardedResponse> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 5000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  let url = new URL(target);
  for (let hop = 0; hop <= (options.maxRedirects ?? 3); hop += 1) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedAddressError(url.protocol);
    // An IP written in the address is connected to without a lookup, so it is checked here.
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) !== 0 && isBlockedAddress(host)) throw new BlockedAddressError(host);
    if (url.username || url.password) throw new BlockedAddressError('an address with a user name');
    const result = await requestOnce(url, options, signal);
    if (result.status >= 300 && result.status < 400 && result.location) {
      url = new URL(result.location, url);
      continue;
    }
    return { url, status: result.status, contentType: result.contentType, body: result.body };
  }
  throw new Error('Too many redirects.');
}
