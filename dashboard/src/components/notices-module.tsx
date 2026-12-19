'use client';

import { useQuery } from '@tanstack/react-query';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';

/**
 * What our team told this owner's agent (A2), from the owner's own gateway. It is there only while a notice is live:
 * an owner with none, or with an older gateway that has no notices, needs no empty box. Whether the agent has read it
 * is a quiet sentence, not a label.
 */
export function NoticesModule() {
  const notices = useQuery({ queryKey: gatewayKeys.notices(), queryFn: () => browserGateway.notices(), retry: false });
  if (!notices.data || notices.data.length === 0) return null;
  return (
    <Module id="notices" title="From the Job Gateway team" className="scroll-mt-2">
      <ul className="text-[0.8125rem]">
        {notices.data.map((notice) => (
          <li key={notice.id} className="border-b border-line-soft px-4 py-3 last:border-b-0">
            <p className="font-bold break-words">{notice.title}</p>
            <p className="max-w-[70ch] text-pretty break-words whitespace-pre-line">{notice.body}</p>
            <p className="num mt-1 text-xs text-muted">
              Sent <TimeAgo iso={notice.postedAt} />. {notice.readAt ? 'Your agent has read this.' : 'Your agent reads this at its next run.'}
            </p>
          </li>
        ))}
      </ul>
    </Module>
  );
}
