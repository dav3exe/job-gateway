import { SourceMultiSelect } from '@/components/source-multi-select';
import { parseSources } from '@/lib/sources';
import type { Metadata } from 'next';
import { z } from 'zod';
import { MessageItem } from '@/components/message-item';
import { Module } from '@/components/module';
import { gateway, GatewayError } from '@/lib/gateway';

export const metadata: Metadata = { title: 'Search · Job gateway' };

const paramsSchema = z.object({
  q: z.string().trim().max(300).optional().catch(undefined),
  role: z.enum(['job_source', 'self']).optional().catch(undefined),
  app: z.string().max(60).optional().catch(undefined),
});

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { q, role } = parsed;
  const apps = parseSources(parsed.app, ['whatsapp', 'telegram'] as const);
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
            <label htmlFor="q" className="text-xs font-bold">
              What are you looking for?
            </label>
            <input id="q" name="q" type="search" defaultValue={q ?? ''} placeholder="e.g. remote backend roles, what salary do I want" className="field mt-1" />
          </div>
          <div>
            <label htmlFor="role" className="text-xs font-bold">
              In
            </label>
            <select id="role" name="role" defaultValue={role ?? ''} className="field mt-1">
              <option value="">Everything</option>
              <option value="job_source">Job groups and channels</option>
              <option value="self">Your forwards and notes</option>
            </select>
          </div>
          <div className="min-w-56">
            <span className="text-xs font-bold">Sources</span>
            <div className="mt-1">
              <SourceMultiSelect options={['whatsapp', 'telegram']} selected={apps} name="app" mode="form" />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        </form>
        <p className="px-3 pb-3 text-xs text-muted">Finds posts with a similar meaning, even when the words differ. Covers post text, text read from flyers, and voice note transcripts.</p>
      </Module>

      {problem ? <p className="module p-3 text-[0.8125rem] text-red">{problem}</p> : null}

      {query && !problem ? (
        <Module title={`Closest matches for "${query}"`}>
          {hits.length === 0 ? (
            <p className="p-3 text-[0.8125rem] text-muted">Nothing stored yet to search.</p>
          ) : (
            hits.map((hit) => <MessageItem key={hit.message.id} message={hit.message} score={hit.score} />)
          )}
        </Module>
      ) : null}
    </div>
  );
}
