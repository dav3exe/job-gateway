/** Release versions, kept apart from updater.ts (which needs Electron) so tests can load them. */

/** "0.2.1" > "0.2.0": plain x.y.z versions, which is all the releases use. */
export function isNewer(candidate: string, current: string): boolean {
  const parse = (version: string) => version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const [a, b] = [parse(candidate), parse(current)];
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** The version a release tag names: "desktop-v0.2.1" is 0.2.1; any other tag is not an app release. */
export function versionOfTag(tag: unknown): string | null {
  const match = typeof tag === 'string' ? /^desktop-v(\d+\.\d+\.\d+)$/.exec(tag) : null;
  return match?.[1] ?? null;
}
