'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { EmailInbox } from '@/schemas/gateway.schema';
import { mailServerFor } from '@/shared/mail-servers';
import { editEmailInboxFormSchema, type EditEmailInboxFormInput } from '@/schemas/email-inbox.schema';
import { useSourceActions } from './use-source-actions';
import { MailServerSection } from './mail-server-section';

type Status = { ok: boolean; message: string } | null;

/** The saved server is the one the gateway knows for the address (then its fields start closed). */
const usesKnownServer = (inbox: EmailInbox): boolean => {
  const known = mailServerFor(inbox.address);
  return known !== null && known.host === inbox.host && known.port === inbox.port;
};

/** customServer here means "send host and port": only when the fields are open or a switch back is pending. */
const valuesOf = (inbox: EmailInbox): EditEmailInboxFormInput => ({
  password: '',
  senders: inbox.senders.join('\n'),
  customServer: !usesKnownServer(inbox),
  host: inbox.host,
  port: String(inbox.port),
});

/** A button that waits (aria-disabled) looks like a disabled one. */
const WAITING = 'aria-disabled:cursor-progress aria-disabled:opacity-60';

/**
 * The inbox's senders, server and password in a dialog (Esc, a click outside and Close all close it;
 * the page behind is locked). Every opening starts from the saved values, so nothing typed and then
 * abandoned comes back. The saved password is never shown: typing a new one replaces it.
 * fixSignIn: its button is "Fix sign-in", for an inbox that fails, and the cursor starts in the password field.
 */
export function EditInboxDetails({ inbox, onSaved, fixSignIn = false }: { inbox: EmailInbox; onSaved: (status: Status) => void; fixSignIn?: boolean }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const { updateEmailInbox } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    clearErrors,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<EditEmailInboxFormInput>({ resolver: zodResolver(editEmailInboxFormSchema), defaultValues: valuesOf(inbox) });
  const idPrefix = `inbox-${inbox.id}`;
  const known = mailServerFor(inbox.address);
  const [serverOpen, setServerOpen] = useState(!usesKnownServer(inbox));
  // A ref, not state: it only says "move the cursor once the fields have rendered".
  const focusServer = useRef(false);
  useEffect(() => {
    if (focusServer.current && serverOpen) {
      focusServer.current = false;
      setFocus('host');
    }
  }, [serverOpen, setFocus]);

  const openServer = () => {
    setValue('customServer', true);
    setServerOpen(true);
    focusServer.current = true;
  };
  // Back to the known server: send it only if the saved one is different, so a plain close changes nothing.
  const closeServer = () => {
    if (!known) return;
    setValue('host', known.host);
    setValue('port', String(known.port));
    setValue('customServer', !usesKnownServer(inbox));
    clearErrors(['host', 'port']);
    setServerOpen(false);
  };

  const onSubmit = handleSubmit((values) => {
    setStatus(null);
    startTransition(async () => {
      const result = await updateEmailInbox(inbox.id, values);
      if (result.ok) {
        onSaved(result);
        setOpen(false);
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

  const openWith = (next: boolean) => {
    // Not while a save is on its way: its finish would close a dialog opened again meanwhile. The
    // buttons stay enabled (aria-disabled) so focus can still go back to them when the dialog closes.
    if (next && pending) return;
    if (next) {
      reset(valuesOf(inbox));
      setServerOpen(!usesKnownServer(inbox));
      setStatus(null);
    }
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={openWith}>
      {/*
        While a save is on its way the button does not open the dialog (the save's finish would close a dialog
        opened again meanwhile), but it stays focusable (aria-disabled, not disabled), so closing the dialog
        can still put the focus back on it.
      */}
      <DialogTrigger asChild>
        {fixSignIn ? (
          <Button type="button" size="sm" aria-label={`Fix sign-in for ${inbox.address}`} aria-disabled={pending || undefined} className={WAITING}>
            Fix sign-in
          </Button>
        ) : (
          <Button type="button" variant="text" size="text" aria-label={`Change password or alert senders for ${inbox.address}`} aria-disabled={pending || undefined} className={`min-h-9 text-[0.8125rem] ${WAITING}`}>
            Change password or alert senders
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        aria-describedby={`${idPrefix}-about`}
        className="w-[min(32rem,94vw)]"
        onOpenAutoFocus={(event) => {
          if (!fixSignIn) return;
          event.preventDefault();
          setFocus('password');
        }}
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
          <DialogTitle className="min-w-0 [overflow-wrap:anywhere]">{fixSignIn ? 'Fix sign-in for' : 'Password and alert senders for'} {inbox.address}</DialogTitle>
          <DialogClose asChild>
            <Button size="icon" className="ml-auto" aria-label="Close">
              <X aria-hidden className="size-4" strokeWidth={1.75} />
            </Button>
          </DialogClose>
        </div>
        <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex max-h-[calc(92dvh-3rem)] flex-col gap-3 overflow-auto overscroll-contain p-3">
          <p id={`${idPrefix}-about`} className="text-xs text-muted">
            To use a different email address, remove this inbox and add the other one.
          </p>
          <FormField id={`${idPrefix}-senders`} label="Who sends your job alerts?" hint="One email address per line. To find new jobs, only emails from these addresses are read." error={errors.senders?.message}>
            {(control) => <Textarea {...control} rows={5} spellCheck={false} className="resize-y" {...register('senders')} />}
          </FormField>
          <FormField id={`${idPrefix}-password`} label="New app password (optional)" hint="Leave empty to keep the saved one." error={errors.password?.message}>
            {(control) => <Input {...control} type="password" autoComplete="new-password" spellCheck={false} {...register('password')} />}
          </FormField>
          <MailServerSection
            known={known}
            addressReady
            open={serverOpen}
            onOpen={openServer}
            onClose={closeServer}
            fields={
              <div className="grid grid-cols-[1fr_6rem] gap-2">
                <FormField id={`${idPrefix}-host`} label="Mail server (IMAP)" error={errors.host?.message}>
                  {(field) => <Input {...field} autoComplete="off" spellCheck={false} {...register('host')} />}
                </FormField>
                <FormField id={`${idPrefix}-port`} label="Port" error={errors.port?.message}>
                  {(field) => <Input {...field} inputMode="numeric" autoComplete="off" className="num" {...register('port')} />}
                </FormField>
              </div>
            }
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? 'Saving…' : 'Save'}
            </Button>
            <p role="status" className={`text-xs ${status && !status.ok ? 'text-red' : 'text-muted'}`}>
              {status?.message}
            </p>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
