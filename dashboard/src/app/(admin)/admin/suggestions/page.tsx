import type { Metadata } from 'next';
import { z } from 'zod';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { TabRow } from '@/components/tab-row';
import { TimeAgo } from '@/components/time-ago';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { newerPage, olderPage, pageNumber, pagingParamsSchema, readPaging, setPaging, type Paging } from '@/lib/paging';
import { requireAdmin } from '@/lib/session';
import { SUGGESTION_STATUSES, type SuggestionStatus } from '@/schemas/skill-suggestion.schema';
import { countSuggestions, listSuggestions, type SuggestionItem } from '@/services/skill-suggestion.service';
import { BackToSkills } from '../skills/back-to-skills';
import { SuggestionActions } from './suggestion-actions';

export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Suggestions · Job gateway' };
}

const paramsSchema = z.object({ status: z.enum(SUGGESTION_STATUSES).catch('new'), ...pagingParamsSchema });

const WORDS: Record<SuggestionStatus, { tab: string; empty: string }> = {
  new: { tab: 'To answer', empty: 'Nothing waits for an answer.' },
  accepted: { tab: 'Accepted', empty: 'Nothing is on its way. An accepted suggestion stays here until its skill is published.' },
  added: { tab: 'Added', empty: 'No suggestion has become a published skill yet.' },
  declined: { tab: 'Declined', empty: 'Nothing was declined.' },
};

function hrefOf(status: SuggestionStatus, paging?: Paging): string {
  const params = new URLSearchParams();
  if (status !== 'new') params.set('status', status);
  if (paging) setPaging(params, paging);
  const query = params.toString();
  return query ? `/admin/suggestions?${query}` : '/admin/suggestions';
}

/** Every suggestion, one state at a time, newest first. What people wrote is shown as plain text, and the link is never fetched. */
export default async function SuggestionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const { status, cursor, trail } = paramsSchema.parse(await searchParams);
  const paging = readPaging({ cursor, trail });
  const accounts = db(databaseUrl());
  const [counts, { items, nextCursor }] = await Promise.all([countSuggestions(accounts), listSuggestions(accounts, status, cursor)]);
  const newer = newerPage(paging);
  return (
    <div className="page-shell is-narrow flex flex-col">
      <div>
        <BackToSkills label="Admin" href="/admin?tab=suggestions" />
        <PageHeader title="Suggestions">Skills that people ask us to add. Open the link and read it before you answer.</PageHeader>
        <TabRow
          label="Filter suggestions"
          joined
          className="mt-4"
          tabs={SUGGESTION_STATUSES.map((key) => ({ key, href: hrefOf(key), label: WORDS[key].tab, current: key === status, count: counts[key] }))}
        />
      </div>
      <Module title={WORDS[status].tab}>
        {items.length === 0 ? (
          <p className="p-4 text-[0.8125rem] text-pretty text-muted">{WORDS[status].empty}</p>
        ) : (
          <ul className="text-[0.8125rem]">
            {items.map((item) => (
              <SuggestionRow key={item.id} item={item} />
            ))}
          </ul>
        )}
        <Pager label="Pages of suggestions" page={pageNumber(paging)} newerHref={newer ? hrefOf(status, newer) : null} olderHref={nextCursor ? hrefOf(status, olderPage(paging, nextCursor)) : null} />
      </Module>
    </div>
  );
}

function SuggestionRow({ item }: { item: SuggestionItem }) {
  return (
    <li id={`suggestion-${item.id}`} className="scroll-mt-4 border-b border-line-soft p-4 last:border-b-0 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="min-w-0 text-sm font-bold break-words">{item.name}</h3>
        <p className="num text-xs text-muted">
          <TimeAgo iso={item.createdAt} />
        </p>
      </div>
      <p className="text-xs break-all text-muted">From {item.suggestedBy}</p>
      <p className="mt-1 max-w-[70ch] text-pretty break-words whitespace-pre-line">{item.reason}</p>
      <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-block max-w-full break-all text-ink underline underline-offset-2">
        {item.sourceUrl}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      {item.status === 'declined' && item.note ? (
        <p className="mt-3 max-w-[70ch] text-pretty break-words whitespace-pre-line text-muted">
          <span className="font-bold text-ink">We answered:</span> {item.note}
        </p>
      ) : null}
      <SuggestionActions id={item.id} name={item.name} status={item.status} versionId={item.versionId} />
    </li>
  );
}
