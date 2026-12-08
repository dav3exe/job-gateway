import { describe, expect, it } from 'vitest';
import { sweepInfo, wantsSweep, type SweepFields } from '../../src/lib/sweep.js';

const NOW = new Date('2026-12-07T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

function site(overrides: Partial<SweepFields> = {}): SweepFields {
  return { enabled: true, needsOwner: false, sweepEveryHours: 6, lastCheckedAt: hoursAgo(2), sweepRequestedAt: null, createdAt: hoursAgo(100), ...overrides };
}

describe('sweepInfo', () => {
  it('is scheduled until the interval has passed, with the next due time', () => {
    const info = sweepInfo(site(), NOW);
    expect(info).toEqual({ state: 'scheduled', everyHours: 6, nextDueAt: hoursAgo(-4).toISOString(), overdueMinutes: 0 });
    expect(wantsSweep(info.state)).toBe(false);
  });

  it('is due for the first hour after the interval, then overdue', () => {
    expect(sweepInfo(site({ lastCheckedAt: hoursAgo(6.5) }), NOW).state).toBe('due');
    const late = sweepInfo(site({ lastCheckedAt: hoursAgo(9) }), NOW);
    expect(late.state).toBe('overdue');
    expect(late.overdueMinutes).toBe(180);
  });

  it('says never for a site no agent has swept', () => {
    const info = sweepInfo(site({ lastCheckedAt: null }), NOW);
    expect(info.state).toBe('never');
    expect(wantsSweep(info.state)).toBe(true);
  });

  it('is paused when the site is off, whatever else is set', () => {
    expect(sweepInfo(site({ enabled: false, lastCheckedAt: null, needsOwner: true }), NOW)).toEqual({ state: 'paused', everyHours: 6, nextDueAt: null, overdueMinutes: 0 });
  });

  it('asks the owner when the last check needed them, until they press Sweep now', () => {
    expect(sweepInfo(site({ needsOwner: true, lastCheckedAt: hoursAgo(10) }), NOW).state).toBe('needs_you');
    expect(sweepInfo(site({ needsOwner: true, sweepRequestedAt: hoursAgo(0.1) }), NOW).state).toBe('due');
  });

  it('makes a recently swept site due at once on Sweep now, and ignores a request older than the last sweep', () => {
    expect(sweepInfo(site({ sweepRequestedAt: hoursAgo(0.1) }), NOW).state).toBe('due');
    expect(sweepInfo(site({ sweepRequestedAt: hoursAgo(3) }), NOW).state).toBe('scheduled');
  });
});
