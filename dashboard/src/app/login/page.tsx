import type { Metadata } from 'next';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in · Job gateway' };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4">
      <section className="module w-full max-w-sm" aria-labelledby="login-heading">
        <h1 id="login-heading" className="module-head">
          Job gateway
        </h1>
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm text-muted">Local dashboard for your WhatsApp job posts. Only this computer can open it.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}
