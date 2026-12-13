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
import { mailServerFor } from '@/lib/mail-servers';
import { editEmailInboxFormSchema, type EditEmailInboxFormInput } from '@/schemas/email-inbox.schema';
import { useSourceActions } from './use-source-actions';
import { MailServerSection } from './mail-server-section';

type Status = { ok: boolean; message: string } | null;

/** On/off, edit, and remove with a second click to confirm. Jobs found through the inbox are kept. */
export function EmailInboxControls({ inbox }: { inbox: EmailInbox }) {
  const { removeEmailInbox, setEmailInboxEnabled } = useSourceActions();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<Status>(null);

  const run = (action: () => Promise<{ ok: boolean; message: string }>) => {
    startTransition(async () => {
      setResult(await action());
      setConfirming(false);
    });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap gap-1.5" aria-busy={pending}>
        <Button
          type="button"
          variant={inbox.enabled ? 'primary' : 'default'}
          aria-label={inbox.enabled ? `Stop checking ${inbox.address}` : `Check ${inbox.address}`}
          disabled={pending}
          onClick={() => {
            run(() => setEmailInboxEnabled(inbox.id, !inbox.enabled));
          }}
        >
          {inbox.enabled ? 'Stop checking' : 'Check'}
        </Button>
        {/* A failing inbox can usually be fixed with a new app password: the same dialog, at the password. */}
        <EditEmailInbox inbox={inbox} disabled={pending} onSaved={setResult} fixSignIn={inbox.enabled && inbox.lastError !== null} />
        {confirming ? (
          <>
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                run(() => removeEmailInbox(inbox.id));
              }}
            >
              Remove {inbox.address}
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep
            </Button>
          </>
        ) : (
          <Button
            type="button"
            aria-label={`Remove ${inbox.address}`}
            disabled={pending}
            onClick={() => {
              setConfirming(true);
              setResult(null);
            }}
          >
            Remove
          </Button>
        )}
      </div>
      <p role="status" className={`min-h-4 text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
        {pending ? 'Saving…' : result?.message}
      </p>
    </div>
  );
}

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
 * fixSignIn: also a "Fix sign-in" button, which opens the same dialog with the cursor in the password field.
 */
function EditEmailInbox({ inbox, disabled, onSaved, fixSignIn = false }: { inbox: EmailInbox; disabled: boolean; onSaved: (status: Status) => void; fixSignIn?: boolean }) {
  const [open, setOpen] = useState(false);
  /** Opened from Fix sign-in: the dialog puts the cursor in the password field instead of its first control. */
  const atPassword = useRef(false);
  /** Focus goes back to the button that opened the dialog; Radix only knows the Edit trigger. */
  const fixButton = useRef<HTMLButtonElement>(null);
  const openedByFix = useRef(false);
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
        While a save is on its way neither button opens the dialog (the save's finish would close a dialog
        opened again meanwhile), but both stay focusable (aria-disabled, not disabled), so closing the
        dialog can still put the focus back on the button that opened it.
      */}
      {fixSignIn ? (
        <Button
          ref={fixButton}
          type="button"
          aria-label={`Fix sign-in for ${inbox.address}`}
          disabled={disabled}
          aria-disabled={pending || undefined}
          className={WAITING}
          onClick={() => {
            if (pending) return;
            atPassword.current = true;
            openedByFix.current = true;
            openWith(true);
          }}
        >
          Fix sign-in
        </Button>
      ) : null}
      <DialogTrigger asChild>
        <Button type="button" aria-label={`Edit ${inbox.address}`} disabled={disabled} aria-disabled={pending || undefined} className={WAITING}>
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={`${idPrefix}-about`}
        className="w-[min(32rem,94vw)]"
        onOpenAutoFocus={(event) => {
          if (!atPassword.current) return;
          atPassword.current = false;
          event.preventDefault();
          setFocus('password');
        }}
        onCloseAutoFocus={(event) => {
          if (!openedByFix.current) return;
          openedByFix.current = false;
          if (fixButton.current?.isConnected) {
            event.preventDefault();
            fixButton.current.focus();
          }
        }}
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
          <DialogTitle>Edit {inbox.address}</DialogTitle>
          <DialogClose asChild>
            <Button size="icon" className="ml-auto" aria-label="Close">
              <X aria-hidden className="size-4" strokeWidth={1.75} />
            </Button>
          </DialogClose>
        </div>
        <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex max-h-[calc(92dvh-3rem)] flex-col gap-3 overflow-auto overscroll-contain p-3">
          <p id={`${idPrefix}-about`} className="text-xs text-muted">
            To read a different address, remove this inbox and add the other one.
          </p>
          <FormField id={`${idPrefix}-senders`} label="Alert senders to read" hint="One address per line." error={errors.senders?.message}>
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
