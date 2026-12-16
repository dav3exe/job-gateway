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
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SetupChecklist } from '@/components/setup-checklist';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatFull } from '@/lib/format';
import { browserGateway } from '@/lib/gateway-browser';
import { instructionsChoices, instructionsForSchema } from '@/lib/instructions-for';
import { gatewayKeys } from '@/lib/query-keys';

/** What it can capture, grouped by app: each capability's app and the words for its source. */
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
    <div id={id} className="flex scroll-mt-2 items-start justify-between gap-x-4 border-b border-line-soft px-4 py-3">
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
  const parsedFor = instructionsForSchema.safeParse(asked);
  const initial = parsedFor.success && choices.some((choice) => choice.value === parsedFor.data) ? parsedFor.data : 'general';
  // Why the asked-for source is not on the list: its list did not load (it may well still exist), or it
  // loaded without it (no longer watched, or removed). Either way the editor waits for a choice.
  const askedKind = parsedFor.success ? (parsedFor.data.split(':')[0] ?? '') : '';
  const listFailed = (askedKind === 'chat' && watched === null) || (askedKind === 'site' && sites === null) || (askedKind === 'inbox' && inboxes === null);
  const notice =
    asked === undefined || initial !== 'general' || asked === 'general'
      ? null
      : listFailed
        ? 'Could not load that source just now, so its instructions cannot be shown. Reload the page to try again.'
        : 'That source is not watched any more, or was removed.';

  const capabilityRows = Object.entries(capabilities).map(([source, capability]) => ({ source, capability, ...(CAPTURE_SOURCES[source] ?? { app: 'web' as const, label: source }) }));
  const captureApps = [...new Set(capabilityRows.map((row) => row.app))];

  return (
    <div className="page-shell grid grid-cols-1 gap-2 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title="Gateway">What&apos;s connected, and what your agent should do.</PageHeader>
      </div>
      <ScrollToHash />
      {onboarding && !onboarding.complete ? <SetupChecklist onboarding={onboarding} hidden={setupHidden} /> : null}

      <Module title="Connections" className="self-start lg:col-span-5">
        <dl className="text-[0.8125rem]">
          <ConnectionRow label="WhatsApp" icon={<SourceIcon platform="whatsapp" decorative />}>
            {whatsappOff ? (
              <div className="flex flex-col items-end gap-1">
                <span className="text-muted">Off (optional)</span>
                <p className="text-xs text-muted">Turned off in .env. To read WhatsApp groups, set WHATSAPP_ENABLED=true there and restart the gateway.</p>
              </div>
            ) : whatsappPaused ? (
              <div className="flex flex-col items-end gap-1">
                <span className="font-bold">Paused</span>
                <Link href="/sources#chat-apps" className="text-xs text-muted underline">
                  Turn WhatsApp on in Sources
                </Link>
              </div>
            ) : (
              <span className={connected ? 'font-bold' : 'font-bold text-red'}>
                {connected ? `Connected · watching ${String(health.watching.whatsapp)}` : `Not connected: ${health.whatsapp.replace('_', ' ')}`}
              </span>
            )}
            {!connected && !whatsappOff && !whatsappPaused ? (
              <p className="mt-1 text-xs">
                If it says logged out, the device was unlinked on your phone: start the gateway by hand (<code className="bg-paper px-1">npm.cmd run dev</code>) and scan the new QR
                code.
              </p>
            ) : null}
          </ConnectionRow>
          <ConnectionRow id="setup-telegram" label="Telegram" icon={<SourceIcon platform="telegram" decorative />}>
            {telegramOn ? (
              <span className="font-bold">Connected · watching {health.watching.telegram}</span>
            ) : health.telegram === 'paused' ? (
              <div className="flex flex-col items-end gap-1">
                <span className="font-bold">Paused</span>
                <Link href="/sources#chat-apps" className="text-xs text-muted underline">
                  Turn Telegram on in Sources
                </Link>
              </div>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <span className="text-muted">Off (optional)</span>
                <p className="text-xs text-muted">Fill in the Telegram lines in .env, stop the gateway, log in once with this, then start it again (README: Telegram).</p>
                <CopyCommand command="npm.cmd run telegram:login" />
              </div>
            )}
          </ConnectionRow>
          <ConnectionRow label="Alert emails" icon={<SourceIcon platform="email" decorative />}>
            {inboxes ? (
              inboxes.items.length === 0 ? (
                <span className="text-muted">
                  No inboxes. <Link href="/sources?tab=inboxes#add-inbox" className="underline">Add one on Sources</Link>
                </span>
              ) : (
                <ul className="flex w-full min-w-0 flex-col gap-0.5">
                  {inboxes.items.map((inbox) => (
                    // One line per inbox: just the address (when it was last checked is in its hint), with Off or Failing when so.
                    <li key={inbox.id} className={`flex min-w-0 justify-end gap-x-2 ${!inbox.enabled ? 'text-muted' : inbox.lastError ? 'text-red' : ''}`}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          {/* Focusable so the full address can be read by keyboard too; screen readers read it in full anyway. */}
                          <span tabIndex={0} className="min-w-0 truncate font-bold">
                            {inbox.address}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{`${inbox.address}${inbox.lastCheckedAt ? `\nLast checked ${formatFull(inbox.lastCheckedAt)}` : ''}`}</TooltipContent>
                      </Tooltip>
                      {inbox.enabled && inbox.lastError ? (
                        // A failure says so in words at once; its reason, which can be long, shows in full on hover or focus.
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span tabIndex={0} className="max-w-[55%] shrink-0 truncate font-bold">
                              Failing: {inbox.lastError}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>{`Failing: ${inbox.lastError}`}</TooltipContent>
                        </Tooltip>
                      ) : !inbox.enabled ? (
                        <span className="shrink-0 whitespace-nowrap text-muted">Off</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <span className={email.lastError ? 'font-bold text-red' : email.enabled ? 'font-bold' : 'text-muted'}>
                {!email.enabled ? 'Off (see README: Job alert emails)' : email.lastError ? `Failing: ${email.lastError}` : email.lastCheckedAt ? <>Checked <TimeAgo iso={email.lastCheckedAt} /></> : 'On, first check pending'}
              </span>
            )}
          </ConnectionRow>
          <ConnectionRow label="Job sites" icon={<SourceIcon platform="web" decorative />}>
            <span className={sweeps && sweeps.attention > 0 ? 'font-bold text-red' : sweeps && sweeps.watched > 0 ? 'font-bold' : 'text-muted'}>
              {!sweeps ? (
                'Unknown'
              ) : sweeps.watched === 0 ? (
                <>None watched. <Link href="/sources?tab=sites#add-site" className="underline">Add one on Sources</Link></>
              ) : (
                <Link href="/sources?tab=sites" className="underline">
                  {sweeps.watched} watched
                  {sweeps.attention === 0
                    ? ', all on schedule'
                    : [sweeps.overdue ? `${String(sweeps.overdue)} overdue` : '', sweeps.never ? `${String(sweeps.never)} never swept` : '', sweeps.needs_you ? `${String(sweeps.needs_you)} need you` : '']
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
              <span className="font-bold">
                Working
                <span className="font-normal text-muted">
                  {health.agents.lastActivityAt ? <> · last action <TimeAgo iso={health.agents.lastActivityAt} /></> : null}
                  {health.agents.listening > 0 ? ' · listening' : ''}
                </span>
              </span>
            ) : health.agents.listening > 0 ? (
              <span className="font-bold">
                Listening{health.agents.listening > 1 ? ` (${String(health.agents.listening)} watchers)` : ''}
                {health.agents.since ? <span className="font-normal text-muted"> since <TimeAgo iso={health.agents.since} /></span> : null}
              </span>
            ) : (
              <span className="flex flex-wrap gap-x-2">
                <span className="font-bold text-red">No agent listening</span>
                <a href="#start-agent" className="underline">How to start one</a>
              </span>
            )}
          </ConnectionRow>
        </dl>
        <p className="num px-4 py-3 text-xs text-muted">
          {summary.new + summary.shortlisted + summary.applied + summary.skipped + summary.contacted + summary.replied} jobs stored plus {summary.duplicate} duplicates · last message{' '}
          {health.lastMessageReceivedAt ? <><TimeAgo iso={health.lastMessageReceivedAt} /> ({formatFull(health.lastMessageReceivedAt)})</> : 'none yet'}
        </p>
      </Module>

      <AgentInstructionsPanel choices={choices} initial={initial} notice={notice} className="scroll-mt-2 self-start lg:col-span-7" />

      <MessageHistoryModule className="scroll-mt-2 lg:col-span-12" />

      <FoldingModule id="capture" title="What it can capture" className="lg:col-span-12">
        {/*
          A size container: the table needs about 36 rem (app, source, status and a readable note side by side).
          Narrower, each source stacks: its name and status, then the note, under its app's name.
        */}
        <div className="@container">
          <table className="w-full border-collapse text-[0.8125rem] @max-xl:block">
            <thead className="@max-xl:hidden">
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="px-4 py-2 font-bold">App</th>
                <th scope="col" className="px-4 py-2 font-bold">Source</th>
                <th scope="col" className="px-4 py-2 font-bold">Status</th>
                <th scope="col" className="px-4 py-2 font-bold">Note</th>
              </tr>
            </thead>
            {captureApps.map((app) => {
              const rows = capabilityRows.filter((row) => row.app === app);
              return (
                <tbody key={app} className="border-b border-line last:border-b-0 @max-xl:block">
                  {rows.map((row, index) => (
                    <tr key={row.source} className="border-b border-line-soft align-top last:border-b-0 @max-xl:grid @max-xl:grid-cols-[minmax(0,1fr)_auto] @max-xl:gap-x-2 @max-xl:gap-y-1 @max-xl:px-4 @max-xl:py-3">
                      {index === 0 ? (
                        <th scope="rowgroup" rowSpan={rows.length} className="px-4 py-3 text-left font-bold whitespace-nowrap @max-xl:col-span-2 @max-xl:p-0">
                          <span className="flex items-center gap-1.5">
                            <SourceIcon platform={app} decorative />
                            {APP_NAMES[app]}
                          </span>
                        </th>
                      ) : null}
                      <th scope="row" className="px-4 py-3 text-left font-normal whitespace-nowrap @max-xl:p-0">
                        {row.label}
                      </th>
                      <td className={`px-4 py-3 whitespace-nowrap @max-xl:p-0 @max-xl:text-right ${row.capability.status === 'supported' ? '' : 'font-bold text-red'}`}>
                        {STATUS_WORDS[row.capability.status] ?? row.capability.status}
                      </td>
                      <td className="px-4 py-3 text-muted @max-xl:col-span-2 @max-xl:p-0">{row.capability.note}</td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      </FoldingModule>

      <FoldingModule id="start-agent" title="How to start an agent" defaultOpen={health.agents.listening === 0 && !health.agents.working} className="lg:col-span-12">
        <div className="flex max-w-prose flex-col gap-2 p-4 text-[0.8125rem]">
          <p>
            Open your AI agent (for example Claude Code, Codex or any agent that can run commands) in this project folder and ask it to connect to the gateway. It reads the
            agent guide, then runs this as a background command, which wakes it for each new job, due sweep and dictation:
          </p>
          <CopyCommand command="npm.cmd run agent:wait" />
          <p className="text-muted">
            Run it as a background command that stays up, never under a tool that stops watching after a time limit (such as Claude Code&apos;s Monitor tool), or the agent stops
            hearing about new work without noticing. To add the gateway&apos;s tools to an agent, see README: MCP server.
          </p>
        </div>
      </FoldingModule>

      <FoldingModule id="get-app" title="Get the app for another computer" className="lg:col-span-12">
        <DownloadAppBody intro={<p className="max-w-prose">The Job Gateway app for Windows and Mac. Each computer runs its own gateway, with its own chats and jobs.</p>} />
      </FoldingModule>

      <FoldingModule id="good-to-know" title="Good to know" className="lg:col-span-12">
        <ul className="list-disc space-y-1.5 py-4 pr-4 pl-9 text-[0.8125rem]">
          <li>The gateway only reads. It never sends WhatsApp or Telegram messages, and leaves alert emails unread. Your agent does the applying and the outreach; unless you choose otherwise, it drafts each message for you to approve first.</li>
          <li>
            Alert emails come from the inboxes on the <Link href="/sources?tab=inboxes" className="underline">Sources</Link> page, checked every 30 minutes unless set otherwise: only mail from each inbox&apos;s
            senders is read. LinkedIn, Indeed and The HR Hub alerts become jobs. App passwords stay encrypted on this computer and agents never see them.
          </li>
          <li>On Telegram, only groups and channels you choose plus your own Saved Messages are stored. Other people&apos;s DMs never are.</li>
          <li>Text read from flyers and voice note transcripts are made on this computer and can contain mistakes. Check names, emails and links against the original.</li>
          <li>It uses an unofficial WhatsApp Web library, not a Meta product, and is not affiliated with WhatsApp.</li>
        </ul>
      </FoldingModule>
    </div>
  );
}
