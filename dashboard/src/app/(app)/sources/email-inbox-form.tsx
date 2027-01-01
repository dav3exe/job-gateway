'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { mailServerFor } from '@/shared/mail-servers';
import { addEmailInboxFormSchema, BLANK_SERVER, isEmail, showsServerFields, type AddEmailInboxFormInput } from '@/schemas/email-inbox.schema';
import { useSourceActions } from './use-source-actions';
import { InboxUses } from './inbox-uses';
import { MailServerSection } from './mail-server-section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

/** In the first row: label, hint, box and error each take a row of the parent grid, so the two fields line up. */
const SUBGRID_FIELD = '@md:row-span-4 @md:grid @md:grid-rows-subgrid @md:gap-1';

/**
 * Add one inbox: its address, an app password, what it is for, and for job alerts who sends them. The mail server
 * comes from the address when the gateway knows it (Gmail, Yahoo); otherwise its fields open.
 */
export function EmailInboxForm({ defaultSenders, canCheckReplies, canCheckUnnamed }: { defaultSenders: string[]; canCheckReplies: boolean; canCheckUnnamed: boolean }) {
  // Also given to the fields as defaultValue, so the page arrives with them filled, not only once React runs.
  const empty: AddEmailInboxFormInput = { address: '', password: '', use: { alerts: true, replies: false, ...(canCheckUnnamed ? { unnamed: true } : {}) }, senders: defaultSenders.join('\n'), customServer: false, ...BLANK_SERVER };
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const { addEmailInbox } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    clearErrors,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<AddEmailInboxFormInput>({ resolver: zodResolver(addEmailInboxFormSchema), defaultValues: empty });
  const address = useWatch({ control, name: 'address' });
  const customServer = useWatch({ control, name: 'customServer' });
  const use = useWatch({ control, name: 'use' });
  const addressReady = isEmail(address);
  const known = addressReady ? mailServerFor(address) : null;
  const serverOpen = showsServerFields(address, customServer);
  // Change moves the keyboard to the server field it opened.
  // A ref, not state: it only says "move the cursor once the fields have rendered".
  const focusServer = useRef(false);
  useEffect(() => {
    if (focusServer.current && serverOpen) {
      focusServer.current = false;
      setFocus('host');
    }
  }, [serverOpen, setFocus]);

  const openServer = () => {
    // Start from the server that would be used, so a small change does not mean retyping it.
    setValue('host', known?.host ?? '');
    setValue('port', String(known?.port ?? BLANK_SERVER.port));
    setValue('customServer', true);
    focusServer.current = true;
  };
  const closeServer = () => {
    setValue('customServer', false);
    clearErrors(['host', 'port']);
  };

  const onSubmit = handleSubmit((values) => {
    setStatus(null);
    startTransition(async () => {
      const result = await addEmailInbox(values);
      if (result.ok) {
        reset(empty);
        setStatus(result);
        return;
      }
      if (result.field) {
        setError(result.field, { message: result.message });
        if (result.field !== 'use') setFocus(result.field);
      } else {
        setStatus(result);
      }
    });
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-3 p-3">
      {/*
        Rows, so what sits side by side lines up: who signs in (address, password), what to read (senders,
        full width), where (server, port). Once the panel is 28 rem wide the first row is two columns on a
        subgrid, so both boxes start on one line whatever their hints' length.
      */}
      <div className="grid gap-3 @md:grid-cols-2 @md:grid-rows-[repeat(4,auto)] @md:gap-y-1">
        <FormField id="inbox-address" label="Email address" hint={canCheckReplies ? 'The inbox your job alerts arrive in, or the one you apply for jobs with.' : 'The inbox your job alerts arrive in.'} error={errors.address?.message} className={SUBGRID_FIELD}>
          {(control) => <Input {...control} type="email" inputMode="email" autoComplete="off" spellCheck={false} {...register('address')} />}
        </FormField>
        <FormField
          id="inbox-password"
          label="App password"
          hint={
            <>
              Not your normal password. For Gmail, create one at{' '}
              {/* Red, underlined on hover or keyboard focus, by Tolu's choice (6 Dec 2026): the one red link, listed in DESIGN.md. */}
              <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer noopener" className="text-red underline-offset-2 hover:underline focus-visible:underline">
                myaccount.google.com/apppasswords
              </a>
              .
            </>
          }
          error={errors.password?.message}
          className={SUBGRID_FIELD}
        >
          {/* autoComplete new-password: the browser must not fill in a saved sign-in password here. */ (control) => <Input {...control} type="password" autoComplete="new-password" spellCheck={false} {...register('password')} />}
        </FormField>
      </div>
      {canCheckReplies ? (
        <InboxUses
          id="inbox"
          value={use}
          onChange={(value) => {
            setValue('use', value, { shouldValidate: errors.use !== undefined });
          }}
          canCheckReplies
          error={errors.use?.message ?? errors.use?.root?.message}
        />
      ) : null}
      {use.alerts ? (
        <FormField id="inbox-senders" label="Who sends your job alerts?" hint="One email address per line. To find new jobs, only emails from these addresses are read." error={errors.senders?.message}>
          {(control) => <Textarea {...control} rows={4} spellCheck={false} className="resize-y" defaultValue={empty.senders} {...register('senders')} />}
        </FormField>
      ) : null}
      <MailServerSection
        known={known}
        addressReady={addressReady}
        open={serverOpen}
        onOpen={openServer}
        onClose={closeServer}
        fields={
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <FormField id="inbox-host" label="Mail server (IMAP)" error={errors.host?.message}>
              {(field) => <Input {...field} autoComplete="off" spellCheck={false} placeholder="imap.example.com" {...register('host')} />}
            </FormField>
            <FormField id="inbox-port" label="Port" error={errors.port?.message}>
              {(field) => <Input {...field} inputMode="numeric" autoComplete="off" className="num" {...register('port')} />}
            </FormField>
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? 'Adding…' : 'Add inbox'}
        </Button>
        <p role="status" className={`text-xs ${status && !status.ok ? 'text-red' : 'text-muted'}`}>
          {status?.message}
        </p>
      </div>
    </form>
  );
}
