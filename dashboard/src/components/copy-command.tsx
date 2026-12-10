'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** A command in a code box with a button that copies it, for steps the owner runs in a terminal. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex max-w-full items-center gap-1 bg-paper py-0.5 pr-0.5 pl-2">
      <code className="truncate font-mono text-xs">{command}</code>
      <button
        type="button"
        aria-label={copied ? 'Copied' : `Copy ${command}`}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-[2px] transition-colors duration-200 ease-out hover:bg-line-soft"
        onClick={() => {
          void navigator.clipboard.writeText(command).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          });
        }}
      >
        {copied ? <Check aria-hidden className="size-3.5" strokeWidth={1.5} /> : <Copy aria-hidden className="size-3.5" strokeWidth={1.5} />}
      </button>
    </span>
  );
}
