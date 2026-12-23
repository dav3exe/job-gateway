'use client';

import { useQuery } from '@tanstack/react-query';
import { Bot } from 'lucide-react';
import Loading from '../loading';
import Link from 'next/link';
import { AgentInstructionsPanel } from '@/components/agent-instructions-panel';
import { CopyCommand } from '@/components/copy-command';
import { LoadFailed } from '@/components/load-failed';
import { MessageHistoryModule } from '@/components/message-history-module';
import { DownloadAppBody } from '@/components/download-app';
import { FoldingModule } from '@/components/folding-module';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { PhoneCopyModule } from '@/components/phone-copy-module';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SetupChecklist } from '@/components/setup-checklist';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatFull } from '@/lib/format';
import { browserGateway } from '@/lib/gateway-browser';
import { instructionsChoices, openingChoice } from '@/lib/instructions-for';
import { inboxCheckedAt, inboxIsOn, inboxProblem } from '@/lib/inboxes';
import { gatewayKeys } from '@/lib/query-keys';

/** What Job Gateway can read, grouped by app: each capability's app and the words for its source. */
const CAPTURE_SOURCES: Record<string, { app: SourcePlatform; label: string }> = {
  individual: { app: 'whatsapp', label: 'One-to-one chats' },
  group: { app: 'whatsapp', label: 'Groups' },
  channel: { app: 'whatsapp', label: 'Channels' },
  telegram_group: { app: 'telegram', label: 'Groups' },
  telegram_channel: { app: 'telegram', label: 'Channels' },
  telegram_saved: { app: 'telegram', label: 'Saved Messages' },
  email_alerts: { app: 'email', label: 'Job alert emails' },
};
const APP_NAMES: Record<SourcePlatform, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', web: 'Websites', email: 'Email' };
const STATUS_WORDS: Record<string, string> = { supported: 'Working', unverified: 'Not verified', unsupported: 'Not supported' };

/**
 * One line of Connections, as in the mockup: the source (icon and name) on the left and how it stands at
 * the right end of the row. Long answers stay on one line each; an inbox address that does not fit ends in
 * "…" and shows in full on hover or keyboard focus.
 */
function ConnectionRow({ id, label, icon, children }: { id?: string; label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div id={id} className="flex scroll-mt-2 items-start justify-between gap-x-4 border-b border-line-soft px-5 py-3.5">
      <dt className="flex shrink-0 items-center gap-1.5 text-muted">
        {icon}
        {label}
      </dt>
      <dd className="flex min-w-0 flex-col items-end text-right">{children}</dd>
    </div>
  );
}

/**
 * The Gateway page, read from the gateway in the browser (H4). `asked` is the address's ?for= value and
 * `setupHidden` this browser's cookie, both read on the server (page.tsx).
 */
export function GatewayView({ asked, setupHidden }: { asked: string | undefined; setupHidden: boolean }) {
  const healthQuery = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => browserGateway.health() });
  const capabilitiesQuery = useQuery({ queryKey: gatewayKeys.capabilities(), queryFn: () => browserGateway.capabilities() });
  const summaryQuery = useQuery({ queryKey: gatewayKeys.summary(undefined, undefined), queryFn: () => browserGateway.summary() });
  const instructionsQuery = useQuery({ queryKey: gatewayKeys.instructions(), queryFn: () => browserGateway.instructions() });
  // A gateway started before inboxes existed has no such route; the summary line below covers it.
  const inboxesQuery = useQuery({ queryKey: gatewayKeys.emailInboxes(), queryFn: () => browserGateway.emailInboxes().catch(() => null) });
  const sweepsQuery = useQuery({ queryKey: gatewayKeys.sweepSummary(), queryFn: () => browserGateway.sweepSummary().catch(() => null) });
  const onboardingQuery = useQuery({ queryKey: gatewayKeys.onboarding(), queryFn: () => browserGateway.onboarding().catch(() => null) });
  const watchedQuery = useQuery({ queryKey: gatewayKeys.watchedChats(), queryFn: () => browserGateway.watchedChats().catch(() => null) });
  const sitesQuery = useQuery({ queryKey: gatewayKeys.jobSites(), queryFn: () => browserGateway.jobSites().catch(() => null) });
  const needed = [healthQuery, capabilitiesQuery, summaryQuery, instructionsQuery];
  const failed = needed.find((query) => query.isError);
  if (failed) return <LoadFailed error={failed.error} onRetry={() => Promise.all(needed.map((query) => query.refetch()))} />;
  const health = healthQuery.data;
  const capabilities = capabilitiesQuery.data;
  const summary = summaryQuery.data;
  const instructions = instructionsQuery.data;
  const optional = [inboxesQuery, sweepsQuery, onboardingQuery, watchedQuery, sitesQuery];
  if (!health || !capabilities || !summary || !instructions || optional.some((query) => query.isPending)) return <Loading />;
  const inboxes = inboxesQuery.data ?? null;
  const sweeps = sweepsQuery.data ?? null;
  const onboarding = onboardingQuery.data ?? null;
  const watched = watchedQuery.data ?? null;
  const sites = sitesQuery.data ?? null;
  const connected = health.whatsapp === 'open';
  const whatsappOff = health.whatsapp === 'off';
  // Paused by the owner on Sources (still linked): not a fault, so not red.
  const whatsappPaused = health.whatsapp === 'paused';
  const telegramOn = health.telegram === 'open';
  const email = health.emailAlerts;

  const choices = instructionsChoices(instructions, watched?.items ?? [], sites?.items ?? [], inboxes?.items ?? []);
  const { initial, notice } = openingChoice(asked, choices, { chat: watched === null, site: sites === null, inbox: inboxes === null });

  const capabilityRows = Object.entries(capabilities).map(([source, capability]) => ({ source, capability, ...(CAPTURE_SOURCES[source] ?? { app: 'web' as const, label: source }) }));
  const captureApps = [...new Set(capabilityRows.map((row) => row.app))];

  const agentOn = health.agents.listening > 0 || health.agents.working;
  const startAgent = (
    <FoldingModule id="start-agent" title={agentOn ? 'How to start another agent' : 'Start your agent'} defaultOpen={!agentOn} className="lg:col-span-12">
      <div className="flex flex-col gap-4 p-5 text-[0.8125rem]">
        <ol className="grid max-w-[60rem] gap-x-8 gap-y-3 md:grid-cols-3">
          {[
            ['Open the Job Gateway app', 'On this computer, find “Connect your agent”.'],
            ['Press Copy agent instructions', 'They hold your private key, so share them with nobody else.'],
            ['Paste them into your AI', 'Claude Code, Codex, Cursor or any AI that can run commands on this computer.'],
          ].map(([title, detail], index) => (
            <li key={title} className="flex gap-3">
              <span aria-hidden className="num grid size-6 shrink-0 place-items-center bg-ink text-xs font-bold text-white">{index + 1}</span>
              <span className="min-w-0">
                <span className="block font-bold">{title}</span>
                <span className="block text-xs text-muted">{detail}</span>
              </span>
            </li>
          ))}
        </ol>
        <details className="text-xs">
          <summary className="cursor-pointer text-muted hover:text-ink">I run Job Gateway from its project folder</summary>
          <div className="flex max-w-prose flex-col items-start gap-2 pt-2.5">
            <p>Open your AI in that folder and ask it to connect to the gateway. It then keeps this command running in the background:</p>
            <CopyCommand command="npm.cmd run agent:wait" />
            <p className="text-muted">Use a background command that stays up. A tool that stops after a time limit makes the agent miss new jobs.</p>
          </div>
        </details>
      </div>
    </FoldingModule>
  );

  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title="Gateway">See what is connected, and tell your agent what you want.</PageHeader>
      </div>
      <ScrollToHash />
      {onboarding && !onboarding.complete ? <SetupChecklist onboarding={onboarding} hidden={setupHidden} /> : null}
      {agentOn ? null : startAgent}

      <Module title="Connections" className="self-start lg:col-span-5">
        <dl className="text-[0.8125rem]">
          <ConnectionRow label="WhatsApp" icon={<SourceIcon platform="whatsapp" decorative />}>
            {whatsappOff ? (
              <div className="flex flex-col items-end gap-1">
                <span className="text-muted">Not connected</span>
              </div>
            ) : whatsappPaused ? (
              <div className="flex flex-col items-end gap-1">
                <span className="font-medium">Paused</span>
                <Link href="/sources#chat-apps" className="text-xs text-muted underline">
                  Turn WhatsApp on in Sources
                </Link>
              </div>
            ) : (
              <span className={connected ? 'font-medium' : 'font-medium text-red-deep'}>
                {connected ? `Watching ${String(health.watching.whatsapp)} ${health.watching.whatsapp === 1 ? 'chat' : 'chats'}` : `Not connected: ${health.whatsapp.replace('_', ' ')}`}
              </span>
            )}
            {!connected && !whatsappOff && !whatsappPaused ? (
              <p className="mt-1 text-xs">
                If it stays like this, open the Job Gateway app and press Link WhatsApp.
              </p>
            ) : null}
          </ConnectionRow>
          <ConnectionRow id="setup-telegram" label="Telegram" icon={<SourceIcon platform="telegram" decorative />}>
            {telegramOn ? (
              <span className="font-medium">Watching {health.watching.telegram} {health.watching.telegram === 1 ? 'chat' : 'chats'}</span>
            ) : health.telegram === 'paused' ? (
              <div className="flex flex-col items-end gap-1">
                <span className="font-medium">Paused</span>
                <Link href="/sources#chat-apps" className="text-xs text-muted underline">
                  Turn Telegram on in Sources
                </Link>
              </div>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <span className="text-muted">Not connected</span>
                <p className="text-xs text-muted">To connect it, open the Job Gateway app and press Link Telegram.</p>
              </div>
            )}
          </ConnectionRow>
          <ConnectionRow label="Email inboxes" icon={<SourceIcon platform="email" decorative />}>
            {inboxes ? (
              inboxes.items.length === 0 ? (
                <span className="text-muted">
                  No inboxes. <Link href="/sources?tab=inboxes#add-inbox" className="underline">Add one on Sources</Link>
                </span>
              ) : (
                <ul className="flex w-full min-w-0 flex-col gap-0.5">
                  {inboxes.items.map((inbox) => ({ inbox, problem: inboxProblem(inbox), on: inboxIsOn(inbox), checkedAt: inboxCheckedAt(inbox) })).map(({ inbox, problem, on, checkedAt }) => (
                    // One line per inbox: just the address (when it was last checked is in its hint), with Off or Failing when so.
                    <li key={inbox.id} className={`flex min-w-0 justify-end gap-x-2 ${!on ? 'text-muted' : problem ? 'text-red' : ''}`}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          {/* Focusable so the full address can be read by keyboard too; screen readers read it in full anyway. */}
                          <span tabIndex={0} className="min-w-0 truncate font-medium">
                            {inbox.address}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{`${inbox.address}${checkedAt ? `\nLast checked ${formatFull(checkedAt)}` : ''}`}</TooltipContent>
                      </Tooltip>
                      {problem ? (
                        // A failure says so in words at once; its reason, which can be long, shows in full on hover or focus.
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span tabIndex={0} className="shrink-0 font-medium">
                              Not working
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>{`Could not check this inbox: ${problem}`}</TooltipContent>
                        </Tooltip>
                      ) : !on ? (
                        <span className="shrink-0 whitespace-nowrap text-muted">Off</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <span className={email.lastError ? 'font-medium text-red-deep' : email.enabled ? 'font-medium' : 'text-muted'}>
                {!email.enabled ? 'Off' : email.lastError ? `Failing: ${email.lastError}` : email.lastCheckedAt ? <>Checked <TimeAgo iso={email.lastCheckedAt} /></> : 'On, not checked yet'}
              </span>
            )}
          </ConnectionRow>
          <ConnectionRow label="Job websites" icon={<SourceIcon platform="web" decorative />}>
            <span className={sweeps && sweeps.attention > 0 ? 'font-medium text-red-deep' : sweeps && sweeps.watched > 0 ? 'font-medium' : 'text-muted'}>
              {!sweeps ? (
                'Unknown'
              ) : sweeps.watched === 0 ? (
                <>None watched. <Link href="/sources?tab=sites#add-site" className="underline">Add one on Sources</Link></>
              ) : (
                <Link href="/sources?tab=sites" className="underline">
                  {sweeps.watched} watched
                  {sweeps.attention === 0
                    ? ', all up to date'
                    : [sweeps.overdue ? `${String(sweeps.overdue)} late` : '', sweeps.never ? `${String(sweeps.never)} not searched yet` : '', sweeps.needs_you ? `${String(sweeps.needs_you)} ${sweeps.needs_you === 1 ? 'needs' : 'need'} you` : '']
                        .filter(Boolean)
                        .map((part) => `, ${part}`)
                        .join('')}
                </Link>
              )}
            </span>
          </ConnectionRow>
          <ConnectionRow id="agent" label="Your agent" icon={<Bot aria-hidden className="size-4" strokeWidth={1.5} />}>
            {health.agents.working ? (
              // Acting on jobs, drafts or dictations right now (a call in the last 90 s), listening or not.
              <span className="font-medium">
                Working
                <span className="font-normal text-muted">
                  {health.agents.lastActivityAt ? <>, last action <TimeAgo iso={health.agents.lastActivityAt} /></> : null}
                  
                </span>
              </span>
            ) : health.agents.listening > 0 ? (
              <span className="font-medium">
                Running{health.agents.listening > 1 ? ` (${String(health.agents.listening)} agents)` : ''}
                {health.agents.since ? <span className="font-normal text-muted"> since <TimeAgo iso={health.agents.since} /></span> : null}
              </span>
            ) : (
              <span className="flex flex-wrap gap-x-2">
                <span className="font-medium text-red-deep">Not running</span>
                <a href="#start-agent" className="underline">How to start it</a>
              </span>
            )}
          </ConnectionRow>
        </dl>
      </Module>

      <AgentInstructionsPanel choices={choices} initial={initial} notice={notice} className="scroll-mt-2 self-start lg:col-span-7" />

      <PhoneCopyModule className="scroll-mt-2 lg:col-span-12" />

      {/* What is needed now and then, folded away under its name. */}
      <div className="stacked-folds lg:col-span-12">
      <MessageHistoryModule className="scroll-mt-2" />

      <FoldingModule id="capture" title="What Job Gateway can read" className="lg:col-span-12">
        {/*
          A size container: the table needs about 36 rem (app, source, status and a readable note side by side).
          Narrower, each source stacks: its name and status, then the note, under its app's name.
        */}
        <div className="@container">
          <table className="w-full border-collapse text-[0.8125rem] @max-xl:block">
            <thead className="@max-xl:hidden">
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="px-5 py-2 font-bold">App</th>
                <th scope="col" className="px-5 py-2 font-bold">Source</th>
                <th scope="col" className="px-5 py-2 font-bold">Status</th>
                <th scope="col" className="px-5 py-2 font-bold">Note</th>
              </tr>
            </thead>
            {captureApps.map((app) => {
              const rows = capabilityRows.filter((row) => row.app === app);
              return (
                <tbody key={app} className="border-b border-line last:border-b-0 @max-xl:block">
                  {rows.map((row, index) => (
                    <tr key={row.source} className="border-b border-line-soft align-top last:border-b-0 @max-xl:grid @max-xl:grid-cols-[minmax(0,1fr)_auto] @max-xl:gap-x-2 @max-xl:gap-y-1 @max-xl:px-5 @max-xl:py-3">
                      {index === 0 ? (
                        <th scope="rowgroup" rowSpan={rows.length} className="px-5 py-3 text-left font-bold whitespace-nowrap @max-xl:col-span-2 @max-xl:p-0">
                          <span className="flex items-center gap-1.5">
                            <SourceIcon platform={app} decorative />
                            {APP_NAMES[app]}
                          </span>
                        </th>
                      ) : null}
                      <th scope="row" className="px-5 py-3 text-left font-normal whitespace-nowrap @max-xl:p-0">
                        {row.label}
                      </th>
                      <td className={`px-5 py-3 whitespace-nowrap @max-xl:p-0 @max-xl:text-right ${row.capability.status === 'supported' ? '' : 'font-medium text-red-deep'}`}>
                        {STATUS_WORDS[row.capability.status] ?? row.capability.status}
                      </td>
                      <td className="px-5 py-3 text-muted @max-xl:col-span-2 @max-xl:p-0">{row.capability.note}</td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      </FoldingModule>

      {agentOn ? startAgent : null}

      <FoldingModule id="get-app" title="Get the app for another computer" className="lg:col-span-12">
        <DownloadAppBody intro={<p className="max-w-prose">For Windows and Mac. Each computer has its own chats and jobs.</p>} />
      </FoldingModule>

      <FoldingModule id="good-to-know" title="Good to know" className="lg:col-span-12">
        <ul className="list-disc space-y-1.5 py-4 pr-4 pl-9 text-[0.8125rem]">
          <li>Job Gateway only reads. It never sends messages, and your emails stay unread. Your agent does the applying and, unless you choose otherwise, waits for your approval first.</li>
          <li>
            It checks the inboxes you add on <Link href="/sources?tab=inboxes" className="underline">Sources</Link> every 30 minutes. App passwords stay encrypted on this computer, and agents never see them.
          </li>
          <li>On Telegram, it saves only the groups and channels you choose, and your own Saved Messages.</li>
          <li>Text read from flyers and voice notes can have mistakes. Check names, emails and links against the original.</li>
          <li>It connects through an unofficial WhatsApp Web library. Job Gateway is not made by Meta or affiliated with WhatsApp.</li>
        </ul>
      </FoldingModule>
      </div>
    </div>
  );
}
