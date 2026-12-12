import type { RequestHandler } from 'express';

/** The names this machine answers to when the API is bound to the loopback address. */
export const LOOPBACK_HOSTNAMES: readonly string[] = ['127.0.0.1', 'localhost', '::1'];

/**
 * The hostname part of a Host header, lower case, without the port, the IPv6 brackets or a trailing dot.
 * Returns null for a missing or malformed header.
 */
export function hostnameOf(host: string | undefined): string | null {
  if (!host) return null;
  const value = host.trim().toLowerCase();
  let name: string;
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end === -1) return null;
    name = value.slice(1, end);
    const rest = value.slice(end + 1);
    if (rest !== '' && !/^:\d{1,5}$/.test(rest)) return null;
  } else {
    const parts = value.split(':');
    if (parts.length > 2) return null;
    const [first, port] = parts;
    if (port !== undefined && !/^\d{1,5}$/.test(port)) return null;
    name = first ?? '';
  }
  name = name.endsWith('.') ? name.slice(0, -1) : name;
  return name === '' ? null : name;
}

/**
 * Answers only requests addressed to this machine by a loopback name. A web page can make its own
 * domain resolve to 127.0.0.1 (DNS rebinding), but the browser still sends that domain in the Host
 * header, so checking it keeps such pages out. The port is not checked: the name is what matters.
 */
export function requireLocalHost(hostnames: readonly string[] = LOOPBACK_HOSTNAMES): RequestHandler {
  const allowed = new Set(hostnames.map((name) => name.toLowerCase()));
  return (req, res, next) => {
    const name = hostnameOf(req.get('host'));
    if (name === null || !allowed.has(name)) {
      res.status(421).json({ message: 'This gateway only answers requests addressed to this computer (127.0.0.1 or localhost).', code: 'WRONG_HOST' });
      return;
    }
    next();
  };
}

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'Authorization, Content-Type';

/**
 * Lets the listed web origins (the hosted dashboard) call the API from a browser, and refuses every
 * other site. Origins are compared exactly, never reflected. Requests without an Origin header
 * (agents, scripts, the MCP server) are not affected; they still need an API key.
 *
 * Note that a browser can still send a simple request from any site without asking first: this
 * check stops that site from reading the answer, and the API key stops it from doing anything.
 */
export function dashboardCors(origins: readonly string[]): RequestHandler {
  const allowed = new Set(origins);
  return (req, res, next) => {
    res.vary('Origin');
    const origin = req.get('origin');
    if (origin === undefined) {
      next();
      return;
    }
    if (!allowed.has(origin)) {
      res.status(403).json({ message: 'This website is not allowed to use the gateway.', code: 'ORIGIN_NOT_ALLOWED' });
      return;
    }
    res.set('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.set({
        'Access-Control-Allow-Methods': ALLOWED_METHODS,
        'Access-Control-Allow-Headers': ALLOWED_HEADERS,
        'Access-Control-Max-Age': '600',
      });
      // Chrome asks before a public website may reach a private address such as 127.0.0.1.
      if (req.get('access-control-request-private-network') === 'true') res.set('Access-Control-Allow-Private-Network', 'true');
      res.status(204).end();
      return;
    }
    next();
  };
}
