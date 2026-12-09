import Link from 'next/link';
import { setSetupHidden } from '@/app/(app)/actions';
import { CopyCommand } from '@/components/copy-command';
import { Button } from '@/components/ui/button';
import { LinkWhatsAppDialog } from '@/components/link-whatsapp-dialog';
import { Module } from '@/components/module';
import { cn } from '@/lib/utils';
import type { Onboarding, OnboardingStep } from '@/schemas/gateway.schema';

const STEP_TEXT: Record<OnboardingStep['id'], { title: string; why: string }> = {
  whatsapp: { title: 'Link WhatsApp', why: 'So the gateway can read the groups and channels you choose.' },
  chats: { title: 'Choose chats to watch', why: 'Only the job groups and channels you pick are read; everything else is ignored.' },
  inboxes: { title: 'Add an alert email inbox', why: 'Brings in your LinkedIn, Indeed and HR Hub job alerts.' },
  sites: { title: 'Add a job site', why: 'Your agent sweeps it on a schedule for listings.' },
  instructions: { title: 'Tell your agent what you want', why: 'Roles, location, remote or onsite, seniority, pay, what to skip.' },
  agent: { title: 'Start your agent', why: 'Open your AI agent (Claude Code, Codex or any agent that can run commands) in this folder; it runs this as a background command:' },
};

const STATE_WORD: Record<OnboardingStep['state'], string> = { done: 'Done', needs_you: 'Needs you', waiting: 'Waiting', optional: 'Optional' };

/** The state in words: ink when done, red only when the owner has to act, quiet otherwise. */
function StateBadge({ state }: { state: OnboardingStep['state'] }) {
  return (
    <span
      className={cn(
        'inline-flex min-w-[4.75rem] justify-center px-1.5 py-px text-[0.6875rem] font-bold tracking-[0.02em]',
        state === 'done' && 'bg-ink text-white',
        state === 'needs_you' && 'text-red',
        state === 'waiting' && 'bg-paper text-muted',
        state === 'optional' && 'border border-dashed border-faint text-muted',
      )}
    >
      {STATE_WORD[state]}
    </span>
  );
}

function StepAction({ step }: { step: OnboardingStep }) {
  if (step.state === 'done' && step.id !== 'agent') return null;
  switch (step.id) {
    case 'whatsapp':
      return step.state === 'needs_you' ? <LinkWhatsAppDialog /> : null;
    case 'chats':
      return <Link href="/sources#chats" className="head-link">Choose chats</Link>;
    case 'inboxes':
      return <Link href="/sources#alert-inboxes" className="head-link">Add an inbox</Link>;
    case 'sites':
      return <Link href="/sources#job-sites" className="head-link">Add a site</Link>;
    case 'instructions':
      return <Link href="/gateway#instructions" className="head-link">Write them</Link>;
    case 'agent':
      return step.state === 'done' ? null : <CopyCommand command="npm.cmd run agent:wait" />;
  }
}

/**
 * "Set up your gateway": six steps with their real state, at the top of the Gateway page until the
 * required steps are done and the first job has arrived; the Gateway tab carries a count of the
 * required steps left meanwhile. Hidden, it shrinks to its progress line with "Show checklist" and the
 * tab count goes away. Three columns on wide screens, two on tablets, a list on phones.
 */
export function SetupChecklist({ onboarding, hidden, telegramOn }: { onboarding: Onboarding; hidden: boolean; telegramOn: boolean }) {
  const percent = Math.round((onboarding.done / Math.max(1, onboarding.required)) * 100);
  const progress = (
    <p className="num font-bold">
      {onboarding.done} of {onboarding.required} required steps done
      <span className="font-normal text-muted">{onboarding.done === onboarding.required && !onboarding.firstJob ? ' · waiting for the first job to arrive' : ''}</span>
    </p>
  );
  if (hidden) {
    return (
      <Module id="setup" title="Set up your gateway" className="scroll-mt-2 lg:col-span-12">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[0.8125rem]">
          {progress}
          <form action={setSetupHidden.bind(null, false)} className="ml-auto">
            <Button type="submit" size="sm">Show checklist</Button>
          </form>
        </div>
      </Module>
    );
  }
  return (
    <Module id="setup" title="Set up your gateway" className="scroll-mt-2 lg:col-span-12">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft px-3 py-2 text-[0.8125rem]">
        {progress}
        <div role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-0.5 w-24 bg-line-soft">
          <div className="h-full bg-ink" style={{ width: `${String(percent)}%` }} />
        </div>
        <form action={setSetupHidden.bind(null, true)} className="ml-auto">
          <Button type="submit" size="sm">Hide checklist</Button>
        </form>
      </div>
      <ol className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {onboarding.steps.map((step, index) => {
          const text = STEP_TEXT[step.id];
          return (
            <li key={step.id} className="flex min-w-0 flex-col gap-1 border-b border-line-soft px-3 py-2.5 text-[0.8125rem] sm:border-r sm:even:border-r-0 xl:even:border-r xl:[&:nth-child(3n)]:border-r-0 xl:[&:nth-last-child(-n+3)]:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <span className="num text-xs text-muted">{index + 1}</span>
                <StateBadge state={step.state} />
              </div>
              <p className="font-bold">{text.title}</p>
              <p className="text-xs text-muted">{step.state === 'done' ? step.detail : text.why}</p>
              {step.state !== 'done' && step.id !== 'agent' ? <p className="text-xs">{step.detail}</p> : null}
              <div className="mt-auto flex min-w-0 pt-1">
                <StepAction step={step} />
              </div>
            </li>
          );
        })}
      </ol>
      {telegramOn ? null : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line-soft px-3 py-2 text-xs">
          <p className="text-muted">
            <span className="font-bold text-ink">Telegram groups and channels (optional):</span> fill in the Telegram lines in .env (see README: Telegram), stop the gateway, log in once from a terminal, then start it again.
          </p>
          <CopyCommand command="npm.cmd run telegram:login" />
        </div>
      )}
    </Module>
  );
}
