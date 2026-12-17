/**
 * Who a copied skill is based on: a small muted line at the foot of its details, never a button, so the original
 * does not look like something to install (docs/plans/skills-and-admin.md, S1).
 */
export function SkillCredit({ author, licence, sourceUrl }: { author: string; licence: string | null; sourceUrl: string }) {
  return (
    <p className="text-xs text-pretty text-muted">
      Based on work by{' '}
      <a href={sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-words text-muted underline-offset-2 hover:underline focus-visible:underline">
        {author}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      , {licence ?? 'used with permission'}. Changed by the Job Gateway team.
    </p>
  );
}
