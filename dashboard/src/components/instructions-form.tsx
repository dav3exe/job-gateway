'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Mic, Square, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { fieldClasses } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAgentTidy } from '@/hooks/use-agent-tidy';
import { useDictation } from '@/hooks/use-dictation';
import { cn } from '@/lib/utils';
import type { SendPolicy } from '@/schemas/gateway.schema';
import { instructionsFormSchema, type InstructionsFormInput, type InstructionsSaveInput } from '@/schemas/instructions.schema';

export type SaveResult = { ok: boolean; message: string };

/** The Sending choices in words: draft means you approve each application or message before it goes out. */
const SENDING_WORDS: Record<SendPolicy, string> = { draft: 'I check it before it goes out', send: 'My agent can send it without asking' };

export interface InstructionsFormProps {
  /** Unique per form on the page; used for element ids. */
  id: string;
  /** What the instructions are about ("C4", "Telegram"), for the box's label. */
  subject: string;
  instructions: string | null;
  /** This level's own send setting; null follows the level above. */
  sendPolicy: SendPolicy | null;
  /**
   * The level above and what it resolves to, for the "Follow" choice ("Telegram", draft). Null for
   * general instructions, which have no level above: there the choice is draft or send only.
   */
  inherits: { label: string; policy: SendPolicy } | null;
  /**
   * A server action bound to the chat, site, inbox or platform. It gets sendPolicy only when it was changed
   * in this form, so an older tab cannot undo a newer Sending choice.
   */
  save: (input: InstructionsSaveInput) => Promise<SaveResult>;
  /** Called after a successful save (the Sources box closes itself). Without it the form stays open with the saved text. */
  onSaved?: (result: SaveResult) => void;
  /** What Cancel does. Without it, Cancel puts the saved text back. */
  onCancel?: () => void;
  /** Told whether the form holds unsaved changes or is busy (recording, polishing, saving), so the page can hold still meanwhile. */
  onLockChange?: (locked: boolean) => void;
  /** Move focus into the box when the form appears. */
  autoFocus?: boolean;
  /** Speak and Polish, which need the gateway; without one you type, or use the keyboard's own voice typing. */
  canSpeak?: boolean;
  /** False where letting the agent send cannot be turned on from here (a gateway's copy, everything). Already on, it can stay or be turned off. */
  canSend?: boolean;
  /** False while the form is hidden: any recording or polishing in progress is stopped. */
  active?: boolean;
}

const clock = (seconds: number) => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * Your instructions for the agent about one chat, site, inbox or platform, with its Sending choice: type,
 * or press Speak and your AI agent polishes the whole text before you save. Only the dashboard (owner key)
 * can save them; the agent reads them and cannot change them.
 */
export function InstructionsForm({ id, subject, instructions, sendPolicy, inherits, save, onSaved, onCancel, onLockChange, autoFocus = false, canSpeak = true, canSend = true, active = true }: InstructionsFormProps) {
  const savedPolicy: InstructionsFormInput['sendPolicy'] = sendPolicy ?? (inherits ? 'inherit' : 'draft');
  const savedValues: InstructionsFormInput = { instructions: instructions ?? '', sendPolicy: savedPolicy };
  /**
   * What this form saved last, for Cancel, until fresh saved values arrive from the page. The page's copy can
   * lag behind a save (its list did not refresh), and Cancel must not bring back text from before the save.
   */
  const [lastSaved, setLastSaved] = useState<{ instructions: string; sendPolicy: InstructionsFormInput['sendPolicy'] | null } | null>(null);
  const [seenSaved, setSeenSaved] = useState({ instructions, sendPolicy });
  if (seenSaved.instructions !== instructions || seenSaved.sendPolicy !== sendPolicy) {
    setSeenSaved({ instructions, sendPolicy });
    setLastSaved(null);
  }
  const [status, setStatus] = useState<SaveResult | null>(null);
  const [pending, startTransition] = useTransition();
  const policyId = `${id}-policy`;
  const sendLocked = !canSend && savedPolicy !== 'send';
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    getValues,
    setValue,
    control,
    formState: { errors, isDirty, dirtyFields },
  } = useForm<InstructionsFormInput>({ resolver: zodResolver(instructionsFormSchema), defaultValues: savedValues });

  const agentTidy = useAgentTidy();
  const tidyWithAgent = agentTidy.tidy;
  /**
   * edit: you are writing; Save keeps the text exactly as it is.
   * agent: your AI agent is polishing the whole text (after you stop speaking, or the tidy button);
   * the box is read-only and Save is locked until its version arrives.
   * review: its version is in the box; Save keeps it, "Keep my words" puts yours back.
   */
  const [phase, setPhase] = useState<'edit' | 'agent' | 'review'>('edit');
  /** The text you sent to the agent, for "Keep my words". */
  const [sentText, setSentText] = useState('');

  /** Sends the whole box to your AI agent; its version comes back into the box before you save. */
  const askAgent = (text: string) => {
    setSentText(text);
    setPhase('agent');
    setStatus(null);
    void (async () => {
      const outcome = await tidyWithAgent(text, subject, (better) => {
        setPhase('review');
        if (better.trim() === text.trim()) {
          setStatus({ ok: true, message: 'Your AI agent found nothing to change. Save when you are ready.' });
          return;
        }
        setValue('instructions', better, { shouldDirty: true });
        setStatus({ ok: true, message: 'Your AI agent tidied up your words. Read them, change anything you like, then save.' });
        setFocus('instructions');
      });
      // No answer: the box is yours again and Save keeps your own words.
      if (outcome === 'failed') {
        setPhase('edit');
        setStatus({ ok: true, message: 'You can save your own words now.' });
      }
    })();
  };

  // When you stop speaking, your words join the box and the whole box goes to your AI agent at once.
  const appendDictation = (text: string) => {
    const current = getValues('instructions').trim();
    const whole = current ? `${current} ${text}` : text;
    setValue('instructions', whole, { shouldDirty: true });
    askAgent(whole);
  };
  const dictation = useDictation(appendDictation);
  const dictating = dictation.status !== 'idle';
  const typed = useWatch({ control, name: 'instructions' });
  const liveBox = useRef<HTMLDivElement>(null);

  // Keep the newest words in view while the box fills up.
  useEffect(() => {
    if (liveBox.current) liveBox.current.scrollTop = liveBox.current.scrollHeight;
  }, [dictation.liveText]);
  const agentWorking = phase === 'agent';
  const busy = pending || dictation.status !== 'idle' || agentWorking;

  useEffect(() => {
    if (autoFocus) setFocus('instructions');
  }, [autoFocus, setFocus]);

  // A recording or a polish must not carry on unseen: stop it when the form is hidden. (Both hooks also
  // stop themselves when the form goes away.)
  const cancelDictation = dictation.cancel;
  const cancelTidy = agentTidy.cancel;
  useEffect(() => {
    if (active) return;
    cancelDictation();
    cancelTidy();
  }, [active, cancelDictation, cancelTidy]);

  const locked = isDirty || busy || phase !== 'edit';
  useEffect(() => {
    onLockChange?.(locked);
  }, [locked, onLockChange]);

  // Typed (or pasted, or voice-typed) text is saved exactly as written.
  const onSubmit = handleSubmit((values) => {
    setStatus(null);
    startTransition(async () => {
      const result = await save(dirtyFields.sendPolicy ? values : { instructions: values.instructions });
      setStatus(result);
      if (!result.ok) return;
      setPhase('edit');
      reset(values);
      // Sending is cached only when this save sent it; otherwise Cancel uses the page's saved choice, which
      // another tab may have changed meanwhile.
      setLastSaved({ instructions: values.instructions, sendPolicy: dirtyFields.sendPolicy ? values.sendPolicy : null });
      onSaved?.(result);
    });
  });

  const cancel = () => {
    dictation.cancel();
    agentTidy.cancel();
    setPhase('edit');
    if (onCancel) {
      onCancel();
      return;
    }
    reset({ instructions: lastSaved?.instructions ?? savedValues.instructions, sendPolicy: lastSaved?.sendPolicy ?? savedValues.sendPolicy });
    setStatus({ ok: true, message: 'Your saved instructions are back.' });
  };

  const recording = dictation.status === 'recording';
  const secondsLeft = dictation.maxSeconds - dictation.seconds;
  const dictationNote = recording
    ? secondsLeft <= 60
      ? `Recording ${clock(dictation.seconds)}. It stops by itself in ${clock(secondsLeft)}; press the button to finish now.`
      : `Recording. Your words appear in grey ${dictation.engine === 'google' ? 'as you speak' : 'after each pause'}; press Stop when you finish and your AI agent polishes the whole text, or Escape to throw it away.`
    : dictation.status === 'finishing'
      ? 'Writing your last words…'
      : agentTidy.note;
  const canTidy = typed.trim() !== '' && !busy;

  return (
    <form
      onSubmit={(event) => void onSubmit(event)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || pending) return;
        // Escape stops a recording first (throwing it away); a second Escape cancels.
        if (dictation.status === 'recording') dictation.cancel();
        else if (onCancel) cancel();
      }}
      noValidate
      className="flex flex-col gap-3 font-normal text-ink"
    >
      {/* The box's purpose is written above it (the For choice, or the row it opened from), so its label is for screen readers. */}
      <FormField id={id} label={`Agent instructions for ${subject}`} labelHidden error={errors.instructions?.message}>
        {(fieldProps) => (
          <>
            <div className="relative" aria-busy={agentWorking}>
              {/* While your AI agent works, a soft shimmer moves across the box and says so; your text stays readable underneath. */}
              {agentWorking ? (
                <span className="agent-shimmer" aria-hidden="true">
                  <span className="agent-shimmer-label">
                    <WandSparkles size={14} strokeWidth={2} aria-hidden="true" />
                    Your AI agent is tidying up your words
                  </span>
                </span>
              ) : null}
              <Textarea
                {...fieldProps}
                // A link to #instructions (the setup checklist's Write them) puts the cursor here.
                data-hash-focus
                rows={5}
                hidden={dictating}
                // Also while saving: the saved text becomes the form's value when the save lands, so anything typed meanwhile would vanish.
                readOnly={agentWorking || pending}
                placeholder="The roles you want, where, what to skip, how to apply…"
                className={`min-w-[16rem] resize-y ${agentWorking ? 'text-muted' : ''}`}
                {...register('instructions')}
              />
            </div>
            {/* While you speak, the box shows what you typed in ink and what is being heard in grey; it all turns ink when you stop. */}
            {dictating ? (
              <div ref={liveBox} aria-live="polite" className={cn(fieldClasses, 'max-h-60 min-h-[6.75rem] min-w-[16rem] overflow-y-auto whitespace-pre-wrap')}>
                {typed.trim() ? <span>{typed.trim()} </span> : null}
                <span className="text-muted">{dictation.liveText || (typed.trim() ? '' : `Listening… your words appear here ${dictation.engine === 'google' ? 'as you speak' : 'after each pause'}.`)}</span>
              </div>
            ) : null}
          </>
        )}
      </FormField>
      <div className="flex flex-col gap-1.5" role="group" aria-labelledby={`${policyId}-label`}>
        <span id={`${policyId}-label`} className="font-medium">
          When your agent writes an application or message
        </span>
        {/* Who sends an application or message: you approve each one first, or the agent sends it itself. */}
        <Controller
          control={control}
          name="sendPolicy"
          render={({ field }) => (
            <RadioGroup
              ref={field.ref}
              name={field.name}
              value={field.value}
              disabled={pending}
              onValueChange={(next) => {
                const parsed = instructionsFormSchema.shape.sendPolicy.safeParse(next);
                if (parsed.success) field.onChange(parsed.data);
              }}
              onBlur={field.onBlur}
              aria-labelledby={`${policyId}-label`}
              className="flex flex-col items-start gap-2"
            >
              {inherits ? (
                <Label htmlFor={`${policyId}-inherit`} className="flex items-center gap-1.5 font-normal">
                  <RadioGroupItem id={`${policyId}-inherit`} value="inherit" />
                  {`Same as ${inherits.label} (${SENDING_WORDS[inherits.policy]})`}
                </Label>
              ) : null}
              <Label htmlFor={`${policyId}-draft`} className="flex items-center gap-1.5 font-normal">
                <RadioGroupItem id={`${policyId}-draft`} value="draft" />
                {SENDING_WORDS.draft}
              </Label>
              <Label htmlFor={`${policyId}-send`} className="flex items-center gap-1.5 font-normal">
                <RadioGroupItem id={`${policyId}-send`} value="send" disabled={sendLocked} aria-describedby={sendLocked ? `${policyId}-locked` : undefined} />
                {SENDING_WORDS.send}
              </Label>
            </RadioGroup>
          )}
        />
        {sendLocked ? (
          <p id={`${policyId}-locked`} className="text-xs text-muted">
            Turn on &ldquo;{SENDING_WORDS.send}&rdquo; on the computer that runs your gateway: for everything, it covers your chats and emails too.
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="submit" variant="primary" disabled={busy} aria-busy={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        {agentWorking ? (
          // Where Speak was: what happens next.
          <span className="inline-flex min-h-9 items-center px-1 text-[0.8125rem] font-bold text-muted">You can save when it&apos;s done</span>
        ) : canSpeak ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  aria-pressed={recording}
                  aria-label={recording ? 'Stop recording. Your AI agent then tidies the whole text' : 'Speak your instructions'}
                  disabled={pending || dictation.status === 'finishing'}
                  onClick={() => {
                    if (recording) dictation.stop();
                    else void dictation.start();
                  }}
                >
                  {recording ? <Square size={16} strokeWidth={1.5} aria-hidden="true" /> : <Mic size={16} strokeWidth={1.5} aria-hidden="true" />}
                  {recording ? clock(dictation.seconds) : <>Speak<span className="max-sm:hidden"> instead of typing</span></>}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {dictation.engine === 'google'
                  ? 'Talk for up to 10 minutes. Chrome sends your voice to Google to turn it into text, then your AI agent tidies it up.'
                  : 'Talk in English for up to 10 minutes. It is turned into text on this computer, then your AI agent tidies it up.'}
              </TooltipContent>
            </Tooltip>
            {/* For typed or voice-typed (Win+H) text you want polished too. The span carries the hint: a disabled button gets no pointer events. */}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Have your AI agent tidy up this text"
                    disabled={!canTidy}
                    onClick={() => {
                      askAgent(typed.trim());
                    }}
                  >
                    <WandSparkles size={16} strokeWidth={2} aria-hidden="true" />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>Have your AI agent tidy up this text</TooltipContent>
            </Tooltip>
          </>
        ) : null}
        {agentWorking ? (
          <Button
            type="button"
            onClick={() => {
              agentTidy.cancel();
              setPhase('edit');
              setStatus({ ok: true, message: 'Stopped. Your own words stay in the box.' });
            }}
          >
            Stop waiting
          </Button>
        ) : null}
        {phase === 'review' ? (
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              setValue('instructions', sentText, { shouldDirty: true });
              setPhase('edit');
              setStatus({ ok: true, message: 'Your own words are back.' });
              setFocus('instructions');
            }}
          >
            Keep my words
          </Button>
        ) : null}
        {onCancel || locked ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={cancel}>
            Cancel
          </Button>
        ) : null}
        <p role="status" className={`basis-full text-xs empty:hidden ${dictation.error || (status && !status.ok) ? 'text-red' : 'text-muted'}`}>
          {[dictationNote, dictation.error ?? status?.message ?? null].filter(Boolean).join(' ')}
        </p>
      </div>
    </form>
  );
}
