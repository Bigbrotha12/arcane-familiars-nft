import { describe, expect, it } from 'vitest';
import type { InputFrame } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { FIXED_DT } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

interface Drift {
  readonly vx: number;
  readonly vz: number;
  readonly speedMul: number;
}

class DriftRule implements StageRule {
  drift: Drift | null = null;
  calls = 0;
  private current: Drift | null = null;
  reset(): void {}
  update(): void {}
  heroDrift(_game: Game): Drift | null {
    this.calls++;
    if (!this.drift) {
      this.current = null;
      return null;
    }
    if (
      !this.current ||
      this.current.vx !== this.drift.vx ||
      this.current.vz !== this.drift.vz ||
      this.current.speedMul !== this.drift.speedMul
    ) {
      this.current = { vx: this.drift.vx, vz: this.drift.vz, speedMul: this.drift.speedMul };
      this.drift = this.current;
    }
    return this.current;
  }
}

function setup(rule: DriftRule) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def: StageDef = { ...MEADOW, createRule: () => rule };
  const game = new GameClass({ world, vfx, audio, stage }, 21, undefined, def);
  game.placeAtIslet(0);
  const frame: InputFrame = createInputFrame();
  frame.aimX = 0;
  frame.aimZ = -1;
  game.frame = frame;
  const h = game.activeHero();
  h.x = 0;
  h.z = 0;
  h.yaw = 0;
  for (const other of game.heroes) {
    other.x = 0;
    other.z = 0;
  }
  return { game, frame };
}

function step(game: Game, frames: number): void {
  for (let i = 0; i < frames; i++) game.stepFixed(FIXED_DT);
}

describe('heroDrift hook', () => {
  it('moves a standing hero and never returns a new object per call', () => {
    const rule = new DriftRule();
    rule.drift = { vx: 2, vz: 0, speedMul: 1 };
    const { game } = setup(rule);
    const seen = new Set<Drift>();
    for (let i = 0; i < 60; i++) {
      game.stepFixed(FIXED_DT);
      const d = game.rule?.heroDrift?.(game);
      if (d) seen.add(d);
    }
    expect(seen.size).toBe(1);
    expect(game.activeHero().x).toBeGreaterThan(1.6);
    expect(Math.abs(game.activeHero().z)).toBeLessThan(0.05);
    expect(rule.calls).toBeGreaterThan(0);
  });

  it('scales walking speed by speedMul', () => {
    const base = setup(new DriftRule());
    base.frame.moveX = 1;
    base.frame.moveZ = 0;
    step(base.game, 60);
    const full = base.game.activeHero().x;

    const slowRule = new DriftRule();
    slowRule.drift = { vx: 0, vz: 0, speedMul: 0.5 };
    const slow = setup(slowRule);
    slow.frame.moveX = 1;
    slow.frame.moveZ = 0;
    step(slow.game, 60);
    const half = slow.game.activeHero().x;
    expect(full).toBeGreaterThan(5);
    expect(half).toBeGreaterThan(full * 0.42);
    expect(half).toBeLessThan(full * 0.58);
  });

  it('drifts while attacking', () => {
    const rule = new DriftRule();
    rule.drift = { vx: 3, vz: 0, speedMul: 1 };
    const { game, frame } = setup(rule);
    frame.aimX = 0;
    frame.aimZ = -1;
    frame.attackHeld = true;
    step(game, 30);
    expect(game.activeHero().attacking || game.activeHero().attackHitDone).toBe(true);
    expect(game.activeHero().x).toBeGreaterThan(0.5);
  });

  it('drifts while dodging', () => {
    const rule = new DriftRule();
    rule.drift = { vx: 4, vz: 0, speedMul: 1 };
    const { game, frame } = setup(rule);
    frame.moveX = 0;
    frame.moveZ = -1;
    game.buffers.dodge = 0.2;
    game.stepFixed(FIXED_DT);
    expect(game.activeHero().dodgeActive).toBe(true);
    step(game, 16);
    expect(game.activeHero().x).toBeGreaterThan(0.6);
    expect(game.activeHero().z).toBeLessThan(-1.5);
  });

  it('never moves the hero through a wall', () => {
    const rule = new DriftRule();
    rule.drift = { vx: 30, vz: 0, speedMul: 1 };
    const { game } = setup(rule);
    const h = game.activeHero();
    h.x = 11;
    h.z = 0;
    h.prevX = 11;
    step(game, 60);
    expect(game.world.isWalkable(h.x, h.z)).toBe(true);
    expect(h.x).toBeLessThanOrEqual(11.86);
    expect(h.x).toBeGreaterThan(10.5);
  });

  it('does nothing when the rule has no heroDrift', () => {
    const world = createStubWorld();
    const game = new GameClass(
      { world, vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      22,
      undefined,
      MEADOW
    );
    game.placeAtIslet(0);
    const frame = createInputFrame();
    game.frame = frame;
    const h = game.activeHero();
    const x = h.x;
    const z = h.z;
    step(game, 60);
    expect(h.x).toBe(x);
    expect(h.z).toBe(z);
  });
});
