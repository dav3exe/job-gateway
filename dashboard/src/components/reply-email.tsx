import { ExpandableText } from '@/components/expandable-text';
import { shortDay } from '@/lib/job-history';
import type { Reply } from '@/schemas/gateway.schema';

/** Who wrote, and when. */
export function ReplyFrom({ reply }: { reply: Reply }) {
  return (
    <p className="text-xs text-muted [overflow-wrap:anywhere]">
      {[reply.fromName, reply.fromAddress].filter(Boolean).join(', ')} · <span className="num">{shortDay(reply.receivedAt)}</span>
    </p>
  );
}

/** The email's own words, on paper like everything else that was written elsewhere. */
export function ReplyText({ reply, withSubject = false }: { reply: Reply; withSubject?: boolean }) {
  return (
    <div className="bg-paper px-4 py-3.5 text-[0.8125rem] [overflow-wrap:anywhere]">
      {withSubject && reply.subject ? <p className="mb-1 font-bold">{reply.subject}</p> : null}
      <ExpandableText lines={12}>{reply.text || 'This email has no text. Open it in your inbox to read it.'}</ExpandableText>
    </div>
  );
}
