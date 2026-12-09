'use client';

import { useState } from 'react';
import { ScrollTextIcon } from '@/components/icons/scroll-text-icon';
import { InstructionsForm, POLICY_WORDS, type InstructionsFormProps, type SaveResult } from '@/components/instructions-form';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface InstructionsEditorProps extends Pick<InstructionsFormProps, 'id' | 'subject' | 'instructions' | 'sendPolicy' | 'inherits' | 'save'> {
  /**
   * Where the box goes. Default: its own full-width line at the end of a flex-wrap row, pulled up by
   * the row's 4 px gap so a closed box adds no height (the box's own top padding shows when open).
   */
  panelClassName?: string;
}

/**
 * Your instructions for the agent about one chat or site, opened from a small icon button in its row
 * (filled when instructions are set). The form inside is the same one the Gateway page shows open.
 */
export function InstructionsEditor({ id, subject, instructions, sendPolicy, inherits, save, panelClassName = 'order-last basis-full -mt-1' }: InstructionsEditorProps) {
  const effectivePolicy = sendPolicy ?? inherits?.policy ?? 'draft';
  const isSet = Boolean(instructions) || sendPolicy !== null;
  const [open, setOpen] = useState(false);
  /** Each opening starts a fresh form with the saved text. */
  const [openings, setOpenings] = useState(0);
  const [status, setStatus] = useState<SaveResult | null>(null);
  const toggleId = `${id}-toggle`;
  const panelId = `${id}-panel`;
  const stateId = `${id}-state`;

  const show = () => {
    setStatus(null);
    setOpenings((count) => count + 1);
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    // Wait for the box to close before returning focus to the icon.
    requestAnimationFrame(() => document.getElementById(toggleId)?.focus());
  };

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
          <InstructionsForm
            key={openings}
            id={id}
            subject={subject}
            instructions={instructions}
            sendPolicy={sendPolicy}
            inherits={inherits}
            save={save}
            onSaved={(result) => {
              setStatus(result);
              close();
            }}
            onCancel={close}
            autoFocus={open}
            active={open}
          />
        </div>
      </div>
    </>
  );
}
