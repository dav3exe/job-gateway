import { describe, expect, it } from 'vitest';
import { APP_DOWNLOADS, desktopSystemOf } from '@/lib/app-downloads';

describe('desktopSystemOf', () => {
  it('reads Windows, Mac and phones from the user agent', () => {
    expect(desktopSystemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('windows');
    expect(desktopSystemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15')).toBe('mac');
    expect(desktopSystemOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148')).toBe('other');
    expect(desktopSystemOf('Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15')).toBe('other');
    expect(desktopSystemOf('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('other');
    expect(desktopSystemOf('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0')).toBe('other');
  });
});

describe('APP_DOWNLOADS', () => {
  it('points at the newest release with the file names the desktop build makes', async () => {
    const { default: desktop } = (await import('../../desktop/package.json', { with: { type: 'json' } })) as {
      default: { build: { win: { artifactName: string }; mac: { artifactName: string } } };
    };
    expect(APP_DOWNLOADS.windows).toBe(`https://github.com/dav3exe/job-gateway/releases/latest/download/${desktop.build.win.artifactName.replace('${ext}', 'exe')}`);
    for (const [arch, href] of [['arm64', APP_DOWNLOADS.macArm], ['x64', APP_DOWNLOADS.macIntel]] as const) {
      expect(href).toBe(`https://github.com/dav3exe/job-gateway/releases/latest/download/${desktop.build.mac.artifactName.replace('${arch}', arch).replace('${ext}', 'dmg')}`);
    }
  });
});
