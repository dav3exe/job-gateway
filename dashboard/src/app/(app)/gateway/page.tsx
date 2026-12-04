import type { Metadata } from 'next';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { formatFull } from '@/lib/format';
import { gateway } from '@/lib/gateway';

export const metadata: Metadata = { title: 'Gateway · Job gateway' };

const SOURCE_LABELS: Record<string, string> = { individual: 'One-to-one chats', group: 'Groups', channel: 'Channels' };
const STATUS_WORDS: Record<string, string> = { supported: 'Working', unverified: 'Not verified', unsupported: 'Not supported' };

export default async function GatewayPage() {
  const [health, capabilities, summary] = await Promise.all([gateway.health(), gateway.capabilities(), gateway.summary()]);
  const connected = health.whatsapp === 'open';

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Gateway</h1>
      <Module title="Connection" className="lg:col-span-5">
        <dl className="grid grid-cols-[9rem_1fr] gap-x-2 gap-y-1 p-3 text-[0.8125rem]">
          <dt className="text-muted">WhatsApp</dt>
          <dd className={connected ? 'font-bold' : 'font-bold text-red'}>{connected ? 'Connected' : health.whatsapp}</dd>
          <dt className="text-muted">Last message</dt>
          <dd className="num">{health.lastMessageReceivedAt ? <><TimeAgo iso={health.lastMessageReceivedAt} /> ({formatFull(health.lastMessageReceivedAt)})</> : 'None yet'}</dd>
          <dt className="text-muted">Jobs stored</dt>
          <dd className="num">{summary.new + summary.shortlisted + summary.applied + summary.skipped} plus {summary.duplicate} duplicates</dd>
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
                <th scope="row" className="px-3 py-2 text-left font-bold">{SOURCE_LABELS[source] ?? source}</th>
                <td className={`px-3 py-2 ${capability.status === 'supported' ? '' : 'font-bold text-red'}`}>{STATUS_WORDS[capability.status] ?? capability.status}</td>
                <td className="px-3 py-2 text-muted">{capability.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Module>

      <Module title="Good to know" className="lg:col-span-12">
        <ul className="list-disc space-y-1 py-3 pr-3 pl-8 text-[0.8125rem]">
          <li>The gateway only reads. It never sends WhatsApp messages; your agent session does the applying.</li>
          <li>Text read from flyers and voice note transcripts are made on this computer and can contain mistakes. Check names, emails and links against the original.</li>
          <li>It uses an unofficial WhatsApp Web library, not a Meta product, and is not affiliated with WhatsApp.</li>
        </ul>
      </Module>
    </div>
  );
}
