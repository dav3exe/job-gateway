import { Suspense } from 'react';
import Loading from '../loading';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { parseSources } from '@/lib/sources';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { JobHit } from '@/components/job-hit';
import { MessageItem } from '@/components/message-item';
import { Module } from '@/components/module';
import { gateway, GatewayError } from '@/lib/gateway';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RoleSelect } from '@/components/role-select';

export const metadata: Metadata = { title: 'Search · Job gateway' };

const paramsSchema = z.object({
  q: z.string().trim().max(300).optional().catch(undefined),
  role: z.enum(['job_source', 'self']).optional().catch(undefined),
  app: z.string().max(60).optional().catch(undefined),
});

async function SearchContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { q, role } = parsed;
  const apps = parseSources(parsed.app, ['whatsapp', 'telegram', 'web', 'email'] as const);
  const query = q && q.length >= 2 ? q : undefined;
  let hits: Awaited<ReturnType<typeof gateway.search>>['items'] = [];
  let problem: string | null = null;
  if (query) {
    try {
      hits = (await gateway.search({ q: query, role, ...(apps.length > 0 ? { platform: apps.join(',') } : {}), limit: 25 })).items;
    } catch (error) {
      if (!(error instanceof GatewayError) || error.code !== 'FEATURE_UNAVAILABLE') throw error;
      problem = 'Search by meaning is off on the gateway. Run npm run models:download in the gateway folder, then restart it.';
    }
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-2">
      <h1 className="sr-only">Search</h1>
      <Module title="Search posts by meaning">
        <form action="/search" role="search" className="flex flex-wrap items-end gap-2 p-3">
          <div className="min-w-64 flex-1">
            <Label htmlFor="q" className="text-xs">
              What are you looking for?
            </Label>
            <Input id="q" name="q" type="search" defaultValue={q ?? ''} placeholder="e.g. remote backend roles, what salary do I want" className="mt-1" />
          </div>
          <div>
            <Label htmlFor="role" className="text-xs">
              In
            </Label>
            <RoleSelect id="role" name="role" defaultValue={role ?? ''} />
          </div>
          <div className="min-w-56">
            <span className="text-xs font-bold">Sources</span>
            <div className="mt-1">
              <SourceMultiSelect options={['whatsapp', 'telegram', 'web', 'email']} selected={apps} name="app" mode="form" />
            </div>
          </div>
          <Button type="submit" variant="primary">
            Search
          </Button>
        </form>
        <p className="px-3 pb-3 text-xs text-muted">Finds posts with a similar meaning, even when the words differ. Covers WhatsApp and Telegram posts (text, text read from flyers, voice note transcripts) and jobs from websites and alert emails.</p>
      </Module>

      {problem ? <p className="module p-3 text-[0.8125rem] text-red">{problem}</p> : null}

      {query && !problem ? (
        <Module title={`Closest matches for "${query}"`}>
          {hits.length === 0 ? (
            <p className="p-3 text-[0.8125rem] text-muted">
              No matches. Try other words; search looks at job posts, message text, text read from images and voice notes, by meaning as well as by words. If you have only just set up, nothing may be stored yet: posts arrive from the chats, inboxes and job sites you choose.{' '}
              <Link href="/sources" className="underline underline-offset-2">Choose sources</Link>
            </p>
          ) : (
            hits.map((hit) => ('job' in hit ? <JobHit key={hit.job.id} job={hit.job} score={hit.score} /> : <MessageItem key={hit.message.id} message={hit.message} score={hit.score} />))
          )}
        </Module>
      ) : null}
    </div>
  );
}

/**
 * The page frame shows at once; its gateway data streams in behind this boundary, so changing a
 * filter or page shows the skeleton instead of waiting with nothing on screen.
 */
export default function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <SearchContent searchParams={searchParams} />
    </Suspense>
  );
}
