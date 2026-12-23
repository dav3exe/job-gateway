'use client';

import { FileText, Image as ImageIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useFileLink } from '@/hooks/use-file-link';
import { MediaDialog } from './media-dialog';

/**
 * Image thumbnail beside the message; clicking it opens the full image over the page.
 * With buttonLabel it is a plain button instead of a thumbnail (a job's "Open the original flyer").
 */
export function ImagePreview({ mediaId, alt, buttonLabel }: { mediaId: string; alt: string; buttonLabel?: string }) {
  const [open, setOpen] = useState(false);
  // A thumbnail needs its link at once; a button only once the image is opened.
  const link = useFileLink('message-media', buttonLabel && !open ? null : mediaId);
  const src = link.url;
  const onError = () => {
    link.renew();
  };
  return (
    <>
      {buttonLabel ? (
        <Button type="button" className="self-start" onClick={() => { setOpen(true); }}>
          <ImageIcon aria-hidden className="size-4" strokeWidth={1.5} />
          {buttonLabel}
        </Button>
      ) : (
        <button type="button" className="block shrink-0 border border-line bg-paper hover:border-ink" aria-label="Open the full image" onClick={() => { setOpen(true); }}>
          {/* Media comes from the owner's gateway through a short-lived link, so next/image optimisation is not used. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt={alt} loading="lazy" onError={onError} className="size-28 object-cover sm:size-32" /> : <span aria-busy="true" className="block size-28 sm:size-32" />}
        </button>
      )}
      <MediaDialog open={open} onClose={() => { setOpen(false); }} label={buttonLabel ? 'Original flyer' : 'Image'}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={alt} onError={onError} className="mx-auto block max-h-[calc(92dvh-3rem)] w-auto object-contain" />
        ) : (
          <p className="p-5 text-[0.8125rem] text-muted">{link.failed ? 'This image could not be loaded.' : 'Loading…'}</p>
        )}
      </MediaDialog>
    </>
  );
}

/** Browsers can show these inside the page; anything else (Word, Excel, ...) is offered as a download. */
/** Files shown in the viewer. Only formats that cannot run scripts: a sender chooses a document's type, so HTML, SVG and the like are downloaded instead. */
function viewable(mimetype: string): boolean {
  const type = mimetype.split(';')[0]?.trim().toLowerCase() ?? '';
  return type === 'application/pdf' || type === 'text/plain';
}

function sizeLabel(bytes: number | undefined): string | null {
  if (bytes === undefined) return null;
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1_048_576) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/**
 * A document as a tile beside the message (type, name, size), the same size as an image thumbnail.
 * Clicking it shows the document over the page; files a browser cannot show get a Download button.
 */
export function DocumentTile({ mediaId, fileName, mimetype, fileSize }: { mediaId: string; fileName: string; mimetype: string; fileSize?: number | undefined }) {
  const [open, setOpen] = useState(false);
  // Asked for when the document is opened, and kept valid while it is, for the Download button.
  const link = useFileLink('message-media', open ? mediaId : null, { keepFresh: true });
  const src = link.url;
  // The viewer keeps the first link it got: renewing its address would load the document again from the start.
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const wantedFrame = open ? (frameSrc ?? src) : null;
  if (wantedFrame !== frameSrc) setFrameSrc(wantedFrame);
  const extension = (/\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1] ?? mimetype.split('/')[1] ?? 'file').toUpperCase().slice(0, 5);
  const size = sizeLabel(fileSize);
  return (
    <>
      <button
        type="button"
        className="flex size-28 shrink-0 flex-col items-center justify-center gap-1 border border-line bg-paper p-2 text-center hover:border-ink sm:size-32"
        aria-label={`Open ${fileName}`}
        onClick={() => { setOpen(true); }}
      >
        <FileText aria-hidden className="size-6" strokeWidth={1.5} />
        <span className="text-sm font-bold">{extension}</span>
        <span className="line-clamp-2 w-full text-[0.6875rem] break-all text-muted">{fileName}</span>
        {size ? <span className="num text-[0.6875rem] text-muted">{size}</span> : null}
      </button>
      <MediaDialog open={open} onClose={() => { setOpen(false); }} label={fileName}>
        {open && !src ? (
          <p className="p-5 text-[0.8125rem] text-muted">{link.failed ? 'This document could not be loaded.' : 'Loading…'}</p>
        ) : open && frameSrc && viewable(mimetype) ? (
          <iframe src={frameSrc} title={fileName} className="block h-[calc(92dvh-3rem)] w-full border-0" />
        ) : (
          <div className="flex flex-col items-start gap-3 p-5 text-[0.8125rem]">
            <p>This kind of file ({extension}) cannot be shown inside the browser.</p>
            <Button asChild>
              {/* From another site the browser ignores `download`: `download=1` makes the gateway send it as a named download. */}
              <a href={src ? `${src}&download=1` : undefined} download={fileName}>
                Download {fileName}
              </a>
            </Button>
          </div>
        )}
      </MediaDialog>
    </>
  );
}

/**
 * A plain link to a message's file (a job's original document), opened in a new tab. Its gateway link lasts
 * 60 seconds, so it is renewed while shown; until the first one arrives the button waits.
 */
export function MediaLink({ mediaId, children }: { mediaId: string; children: ReactNode }) {
  const link = useFileLink('message-media', mediaId, { keepFresh: true });
  if (!link.url) {
    return (
      <Button type="button" className="self-start" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button asChild className="self-start">
      <a href={link.url} target="_blank" rel="noreferrer">
        {children}
      </a>
    </Button>
  );
}
