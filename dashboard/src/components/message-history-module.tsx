'use client';

import { useId, useState } from 'react';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRetention } from '@/hooks/use-retention';
import { formatFull } from '@/lib/format';

/** The words for each window the gateway offers; any other value (set in .env) reads as plain days. */
const WINDOW_WORDS: Record<number, string> = { 0: 'Never delete', 30: '30 days', 90: '90 days', 182: '6 months', 365: '1 year' };
const windowWords = (days: number) => WINDOW_WORDS[days] ?? `${String(days)} days`;

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/**
 * Message history on the Gateway page: how long the gateway keeps messages before deleting them, chosen here
 * (owner only). A shorter window says what it will delete before it is saved, and saving applies it at once.
 * The last and next clean-up show under it, with Clean now.
 */
export function MessageHistoryModule({ className = '' }: { className?: string }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const { statusQuery, saved, preview, save, cleanNow } = useRetention(chosen);
  const groupId = useId();
  const busy = save.isPending || cleanNow.isPending || saved?.running === true;

  if (statusQuery.isPending) {
    return (
      <Module id="message-history" title="Message history" className={className}>
        <p className="p-4 text-[0.8125rem] text-muted">Loading…</p>
      </Module>
    );
  }
  if (statusQuery.isError) {
    return (
      <Module id="message-history" title="Message history" className={className}>
        <div className="flex flex-wrap items-center gap-2 p-4 text-[0.8125rem]">
          <p className="text-red">Could not read this setting: {statusQuery.error.message}</p>
          <Button size="sm" onClick={() => void statusQuery.refetch()}>
            Try again
          </Button>
        </div>
      </Module>
    );
  }
  if (!saved) {
    return (
      <Module id="message-history" title="Message history" className={className}>
        <p className="max-w-prose p-4 text-[0.8125rem] text-muted">
          Your gateway is too old for this setting. Update the Job Gateway app (or pull the latest code and restart it) to choose how long messages are kept.
        </p>
      </Module>
    );
  }

  const selected = chosen ?? saved.days;
  const changed = selected !== saved.days;
  const offered = saved.choices.includes(saved.days) ? saved.choices : [...saved.choices, saved.days].sort((a, b) => a - b);
  const toDelete = preview?.data && preview.data.messages + preview.data.files > 0 ? preview.data : null;

  const onSave = () => {
    setResult(null);
    save.mutate(selected, {
      onSuccess: (status) => {
        setChosen(null);
        const swept = status.lastSweep && status.days > 0 && toDelete ? ` Deleted ${count(status.lastSweep.messages, 'message', 'messages')} and ${count(status.lastSweep.files, 'file', 'files')}.` : '';
        setResult({ ok: true, text: `Saved: ${status.days === 0 ? 'messages are never deleted' : `messages are kept for ${windowWords(status.days)}`}.${swept}` });
      },
      onError: (error) => setResult({ ok: false, text: `Not saved: ${error.message}` }),
    });
  };
  const onCleanNow = () => {
    setResult(null);
    cleanNow.mutate(undefined, {
      onSuccess: (status) => {
        const last = status.lastSweep;
        setResult({ ok: true, text: last ? `Cleaned: ${count(last.messages, 'message', 'messages')} and ${count(last.files, 'file', 'files')} deleted.` : 'Cleaned.' });
      },
      onError: (error) => setResult({ ok: false, text: `Not cleaned: ${error.message}` }),
    });
  };

  return (
    <Module id="message-history" title="Message history" aside={saved.days === 0 ? 'Never deleted' : `Kept ${windowWords(saved.days)}`} className={className}>
      <div className="flex max-w-prose flex-col gap-3 p-4 text-[0.8125rem]">
        <p className="text-muted">
          Messages and their files older than this are deleted from this computer, about once a day. Chats stay, and so do the posts of jobs you shortlisted, applied to or contacted.
        </p>

        <div className="instructions-row">
          <Label htmlFor={`${groupId}-keep`} className="font-normal text-muted">
            Keep
          </Label>
          <Select
            value={String(selected)}
            disabled={busy}
            onValueChange={(next) => {
              setResult(null);
              setChosen(Number(next) === saved.days ? null : Number(next));
            }}
          >
            <SelectTrigger id={`${groupId}-keep`} className="w-full min-w-0 sm:w-auto sm:min-w-[12rem] sm:justify-self-start">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {offered.map((days) => (
                <SelectItem key={days} value={String(days)}>
                  {windowWords(days)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {saved.source === 'env' && saved.days > 0 ? (
          <p className="text-xs text-muted">Set in the gateway&apos;s .env file (RETENTION_DAYS). A choice saved here replaces it.</p>
        ) : null}

        {changed ? (
          <div className="flex flex-col gap-2">
            <p className={toDelete ? 'font-bold' : 'text-muted'}>
              {selected === 0
                ? 'Nothing will be deleted from now on.'
                : preview?.isPending
                  ? 'Checking what this would delete…'
                  : preview?.isError
                    ? 'Could not check what this would delete. If you save, the setting still applies.'
                    : toDelete
                      ? `Saving deletes ${count(toDelete.messages, 'message', 'messages')} and ${count(toDelete.files, 'file', 'files')} now. They cannot be brought back.`
                      : 'Nothing is old enough to delete yet.'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button onClick={onSave} disabled={busy || preview?.isPending === true} aria-busy={save.isPending}>
                {save.isPending ? (toDelete ? 'Deleting…' : 'Saving…') : toDelete ? 'Delete and save' : 'Save'}
              </Button>
              <Button variant="ghost" onClick={() => setChosen(null)} disabled={save.isPending}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft pt-3">
          <p className="num text-xs text-muted">
            {saved.running
              ? 'Cleaning up now…'
              : saved.days === 0
                ? saved.lastSweep
                  ? `Messages are never deleted. Last cleaned ${formatFull(saved.lastSweep.at)}.`
                  : 'Messages are never deleted.'
                : [
                    saved.lastSweep
                      ? `Last cleaned ${formatFull(saved.lastSweep.at)}: ${count(saved.lastSweep.messages, 'message', 'messages')} and ${count(saved.lastSweep.files, 'file', 'files')} deleted.`
                      : 'Not cleaned yet.',
                    saved.nextSweepAt && saved.lastSweep ? `Next ${formatFull(saved.nextSweepAt)}.` : 'Next within the hour.',
                  ].join(' ')}
          </p>
          {saved.days > 0 && !changed ? (
            <Button size="sm" onClick={onCleanNow} disabled={busy} aria-busy={cleanNow.isPending}>
              {cleanNow.isPending ? 'Cleaning…' : 'Clean now'}
            </Button>
          ) : null}
        </div>
        <p role="status" className={`min-h-4 text-xs ${result && !result.ok ? 'text-red' : 'text-muted'}`}>
          {result?.text}
        </p>
      </div>
    </Module>
  );
}
