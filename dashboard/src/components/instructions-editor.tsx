'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Mic, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { ScrollTextIcon } from '@/components/icons/scroll-text-icon';
import { useAgentTidy } from '@/hooks/use-agent-tidy';
import { useDictation } from '@/hooks/use-dictation';
import type { SendPolicy } from '@/schemas/gateway.schema';
import { instructionsFormSchema, type InstructionsFormInput } from '@/schemas/instructions.schema';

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
  /** The agent's version, when you edited the box before it came back and it could not be swapped in. */
  const [agentVersion, setAgentVersion] = useState<string | null>(null);
  const [tidied, setTidied] = useState(false);

  // Dictated text goes in the box at once, as heard, after what is already there. Your AI agent then
  // tidies it (misheard words, punctuation) and its version replaces those words; check before saving.
  const appendDictation = useCallback(
    (text: string) => {
      const current = getValues('instructions').trim();
      setValue('instructions', current ? `${current} ${text}` : text, { shouldDirty: true });
      setFocus('instructions');
      setTidied(false);
      void tidyWithAgent(text, subject, (better) => {
        const now = getValues('instructions');
        if (now.includes(text)) {
          setValue('instructions', now.replace(text, better), { shouldDirty: true });
          setTidied(true);
        } else {
          setAgentVersion(better);
        }
      });
    },
    [getValues, setValue, setFocus, tidyWithAgent, subject],
  );
  const dictation = useDictation(appendDictation);
  const dictating = dictation.status !== 'idle';
  const typed = useWatch({ control, name: 'instructions' });
  const liveBox = useRef<HTMLDivElement>(null);

  // Keep the newest words in view while the box fills up.
  useEffect(() => {
    if (liveBox.current) liveBox.current.scrollTop = liveBox.current.scrollHeight;
  }, [dictation.liveText]);
  const busy = pending || dictation.status !== 'idle';

  // Opening moves focus into the box; its value was reset to the saved text when it opened.
  useEffect(() => {
    if (open) setFocus('instructions');
  }, [open, setFocus]);

  const show = () => {
    reset(savedValues);
    setStatus(null);
    setAgentVersion(null);
    setTidied(false);
    setOpen(true);
  };

  const close = () => {
    dictation.cancel();
    agentTidy.cancel();
    setOpen(false);
    // Wait for the box to unmount before returning focus to the icon.
    requestAnimationFrame(() => document.getElementById(toggleId)?.focus());
  };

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
      : `Recording. Your words appear in grey ${dictation.engine === 'google' ? 'as you speak' : 'after each pause'}; press the button to finish, or Escape to throw it away.`
    : dictation.status === 'finishing'
      ? 'Writing your last words…'
      : agentTidy.status === 'waiting'
        ? 'Your agent is tidying your words…'
        : tidied
          ? 'Your agent tidied your words. Check them before saving.'
          : agentTidy.note;

  return (
    <>
      <button
        id={toggleId}
        type="button"
        className="icon-btn"
        aria-label="Agent instructions"
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={stateId}
        data-active={isSet ? 'true' : undefined}
        title={`${instructions ? `Agent instructions: ${instructions}` : 'Agent instructions: none yet'}\nSending: the agent ${POLICY_WORDS[effectivePolicy]}${sendPolicy === null && inherits ? ` (following ${inherits.label})` : ''}`}
        onClick={() => {
          if (open) close();
          else show();
        }}
      >
        {/* Stroke 2, heavier than the usual 1.5, so it matches the filled source marks beside it. */}
        <ScrollTextIcon strokeWidth={2} />
      </button>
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
              hint={`In your own words; type, or press Speak and talk for up to 10 minutes (${dictation.engine === 'google' ? 'Chrome sends your voice to Google to turn it into text' : 'English, turned into text on this computer'}); your AI agent then fixes misheard words. The agent follows them and cannot change them. Leave empty to remove them.`}
              error={errors.instructions?.message}
            >
              {(fieldProps) => (
                <>
                  <textarea {...fieldProps} rows={3} hidden={dictating} className="field min-w-[16rem] resize-y" {...register('instructions')} />
                  {/* While you speak, the box shows what you typed in ink and what is being heard in grey; it all turns ink when you stop. */}
                  {dictating ? (
                    <div ref={liveBox} aria-live="polite" className="field max-h-60 min-h-[5.25rem] min-w-[16rem] overflow-y-auto whitespace-pre-wrap">
                      {typed.trim() ? <span>{typed.trim()} </span> : null}
                      <span className="text-muted">{dictation.liveText || (typed.trim() ? '' : `Listening… your words appear here ${dictation.engine === 'google' ? 'as you speak' : 'after each pause'}.`)}</span>
                    </div>
                  ) : null}
                </>
              )}
            </FormField>
            <fieldset className="flex flex-col gap-1" disabled={pending}>
              <legend className="text-[0.8125rem] font-bold">Sending</legend>
              <p className="text-xs text-muted">Applications, emails and messages about {subject}. The gateway itself never sends.</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
                {inherits ? (
                  <label className="flex items-center gap-1.5">
                    <input type="radio" value="inherit" className="size-4 accent-ink" {...register('sendPolicy')} />
                    Follow {inherits.label} (agent {POLICY_WORDS[inherits.policy]})
                  </label>
                ) : null}
                <label className="flex items-center gap-1.5">
                  <input type="radio" value="draft" className="size-4 accent-ink" {...register('sendPolicy')} />
                  Draft only, I approve{inherits ? '' : ' (default)'}
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" value="send" className="size-4 accent-ink" {...register('sendPolicy')} />
                  Agent may send
                </label>
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="btn"
                aria-pressed={recording}
                aria-label={recording ? 'Stop recording and add the text' : 'Dictate instructions'}
                disabled={pending || dictation.status === 'finishing'}
                onClick={() => {
                  if (recording) dictation.stop();
                  else void dictation.start();
                }}
              >
                {recording ? <Square size={16} strokeWidth={1.5} aria-hidden="true" /> : <Mic size={16} strokeWidth={1.5} aria-hidden="true" />}
                {recording ? clock(dictation.seconds) : 'Speak'}
              </button>
              <button type="submit" className="btn" disabled={busy} aria-busy={pending}>
                {pending ? 'Saving…' : 'Save instructions'}
              </button>
              <button type="button" className="btn" disabled={pending} onClick={close}>
                Cancel
              </button>
              {agentVersion ? (
                <button
                  type="button"
                  className="btn"
                  title={agentVersion}
                  onClick={() => {
                    const current = getValues('instructions').trim();
                    setValue('instructions', current ? `${current}

${agentVersion}` : agentVersion, { shouldDirty: true });
                    setAgentVersion(null);
                    setFocus('instructions');
                  }}
                >
                  Add your agent&apos;s version
                </button>
              ) : null}
              <p role="status" className={`text-xs ${dictation.error || (status && !status.ok) ? 'text-red' : 'text-muted'}`}>
                {[dictationNote, dictation.error ?? (status && !status.ok ? status.message : null)].filter(Boolean).join(' ')}
              </p>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
