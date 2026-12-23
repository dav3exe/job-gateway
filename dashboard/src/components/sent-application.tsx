'use client';

import { Download, FileText, Image as ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { onOurServer, useDataSource } from '@/components/data-source';
import { screenshotAddress, useScreenshotLink } from '@/components/draft-capture';
import { MediaDialog } from '@/components/media-dialog';
import { Button } from '@/components/ui/button';
import { saveFile } from '@/lib/save-file';
import { applicationFileName, applicationText, sentApplication, sentLine } from '@/lib/sent-application';
import type { DraftCapture, Job } from '@/schemas/gateway.schema';

/**
 * Opens what was sent for this job, over the page: the form's picture, or the message as a document. The icon says
 * which it is, and nothing shows when nothing was recorded. It stands beside the link to the job's own page: what
 * they posted, and what you sent (Tolu, 22 Dec 2026).
 */
export function SentApplicationLink({ job }: { job: Job }) {
  const [open, setOpen] = useState(false);
  const sent = sentApplication(job);
  if (!sent) return null;
  const { draft, form, confirmation, hasPicture } = sent;
  const lead = job.kind === 'opportunity';
  const Icon = hasPicture ? ImageIcon : FileText;

  return (
    <>
      <Button type="button" variant="text" size="text" className="min-h-8 gap-1" onClick={() => { setOpen(true); }}>
        <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
        {lead ? 'See your message' : 'See your application'}
      </Button>
      <MediaDialog open={open} onClose={() => { setOpen(false); }} label={lead ? 'Your message' : 'Your application'}>
        <div className="flex flex-col gap-5 p-5 text-[0.8125rem]">
          <p className="text-muted [overflow-wrap:anywhere]">{sentLine(sent)}</p>
          {form?.hasScreenshot ? <Picture job={job} capture={form} what="application" alt="The form as it was sent" /> : null}
          {form && !form.hasScreenshot ? <p className="bg-paper p-2.5">Your agent didn&rsquo;t attach a screenshot. This is what it filled in.</p> : null}

          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h3 className="font-bold">{form ? 'What was filled in' : draft.subject ? draft.subject : 'Message'}</h3>
              <Button type="button" onClick={() => { saveFile(new Blob([applicationText(job, sent)], { type: 'text/plain;charset=utf-8' }), applicationFileName(job, lead ? 'message' : 'application', 'txt')); }}>
                <Download aria-hidden className="size-4" strokeWidth={1.5} />
                Download as text
              </Button>
            </div>
            {form ? (
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-line-soft pt-2.5 sm:grid-cols-[minmax(6rem,14rem)_minmax(0,1fr)]">
                {form.fields.map((field, index) => (
                  <div key={`${field.label}-${String(index)}`} className="contents">
                    <dt className="text-muted [overflow-wrap:anywhere]">{field.label}</dt>
                    <dd className="whitespace-pre-line [overflow-wrap:anywhere]">{field.value || <span className="text-muted">Left empty</span>}</dd>
                  </div>
                ))}
                {draft.text?.trim() ? (
                  <>
                    <dt className="text-muted">Note from your agent</dt>
                    <dd className="whitespace-pre-line [overflow-wrap:anywhere]">{draft.text}</dd>
                  </>
                ) : null}
              </dl>
            ) : (
              <div className="border-t border-line-soft pt-2.5">
                <p className="max-w-[70ch] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{draft.text}</p>
              </div>
            )}
          </section>

          {confirmation?.hasScreenshot ? <Picture job={job} capture={confirmation} what="page after sending" title="The page they showed after it was sent" alt="The page shown after sending" /> : null}
        </div>
      </MediaDialog>
    </>
  );
}

/** A screenshot at full width, with its download. */
function Picture({ job, capture, what, title = 'Screenshot', alt }: { job: Job; capture: DraftCapture; what: string; title?: string; alt: string }) {
  const hosted = onOurServer(useDataSource());
  const link = useScreenshotLink(capture);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const download = async () => {
    setSaving(true);
    setFailed(false);
    try {
      // A fresh address: the one on screen may have run out. Another site's file cannot be saved by a plain link.
      const url = await screenshotAddress(capture, hosted);
      const response = url ? await fetch(url) : null;
      if (!response?.ok) throw new Error('No picture');
      const picture = await response.blob();
      saveFile(picture, applicationFileName(job, what, picture.type === 'image/jpeg' ? 'jpg' : picture.type === 'image/webp' ? 'webp' : 'png'));
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="font-bold">{title}</h3>
        <Button type="button" disabled={saving || link.failed} onClick={() => void download()}>
          <Download aria-hidden className="size-4" strokeWidth={1.5} />
          {saving ? 'Downloading…' : 'Download picture'}
        </Button>
      </div>
      {failed ? <p role="alert" className="text-xs text-red">The picture could not be downloaded. Try again.</p> : null}
      {link.url ? (
        // Private: from the owner's gateway or our owner-only route, so next/image optimisation is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={link.url} alt={alt} onError={link.onError} className="block h-auto w-full border border-line" />
      ) : (
        <p className="bg-paper p-5 text-muted">{link.failed ? 'This screenshot could not be loaded.' : 'Loading…'}</p>
      )}
    </section>
  );
}
