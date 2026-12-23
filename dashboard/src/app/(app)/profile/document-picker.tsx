'use client';

import { useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { useProfileActions } from '@/hooks/use-profile-actions';
import type { ActionResult } from '@/lib/action-result';
import { DOCUMENT_MAX_BYTES } from '@/lib/profile';
import type { DocumentKind } from '@/schemas/profile.schema';

/** A button that opens the computer's file window and adds the chosen PDF or Word file. */
export function DocumentPicker({ kind, label, primary = false, onResult }: { kind: DocumentKind; label: string; primary?: boolean; onResult: (result: ActionResult) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { addDocument } = useProfileActions();
  const [name, setName] = useState('');
  const [pending, startTransition] = useTransition();
  const add = (file: File) => {
    if (file.size > DOCUMENT_MAX_BYTES) {
      onResult({ ok: false, message: 'That file is over 10 MB. Choose a smaller one.' });
      return;
    }
    setName(file.name);
    startTransition(async () => {
      onResult(await addDocument(kind, file));
    });
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // Cleared, so choosing the same file again works.
          event.target.value = '';
          if (file) add(file);
        }}
      />
      <Button type="button" variant={primary ? 'primary' : 'default'} disabled={pending} aria-label={pending ? `Adding ${name}` : label} onClick={() => { input.current?.click(); }}>
        {pending ? 'Adding…' : label}
      </Button>
    </>
  );
}
