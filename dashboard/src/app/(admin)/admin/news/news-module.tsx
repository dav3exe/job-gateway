'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { announcementFormSchema, EMPTY_ANNOUNCEMENT, type AnnouncementForm } from '@/schemas/announcement.schema';
import { sendNewsAction, sendNewsTestAction, type NewsActionResult } from './actions';

export interface NewsProgress {
  headline: string;
  createdAt: string;
  sent: number;
  waiting: number;
}

interface NewsModuleProps {
  latest: NewsProgress | null;
  className?: string;
}

/** Where the newest news email has got to, in one line. */
function Progress({ latest }: { latest: NewsProgress }) {
  const date = new Date(latest.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <p className="border-b border-line-soft px-4 py-3 text-[0.8125rem] text-pretty">
      <span className="font-bold">{latest.headline}</span> <span className="text-muted">({date})</span>
      <br />
      <span className="num">{latest.waiting === 0 ? `Sent to everyone: ${String(latest.sent)}.` : `Sent to ${String(latest.sent)}, ${String(latest.waiting)} still to go.`}</span>
    </p>
  );
}

/**
 * The news and updates email (M1-5): an admin writes it, sends themselves a test, then sends it to everyone with
 * news emails on. It goes out with the daily run, a few hundred a day (Brevo's free plan), newest one only.
 */
export function NewsModule({ latest, className }: NewsModuleProps) {
  const [result, setResult] = useState<NewsActionResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startAction] = useTransition();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AnnouncementForm>({ resolver: zodResolver(announcementFormSchema), defaultValues: EMPTY_ANNOUNCEMENT });

  const run = (action: (input: AnnouncementForm) => Promise<NewsActionResult>, values: AnnouncementForm, after?: () => void) =>
    startAction(async () => {
      const next = await action(values);
      setResult(next);
      if (next.ok) after?.();
    });

  const sendTest = handleSubmit((values) => run(sendNewsTestAction, values));
  const askToSend = handleSubmit(() => {
    setResult(null);
    setConfirming(true);
  });
  const sendToEveryone = handleSubmit((values) =>
    run(sendNewsAction, values, () => {
      setConfirming(false);
      reset(EMPTY_ANNOUNCEMENT);
    }),
  );

  return (
    <Module id="news" title="News and updates email" className={className}>
      {latest ? <Progress latest={latest} /> : null}
      <form noValidate onSubmit={(event) => void askToSend(event)} className="flex flex-col gap-3 p-4 text-[0.8125rem]">
        <p className="text-pretty text-muted">
          A release or a new desktop version, emailed to everyone with news emails on. It goes out with the daily run, at most 250 emails a day.
        </p>
        <FormField id="news-headline" label="Headline" hint="Also the email's subject." error={errors.headline?.message}>
          {(props) => <Input {...props} {...register('headline')} />}
        </FormField>
        <FormField id="news-intro" label="Under the headline" error={errors.intro?.message}>
          {(props) => <Textarea {...props} rows={2} className="resize-y" {...register('intro')} />}
        </FormField>
        <FormField id="news-added" label="New" hint="One a line." error={errors.added?.message}>
          {(props) => <Textarea {...props} rows={3} className="resize-y" {...register('added')} />}
        </FormField>
        <FormField id="news-fixed" label="Fixed" hint="One a line. Can be empty." error={errors.fixed?.message}>
          {(props) => <Textarea {...props} rows={2} className="resize-y" {...register('fixed')} />}
        </FormField>
        <FormField id="news-version" label="Desktop version to update to" hint="Like 0.3.0. Only people with a gateway see this part." error={errors.desktopVersion?.message}>
          {(props) => <Input {...props} inputMode="decimal" autoComplete="off" className="num max-w-40" {...register('desktopVersion')} />}
        </FormField>
        <FormField id="news-notes" label="Link to the full release notes" hint="Can be empty." error={errors.notesUrl?.message}>
          {(props) => <Input {...props} type="url" placeholder="https://" {...register('notesUrl')} />}
        </FormField>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="button" disabled={pending} onClick={() => void sendTest()}>
            Send me a test
          </Button>
          {/* The page's one red button is Add a skill; red here only in the dialog that sends. */}
          <Button type="submit" disabled={pending}>
            Send to everyone…
          </Button>
        </div>
        {result && !confirming ? (
          <p role="status" className={result.ok ? 'text-muted' : 'text-red'}>
            {result.message}
          </p>
        ) : null}
      </form>
      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        <DialogContent aria-describedby="news-confirm-about" className="w-[min(28rem,94vw)]">
          <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
            <DialogTitle>Send to everyone?</DialogTitle>
            <DialogClose asChild>
              <Button size="icon" className="ml-auto" aria-label="Close" disabled={pending}>
                <X aria-hidden className="size-4" strokeWidth={1.75} />
              </Button>
            </DialogClose>
          </div>
          <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
            <p id="news-confirm-about" className="text-pretty">
              Everyone with news emails on gets it, starting with the next daily run. It cannot be taken back once it has gone out. If an earlier one is still going out, this one replaces it.
            </p>
            {result && !result.ok ? (
              <p role="alert" className="text-red">
                {result.message}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <DialogClose asChild>
                <Button type="button" variant="ghost" disabled={pending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="button" variant="primary" disabled={pending} aria-busy={pending} onClick={() => void sendToEveryone()}>
                Send to everyone
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Module>
  );
}
