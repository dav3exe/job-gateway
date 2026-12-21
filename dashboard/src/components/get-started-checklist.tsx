'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConnectStepBody, useGatewayConnection, type ConnectStatus } from '@/components/connect-step';
import { AppleMark, MacDownload, useDesktopSystem, WindowsDownload, WindowsMark } from '@/components/download-app';
import { GoogleMark } from '@/components/google-mark';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type StepId = 'signup' | 'install' | 'connect';

/** The app answers this browser, so it is installed. */
const APP_FOUND = new Set<ConnectStatus>(['found', 'pairing', 'paired']);

function StepNumber({ n, done, current }: { n: number; done: boolean; current: boolean }) {
  if (done) {
    return (
      <span className="grid size-6 shrink-0 place-items-center border-[1.5px] border-ink bg-white">
        <Check aria-hidden size={14} strokeWidth={2.5} />
      </span>
    );
  }
  return <span className={cn('num grid size-6 shrink-0 place-items-center text-xs font-bold text-white', current ? 'bg-red' : 'bg-ink')}>{n}</span>;
}

/**
 * One step: its number (red while it is the step to do now, a tick once done), its title and a short fact at the
 * right. A done step folds to that one line, with what it did in place of the fact.
 */
function Step({ n, title, fact, done, current, children }: { n: number; title: string; fact?: string; done: boolean; current: boolean; children?: React.ReactNode }) {
  return (
    <li className="border-b border-line-soft px-4 py-3.5 last:border-b-0 sm:px-5" aria-current={current ? 'step' : undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <StepNumber n={n} done={done} current={current} />
        <h3 className={cn('text-[0.9375rem] font-bold', done && 'text-muted')}>
          {done ? <span className="sr-only">Done: </span> : null}
          {title}
        </h3>
        {fact ? <span className="ml-auto text-xs text-muted max-sm:basis-full max-sm:pl-9">{fact}</span> : null}
      </div>
      {!done && children ? <div className="flex flex-col gap-3 pt-2.5 pl-9 text-[0.8125rem]">{children}</div> : null}
    </li>
  );
}

/** What to do the first time the app opens on Windows: it is not signed yet, so Windows warns about it. */
function WindowsFirstOpen() {
  return (
    <section aria-labelledby="first-open-windows" className="flex flex-col gap-1.5">
      <h4 id="first-open-windows" className="font-bold">
        If Windows warns you
      </h4>
      <p className="text-muted">The app is not signed yet, so Windows may stop it the first time.</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        <li>Open the download and install it.</li>
        <li>
          If &ldquo;Windows protected your PC&rdquo; appears, click <span className="font-bold">More info</span>, then <span className="font-bold">Run anyway</span>.
        </li>
      </ol>
    </section>
  );
}

/** What to do the first time the app opens on a Mac: macOS blocks an app it cannot verify until it is allowed. */
function MacFirstOpen() {
  return (
    <section aria-labelledby="first-open-mac" className="flex flex-col gap-1.5">
      <h4 id="first-open-mac" className="font-bold">
        Let the app open on your Mac
      </h4>
      <p className="text-muted">The app is not signed yet, so macOS blocks it the first time. Allow it once:</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        <li>
          Open the download and drag <span className="font-bold">Job Gateway</span> onto <span className="font-bold">Applications</span>.
        </li>
        <li>
          Open Job Gateway. When macOS says it could not verify the app, click <span className="font-bold">Done</span>.
        </li>
        <li>
          Open <span className="font-bold">System Settings</span>, then <span className="font-bold">Privacy &amp; Security</span>. Scroll down and click{' '}
          <span className="font-bold">Open Anyway</span> beside &ldquo;Job Gateway was blocked&rdquo;.
        </li>
        <li>
          Enter your Mac password, then click <span className="font-bold">Open</span>.
        </li>
      </ol>
      <p className="text-muted">Do this again each time you install a new version.</p>
    </section>
  );
}

/**
 * The download for the visitor's own system as the main button, what to do when that system warns on first open,
 * then a link that swaps to the other system. A phone or tablet gets both downloads, and a note to use a computer.
 */
function InstallBody({ current }: { current: boolean }) {
  const system = useDesktopSystem();
  const [chosen, setChosen] = useState<'windows' | 'mac' | null>(null);
  const intro = <p className="text-muted">Needed to read your WhatsApp and Telegram chats and job alert emails. What it reads stays on your computer.</p>;
  // Read after hydration: until then the step shows only what is the same for everyone.
  if (system === null) return intro;
  if (system === 'other') {
    return (
      <>
        {intro}
        <p>The app runs on Windows and Mac computers. Open this page on the computer you want it on.</p>
        <div className="flex flex-wrap gap-2">
          <WindowsDownload primary={false} />
          <MacDownload primary={false} />
        </div>
      </>
    );
  }
  const shown = chosen ?? system;
  const other = shown === 'mac' ? 'windows' : 'mac';
  return (
    <>
      {intro}
      <div>{shown === 'mac' ? <MacDownload primary={current} /> : <WindowsDownload primary={current} />}</div>
      {shown === 'mac' ? <MacFirstOpen /> : <WindowsFirstOpen />}
      <div>
        <Button type="button" variant="text" size="text" onClick={() => setChosen(other)} className="gap-1.5 text-[0.8125rem]">
          {other === 'mac' ? <AppleMark /> : <WindowsMark />}
          {other === 'mac' ? 'Using a Mac? Get the Mac version' : 'Using Windows? Get the Windows version'}
        </Button>
      </div>
    </>
  );
}

/**
 * Getting started as one list, in the order a new visitor needs it: sign up, install the desktop app, connect this
 * browser to it. The first step not done yet is the current one (its number red, its action the red button); every
 * step's action works at any time, so someone who already has the app can connect first. Once the app answers, the
 * install step is done. `signUp` is the Google sign-in address, or `'done'` for an account that is signed in, or
 * null where there are no accounts (the local dashboard), which leaves the step out.
 */
export function GetStartedChecklist({ signUp, error }: { signUp: string | 'done' | null; error?: string | null }) {
  const connection = useGatewayConnection();
  const appFound = APP_FOUND.has(connection.status);
  const done: Record<StepId, boolean> = { signup: signUp === 'done', install: appFound, connect: connection.status === 'paired' };
  const order: StepId[] = signUp === null ? ['install', 'connect'] : ['signup', 'install', 'connect'];
  const current = connection.status === 'pending' ? null : (order.find((id) => !done[id]) ?? null);
  const count = order.filter((id) => done[id]).length;

  return (
    <section className="module is-active self-start" aria-labelledby="get-set-up">
      <h2 id="get-set-up" className="module-head">
        Get set up
        <span className="head-aside num">
          {count} of {order.length} done
        </span>
      </h2>
      <ol>
        {order.map((id, index) => {
          const n = index + 1;
          const isCurrent = current === id;
          if (id === 'signup') {
            return (
              <Step key={id} n={n} title={done.signup ? 'Signed up' : 'Sign up'} done={done.signup} current={isCurrent}>
                {error ? (
                  <p role="alert" className="text-red">
                    {error}
                  </p>
                ) : null}
                {typeof signUp === 'string' && signUp !== 'done' ? (
                  <div>
                    <Button asChild variant={isCurrent ? 'primary' : 'default'} className="min-h-11 gap-3 pl-1.5 text-[0.9375rem]">
                      <a href={signUp}>
                        <span className="grid size-8 place-items-center bg-white">
                          <GoogleMark />
                        </span>
                        Sign up with Google
                      </a>
                    </Button>
                  </div>
                ) : null}
                <p className="text-muted">
                  Only looking for jobs on job websites? Signing up is all you need: your agent searches the sites you add, from any browser or phone. Google shares only your
                  email address with us.{' '}
                  <Link href="/privacy" className="font-medium underline underline-offset-2">
                    How we handle your data
                  </Link>
                </p>
              </Step>
            );
          }
          if (id === 'install') {
            return (
              <Step key={id} n={n} title={done.install ? 'App found on this computer' : 'Install the desktop app'} fact={done.install ? undefined : 'Windows and Mac · about 320 MB'} done={done.install} current={isCurrent}>
                <InstallBody current={isCurrent} />
              </Step>
            );
          }
          return (
            <Step
              key={id}
              n={n}
              title={done.connect ? 'This browser is connected to the app' : 'Connect this browser to the app'}
              fact={done.connect ? undefined : 'Works in Chrome or Edge'}
              done={done.connect}
              current={isCurrent}
            >
              {connection.status === 'ask' || connection.status === 'looking' || connection.status === 'missing' ? (
                <p>Open the app and type the 6 digit code it shows, so the dashboard can show the jobs from your chats and emails.</p>
              ) : null}
              <ConnectStepBody connection={connection} current={isCurrent} />
            </Step>
          );
        })}
      </ol>
    </section>
  );
}
