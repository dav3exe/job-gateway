'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { signInSchema, signUpSchema, type SignInInput, type SignInValues } from '@/schemas/account.schema';
import { signInWithEmail, signUpWithEmail } from './actions';

const MODES = {
  signin: {
    schema: signInSchema,
    action: signInWithEmail,
    submit: 'Sign in',
    busy: 'Signing in…',
    autoComplete: 'current-password',
    passwordHint: null,
    other: { text: 'New here?', link: 'Create an account', href: '/signup' },
  },
  signup: {
    schema: signUpSchema,
    action: signUpWithEmail,
    submit: 'Create account',
    busy: 'Creating your account…',
    autoComplete: 'new-password',
    passwordHint: 'At least 10 characters.',
    other: { text: 'Have an account?', link: 'Sign in', href: '/login' },
  },
} as const;

/** Email and password, for signing in or creating an account (AUTH_MODE=accounts). Both have the same fields. */
export function EmailForm({ mode }: { mode: keyof typeof MODES }) {
  const config = MODES[mode];
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<SignInInput, unknown, SignInValues>({ resolver: zodResolver(config.schema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await config.action(values);
      if (result && !result.ok) {
        setFormError(result.message);
        setFocus('password');
      }
    });
  });

  const emailError = errors.email?.message;
  const passwordError = errors.password?.message;

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email" className="text-sm">
          Email
        </Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? 'email-error' : undefined}
          {...register('email')}
        />
        {emailError ? (
          <p id="email-error" className="text-sm text-red">
            {emailError}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password" className="text-sm">
          Password
        </Label>
        <Input
          id="password"
          type="password"
          autoComplete={config.autoComplete}
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={[config.passwordHint ? 'password-hint' : '', passwordError ? 'password-error' : ''].filter(Boolean).join(' ') || undefined}
          {...register('password')}
        />
        {config.passwordHint ? (
          <p id="password-hint" className="text-xs text-muted">
            {config.passwordHint}
          </p>
        ) : null}
        {passwordError ? (
          <p id="password-error" className="text-sm text-red">
            {passwordError}
          </p>
        ) : null}
      </div>
      <p role="alert" className="min-h-5 text-sm text-red">
        {formError}
      </p>
      <Button type="submit" variant="primary" className="w-full" disabled={pending} aria-busy={pending}>
        {pending ? config.busy : config.submit}
      </Button>
      <p className="text-sm text-muted">
        {config.other.text}{' '}
        <Link href={config.other.href} className="font-bold text-ink underline underline-offset-2">
          {config.other.link}
        </Link>
      </p>
    </form>
  );
}
