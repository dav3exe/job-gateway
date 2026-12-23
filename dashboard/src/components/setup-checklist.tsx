import { Check } from 'lucide-react';
import { setSetupHidden } from '@/app/(app)/actions';
import { onOurServer, useDataSource, type DataSource } from '@/components/data-source';
import { Button } from '@/components/ui/button';
import { LinkWhatsAppDialog } from '@/components/link-whatsapp-dialog';
import { Module } from '@/components/module';
import { StepLink } from '@/components/step-link';
import { setupLinks } from '@/lib/setup-links';
import { cn } from '@/lib/utils';
import type { Onboarding, OnboardingStep } from '@/schemas/gateway.schema';

const STEP_TITLE: Record<OnboardingStep['id'], string> = {
  whatsapp: 'Link WhatsApp',
  chats: 'Choose chats to watch',
  inboxes: 'Add an email inbox for job alerts',
  sites: 'Add a job website',
  instructions: 'Tell your agent what you want',
  agent: 'Start your agent',
  profile: 'Fill in your profile',
};

const STATE_WORD: Record<OnboardingStep['state'], string> = { done: 'Done', needs_you: 'Needs you', waiting: 'Waiting', optional: 'Optional' };

/** The state in words: a quiet tick when done, red only when the owner has to act, grey otherwise. */
function StateBadge({ state }: { state: OnboardingStep['state'] }) {
  return (
    <span
      className={cn(
        'inline-flex w-20 shrink-0 items-center gap-1 text-xs font-medium',
        state === 'done' && 'text-ink',
        state === 'needs_you' && 'text-red-deep',
        state === 'waiting' && 'text-muted',
        state === 'optional' && 'text-muted',
      )}
    >
      {state === 'done' ? <Check aria-hidden size={14} strokeWidth={2} /> : null}
      {STATE_WORD[state]}
    </span>
  );
}

function StepAction({ step, source }: { step: OnboardingStep; source: DataSource }) {
  if (step.state === 'done') return null;
  switch (step.id) {
    case 'whatsapp':
      return step.state === 'needs_you' ? <LinkWhatsAppDialog /> : null;
    case 'chats':
      return <StepLink href="/sources#chats" icon="chats">Choose chats</StepLink>;
    case 'inboxes':
      return <StepLink href="/sources?tab=inboxes#add-inbox" icon="inbox">Add an inbox</StepLink>;
    case 'sites':
      return <StepLink href="/sources?tab=sites#add-site" icon="site">Add a website</StepLink>;
    case 'instructions':
      return <StepLink href={setupLinks(source).instructions} icon="instructions">Write it</StepLink>;
    case 'profile':
      return <StepLink href="/profile" icon="profile">Fill in my profile</StepLink>;
    case 'agent':
      if (source === 'hosted') return <StepLink href={setupLinks(source).startAgent} icon="key">Agent key</StepLink>;
      return <StepLink href="/gateway#start-agent" icon="agent">How to start it</StepLink>;
  }
}

/**
 * "Set up your gateway": six steps with their real state, at the top of the Gateway page until the
 * required steps are done and the first job has arrived; the Gateway tab carries a count of the
 * required steps left meanwhile. Hidden, it shrinks to its progress line with "Show steps" and the
 * tab count goes away. A plain list: one row per step with its state in words, its name, one short
 * detail and its action at the right (below on phones).
 */
export function SetupChecklist({
  onboarding,
  hidden,
  hideable = true,
  children,
}: {
  onboarding: Onboarding;
  hidden: boolean;
  /** false on Home's first visit, where the checklist is the page: no Hide button there. */
  hideable?: boolean;
  /** Shown under the required steps, for example the chats to start with on Home. */
  children?: React.ReactNode;
}) {
  const source = useDataSource();
  const title = onOurServer(source) ? 'Set up your job search' : 'Finish setting up';
  // Optional things already set up need no row: their own pages show them.
  const optional = onboarding.steps.filter((step) => !step.required && step.state !== 'done');
  const percent = Math.round((onboarding.done / Math.max(1, onboarding.required)) * 100);
  const progress = (
    <p className="num font-bold">
      {onboarding.done} of {onboarding.required} steps done
      <span className="font-normal text-muted">{onboarding.done === onboarding.required && !onboarding.firstJob ? ', waiting for the first job to arrive' : ''}</span>
    </p>
  );
  if (hidden && hideable) {
    return (
      <Module id="setup" title={title} className="scroll-mt-2 lg:col-span-12">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[0.8125rem]">
          {progress}
          <form action={setSetupHidden.bind(null, false)} className="ml-auto">
            <Button type="submit" size="sm">Show steps</Button>
          </form>
        </div>
      </Module>
    );
  }
  const renderStep = (step: OnboardingStep) => (
    <li key={step.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft px-5 py-3.5 text-[0.8125rem] last:border-b-0">
      {/* Under its own heading, Optional is not said twice. */}
      {step.state === 'optional' ? <span aria-hidden className="w-20 shrink-0 max-sm:hidden" /> : <StateBadge state={step.state} />}
      <p className="min-w-0 flex-1">
        <span className={step.state === 'done' ? 'text-muted' : 'font-bold'}>{STEP_TITLE[step.id]}</span>
        <span className="block text-xs text-muted">{step.detail}</span>
      </p>
      <div className="flex min-w-0 empty:hidden max-sm:basis-full max-sm:pl-23">
        <StepAction step={step} source={source} />
      </div>
    </li>
  );
  return (
    <Module id="setup" title={title} className="scroll-mt-2 lg:col-span-12">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft px-5 py-3 text-[0.8125rem]">
        {progress}
        <div role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1 w-32 bg-line-soft">
          <div className="h-full bg-red transition-[width] duration-500 ease-land" style={{ width: `${String(percent)}%` }} />
        </div>
        {hideable ? (
          <form action={setSetupHidden.bind(null, true)} className="ml-auto">
            <Button type="submit" size="sm">Hide</Button>
          </form>
        ) : null}
      </div>
      {/* The required steps, which the count above is about, then the optional ones in their own group. */}
      <ol aria-label="Required steps">{onboarding.steps.filter((step) => step.required).map(renderStep)}</ol>
      {children}
      {optional.length > 0 ? (
        <>
          <h3 className="border-t border-line-soft px-5 pt-4 pb-1 text-xs font-medium text-muted">Optional</h3>
          <ul aria-label="Optional steps">{optional.map(renderStep)}</ul>
        </>
      ) : null}
      {/* Telegram (optional) is set up from its line in Connections on this page (#setup-telegram), which stays after setup is done. */}
    </Module>
  );
}
