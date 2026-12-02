'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { loginSchema, type LoginInput } from '@/schemas/login.schema';
import { login } from './actions';

export function LoginForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { password: '' } });

  const onSubmit = handleSubmit(
    (values) => {
      setFormError(null);
      startTransition(async () => {
        const result = await login(values);
        if (result && !result.ok) {
          setFormError(result.message);
          setFocus('password');
        }
      });
    },
    () => {
      setFocus('password');
    },
  );

  const error = errors.password?.message ?? formError;

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-3">
      <label htmlFor="password" className="text-sm font-bold">
        Dashboard password
      </label>
      <input
        id="password"
        type="password"
        autoComplete="current-password"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'password-error' : undefined}
        className="field"
        {...register('password')}
      />
      <p id="password-error" role="alert" className="min-h-5 text-sm text-red">
        {error}
      </p>
      <button type="submit" className="btn btn-primary w-full" disabled={pending} aria-busy={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
