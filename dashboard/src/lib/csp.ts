/** Where the browser reads the gateway (see lib/gateway-browser.ts); the only outside origin the app talks to. */
const gatewayOrigin = new URL(process.env.NEXT_PUBLIC_GATEWAY_URL ?? 'http://127.0.0.1:4100').origin;

/**
 * The app's Content Security Policy (hosted-dashboard plan, H6). The paired gateway secret lives in this
 * origin's local storage, so no script may run here except our own: Next.js's scripts carry this request's
 * nonce, and 'strict-dynamic' lets only those load further chunks. Inline style attributes stay allowed
 * (Radix positions popovers with them); they cannot run code.
 */
export function contentSecurityPolicy(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' ${gatewayOrigin}`,
    `img-src 'self' data: blob: ${gatewayOrigin}`,
    `media-src 'self' ${gatewayOrigin}`,
    `frame-src 'self' ${gatewayOrigin}`,
    // The service worker that shows notifications (public/sw.js). Under 'strict-dynamic' the 'self' in script-src
    // does not count, so without this the browser refuses to register it.
    "worker-src 'self'",
    "manifest-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'", // no other site may frame the app; 'self' keeps same-origin width checks working
  ].join('; ');
}
