'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState, useTransition } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useProfileActions } from '@/hooks/use-profile-actions';
import { contactChanges, contactValues } from '@/lib/profile';
import { cn } from '@/lib/utils';
import { contactFormSchema, type ContactFormInput, type ProfileData } from '@/schemas/profile.schema';

/** The simple fields, in order. The two with a hint take the full width. */
const FIELDS = [
  { name: 'callName', label: 'What should we call you?', hint: 'We use this to greet you on your Home page.', type: 'text', autoComplete: 'nickname' },
  { name: 'fullName', label: 'Full name', hint: 'As it should appear on applications.', type: 'text', autoComplete: 'name' },
  { name: 'email', label: 'Email', hint: null, type: 'email', autoComplete: 'email' },
  { name: 'phone', label: 'Phone', hint: null, type: 'tel', autoComplete: 'tel' },
  { name: 'location', label: 'Where you live', hint: null, type: 'text', autoComplete: 'off' },
  { name: 'linkedin', label: 'LinkedIn', hint: null, type: 'text', autoComplete: 'off' },
  { name: 'website', label: 'Website', hint: null, type: 'text', autoComplete: 'off' },
] as const;

export function ContactDetails({ profile, startEditing, className }: { profile: ProfileData; startEditing: boolean; className?: string }) {
  const [editing, setEditing] = useState(startEditing);
  const { callName, ...values } = contactValues(profile);
  const rows = [
    ['We call you', callName],
    ['Full name', values.fullName],
    ['Email', values.email],
    ['Phone', values.phone],
    ['Where you live', values.location],
    ['LinkedIn', values.linkedin],
    ['Website', values.website],
    ...values.links.map((link) => [link.label, link.url] as const),
  ] as const;
  return (
    <Module
      id="contact"
      title="Contact details"
      className={className ?? ''}
      aside={
        editing ? null : (
          <Button type="button" size="sm" className="text-ink" aria-label="Edit contact details" onClick={() => { setEditing(true); }}>
            Edit
          </Button>
        )
      }
    >
      {editing ? (
        <ContactForm profile={profile} onDone={() => { setEditing(false); }} />
      ) : (
        <dl className="px-4 py-2">
          {rows.map(([label, value], index) => (
            <div key={`${label}-${String(index)}`} className="grid gap-x-3 py-1 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
              <dt className="text-[0.8125rem] leading-5.5 text-muted">{label}</dt>
              <dd className={cn('text-sm [overflow-wrap:anywhere]', !value && 'text-muted')}>{value || 'Not added'}</dd>
            </div>
          ))}
        </dl>
      )}
    </Module>
  );
}

function ContactForm({ profile, onDone }: { profile: ProfileData; onDone: () => void }) {
  const { save } = useProfileActions();
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ContactFormInput>({ resolver: zodResolver(contactFormSchema), defaultValues: contactValues(profile) });
  const links = useFieldArray({ control, name: 'links' });

  const onSubmit = handleSubmit((values) => {
    setFailed(null);
    startTransition(async () => {
      const result = await save(contactChanges(values));
      if (result.ok) onDone();
      else setFailed(result.message);
    });
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="@container px-4 py-3.5">
      <div className="grid gap-3 @md:grid-cols-2">
        {FIELDS.map((field) => (
          <FormField key={field.name} id={`profile-${field.name}`} label={field.label} hint={field.hint ?? undefined} error={errors[field.name]?.message} className={field.hint ? '@md:col-span-2' : ''}>
            {(props) => <Input {...props} type={field.type} autoComplete={field.autoComplete} spellCheck={false} {...register(field.name)} />}
          </FormField>
        ))}
        {links.fields.map((link, index) => (
          <div key={link.id} className="grid items-start gap-3 @md:col-span-2 @md:grid-cols-[1fr_1.6fr_auto]">
            <FormField id={`profile-link-${String(index)}-label`} label="What is this link?" error={errors.links?.[index]?.label?.message}>
              {(props) => <Input {...props} placeholder="For example: Portfolio" {...register(`links.${index}.label`)} />}
            </FormField>
            <FormField id={`profile-link-${String(index)}-url`} label="Link" error={errors.links?.[index]?.url?.message}>
              {(props) => <Input {...props} inputMode="url" autoComplete="off" spellCheck={false} {...register(`links.${index}.url`)} />}
            </FormField>
            <Button type="button" variant="text" size="text" className="min-h-9 justify-self-start text-[0.8125rem] @md:mt-6" aria-label={`Remove link ${String(index + 1)}`} onClick={() => { links.remove(index); }}>
              Remove
            </Button>
          </div>
        ))}
      </div>
      {failed ? <p role="alert" className="mt-3 text-[0.8125rem] text-red-deep">{failed}</p> : null}
      <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
        <Button type="submit" aria-pressed disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
        {links.fields.length < 8 ? (
          <Button type="button" variant="text" size="text" className="ml-2 min-h-9 text-[0.8125rem]" onClick={() => { links.append({ label: '', url: '' }); }}>
            Add another link
          </Button>
        ) : null}
      </div>
    </form>
  );
}
