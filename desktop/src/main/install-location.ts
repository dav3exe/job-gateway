import { homedir } from 'node:os';

/**
 * Mac only: a warning when the app runs from somewhere that will not last. macOS runs a quarantined app that was
 * not dragged into Applications from a random read-only copy (App Translocation), or from the disk image itself,
 * and the paths "Copy agent instructions" gives an agent then stop working after a restart.
 * Null when the app is where it should be, and always on other systems.
 */
export function installWarning(exe: string, platform: NodeJS.Platform, home: string = homedir()): string | null {
  if (platform !== 'darwin') return null;
  const where = exe.startsWith('/Volumes/') ? 'from the disk image' : exe.includes('/AppTranslocation/') ? 'from a temporary copy macOS made' : null;
  const inApplications = exe.startsWith('/Applications/') || exe.startsWith(`${home}/Applications/`);
  if (!where && inApplications) return null;
  return `Job Gateway is running ${where ?? 'from outside the Applications folder'}. Quit it, drag Job Gateway onto Applications in Finder (a copy made with a command can be treated the same way), then open it from there. Until then, the paths in Copy agent instructions stop working after a restart.`;
}
