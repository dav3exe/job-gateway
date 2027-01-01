import type { ReactNode } from 'react';
import { ReadMore } from '@/components/read-more';
import { Reveal } from '@/components/reveal';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

export interface InboxUse {
  /** Find new jobs in job alert emails. */
  alerts: boolean;
  /** Check for replies to applications. */
  replies: boolean;
  /** With replies: also show answers that name no company. Left out where the gateway cannot, or it is not asked yet. */
  unnamed?: boolean;
}

interface InboxUsesProps {
  /** Starts the ids of the controls, so several can be on one page. */
  id: string;
  value: InboxUse;
  onChange: (value: InboxUse) => void;
  /** Older gateways cannot check for replies: the choice is then left out. */
  canCheckReplies: boolean;
  error?: string | undefined;
}

/** What Job Gateway does with an inbox: one checkbox for each, with a short hint that opens to the full one. */
export function InboxUses({ id, value, onChange, canCheckReplies, error }: InboxUsesProps) {
  return (
    <fieldset aria-describedby={error ? `${id}-uses-error` : undefined}>
      <legend className="mb-3 text-[1.0625rem] font-bold">What should Job Gateway do with this inbox?</legend>
      <Use id={`${id}-alerts`} label="Find new jobs in my job alert emails" checked={value.alerts} onChange={(alerts) => { onChange({ ...value, alerts }); }}>
        Emails that sites like LinkedIn and Indeed send you.
      </Use>
      {canCheckReplies ? (
        <Use id={`${id}-replies`} label="Check for replies to my applications" checked={value.replies} onChange={(replies) => { onChange({ ...value, replies }); }}>
          <ReadMore lead="Finds emails from companies you applied to">
            They show under Applied on the Jobs page, with the job they are about. If you use an AI agent, it reads them for you, and your AI provider receives their text.
          </ReadMore>
        </Use>
      ) : null}
      {canCheckReplies && value.unnamed !== undefined ? (
        <Reveal open={value.replies}>
          <div className="pl-8.5">
            <Use id={`${id}-unnamed`} label="Also show replies that don't name the company" checked={value.unnamed} onChange={(unnamed) => { onChange({ ...value, unnamed }); }}>
              <ReadMore lead="For companies that answer through a hiring service">
                We open emails from these services that look like an answer, then ask you which job each one is about. Some may be for jobs you applied to without Job Gateway. If you use an AI agent, it reads and matches them for you, and your AI provider receives their text.
              </ReadMore>
            </Use>
          </div>
        </Reveal>
      ) : null}
      {error ? (
        <p id={`${id}-uses-error`} className="text-xs text-red">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function Use({ id, label, checked, onChange, children }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 py-3">
      <Checkbox
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={(next) => {
          onChange(next === true);
        }}
        className="mt-0.5 size-5"
      />
      <div className="min-w-0">
        <Label htmlFor={id} className="cursor-pointer text-[0.9375rem] font-bold text-ink">
          {label}
        </Label>
        <div id={`${id}-hint`} className="mt-1 max-w-[72ch] text-sm leading-relaxed text-muted">
          {children}
        </div>
      </div>
    </div>
  );
}
