import type { ReactNode } from 'react';
import { PublicHeader } from '@/components/public-header';
import { authMode } from '@/lib/env';

/**
 * A page anyone can read before signing in (notes for testers, versions, privacy): the public top bar, then one column of
 * text at a comfortable reading width, centred. Sign in goes to Google on the hosted dashboard and to the sign-in page elsewhere.
 */
export function ReadingPage({ title, intro, current, children }: { title: string; intro: string; current: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <PublicHeader signIn={authMode() === 'accounts' ? '/api/auth/google/start' : '/login'} current={current} />
      <main id="main" className="mx-auto w-full max-w-[76rem] px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
        <article className="reading mx-auto max-w-[80ch]">
          <h1 className="text-[1.75rem] leading-tight font-bold text-balance sm:text-[2.25rem]">{title}</h1>
          <p className="mt-2 text-base text-muted text-pretty">{intro}</p>
          {children}
        </article>
      </main>
    </div>
  );
}
