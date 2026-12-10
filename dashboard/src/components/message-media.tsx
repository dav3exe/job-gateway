'use client';

import { FileText, Image as ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { MediaDialog } from './media-dialog';

/**
 * Image thumbnail beside the message; clicking it opens the full image over the page.
 * With buttonLabel it is a plain button instead of a thumbnail (a job's "Open the original flyer").
 */
export function ImagePreview({ src, alt, buttonLabel }: { src: string; alt: string; buttonLabel?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {buttonLabel ? (
        <Button type="button" className="self-start" onClick={() => { setOpen(true); }}>
          <ImageIcon aria-hidden className="size-4" strokeWidth={1.5} />
          {buttonLabel}
        </Button>
      ) : (
        <button type="button" className="block shrink-0 border border-line bg-paper hover:border-ink" aria-label="Open the full image" onClick={() => { setOpen(true); }}>
          {/* Media comes from the gateway through an authenticated route, so next/image optimisation is not used. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} loading="lazy" className="size-28 object-cover sm:size-32" />
        </button>
      )}
      <MediaDialog open={open} onClose={() => { setOpen(false); }} label={buttonLabel ? 'Original flyer' : 'Image'}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="mx-auto block max-h-[calc(92dvh-3rem)] w-auto object-contain" />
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
export function DocumentTile({ src, fileName, mimetype, fileSize }: { src: string; fileName: string; mimetype: string; fileSize?: number | undefined }) {
  const [open, setOpen] = useState(false);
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
        {open && viewable(mimetype) ? (
          <iframe src={src} title={fileName} className="block h-[calc(92dvh-3rem)] w-full border-0" />
        ) : (
          <div className="flex flex-col items-start gap-3 p-4 text-[0.8125rem]">
            <p>This kind of file ({extension}) cannot be shown inside the browser.</p>
            <Button asChild>
              <a href={src} download={fileName}>
                Download {fileName}
              </a>
            </Button>
          </div>
        )}
      </MediaDialog>
    </>
  );
}
