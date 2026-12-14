'use client';

import { ArrowUpRight, Download } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { APP_DOWNLOADS, desktopSystemOf, type DesktopSystem } from '@/lib/app-downloads';

const noSubscribe = () => () => undefined;

/** The visitor's system, read after hydration so the server and the first client render agree. */
function useDesktopSystem(): DesktopSystem | null {
  return useSyncExternalStore(
    noSubscribe,
    () => desktopSystemOf(navigator.userAgent),
    () => null,
  );
}

interface Download {
  href: string;
  label: string;
}

const WINDOWS: Download = { href: APP_DOWNLOADS.windows, label: 'Download for Windows' };
const MAC_ARM: Download = { href: APP_DOWNLOADS.macArm, label: 'Download for Mac (Apple Silicon)' };
const MAC_INTEL: Download = { href: APP_DOWNLOADS.macIntel, label: 'Download for Mac (Intel)' };

function WindowsSteps() {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-bold">On Windows</h3>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        <li>Open the download and install it.</li>
        <li>
          If &ldquo;Windows protected your PC&rdquo; appears, click <span className="font-bold">More info</span>, then <span className="font-bold">Run anyway</span>.
        </li>
      </ol>
    </div>
  );
}

function MacSteps() {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-bold">On a Mac</h3>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        <li>Open the download and drag Job Gateway onto Applications.</li>
        <li>
          Open Job Gateway. When macOS says it could not verify it, click <span className="font-bold">Done</span>.
        </li>
        <li>
          Open <span className="font-bold">System Settings</span>, then <span className="font-bold">Privacy &amp; Security</span>. Scroll down and click{' '}
          <span className="font-bold">Open Anyway</span> beside &ldquo;Job Gateway was blocked&rdquo;.
        </li>
        <li>
          Enter your Mac password, then click <span className="font-bold">Open</span>.
        </li>
      </ol>
      <p className="text-muted">Which Mac? Apple menu, About This Mac: &ldquo;Chip: Apple M…&rdquo; is Apple Silicon, &ldquo;Processor: Intel&rdquo; is Intel.</p>
    </div>
  );
}

/**
 * The Windows and Mac downloads of the desktop app, the visitor's own system first, with what to do the
 * first time it opens (it is not signed yet, so both systems warn). `primary` makes the first download the
 * view's red button; leave it off where the view already has one.
 */
export function DownloadAppBody({ primary = false, intro }: { primary?: boolean; intro?: React.ReactNode }) {
  const system = useDesktopSystem();
  const downloads = system === 'mac' ? [MAC_ARM, MAC_INTEL, WINDOWS] : [WINDOWS, MAC_ARM, MAC_INTEL];
  const macFirst = system === 'mac';

  return (
    <div className="flex flex-col gap-4 p-4 text-[0.8125rem]">
      {intro}
      {system === 'other' ? <p className="text-muted">The app runs on Windows and Mac computers. Open this page on the computer you want it on.</p> : null}
      <div className="flex flex-wrap gap-2">
        {downloads.map((download, index) => (
          <Button key={download.href} asChild variant={primary && index === 0 && system !== 'other' ? 'primary' : 'default'}>
            <a href={download.href}>
              <Download aria-hidden size={16} strokeWidth={1.5} />
              {download.label}
            </a>
          </Button>
        ))}
      </div>
      <p className="text-muted">About 320 MB. It is not signed yet, so the first time you open it your computer warns you:</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {macFirst ? (
          <>
            <MacSteps />
            <WindowsSteps />
          </>
        ) : (
          <>
            <WindowsSteps />
            <MacSteps />
          </>
        )}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <a href={APP_DOWNLOADS.testerNotes} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
          Notes for testers
          <ArrowUpRight aria-hidden size={14} strokeWidth={1.5} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <a href={APP_DOWNLOADS.allVersions} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
          All versions
          <ArrowUpRight aria-hidden size={14} strokeWidth={1.5} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </p>
    </div>
  );
}
