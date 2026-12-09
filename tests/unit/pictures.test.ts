import type { LookupAddress } from 'node:dns';
import { describe, expect, it } from 'vitest';
import { BlockedAddressError, guardedFetch, guardedLookup, isBlockedAddress } from '../../src/lib/guarded-fetch.js';
import { mimeForExt, sniffImage } from '../../src/lib/image-type.js';
import { fetchSiteLogo, logoCandidates, parseAttributes, type Fetcher } from '../../src/lib/site-logo.js';

/** Synthetic picture bytes: only the first bytes matter to the check. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]);
const WEBP = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe('sniffImage', () => {
  it.each([
    ['png', PNG, 'image/png'],
    ['jpg', JPEG, 'image/jpeg'],
    ['gif', Buffer.from('GIF89a\u0001\u0000', 'latin1'), 'image/gif'],
    ['webp', WEBP, 'image/webp'],
    ['ico', ICO, 'image/x-icon'],
  ])('knows %s from its first bytes', (ext, data, mime) => {
    expect(sniffImage(data)).toEqual({ ext, mime });
    expect(mimeForExt(ext)).toBe(mime);
  });

  it('refuses SVG, HTML and empty data whatever they claim to be', () => {
    expect(sniffImage(SVG)).toBeNull();
    expect(sniffImage(Buffer.from('<!doctype html><title>Not found</title>'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
    expect(mimeForExt('svg')).toBeNull();
  });
});

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '::ffff:192.168.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    'localhost',
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '::ffff:808:808'])('allows the public address %s', (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe('guardedLookup', () => {
  const resolver = (addresses: LookupAddress[]) => (_host: string, _options: unknown, callback: (error: NodeJS.ErrnoException | null, found: LookupAddress[]) => void) => {
    callback(null, addresses);
  };

  function lookup(addresses: LookupAddress[], all: boolean): Promise<{ error: Error | null; address: unknown }> {
    return new Promise((done) => {
      guardedLookup(resolver(addresses))('jobs.example', { all }, (error, address) => {
        done({ error, address });
      });
    });
  }

  it('passes on a name that resolves to public addresses only', async () => {
    expect(await lookup([{ address: '93.184.216.34', family: 4 }], false)).toEqual({ error: null, address: '93.184.216.34' });
    expect((await lookup([{ address: '93.184.216.34', family: 4 }], true)).address).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('refuses a name when any of its addresses is private, so it cannot slip through on a second address', async () => {
    const result = await lookup(
      [
        { address: '93.184.216.34', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ],
      true,
    );
    expect(result.error).toBeInstanceOf(BlockedAddressError);
  });
});

describe('guardedFetch', () => {
  it.each(['http://127.0.0.1:4100/api/health', 'http://[::1]:4100/', 'http://[::ffff:127.0.0.1]:4100/', 'http://192.168.1.1/', 'http://localhost:4100/', 'file:///C:/Windows/win.ini', 'http://user:pw@example.com/'])(
    'refuses %s before reading anything',
    async (url) => {
      await expect(guardedFetch(url, { maxBytes: 1024, accept: 'text/html' })).rejects.toBeInstanceOf(BlockedAddressError);
    },
  );
});

describe('parseAttributes', () => {
  it('reads quoted, single-quoted and unquoted values, keeps slashes inside values, and lower-cases names', () => {
    expect(Object.fromEntries(parseAttributes(` REL="Icon" href='/a/b.png' sizes=32x32 data-x=/c/d.ico /`))).toEqual({
      rel: 'Icon',
      href: '/a/b.png',
      sizes: '32x32',
      'data-x': '/c/d.ico',
    });
  });

  it('stays fast on hostile tags: a huge name without "=", and many unclosed link tags', () => {
    const started = performance.now();
    parseAttributes(` ${'a'.repeat(128 * 1024)}`);
    logoCandidates('<link '.repeat(80_000), new URL('https://jobs.example/'));
    logoCandidates(`<link rel="icon" ${'x'.repeat(400 * 1024)}`, new URL('https://jobs.example/'));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('logoCandidates', () => {
  const page = new URL('https://jobs.example/careers');

  it('ranks apple-touch-icon, then icon, then /favicon.ico, resolved against the page and without SVG', () => {
    const html = `
      <link rel="stylesheet" href="/site.css">
      <link rel="icon" href="/static/icon-32.png" sizes="32x32">
      <link href='https://cdn.jobs.example/touch.png' rel='apple-touch-icon'>
      <link rel="icon" type="image/svg+xml" href="/icon.svg">
      <link rel="shortcut icon" href="favicon.ico">`;

    expect(logoCandidates(html, page).map((url) => url.href)).toEqual([
      'https://cdn.jobs.example/touch.png',
      'https://jobs.example/static/icon-32.png',
      'https://jobs.example/favicon.ico',
    ]);
  });

  it('tries at most five icons, /favicon.ico last, however many the page names', () => {
    const html = Array.from({ length: 1000 }, (_, n) => `<link rel="icon" href="/icon-${String(n)}.png">`).join('');

    const list = logoCandidates(html, page).map((url) => url.href);

    expect(list).toHaveLength(5);
    expect(list.at(-1)).toBe('https://jobs.example/favicon.ico');
  });

  it('finds the icon after letters that change length when lower-cased', () => {
    const html = '<title>İİİİ Jobs</title><LINK REL="icon" HREF="/real.png">';

    expect(logoCandidates(html, page).map((url) => url.href)).toEqual(['https://jobs.example/real.png', 'https://jobs.example/favicon.ico']);
  });

  it('falls back to /favicon.ico when the page names no icon', () => {
    expect(logoCandidates('<html><head><title>Jobs</title></head></html>', page).map((url) => url.href)).toEqual(['https://jobs.example/favicon.ico']);
  });
});

describe('fetchSiteLogo', () => {
  /** A fake web: each address answers with a status and body; anything else is 404. */
  function fakeWeb(pages: Record<string, { status?: number; body: Buffer | string }>): Fetcher {
    return (url) => {
      const page = pages[url.href];
      const body = page ? (typeof page.body === 'string' ? Buffer.from(page.body) : page.body) : Buffer.from('Not found');
      return Promise.resolve({ url, status: page?.status ?? (page ? 200 : 404), contentType: null, body });
    };
  }

  it('returns the first icon the home page names that is a real picture', async () => {
    const web = fakeWeb({
      'https://jobs.example/': { body: '<link rel="apple-touch-icon" href="/fake.png"><link rel="icon" href="/real.png">' },
      'https://jobs.example/fake.png': { body: SVG },
      'https://jobs.example/real.png': { body: PNG },
    });

    expect(await fetchSiteLogo('https://jobs.example/search?q=react', web)).toEqual(PNG);
  });

  it('reads only the start of a long home page, where its icon links are', async () => {
    const asked: { href: string; truncate: boolean | undefined }[] = [];
    const web: Fetcher = (url, options) => {
      asked.push({ href: url.href, truncate: options.truncate });
      const body = url.pathname === '/' ? Buffer.from('<link rel="icon" href="/icon.png">') : PNG;
      return Promise.resolve({ url, status: 200, contentType: null, body });
    };

    expect(await fetchSiteLogo('https://jobs.example/', web)).toEqual(PNG);
    expect(asked).toEqual([
      { href: 'https://jobs.example/', truncate: true },
      { href: 'https://jobs.example/icon.png', truncate: undefined },
    ]);
  });

  it('falls back to /favicon.ico, and returns null when there is no picture at all', async () => {
    expect(await fetchSiteLogo('https://jobs.example/', fakeWeb({ 'https://jobs.example/': { body: '' }, 'https://jobs.example/favicon.ico': { body: ICO } }))).toEqual(ICO);
    expect(await fetchSiteLogo('https://jobs.example/', fakeWeb({ 'https://jobs.example/': { body: '' } }))).toBeNull();
  });

  it('rejects instead of saying "no logo" when every icon timed out or the server failed, so the saved one is kept', async () => {
    const timingOut: Fetcher = (url) =>
      url.pathname === '/' ? Promise.resolve({ url, status: 200, contentType: null, body: Buffer.from('<link rel="icon" href="/i.png">') }) : Promise.reject(new Error('The operation was aborted due to timeout'));
    const failing = fakeWeb({ 'https://jobs.example/': { status: 503, body: 'Down' } });

    await expect(fetchSiteLogo('https://jobs.example/', timingOut)).rejects.toThrow('timeout');
    await expect(fetchSiteLogo('https://jobs.example/', failing)).rejects.toThrow('503');
  });

  it('gives up when the whole fetch passes its deadline', async () => {
    const slow: Fetcher = (url, options) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          reject(new Error(`aborted ${url.href}`));
        });
      });

    await expect(fetchSiteLogo('https://jobs.example/', slow, 50)).rejects.toThrow('aborted');
  });

  it('returns null for an address that is not allowed, and rejects when the site cannot be reached (to try again later)', async () => {
    const blocked: Fetcher = () => Promise.reject(new BlockedAddressError('127.0.0.1'));
    const offline: Fetcher = () => Promise.reject(new Error('getaddrinfo ENOTFOUND jobs.example'));

    expect(await fetchSiteLogo('http://127.0.0.1:4100/', blocked)).toBeNull();
    await expect(fetchSiteLogo('https://jobs.example/', offline)).rejects.toThrow('ENOTFOUND');
  });
});
