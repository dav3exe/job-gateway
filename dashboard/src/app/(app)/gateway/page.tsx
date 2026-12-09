import { Bot } from 'lucide-react';
import { Suspense } from 'react';
import Loading from '../loading';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Module } from '@/components/module';
import { SetupChecklist } from '@/components/setup-checklist';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { formatFull } from '@/lib/format';
import { isSetupHidden } from '@/lib/setup-hidden';
import { gateway } from '@/lib/gateway';
import { InstructionsEditor } from '@/components/instructions-editor';
import { savePlatformInstructions } from './actions';

export const metadata: Metadata = { title: 'Gateway · Job gateway' };

const SOURCE_LABELS: Record<string, { platform: SourcePlatform; label: string }> = {
  individual: { platform: 'whatsapp', label: 'One-to-one chats' },
  group: { platform: 'whatsapp', label: 'Groups' },
  channel: { platform: 'whatsapp', label: 'Channels' },
  telegram_group: { platform: 'telegram', label: 'Groups' },
  telegram_channel: { platform: 'telegram', label: 'Channels' },
  telegram_saved: { platform: 'telegram', label: 'Saved Messages' },
  email_alerts: { platform: 'email', label: 'Job alert emails' },
};
const PLATFORM_NAMES: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', web: 'Job sites', email: 'Alert emails' };
const SENDING_WORDS = { draft: 'drafts for you', send: 'may send' } as const;

/** One line per level: what is set, and what the agent does about sending there. */
function levelSummary(instructions: string | null, sendPolicy: string | null, effective: 'draft' | 'send') {
  return `· ${instructions ? 'instructions set' : 'no instructions'} · agent ${SENDING_WORDS[effective]}${sendPolicy ? '' : ' (default)'}`;
}
const STATUS_WORDS: Record<string, string> = { supported: 'Working', unverified: 'Not verified', unsupported: 'Not supported' };

async function GatewayContent() {
  const [health, capabilities, summary, instructions, inboxes, sweeps, onboarding, setupHidden] = await Promise.all([
    gateway.health(),
    gateway.capabilities(),
    gateway.summary(),
    gateway.instructions(),
    // A gateway started before inboxes existed has no such route; the summary line below covers it.
    gateway.emailInboxes().catch(() => null),
    gateway.sweepSummary().catch(() => null),
    gateway.onboarding().catch(() => null),
    isSetupHidden(),
  ]);
  const connected = health.whatsapp === 'open';
  const telegramOn = health.telegram === 'open';
  const email = health.emailAlerts;

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Gateway</h1>
      {onboarding && !onboarding.complete ? <SetupChecklist onboarding={onboarding} hidden={setupHidden} telegramOn={telegramOn} /> : null}
      <Module title="Connection" className="lg:col-span-5">
        {/* A size container: under 28 rem each label sits above its value, so long inbox addresses get the full width. */}
        <div className="@container">
          <dl className="grid grid-cols-1 gap-x-2 gap-y-1 p-3 text-[0.8125rem] @md:grid-cols-[9rem_1fr] [&>dd]:mb-1 @md:[&>dd]:mb-0">
            <dt className="flex items-center gap-1.5 text-muted"><SourceIcon platform="whatsapp" /> WhatsApp</dt>
            <dd className={connected ? 'font-bold' : 'font-bold text-red'}>
              {connected ? `Connected · watching ${String(health.watching.whatsapp)}` : health.whatsapp.replace('_', ' ')}
            </dd>
            <dt className="flex items-center gap-1.5 text-muted"><SourceIcon platform="telegram" /> Telegram</dt>
            <dd className={telegramOn ? 'font-bold' : 'text-muted'}>
              {telegramOn ? `Connected · watching ${String(health.watching.telegram)}` : 'Off (see README: Telegram)'}
            </dd>
            <dt className="flex items-center gap-1.5 text-muted"><SourceIcon platform="email" /> Alert emails</dt>
            {inboxes ? (
              <dd>
                {inboxes.items.length === 0 ? (
                  <span className="text-muted">
                    No inboxes. <Link href="/sources" className="underline">Add one on Sources</Link>
                  </span>
                ) : (
                  <ul>
                    {inboxes.items.map((inbox) => (
                      // Address (bold) and status (plain) wrap as two pieces, so a narrow screen puts the status under the whole address.
                      <li key={inbox.id} className={`flex flex-wrap gap-x-2 ${!inbox.enabled ? 'text-muted' : inbox.lastError ? 'text-red' : ''}`}>
                        <span className="font-bold [overflow-wrap:anywhere]">{inbox.address}</span>
                        <span className={inbox.enabled && inbox.lastError ? 'font-bold' : 'text-muted'}>
                          {!inbox.enabled ? 'Off' : inbox.lastError ? `Failing: ${inbox.lastError}` : inbox.lastCheckedAt ? <>Checked <TimeAgo iso={inbox.lastCheckedAt} /></> : 'First check pending'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            ) : (
              <dd className={email.lastError ? 'font-bold text-red' : email.enabled ? 'font-bold' : 'text-muted'}>
                {!email.enabled ? 'Off (see README: Job alert emails)' : email.lastError ? `Failing: ${email.lastError}` : email.lastCheckedAt ? <>Checked <TimeAgo iso={email.lastCheckedAt} /></> : 'On, first check pending'}
              </dd>
            )}
            <dt className="flex items-center gap-1.5 text-muted"><SourceIcon platform="web" /> Job sites</dt>
            <dd className={sweeps && sweeps.attention > 0 ? 'font-bold text-red' : sweeps && sweeps.watched > 0 ? 'font-bold' : 'text-muted'}>
              {!sweeps ? (
                'Unknown'
              ) : sweeps.watched === 0 ? (
                <>None watched. <Link href="/sources" className="underline">Add one on Sources</Link></>
              ) : (
                <Link href="/sources" className="underline">
                  {sweeps.watched} watched
                  {sweeps.attention === 0
                    ? ', all on schedule'
                    : [sweeps.overdue ? `${String(sweeps.overdue)} overdue` : '', sweeps.never ? `${String(sweeps.never)} never swept` : '', sweeps.needs_you ? `${String(sweeps.needs_you)} need you` : '']
                        .filter(Boolean)
                        .map((part) => `, ${part}`)
                        .join('')}
                </Link>
              )}
            </dd>
            <dt id="agent" className="flex scroll-mt-20 items-center gap-1.5 self-start text-muted @md:py-1"><Bot aria-hidden className="size-4" strokeWidth={1.5} /> Your agent</dt>
            <dd className="@md:py-1">
              {health.agents.listening > 0 ? (
                <p className="font-bold">
                  Listening{health.agents.listening > 1 ? ` (${String(health.agents.listening)} watchers)` : ''}
                  {health.agents.since ? <span className="font-normal text-muted"> since <TimeAgo iso={health.agents.since} /></span> : null}
                </p>
              ) : (
                <div className="flex max-w-prose flex-col gap-2">
                  <p className="font-bold text-red">
                    No agent listening
                    {health.agents.lastLeftAt ? <span className="font-normal text-muted"> · last one left <TimeAgo iso={health.agents.lastLeftAt} /></span> : null}
                  </p>
                  <p>New jobs, due sweeps and dictations wait until an agent picks them up.</p>
                  <p>To start one, open your AI agent (for example Claude Code, Codex or any agent that can run commands) in this project folder and ask it to connect to the gateway. It runs this as a background command, which wakes it for each new thing (never under a tool that stops watching after a time limit, such as Claude Code&apos;s Monitor tool):</p>
                  <code className="self-start bg-paper px-2 py-1 font-mono text-xs">npm.cmd run agent:wait</code>
                </div>
              )}
            </dd>
            <dt className="text-muted">Last message</dt>
            <dd className="num">{health.lastMessageReceivedAt ? <><TimeAgo iso={health.lastMessageReceivedAt} /> ({formatFull(health.lastMessageReceivedAt)})</> : 'None yet'}</dd>
            <dt className="text-muted">Jobs stored</dt>
            <dd className="num">{summary.new + summary.shortlisted + summary.applied + summary.skipped + summary.contacted + summary.replied} plus {summary.duplicate} duplicates</dd>
          </dl>
        </div>
        {!connected ? (
          <p className="border-t border-line-soft p-3 text-[0.8125rem]">
            If it says logged out, the device was unlinked on your phone: start the gateway by hand (<code className="bg-paper px-1">npm.cmd run dev</code>) and scan the new QR code.
          </p>
        ) : null}
      </Module>

      <Module title="What it can capture" className="lg:col-span-7">
        {/*
          A size container: the table needs about 36 rem (source, status and a readable note side by side).
          Narrower, each source stacks: icon and name, status at the top right, then the note. Names and
          statuses never wrap, so every icon sits on one line beside its name.
        */}
        <div className="@container">
          <table className="w-full border-collapse text-[0.8125rem] @max-xl:block">
            <thead className="@max-xl:hidden">
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="px-3 py-1.5 font-bold">Source</th>
                <th scope="col" className="px-3 py-1.5 font-bold">Status</th>
                <th scope="col" className="px-3 py-1.5 font-bold">Note</th>
              </tr>
            </thead>
            <tbody className="@max-xl:block">
              {Object.entries(capabilities).map(([source, capability]) => (
                <tr
                  key={source}
                  className="border-b border-line-soft align-top last:border-b-0 @max-xl:grid @max-xl:grid-cols-[minmax(0,1fr)_auto] @max-xl:gap-x-2 @max-xl:gap-y-1 @max-xl:px-3 @max-xl:py-2"
                >
                  <th scope="row" className="px-3 py-2 text-left font-bold whitespace-nowrap @max-xl:p-0">
                    <span className="flex items-center gap-1.5">
                      <SourceIcon platform={SOURCE_LABELS[source]?.platform ?? 'web'} />
                      {SOURCE_LABELS[source]?.label ?? source}
                    </span>
                  </th>
                  <td className={`px-3 py-2 whitespace-nowrap @max-xl:p-0 @max-xl:text-right ${capability.status === 'supported' ? '' : 'font-bold text-red'}`}>
                    {STATUS_WORDS[capability.status] ?? capability.status}
                  </td>
                  <td className="px-3 py-2 text-muted @max-xl:col-span-2 @max-xl:p-0">{capability.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Module>

      <Module id="instructions" title="Instructions for your agent" className="scroll-mt-2 lg:col-span-12">
        <p className="border-b border-line-soft p-3 text-xs text-muted">
          General instructions apply to everything: the roles you want, what to avoid, how the agent should work. Each app can add its own, like
          &ldquo;only index WhatsApp jobs at night&rdquo;, and a chat or job site can add more on the Sources page; the more specific ones refine the general
          ones. Each level also says whether the agent may send applications and messages itself or only drafts them for you; unless you choose, it drafts.
          Open one with its scroll icon (filled when set). The agent reads them before it works and cannot change them.
        </p>
        <ul>
          <li className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line-soft px-3 py-2 text-[0.8125rem]">
            <span className="font-bold">General</span>
            <span className="text-xs text-muted">{levelSummary(instructions.general.instructions, instructions.general.sendPolicy, instructions.general.effectiveSendPolicy)}</span>
            <InstructionsEditor
              id="platform-instructions-general"
              subject="everything"
              instructions={instructions.general.instructions}
              sendPolicy={instructions.general.sendPolicy}
              inherits={null}
              save={savePlatformInstructions.bind(null, 'general')}
            />
          </li>
          {instructions.platforms.map((setting) => {
            const name = PLATFORM_NAMES[setting.platform] ?? setting.platform;
            return (
              <li key={setting.platform} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line-soft px-3 py-2 text-[0.8125rem] last:border-b-0">
                <span className="flex items-center gap-1.5 font-bold">
                  <SourceIcon platform={setting.platform} />
                  {name}
                </span>
                <span className="text-xs text-muted">{levelSummary(setting.instructions, setting.sendPolicy, setting.effectiveSendPolicy)}</span>
                <InstructionsEditor
                  id={`platform-instructions-${setting.platform}`}
                  subject={name}
                  instructions={setting.instructions}
                  sendPolicy={setting.sendPolicy}
                  inherits={{ label: 'General', policy: instructions.general.effectiveSendPolicy }}
                  save={savePlatformInstructions.bind(null, setting.platform)}
                />
              </li>
            );
          })}
        </ul>
      </Module>

      <Module title="Good to know" className="lg:col-span-12">
        <ul className="list-disc space-y-1 py-3 pr-3 pl-8 text-[0.8125rem]">
          <li>The gateway only reads. It never sends WhatsApp or Telegram messages, and leaves alert emails unread. Your agent does the applying and the outreach; unless you choose otherwise, it drafts each message for you to approve first.</li>
          <li>
            Alert emails come from the inboxes on the <Link href="/sources" className="underline">Sources</Link> page, checked every 30 minutes unless set otherwise: only mail from each inbox&apos;s
            senders is read. LinkedIn, Indeed and The HR Hub alerts become jobs. App passwords stay encrypted on this computer and agents never see them.
          </li>
          <li>On Telegram, only groups and channels you choose plus your own Saved Messages are stored. Other people&apos;s DMs never are.</li>
          <li>Text read from flyers and voice note transcripts are made on this computer and can contain mistakes. Check names, emails and links against the original.</li>
          <li>It uses an unofficial WhatsApp Web library, not a Meta product, and is not affiliated with WhatsApp.</li>
        </ul>
      </Module>
    </div>
  );
}

/** The page frame shows at once; its gateway data streams in behind this boundary. */
export default function GatewayPage() {
  return (
    <Suspense fallback={<Loading />}>
      <GatewayContent />
    </Suspense>
  );
}
