'use client';

import { ChevronRight } from 'lucide-react';
import { useId, useState, useTransition } from 'react';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useProfileActions } from '@/hooks/use-profile-actions';
import { cn } from '@/lib/utils';
import type { ProfileData } from '@/schemas/profile.schema';

type ListKey = 'work' | 'education' | 'certificates' | 'languages';
type Item = Record<string, string | null>;

interface ItemField {
  name: string;
  label: string;
  placeholder?: string;
  /** Without it the item cannot be saved. */
  needed?: string;
  long?: boolean;
}

/** What each list is made of. The first field names the item; the others are its second line. */
const LISTS: Record<ListKey, { title: string; add: string; one: string; many: string; empty: string; fields: ItemField[] }> = {
  work: {
    title: 'Work history',
    add: 'Add a job',
    one: 'job',
    many: 'jobs',
    empty: 'Jobs you have had, newest first',
    fields: [
      { name: 'role', label: 'Job title', needed: 'Enter the job title.' },
      { name: 'company', label: 'Company' },
      { name: 'dates', label: 'When', placeholder: 'For example: Mar 2022 to now' },
      { name: 'details', label: 'What you did there', long: true },
    ],
  },
  education: {
    title: 'Education',
    add: 'Add education',
    one: 'entry',
    many: 'entries',
    empty: 'Schools, degrees and courses',
    fields: [
      { name: 'title', label: 'What you studied', placeholder: 'For example: BSc Nursing', needed: 'Enter what you studied.' },
      { name: 'school', label: 'School' },
      { name: 'dates', label: 'When', placeholder: 'For example: 2014 to 2018' },
    ],
  },
  certificates: {
    title: 'Certificates and licences',
    add: 'Add a certificate',
    one: 'entry',
    many: 'entries',
    empty: 'For example a driving licence or first aid',
    fields: [
      { name: 'name', label: 'Name', needed: 'Enter the name of the certificate.' },
      { name: 'details', label: 'Details', placeholder: 'For example: expires Nov 2027' },
    ],
  },
  languages: {
    title: 'Languages',
    add: 'Add a language',
    one: 'language',
    many: 'languages',
    empty: 'Languages you speak',
    fields: [
      { name: 'name', label: 'Language', needed: 'Enter the language.' },
      { name: 'level', label: 'How well you speak it', placeholder: 'For example: Fluent' },
    ],
  },
};

const secondLine = (item: Item, fields: ItemField[]): string =>
  fields.slice(1).filter((field) => !field.long).map((field) => item[field.name]).filter(Boolean).join(', ');

type Section = ListKey | 'about' | 'skills';

/** Six parts, each closed behind a short line about what is in it; opening one closes the last. */
export function Experience({ profile, startOpen, className }: { profile: ProfileData; startOpen: boolean; className?: string }) {
  const [open, setOpen] = useState<Section | null>(startOpen ? 'work' : null);
  const part = (section: Section, title: string, count: string, summary: string, children: React.ReactNode) => (
    <Part key={section} title={title} count={count} summary={summary} open={open === section} onToggle={() => { setOpen(open === section ? null : section); }}>
      {children}
    </Part>
  );
  const list = (key: ListKey) => {
    const { title, many, one, empty, fields } = LISTS[key];
    const items: Item[] = profile[key];
    const names = items.map((item) => item[fields[0]?.name ?? ''] ?? '');
    const first = items[0];
    const summary = !first
      ? empty
      : key === 'work'
        ? [first.role, first.company].filter(Boolean).join(', ')
        : names.length > 3
          ? `${names.slice(0, 2).join(', ')} and ${String(names.length - 2)} more`
          : names.join(', ');
    return part(key, title, items.length > 0 ? `${String(items.length)} ${items.length === 1 ? one : many}` : '', summary, <ItemList key={key} listKey={key} items={items} />);
  };
  const { skills } = profile;
  return (
    <Module id="experience" title="Experience and skills" className={className ?? ''}>
      {part('about', 'About you', '', profile.about ?? 'Two or three sentences about your work', <TextPart field="about" value={profile.about ?? ''} label="About you" hint="Two or three sentences about your work." />)}
      {list('work')}
      {list('education')}
      {part(
        'skills',
        'Skills',
        skills.length > 0 ? String(skills.length) : '',
        skills.length === 0 ? 'What you are good at' : skills.length > 5 ? `${skills.slice(0, 4).join(', ')} and ${String(skills.length - 4)} more` : skills.join(', '),
        <TextPart field="skills" value={skills.join(', ')} label="Skills" hint="Put a comma between them." />,
      )}
      {list('certificates')}
      {list('languages')}
    </Module>
  );
}

function Part({ title, count, summary, open, onToggle, children }: { title: string; count: string; summary: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <div className="border-t border-line-soft first-of-type:border-t-0">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={onToggle}
          className={cn('flex min-h-15 w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left -outline-offset-2 transition-colors duration-200 ease-out hover:bg-paper', open && 'bg-paper')}
        >
          <span className="min-w-0 flex-1">
            <span className="text-sm font-bold">{title}</span> <span className="num text-[0.8125rem] text-muted">{count}</span>
            <span className={cn('block text-[0.8125rem] text-muted', !open && 'truncate')}>{summary}</span>
          </span>
          <ChevronRight aria-hidden className={cn('size-4 shrink-0 text-muted transition-transform duration-200 ease-out motion-reduce:transition-none', open && 'rotate-90')} strokeWidth={1.5} />
        </button>
      </h3>
      {open ? (
        <div id={id} className="bg-paper px-5 pb-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function ItemList({ listKey, items }: { listKey: ListKey; items: Item[] }) {
  const { add, fields } = LISTS[listKey];
  /** The item being edited; -1 while adding one. */
  const [editing, setEditing] = useState<number | null>(items.length === 0 ? -1 : null);
  const close = () => { setEditing(null); };
  const form = (index: number) => <ItemForm listKey={listKey} items={items} index={index} onDone={close} />;
  return (
    <>
      <ul>
        {items.map((item, index) => {
          const name = item[fields[0]?.name ?? ''] ?? '';
          const long = fields.find((field) => field.long);
          return (
            <li key={`${name}-${String(index)}`} className="border-t border-line py-2">
              {editing === index ? (
                form(index)
              ) : (
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <p className="text-sm font-bold">{name}</p>
                    <p className="text-[0.8125rem] text-muted">{secondLine(item, fields)}</p>
                    {long && item[long.name] ? <p className="mt-0.5 max-w-[78ch] text-[0.8125rem] whitespace-pre-line">{item[long.name]}</p> : null}
                  </div>
                  <Button type="button" variant="text" size="text" className="min-h-8 text-[0.8125rem]" aria-label={`Edit ${name}`} onClick={() => { setEditing(index); }}>
                    Edit
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editing === -1 ? (
        <div className="border-t border-line py-2">{form(-1)}</div>
      ) : (
        <Button type="button" size="sm" className="mt-1" onClick={() => { setEditing(-1); }}>
          {add}
        </Button>
      )}
    </>
  );
}

/** One item's fields. A plain form: only its first field is checked here, and the gateway checks the rest. */
function ItemForm({ listKey, items, index, onDone }: { listKey: ListKey; items: Item[]; index: number; onDone: () => void }) {
  const id = useId();
  const { fields } = LISTS[listKey];
  const { save } = useProfileActions();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((field) => [field.name, items[index]?.[field.name] ?? ''])));
  const [problem, setProblem] = useState<{ field: string | null; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const store = (next: Item[]) => {
    startTransition(async () => {
      const result = await save({ [listKey]: next } as Partial<ProfileData>);
      if (result.ok) onDone();
      else setProblem({ field: null, message: result.message });
    });
  };
  const submit = () => {
    const missing = fields.find((field) => field.needed && !values[field.name]?.trim());
    if (missing) {
      setProblem({ field: missing.name, message: missing.needed ?? '' });
      document.getElementById(`${id}-${missing.name}`)?.focus();
      return;
    }
    const item: Item = Object.fromEntries(fields.map((field) => [field.name, values[field.name]?.trim() || null]));
    // New jobs and courses are usually the latest, so they go first; other lists grow at the end.
    if (index === -1) store(listKey === 'work' || listKey === 'education' ? [item, ...items] : [...items, item]);
    else store(items.map((old, at) => (at === index ? item : old)));
  };

  return (
    <form
      noValidate
      className="@container"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 @md:grid-cols-2">
        {fields.map((field, at) => (
          <FormField key={field.name} id={`${id}-${field.name}`} label={field.label} error={problem?.field === field.name ? problem.message : undefined} className={field.long ? '@md:col-span-2' : ''}>
            {(props) => {
              const shared = {
                ...props,
                value: values[field.name] ?? '',
                placeholder: field.placeholder,
                autoFocus: at === 0,
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                  setValues({ ...values, [field.name]: event.target.value });
                },
              };
              return field.long ? <Textarea {...shared} rows={3} className="resize-y" /> : <Input {...shared} autoComplete="off" />;
            }}
          </FormField>
        ))}
      </div>
      {problem?.field === null ? <p role="alert" className="mt-2 text-[0.8125rem] text-red-deep">{problem.message}</p> : null}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button type="submit" size="sm" aria-pressed disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" size="sm" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
        {index >= 0 ? (
          <Button type="button" variant="text" size="text" className="ml-2 min-h-8 text-[0.8125rem]" disabled={pending} onClick={() => { store(items.filter((_, at) => at !== index)); }}>
            Remove
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** About you, and skills: one box of text. */
function TextPart({ field, value, label, hint }: { field: 'about' | 'skills'; value: string; label: string; hint: string }) {
  const id = useId();
  const { save } = useProfileActions();
  const [text, setText] = useState<string | null>(value ? null : '');
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (text === null) {
    return (
      <div className="border-t border-line pt-2.5">
        <p className="max-w-[78ch] text-sm whitespace-pre-line [overflow-wrap:anywhere]">{value}</p>
        <Button type="button" size="sm" className="mt-2.5" aria-label={`Edit ${label.toLowerCase()}`} onClick={() => { setText(value); }}>
          Edit
        </Button>
      </div>
    );
  }
  const submit = () => {
    startTransition(async () => {
      const skills = [...new Set(text.split(/[,\n]/).map((skill) => skill.trim()).filter(Boolean))];
      const result = await save(field === 'about' ? { about: text } : { skills });
      setFailed(result.ok ? null : result.message);
      if (result.ok && text.trim()) setText(null);
    });
  };
  return (
    <form
      noValidate
      className="border-t border-line pt-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FormField id={id} label={label} hint={hint} error={failed ?? undefined}>
        {(props) => <Textarea {...props} rows={4} autoFocus className="resize-y" value={text} onChange={(event) => { setText(event.target.value); }} />}
      </FormField>
      <div className="mt-3 flex gap-1.5">
        <Button type="submit" size="sm" aria-pressed disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        {value ? (
          <Button type="button" size="sm" disabled={pending} onClick={() => { setText(null); }}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
