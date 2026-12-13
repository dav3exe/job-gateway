'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { jobSiteFormSchema, type JobSiteFormInput } from '@/schemas/job-site.schema';
import { useSourceActions } from './use-source-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const EMPTY: JobSiteFormInput = { url: '', searchFor: '' };

/** Paste a job site and say what to look for there; the agent picks it up on its next search. */
export function JobSiteForm() {
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const { addJobSite } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<JobSiteFormInput>({ resolver: zodResolver(jobSiteFormSchema), defaultValues: EMPTY });

  const onSubmit = handleSubmit((values) => {
    setStatus(null);
    startTransition(async () => {
      const result = await addJobSite(values);
      if (result.ok) {
        reset(EMPTY);
        setStatus(result);
        return;
      }
      if (result.field) {
        setError(result.field, { message: result.message });
        setFocus(result.field);
      } else {
        setStatus(result);
      }
    });
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-3 p-3">
      <FormField id="site-url" label="Site address" hint="A job board or a search page, like indeed.com/jobs?q=backend." error={errors.url?.message}>
        {(control) => <Input {...control} type="url" inputMode="url" autoComplete="url" spellCheck={false} {...register('url')} />}
      </FormField>
      <FormField id="site-search-for" label="What to look for there (optional)" hint="Roles, location, remote or not. The agent reads this." error={errors.searchFor?.message}>
        {(control) => <Textarea {...control} rows={3} className="resize-y" {...register('searchFor')} />}
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
          {pending ? 'Adding…' : 'Add site'}
        </Button>
        <p role="status" className={`text-xs ${status && !status.ok ? 'text-red' : 'text-muted'}`}>
          {status?.message}
        </p>
      </div>
    </form>
  );
}
