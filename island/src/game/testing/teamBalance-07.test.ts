import { describe, expect, it } from 'vitest';
import { runTeamBalance } from './teamBalance.ts';
import type { PlayableId } from '../../core/contracts.ts';

const TEAM: readonly PlayableId[] = ['cinderKit', 'rippleDrake', 'honeyguard'];
const START_SEED = 11000;

describe('all-teams balance 7 (cinderKit+rippleDrake+honeyguard)', () => {
  it('stays between 40% and 75% wins with auto aim (80 seeds)', async () => {
    const res = await runTeamBalance(TEAM, true, 80, START_SEED);
    expect(res.stuck).toBe(0);
    expect(res.runErrors).toBe(0);
    expect(res.finished).toBe(80);
    expect(res.winRate).toBeGreaterThanOrEqual(0.4);
    expect(res.winRate).toBeLessThanOrEqual(0.75);
  }, 60000);
  it('stays between 40% and 75% wins with explicit aim (80 seeds)', async () => {
    const res = await runTeamBalance(TEAM, false, 80, START_SEED);
    expect(res.stuck).toBe(0);
    expect(res.runErrors).toBe(0);
    expect(res.finished).toBe(80);
    expect(res.winRate).toBeGreaterThanOrEqual(0.4);
    expect(res.winRate).toBeLessThanOrEqual(0.75);
  }, 60000);
});
