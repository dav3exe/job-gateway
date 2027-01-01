'use client';

import { z } from 'zod';
import { useAddress } from '@/hooks/use-address';
import { pagingParamsSchema, readPaging } from '@/lib/paging';
import { parseSources } from '@/lib/sources';
import { jobStatusSchema } from '@/schemas/gateway.schema';
import { JOB_SOURCES } from './job-sources';
import { JobsView } from './jobs-view';

const paramsSchema = z.object({
  status: jobStatusSchema.catch('new').default('new'),
  /** jobs: posts to apply to. opportunities: leads to reach out to. */
  view: z.enum(['jobs', 'opportunities']).catch('jobs').default('jobs'),
  /** "pending": only jobs whose message waits for your approval, whatever their status. */
  draft: z.enum(['pending']).optional().catch(undefined),
  job: z.string().max(64).optional().catch(undefined),
  /** "unnamed": the emails that name no company, in the place of a job. */
  emails: z.enum(['unnamed']).optional().catch(undefined),
  from: z.string().max(60).optional().catch(undefined),
  ...pagingParamsSchema,
});

/** The jobs page as its address says: which tab, page and item. Read in the browser, so a switcher never waits for the server. */
export function JobsPageContent() {
  const raw = useAddress();
  const parsed = paramsSchema.parse(raw);
  return (
    <JobsView
      address={{
        status: parsed.status,
        view: parsed.view,
        draft: parsed.draft,
        selectedId: parsed.job,
        unnamed: parsed.emails === 'unnamed',
        from: parseSources(parsed.from, JOB_SOURCES),
        paging: readPaging(parsed),
        pickForMe: raw.status === undefined && !parsed.draft,
      }}
    />
  );
}
