import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

export interface InboxUse {
  /** Find new jobs in job alert emails. */
  alerts: boolean;
  /** Check for replies to applications. */
  replies: boolean;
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

/** What Job Gateway does with an inbox: one checkbox for each, saying in full what ticking it means. */
export function InboxUses({ id, value, onChange, canCheckReplies, error }: InboxUsesProps) {
  const uses = [
    { key: 'alerts', label: 'Find new jobs in my job alert emails', hint: 'These are the emails that sites like LinkedIn and Indeed send you.' },
    ...(canCheckReplies
      ? ([
          {
            key: 'replies',
            label: 'Check for replies to my applications',
            hint: 'Your AI agent reads emails from companies you applied to, and marks the job as an interview, an offer or not selected. The text of those emails goes to your AI provider.',
          },
        ] as const)
      : []),
  ] as const;
  return (
    <fieldset aria-describedby={error ? `${id}-uses-error` : undefined}>
      <legend className="mb-1 text-[0.9375rem] font-bold">What should Job Gateway do with this inbox?</legend>
      {uses.map((use) => (
        <div key={use.key} className="flex items-start gap-2.5 py-1.5">
          <Checkbox
            id={`${id}-${use.key}`}
            aria-describedby={`${id}-${use.key}-hint`}
            checked={value[use.key]}
            onCheckedChange={(checked) => {
              onChange({ ...value, [use.key]: checked === true });
            }}
            className="mt-0.5 size-5"
          />
          <div className="min-w-0">
            <Label htmlFor={`${id}-${use.key}`} className="cursor-pointer text-sm font-bold text-ink">
              {use.label}
            </Label>
            <p id={`${id}-${use.key}-hint`} className="max-w-[72ch] text-xs text-muted">
              {use.hint}
            </p>
          </div>
        </div>
      ))}
      {error ? (
        <p id={`${id}-uses-error`} className="text-xs text-red">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
