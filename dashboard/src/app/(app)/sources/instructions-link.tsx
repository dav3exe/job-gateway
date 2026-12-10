import Link from 'next/link';
import type { SendPolicy } from '@/schemas/gateway.schema';

interface InstructionsLinkProps {
  /** The source as the Gateway page's For dropdown names it: chat:<id>, site:<id> or inbox:<id>. */
  forValue: `chat:${string}` | `site:${string}` | `inbox:${string}`;
  instructions: string | null;
  sendPolicy: SendPolicy | null;
  /** The source's name, so screen readers hear which source the link is for. */
  name: string;
}

/** The Gateway page's instructions editor with this source chosen in its For dropdown. */
export function instructionsHref(forValue: InstructionsLinkProps['forValue']): string {
  return `/gateway?for=${encodeURIComponent(forValue)}#instructions`;
}

/** "Own instructions · May send", or null when the source follows the general ones. */
export function instructionsSummary(instructions: string | null, sendPolicy: SendPolicy | null): string | null {
  const parts = [
    instructions ? 'Own instructions' : null,
    sendPolicy === 'send' ? 'May send' : sendPolicy === 'draft' ? 'Agent drafts for you' : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Whether a source has its own agent instructions or Sending choice, in words, as a link to the one
 * instructions editor on the Gateway page with that source chosen. A source without its own gets a
 * quiet "Add instructions", so the way to write them is always one click away.
 */
export function InstructionsLink({ forValue, instructions, sendPolicy, name }: InstructionsLinkProps) {
  const href = instructionsHref(forValue);
  const summary = instructionsSummary(instructions, sendPolicy);
  const own = summary !== null;

  return (
    <Link href={href} className={`underline underline-offset-2 ${own ? 'text-ink' : 'text-muted'}`}>
      {summary ?? 'Add instructions'}
      <span className="sr-only"> for {name}, on the Gateway page</span>
    </Link>
  );
}
