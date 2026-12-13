import type { Metadata } from 'next';
import { authMode } from '@/lib/env';
import { EmailForm } from './email-form';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in · Job gateway' };

export default function LoginPage() {
  const accounts = authMode() === 'accounts';
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4">
      <section className="module w-full max-w-sm" aria-labelledby="login-heading">
        <h1 id="login-heading" className="module-head">
          Job gateway
        </h1>
        <div className="flex flex-col gap-4 p-4">
          {accounts ? (
            <>
              <p className="text-sm text-muted">Sign in to see the jobs your gateway found. Your chats and jobs stay on your computer.</p>
              <EmailForm mode="signin" />
            </>
          ) : (
            <>
              <p className="text-sm text-muted">Local dashboard for your WhatsApp job posts. Only this computer can open it.</p>
              <LoginForm />
            </>
          )}
        </div>
      </section>
    </main>
  );
}
