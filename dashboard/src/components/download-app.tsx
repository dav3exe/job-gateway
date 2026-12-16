'use client';

import { ArrowUpRight, Download, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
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

/**
 * The two systems' own marks, as labels on their download buttons only. Apple is Simple Icons 16.39.0 (CC0,
 * simpleicons.org); Simple Icons has no Windows mark, so it is drawn here as its four panes.
 */
function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0 fill-current">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function WindowsMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4 shrink-0 fill-current">
      <path d="M1 1h10.5v10.5H1zM12.5 1H23v10.5H12.5zM1 12.5h10.5V23H1zM12.5 12.5H23V23H12.5z" />
    </svg>
  );
}

function WindowsDownload({ primary }: { primary: boolean }) {
  return (
    <Button asChild variant={primary ? 'primary' : 'default'}>
      <a href={APP_DOWNLOADS.windows}>
        <WindowsMark />
        Download for Windows
      </a>
    </Button>
  );
}

const CHIPS = [
  { href: APP_DOWNLOADS.macArm, name: 'Apple Silicon', detail: 'M1 or later. "Chip: Apple M…" in About This Mac.' },
  { href: APP_DOWNLOADS.macIntel, name: 'Intel', detail: '"Processor: Intel" in About This Mac. Search by meaning does not run on these.' },
] as const;

/** A browser cannot tell the two kinds of Mac apart, so the Mac button asks which one before the download starts. */
function MacDownload({ primary }: { primary: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={primary ? 'primary' : 'default'}>
          <AppleMark />
          Download for Mac
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[min(30rem,94vw)]" aria-describedby="mac-chip-help">
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
          <DialogTitle>Which Mac do you have?</DialogTitle>
          <DialogClose asChild>
            <Button type="button" size="icon" aria-label="Close">
              <X aria-hidden className="size-4" strokeWidth={1.5} />
            </Button>
          </DialogClose>
        </div>
        <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
          <p id="mac-chip-help" className="text-muted">
            To check: Apple menu, then <span className="font-bold text-ink">About This Mac</span>.
          </p>
          <ul className="flex flex-col border border-line">
            {CHIPS.map((chip) => (
              <li key={chip.href} className="border-b border-line-soft last:border-b-0">
                <a
                  href={chip.href}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 px-3 py-2.5 transition-colors duration-200 ease-out hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                >
                  <Download aria-hidden size={16} strokeWidth={1.5} className="shrink-0" />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-bold">{chip.name}</span>
                    <span className="text-muted">{chip.detail}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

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
  const macFirst = system === 'mac';

  return (
    <div className="flex flex-col gap-4 p-4 text-[0.8125rem]">
      {intro}
      {system === 'other' ? <p className="text-muted">The app runs on Windows and Mac computers. Open this page on the computer you want it on.</p> : null}
      <div className="flex flex-wrap gap-2">
        {macFirst ? (
          <>
            <MacDownload primary={primary} />
            <WindowsDownload primary={false} />
          </>
        ) : (
          <>
            <WindowsDownload primary={primary && system === 'windows'} />
            <MacDownload primary={false} />
          </>
        )}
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
