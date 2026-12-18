import { describe, expect, it } from 'vitest';
import type { SkillState } from '@/lib/gateway-browser';
import { skillView } from '@/lib/skill-state';

const state = (over: Partial<SkillState>): SkillState => ({
  slug: 'cover-letters', offerId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d', action: 'install', status: 'offered', version: 1, installedVersion: null, name: 'Cover letters',
  note: null, offeredAt: '2026-12-17T10:00:00.000Z', reportedAt: null, ...over,
});
const ADD = { added: false, line: null, action: 'add', actionLabel: 'Add', olderVersion: null };
const REMOVE = { added: true, line: null, action: 'remove', actionLabel: 'Remove', olderVersion: null };

describe('where a skill stands for the owner’s agent', () => {
  it('offers a plain Add when it was never offered, was removed, or the owner said no', () => {
    for (const current of [undefined, state({ action: 'remove', status: 'removed' }), state({ status: 'declined', note: 'Maybe next week.' })]) {
      expect(skillView(current, 1)).toEqual(ADD);
    }
  });

  it('waits for the agent with one sentence and no button', () => {
    expect(skillView(state({}), 1)).toMatchObject({ added: false, action: null, line: 'Your agent will ask you about this in its chat.' });
    expect(skillView(state({ action: 'remove', installedVersion: 1 }), 1)).toMatchObject({ added: true, action: null, line: 'Your agent will ask you in its chat before removing this.' });
  });

  it('lists an added skill with Remove, also when the owner decided to keep it', () => {
    expect(skillView(state({ status: 'installed', installedVersion: 1 }), 1)).toEqual(REMOVE);
    expect(skillView(state({ action: 'remove', status: 'declined', installedVersion: 1 }), 1)).toEqual(REMOVE);
  });

  it('offers Update when the catalogue has a newer version', () => {
    expect(skillView(state({ status: 'installed', installedVersion: 1 }), 2)).toEqual({ added: true, line: null, action: 'update', actionLabel: 'Update', olderVersion: 1 });
  });

  it('keeps a skill under what the agent has while a newer version waits, is declined or fails', () => {
    const newer = { version: 2, installedVersion: 1 };
    expect(skillView(state(newer), 2)).toMatchObject({ added: true, action: null, line: 'Your agent will ask you about the newer version in its chat.' });
    expect(skillView(state({ ...newer, status: 'declined' }), 2)).toMatchObject({ added: true, action: 'update', line: null });
    expect(skillView(state({ ...newer, status: 'failed' }), 2)).toMatchObject({ added: true, action: 'update', actionLabel: 'Try again', line: 'Your agent could not update this.' });
  });

  it('says what went wrong in one sentence, with the agent’s reason, and Try again', () => {
    expect(skillView(state({ status: 'failed', note: 'No skills folder.' }), 1)).toMatchObject({
      added: false, action: 'add', actionLabel: 'Try again', line: 'Your agent could not add this: “No skills folder.”',
    });
    expect(skillView(state({ action: 'remove', status: 'failed', installedVersion: 1 }), 1)).toMatchObject({
      added: true, action: 'remove', actionLabel: 'Try again', line: 'Your agent could not remove this.',
    });
  });
});
