'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Share } from 'lucide-react';
import { useId, useState } from 'react';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { usePush, useInstallPrompt, type PushState } from '@/hooks/use-push';
import { readNotifications, sendTestNotification, setEmailNotifications } from '@/lib/hosted-client';
import { accountKeys } from '@/lib/query-keys';
import type { NotificationSettings } from '@/schemas/notifications.schema';

/**
 * How the owner hears about their work (docs/plans/mobile.md, M1-5): email first, on unless turned off, and
 * notifications on this phone or computer. Website drafts and jobs only: chats and emails stay on the gateway.
 */
export function NotificationsModule() {
  const settings = useQuery({ queryKey: accountKeys.notifications(), queryFn: readNotifications });
  if (!settings.data) {
    return (
      <Module id="notifications" title="Notifications" className="scroll-mt-2">
        {settings.isPending ? (
          <p className="px-5 py-4 text-[0.8125rem] text-muted">Loading…</p>
        ) : (
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem] text-muted">
            <p>Your notification settings could not be loaded.</p>
            <RetryButton onRetry={() => settings.refetch()} />
          </div>
        )}
      </Module>
    );
  }
  return (
    <div id="notifications" className="grid scroll-mt-2 grid-cols-1 items-start gap-4 sm:gap-5 lg:grid-cols-2">
      <Module title="Email">
        <EmailSettings settings={settings.data} />
        <TestSend settings={settings.data} />
      </Module>
      <Module title="This phone or computer">
        <ThisDevice publicKey={settings.data.push.publicKey} />
      </Module>
    </div>
  );
}

function EmailSettings({ settings }: { settings: NotificationSettings }) {
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: setEmailNotifications,
    onSuccess: (next) => client.setQueryData(accountKeys.notifications(), next),
  });
  if (!settings.email.available) return <p className="px-5 py-4 text-[0.8125rem] text-muted">This site can&apos;t send emails yet.</p>;
  const rows = [
    { key: 'drafts' as const, label: 'A draft is waiting for my approval', on: settings.email.drafts },
    { key: 'daily' as const, label: 'A daily summary of new jobs', on: settings.email.daily },
    { key: 'news' as const, label: 'News, such as a new version of the desktop app', on: settings.email.news },
  ];
  return (
    <fieldset className="text-[0.8125rem]">
      <legend className="float-left w-full px-5 pt-3.5 pb-3 text-muted">
        We send these to <span className="break-all">{settings.email.address}</span>.
      </legend>
      {rows.map((row) => (
        <SwitchRow
          key={row.key}
          label={row.label}
          checked={change.isPending && change.variables[row.key] !== undefined ? Boolean(change.variables[row.key]) : row.on}
          disabled={change.isPending}
          onChange={(on) => change.mutate({ [row.key]: on })}
        />
      ))}
      {change.isError ? (
        <p role="alert" className="px-5 pb-3 text-red">
          {change.error.message}
        </p>
      ) : null}
    </fieldset>
  );
}

function SwitchRow({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="clear-both flex items-center gap-4 border-t border-line-soft px-5 py-3">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        {label}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} aria-busy={disabled} onCheckedChange={onChange} />
    </div>
  );
}

const DEVICE_WORDS: Record<Exclude<PushState, 'checking' | 'needs-home-screen'>, string> = {
  on: 'On for this device.',
  off: 'Get a notification here when a draft is waiting, even with this page closed.',
  blocked: 'Blocked in this browser. To allow them, open the site settings for this page in your browser and allow notifications.',
  unsupported: 'This browser cannot show notifications from websites. Email still reaches you.',
};

function ThisDevice({ publicKey }: { publicKey: string | null }) {
  const client = useQueryClient();
  const push = usePush(publicKey);
  const installer = useInstallPrompt();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await client.invalidateQueries({ queryKey: accountKeys.notifications() });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 px-5 py-4 text-[0.8125rem]">
      {publicKey === null ? (
        <p className="text-muted">Not set up on this site yet. Email still reaches you.</p>
      ) : push.state === 'checking' ? (
        <p className="text-muted">Checking…</p>
      ) : push.state === 'needs-home-screen' ? (
        <AddToHomeScreen />
      ) : (
        <>
          <p className={push.state === 'on' || push.state === 'off' ? '' : 'text-muted'}>{DEVICE_WORDS[push.state]}</p>
          {push.state === 'off' ? (
            <div>
              <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void run(push.turnOn)}>
                {busy ? 'Turning on…' : 'Turn on notifications'}
              </Button>
            </div>
          ) : push.state === 'on' ? (
            <div>
              <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void run(push.turnOff)}>
                {busy ? 'Turning off…' : 'Turn off for this device'}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {installer.canInstall ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-muted">Add Job Gateway to your home screen to open it like an app.</p>
          <Button type="button" onClick={() => void installer.install()}>
            Add to home screen
          </Button>
        </div>
      ) : null}
      <p role="alert" className="text-red empty:hidden">
        {error ?? ''}
      </p>
    </div>
  );
}

/** iPhone and iPad: Safari shows notifications only for a site added to the Home Screen and opened from there. */
function AddToHomeScreen() {
  return (
    <div className="flex max-w-[70ch] flex-col gap-2">
      <p>
        <strong>On iPhone, add Job Gateway to your Home Screen to get notifications.</strong> Apple allows them only for sites opened from the Home Screen.
      </p>
      <ol className="list-decimal pl-5">
        <li>
          Tap Share <Share aria-label="(the square with an arrow)" className="inline size-4 align-text-bottom" strokeWidth={1.5} /> in Safari.
        </li>
        <li>Tap Add to Home Screen, then Add.</li>
        <li>Open Job Gateway from your Home Screen, sign in, and come back here to turn notifications on.</li>
      </ol>
    </div>
  );
}

function TestSend({ settings }: { settings: NotificationSettings }) {
  const test = useMutation({ mutationFn: sendTestNotification });
  if (!settings.email.available && settings.push.publicKey === null) return null;
  const sentTo = test.data
    ? [test.data.emailed ? 'your email' : null, test.data.pushed > 0 ? `${String(test.data.pushed)} ${test.data.pushed === 1 ? 'device' : 'devices'}` : null].filter(Boolean).join(' and ')
    : '';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-soft px-5 py-3.5 text-[0.8125rem]">
      <Button type="button" disabled={test.isPending} aria-busy={test.isPending} onClick={() => test.mutate()}>
        {test.isPending ? 'Sending…' : 'Send me a test'}
      </Button>
      <p role="status" className={test.isError ? 'text-red' : 'text-muted'}>
        {test.isError ? test.error.message : test.data ? (sentTo ? `Sent to ${sentTo}.` : 'Nothing was sent: turn on email or notifications first.') : ''}
      </p>
    </div>
  );
}
