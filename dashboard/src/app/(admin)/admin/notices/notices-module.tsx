'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState, useTransition, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { EMPTY_NOTICE, NOTICE_LENGTH_LABEL, NOTICE_LENGTHS, noticeFormSchema, type NoticeForm } from '@/schemas/notice.schema';
import type { NoticeItem } from '@/services/notice.service';
import { postNoticeAction, withdrawNoticeAction } from './actions';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The admin page's Notices tool (A2): write one to every connected agent, see what is out, withdraw one. */
export function NoticesModule({ live, ended, children }: { live: NoticeItem[]; ended: NoticeItem[]; children: ReactNode }) {
  const [writing, setWriting] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <Module id="notices" title="Notices" aside={live.length > 0 ? `${String(live.length)} live` : undefined}>
      <p className="p-4 text-[0.8125rem] text-pretty">A short message from the team, such as a new tool or a security warning. You can withdraw it later.</p>
      <div className="border-t border-line-soft px-4 py-3 text-[0.8125rem]">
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
            <p role="status" className="min-w-0 text-pretty empty:hidden">
              {sent ? 'Sent. It reaches agents within about an hour.' : live.length === 0 ? 'Nothing is out right now.' : null}
            </p>
            <Button type="button" size="sm" onClick={() => setWriting(true)}>
              Write a notice
            </Button>
          </div>
        )}
      </div>
      {live.length > 0 ? <NoticeList title="Agents see these" items={live} canWithdraw /> : null}
      {ended.length > 0 ? <NoticeList title="Ended" items={ended} /> : null}
      <h3 className="border-t border-line-soft bg-paper px-4 py-2 text-xs font-bold text-muted">How it works</h3>
      {children}
    </Module>
  );
}

function NoticeList({ title, items, canWithdraw = false }: { title: string; items: NoticeItem[]; canWithdraw?: boolean }) {
  return (
    <section aria-label={title}>
      <h3 className="border-t border-line-soft bg-paper px-4 py-2 text-xs font-bold text-muted">{title}</h3>
      <ul>
        {items.map((item) => (
          <NoticeRow key={item.id} item={item} canWithdraw={canWithdraw} />
        ))}
      </ul>
    </section>
  );
}

function NoticeRow({ item, canWithdraw }: { item: NoticeItem; canWithdraw: boolean }) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const withdraw = () =>
    startTransition(async () => {
      const result = await withdrawNoticeAction(item.id);
      setProblem(result.ok ? null : result.message);
    });
  const until = item.withdrawnAt ? `Withdrawn ${day(item.withdrawnAt)}.` : item.expiresAt ? `${canWithdraw ? 'Until' : 'Ended'} ${day(item.expiresAt)}.` : null;
  return (
    <li className="flex flex-col items-start gap-2 border-t border-line-soft px-4 py-3 text-[0.8125rem]">
      <div className="w-full">
        <p className="font-bold break-words">{item.title}</p>
        {canWithdraw ? <p className="max-w-[70ch] text-pretty break-words whitespace-pre-line">{item.body}</p> : null}
        <p className="num mt-1 text-xs text-muted">
          Sent <TimeAgo iso={item.postedAt} />. {until}
        </p>
      </div>
      {canWithdraw ? (
        <Button type="button" size="sm" aria-label={`Withdraw: ${item.title}`} disabled={pending} aria-busy={pending} onClick={withdraw}>
          Withdraw
        </Button>
      ) : null}
      <p role="alert" className="text-pretty text-red empty:hidden">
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
      <FormField id="notice-body" label="What should they know?" hint="Plain text. Owners read it too." error={errors.body?.message}>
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
