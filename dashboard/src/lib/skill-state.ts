import type { SkillState } from './gateway-browser';

/** What the owner can do next with one skill on the Agent page. */
export type SkillAction = 'add' | 'update' | 'remove';

/** One skill's state on the Agent page, in plain words (S2). */
export interface SkillView {
  /** A few words at the right of the row, or null when there is nothing to say yet. */
  label: string | null;
  /** muted: waiting or nothing done; ink: added; alarm: something broke (red, always said in words). */
  tone: 'muted' | 'ink' | 'alarm';
  /** One plain line under the row: what happens next, or why something did not work. */
  note: string | null;
  action: SkillAction | null;
  actionLabel: string | null;
}

const ADD = { action: 'add', actionLabel: 'Add to my agent' } as const;
const REMOVE = { action: 'remove', actionLabel: 'Remove' } as const;
const NONE = { action: null, actionLabel: null } as const;

/** The agent's own words, after ours. */
const withNote = (text: string, note: string | null): string => (note ? `${text} Your agent said: “${note}”` : text);

/**
 * Where a skill stands for this owner's agent, from the gateway's record (none until it was first offered) and the
 * version the catalogue has now. Every state says what it is in words; only a failure is red.
 */
export function skillView(state: SkillState | undefined, catalogueVersion: number): SkillView {
  if (!state || (state.action === 'remove' && state.status === 'removed')) return { label: null, tone: 'muted', note: null, ...ADD };

  if (state.action === 'install') {
    switch (state.status) {
      case 'offered':
        return {
          label: 'Waiting for your agent',
          tone: 'muted',
          note: 'Your agent will explain this skill and ask you in its chat before setting it up. Answer it there.',
          ...NONE,
        };
      case 'installed':
        return catalogueVersion > state.version
          ? { label: 'Added', tone: 'ink', note: `Version ${String(catalogueVersion)} is out. Your agent has version ${String(state.version)}.`, action: 'update', actionLabel: 'Update' }
          : { label: 'Added', tone: 'ink', note: null, ...REMOVE };
      case 'declined':
        return { label: 'You said no', tone: 'muted', note: withNote('Your agent did not add it.', state.note), ...ADD };
      default:
        return { label: 'Didn’t work', tone: 'alarm', note: withNote('Your agent could not add it.', state.note), action: 'add', actionLabel: 'Try again' };
    }
  }

  switch (state.status) {
    case 'offered':
      return { label: 'Waiting for your agent', tone: 'muted', note: 'Your agent will ask you in its chat before removing this skill. Answer it there.', ...NONE };
    case 'declined':
      return { label: 'Added', tone: 'ink', note: withNote('You kept it.', state.note), ...REMOVE };
    default:
      return { label: 'Didn’t work', tone: 'alarm', note: withNote('Your agent could not remove it. It still has it.', state.note), action: 'remove', actionLabel: 'Try again' };
  }
}
