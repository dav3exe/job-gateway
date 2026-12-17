'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MAIN_FILE, MAX_SKILL_BYTES, MAX_SKILL_FILES } from '@/lib/skill-rules';
import { LICENCE_CHOICES, skillDraftSchema, type SkillDraftInput } from '@/schemas/skill.schema';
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

/**
 * Adds a skill, or changes a draft. The files are pasted or read from disk in the browser and shown as they will be
 * stored; nothing is fetched from the original. The server checks everything again.
 */
export function SkillForm({ draft }: { draft?: { id: string; revision: string; slug: string; values: SkillDraftInput } }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const {
    register,
    control,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<SkillDraftInput>({ resolver: zodResolver(skillDraftSchema), defaultValues: draft?.values ?? EMPTY });
  const files = useFieldArray({ control, name: 'files' });
  const origin = useWatch({ control, name: 'origin' });
  const licence = useWatch({ control, name: 'licence' });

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
  });

  /** Reads the chosen files as text: one with a name that is already here replaces it. */
  const readFiles = async (chosen: File[]) => {
    setProblem(null);
    if (chosen.reduce((total, file) => total + file.size, 0) > MAX_SKILL_BYTES) {
      setProblem(`Those files are too big together: ${String(MAX_SKILL_BYTES / 1000)} KB at most.`);
      return;
    }
    const read = await Promise.all(chosen.map(async (file) => ({ path: file.name, text: await file.text() })));
    const merged = getValues('files').filter((file) => file.text.trim() !== '' && !read.some((next) => next.path === file.path));
    files.replace([...merged, ...read].sort((a, b) => Number(b.path === MAIN_FILE) - Number(a.path === MAIN_FILE)));
  };

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:col-span-12 lg:grid-cols-12">
      <Module title="Files" aside={`${String(files.fields.length)} of ${String(MAX_SKILL_FILES)} at most`} className="min-w-0 lg:col-span-7">
        <p className="max-w-[65ch] p-4 pb-0 text-[0.8125rem] text-pretty">
          Paste or upload the cleaned copy: no promotion, no extra instructions, nothing that runs code. This is exactly what owners&apos; agents will get.
        </p>
        {files.fields.map((field, index) => {
          const error = errors.files?.[index];
          return (
            <fieldset key={field.id} className="flex flex-col gap-3 border-b border-line-soft p-4">
              <legend className="sr-only">File {index + 1}</legend>
              <div className="flex items-end gap-2">
                <FormField id={`file-${String(index)}-path`} label="File name" error={error?.path?.message} className="min-w-0 flex-1">
                  {(props) => <Input {...props} autoComplete="off" spellCheck={false} className="font-mono" {...register(`files.${index}.path`)} />}
                </FormField>
                {files.fields.length > 1 ? (
                  <Button type="button" onClick={() => files.remove(index)} className={error?.path ? 'mb-6' : undefined}>
                    Remove
                    <span className="sr-only"> file {index + 1}</span>
                  </Button>
                ) : null}
              </div>
              <FormField id={`file-${String(index)}-text`} label="Text" error={error?.text?.message}>
                {(props) => (
                  <Textarea
                    {...props}
                    rows={index === 0 ? 18 : 8}
                    spellCheck={false}
                    placeholder={index === 0 ? EXAMPLE : undefined}
                    className="resize-y font-mono text-[0.8125rem] leading-relaxed"
                    {...register(`files.${index}.text`)}
                  />
                )}
              </FormField>
            </fieldset>
          );
        })}
        <div className="flex flex-wrap items-center gap-2 p-4">
          <Button type="button" onClick={() => picker.current?.click()}>
            <Upload aria-hidden className="size-4" strokeWidth={1.5} />
            Upload files
          </Button>
          <Button type="button" disabled={files.fields.length >= MAX_SKILL_FILES} onClick={() => files.append({ path: '', text: '' })}>
            <Plus aria-hidden className="size-4" strokeWidth={1.5} />
            Add an empty file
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
          <p className="w-full text-xs text-red empty:hidden">{errors.files?.message ?? errors.files?.root?.message}</p>
        </div>
      </Module>

      <div className="grid min-w-0 items-start gap-4 sm:gap-6 lg:col-span-5">
        <Module title="What owners see">
          <div className="flex flex-col gap-4 p-4">
            <FormField id="skill-name" label="Name" error={errors.name?.message}>
              {(props) => <Input {...props} autoComplete="off" {...register('name')} />}
            </FormField>
            <FormField id="skill-summary" label="In one line" hint="Shown in the list, under the name." error={errors.summary?.message}>
              {(props) => <Input {...props} autoComplete="off" {...register('summary')} />}
            </FormField>
            <FormField id="skill-what" label="What it does" hint="Plain words, for someone who does not know much about AI. Their agent reads this to them." error={errors.whatItDoes?.message}>
              {(props) => <Textarea {...props} rows={5} className="resize-y" {...register('whatItDoes')} />}
            </FormField>
          </div>
        </Module>

        <Module title="Where it came from">
          <div className="flex flex-col gap-4 p-4">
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
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField id="skill-ref" label="Version copied" hint="For GitHub, the commit." error={errors.sourceRef?.message} className="justify-end">
                    {(props) => <Input {...props} autoComplete="off" spellCheck={false} {...register('sourceRef')} />}
                  </FormField>
                  <FormField id="skill-author" label="Author" hint="Owners see this credit." error={errors.author?.message} className="justify-end">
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
                    hint="Needed before this can be published. Who said yes, when, and where it is written down. Only admins see it."
                    error={errors.permissionNote?.message}
                  >
                    {(props) => <Textarea {...props} rows={3} className="resize-y" {...register('permissionNote')} />}
                  </FormField>
                ) : null}
                <FormField id="skill-changes" label="What we changed" hint="For example, removed an advert for a paid course." error={errors.changes?.message}>
                  {(props) => <Textarea {...props} rows={2} className="resize-y" {...register('changes')} />}
                </FormField>
              </>
            ) : null}
          </div>
        </Module>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
            {pending ? 'Saving…' : 'Save draft'}
          </Button>
          <Button asChild variant="ghost">
            <Link href={draft ? `/admin/skills/${draft.id}` : '/admin'}>Cancel</Link>
          </Button>
          <p role="alert" className="w-full text-[0.8125rem] text-red empty:hidden">
            {problem ?? (Object.keys(errors).length > 0 ? 'Some fields need fixing. They are marked in red.' : null)}
          </p>
        </div>
      </div>
    </form>
  );
}
