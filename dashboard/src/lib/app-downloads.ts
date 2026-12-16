/**
 * Where the Job Gateway desktop app is downloaded from: the newest published GitHub Release of the
 * repository. "releases/latest/download/<file>" always points at the newest one, so these links never
 * change; the file names are fixed in desktop/package.json (artifactName).
 */
const RELEASES = 'https://github.com/dav3exe/job-gateway/releases';

export const APP_DOWNLOADS = {
  windows: `${RELEASES}/latest/download/Job-Gateway-Setup.exe`,
  macArm: `${RELEASES}/latest/download/Job-Gateway-mac-arm64.dmg`,
  macIntel: `${RELEASES}/latest/download/Job-Gateway-mac-x64.dmg`,
  allVersions: RELEASES,
  testerNotes: 'https://github.com/dav3exe/job-gateway/blob/dev/docs/testers.md',
} as const;

export type DesktopSystem = 'windows' | 'mac' | 'other';

/** Which download to offer first. A browser cannot tell an Apple Silicon Mac from an Intel one, so a Mac gets both. */
export function desktopSystemOf(userAgent: string): DesktopSystem {
  if (/iPhone|iPad|Android/.test(userAgent)) return 'other';
  if (/Windows/.test(userAgent)) return 'windows';
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'mac';
  return 'other';
}
