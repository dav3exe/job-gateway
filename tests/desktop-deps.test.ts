import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Manifest = Record<'dependencies' | 'devDependencies' | 'optionalDependencies', Record<string, string> | undefined>;

const read = (path: string): Record<string, string> => {
  const manifest = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Manifest;
  return { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies };
};

describe('the desktop app packages', () => {
  // The app bundles the gateway from src/, so a package both use must be the version the gateway is tested with.
  it('use the same version as the gateway for every package both list', () => {
    const root = read('../package.json');
    const desktop = read('../desktop/package.json');
    const different = Object.entries(desktop).flatMap(([name, version]) => {
      const rootVersion = root[name];
      return rootVersion !== undefined && rootVersion !== version
        ? [`${name}: root ${rootVersion}, desktop ${version}`]
        : [];
    });
    expect(different).toEqual([]);
  });
});
