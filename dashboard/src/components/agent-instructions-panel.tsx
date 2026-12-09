'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveInstructionsFor } from '@/app/(app)/gateway/actions';
import { InstructionsForm } from '@/components/instructions-form';
import { Module } from '@/components/module';
import { SourcePicture } from '@/components/source-picture';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { InstructionsChoice } from '@/lib/instructions-for';

interface AgentInstructionsPanelProps {
  choices: InstructionsChoice[];
  /** The choice to open with, from /gateway?for= (already checked against the choices). */
  initial: string;
  /** Said once when ?for= named something that is not on the list. */
  notice: string | null;
  className?: string;
}

/**
 * "Instructions for your agent": one editor for everything the agent follows. The For dropdown picks the
 * level (general, an app, or one watched chat, job website or alert inbox) and the choice lives in the URL,
 * so /gateway?for=chat:<id> opens straight on that chat.
 */
export function AgentInstructionsPanel({ choices, initial, notice, className }: AgentInstructionsPanelProps) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  /** Unsaved text or work in progress (recording, polishing, saving): the dropdown waits so nothing is lost. */
  const [locked, setLocked] = useState(false);
  const choice = choices.find((entry) => entry.value === value) ?? choices[0];
  if (!choice) return null;

  const groups = [...new Set(choices.map((entry) => entry.group))];
  const formId = `instructions-${choice.value.replace(/[^a-z0-9]/gi, '-')}`;

  const choose = (next: string) => {
    setValue(next);
    // General is the default, so it stays out of the address.
    router.replace(next === 'general' ? '/gateway' : `/gateway?for=${encodeURIComponent(next)}`, { scroll: false });
  };

  return (
    <Module id="instructions" title="Instructions for your agent" className={className}>
      <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
        <p className="text-xs text-muted">
          General applies to everything: the roles you want, what to avoid, how the agent should work. An app, chat, website or inbox can add its own, which refine the general
          ones. The agent reads them before it works and cannot change them.
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Label htmlFor="instructions-for" className="font-bold">
            For
          </Label>
          <Select value={choice.value} onValueChange={choose} disabled={locked}>
            <SelectTrigger id="instructions-for" className="w-full min-w-0 sm:w-auto sm:min-w-[16rem] sm:max-w-full" aria-describedby={locked ? 'instructions-for-locked' : undefined}>
              <SelectValue />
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
        {notice ? (
          <p role="status" className="text-xs text-muted">
            {notice}
          </p>
        ) : null}
        <InstructionsForm
          key={choice.value}
          id={formId}
          subject={choice.subject}
          instructions={choice.instructions}
          sendPolicy={choice.sendPolicy}
          inherits={choice.inherits}
          save={saveInstructionsFor.bind(null, choice.value)}
          onLockChange={setLocked}
        />
      </div>
    </Module>
  );
}
