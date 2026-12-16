import { describe, expect, it } from 'vitest';
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like agent-instructions.test.ts.
const desktopModule = '../desktop/src/main/install-location.ts';
const { installWarning } = (await import(desktopModule)) as { installWarning: (exe: string, platform: NodeJS.Platform, home?: string) => string | null };


describe('installWarning', () => {
  const home = '/Users/chloe';
  it('is quiet in Applications and on other systems', () => {
    expect(installWarning('/Applications/Job Gateway.app/Contents/MacOS/Job Gateway', 'darwin', home)).toBeNull();
    expect(installWarning(`${home}/Applications/Job Gateway.app/Contents/MacOS/Job Gateway`, 'darwin', home)).toBeNull();
    expect(installWarning('C:\\Users\\x\\AppData\\Local\\Programs\\Job Gateway\\Job Gateway.exe', 'win32', home)).toBeNull();
  });
  it('warns for a disk image, a translocated copy and any other folder', () => {
    expect(installWarning('/Volumes/Job Gateway/Job Gateway.app/Contents/MacOS/Job Gateway', 'darwin', home)).toMatch(/disk image/);
    expect(installWarning('/private/var/folders/x/AppTranslocation/ABC/d/Job Gateway.app/Contents/MacOS/Job Gateway', 'darwin', home)).toMatch(/temporary copy/);
    expect(installWarning(`${home}/Downloads/Job Gateway.app/Contents/MacOS/Job Gateway`, 'darwin', home)).toMatch(/outside the Applications folder/);
  });
});
