import Link from 'next/link';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import type { SuggestionItem } from '@/services/skill-suggestion.service';

/** The admin page's Suggestions tool: the newest that wait for an answer. Reading and answering happen on their own page. */
export function SuggestionsModule({ waiting }: { waiting: SuggestionItem[] }) {
  return (
    <Module id="suggestions" title="Suggestions" headHidden>
      {waiting.length > 0 ? (
        <ul className="text-[0.8125rem]">
          {waiting.map((item) => (
            <li key={item.id} className="relative border-b border-line-soft px-4 py-3 transition-colors duration-200 ease-out hover:bg-paper">
              {/* The link covers its whole row. */}
              <Link
                href={`/admin/suggestions#suggestion-${item.id}`}
                prefetch={false}
                className="font-bold break-words text-ink after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ink"
              >
                {item.name}
              </Link>
              <p className="num text-xs text-muted">
                <TimeAgo iso={item.createdAt} />
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-b border-line-soft px-4 py-3 text-[0.8125rem] text-muted">Nothing to answer.</p>
      )}
      <p className="px-4 py-3 text-[0.8125rem]">
        <Link href="/admin/suggestions" prefetch={false} className="text-ink underline underline-offset-2">
          All suggestions
        </Link>
      </p>
    </Module>
  );
}
