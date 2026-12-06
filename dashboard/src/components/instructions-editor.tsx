'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Mic, Square, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { ScrollTextIcon } from '@/components/icons/scroll-text-icon';
import { fieldClasses } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAgentTidy } from '@/hooks/use-agent-tidy';
import { cn } from '@/lib/utils';
import { useDictation } from '@/hooks/use-dictation';
import type { SendPolicy } from '@/schemas/gateway.schema';
import { instructionsFormSchema, type InstructionsFormInput } from '@/schemas/instructions.schema';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

type SaveResult = { ok: boolean; message: string };

interface InstructionsEditorProps {
  /** Unique per editor on the page; used for element ids. */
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
  /** A server action bound to the chat, site or platform. */
  save: (input: InstructionsFormInput) => Promise<SaveResult>;
  /**
   * Where the box goes. Default: its own full-width line at the end of a flex-wrap row, pulled up by
   * the row's 4 px gap so a closed box adds no height (the box's own top padding shows when open).
   */
  panelClassName?: string;
}

const POLICY_WORDS: Record<SendPolicy, string> = { draft: 'drafts for you to approve', send: 'may send' };

const clock = (seconds: number) => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * Your instructions for the agent about one chat, site or platform. A small icon button sits in the
 * row (filled when instructions are set); it opens the box, where you can type or dictate. Only the
 * dashboard (owner key) can save them; the agent reads them and cannot change them.
 */
export function InstructionsEditor({ id, subject, instructions, sendPolicy, inherits, save, panelClassName = 'order-last basis-full -mt-1' }: InstructionsEditorProps) {
  const savedPolicy: InstructionsFormInput['sendPolicy'] = sendPolicy ?? (inherits ? 'inherit' : 'draft');
  const savedValues: InstructionsFormInput = { instructions: instructions ?? '', sendPolicy: savedPolicy };
  const effectivePolicy = sendPolicy ?? inherits?.policy ?? 'draft';
  const isSet = Boolean(instructions) || sendPolicy !== null;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<SaveResult | null>(null);
  const [pending, startTransition] = useTransition();
  const toggleId = `${id}-toggle`;
  const panelId = `${id}-panel`;
  const stateId = `${id}-state`;
  const policyLabelId = `${id}-policy-label`;
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    getValues,
    setValue,
    control,
    formState: { errors },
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
        setStatus({ ok: true, message: 'Your AI agent polished your words. Read them, change anything you like, then save.' });
        setFocus('instructions');
      });
      // No answer: the box is yours again and Save keeps your own words.
      if (outcome === 'failed') {
        setPhase('edit');
        setStatus({ ok: true, message: 'Save is open again with your own words.' });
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

  // Opening moves focus into the box; its value was reset to the saved text when it opened.
  useEffect(() => {
    if (open) setFocus('instructions');
  }, [open, setFocus]);

  const show = () => {
    reset(savedValues);
    setStatus(null);
    setPhase('edit');
    setOpen(true);
  };

  const close = () => {
    dictation.cancel();
    agentTidy.cancel();
    setPhase('edit');
    setOpen(false);
    // Wait for the box to unmount before returning focus to the icon.
    requestAnimationFrame(() => document.getElementById(toggleId)?.focus());
  };

  // Typed (or pasted, or voice-typed) text is saved exactly as written.
  const onSubmit = handleSubmit((values) => {
    setStatus(null);
    startTransition(async () => {
      const result = await save(values);
      setStatus(result);
      if (result.ok) close();
    });
  });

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
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            id={toggleId}
            type="button"
            className="icon-btn"
            aria-label="Agent instructions"
            aria-expanded={open}
            aria-controls={panelId}
            aria-describedby={stateId}
            data-active={isSet ? 'true' : undefined}
            onClick={() => {
              if (open) close();
              else show();
            }}
          >
            {/* Stroke 2, heavier than the usual 1.5, so it matches the filled source marks beside it. */}
            <ScrollTextIcon strokeWidth={2} />
          </button>
        </TooltipTrigger>
        <TooltipContent>{`${instructions ? `Agent instructions: ${instructions}` : 'Agent instructions: none yet'}\nSending: the agent ${POLICY_WORDS[effectivePolicy]}${sendPolicy === null && inherits ? ` (following ${inherits.label})` : ''}`}</TooltipContent>
      </Tooltip>
      <span id={stateId} className="sr-only">
        {`${instructions ? 'Instructions set' : 'No instructions yet'}. The agent ${POLICY_WORDS[effectivePolicy]}.`}
      </span>
      {!open && status ? (
        <span role="status" className={`text-xs ${status.ok ? 'text-muted' : 'text-red'}`}>
          {status.message}
        </span>
      ) : null}

      {/* Slides open and closed like the voice note player (grid rows 0fr to 1fr, 200 ms ease-out); inert while closed. */}
      <div id={panelId} className={`${panelClassName} grid transition-[grid-template-rows] duration-200 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden" inert={!open}>
          <form
            onSubmit={(event) => void onSubmit(event)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || pending) return;
              // Escape stops a recording first (throwing it away); a second Escape closes the box.
              if (dictation.status === 'recording') dictation.cancel();
              else close();
            }}
            noValidate
            className="flex flex-col gap-2 pt-1 font-normal text-ink"
          >
            <FormField
              id={id}
              label={`Agent instructions for ${subject}`}
              hint={`In your own words. Typed text is saved exactly as you write it. Press Speak and talk for up to 10 minutes (${dictation.engine === 'google' ? 'Chrome sends your voice to Google to turn it into text' : 'English, turned into text on this computer'}); when you press Stop, your AI agent polishes the whole box, and you check its version before saving. The wand polishes typed or voice-typed text the same way. The agent follows these instructions and cannot change them. Leave empty to remove them.`}
              error={errors.instructions?.message}
            >
              {(fieldProps) => (
                <>
                  <div className="relative" aria-busy={agentWorking}>
                    {/* While your AI agent works, a soft shimmer moves across the box and says so; your text stays readable underneath. */}
                    {agentWorking ? (
                      <span className="agent-shimmer" aria-hidden="true">
                        <span className="agent-shimmer-label">
                          <WandSparkles size={14} strokeWidth={2} aria-hidden="true" />
                          Your AI agent is polishing your words
                        </span>
                      </span>
                    ) : null}
                    <Textarea
                      {...fieldProps}
                      rows={3}
                      hidden={dictating}
                      readOnly={agentWorking}
                      className={`min-w-[16rem] resize-y ${agentWorking ? 'text-muted' : ''}`}
                      {...register('instructions')}
                    />
                  </div>
                  {/* While you speak, the box shows what you typed in ink and what is being heard in grey; it all turns ink when you stop. */}
                  {dictating ? (
                    <div ref={liveBox} aria-live="polite" className={cn(fieldClasses, 'max-h-60 min-h-[5.25rem] min-w-[16rem] overflow-y-auto whitespace-pre-wrap')}>
                      {typed.trim() ? <span>{typed.trim()} </span> : null}
                      <span className="text-muted">{dictation.liveText || (typed.trim() ? '' : `Listening… your words appear here ${dictation.engine === 'google' ? 'as you speak' : 'after each pause'}.`)}</span>
                    </div>
                  ) : null}
                </>
              )}
            </FormField>
            <fieldset className="flex flex-col gap-1" disabled={pending}>
              <legend id={policyLabelId} className="text-[0.8125rem] font-bold">Sending</legend>
              <p className="text-xs text-muted">Applications, emails and messages about {subject}. The gateway itself never sends.</p>
              <Controller
                control={control}
                name="sendPolicy"
                render={({ field }) => (
                  <RadioGroup
                    ref={field.ref}
                    name={field.name}
                    value={field.value}
                    onValueChange={(next) => {
                      const parsed = instructionsFormSchema.shape.sendPolicy.safeParse(next);
                      if (parsed.success) field.onChange(parsed.data);
                    }}
                    onBlur={field.onBlur}
                    aria-labelledby={policyLabelId}
                    className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]"
                  >
                    {inherits ? (
                      <Label htmlFor={`${id}-policy-inherit`} className="flex items-center gap-1.5 font-normal">
                        <RadioGroupItem id={`${id}-policy-inherit`} value="inherit" />
                        Follow {inherits.label} (agent {POLICY_WORDS[inherits.policy]})
                      </Label>
                    ) : null}
                    <Label htmlFor={`${id}-policy-draft`} className="flex items-center gap-1.5 font-normal">
                      <RadioGroupItem id={`${id}-policy-draft`} value="draft" />
                      Draft only, I approve{inherits ? '' : ' (default)'}
                    </Label>
                    <Label htmlFor={`${id}-policy-send`} className="flex items-center gap-1.5 font-normal">
                      <RadioGroupItem id={`${id}-policy-send`} value="send" />
                      Agent may send
                    </Label>
                  </RadioGroup>
                )}
              />
            </fieldset>
            <div className="flex flex-wrap items-center gap-1.5">
              {agentWorking ? (
                // Where Speak was: what happens next, so it adds to the label in the box instead of repeating it.
                <span className="inline-flex min-h-9 items-center px-1 text-[0.8125rem] font-bold text-muted">Save unlocks when it&apos;s done</span>
              ) : (
                <>
                  <Button
                    type="button"
                    
                    aria-pressed={recording}
                    aria-label={recording ? 'Stop recording; your AI agent then polishes the whole text' : 'Dictate instructions'}
                    disabled={pending || dictation.status === 'finishing'}
                    onClick={() => {
                      if (recording) dictation.stop();
                      else void dictation.start();
                    }}
                  >
                    {recording ? <Square size={16} strokeWidth={1.5} aria-hidden="true" /> : <Mic size={16} strokeWidth={1.5} aria-hidden="true" />}
                    {recording ? clock(dictation.seconds) : 'Speak'}
                  </Button>
                  {/* For typed or voice-typed (Win+H) text you want polished too. */}
                  {/* The span carries the hint: a disabled button gets no pointer events of its own. */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          type="button"
                          className="px-2.5"
                          aria-label="Polish this text with your AI agent"
                          disabled={!canTidy}
                          onClick={() => {
                            askAgent(typed.trim());
                          }}
                        >
                          <WandSparkles size={16} strokeWidth={2} aria-hidden="true" />
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>Polish this text with your AI agent</TooltipContent>
                  </Tooltip>
                </>
              )}
              <Button type="submit" disabled={busy} aria-busy={pending}>
                {pending ? 'Saving…' : 'Save instructions'}
              </Button>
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
              <Button type="button" disabled={pending} onClick={close}>
                Cancel
              </Button>
              <p role="status" className={`text-xs ${dictation.error || (status && !status.ok) ? 'text-red' : 'text-muted'}`}>
                {[dictationNote, dictation.error ?? status?.message ?? null].filter(Boolean).join(' ')}
              </p>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
