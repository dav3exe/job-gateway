'use client';

import { FileText } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useProfileActions } from '@/hooks/use-profile-actions';
import type { ActionResult } from '@/lib/action-result';
import { shortDay } from '@/lib/job-history';
import { DOCUMENT_KINDS, fileSize } from '@/lib/profile';
import { cn } from '@/lib/utils';
import { documentKindSchema, type DocumentKind, type ProfileDocument } from '@/schemas/profile.schema';
import { DocumentPicker } from './document-picker';

/** The owner's CVs and other files, with the one agents send marked as the main CV. */
export function Documents({ documents, startAdding }: { documents: ProfileDocument[]; startAdding: boolean }) {
  const [adding, setAdding] = useState(startAdding);
  const [kind, setKind] = useState<DocumentKind>('cv');
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <Module
      id="documents"
      title="CV and documents"
      aside={
        adding ? null : (
          <Button type="button" size="sm" className="text-ink" onClick={() => { setAdding(true); setResult(null); }}>
            Add a document
          </Button>
        )
      }
    >
      {adding ? (
        <div className="flex flex-wrap items-end gap-2 border-b border-line-soft px-4 py-3">
          <div className="w-56 max-w-full">
            <Label htmlFor="document-kind" className="mb-1 block">What is it?</Label>
            <Select value={kind} onValueChange={(value) => { setKind(documentKindSchema.parse(value)); }}>
              <SelectTrigger id="document-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {documentKindSchema.options.map((option) => (
                  <SelectItem key={option} value={option}>{DOCUMENT_KINDS[option]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DocumentPicker kind={kind} label="Choose a file" onResult={(next) => { setResult(next); if (next.ok) setAdding(false); }} />
          <Button type="button" onClick={() => { setAdding(false); setResult(null); }}>Cancel</Button>
        </div>
      ) : null}
      {result ? (
        <p role={result.ok ? 'status' : 'alert'} className={cn('border-b border-line-soft px-4 py-2 text-[0.8125rem] [overflow-wrap:anywhere]', result.ok ? 'text-muted' : 'text-red-deep')}>{result.message}</p>
      ) : null}
      <ul>
        {documents.map((document) => (
          <DocumentRow key={document.id} document={document} onResult={setResult} />
        ))}
      </ul>
      <p className={cn('px-4 py-2.5 text-[0.8125rem] text-muted', documents.length > 0 && 'border-t border-line-soft')}>
        {documents.length === 0 ? 'No documents yet. ' : ''}Your agent sends the main CV unless a job needs a different one. PDF or Word files, up to 10 MB each.
      </p>
    </Module>
  );
}

function DocumentRow({ document, onResult }: { document: ProfileDocument; onResult: (result: ActionResult) => void }) {
  const { makeMainCv, removeDocument } = useProfileActions();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const run = (work: () => Promise<ActionResult>) => {
    startTransition(async () => {
      onResult(await work());
      setConfirming(false);
    });
  };
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 border-t border-line-soft px-4 py-2 first:border-t-0">
      <FileText aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-sm font-bold [overflow-wrap:anywhere]">{document.fileName}</p>
        <p className="num text-[0.8125rem] text-muted">
          {DOCUMENT_KINDS[document.kind]}, {fileSize(document.bytes)}, added {shortDay(document.createdAt)}
        </p>
      </div>
      {confirming ? (
        <div role="alert" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[0.8125rem]">Remove this file?</span>
          <Button type="button" size="sm" disabled={pending} onClick={() => { run(() => removeDocument(document.id)); }}>Remove</Button>
          <Button type="button" size="sm" disabled={pending} onClick={() => { setConfirming(false); }}>Keep it</Button>
        </div>
      ) : (
        <div className="flex min-h-8 items-center gap-3">
          {document.isMain ? <span className="bg-ink px-1.5 py-px text-xs font-bold text-white">Main CV</span> : null}
          {document.kind === 'cv' && !document.isMain ? (
            <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-label={`Make ${document.fileName} your main CV`} disabled={pending} onClick={() => { run(() => makeMainCv(document.id)); }}>
              Make main CV
            </Button>
          ) : null}
          <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-label={`Remove ${document.fileName}`} disabled={pending} onClick={() => { setConfirming(true); }}>
            Remove
          </Button>
        </div>
      )}
    </li>
  );
}
