'use client';

import { z } from 'zod';
import { useAddress } from '@/hooks/use-address';
import { AGENT_VIEWS } from '@/lib/agent-pages';
import { doneSchema } from '@/lib/done-notice';
import { pagingParamsSchema, readPaging } from '@/lib/paging';
import { AgentView } from './agent-view';

const paramsSchema = z.object({
  view: z.enum(AGENT_VIEWS).optional().catch(undefined),
  status: z.enum(['applied', 'shortlisted', 'skipped']).optional().catch(undefined),
  done: doneSchema.optional().catch(undefined),
  /** Which instructions to open. */
  for: z.string().max(80).optional().catch(undefined),
  /** Inside Skills: the category that is open, or the skills the agent has. */
  category: z.string().max(40).optional().catch(undefined),
  show: z.literal('mine').optional().catch(undefined),
  ...pagingParamsSchema,
});

/** The agent page as its address says: which tab, page and item. Read in the browser, so a switcher never waits for the server. */
export function AgentPageContent({ accounts }: { accounts: boolean }) {
  const parsed = paramsSchema.parse(useAddress());
  const view = parsed.view ?? (parsed.for === undefined ? 'work' : 'instructions');
  return <AgentView view={view} status={parsed.status} done={parsed.done} asked={parsed.for} skills={{ category: parsed.category, mine: parsed.show === 'mine' }} paging={readPaging(parsed)} accounts={accounts} />;
}
