'use client';

import { useState } from 'react';
import { onOurServer, useDataSource } from '@/components/data-source';
import { MediaDialog } from '@/components/media-dialog';
import { useFileLink } from '@/hooks/use-file-link';
import { browserGateway } from '@/lib/gateway-browser';
import { safeHref } from '@/lib/job-view';
import type { DraftCapture } from '@/schemas/gateway.schema';

const TITLES: Record<DraftCapture['stage'], string> = {
  before_submit: 'Filled form',
  after_submit: 'After submitting',
};

/** The page's host for the link text; the full address stays in the link. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The page as a link, or as plain text when its address is not http(s). */
function PageLink({ url }: { url: string }) {
  const href = safeHref(url);
  if (!href) return <span className="break-all">{hostOf(url)}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-all underline">
      {hostOf(url)}
    </a>
  );
}

const hostedAddress = (capture: DraftCapture): string => `/api/captures/${encodeURIComponent(capture.id)}/screenshot?v=${encodeURIComponent(capture.updatedAt)}`;

/** An address that works right now, for saving the screenshot; null when the gateway no longer has it. */
export async function screenshotAddress(capture: DraftCapture, hosted: boolean): Promise<string | null> {
  return hosted ? hostedAddress(capture) : browserGateway.fileLink('application-capture', capture.id);
}

/**
 * Where the screenshot is read: our server's owner-only route for jobs kept there (the capture's updatedAt in the
 * address, so a replaced screenshot is fetched again), or a short-lived link from the owner's gateway.
 */
export function useScreenshotLink(capture: DraftCapture) {
  const hosted = onOurServer(useDataSource());
  const gateway = useFileLink('application-capture', hosted ? null : capture.id);
  const [missing, setMissing] = useState(false);
  if (!hosted) return { url: gateway.url, failed: gateway.failed, onError: () => void gateway.renew() };
  const url = hostedAddress(capture);
  return { url: missing ? null : url, failed: missing, onError: () => { setMissing(true); } };
}

/** The screenshot as a thumbnail; pressing it shows the whole page over this one, scrolling on its own. */
function CaptureScreenshot({ capture }: { capture: DraftCapture }) {
  const [open, setOpen] = useState(false);
  const link = useScreenshotLink(capture);
  const title = `${TITLES[capture.stage]} on ${hostOf(capture.pageUrl)}`;
  const { onError } = link;
  return (
    <>
      <button
        type="button"
        className="block w-full max-w-60 shrink-0 self-start border border-line bg-paper hover:border-ink"
        aria-label={`Open the screenshot: ${title}`}
        onClick={() => {
          setOpen(true);
        }}
      >
        {/* Private: from the owner's gateway or our owner-only route, so next/image optimisation is not used. */}
        {link.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={link.url} alt="" loading="lazy" onError={onError} className="h-36 w-full object-cover object-top" />
        ) : link.failed ? (
          <span className="flex h-36 items-center justify-center p-2 text-xs text-muted">The screenshot could not be loaded.</span>
        ) : (
          <span aria-busy="true" className="block h-36" />
        )}
      </button>
      <MediaDialog open={open} onClose={() => { setOpen(false); }} label={title}>
        {link.url ? (
          // Full width: a tall page is read by scrolling, not shrunk until nothing is legible.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={link.url} alt={`Screenshot: ${title}`} onError={onError} className="block h-auto w-full" />
        ) : (
          <p className="p-5 text-[0.8125rem] text-muted">{link.failed ? 'This screenshot could not be loaded.' : 'Loading…'}</p>
        )}
      </MediaDialog>
    </>
  );
}

/**
 * What your agent entered in a website application form: the page, every field with its value, and the
 * screenshot when it sent one. Before you approve a form, this is what it will submit.
 */
export function DraftCaptures({ captures, waiting }: { captures: readonly DraftCapture[]; waiting: boolean }) {
  if (captures.length === 0) {
    return waiting ? <p className="border-l-2 border-line pl-2.5 text-[0.8125rem] text-muted">Waiting for your agent to attach the filled form. You can approve once you can see what it entered.</p> : null;
  }
  return (
    <div className="flex flex-col gap-3">
      {captures.map((capture) => (
        <section key={capture.id} aria-label={TITLES[capture.stage]} className="flex flex-col gap-1.5 border-l-2 border-line pl-2.5 text-[0.8125rem]">
          <p>
            <span className="font-bold">{TITLES[capture.stage]}</span>
            <span className="text-muted"> on </span>
            <PageLink url={capture.pageUrl} />
          </p>
          {capture.fields.length > 0 ? (
            <dl className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[minmax(6rem,12rem)_minmax(0,1fr)]">
              {capture.fields.map((field, index) => (
                <div key={`${field.label}-${String(index)}`} className="contents">
                  <dt className="text-muted break-words">{field.label}</dt>
                  <dd className="break-words whitespace-pre-line">{field.value || <span className="text-muted">Left empty</span>}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted">No fields listed.</p>
          )}
          {capture.hasScreenshot ? <CaptureScreenshot capture={capture} /> : null}
        </section>
      ))}
    </div>
  );
}
