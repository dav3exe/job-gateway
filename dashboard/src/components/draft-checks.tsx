import type { DraftCheck } from '@/schemas/gateway.schema';
import { Button } from '@/components/ui/button';

/** Plain names for the gateway's writing rules (src/lib/writing-checks.ts); an unknown rule shows as written. */
const RULE_NAMES: Record<string, string> = {
  placeholder: 'Blank left in',
  chat_leftover: 'Assistant’s words left in',
  too_short: 'Very short',
  stock_phrase: 'Stock phrase',
  ai_word: 'Overused AI word',
  hype: 'Empty claim',
  not_only_but_also: '“Not only… but also”',
  dash: 'Dash',
  emoji: 'Emoji',
  exclamations: 'Exclamation marks',
  too_long: 'Long',
};

const nameOf = (rule: string) => RULE_NAMES[rule] ?? rule;

export const hasMustFix = (checks: readonly DraftCheck[]) => checks.some((check) => check.level === 'must_fix');

/** The findings as a note for the agent, for "Send back with these" (the note field's limit is 2,000). */
export function checksAsNote(checks: readonly DraftCheck[]): string {
  const lines = checks.map((check) => `- ${nameOf(check.rule)}${check.quote ? ` ("${check.quote}")` : ''}: ${check.hint}`);
  return `Please fix these and save it again:\n${lines.join('\n')}`.slice(0, 2000);
}

interface DraftChecksProps {
  checks: readonly DraftCheck[];
  /** Opens the send-back form with the findings as the note; left out where sending back is not offered. */
  onSendBack?: () => void;
  disabled?: boolean;
}

/**
 * What the gateway's writing checks found in the draft. "Must fix" items (a blank like [Company], the
 * assistant's own words) stop approval until they are gone; the rest are for you to judge.
 */
export function DraftChecks({ checks, onSendBack, disabled = false }: DraftChecksProps) {
  if (checks.length === 0) return null;
  const mustFix = checks.filter((check) => check.level === 'must_fix').length;
  const worth = checks.length - mustFix;
  const summary = [mustFix ? `${String(mustFix)} to fix before it can go` : '', worth ? `${String(worth)} worth a look` : ''].filter(Boolean).join(', ');

  return (
    <div className="flex flex-col gap-1.5 border-l-2 border-line pl-2.5 text-[0.8125rem]">
      <p>
        <span className="font-bold">Writing check: </span>
        <span className={mustFix ? 'text-red' : 'text-muted'}>{summary}</span>
      </p>
      <ul className="flex flex-col gap-1">
        {checks.map((check, index) => (
          <li key={`${check.rule}-${String(index)}`} className="break-words">
            <span className={check.level === 'must_fix' ? 'font-bold text-red' : 'font-bold'}>{nameOf(check.rule)}</span>
            {check.quote ? <> <span className="bg-paper px-1">“{check.quote}”</span></> : null}
            <span className="text-muted"> {check.hint}</span>
          </li>
        ))}
      </ul>
      {onSendBack ? (
        <div>
          <Button type="button" disabled={disabled} onClick={onSendBack}>
            Send back with these
          </Button>
        </div>
      ) : null}
    </div>
  );
}
