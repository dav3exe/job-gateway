'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { useAccountClient, useDataSource, usePaired } from '@/components/data-source';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { forgetThisBrowser } from '@/hooks/use-push';
import { clearAllPairings } from '@/lib/gateway-pairing';
import { deleteAccount, readAccount, signOutEverywhere } from '@/lib/hosted-client';
import { accountKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { deleteAccountSchema } from '@/schemas/account.schema';

/**
 * The last thing on the Gateway page, for every account with or without a gateway: who is signed in, and a quiet way
 * to delete the account. It sits outside GatewayGate, which swaps the page itself for others.
 */
export function AccountSection() {
  const onGatewayPage = usePathname() === '/gateway';
  const source = useDataSource();
  const paired = usePaired();
  const account = useQuery({ queryKey: accountKeys.me(), queryFn: readAccount, enabled: onGatewayPage }, useAccountClient());
  if (!onGatewayPage || source === 'unknown' || !account.data) return null;
  // Lined up with the page above it: only the connect page is narrow.
  const narrow = source === 'hosted' || source === 'connect' || (source === 'copy' && !paired);
  return (
    <section aria-labelledby="account-heading" className={cn('page-shell', narrow && 'is-narrow')}>
      <div className="flex flex-wrap items-center gap-x-4 border-t border-line pt-3 text-xs text-muted max-sm:mt-4">
        <h2 id="account-heading" className="font-medium">
          Your account
        </h2>
        <p className="min-w-0 [overflow-wrap:anywhere]">{account.data.email}</p>
        <SignOutEverywhere />
        <DeleteAccount />
      </div>
    </section>
  );
}

function SignOutEverywhere() {
  const aboutId = useId();
  const [open, setOpen] = useState(false);
  const signOut = useMutation({
    mutationFn: async () => {
      await signOutEverywhere();
      // The same clean-up as signing out in this browser.
      await forgetThisBrowser().catch(() => undefined);
      clearAllPairings();
      // A full page load, so nothing this account loaded stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login?signedout=all');
    },
  });
  // Still busy after it worked, until the start page replaces this one.
  const busy = signOut.isPending || signOut.isSuccess;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        signOut.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="text" size="text" className="min-h-10 font-normal text-muted hover:text-ink">
          Sign out of all devices…
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={aboutId} className="w-[min(30rem,94vw)] overflow-auto">
        <div className="flex flex-col gap-4 p-5 text-[0.9375rem]">
          <DialogTitle className="text-lg">Sign out of all devices?</DialogTitle>
          <div id={aboutId} className="flex flex-col gap-3">
            <p>
              This signs you out of Job Gateway in every browser, this one too. Use it if you signed in on a computer you no longer use, or if you think someone else can get
              into your account.
            </p>
            <p className="text-[0.8125rem] text-muted">Nothing is deleted. Your jobs, settings and the app on your computer stay as they are.</p>
          </div>
          <p role="alert" className="text-[0.8125rem] text-red empty:hidden">
            {signOut.error?.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" disabled={busy} aria-busy={busy} onClick={() => signOut.mutate()}>
              {busy ? 'Signing out…' : 'Sign out of all devices'}
            </Button>
            <DialogClose asChild>
              <Button type="button" disabled={busy}>
                Stay signed in
              </Button>
            </DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DeleteAccount() {
  const fieldId = useId();
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const confirmed = deleteAccountSchema.safeParse({ confirm: typed.trim() });
  const remove = useMutation({
    mutationFn: async () => {
      await deleteAccount();
      // The same clean-up as signing out, only once the account is really gone.
      await forgetThisBrowser().catch(() => undefined);
      clearAllPairings();
      // A full page load, so nothing this account loaded stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login?deleted=1');
    },
  });
  // Still busy after it worked, until the start page replaces this one.
  const busy = remove.isPending || remove.isSuccess;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        setTyped('');
        remove.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="text" size="text" className="min-h-10 font-normal text-muted hover:text-ink">
          Delete my account…
        </Button>
      </DialogTrigger>
      <DialogContent
        ref={content}
        aria-describedby={`${fieldId}-about`}
        className="w-[min(30rem,94vw)] overflow-auto"
        onOpenAutoFocus={(event) => {
          // Not the field: on a phone the keyboard would cover what is about to be deleted.
          event.preventDefault();
          content.current?.focus();
        }}
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmed.success && !busy) remove.mutate();
          }}
          className="flex flex-col gap-4 p-5 text-[0.9375rem]"
        >
          <DialogTitle className="text-lg">Delete your account?</DialogTitle>
          <div id={`${fieldId}-about`} className="flex flex-col gap-3">
            <p>This can&rsquo;t be undone. We delete everything the website keeps for you:</p>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              <li>your email address and sign-in</li>
              <li>your job websites, and the jobs, drafts, answers and forms from them</li>
              <li>your instructions, agent key and notification settings</li>
            </ul>
            <p className="text-[0.8125rem] text-muted">
              The Job Gateway app on your computer keeps its own jobs and messages. To delete those too, open the app and choose Delete all data. If you keep the app, your agent there stops
              working until you sign up again.
            </p>
          </div>
          <FormField id={fieldId} label="Type DELETE to confirm">
            {(control) => <Input {...control} value={typed} onChange={(event) => setTyped(event.target.value)} readOnly={busy} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
          </FormField>
          <p role="alert" className="text-[0.8125rem] text-red empty:hidden">
            {remove.error?.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={!confirmed.success || busy} aria-busy={busy} className={busy ? undefined : 'disabled:cursor-not-allowed'}>
              {busy ? 'Deleting…' : 'Delete my account'}
            </Button>
            <DialogClose asChild>
              <Button type="button" disabled={busy}>
                Keep my account
              </Button>
            </DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
