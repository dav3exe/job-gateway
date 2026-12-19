import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

/** The way back to the admin page, above a skill page's title. */
export function BackToSkills({ label = 'All skills', href = '/admin' }: { label?: string; href?: string }) {
  return (
    <Link href={href} className="mb-3 inline-flex min-h-8 items-center gap-1.5 text-[0.8125rem] text-ink underline-offset-2 hover:underline">
      <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} />
      {label}
    </Link>
  );
}
