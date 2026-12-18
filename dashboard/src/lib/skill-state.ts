import type { SkillState } from './gateway-browser';

/** What the owner can do next with one skill on the Agent page. */
export type SkillAction = 'add' | 'update' | 'remove';

/** One skill on the Agent page (S2): which group it is in, its one button, and a sentence only when one is needed. */
export interface SkillView {
  /** The agent has it, so it is listed under "Your agent has". */
  added: boolean;
  /** One plain sentence under the skill while the agent has to ask the owner, or after something did not work. */
  line: string | null;
  /** The one button, or null while waiting for the agent. */
  action: SkillAction | null;
  actionLabel: string | null;
  /** The version the agent has, when the catalogue has a newer one. */
  olderVersion: number | null;
}

/** Our sentence, with the agent's own reason when it gave one. */
const because = (text: string, note: string | null): string => (note ? `${text}: “${note}”` : `${text}.`);

/**
 * Where a skill stands for this owner's agent, from the gateway's record (none until it was first offered) and the
 * version the catalogue has now. A no from the owner needs no words: the skill simply stays where it was.
 */
export function skillView(state: SkillState | undefined, catalogueVersion: number): SkillView {
  const has = state?.installedVersion ?? null;
  const olderVersion = has !== null && catalogueVersion > has ? has : null;
  const base = { added: has !== null, olderVersion };

  if (state?.status === 'offered') {
    const line =
      state.action === 'remove'
        ? 'Your agent will ask you in its chat before removing this.'
        : has === null
          ? 'Your agent will ask you about this in its chat.'
          : 'Your agent will ask you about the newer version in its chat.';
    return { ...base, line, action: null, actionLabel: null };
  }
  if (state?.status === 'failed') {
    if (state.action === 'remove') return { ...base, line: because('Your agent could not remove this', state.note), action: 'remove', actionLabel: 'Try again' };
    const line = because(has === null ? 'Your agent could not add this' : 'Your agent could not update this', state.note);
    return { ...base, line, action: has === null ? 'add' : 'update', actionLabel: 'Try again' };
  }
  if (has === null) return { ...base, line: null, action: 'add', actionLabel: 'Add' };
  if (olderVersion !== null) return { ...base, line: null, action: 'update', actionLabel: 'Update' };
  return { ...base, line: null, action: 'remove', actionLabel: 'Remove' };
}
