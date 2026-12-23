'use client';

import Link from 'next/link';
import { useDataSource } from '@/components/data-source';
import { instructionsHref } from '@/lib/setup-links';
import type { SendPolicy } from '@/schemas/gateway.schema';

interface InstructionsLinkProps {
  /** The source as the Gateway page's For dropdown names it: chat:<id>, site:<id> or inbox:<id>. */
  forValue: `chat:${string}` | `site:${string}` | `inbox:${string}`;
  instructions: string | null;
  sendPolicy: SendPolicy | null;
  /** The source's name, so screen readers hear which source the link is for. */
  name: string;
}

/** "Own instructions · May send", or null when the source follows the general ones. */
export function instructionsSummary(instructions: string | null, sendPolicy: SendPolicy | null): string | null {
  const parts = [
    instructions ? 'Has its own instructions' : null,
    sendPolicy === 'send' ? 'Agent sends' : sendPolicy === 'draft' ? 'You approve first' : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

/**
 * Whether a source has its own agent instructions or Sending choice, in words, as a link to the one
 * instructions editor on the Gateway page with that source chosen. A source without its own gets a
 * quiet "Add instructions", so the way to write them is always one click away.
 */
export function InstructionsLink({ forValue, instructions, sendPolicy, name }: InstructionsLinkProps) {
  const href = instructionsHref(useDataSource(), forValue);
  const summary = instructionsSummary(instructions, sendPolicy);
  const own = summary !== null;

  return (
    <Link href={href} className={`underline ${own ? 'text-ink' : 'text-muted'}`}>
      {summary ?? 'Add instructions'}
      <span className="sr-only"> for {name}, on the Gateway page</span>
    </Link>
  );
}
