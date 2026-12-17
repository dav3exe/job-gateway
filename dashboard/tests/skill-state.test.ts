import { describe, expect, it } from 'vitest';
import type { SkillState } from '@/lib/gateway-browser';
import { skillView } from '@/lib/skill-state';

const state = (over: Partial<SkillState>): SkillState => ({
  slug: 'cover-letters', offerId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d', action: 'install', status: 'offered', version: 1, name: 'Cover letters',
  note: null, offeredAt: '2026-12-17T10:00:00.000Z', reportedAt: null, ...over,
});

describe('where a skill stands for the owner’s agent', () => {
  it('offers Add when it was never offered, or after it was removed', () => {
    for (const current of [undefined, state({ action: 'remove', status: 'removed' })]) {
      expect(skillView(current, 1)).toEqual({ label: null, tone: 'muted', note: null, action: 'add', actionLabel: 'Add to my agent' });
    }
  });

  it('waits for the agent, with no button, and says to answer it in its chat', () => {
    const view = skillView(state({}), 1);
    expect(view).toMatchObject({ label: 'Waiting for your agent', action: null });
    expect(view.note).toContain('ask you in its chat');
    expect(skillView(state({ action: 'remove' }), 1)).toMatchObject({ label: 'Waiting for your agent', action: null });
  });

  it('shows Added with Remove, and Update when the catalogue has a newer version', () => {
    expect(skillView(state({ status: 'installed' }), 1)).toEqual({ label: 'Added', tone: 'ink', note: null, action: 'remove', actionLabel: 'Remove' });
    expect(skillView(state({ status: 'installed' }), 2)).toMatchObject({ label: 'Added', action: 'update', actionLabel: 'Update', note: 'Version 2 is out. Your agent has version 1.' });
  });

  it('keeps the owner’s no, with the agent’s words, and lets them add it after all', () => {
    expect(skillView(state({ status: 'declined', note: 'Maybe next week.' }), 1)).toMatchObject({
      label: 'You said no', tone: 'muted', action: 'add', note: 'Your agent did not add it. Your agent said: “Maybe next week.”',
    });
  });

  it('says a failure in words, in red, with the agent’s reason and Try again', () => {
    expect(skillView(state({ status: 'failed', note: 'No skills folder.' }), 1)).toMatchObject({
      label: 'Didn’t work', tone: 'alarm', action: 'add', actionLabel: 'Try again', note: 'Your agent could not add it. Your agent said: “No skills folder.”',
    });
    expect(skillView(state({ action: 'remove', status: 'failed', note: 'Folder locked.' }), 1)).toMatchObject({ tone: 'alarm', action: 'remove', actionLabel: 'Try again' });
  });

  it('still shows a skill the owner kept as added', () => {
    expect(skillView(state({ action: 'remove', status: 'declined' }), 1)).toMatchObject({ label: 'Added', action: 'remove', note: 'You kept it.' });
  });
});
