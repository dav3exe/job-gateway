'use client';

import { useState } from 'react';
import { useInstructionActions } from '@/hooks/use-instruction-actions';
import { InstructionsForm } from '@/components/instructions-form';
import { Module } from '@/components/module';
import { SourcePicture } from '@/components/source-picture';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { instructionsHref } from '@/lib/agent-pages';
import type { InstructionsChoice } from '@/lib/instructions-for';

interface AgentInstructionsPanelProps {
  choices: InstructionsChoice[];
  /** The choice to open with, from ?for= (already checked against the choices). */
  initial: string;
  /**
   * Said when ?for= named a source that is not on the list (not watched any more, removed, or its list did
   * not load). Until the owner picks a choice the editor stays closed, so nothing meant for that one source
   * can be saved as General by mistake.
   */
  notice: string | null;
  /** Speak and Polish; both need the gateway. */
  canSpeak?: boolean;
  /** False on a gateway's copy: General covers chats and emails too, so letting the agent send for it is turned on at the gateway. */
  canSendAll?: boolean;
  className?: string;
}

/**
 * "What you want": one editor for everything the agent follows. The For dropdown picks the
 * level (general, an app, or one watched chat, job website or alert inbox) and the choice lives in the URL,
 * so /agent?view=instructions&for=chat:<id> opens straight on that chat.
 */
export function AgentInstructionsPanel({ choices, initial, notice, canSpeak = true, canSendAll = true, className }: AgentInstructionsPanelProps) {
  const { saveInstructionsFor } = useInstructionActions();
  const [value, setValue] = useState(initial);
  /** Unsaved text or work in progress (recording, polishing, saving): the dropdown waits so nothing is lost. */
  const [locked, setLocked] = useState(false);
  // The panel stays mounted when the address changes, so text typed while a For change is on its way
  // survives the answer. It follows the address only when that names another choice (Back, or a
  // ?for= link on this page) and nothing unsaved is in the box.
  const [seenInitial, setSeenInitial] = useState(initial);
  /** The owner chose from the dropdown since the address named a source that could not be found. */
  const [picked, setPicked] = useState(false);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    if (!locked) setValue(initial);
    setPicked(false);
  }
  // The editor waits for a choice only while it follows the address (no other choice picked, nothing
  // unsaved). A form with unsaved text is never taken away, so its draft and its lock on the dropdown stay
  // together and Save or Cancel are still there to release it.
  //
  // The chosen source can also drop out of the list after it was picked (its list failed to load on the
  // refresh, or it was removed meanwhile). It never falls back to General: the last loaded copy of that
  // source is kept, so its form, any draft in it and its Save stay bound to that source; with no copy the
  // editor waits for a choice like an address that names a missing source.
  const found = choices.find((entry) => entry.value === value);
  const [kept, setKept] = useState<InstructionsChoice | null>(found ?? null);
  if (found && found !== kept) setKept(found);
  const choice = found ?? (kept?.value === value ? kept : null);
  const unresolved = choice === null || (notice !== null && !picked && !locked && value === initial);
  const waitingNotice = notice ?? 'That source could not be found: its list may not have loaded, or it was removed.';

  const groups = [...new Set(choices.map((entry) => entry.group))];

  const choose = (next: string) => {
    setValue(next);
    setPicked(true);
    // General is the default, so it stays out of the address.
    // Only the address changes: nothing on the page has to come from the server again.
    window.history.replaceState(null, '', instructionsHref(next).replace('#instructions', ''));
  };

  return (
    <Module id="instructions" title="What you want" className={className}>
      <div className="flex flex-col gap-4 p-5 text-[0.8125rem]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Label htmlFor="instructions-for" className="font-medium">
            These instructions are for
          </Label>
          {/* An empty value shows the placeholder while the asked-for source could not be found. */}
          <Select value={unresolved || choice === null ? '' : choice.value} onValueChange={choose} disabled={locked}>
            <SelectTrigger id="instructions-for" className="w-full min-w-0 sm:w-auto sm:min-w-[16rem] sm:max-w-full sm:justify-self-start" aria-describedby={locked ? 'instructions-for-locked' : undefined}>
              {/* A source kept from its last loaded copy has no item in the list to show: its name stands in. */}
              <SelectValue placeholder="Choose who these are for">{!found && choice !== null && !unresolved ? choice.label : undefined}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {groups.map((group, index) => (
                <SelectGroup key={group}>
                  {index > 0 ? <SelectSeparator /> : null}
                  <SelectLabel>{group}</SelectLabel>
                  {choices
                    .filter((entry) => entry.group === group)
                    .map((entry) => (
                      <SelectItem key={entry.value} value={entry.value}>
                        <span className="flex min-w-0 items-center gap-1.5">
                          {entry.icon ? <SourcePicture platform={entry.icon} chat={entry.picture?.chat} site={entry.picture?.site} size="sm" decorative /> : null}
                          <span className="truncate">{entry.label}</span>
                          {entry.instructions || entry.sendPolicy ? <span className="sr-only">(has its own instructions)</span> : null}
                        </span>
                      </SelectItem>
                    ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          {locked ? (
            <span id="instructions-for-locked" className="text-xs text-muted">
              Save or cancel your changes to choose another.
            </span>
          ) : null}
        </div>
        {unresolved || choice === null ? (
          <p role="status" className="text-xs text-muted">
            {waitingNotice} Choose who these instructions are for above.
          </p>
        ) : (
          <InstructionsForm
            key={choice.value}
            id={`instructions-${choice.value.replace(/[^a-z0-9]/gi, '-')}`}
            subject={choice.subject}
            instructions={choice.instructions}
            sendPolicy={choice.sendPolicy}
            inherits={choice.inherits}
            save={(input) => saveInstructionsFor(choice.value, input)}
            canSpeak={canSpeak}
            canSend={canSendAll || choice.value !== 'general'}
            onLockChange={setLocked}
          />
        )}
      </div>
    </Module>
  );
}
