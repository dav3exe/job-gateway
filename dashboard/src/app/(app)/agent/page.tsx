import { Suspense } from 'react';
import type { Metadata } from 'next';
import { z } from 'zod';
import { AGENT_VIEWS } from '@/lib/agent-pages';
import { doneSchema } from '@/lib/done-notice';
import { authMode } from '@/lib/env';
import { pagingParamsSchema, readPaging } from '@/lib/paging';
import { AgentLoading, AgentView } from './agent-view';

export const metadata: Metadata = { title: 'Your agent · Job gateway' };

const paramsSchema = z.object({
  view: z.enum(AGENT_VIEWS).optional().catch(undefined),
  status: z.enum(['applied', 'shortlisted', 'skipped']).optional().catch(undefined),
  done: doneSchema.optional().catch(undefined),
  /** Which instructions to open. */
  for: z.string().max(80).optional().catch(undefined),
  ...pagingParamsSchema,
});

async function AgentContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const view = parsed.view ?? (parsed.for === undefined ? 'work' : 'instructions');
  return <AgentView view={view} status={parsed.status} done={parsed.done} asked={parsed.for} paging={readPaging(parsed)} accounts={authMode() === 'accounts'} />;
}

/** The address is read on the server; the page's gateway data is read in the browser (AgentView). */
export default function AgentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<AgentLoading />}>
      <AgentContent searchParams={searchParams} />
    </Suspense>
  );
}
