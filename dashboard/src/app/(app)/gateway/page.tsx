import { Suspense } from 'react';
import Loading from '../loading';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Module } from '@/components/module';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { TimeAgo } from '@/components/time-ago';
import { formatFull } from '@/lib/format';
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
  const [health, capabilities, summary, instructions, inboxes] = await Promise.all([
    gateway.health(),
    gateway.capabilities(),
    gateway.summary(),
    gateway.instructions(),
    // A gateway started before inboxes existed has no such route; the summary line below covers it.
    gateway.emailInboxes().catch(() => null),
  ]);
  const connected = health.whatsapp === 'open';
  const telegramOn = health.telegram === 'open';
  const email = health.emailAlerts;

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Gateway</h1>
      <Module title="Connection" className="lg:col-span-5">
        <dl className="grid grid-cols-[9rem_1fr] gap-x-2 gap-y-1 p-3 text-[0.8125rem]">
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
                    <li key={inbox.id} className={!inbox.enabled ? 'text-muted' : inbox.lastError ? 'font-bold text-red' : 'font-bold'}>
                      <span className="break-all">{inbox.address}</span>
                      {' · '}
                      {!inbox.enabled ? 'Off' : inbox.lastError ? `Failing: ${inbox.lastError}` : inbox.lastCheckedAt ? <>Checked <TimeAgo iso={inbox.lastCheckedAt} /></> : 'First check pending'}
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
          <dt className="text-muted">Last message</dt>
          <dd className="num">{health.lastMessageReceivedAt ? <><TimeAgo iso={health.lastMessageReceivedAt} /> ({formatFull(health.lastMessageReceivedAt)})</> : 'None yet'}</dd>
          <dt className="text-muted">Jobs stored</dt>
          <dd className="num">{summary.new + summary.shortlisted + summary.applied + summary.skipped + summary.contacted + summary.replied} plus {summary.duplicate} duplicates</dd>
        </dl>
        {!connected ? (
          <p className="border-t border-line-soft p-3 text-[0.8125rem]">
            If it says logged out, the device was unlinked on your phone: start the gateway by hand (<code className="bg-paper px-1">npm.cmd run dev</code>) and scan the new QR code.
          </p>
        ) : null}
      </Module>

      <Module title="What it can capture" className="lg:col-span-7">
        <table className="w-full border-collapse text-[0.8125rem]">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="px-3 py-1.5 font-bold">Source</th>
              <th scope="col" className="px-3 py-1.5 font-bold">Status</th>
              <th scope="col" className="px-3 py-1.5 font-bold">Note</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(capabilities).map(([source, capability]) => (
              <tr key={source} className="border-b border-line-soft align-top last:border-b-0">
                <th scope="row" className="px-3 py-2 text-left font-bold">
                  <span className="flex items-center gap-1.5">
                    <SourceIcon platform={SOURCE_LABELS[source]?.platform ?? 'web'} />
                    {SOURCE_LABELS[source]?.label ?? source}
                  </span>
                </th>
                <td className={`px-3 py-2 ${capability.status === 'supported' ? '' : 'font-bold text-red'}`}>{STATUS_WORDS[capability.status] ?? capability.status}</td>
                <td className="px-3 py-2 text-muted">{capability.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Module>

      <Module title="Instructions for your agent" className="lg:col-span-12">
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
          <li>The gateway only reads. It never sends WhatsApp or Telegram messages, and leaves alert emails unread; your agent session does the applying.</li>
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
