import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { DraftPanel } from '@/components/draft-panel';
import { ExpandableText } from '@/components/expandable-text';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { SourceIcon } from '@/components/source-icon';
import { StatusBadge } from '@/components/status-badge';
import { TabRow } from '@/components/tab-row';
import { doneSchema } from '@/lib/done-notice';
import { formatFull } from '@/lib/format';
import { gateway } from '@/lib/gateway';
import { jobTitle, sourceLabel } from '@/lib/job-view';
import { newerPage, olderPage, pagingParamsSchema, readPaging, setPaging, type Paging } from '@/lib/paging';
import type { Instructions, InstructionPlatform, Job, SendPolicy } from '@/schemas/gateway.schema';
import { DoneLine } from './done-line';
import { UndoDecision } from './undo-decision';

export const metadata: Metadata = { title: 'Your agent · Job gateway' };

const FILTERS = [
  { value: undefined, label: 'All' },
  { value: 'applied', label: 'Applied' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'skipped', label: 'Skipped' },
] as const;

type Filter = (typeof FILTERS)[number]['value'];

/** Decisions per page (docs/ui-redesign-plan.md, Agent page). */
const PAGE_SIZE = 20;
/** Drafts shown at once; more wait behind these. */
const DRAFT_LIMIT = 20;

const PLATFORM_NAMES: Record<InstructionPlatform, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', web: 'Job websites', email: 'Alert emails' };
const SENDING: Record<SendPolicy, string> = { draft: 'Draft only, you approve', send: 'May send' };

/**
 * The table needs about 48 rem (decision, job, reason, time and Undo side by side). In a narrower box
 * (a phone) each decision stacks instead: decision at the left and time at the top right, then the job,
 * then the reason across the full width, then Undo, so nothing sits off screen. The box is a size
 * container, so this follows the table's own width, and relative, so nothing inside it can widen the page.
 */
const STACK = {
  box: '@container relative',
  table: 'w-full border-collapse text-[0.8125rem] @max-3xl:block',
  head: '@max-3xl:hidden',
  body: '@max-3xl:block',
  row: 'border-b border-line-soft align-top last:border-b-0 @max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-x-2 @max-3xl:gap-y-1 @max-3xl:px-2.5 @max-3xl:py-2',
  cell: 'px-2.5 py-2 @max-3xl:p-0',
} as const;

const paramsSchema = z.object({
  status: z.enum(['applied', 'shortlisted', 'skipped']).optional().catch(undefined),
  done: doneSchema.optional().catch(undefined),
  ...pagingParamsSchema,
});

/** The job on the Jobs page, selected (the link agreed in the redesign plan). */
function jobHref(job: Job): string {
  const params = new URLSearchParams();
  if (job.kind === 'opportunity') params.set('view', 'opportunities');
  params.set('status', job.status);
  params.set('job', job.id);
  return `/jobs?${params.toString()}`;
}

function agentHref(status: Filter, paging: Paging = { trail: [] }): string {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  setPaging(params, paging);
  const text = params.toString();
  return text ? `/agent?${text}` : '/agent';
}

async function AgentContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { status, done } = parsed;
  const paging = readPaging(parsed);
  const [drafts, summary, instructions, decided] = await Promise.all([
    gateway.jobs({ draft: 'pending', limit: DRAFT_LIMIT }),
    gateway.summary().catch(() => null),
    // An older gateway without instructions still shows the rest of the page.
    gateway.instructions().catch(() => null),
    gateway.jobs({ sort: 'decided', status, limit: PAGE_SIZE, ...(paging.cursor ? { cursor: paging.cursor } : {}) }),
  ]);
  // The summary also counts drafts on duplicates, which the list leaves out, so it is only used when
  // the list really has more than one page.
  const waiting = drafts.nextCursor ? Math.max(summary?.drafts.pending ?? 0, drafts.items.length) : drafts.items.length;
  const newer = newerPage(paging);
  // The gateway's decided list also holds jobs put back to New (Undo, "Back to new"); they are not decisions.
  const decisions = decided.items.filter((job) => job.status !== 'new');

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-2">
      <PageHeader title="Your agent">
        <p>What your agent is waiting on you for, the instructions it follows, and every decision it made.</p>
        {drafts.items.length === 0 ? (
          <p id="approval" className="scroll-mt-2">
            Nothing is waiting for your approval.
          </p>
        ) : null}
      </PageHeader>
      <DoneLine done={done} />

      {drafts.items.length > 0 ? (
        <Module id="approval" title={`Waiting for your approval (${String(waiting)})`} className="scroll-mt-2">
          {/* Only the first draft's Approve is red: one primary button per view. */}
          {drafts.items.map((job, index) =>
            job.draft ? (
              <DraftPanel key={job.id} jobId={job.id} draft={job.draft} variant="approval" quiet={index > 0} forJob={{ title: jobTitle(job), href: jobHref(job) }} />
            ) : null,
          )}
          {waiting > drafts.items.length ? (
            <p className="num border-t border-line-soft px-3 py-2 text-xs text-muted">
              {waiting - drafts.items.length} more wait after these.
            </p>
          ) : null}
        </Module>
      ) : null}

      <Module title="What your agent follows" action={{ href: '/gateway#instructions', label: 'Edit on Gateway' }}>
        {instructions ? <Follows instructions={instructions} /> : <p className="p-3 text-[0.8125rem] text-muted">The gateway did not answer, so the instructions cannot be shown right now.</p>}
      </Module>

      <Module title="Every decision">
        <TabRow
          label="Filter decisions"
          joined
          className="border-b border-line-soft px-2.5 py-1.5"
          tabs={FILTERS.map((filter) => ({ key: filter.label, href: agentHref(filter.value), current: status === filter.value, label: filter.label }))}
        />
        {decisions.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No decisions here yet. When your agent or you shortlist, apply to or skip a job, it shows here with the reason.</p>
        ) : (
          <div className={STACK.box}>
            <table className={STACK.table}>
              <thead className={STACK.head}>
                <tr className="border-b border-line text-left text-xs text-muted">
                  {/* Filtered to one status, the badge would repeat on every row (DESIGN.md, Status badges). */}
                  {status ? null : (
                    <th scope="col" className="px-2.5 py-1.5 font-bold">
                      Decision
                    </th>
                  )}
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Job</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">The agent&apos;s reason</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">When</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">
                    <span className="sr-only">Undo</span>
                  </th>
                </tr>
              </thead>
              <tbody className={STACK.body}>
                {decisions.map((job) => (
                  <tr key={job.id} className={STACK.row}>
                    {status ? null : (
                      <td className={`${STACK.cell} @max-3xl:order-1`}>
                        <StatusBadge status={job.status} />
                      </td>
                    )}
                    <td className={`${STACK.cell} @3xl:max-w-[18rem] @max-3xl:order-3 @max-3xl:col-span-2`}>
                      <Link href={jobHref(job)} className="font-bold">
                        {jobTitle(job)}
                      </Link>
                      <span className="flex items-center gap-1 text-xs text-muted">
                        <SourceIcon platform={job.post.platform} className="size-3" />
                        {sourceLabel(job)}
                      </span>
                    </td>
                    <td className={`${STACK.cell} text-muted @max-3xl:order-4 @max-3xl:col-span-2`}>{job.note ?? 'No reason given'}</td>
                    <td className={`num ${STACK.cell} text-xs whitespace-nowrap text-muted @max-3xl:order-2 @max-3xl:justify-self-end`}>
                      {job.statusChangedAt ? formatFull(job.statusChangedAt) : ''}
                    </td>
                    <td className={`${STACK.cell} text-right @max-3xl:order-5 @max-3xl:col-span-2 @max-3xl:justify-self-end`}>
                      <UndoDecision jobId={job.id} jobTitle={jobTitle(job)} status={job.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          label="Decision pages"
          page={paging.trail.length + 1}
          newerHref={newer ? agentHref(status, newer) : null}
          olderHref={decided.nextCursor ? agentHref(status, olderPage(paging, decided.nextCursor)) : null}
        />
      </Module>
    </div>
  );
}

/** General instructions in brief, the Sending setting in words, and which places add their own. */
function Follows({ instructions }: { instructions: Instructions }) {
  const ownPlatforms = instructions.platforms.filter((level) => level.instructions || level.sendPolicy);
  const ownChats = instructions.chats.length;
  const ownSites = instructions.sources.length;
  const ownInboxes = instructions.inboxes.length;
  const extra = [
    ownChats > 0 ? `${String(ownChats)} ${ownChats === 1 ? 'chat' : 'chats'}` : null,
    ownSites > 0 ? `${String(ownSites)} job ${ownSites === 1 ? 'site' : 'sites'}` : null,
    ownInboxes > 0 ? `${String(ownInboxes)} alert ${ownInboxes === 1 ? 'inbox' : 'inboxes'}` : null,
  ].filter(Boolean);

  return (
    <dl className="grid grid-cols-1 gap-x-3 gap-y-1 p-3 text-[0.8125rem] sm:grid-cols-[9rem_1fr]">
      <dt className="text-muted">General instructions</dt>
      <dd className="mb-1.5 sm:mb-0">
        {instructions.general.instructions ? (
          <ExpandableText>{instructions.general.instructions}</ExpandableText>
        ) : (
          <span className="text-muted">None yet. Your agent uses its own judgement.</span>
        )}
      </dd>
      <dt className="text-muted">Sending</dt>
      <dd className="mb-1.5 sm:mb-0">{SENDING[instructions.general.effectiveSendPolicy]}</dd>
      <dt className="text-muted">Their own instructions</dt>
      <dd>
        {ownPlatforms.length === 0 && extra.length === 0 ? (
          <span className="text-muted">None. Every place follows the general instructions.</span>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {ownPlatforms.map((level) => (
              <li key={level.platform} className="flex flex-wrap items-center gap-x-1.5">
                <SourceIcon platform={level.platform} />
                <span>{PLATFORM_NAMES[level.platform]}</span>
                {level.sendPolicy ? <span className="text-xs text-muted">· {SENDING[level.sendPolicy]}</span> : null}
              </li>
            ))}
            {extra.length > 0 ? <li className="num">{new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(extra.filter((part): part is string => part !== null))}</li> : null}
          </ul>
        )}
      </dd>
    </dl>
  );
}

/** Agent-shaped skeleton: header, then the three blocks, so the page does not jump when data lands. */
function AgentLoading() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-2" aria-busy="true" aria-label="Loading">
      <div className="h-20" />
      <div className="module h-28" />
      <div className="module h-[24rem]" />
    </div>
  );
}

/**
 * The page frame shows at once; its gateway data streams in behind this boundary, so changing a
 * filter or page shows the skeleton instead of waiting with nothing on screen.
 */
export default function AgentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<AgentLoading />}>
      <AgentContent searchParams={searchParams} />
    </Suspense>
  );
}
