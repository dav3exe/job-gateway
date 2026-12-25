import { afterEach, describe, expect, it, vi } from 'vitest';

// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like import-gateway.test.ts.
const desktopModule = '../desktop/src/main/gateway-api.ts';
const { GatewayApi } = (await import(desktopModule)) as {
  GatewayApi: new (baseUrl: () => string, apiKey: () => string) => { live: () => Promise<{ chats: { id: string }[]; sites: { id: string }[] }> };
};

const items = (prefix: string, from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ id: `${prefix}${String(from + i)}`, name: 'x' }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the desktop window reading the gateway', () => {
  it('reads every watched chat and website, page after page', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const { pathname, searchParams } = new URL(url);
      asked.push(`${pathname}?${searchParams.toString()}`);
      const cursor = searchParams.get('cursor');
      const data =
        pathname === '/api/chats'
          ? cursor === null
            ? { items: items('c', 0, 200), nextCursor: 'next' }
            : { items: items('c', 200, 250), nextCursor: null }
          : pathname === '/api/sources'
            ? cursor === null
              ? { items: items('s', 0, 200), nextCursor: 'more' }
              : { items: items('s', 200, 230), nextCursor: null }
            : { items: [] };
      return Promise.resolve(new Response(JSON.stringify({ data }), { status: 200 }));
    });
    const live = await new GatewayApi(() => 'http://127.0.0.1:4100', () => 'key').live();
    expect(live.chats).toHaveLength(250);
    expect(live.sites).toHaveLength(230);
    expect(asked).toContain('/api/chats?monitored=true&limit=200&cursor=next');
    expect(asked).toContain('/api/sources?limit=200&cursor=more');
  });

  it('stops after 20 pages if the gateway never says it is done', async () => {
    let pages = 0;
    vi.stubGlobal('fetch', (url: string) => {
      const { pathname } = new URL(url);
      if (pathname === '/api/chats') pages++;
      return Promise.resolve(new Response(JSON.stringify({ data: { items: [{ id: 'same' }], nextCursor: 'again' } }), { status: 200 }));
    });
    await new GatewayApi(() => 'http://127.0.0.1:4100', () => 'key').live();
    expect(pages).toBe(20);
  });
});
