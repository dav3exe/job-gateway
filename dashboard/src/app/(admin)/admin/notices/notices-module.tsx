'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronDown } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { EMPTY_NOTICE, NOTICE_LENGTH_LABEL, NOTICE_LENGTHS, noticeFormSchema, type NoticeForm } from '@/schemas/notice.schema';
import type { NoticeItem } from '@/services/notice.service';
import { postNoticeAction, withdrawNoticeAction } from './actions';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The admin page's Notices tool (A2): write one to every connected agent, see what is out, withdraw one. */
export function NoticesModule({ live, ended }: { live: NoticeItem[]; ended: NoticeItem[] }) {
  const [writing, setWriting] = useState(false);
  const [sent, setSent] = useState(false);
  const status = sent ? 'Sent. Arrives within about an hour.' : live.length === 0 ? 'Nothing out right now.' : null;
  return (
    <Module id="notices" title="Notices" aside={live.length > 0 ? `${String(live.length)} live` : undefined}>
      {live.length > 0 ? (
        <ul>
          {live.map((item) => (
            <LiveNotice key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
      <div className="px-4 py-3 text-[0.8125rem]">
        {writing ? (
          <NoticeFormFields
            onCancel={() => setWriting(false)}
            onSent={() => {
              setWriting(false);
              setSent(true);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p role="status" className="min-w-0 text-pretty text-muted empty:hidden">
              {status}
            </p>
            <Button type="button" size="sm" onClick={() => setWriting(true)}>
              Write a notice
            </Button>
          </div>
        )}
      </div>
      {ended.length > 0 ? (
        <details className="group border-t border-line-soft">
          <summary className={`${SUMMARY} flex items-center gap-1.5 text-muted`}>
            Past notices
            <Chevron />
          </summary>
          <ul className="pb-2 text-[0.8125rem]">
            {ended.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-4 px-4 py-1.5">
                <span className="min-w-0 break-words">{item.title}</span>
                <EndDay item={item} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Module>
  );
}

const SUMMARY =
  'cursor-pointer list-none px-4 py-3 text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden';

function Chevron() {
  return <ChevronDown aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-muted group-open:rotate-180" />;
}

function EndDay({ item }: { item: NoticeItem }) {
  const end = item.withdrawnAt ?? item.expiresAt;
  return end ? <span className="num shrink-0 text-xs text-muted">{day(end)}</span> : null;
}

/** A live notice is its title and last day. Its text is one click away, like a skill's. */
function LiveNotice({ item }: { item: NoticeItem }) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const withdraw = () =>
    startTransition(async () => {
      const result = await withdrawNoticeAction(item.id);
      setProblem(result.ok ? null : result.message);
    });
  return (
    <li className="relative border-b border-line-soft text-[0.8125rem]">
      <details className="group">
        <summary className={`${SUMMARY} pr-32`}>
          <span className="block font-bold break-words">{item.title}</span>
          {/* Beside the short date, so a long title never pushes the arrow onto a line of its own. */}
          <span className="num flex items-center gap-1 text-xs text-muted">
            {item.expiresAt ? `Until ${day(item.expiresAt)}` : 'No end date'}
            <Chevron />
          </span>
        </summary>
        <p className="max-w-[70ch] px-4 pb-3 text-pretty break-words whitespace-pre-line">{item.body}</p>
      </details>
      <Button type="button" size="sm" className="absolute top-3 right-4" aria-label={`Withdraw: ${item.title}`} disabled={pending} aria-busy={pending} onClick={withdraw}>
        Withdraw
      </Button>
      <p role="alert" className="px-4 pb-3 text-pretty text-red empty:hidden">
        {problem}
      </p>
    </li>
  );
}

function NoticeFormFields({ onSent, onCancel }: { onSent: () => void; onCancel: () => void }) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<NoticeForm>({ resolver: zodResolver(noticeFormSchema), defaultValues: EMPTY_NOTICE });
  const send = handleSubmit((values) =>
    startTransition(async () => {
      const result = await postNoticeAction(values);
      if (result.ok) onSent();
      else setProblem(result.message);
    }),
  );
  return (
    <form noValidate aria-label="Write a notice" onSubmit={(event) => void send(event)} className="flex max-w-xl flex-col gap-4 py-1">
      <FormField id="notice-title" label="Title" error={errors.title?.message}>
        {(props) => <Input {...props} autoFocus autoComplete="off" {...register('title')} />}
      </FormField>
      <FormField id="notice-body" label="Message" hint="Agents and their owners see it." error={errors.body?.message}>
        {(props) => <Textarea {...props} rows={5} className="resize-y" {...register('body')} />}
      </FormField>
      <FormField id="notice-length" label="Show it for" error={errors.length?.message}>
        {(props) => (
          <Controller
            control={control}
            name="length"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger {...props} ref={field.ref} onBlur={field.onBlur}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NOTICE_LENGTHS.map((length) => (
                    <SelectItem key={length} value={length}>
                      {NOTICE_LENGTH_LABEL[length]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        )}
      </FormField>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? 'Sending…' : 'Send to every agent'}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <p role="alert" className="w-full text-pretty text-red empty:hidden">
          {problem}
        </p>
      </div>
    </form>
  );
}
