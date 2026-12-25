import type { Metadata } from 'next';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { authMode } from '@/lib/env';
import { currentSubject } from '@/lib/session';
import { safeNext } from '@/lib/oauth-state';
import { SIGN_IN_ERRORS, signInErrorSchema } from '@/schemas/account.schema';
import { LoginForm } from './login-form';
import { StartView } from './start-view';

export function generateMetadata(): Metadata {
  return { title: authMode() === 'accounts' ? 'Get started · Job gateway' : 'Sign in · Job gateway' };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[]; next?: string | string[]; deleted?: string | string[]; signedout?: string | string[] }> }) {
  // Already signed in: go to Home. The same check as every page's requireSession, so the two never send a
  // visitor back and forth.
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await currentSubject()) redirect(next ?? '/');
  const error = signInErrorSchema.safeParse(params.error);
  // Accounts (hosted): install and connect first, sign in after (start-view.tsx). The session check on every
  // page and API route is unchanged.
  if (authMode() === 'accounts') return <StartView error={error.success ? SIGN_IN_ERRORS[error.data] : null} next={next} deleted={params.deleted === '1'} signedOutEverywhere={params.signedout === 'all'} />;
  return (
    <main className="grid min-h-dvh place-items-center bg-page px-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        {/* The product name is the heading below, so the logo is decoration to screen readers. */}
        <Image src="/logo.png" alt="" width={80} height={80} priority className="size-20 rounded-2xl" />
        <section className="module w-full" aria-labelledby="login-heading">
          <h1 id="login-heading" className="module-head">
            Job Gateway
          </h1>
          <div className="flex flex-col gap-4 p-5">
            <p className="text-sm text-muted">Sign in to see your jobs. Only this computer can open this page.</p>
            <LoginForm />
          </div>
        </section>
      </div>
    </main>
  );
}
