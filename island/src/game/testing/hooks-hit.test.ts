import { describe, expect, it } from 'vitest';
import type { EnemyState, InputFrame } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { HitInfo, StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { damageEnemy, staggerEnemy, triggerSteamAt } from '../combat.ts';
import { FIXED_DT, HERO_ORDER } from '../tuning.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

class HitFakeRule implements StageRule {
  hits: { e: EnemyState; hit: HitInfo; source: string }[] = [];
  reactionTargets: EnemyState[] = [];
  reactionEnds: EnemyState[] = [];
  currentSource = '';
  reset(): void {}
  update(): void {}
  onEnemyHit(_game: Game, e: EnemyState, hit: HitInfo): void {
    this.hits.push({ e, hit, source: this.currentSource });
  }
  onReaction(_game: Game, _x: number, _z: number, _element: string, target: EnemyState | null): void {
    if (target) this.reactionTargets.push(target);
  }
  onReactionEnd(_game: Game, target: EnemyState): void {
    this.reactionEnds.push(target);
  }
}

function setup(rule: HitFakeRule, team: readonly PlayableId[] = HERO_ORDER) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def: StageDef = { ...MEADOW, createRule: () => rule };
  const game = new GameClass({ world, vfx, audio, stage }, 42, team, def);
  game.placeAtIslet(0);
  const frame: InputFrame = createInputFrame();
  frame.aimX = 0;
  frame.aimZ = 1;
  game.frame = frame;
  for (const h of game.heroes) {
    h.x = 0;
    h.z = 0;
    h.y = 0;
    h.yaw = 0;
  }
  return { game, frame };
}

function dummy(game: Game, wild: EnemyState['wild'], x: number, z: number, hp = 9999): EnemyState {
  const e = game.spawnEnemy(wild as never, x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.hp = hp;
  e.maxHp = hp;
  return e;
}

describe('HitInfo and onEnemyHit hooks', () => {
  it('gives each melee swing a castId, light steps and a heavy finisher', () => {
    const rule = new HitFakeRule();
    const { game, frame } = setup(rule);
    const e = dummy(game, 'fernhop', 0, 1.7);
    frame.attackHeld = true;
    for (let i = 0; i < 360 && rule.hits.length < 3; i++) {
      game.stepFixed(FIXED_DT);
      e.vx = 0;
      e.vz = 0;
    }
    expect(rule.hits.length).toBeGreaterThanOrEqual(3);
    const hits = rule.hits.slice(0, 3).map((h) => h.hit);
    expect(hits.map((h) => h.heroHit)).toEqual([true, true, true]);
    expect(hits.map((h) => h.ability)).toEqual([false, false, false]);
    expect(hits.map((h) => h.heavy)).toEqual([false, false, true]);
    expect(hits[0].castId).toBeGreaterThan(0);
    expect(hits[1].castId).toBeGreaterThan(hits[0].castId);
    expect(hits[2].castId).toBeGreaterThan(hits[1].castId);
    for (const h of hits) expect(Math.hypot(h.dirX, h.dirZ)).toBeCloseTo(1, 2);
  });

  it('makes every third volley of a one-step ranged familiar heavy with projectile fields', () => {
    const rule = new HitFakeRule();
    const { game, frame } = setup(rule, ['rippleDrake', 'cinderKit', 'cometPup']);
    const e = dummy(game, 'fernhop', 0, 3.5);
    frame.attackHeld = true;
    let sawProjectile = false;
    let projectileHeavy = false;
    let projectileAbility = true;
    let projectileCast = 0;
    for (let i = 0; i < 720 && rule.hits.length < 3; i++) {
      game.stepFixed(FIXED_DT);
      e.vx = 0;
      e.vz = 0;
      const p = game.projectiles.find((x) => x.kind === 'heroBolt' && !x.dead);
      if (p && !sawProjectile) {
        sawProjectile = true;
        projectileHeavy = p.heavy;
        projectileAbility = p.ability;
        projectileCast = p.castId;
      }
    }
    expect(rule.hits.length).toBeGreaterThanOrEqual(3);
    const hits = rule.hits.slice(0, 3).map((h) => h.hit);
    expect(hits.map((h) => h.heavy)).toEqual([false, false, true]);
    expect(hits[0].castId).toBeLessThan(hits[1].castId);
    expect(hits[1].castId).toBeLessThan(hits[2].castId);
    expect(hits.every((h) => h.ability === false && h.heroHit === true)).toBe(true);
    expect(sawProjectile).toBe(true);
    expect(projectileHeavy).toBe(false);
    expect(projectileAbility).toBe(false);
    expect(projectileCast).toBeGreaterThan(0);
  });

  it('marks ability hits with one castId, ability and heavy', () => {
    const rule = new HitFakeRule();
    const { game, frame } = setup(rule);
    const hero = game.activeHero();
    const e = dummy(game, 'fernhop', hero.x + 1.2, hero.z, 9999);
    frame.aimX = 1;
    frame.aimZ = 0;
    frame.qPressed = true;
    game.stepFixed(FIXED_DT);
    frame.qPressed = false;
    const castId = hero.castId;
    expect(castId).toBeGreaterThan(0);
    for (let i = 0; i < 60 && rule.hits.length === 0; i++) {
      game.stepFixed(FIXED_DT);
      e.vx = 0;
      e.vz = 0;
    }
    expect(rule.hits.length).toBeGreaterThan(0);
    const hit = rule.hits[0].hit;
    expect(hit.ability).toBe(true);
    expect(hit.heavy).toBe(true);
    expect(hit.heroHit).toBe(true);
    expect(hit.castId).toBe(castId);
  });

  it('keeps one castId across a lasting thorn patch and reports it as not heroHit', () => {
    const rule = new HitFakeRule();
    const { game, frame } = setup(rule, ['fernhop', 'cinderKit', 'cometPup']);
    const hero = game.activeHero();
    const e = dummy(game, 'fernhop', hero.x + 1.0, hero.z, 9999);
    frame.aimX = 1;
    frame.aimZ = 0;
    frame.cursorX = hero.x + 1.0;
    frame.cursorZ = hero.z;
    frame.ePressed = true;
    game.stepFixed(FIXED_DT);
    frame.ePressed = false;
    const castId = hero.castId;
    expect(castId).toBeGreaterThan(0);
    for (let i = 0; i < 180; i++) {
      game.stepFixed(FIXED_DT);
      e.vx = 0;
      e.vz = 0;
    }
    const thornHits = rule.hits.filter((h) => h.e === e);
    expect(thornHits.length).toBeGreaterThanOrEqual(2);
    for (const h of thornHits) {
      expect(h.hit.ability).toBe(true);
      expect(h.hit.heavy).toBe(true);
      expect(h.hit.heroHit).toBe(false);
      expect(h.hit.castId).toBe(castId);
    }
  });

  it('calls onEnemyHit last only when the enemy lives, passes the reaction target, and ends reactions last', () => {
    const rule = new HitFakeRule();
    const { game } = setup(rule);
    const dying = dummy(game, 'fernhop', 5, 0, 5);
    damageEnemy(game, dying, 50, null, 'test', { heroHit: true, heavy: false, castId: 77 });
    expect(rule.hits.some((h) => h.e === dying)).toBe(false);

    const target = dummy(game, 'fernhop', 6, 0, 500);
    damageEnemy(game, target, 10, 'fire', 'test', { heroHit: true, heavy: false, castId: 78 });
    expect(rule.hits.filter((h) => h.e === target).at(-1)?.hit.castId).toBe(78);
    damageEnemy(game, target, 10, 'water', 'test', { heroHit: true, heavy: false, castId: 79 });
    expect(rule.reactionTargets).toContain(target);
    expect(rule.reactionEnds).toContain(target);
    const targetHits = rule.hits.filter((h) => h.e === target);
    const reactionHits = targetHits.filter((h) => !h.hit.heroHit);
    expect(reactionHits.length).toBeGreaterThan(0);
    for (const h of reactionHits) {
      expect(h.hit.heroHit).toBe(false);
      expect(h.hit.ability).toBe(false);
      expect(h.hit.castId).toBe(0);
    }
    expect(rule.hits.at(-1)?.e).toBe(target);
    expect(rule.reactionEnds.at(-1)).toBe(target);

    rule.reactionEnds.length = 0;
    triggerSteamAt(game, target.x, target.z, 2);
    expect(rule.reactionEnds).toContain(target);
  });

  it('reports burn, thorns-style and retaliation hits with heroHit false in HitInfo', () => {
    const rule = new HitFakeRule();
    const { game } = setup(rule);
    const e = dummy(game, 'fernhop', 7, 0, 500);
    e.burnT = 0.5;
    e.burnDps = 8;
    e.burnTick = 0;
    for (let i = 0; i < 3; i++) game.stepFixed(FIXED_DT);
    const burn = rule.hits.find((h) => h.e === e);
    expect(burn).toBeDefined();
    expect(burn?.hit.heroHit).toBe(false);
    expect(burn?.hit.ability).toBe(false);
    expect(burn?.hit.castId).toBe(0);

    const frozen = dummy(game, 'fernhop', 8, 0, 500);
    frozen.state = 'frozen';
    staggerEnemy(game, frozen, 1);
    expect(frozen.state).toBe('frozen');
  });
});
