import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

/** The way back to the list, above a skill page's title. */
export function BackToSkills() {
  return (
    <Link href="/admin" className="mb-3 inline-flex min-h-8 items-center gap-1.5 text-[0.8125rem] text-ink underline-offset-2 hover:underline">
      <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} />
      All skills
    </Link>
  );
}
