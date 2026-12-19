import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { suggestionIdSchema } from '@/schemas/skill-suggestion.schema';
import { suggestionToAdd } from '@/services/skill-suggestion.service';
import { BackToSkills } from '../back-to-skills';
import { SkillForm } from '../skill-form';

export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Add a skill · Job gateway' };
}

/** `?suggestion=<id>`: an accepted suggestion fills in its name and link; any other id is ignored. */
export default async function NewSkillPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const id = suggestionIdSchema.safeParse((await searchParams).suggestion);
  const suggestion = id.success ? await suggestionToAdd(db(databaseUrl()), id.data) : null;
  return (
    <div className="page-shell is-narrow flex flex-col">
      <div>
        <BackToSkills />
        <PageHeader title="Add a skill">
          It is saved as a draft. Owners see it only after you publish it.
        </PageHeader>
      </div>
      {suggestion ? (
        <div className="module p-4 text-[0.8125rem] sm:px-5">
          <p className="font-bold break-words">You accepted a suggestion: {suggestion.name}</p>
          <p className="mt-1 max-w-[70ch] text-pretty break-words whitespace-pre-line">{suggestion.reason}</p>
          <p className="mt-1 max-w-[70ch] text-pretty text-muted">
            Open{' '}
            <a href={suggestion.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-ink underline underline-offset-2">
              {suggestion.sourceUrl}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            , read it, clean it, and add your copy below. The name and link are filled in already.
          </p>
        </div>
      ) : null}
      <SkillForm suggestion={suggestion ?? undefined} />
    </div>
  );
}
