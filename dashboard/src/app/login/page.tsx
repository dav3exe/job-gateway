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

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[]; next?: string | string[] }> }) {
  // Already signed in: go to Home. The same check as every page's requireSession, so the two never send a
  // visitor back and forth.
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await currentSubject()) redirect(next ?? '/');
  const error = signInErrorSchema.safeParse(params.error);
  // Accounts (hosted): install and connect first, sign in after (start-view.tsx). The session check on every
  // page and API route is unchanged.
  if (authMode() === 'accounts') return <StartView error={error.success ? SIGN_IN_ERRORS[error.data] : null} next={next} />;
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        {/* The product name is the heading below, so the logo is decoration to screen readers. */}
        <Image src="/logo.png" alt="" width={80} height={80} priority className="size-20 rounded-2xl" />
        <section className="module w-full" aria-labelledby="login-heading">
          <h1 id="login-heading" className="module-head">
            Job gateway
          </h1>
          <div className="flex flex-col gap-4 p-4">
            <p className="text-sm text-muted">The dashboard for the jobs your gateway collects. Only this computer can open it.</p>
            <LoginForm />
          </div>
        </section>
      </div>
    </main>
  );
}
