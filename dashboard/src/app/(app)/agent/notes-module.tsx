'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, useTransition } from 'react';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useNoteActions } from '@/hooks/use-note-actions';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { noteScopeSchema, type Note, type NoteScope } from '@/schemas/note.schema';

/** Shown before the rest are folded away. */
const SHOWN = 5;

const SCOPES: Record<NoteScope, string> = { everything: 'For everything', whatsapp: 'Only on WhatsApp', telegram: 'Only on Telegram', web: 'Only for job websites' };

/**
 * How the owner likes things done: what they told one agent, for all of them. Nothing here waits for approval; each
 * note shows where it came from and can be edited or taken away.
 */
export function NotesModule() {
  // A gateway from before notes has no such route: the section then stays away.
  const query = useQuery({ queryKey: gatewayKeys.notes(), queryFn: () => browserGateway.notes().catch(() => null) });
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  /** Removed on this visit, so each keeps its place with an Undo until the page is left. */
  const [removedHere, setRemovedHere] = useState<ReadonlyMap<string, Note>>(new Map());
  /** New when the page opened: the mark stays for this visit although the gateway already counts them as seen. */
  const [newHere, setNewHere] = useState<ReadonlySet<string>>(new Set());

  const items = query.data?.items;
  const unseen = (items ?? []).filter((note) => note.isNew && !newHere.has(note.id)).map((note) => note.id);
  if (unseen.length > 0) setNewHere(new Set([...newHere, ...unseen]));
  const anyNew = (items ?? []).some((note) => note.isNew);
  useEffect(() => {
    if (anyNew) void browserGateway.markNotesSeen().catch(() => undefined);
  }, [anyNew]);

  if (!items) return null;
  const ids = new Set(items.map((note) => note.id));
  const notes = [...items, ...[...removedHere.values()].filter((note) => !ids.has(note.id))].sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  const kept = items.filter((note) => note.status === 'kept').length;
  const wanted = search.trim().toLowerCase();
  const found = all ? notes.filter((note) => note.text.toLowerCase().includes(wanted)) : notes.slice(0, SHOWN);

  return (
    <Module
      id="notes"
      title="How you like things done"
      className="scroll-mt-2"
      aside={
        adding ? null : (
          <Button type="button" size="sm" className="text-ink" onClick={() => { setAdding(true); }}>
            Add a note
          </Button>
        )
      }
    >
      <p className="max-w-[80ch] px-4 py-2.5 text-[0.8125rem] text-muted">
        When you correct an AI agent or tell it what you prefer, it can save that here. Every agent you connect then knows it, so you only have to say it once.
      </p>
      {adding ? (
        <div className="border-t border-line-soft px-4 py-3.5">
          <NoteForm onDone={() => { setAdding(false); }} />
        </div>
      ) : null}
      {all && notes.length > SHOWN ? (
        <div className="border-t border-line-soft px-4 py-2.5">
          <Label htmlFor="find-note" className="mb-1 block">Find a note</Label>
          <Input id="find-note" type="search" className="max-w-80" value={search} onChange={(event) => { setSearch(event.target.value); }} />
        </div>
      ) : null}
      <ul>
        {found.map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            isNew={newHere.has(note.id)}
            removed={note.status === 'removed' || (removedHere.has(note.id) && !ids.has(note.id))}
            onRemoved={() => { setRemovedHere(new Map([...removedHere, [note.id, note]])); }}
            onRestored={() => { setRemovedHere(new Map([...removedHere].filter(([id]) => id !== note.id))); }}
          />
        ))}
      </ul>
      {notes.length === 0 ? <p className="border-t border-line-soft px-4 py-2.5 text-[0.8125rem] text-muted">Nothing here yet. Tell your agent how you like something done, or add a note yourself.</p> : null}
      {notes.length > 0 && found.length === 0 ? <p className="border-t border-line-soft px-4 py-2.5 text-[0.8125rem] text-muted">No note matches that.</p> : null}
      {notes.length > SHOWN ? (
        <div className="border-t border-line-soft px-4 py-1.5">
          <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-expanded={all} onClick={() => { setAll(!all); setSearch(''); }}>
            {all ? 'Show fewer' : `Show all ${String(kept)} notes`}
          </Button>
        </div>
      ) : null}
    </Module>
  );
}

function NoteRow({ note, isNew, removed, onRemoved, onRestored }: { note: Note; isNew: boolean; removed: boolean; onRemoved: () => void; onRestored: () => void }) {
  const { remove, restore } = useNoteActions();
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (work: () => Promise<ActionResult>, after: () => void) => {
    startTransition(async () => {
      const next = await work();
      setResult(next);
      if (next.ok) after();
    });
  };
  const problem = result && !result.ok ? <p role="alert" className="basis-full text-[0.8125rem] text-red-deep">{result.message}</p> : null;

  if (removed) {
    return (
      <li className="flex flex-wrap items-center gap-x-3 border-t border-line-soft px-4 py-2 text-sm text-muted">
        {note.removedSaid ? (
          <p className="min-w-0 flex-1 basis-72 [overflow-wrap:anywhere]">
            {note.removedBy ?? 'Your agent'} removed “{note.text}” You said: “{note.removedSaid}”
          </p>
        ) : (
          <p>Removed. Your agents no longer use this note.</p>
        )}
        <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-label={`Undo removing: ${note.text}`} disabled={pending} onClick={() => { run(() => restore(note.id), onRestored); }}>
          Undo
        </Button>
        {problem}
      </li>
    );
  }
  if (editing) {
    return (
      <li className="border-t border-line-soft px-4 py-3.5">
        <NoteForm note={note} onDone={() => { setEditing(false); }} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-0.5 border-t border-line-soft px-4 py-2">
      <div className="min-w-0 flex-1 basis-72 [overflow-wrap:anywhere]">
        <p className="text-sm font-bold">
          {note.text}
          {isNew ? <span className="ml-1.5 inline-block bg-red px-1.5 text-xs text-white">New</span> : null}
        </p>
        <p className="text-[0.8125rem] text-muted">
          {note.scope === 'everything' ? '' : `${SCOPES[note.scope]}. `}
          {note.ownerSaid ? <>You said: “{note.ownerSaid}” </> : 'Added by you, '}
          {note.agentName ? `${note.agentName}, ` : ''}
          <TimeAgo iso={note.changedAt} />
          {note.replacedText ? <>. Before: “{note.replacedText}”</> : null}
        </p>
      </div>
      <div className="flex gap-3.5">
        <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-label={`Edit: ${note.text}`} disabled={pending} onClick={() => { setEditing(true); }}>
          Edit
        </Button>
        <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-label={`Remove: ${note.text}`} disabled={pending} onClick={() => { run(() => remove(note.id), onRemoved); }}>
          Remove
        </Button>
      </div>
      {problem}
    </li>
  );
}

function NoteForm({ note, onDone }: { note?: Note; onDone: () => void }) {
  const id = useId();
  const { add, update } = useNoteActions();
  const [text, setText] = useState(note?.text ?? '');
  const [scope, setScope] = useState<NoteScope>(note?.scope ?? 'everything');
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim().length < 3) {
          setFailed('Write what your agents should know.');
          return;
        }
        startTransition(async () => {
          const values = { text: text.trim(), scope };
          const result = await (note ? update(note.id, values) : add(values));
          if (result.ok) onDone();
          else setFailed(result.message);
        });
      }}
    >
      <FormField id={`${id}-text`} label="What should your agents know?" error={failed ?? undefined}>
        {(props) => <Textarea {...props} rows={2} maxLength={300} autoFocus className="resize-y" value={text} onChange={(event) => { setText(event.target.value); setFailed(null); }} />}
      </FormField>
      <div className="mt-2.5 max-w-80">
        <Label htmlFor={`${id}-scope`} className="mb-1 block">When should they use it?</Label>
        <Select value={scope} onValueChange={(value) => { setScope(noteScopeSchema.parse(value)); }}>
          <SelectTrigger id={`${id}-scope`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {noteScopeSchema.options.map((option) => (
              <SelectItem key={option} value={option}>{SCOPES[option]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="mt-3 flex gap-1.5">
        <Button type="submit" aria-pressed disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
