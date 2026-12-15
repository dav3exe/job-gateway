import type { Metadata } from 'next';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { authMode } from '@/lib/env';
import { currentSubject } from '@/lib/session';
import { SIGN_IN_ERRORS, signInErrorSchema } from '@/schemas/account.schema';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in · Job gateway' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  // Already signed in: go to Home. The same check as every page's requireSession, so the two never send a
  // visitor back and forth.
  if (await currentSubject()) redirect('/');
  const accounts = authMode() === 'accounts';
  const error = signInErrorSchema.safeParse((await searchParams).error);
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
            {accounts ? (
              <>
                <p className="text-sm text-muted">Sign in to see the jobs your gateway found. Your chats and jobs stay on your computer.</p>
                {error.success ? (
                  <p role="alert" className="text-sm text-red">
                    {SIGN_IN_ERRORS[error.data]}
                  </p>
                ) : null}
                <Button asChild variant="primary" className="w-full">
                  {/* A full page load, not a client navigation: the route answers with a redirect to Google. */}
                  <a href="/api/auth/google/start">Continue with Google</a>
                </Button>
                <p className="text-xs text-muted">Google only tells this dashboard your email address.</p>
              </>
            ) : (
              <>
                <p className="text-sm text-muted">Local dashboard for your WhatsApp job posts. Only this computer can open it.</p>
                <LoginForm />
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
