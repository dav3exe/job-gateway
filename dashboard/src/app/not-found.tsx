import type { Metadata } from 'next';
import Link from 'next/link';
import { AppFrame } from '@/components/app-frame';
import { MissingAddress } from '@/components/missing-address';
import { PublicHeader } from '@/components/public-header';
import { Button } from '@/components/ui/button';
import { currentSubject } from '@/lib/session';

export const metadata: Metadata = { title: 'Page not found · Job gateway' };

/**
 * Any address that does not exist, answered with a 404. Signed in, it keeps the top bar, so every page is one press
 * away. It is also what the admin area shows to anyone who is not an admin (requireAdmin), so it never says why.
 */
export default async function NotFound() {
  const subject = await currentSubject();
  if (subject) {
    return (
      <AppFrame subject={subject}>
        <Missing />
      </AppFrame>
    );
  }
  return (
    <div className="min-h-dvh bg-page">
      <PublicHeader signIn="/login" />
      <main id="main" className="p-3 pb-16">
        <Missing />
      </main>
    </div>
  );
}

function Missing() {
  return (
    <section aria-labelledby="not-found-heading" className="page-shell flex flex-col items-center text-center">
      <RobotNotFound />
      <h1 id="not-found-heading" className="mt-3 text-[1.75rem] leading-[1.15] font-bold tracking-[-0.02em] sm:text-[2.125rem]">
        This page doesn&rsquo;t exist
      </h1>
      <p className="-mt-1.5 max-w-[46ch] text-base text-muted text-pretty">
        We looked for <MissingAddress /> and found nothing. Check the address for a typing mistake.
      </p>
      <Button asChild variant="primary">
        <Link href="/">Go to Home</Link>
      </Button>
    </section>
  );
}

/** 404 with the Job Gateway robot as its 0. Decoration: the heading says the same in words. */
function RobotNotFound() {
  return (
    <svg viewBox="0 0 520 282" aria-hidden className="mt-4 h-auto w-full max-w-[27rem] sm:mt-8">
      <g className="fill-ink font-bold" fontSize="232" textAnchor="middle">
        <text x="86" y="176">
          4
        </text>
        <text x="440" y="176">
          4
        </text>
      </g>
      <clipPath id="robot-tie">
        <path d="M254 194h18c2 24 8 46 17 68l-17 18-22-17c-1-23 1-46 4-69z" />
      </clipPath>
      <g fill="#cf1420">
        <path d="M249 174h28l-5 19h-18z" />
        <path d="M254 194h18c2 24 8 46 17 68l-17 18-22-17c-1-23 1-46 4-69z" />
      </g>
      <path d="M244 218l38-24M244 238l46-27M244 258l52-29" stroke="#a30d17" strokeWidth="7" clipPath="url(#robot-tie)" />
      <g className="fill-ink">
        <rect x="169" y="67" width="14" height="46" rx="5" />
        <rect x="343" y="67" width="14" height="46" rx="5" />
        <rect x="185" y="12" width="156" height="164" rx="36" />
      </g>
      <g className="robot-eyes fill-white">
        <rect x="246" y="66" width="15" height="50" rx="3" />
        <rect x="300" y="66" width="15" height="50" rx="3" />
      </g>
    </svg>
  );
}
