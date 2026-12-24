import { describe, expect, it } from 'vitest';
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like agent-instructions.test.ts.
const desktopModule = '../desktop/src/main/versions.ts';
const { isNewer, versionOfTag } = (await import(desktopModule)) as {
  isNewer: (candidate: string, current: string) => boolean;
  versionOfTag: (tag: unknown) => string | null;
};

describe('desktop release versions', () => {
  it('compares each part as a number', () => {
    expect(isNewer('0.10.0', '0.9.0')).toBe(true);
    expect(isNewer('0.9.0', '0.10.0')).toBe(false);
    expect(isNewer('0.3.1', '0.3.1')).toBe(false);
  });

  it('reads the version only from a desktop release tag', () => {
    expect(versionOfTag('desktop-v0.3.1')).toBe('0.3.1');
    expect(versionOfTag('v1.0')).toBeNull();
    expect(versionOfTag(undefined)).toBeNull();
  });
});
