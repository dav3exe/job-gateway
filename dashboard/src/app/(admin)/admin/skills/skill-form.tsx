'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Minus, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MAIN_FILE, MAX_SKILL_BYTES, MAX_SKILL_FILES, readHead } from '@/lib/skill-rules';
import { LICENCE_CHOICES, skillDraftSchema, unixText, type SkillDraftInput } from '@/schemas/skill.schema';
import { addSkillAction, saveDraftAction } from './actions';

const EMPTY: SkillDraftInput = {
  name: '',
  summary: '',
  whatItDoes: '',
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

/** One thing at a time: the files first, because the rest is written from them. The step bar is each box's heading. */
const STEPS = [
  { title: 'Files', fields: ['files'] },
  { title: 'What owners see', fields: ['name', 'summary', 'whatItDoes'] },
  { title: 'Where it came from', fields: ['origin', 'sourceUrl', 'sourceRef', 'author', 'licence', 'otherLicence', 'permissionNote', 'changes'] },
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

/**
 * Adds a skill, or changes a draft, in three short steps. The files are pasted or read from disk in the browser and
 * shown as they will be stored; nothing is fetched from the original. The server checks everything again. Every step
 * stays mounted, so moving between them loses nothing.
 */
export function SkillForm({ draft }: { draft?: { id: string; revision: string; values: SkillDraftInput } }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  /** The one file whose text is showing. */
  const [openFile, setOpenFile] = useState<number | null>(!draft || draft.values.files.length === 1 ? 0 : null);
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    trigger,
    formState: { errors },
  } = useForm<SkillDraftInput>({ resolver: zodResolver(skillDraftSchema), defaultValues: draft?.values ?? EMPTY });
  const files = useFieldArray({ control, name: 'files' });
  const typed = useWatch({ control, name: 'files' });
  const origin = useWatch({ control, name: 'origin' });
  const licence = useWatch({ control, name: 'licence' });

  // A new step starts at its top, for the eye and for a screen reader.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    panel.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  const goTo = (next: number) => {
    setProblem(null);
    if (!getValues('name')) {
      const head = readHead(getValues('files').find((file) => file.path === MAIN_FILE)?.text ?? '');
      if ('slug' in head) setValue('name', nameFrom(head.slug), { shouldValidate: errors.name !== undefined });
    }
    setStep(next);
  };

  const goOn = async () => {
    if (await trigger(STEPS[step]?.fields, { shouldFocus: true })) goTo(step + 1);
  };

  const onSubmit = handleSubmit((values) => {
    setProblem(null);
    startTransition(async () => {
      const result = draft ? await saveDraftAction(draft.id, draft.revision, values) : await addSkillAction(values);
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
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
    files.replace([...merged, ...read].sort((a, b) => Number(b.path === MAIN_FILE) - Number(a.path === MAIN_FILE)));
    setOpenFile(null);
  };

  /** A draft can be saved from any step; a new skill is saved from the last one. */
  const saves = draft !== undefined || step === LAST_STEP;

  return (
    <form
      noValidate
      className="flex flex-col gap-4 sm:gap-6"
      onSubmit={(event) => {
        if (saves) {
          void onSubmit(event);
          return;
        }
        event.preventDefault();
        void goOn();
      }}
    >
      <nav aria-label="Steps">
        <ol className="grid grid-cols-3 gap-2 sm:gap-3">
          {STEPS.map((item, index) => {
            const current = index === step;
            const wrong = !current && needsFixing(index, errors);
            return (
              <li key={item.title}>
                <button
                  type="button"
                  aria-current={current ? 'step' : undefined}
                  onClick={() => goTo(index)}
                  className={`flex h-full min-h-11 w-full cursor-pointer items-start gap-1.5 border-t-2 pt-2 text-left text-[0.8125rem] text-pretty transition-colors duration-200 ease-out hover:text-ink ${current ? 'border-ink font-bold text-ink' : index < step ? 'border-ink text-ink' : 'border-line text-muted hover:border-faint'}`}
                >
                  <span>
                    {item.title}
                    {wrong ? <span className="block text-xs font-bold text-red">Needs fixing</span> : null}
                  </span>
                  {index < step && !wrong ? <Check aria-hidden className="mt-1 size-4 shrink-0 max-sm:hidden" strokeWidth={1.5} /> : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div ref={panel} tabIndex={-1} role="group" aria-label={`Step ${String(step + 1)} of ${String(STEPS.length)}: ${STEPS[step]?.title ?? ''}`} className="outline-none">
        <div className={step === 0 ? 'module' : 'hidden'}>
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="max-w-[75ch] text-[0.8125rem] text-pretty">Upload the cleaned copy, or paste it below. Agents get exactly these files.</p>
            <Button type="button" onClick={() => picker.current?.click()}>
              <Upload aria-hidden className="size-4" strokeWidth={1.5} />
              Upload files
            </Button>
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
            <p className="text-xs text-red empty:hidden">{errors.files?.message ?? errors.files?.root?.message}</p>
          </div>
          {files.fields.map((field, index) => {
            const error = errors.files?.[index];
            const open = openFile === index || error !== undefined;
            const id = `file-${String(index)}`;
            const path = typed[index]?.path ?? '';
            return (
              <fieldset key={field.id} className="min-w-0 border-t border-line-soft">
                <legend className="sr-only">{path || `File ${String(index + 1)}`}</legend>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`${id}-body`}
                  onClick={() => setOpenFile(open ? null : index)}
                  className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2"
                >
                  <span className="min-w-0 flex-1 font-mono font-bold break-all">{path || 'New file'}</span>
                  <span className="num shrink-0 text-xs text-muted">{lineCount(typed[index]?.text ?? '')}</span>
                  {open ? <Minus aria-hidden className="size-4 shrink-0" strokeWidth={1.5} /> : <Plus aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />}
                </button>
                <div id={`${id}-body`} className={open ? 'flex flex-col items-start gap-3 px-4 pt-1 pb-5' : 'hidden'}>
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
            <div className="border-t border-line-soft px-2.5 py-2">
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
                Add another file
              </Button>
            </div>
          ) : null}
        </div>

        <div className={step === 1 ? 'module' : 'hidden'}>
          <div className="flex flex-col gap-5 p-4">
            <FormField id="skill-name" label="Name" error={errors.name?.message}>
              {(props) => <Input {...props} autoComplete="off" {...register('name')} />}
            </FormField>
            <FormField id="skill-summary" label="In one line" hint="Shown under the name." error={errors.summary?.message}>
              {(props) => <Input {...props} autoComplete="off" {...register('summary')} />}
            </FormField>
            <FormField id="skill-what" label="What it does" hint="In plain words. Their agent reads this to them." error={errors.whatItDoes?.message}>
              {(props) => <Textarea {...props} rows={5} className="resize-y" {...register('whatItDoes')} />}
            </FormField>
          </div>
        </div>

        <div className={step === 2 ? 'module' : 'hidden'}>
          <div className="flex flex-col gap-5 p-4">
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
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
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
          {problem ?? (needsFixing(step, errors) ? 'Some fields need fixing. They are marked in red.' : null)}
        </p>
      </div>
    </form>
  );
}
