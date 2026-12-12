// Test only: a stand-in for the local gateway, to see whether a public https page
// can read data from 127.0.0.1 in the browser, and what the gateway must check.
import { createServer } from 'node:http';

const PORT = 4199;
// Stand-in for the hosted dashboard's origin.
const ALLOWED_ORIGINS = new Set(['https://example.com']);
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
// Test-only secret, printed in the README on purpose: this server serves one fake job and nothing else.
const TOKEN = 'h0-browser-test-only';

function log(req, status, note = '') {
  const h = req.headers;
  console.log(
    `${new Date().toISOString()} ${req.method} ${req.url} -> ${status}` +
      ` | host=${h.host} origin=${h.origin ?? '-'}` +
      ` pna=${h['access-control-request-private-network'] ?? '-'}` +
      ` auth=${h.authorization ? 'yes' : 'no'} ${note}`,
  );
}

const server = createServer((req, res) => {
  const origin = req.headers.origin;

  // DNS rebinding guard: a page on evil.com that resolves to 127.0.0.1 still sends Host: evil.com.
  if (!ALLOWED_HOSTS.has(req.headers.host ?? '')) {
    res.writeHead(421, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Wrong host', code: 'BAD_HOST' }));
    return log(req, 421, 'host rejected');
  }

  const corsHeaders = {};
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    corsHeaders['Access-Control-Allow-Origin'] = origin;
    corsHeaders['Vary'] = 'Origin';
  }

  if (req.method === 'OPTIONS') {
    if (!corsHeaders['Access-Control-Allow-Origin']) {
      res.writeHead(403);
      res.end();
      return log(req, 403, 'preflight origin rejected');
    }
    res.writeHead(204, {
      ...corsHeaders,
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      // Chrome's Private Network Access preflight asks for this.
      ...(req.headers['access-control-request-private-network'] === 'true'
        ? { 'Access-Control-Allow-Private-Network': 'true' }
        : {}),
      'Access-Control-Max-Age': '600',
    });
    res.end();
    return log(req, 204, 'preflight ok');
  }

  if (origin && !corsHeaders['Access-Control-Allow-Origin']) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Origin not allowed', code: 'BAD_ORIGIN' }));
    return log(req, 403, 'origin rejected');
  }

  if (req.headers.authorization !== `Bearer ${TOKEN}`) {
    res.writeHead(401, { 'Content-Type': 'application/json', ...corsHeaders });
    res.end(JSON.stringify({ message: 'Pair this gateway first', code: 'UNPAIRED' }));
    return log(req, 401, 'no or wrong token');
  }

  if (req.method === 'GET' && req.url === '/api/jobs') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...corsHeaders });
    res.end(JSON.stringify({ data: [{ id: 'job_1', title: 'Sample frontend role', status: 'new' }] }));
    return log(req, 200);
  }

  res.writeHead(404, { 'Content-Type': 'application/json', ...corsHeaders });
  res.end(JSON.stringify({ message: 'Not found', code: 'NOT_FOUND' }));
  log(req, 404);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Spike gateway on http://127.0.0.1:${PORT}, allowed origins: ${[...ALLOWED_ORIGINS].join(', ')}`);
});
