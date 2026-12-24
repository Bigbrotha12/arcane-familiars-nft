import { describe, expect, it } from 'vitest';
import type { InputFrame } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { HitInfo, StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { CAVES } from '../stages/caves.ts';
import { CAVES_ISLETS } from '../../world/caves/layout.ts';
import type { CavesRule } from '../caves/rule.ts';
import { FIXED_DT } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

class StrikeRule implements StageRule {
  calls: { x: number; z: number; radius: number; damage: number; hit: HitInfo }[] = [];
  result = false;
  reset(): void {}
  update(): void {}
  onStrike(_game: Game, x: number, z: number, radius: number, damage: number, hit: HitInfo): boolean {
    this.calls.push({ x, z, radius, damage, hit });
    return this.result;
  }
}

function setup(rule: StrikeRule) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def: StageDef = { ...MEADOW, createRule: () => rule };
  const game = new GameClass({ world, vfx, audio, stage }, 7, undefined, def);
  game.placeAtIslet(0);
  const frame: InputFrame = createInputFrame();
  frame.aimX = 0;
  frame.aimZ = 1;
  game.frame = frame;
  const h = game.activeHero();
  h.x = 0;
  h.z = 0;
  h.yaw = 0;
  return { game, frame };
}

describe('onStrike hook', () => {
  it('passes the HitInfo from damageCrystalsAt and from hero swings', () => {
    const rule = new StrikeRule();
    const { game, frame } = setup(rule);
    const hit: HitInfo = { heroHit: true, heavy: true, ability: true, dirX: 1, dirZ: 0, castId: 99 };
    game.damageCrystalsAt(1, 2, 3, 4, hit);
    expect(rule.calls).toHaveLength(1);
    expect(rule.calls[0]).toEqual({ x: 1, z: 2, radius: 3, damage: 4, hit });

    rule.calls.length = 0;
    const e = game.spawnEnemy('fernhop', 0, 1.7);
    e.graceT = 0;
    e.state = 'stunned';
    e.stunT = 999;
    e.hp = 500;
    e.maxHp = 500;
    frame.attackHeld = true;
    for (let i = 0; i < 360 && rule.calls.length === 0; i++) {
      game.stepFixed(FIXED_DT);
      e.vx = 0;
      e.vz = 0;
    }
    expect(rule.calls.length).toBeGreaterThan(0);
    const swing = rule.calls[0]!;
    expect(swing.hit.heroHit).toBe(true);
    expect(swing.hit.ability).toBe(false);
    expect(swing.hit.heavy).toBe(false);
    expect(swing.hit.castId).toBe(game.activeHero().attackCastId);
  });

  it('ends a projectile for which onStrike returns true and keeps it when false', () => {
    const rule = new StrikeRule();
    const { game } = setup(rule);
    const make = () =>
      game.spawnProjectile({
        kind: 'heroBolt',
        element: 'light',
        owner: 'hero',
        source: 'bolt',
        x: 0.5,
        y: 0.9,
        z: 0.5,
        dirX: 0,
        dirZ: 1,
        speed: 10,
        radius: 0.3,
        damage: 12,
        maxT: 2,
        homing: 0,
        heavy: true,
        castId: 12,
        ability: false,
      });
    const p1 = make();
    rule.result = true;
    game.updateProjectiles(1 / 60);
    expect(p1.dead).toBe(true);
    expect(game.projectiles).not.toContain(p1);
    expect(rule.calls.at(-1)?.hit.castId).toBe(12);
    expect(rule.calls.at(-1)?.hit.heavy).toBe(true);

    const p2 = make();
    rule.result = false;
    game.updateProjectiles(1 / 60);
    expect(p2.dead).toBe(false);
    expect(game.projectiles).toContain(p2);
  });

  it('lets the caves crystals use onStrike and keeps projectiles flying through them', () => {
    const world = createStubWorld({ layout: CAVES_ISLETS });
    const game = new GameClass(
      { world, vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      11,
      undefined,
      CAVES
    );
    game.placeAtIslet(1);
    const caveRule = game.rule as CavesRule;
    expect(typeof caveRule.onStrike).toBe('function');
    const c = caveRule.crystals.find((x) => x.islet === 1)!;
    game.damageCrystalsAt(c.x, c.z, 0.1, 1, {
      heroHit: true,
      heavy: false,
      ability: false,
      dirX: 0,
      dirZ: 1,
      castId: 3,
    });
    expect(c.lit).toBeGreaterThan(0);
    caveRule.crystals.forEach((x) => {
      if (x.islet === 1) x.lit = 0;
    });
    const p = game.spawnProjectile({
      kind: 'heroBolt',
      element: 'water',
      owner: 'hero',
      source: 'bolt',
      x: c.x,
      y: 0.9,
      z: c.z,
      dirX: 0,
      dirZ: 1,
      speed: 10,
      radius: 0.3,
      damage: 12,
      maxT: 2,
      homing: 0,
    });
    game.updateProjectiles(1 / 60);
    expect(p.dead).toBe(false);
    expect(c.lit).toBeGreaterThan(0);
  });
});
