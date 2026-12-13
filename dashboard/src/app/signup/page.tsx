import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { authMode } from '@/lib/env';
import { EmailForm } from '../login/email-form';

export const metadata: Metadata = { title: 'Create an account · Job gateway' };

/** Only the hosted dashboard (AUTH_MODE=accounts) has accounts to create. */
export default function SignUpPage() {
  if (authMode() !== 'accounts') notFound();
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4">
      <section className="module w-full max-w-sm" aria-labelledby="signup-heading">
        <h1 id="signup-heading" className="module-head">
          Create your account
        </h1>
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm text-muted">
            Your account only remembers which gateways you paired. Your chats and jobs stay on your computer, in the Job Gateway app.
          </p>
          <EmailForm mode="signup" />
        </div>
      </section>
    </main>
  );
}
