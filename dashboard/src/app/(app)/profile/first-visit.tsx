'use client';

import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useProfileActions } from '@/hooks/use-profile-actions';
import type { ActionResult } from '@/lib/action-result';
import { cn } from '@/lib/utils';
import type { Profile } from '@/schemas/profile.schema';
import { DocumentPicker } from './document-picker';

export type StartWith = 'contact' | 'documents' | 'experience';

const MESSAGE = 'Please fill in my Job Gateway profile with what you know about me, then ask me to check it.';

const PARTS: { key: StartWith; name: string; what: string }[] = [
  { key: 'contact', name: 'Contact details', what: 'Your full name, email, phone and where you live' },
  { key: 'documents', name: 'CV and documents', what: 'CVs, cover letters and certificates' },
  { key: 'experience', name: 'Experience and skills', what: 'Jobs, education, skills and languages' },
];

/** Before anything is filled in: what is needed, and how to have the agent do it. */
export function FirstVisit({ profile, onStart }: { profile: Profile; onStart: (part: StartWith) => void }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [copied, setCopied] = useState(false);
  const cv = profile.documents.find((document) => document.isMain) ?? profile.documents.find((document) => document.kind === 'cv');
  return (
    <div className="flex flex-col gap-2">
      <CallName value={profile.profile.callName} />
      <section aria-label="What your profile needs" className="module px-4 py-3">
        <h2 className="text-[0.9375rem] font-bold">To finish your profile, we need</h2>
        <ul className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <li>Your full name</li>
          <li>Your email</li>
          <li>Your CV, or one job you&apos;ve had</li>
        </ul>
        <p className="mt-1 text-[0.8125rem] text-muted">Everything else is optional.</p>
      </section>
      <Module title="Let your AI agent fill it in" className="border-ink">
        <p className="max-w-[76ch] px-4 py-3 text-sm">Once your agent is connected, it fills in what it already knows about you and leaves out what it doesn&apos;t. Then it asks you to check it.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft px-4 py-3">
          <div className="min-w-0 flex-1 basis-72">
            <p className="text-sm font-bold">Give it your CV</p>
            <p className="text-[0.8125rem] text-muted [overflow-wrap:anywhere]">{cv ? `Added: ${cv.fileName}` : 'Then it can fill in more and ask you less. PDF or Word file, up to 10 MB.'}</p>
            {result && !result.ok ? <p role="alert" className="text-[0.8125rem] text-red-deep">{result.message}</p> : null}
          </div>
          <DocumentPicker kind="cv" label={cv ? 'Add another CV' : 'Add your CV'} primary={!cv} onResult={setResult} />
        </div>
        <div className="border-t border-line-soft px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-72">
              <p className="text-sm font-bold">Hasn&apos;t it started yet?</p>
              <p className="text-[0.8125rem] text-muted">Send your agent this message.</p>
            </div>
            <Button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(MESSAGE).then(() => {
                  setCopied(true);
                  setTimeout(() => { setCopied(false); }, 2000);
                });
              }}
            >
              {copied ? 'Copied' : 'Copy message'}
            </Button>
          </div>
          <p className="mt-2.5 border border-line bg-paper px-3 py-2.5 text-sm">{MESSAGE}</p>
        </div>
      </Module>
      <Module title="Or fill it in yourself">
        <ul>
          {PARTS.map((part, index) => (
            <li key={part.key} className={cn('flex items-center gap-3 px-4 py-2', index > 0 && 'border-t border-line-soft')}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{part.name}</p>
                <p className="text-[0.8125rem] text-muted">{part.what}</p>
              </div>
              <Button type="button" size="sm" aria-label={`Add ${part.name.toLowerCase()}`} onClick={() => { onStart(part.key); }}>
                Add
              </Button>
            </li>
          ))}
        </ul>
      </Module>
    </div>
  );
}

/** Asked first, on its own: it is the one thing here the dashboard itself uses. */
function CallName({ value }: { value: string | null }) {
  const { save } = useProfileActions();
  const [name, setName] = useState(value ?? '');
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      noValidate
      className="module px-4 py-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          setResult(await save({ callName: name }));
        });
      }}
    >
      <Label htmlFor="call-name" className="text-[0.9375rem] font-bold text-ink">What should we call you?</Label>
      <p id="call-name-hint" className="mb-2 text-[0.8125rem] text-muted">We use this to greet you on your Home page.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Input id="call-name" aria-describedby="call-name-hint" autoComplete="nickname" placeholder="For example: Sam" maxLength={60} className="w-64 max-w-full" value={name} onChange={(event) => { setName(event.target.value); setResult(null); }} />
        <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save'}</Button>
        <span role="status" className={cn('ml-1.5 text-[0.8125rem]', result && !result.ok ? 'text-red-deep' : 'text-muted')}>{result?.message}</span>
      </div>
    </form>
  );
}
