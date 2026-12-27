'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Minus, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { forgetForm, keepForm, readKeptForm, type KeptForm } from '@/lib/kept-form';
import { categoriesOf } from '@/lib/skill-categories';
import { readHead } from '@/lib/skill-rules';
import { MAIN_FILE, MAX_SKILL_BYTES, MAX_SKILL_FILES } from '@/shared/skill-rules';
import { LICENCE_CHOICES, skillDraftSchema, unixText, type SkillDraftInput } from '@/schemas/skill.schema';
import { addSkillAction, saveDraftAction } from './actions';
import { CategoryPicker } from './category-picker';

const EMPTY: SkillDraftInput = {
  name: '',
  summary: '',
  whatItDoes: '',
  categories: [],
  files: [{ path: MAIN_FILE, text: '' }],
  origin: 'copied',
  sourceUrl: '',
  sourceRef: '',
  author: '',
  licence: 'none',
  otherLicence: '',
  changes: '',
  permissionNote: '',
};

const EXAMPLE = `---
name: cover-letter
description: Use when the owner asks for a cover letter for a job.
---

Write the letter from the owner's own facts…`;

const LICENCE_WORDS: Partial<Record<SkillDraftInput['licence'], string>> = { other: 'Another licence', none: 'No licence found' };

/** One part at a time: the files first, because the rest is written from them. */
const STEPS = [
  { title: 'Add the files', fields: ['files'] },
  { title: 'Describe it for owners', fields: ['name', 'summary', 'whatItDoes', 'categories'] },
  { title: 'Say where it came from', fields: ['origin', 'sourceUrl', 'sourceRef', 'author', 'licence', 'otherLicence', 'permissionNote', 'changes'] },
] as const satisfies readonly { title: string; fields: readonly (keyof SkillDraftInput)[] }[];
const LAST_STEP = STEPS.length - 1;

const needsFixing = (step: number, errors: FieldErrors<SkillDraftInput>): boolean => STEPS[step]?.fields.some((field) => errors[field]) ?? false;

/** "cover-letter" as a first guess at the name owners see: "Cover letter". */
function nameFrom(slug: string): string {
  const words = slug.replaceAll('-', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const lineCount = (text: string): string => {
  if (!text.trim()) return 'Empty';
  const lines = text.trimEnd().split('\n').length;
  return `${String(lines)} ${lines === 1 ? 'line' : 'lines'}`;
};

/** What was entered in each part, in one line, so a closed part still says what is in it. */
function digest(step: number, values: SkillDraftInput): string {
  if (step === 0) return values.files.map((file) => file.path).filter(Boolean).join(', ');
  if (step === 1) return [[values.name, values.summary].filter(Boolean).join(': '), categoriesOf(values.categories).map((category) => category.name).join(', ')].filter(Boolean).join(' · ');
  if (values.origin === 'team') return 'Written by our team';
  const licence = values.licence === 'other' ? values.otherLicence : values.licence === 'none' ? 'no licence found' : values.licence;
  return [values.author ? `Copied from ${values.author}` : 'Copied', licence].filter(Boolean).join(', ');
}

/** The part's place in the order; a tick once it is filled in. */
function StepMark({ number, state }: { number: number; state: 'open' | 'done' | 'later' }) {
  const look = state === 'open' ? 'border-ink bg-ink text-white' : state === 'done' ? 'border-ink text-ink' : 'border-line text-muted';
  return (
    <span aria-hidden className={`num grid size-7 shrink-0 place-items-center border text-[0.8125rem] font-bold ${look}`}>
      {state === 'done' ? <Check className="size-4" strokeWidth={2} /> : number}
    </span>
  );
}

/**
 * Adds a skill, or changes a draft, in three parts on one page that open in turn. The files are pasted or read from disk in the browser and
 * shown as they will be stored; nothing is fetched from the original. The server checks everything again. Every part
 * stays mounted, so moving between them loses nothing.
 */
interface SkillFormProps {
  /** `live`: owners see an earlier version now, so its categories are changed on the skill's page instead of here. */
  draft?: { id: string; revision: string; values: SkillDraftInput; live: boolean };
  suggestion?: { id: string; name: string; sourceUrl: string };
}

const never = () => () => undefined;

/** The form, filled in again with what this browser kept of an unfinished one (a new skill only: a draft is saved). */
export function SkillForm({ draft, suggestion }: SkillFormProps) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const [round, setRound] = useState(0);
  const keptAs = draft ? null : (suggestion?.id ?? 'new-skill');
  return (
    <Form
      key={`${String(inBrowser)} ${String(round)}`}
      draft={draft}
      suggestion={suggestion}
      keptAs={keptAs}
      kept={inBrowser && keptAs ? readKeptForm(keptAs) : null}
      onStartAgain={() => {
        if (keptAs) forgetForm(keptAs);
        setRound((count) => count + 1);
      }}
    />
  );
}

function Form({ draft, suggestion, keptAs, kept, onStartAgain }: SkillFormProps & { keptAs: string | null; kept: KeptForm | null; onStartAgain: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [step, setStep] = useState(kept?.step ?? 0);
  /** It opened with what was filled in last time. */
  const [restored] = useState(kept !== null);
  /** How far the form has been filled in: parts after it wait, closed. A draft has every part already. */
  const [reached, setReached] = useState(draft ? LAST_STEP : (kept?.reached ?? 0));
  /** Typing SKILL.md by hand instead of choosing files. */
  const [pasting, setPasting] = useState(false);
  const [dropping, setDropping] = useState(false);
  /** The one file whose text is showing. */
  const [openFile, setOpenFile] = useState<number | null>(!draft || draft.values.files.length === 1 ? 0 : null);
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    trigger,
    clearErrors,
    formState: { errors, isDirty },
  } = useForm<SkillDraftInput>({ resolver: zodResolver(skillDraftSchema), defaultValues: draft?.values ?? kept?.values ?? { ...EMPTY, name: suggestion?.name ?? '', sourceUrl: suggestion?.sourceUrl ?? '' } });
  const files = useFieldArray({ control, name: 'files' });
  const values = useWatch({ control }) as SkillDraftInput;
  const { files: typed, origin, licence } = values;

  // The part that opens is brought into view and takes the focus.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [step]);

  useEffect(() => {
    if (keptAs && (isDirty || restored)) keepForm(keptAs, { step, reached, values });
  }, [keptAs, isDirty, restored, step, reached, values]);

  const goTo = (next: number) => {
    setProblem(null);
    if (!getValues('name')) {
      const head = readHead(getValues('files').find((file) => file.path === MAIN_FILE)?.text ?? '');
      if ('slug' in head) setValue('name', nameFrom(head.slug), { shouldValidate: errors.name !== undefined });
    }
    setReached((furthest) => Math.max(furthest, next));
    setStep(next);
  };

  const goOn = async () => {
    if (await trigger(STEPS[step]?.fields, { shouldFocus: true })) goTo(step + 1);
  };

  const onSubmit = handleSubmit((values) => {
    setProblem(null);
    startTransition(async () => {
      const result = draft ? await saveDraftAction(draft.id, draft.revision, values) : await addSkillAction(values, suggestion?.id);
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      if (keptAs) forgetForm(keptAs);
      router.push(`/admin/skills/${result.id ?? draft?.id ?? ''}`);
    });
  }, (found) => {
    const first = STEPS.findIndex((_, index) => needsFixing(index, found));
    if (first !== -1) setStep(first);
  });

  /** Reads the chosen files as text: one with a name that is already here replaces it. */
  const readFiles = async (chosen: File[]) => {
    setProblem(null);
    if (chosen.reduce((total, file) => total + file.size, 0) > MAX_SKILL_BYTES) {
      setProblem(`Those files are too big together: ${String(MAX_SKILL_BYTES / 1000)} KB at most.`);
      return;
    }
    const read = await Promise.all(chosen.map(async (file) => ({ path: file.name, text: unixText(await file.text()) })));
    const merged = getValues('files').filter((file) => file.text.trim() !== '' && !read.some((next) => next.path === file.path));
    clearErrors('files');
    files.replace([...merged, ...read].sort((a, b) => Number(b.path === MAIN_FILE) - Number(a.path === MAIN_FILE)));
    setOpenFile(null);
  };

  const noFiles = !pasting && typed.length === 1 && !typed[0]?.text.trim() && !errors.files?.[0]?.text;
  /** A draft can be saved from any part; a new skill is saved from the last one. */
  const saves = draft !== undefined || step === LAST_STEP;

  const fileFields = (
    <>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const chosen = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (chosen.length > 0) void readFiles(chosen);
            }}
          />
          {noFiles ? (
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDropping(true);
              }}
              onDragLeave={() => setDropping(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDropping(false);
                const chosen = Array.from(event.dataTransfer.files);
                if (chosen.length > 0) void readFiles(chosen);
              }}
              className={`flex flex-col items-center gap-3 border border-dashed px-5 py-8 text-center text-[0.8125rem] transition-colors duration-200 ease-out ${dropping ? 'border-ink bg-paper' : 'border-faint'}`}
            >
              <p className="max-w-[60ch] text-pretty">
                <b className="block">Drop the skill&apos;s files here</b>
                <span className="text-muted">SKILL.md is needed. Agents get these files exactly as they are.</span>
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" onClick={() => picker.current?.click()}>
                  <Upload aria-hidden className="size-4" strokeWidth={1.5} />
                  Choose files
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setPasting(true);
                    setOpenFile(0);
                  }}
                >
                  Paste the text instead
                </Button>
              </div>
            </div>
          ) : null}
          <div className={noFiles ? 'hidden' : 'border border-line-soft'}>
          {files.fields.map((field, index) => {
            const error = errors.files?.[index];
            const open = openFile === index || error !== undefined;
            const id = `file-${String(index)}`;
            const path = typed[index]?.path ?? '';
            return (
              <fieldset key={field.id} className="min-w-0 border-b border-line-soft">
                <legend className="sr-only">{path || `File ${String(index + 1)}`}</legend>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`${id}-body`}
                  onClick={() => setOpenFile(open ? null : index)}
                  className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2"
                >
                  <span className="min-w-0 flex-1 font-mono font-bold break-all">{path || 'New file'}</span>
                  <span className="num shrink-0 text-xs text-muted">{lineCount(typed[index]?.text ?? '')}</span>
                  {open ? <Minus aria-hidden className="size-4 shrink-0" strokeWidth={1.5} /> : <Plus aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />}
                </button>
                <div id={`${id}-body`} className={open ? 'flex flex-col items-start gap-3 px-5 pt-1 pb-5' : 'hidden'}>
                  {/* SKILL.md keeps its name: every skill needs that file. */}
                  {field.path === MAIN_FILE ? null : (
                    <FormField id={`${id}-path`} label="File name" error={error?.path?.message} className="w-full sm:max-w-sm">
                      {(props) => <Input {...props} autoComplete="off" spellCheck={false} placeholder="examples.md" className="font-mono" {...register(`files.${index}.path`)} />}
                    </FormField>
                  )}
                  <FormField id={`${id}-text`} label={`Text of ${path || 'this file'}`} labelHidden error={error?.text?.message} className="w-full">
                    {(props) => (
                      <Textarea
                        {...props}
                        rows={14}
                        spellCheck={false}
                        placeholder={field.path === MAIN_FILE ? EXAMPLE : undefined}
                        className="resize-y font-mono text-[0.8125rem] leading-relaxed"
                        {...register(`files.${index}.text`)}
                      />
                    )}
                  </FormField>
                  {files.fields.length > 1 ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        files.remove(index);
                        setOpenFile(null);
                      }}
                    >
                      Remove this file
                    </Button>
                  ) : null}
                </div>
              </fieldset>
            );
          })}
            {files.fields.length < MAX_SKILL_FILES ? (
              <div className="flex flex-wrap gap-1 px-1.5 py-1.5">
                <Button type="button" variant="ghost" size="sm" onClick={() => picker.current?.click()}>
                  <Upload aria-hidden className="size-4" strokeWidth={1.5} />
                  Choose more files
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    files.append({ path: '', text: '' });
                    setOpenFile(files.fields.length);
                  }}
                >
                  <Plus aria-hidden className="size-4" strokeWidth={1.5} />
                  Paste another file
                </Button>
              </div>
            ) : null}
          </div>
          <p className="mt-2 text-xs text-red empty:hidden">{errors.files?.message ?? errors.files?.root?.message}</p>
    </>
  );

  const ownerFields = (
          <div className="flex flex-col gap-5">
            <FormField id="skill-name" label="Name" error={errors.name?.message}>
              {(props) => <Input {...props} autoComplete="off" {...register('name')} />}
            </FormField>
            <FormField id="skill-summary" label="In one line" hint="Shown under the name on their Agent page." error={errors.summary?.message}>
              {(props) => <Input {...props} autoComplete="off" {...register('summary')} />}
            </FormField>
            <FormField id="skill-what" label="What it does" hint="In plain words. Their agent reads this to them." error={errors.whatItDoes?.message}>
              {(props) => <Textarea {...props} rows={5} className="resize-y" {...register('whatItDoes')} />}
            </FormField>
            {draft?.live ? null : (
              <FormField id="skill-categories" label="Categories" hint="Choose up to three. Owners find the skill in each one." error={errors.categories?.message}>
                {({ id, 'aria-describedby': describedBy }) => (
                  <Controller
                    control={control}
                    name="categories"
                    render={({ field }) => (
                      <CategoryPicker
                        id={id}
                        aria-describedby={describedBy}
                        none
                        ref={field.ref}
                        chosen={field.value}
                        onChange={(chosen) => {
                          field.onChange(chosen);
                          clearErrors('categories');
                        }}
                        onBlur={field.onBlur}
                      />
                    )}
                  />
                )}
              </FormField>
            )}
            {values.categories.includes('none') && !draft?.live ? (
              <p className="-mt-3 bg-paper p-3 text-[0.8125rem] text-pretty">You can save this skill as a draft. To publish it, ask for a new category to be added to the site first.</p>
            ) : null}
          </div>
  );

  const sourceFields = (
          <div className="flex flex-col gap-5">
            <Controller
              control={control}
              name="origin"
              render={({ field }) => (
                <RadioGroup ref={field.ref} value={field.value} onValueChange={field.onChange} onBlur={field.onBlur} aria-label="Where it came from" className="flex flex-wrap gap-x-5 gap-y-2">
                  <Label htmlFor="origin-copied" className="flex items-center gap-1.5 font-normal">
                    <RadioGroupItem id="origin-copied" value="copied" />
                    Copied and cleaned
                  </Label>
                  <Label htmlFor="origin-team" className="flex items-center gap-1.5 font-normal">
                    <RadioGroupItem id="origin-team" value="team" />
                    Written by our team
                  </Label>
                </RadioGroup>
              )}
            />
            {origin === 'copied' ? (
              <>
                <FormField id="skill-source" label="Address of the original" error={errors.sourceUrl?.message}>
                  {(props) => <Input {...props} type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://" {...register('sourceUrl')} />}
                </FormField>
                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField id="skill-ref" label="Version copied" hint="On GitHub, the commit." error={errors.sourceRef?.message}>
                    {(props) => <Input {...props} autoComplete="off" spellCheck={false} {...register('sourceRef')} />}
                  </FormField>
                  <FormField id="skill-author" label="Author" hint="Owners see this credit." error={errors.author?.message}>
                    {(props) => <Input {...props} autoComplete="off" {...register('author')} />}
                  </FormField>
                </div>
                <FormField id="skill-licence" label="Licence" error={errors.licence?.message}>
                  {(props) => (
                    <Controller
                      control={control}
                      name="licence"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger {...props} ref={field.ref} onBlur={field.onBlur}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {LICENCE_CHOICES.map((choice) => (
                              <SelectItem key={choice} value={choice}>
                                {LICENCE_WORDS[choice] ?? choice}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  )}
                </FormField>
                {licence === 'other' ? (
                  <FormField id="skill-other-licence" label="Name of the licence" error={errors.otherLicence?.message}>
                    {(props) => <Input {...props} autoComplete="off" {...register('otherLicence')} />}
                  </FormField>
                ) : null}
                {licence === 'other' || licence === 'none' ? (
                  <FormField
                    id="skill-permission"
                    label="The author’s written permission"
                    hint="Needed to publish. Who said yes, when, and where it is written. Only admins see it."
                    error={errors.permissionNote?.message}
                  >
                    {(props) => <Textarea {...props} rows={3} className="resize-y" {...register('permissionNote')} />}
                  </FormField>
                ) : null}
                <FormField id="skill-changes" label="What we changed" hint="For example, removed an advert." error={errors.changes?.message}>
                  {(props) => <Textarea {...props} rows={2} className="resize-y" {...register('changes')} />}
                </FormField>
              </>
            ) : null}
          </div>
  );

  const actions = (
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
          {!saves ? 'Continue' : pending ? 'Saving…' : 'Save draft'}
        </Button>
        {draft ? (
          <Button asChild variant="ghost">
            <Link href={`/admin/skills/${draft.id}`}>Cancel</Link>
          </Button>
        ) : step > 0 ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => goTo(step - 1)}>
            Back
          </Button>
        ) : null}
        <p role="alert" className="w-full text-[0.8125rem] text-red empty:hidden">
          {problem ?? (needsFixing(step, errors) ? 'Check the parts marked in red.' : null)}
        </p>
      </div>
  );

  return (
    <>
      {restored ? (
        <div role="status" className="module flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2 text-[0.8125rem]">
          <p>We kept what you filled in last time.</p>
          <Button type="button" variant="text" size="text" className="min-h-8" onClick={onStartAgain}>
            Start again
          </Button>
        </div>
      ) : null}
      <form
        noValidate
        onSubmit={(event) => {
          if (saves) {
            void onSubmit(event);
            return;
          }
          event.preventDefault();
          void goOn();
        }}
      >
        <ol className="module">
          {STEPS.map((item, index) => {
            const open = index === step;
            const later = index > reached;
            const wrong = !open && needsFixing(index, errors);
            return (
              <li key={item.title} className="border-b border-line-soft last:border-b-0">
                <section ref={open ? panel : undefined} tabIndex={-1} aria-labelledby={`step-${String(index)}`} aria-current={open ? 'step' : undefined} className="scroll-mt-4 outline-none">
                  <div className="relative flex items-start gap-3 p-5 sm:px-5">
                    <StepMark number={index + 1} state={open ? 'open' : later ? 'later' : 'done'} />
                    <div className="min-w-0 flex-1 pt-0.5">
                      <h2 id={`step-${String(index)}`} className={`text-base font-bold ${later ? 'text-muted' : ''}`}>
                        {item.title}
                      </h2>
                      {open || later ? null : <p className="mt-0.5 text-[0.8125rem] break-words text-muted">{digest(index, values)}</p>}
                      {wrong ? <p className="mt-0.5 text-[0.8125rem] font-bold text-red">Something here is missing</p> : null}
                    </div>
                    {open || later ? null : (
                      <button
                        type="button"
                        aria-describedby={`step-${String(index)}`}
                        onClick={() => goTo(index)}
                        className="cursor-pointer pt-1 text-[0.8125rem] font-bold underline after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ink"
                      >
                        Change
                      </button>
                    )}
                  </div>
                  <div className={open ? 'px-5 pb-5 sm:pr-5 sm:pl-15' : 'hidden'}>
                    {index === 0 ? fileFields : index === 1 ? ownerFields : sourceFields}
                    {open ? actions : null}
                  </div>
                </section>
              </li>
            );
          })}
        </ol>
      </form>
    </>
  );
}
