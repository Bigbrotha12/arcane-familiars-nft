import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { TestHarness } from './helpers.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { FIXED_DT, HERO_ORDER, TUNING } from '../tuning.ts';
import { FROST } from '../stages/frost.ts';
import type { HitInfo, StageDef } from '../stages/types.ts';
import { createFrostRule } from '../frost/rule.ts';
import type { FrostRule } from '../frost/rule.ts';
import { RULE_TUNING } from '../frost/tuning-rule.ts';
import { FROST_ISLETS, FROST_SNOWMAN } from '../../world/frost/layout.ts';
import { freezeEnemy, launchBlock, raiseSentinels } from '../frost/shared.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { damageEnemy, handleEnemyDeath, startWaver, triggerReaction } from '../combat.ts';
import { mulberry32 } from '../util.ts';

export const FROST_STAGE: StageDef = {
  ...FROST,
  boons: ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap'],
  createRule: createFrostRule,
};

export interface FrostHarness extends TestHarness {
  rule: FrostRule;
}

function strike(h: FrostHarness, x: number, z: number, r: number, hit: HitInfo): boolean {
  return h.rule.onStrike!(h.game, x, z, r, 1, hit);
}

export function makeFrost(seed = 701, islet = 1, team: readonly PlayableId[] = HERO_ORDER, arena = true): FrostHarness {
  const world = createStubWorld({ layout: FROST_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, FROST_STAGE);
  game.placeAtIslet(islet);
  if (arena && islet >= 1) {
    game.prepareIsletCombat(islet);
  }
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, rule: game.rule as FrostRule };
}

export function dummy(
  h: TestHarness,
  wild: EnemyState['wild'],
  x: number,
  z: number,
  hp = 1000,
  state: EnemyState['state'] = 'stunned'
): EnemyState {
  const e = h.game.spawnEnemy(wild as WildId, x, z);
  e.graceT = 0;
  e.state = state;
  e.stateT = 0;
  e.stunT = state === 'stunned' ? 999 : 0;
  e.attackCd = 999;
  e.waverUsed = true;
  e.hp = hp;
  e.maxHp = hp;
  e.x = x;
  e.prevX = x;
  e.z = z;
  e.prevZ = z;
  return e;
}

export function hit(
  h: TestHarness,
  e: EnemyState,
  opts: {
    hitHeroHit?: boolean;
    heavy?: boolean;
    ability?: boolean;
    castId?: number;
    dirX?: number;
    dirZ?: number;
    amount?: number;
  } = {}
): number {
  return damageEnemy(h.game, e, opts.amount ?? 1, null, 'test', {
    heroHit: opts.hitHeroHit ?? true,
    heavy: opts.heavy ?? false,
    ability: opts.ability ?? false,
    castId: opts.castId ?? 0,
    dirX: opts.dirX ?? 0,
    dirZ: opts.dirZ ?? 0,
    silentNumber: true,
    silentSound: true,
    noImpact: true,
  });
}

function tick(h: FrostHarness, seconds: number): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    h.game.stepFixed(FIXED_DT);
    if (h.game.mode !== 'playing') break;
  }
}

describe('frost rule: freeze', () => {
  it('a reaction freezes its target at the end of the reaction for 4 s, elites 2.5 s, and replacing its stagger', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    triggerReaction(h.game, e, 'bloom', 'earth', 'fire');
    expect(e.state).toBe('frozen');
    expect(e.stunT).toBe(0);
    const b = h.rule.blocks.find((x) => x.kind === 'enemy' && x.enemyId === e.id)!;
    expect(b.state).toBe('rest');
    expect(b.left).toBeCloseTo(1, 6);
    expect(h.rule.blocks).toHaveLength(2);
    expect(h.game.events.some((ev) => ev.type === 'freeze' && ev.x === e.x && ev.z === e.z)).toBe(true);
    expect(h.audio.count('freeze')).toBe(1);
    expect(h.vfx.stats.burstNames.get('freeze') ?? 0).toBe(1);
    tick(h, 3.9);
    expect(e.state).toBe('frozen');
    tick(h, 0.2);
    expect(e.state).not.toBe('frozen');
    expect(h.rule.blocks.some((x) => x.kind === 'enemy' && x.enemyId === e.id)).toBe(false);

    const elite = dummy(h, 'glinthare', -5, 0);
    elite.elite = true;
    triggerReaction(h.game, elite, 'bloom', 'earth', 'fire');
    expect(elite.state).toBe('frozen');
    tick(h, 2.45);
    expect(elite.state).toBe('frozen');
    tick(h, 0.1);
    expect(elite.state).not.toBe('frozen');
    expect(RULE_TUNING.freeze.enemyTime).toBe(4);
    expect(RULE_TUNING.freeze.eliteTime).toBe(2.5);
  });

  it('after thawing an enemy cannot be frozen again for 2.5 s and wavering enemies are never frozen', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    expect(freezeEnemy(h.game, e)).toBe(true);
    tick(h, 4.05);
    expect(e.state).not.toBe('frozen');
    expect(freezeEnemy(h.game, e)).toBe(false);
    triggerReaction(h.game, e, 'bloom', 'earth', 'fire');
    expect(e.state).not.toBe('frozen');
    tick(h, 2.4);
    expect(freezeEnemy(h.game, e)).toBe(false);
    tick(h, 0.15);
    expect(freezeEnemy(h.game, e)).toBe(true);
    tick(h, 4.05);
    e.wavering = true;
    e.state = 'waver';
    expect(freezeEnemy(h.game, e)).toBe(false);
    expect(e.state).toBe('waver');
    const fresh = dummy(h, 'glinthare', 7, 0);
    triggerReaction(h.game, fresh, 'bloom', 'earth', 'fire');
    expect(fresh.state).toBe('frozen');
  });

  it('reaction steam freezes only the closest touched enemy', () => {
    const h = makeFrost();
    const near = dummy(h, 'glinthare', 5.5, 0);
    const far = dummy(h, 'glinthare', 2.5, 0);
    h.game.triggerSteam(4, 0, 2.5);
    expect(near.state).toBe('frozen');
    expect(far.state).not.toBe('frozen');
  });

  it('marks: combo last hit adds one, ability two, once per cast and enemy; light hits add none', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    hit(h, e, { heavy: false, castId: 1 });
    expect(e.frost ?? 0).toBe(0);
    hit(h, e, { heavy: true, castId: 2 });
    expect(e.frost).toBe(1);
    hit(h, e, { heavy: true, castId: 2 });
    hit(h, e, { heavy: true, castId: 2 });
    hit(h, e, { heavy: true, castId: 2 });
    expect(e.frost).toBe(1);
    hit(h, e, { heavy: true, castId: 3 });
    expect(e.frost).toBe(2);
    hit(h, e, { heavy: true, castId: 4 });
    expect(e.state).toBe('frozen');
    expect(e.frost).toBe(0);
    tick(h, 0.1);
    const e2 = dummy(h, 'glinthare', 8, 0);
    hit(h, e2, { heavy: true, ability: true, castId: 10 });
    expect(e2.frost).toBe(2);
    hit(h, e2, { heavy: true, ability: true, castId: 10 });
    expect(e2.frost).toBe(2);
    expect(e2.state).not.toBe('frozen');
    expect(RULE_TUNING.freeze.comboMarks).toBe(1);
    expect(RULE_TUNING.freeze.abilityMarks).toBe(2);
    expect(RULE_TUNING.freeze.marks).toBe(3);
  });

  it('the hit that freezes never launches the block, even with the same cast id later; another heavy after 0.2 s launches', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    hit(h, e, { heavy: true, ability: true, castId: 20 });
    hit(h, e, { heavy: true, ability: true, castId: 20, dirX: 1 });
    expect(e.state).not.toBe('frozen');
    hit(h, e, { heavy: true, ability: true, castId: 21, dirX: 1 });
    expect(e.state).toBe('frozen');
    expect(RULE_TUNING.block.ageToLaunch).toBe(0.2);
    hit(h, e, { heavy: true, ability: true, castId: 21, dirX: 1 });
    expect(h.rule.blocks.find((b) => b.enemyId === e.id)?.state).toBe('rest');
    hit(h, e, { heavy: true, ability: true, castId: 22, dirX: 1 });
    expect(h.rule.blocks.find((b) => b.enemyId === e.id)?.state).toBe('rest');
    tick(h, 0.21);
    hit(h, e, { heavy: true, ability: true, castId: 21, dirX: 1 });
    expect(h.rule.blocks.find((b) => b.enemyId === e.id)?.state).toBe('rest');
    hit(h, e, { heavy: true, ability: true, castId: 22, dirX: 1 });
    expect(h.rule.blocks.find((b) => b.enemyId === e.id)?.state).toBe('slide');
    expect(h.game.events.some((ev) => ev.type === 'blockLaunch')).toBe(true);
    expect(h.audio.count('iceLaunch')).toBe(1);
    expect(h.vfx.stats.burstNames.get('snowPuff') ?? 0).toBeGreaterThan(0);
  });

  it('one light hit, allies, burn, thorns and reactions only crack; sliding blocks ignore hits', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    freezeEnemy(h.game, e);
    const block = h.rule.blocks.find((b) => b.enemyId === e.id)!;
    hit(h, e, { heavy: false, castId: 1 });
    expect(block.state).toBe('rest');
    expect(block.cracks).toBeCloseTo(0.5, 6);
    expect(h.audio.count('iceCrack')).toBe(1);
    hit(h, e, { hitHeroHit: false, heavy: true, amount: 1 });
    expect(block.state).toBe('rest');
    expect(block.cracks).toBeCloseTo(0.5 + RULE_TUNING.block.crackStep, 6);
    triggerReaction(h.game, e, 'bloom', 'earth', 'fire');
    expect(e.state).toBe('frozen');
    expect(block.state).toBe('rest');
    e.frost = 0;
    tick(h, 0.21);
    hit(h, e, { heavy: true, castId: 77, dirX: 1, dirZ: 0 });
    expect(block.state).toBe('slide');
    const cracks = block.cracks;
    hit(h, e, { heavy: true, castId: 78, dirX: 1, dirZ: 0 });
    expect(block.cracks).toBe(cracks);
    expect(block.state).toBe('slide');
  });

  it('ability launches every block it touches, once per cast', () => {
    const h = makeFrost();
    const a = dummy(h, 'glinthare', 6, 0);
    const b = dummy(h, 'glinthare', 6, 1.5);
    freezeEnemy(h.game, a);
    freezeEnemy(h.game, b);
    tick(h, 0.21);
    const hitInfo = { heroHit: true, heavy: true, ability: true, dirX: 0, dirZ: 0, castId: 50 };
    expect(strike(h, 6, 0.7, 1.5, hitInfo)).toBe(false);
    hit(h, a, { heavy: true, ability: true, castId: 50, dirX: 1, dirZ: 0 });
    hit(h, b, { heavy: true, ability: true, castId: 50, dirX: 1, dirZ: 0 });
    expect(h.rule.blocks.find((x) => x.enemyId === a.id)?.state).toBe('slide');
    expect(h.rule.blocks.find((x) => x.enemyId === b.id)?.state).toBe('slide');
  });

  it('the second light hit launches; one swing touching it twice counts once, and so does the hit that froze it', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    freezeEnemy(h.game, e);
    tick(h, 0.5);
    const state = () => h.rule.blocks.find((b) => b.enemyId === e.id)?.state;
    expect(h.rule.aimBias(h.game, e)).toBe(0);
    for (let i = 0; i < 4; i++) hit(h, e, { heavy: false, castId: 100, dirX: 1, dirZ: 0 });
    expect(state()).toBe('rest');
    expect(h.rule.aimBias(h.game, e)).toBeLessThan(0);
    hit(h, e, { heavy: false, castId: 101, dirX: 1, dirZ: 0 });
    expect(state()).toBe('slide');
  });
});

describe('frost rule: launch, bowling and shatter', () => {
  it('a launched block travels 13 m/s up to 11 m, bowls every enemy once for 45 damage and 1.2 s stagger, and shatters for 50 inside and 32 within 2.5 m', () => {
    const h = makeFrost(701, 3);
    const blockEnemy = dummy(h, 'glinthare', 38 - 3, -13);
    const a = dummy(h, 'glinthare', 38, -13 + 0);
    const b = dummy(h, 'glinthare', 38 + 2.5, -13 + 0.6);
    const c = dummy(h, 'glinthare', 38 + 5, -13 - 0.4);
    const near = dummy(h, 'mammoss', 38 + 10.3, -13);
    for (const e of [a, b, c]) {
      e.state = 'circle';
      e.stateT = 0;
      e.stunT = 0;
      e.speed = 0;
      e.attackCd = 999;
    }
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy, a, b, c, near);
    freezeEnemy(h.game, blockEnemy);
    tick(h, 0.21);
    hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    const block = h.rule.blocks.find((x) => x.enemyId === blockEnemy.id)!;
    expect(block.state).toBe('slide');
    expect(Math.hypot(block.vx, block.vz)).toBeCloseTo(13, 5);
    const hp0 = { a: a.hp, b: b.hp, c: c.hp, near: near.hp, inside: blockEnemy.hp };
    tick(h, 0.58);
    expect(block.x).toBeGreaterThan(38 - 1);
    expect(block.state).toBe('slide');
    expect(block.hits).toBe(3);
    expect(h.game.events.some((ev) => ev.type === 'sweep')).toBe(true);
    expect(h.audio.count('sweep')).toBe(1);
    expect(h.vfx.stats.numberTexts).toContain('Sweep!');
    expect(a.hp).toBeCloseTo(hp0.a - 45 - 25, 5);
    expect(b.hp).toBeCloseTo(hp0.b - 45 - 25, 5);
    expect(c.hp).toBeCloseTo(hp0.c - 45 - 25, 5);
    expect(a.state).toBe('stunned');
    expect(a.stunT).toBeGreaterThan(0.25);
    expect(a.stunT).toBeLessThanOrEqual(RULE_TUNING.block.bowlStagger + 1e-6);
    expect(RULE_TUNING.block.bowlStagger).toBe(1.2);
    expect(block.travelled).toBeLessThanOrEqual(11 + 1e-3);
    tick(h, 0.4);
    expect(h.rule.blocks.some((x) => x.enemyId === blockEnemy.id)).toBe(false);
    expect(blockEnemy.hp).toBeCloseTo(hp0.inside - 50, 5);
    expect(near.hp).toBeCloseTo(hp0.near - 32, 5);
    expect(blockEnemy.state).not.toBe('frozen');
    expect(RULE_TUNING.block.bowlDamage).toBe(45);
    expect(RULE_TUNING.block.bowlStagger).toBe(1.2);
    expect(RULE_TUNING.block.shatterInsideDamage).toBe(50);
    expect(RULE_TUNING.block.shatterNearDamage).toBe(32);
    expect(RULE_TUNING.block.shatterRadius).toBe(2.5);
    expect(RULE_TUNING.block.maxDistance).toBe(11);
    expect(RULE_TUNING.block.launchSpeed).toBe(13);
    expect(h.audio.count('iceShatter')).toBeGreaterThanOrEqual(1);
    expect(h.vfx.stats.burstNames.get('iceShatter') ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('shatter hits the enemy inside for 50 and other enemies within 2.5 m for 32 once', () => {
    const h = makeFrost(701, 3);
    const cx = 38;
    const cz = -13;
    const blockEnemy = dummy(h, 'glinthare', cx - 5, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy);
    freezeEnemy(h.game, blockEnemy);
    tick(h, 0.21);
    hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    const hpInside = blockEnemy.hp;
    tick(h, 2);
    expect(h.rule.blocks.some((x) => x.enemyId === blockEnemy.id)).toBe(false);
    expect(blockEnemy.hp).toBeCloseTo(hpInside - 50, 5);
    expect(blockEnemy.state).not.toBe('frozen');

    // A launched sentinel never bends towards enemies: it passes a foe 2.2 m to the side and catches it in the shatter.
    const h2 = makeFrost(701, 3);
    const sentinel = raiseSentinels(h2.game, 1, cx, cz)[0]!;
    const near = dummy(h2, 'hushowl', cx, cz - 2.2);
    const far = dummy(h2, 'hushowl', cx, cz - 3.6);
    h2.game.enemies.length = 0;
    h2.game.enemies.push(near, far);
    tick(h2, 0.25);
    // Moving along +x from the sentinel: put the foes beside the stop point 11 m along +x.
    near.x = sentinel.x + 11;
    near.prevX = near.x;
    near.z = sentinel.z - 2.2;
    near.prevZ = near.z;
    far.x = sentinel.x + 11;
    far.prevX = far.x;
    far.z = sentinel.z - 4.2;
    far.prevZ = far.z;
    launchBlock(h2.game, sentinel, 1, 0);
    const hpNear = near.hp;
    const hpFar = far.hp;
    tick(h2, 2);
    expect(h2.rule.blocks.includes(sentinel)).toBe(false);
    expect(near.hp).toBeCloseTo(hpNear - 32, 5);
    expect(far.hp).toBe(hpFar);
    expect(RULE_TUNING.block.shatterNearDamage).toBe(32);
    expect(RULE_TUNING.block.shatterRadius).toBe(2.5);
  });

  it('bowl and shatter leave enemies just above the taming threshold, never wavering, with no element, no marks, no combo and no reactions', () => {
    const h = makeFrost(701, 1);
    const blockEnemy = dummy(h, 'glinthare', -31 - 4, -10, 100);
    const victims: EnemyState[] = [];
    for (let i = 0; i < 5; i++) {
      const e = dummy(h, 'glinthare', -31 - 3.2 + i * 1.1, -10 + (i % 2) * 0.2, 100);
      e.waverUsed = false;
      victims.push(e);
    }
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy, ...victims);
    freezeEnemy(h.game, blockEnemy);
    tick(h, 0.21);
    const reactionsBefore = h.game.stats.reactions;
    hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    const comboBefore = h.game.combo;
    tick(h, 1.5);
    for (const v of victims) {
      const floor = TUNING.enemies.tameThreshold * v.maxHp + 1;
      expect(v.hp).toBeGreaterThanOrEqual(floor - 1e-6);
      expect(v.wavering).toBe(false);
      expect(v.waverUsed).toBe(false);
      expect(v.mark).toBeNull();
      expect(v.frost ?? 0).toBe(0);
    }
    expect(h.game.stats.reactions).toBe(reactionsBefore);
    expect(h.game.combo).toBe(comboBefore);
    expect(RULE_TUNING.enemies.tameThreshold).toBe(TUNING.enemies.tameThreshold);
  });

  it('passes through wavering, spawning, airborne enemies and the active hero', () => {
    const h = makeFrost(701, 1);
    const cx = -31;
    const cz = -10;
    const blockEnemy = dummy(h, 'glinthare', cx - 4, cz);
    const wavering = dummy(h, 'glinthare', cx - 2.5, cz);
    wavering.wavering = true;
    wavering.state = 'waver';
    wavering.waverT = 999;
    const spawning = dummy(h, 'glinthare', cx - 1.5, cz);
    spawning.state = 'spawn';
    spawning.graceT = 2;
    const airborne = dummy(h, 'hushowl', cx - 0.5, cz, 1000, 'telegraph');
    airborne.attackDur = 999;
    airborne.attackT = 0;
    airborne.y = 0.8;
    const hero = h.game.activeHero();
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy, wavering, spawning, airborne);
    // Put the hero directly in the slide lane.
    hero.x = cx + 1;
    hero.z = cz;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    freezeEnemy(h.game, blockEnemy);
    tick(h, 0.21);
    const wHp = wavering.hp;
    const sHp = spawning.hp;
    const aHp = airborne.hp;
    const heroHp = hero.hp;
    hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    tick(h, 0.5);
    expect(wavering.hp).toBe(wHp);
    expect(spawning.hp).toBe(sHp);
    expect(airborne.hp).toBe(aHp);
    expect(hero.hp).toBe(heroHp);
    expect(wavering.state).toBe('waver');
  });

  it('an enemy that wavers or dies while frozen ends its block', () => {
    const h = makeFrost();
    const waver = dummy(h, 'glinthare', 5, 0, 100);
    waver.waverUsed = false;
    freezeEnemy(h.game, waver);
    expect(h.rule.blocks.some((b) => b.enemyId === waver.id)).toBe(true);
    startWaver(h.game, waver);
    expect(waver.state).toBe('waver');
    tick(h, 0.05);
    expect(h.rule.blocks.some((b) => b.enemyId === waver.id)).toBe(false);

    const dead = dummy(h, 'glinthare', 7, 0, 100);
    freezeEnemy(h.game, dead);
    handleEnemyDeath(h.game, dead, 'test');
    expect(dead.state).toBe('dead');
    tick(h, 0.05);
    expect(h.rule.blocks.some((b) => b.enemyId === dead.id)).toBe(false);
  });

  it('touching another resting block shatters the first and launches the second onwards', () => {
    const h = makeFrost(701, 1);
    const cx = -31;
    const cz = -10;
    const a = dummy(h, 'glinthare', cx - 4, cz);
    const b = dummy(h, 'glinthare', cx - 1, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(a, b);
    freezeEnemy(h.game, a);
    freezeEnemy(h.game, b);
    tick(h, 0.21);
    hit(h, a, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    tick(h, 0.3);
    expect(h.rule.blocks.some((x) => x.enemyId === a.id)).toBe(false);
    const bBlock = h.rule.blocks.find((x) => x.enemyId === b.id);
    expect(bBlock?.state).toBe('slide');
    expect(bBlock?.vx ?? 0).toBeGreaterThan(0);
    expect(a.hp).toBeLessThan(1000);
  });

  it('slides in fixed short steps with a large dt and never passes an enemy or a rock', () => {
    const h = makeFrost(701, 1);
    const cx = -31;
    const cz = -10;
    const blockEnemy = dummy(h, 'glinthare', cx - 4, cz);
    const target = dummy(h, 'hushowl', cx - 4 + 6, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy, target);
    freezeEnemy(h.game, blockEnemy);
    tick(h, 0.21);
    hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    const block = h.rule.blocks.find((x) => x.enemyId === blockEnemy.id)!;
    // One large step still advances in fixed short steps, touches the target and stays in the arena.
    h.rule.update(h.game, 0.5);
    expect(target.hp).toBeLessThan(1000);
    expect(Math.hypot(block.x - cx, block.z - cz)).toBeLessThanOrEqual(h.game.arenaRadius + 1e-6);
    expect(RULE_TUNING.block.step).toBeLessThan(0.5);
  });

  it('sentinels and the snowman shatter when they stop', () => {
    const h = makeFrost(701, 4);
    const blocks = raiseSentinels(h.game, 1, 67, 36);
    expect(blocks).toHaveLength(1);
    const s = blocks[0]!;
    const direction = s.x >= 67 ? -1 : 1;
    tick(h, 0.25);
    hitP(h.game.rule as FrostRule, h, s, direction, 0, 9);
    expect(s.state).toBe('slide');
    tick(h, 2);
    expect(h.rule.blocks.includes(s)).toBe(false);

    h.rule.reset(h.game);
    const snow = h.rule.blocks.find((b) => b.kind === 'snowman')!;
    const hitInfo = { heroHit: true, heavy: false, ability: false, dirX: 0, dirZ: 1, castId: 12 };
    expect(strike(h, snow.x, snow.z, 1, hitInfo)).toBe(true);
    expect(snow.state).toBe('slide');
  });

  it('twenty blocks launched in random places never leave the arena or the ground', () => {
    const h = makeFrost(701, 3);
    const rng = mulberry32(0xabcdef);
    const cx = 38;
    const cz = -13;
    h.game.enemies.length = 0;
    for (let i = 0; i < 20; i++) {
      const ang = rng() * Math.PI * 2;
      const rr = 1.5 + rng() * 6;
      const e = dummy(h, 'glinthare', cx + Math.sin(ang) * rr, cz + Math.cos(ang) * rr);
      h.game.enemies.push(e);
      freezeEnemy(h.game, e);
    }
    tick(h, 0.25);
    const launched = h.rule.blocks.filter((b) => b.kind === 'enemy');
    expect(launched).toHaveLength(20);
    for (const b of launched) {
      const a = rng() * Math.PI * 2;
      launchBlock(h.game, b, Math.sin(a), Math.cos(a));
      expect(b.state).toBe('slide');
    }
    for (let frame = 0; frame < 90; frame++) {
      h.rule.update(h.game, FIXED_DT);
      for (const b of h.rule.blocks) {
        if (b.kind !== 'enemy') continue;
        expect(h.game.world.isWalkable(b.x, b.z)).toBe(true);
        expect(h.game.withinArena(b.x, b.z, 0.4)).toBe(true);
      }
    }
    expect(h.rule.blocks.filter((b) => b.kind === 'enemy')).toHaveLength(0);
    for (const e of h.game.enemies) {
      expect(h.game.world.isWalkable(e.x, e.z)).toBe(true);
      expect(h.game.withinArena(e.x, e.z, 0.4)).toBe(true);
    }
  });

  it('never launches or freezes from allies, burn, thorns or reactions', () => {
    const h = makeFrost();
    const e = dummy(h, 'glinthare', 5, 0);
    for (let i = 0; i < 12; i++) {
      damageEnemy(h.game, e, 3, null, 'burn', { silentNumber: true, silentSound: true, noImpact: true });
    }
    expect(e.frost ?? 0).toBe(0);
    expect(e.state).not.toBe('frozen');
    expect(freezeEnemy(h.game, e)).toBe(true);
    tick(h, 0.25);
    for (let i = 0; i < 6; i++) {
      damageEnemy(h.game, e, 3, null, 'burn', { silentNumber: true, silentSound: true, noImpact: true });
    }
    const block = h.rule.blocks.find((b) => b.enemyId === e.id)!;
    expect(block.state).toBe('rest');
    triggerReaction(h.game, e, 'bloom', 'earth', 'fire');
    expect(block.state).toBe('rest');
  });
});

function hitP(
  _rule: FrostRule,
  h: FrostHarness,
  block: { x: number; z: number; radius: number },
  dirX: number,
  dirZ: number,
  castId: number
): boolean {
  return strike(h, block.x, block.z, 0.5, {
    heroHit: true,
    heavy: true,
    ability: false,
    dirX,
    dirZ,
    castId,
  });
}

describe('frost rule: start gate', () => {
  it('holds the snowman at FROST_SNOWMAN and opens after 12 s or when any hit sends him into FROST_WALL', () => {
    const h = makeFrost(701, 0, HERO_ORDER, false);
    expect(h.rule.wall.state).toBe('whole');
    expect(h.rule.wall.t).toBe(0);
    expect(h.rule.snowman.present).toBe(true);
    expect(h.rule.snowman.x).toBeCloseTo(FROST_SNOWMAN.x, 5);
    expect(h.rule.snowman.z).toBeCloseTo(FROST_SNOWMAN.z, 5);
    expect(h.rule.startGateOpen(h.game)).toBe(false);
    const snow = h.rule.blocks.find((b) => b.kind === 'snowman')!;
    expect(snow.id).toBeLessThan(0);
    expect(snow.kind).toBe('snowman');
    expect(snow.state).toBe('rest');

    const light = { heroHit: true, heavy: false, ability: false, dirX: 0, dirZ: 1, castId: 1 };
    expect(strike(h, snow.x, snow.z, 0.8, light)).toBe(true);
    expect(snow.state).toBe('slide');
    expect(h.rule.startGateOpen(h.game)).toBe(false);
    tick(h, 0.6);
    expect(h.rule.wall.state).toBe('broken');
    expect(h.rule.startGateOpen(h.game)).toBe(true);
    expect(h.rule.snowman.present).toBe(false);
    expect(h.rule.blocks.some((b) => b.kind === 'snowman')).toBe(false);
    tick(h, RULE_TUNING.snowman.respawnTime - 0.2);
    expect(h.rule.snowman.present).toBe(false);
    tick(h, 0.3);
    expect(h.rule.snowman.present).toBe(true);
    expect(h.rule.wall.state).toBe('broken');
    expect(h.rule.startGateOpen(h.game)).toBe(true);

    const h2 = makeFrost(701, 0, HERO_ORDER, false);
    h2.rule.update(h2.game, 11.9);
    expect(h2.rule.startGateOpen(h2.game)).toBe(false);
    h2.rule.update(h2.game, 0.2);
    expect(h2.rule.startGateOpen(h2.game)).toBe(true);
    expect(RULE_TUNING.start.gateTime).toBe(12);
    expect(RULE_TUNING.snowman.respawnTime).toBe(2);
  });
});
