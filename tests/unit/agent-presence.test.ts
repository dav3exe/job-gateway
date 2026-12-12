import { describe, expect, it } from 'vitest';
import { AgentPresence, WORKING_MS } from '../../src/lib/agent-presence.js';

/** A clock the test moves by hand. */
function clock(start = '2026-12-11T17:00:00Z') {
  let now = new Date(start).getTime();
  return { now: () => new Date(now), advance: (ms: number) => (now += ms) };
}

describe('AgentPresence: working', () => {
  it('is not working before any agent call', () => {
    expect(new AgentPresence().snapshot()).toMatchObject({ working: false, lastActivityAt: null });
  });

  it('is working right after a call and until WORKING_MS has passed, then not', () => {
    const time = clock();
    const presence = new AgentPresence(time.now);
    presence.noteActivity();
    expect(presence.snapshot()).toMatchObject({ working: true, lastActivityAt: '2026-12-11T17:00:00.000Z' });
    time.advance(WORKING_MS);
    expect(presence.snapshot().working).toBe(true);
    time.advance(1);
    expect(presence.snapshot()).toMatchObject({ working: false, lastActivityAt: '2026-12-11T17:00:00.000Z' });
  });

  it('keeps working separate from listening', () => {
    const presence = new AgentPresence();
    const leave = presence.connect('agent');
    expect(presence.snapshot()).toMatchObject({ listening: 1, working: false });
    leave();
    presence.noteActivity();
    expect(presence.snapshot()).toMatchObject({ listening: 0, working: true });
  });
});
