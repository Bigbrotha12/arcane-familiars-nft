import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { createInputFrame } from '../entities.ts';
import type { BossState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { HERO_ORDER } from '../tuning.ts';
import { mulberry32 } from '../util.ts';
import { damageEnemy } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubStage, StubVfx } from './stubs.ts';
import { EMBER_ISLETS } from '../../world/ember/layout.ts';
import { EMBER_TITAN, titanStateOf, titanBurstHit } from '../ember/titan.ts';
import type { TitanAliveState, TitanBoss } from '../ember/titan.ts';
import { TITAN_TUNING } from '../ember/tuning-enemies.ts';
import { registerEmberFamiliars } from '../ember/enemies.ts';
import { createEmberRule } from '../ember/rule.ts';
import type { EmberRule } from '../ember/rule.ts';
import { burstPool, hardenPool } from '../ember/shared.ts';
import { plainStats } from './helpers.ts';

function emberBossStage(ruleFactory: () => StageRule): StageDef {
  return {
    ...MEADOW,
    id: 'ember',
    name: 'Test Ember',
    next: null,
    layout: EMBER_ISLETS as unknown as StageDef['layout'],
    wilds: ['foxfire', 'basaltusk', 'kettletoad'],
    enemyHpMul: 1,
    boss: EMBER_TITAN,
    crystals: { kind: 'pickup', perIslet: [0, 0, 0, 0, 0] },
    lighting: 'ember',
    startLit: true,
    startPuddles: false,
    boons: [],
    createRule: ruleFactory,
    moods: { explore: 'ember', boss: 'emberBoss' },
    music: 'ember',
  };
}

interface TitanHarness {
  game: Game;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  frame: InputFrame;
  boss: BossState;
}

function makeTitan(seed = 77, ruleFactory: () => StageRule = () => createEmberRule()): TitanHarness {
  registerEmberFamiliars();
  const world = createStubWorld({ layout: EMBER_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const team: readonly PlayableId[] = HERO_ORDER;
  const game = new Game({ world, vfx, audio, stage }, seed, team, emberBossStage(ruleFactory));
  plainStats(game);
  game.placeAtIslet(4);
  game.prepareIsletCombat(4);
  game.director.startBoss(game);
  const boss = game.boss!;
  const frame = createInputFrame();
  game.frame = frame;
  return { game, vfx, audio, stage, frame, boss };
}

function step(game: Game, seconds: number): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) {
    game.stepFixed(1 / 60);
    if (game.mode !== 'playing') break;
  }
}

function readyBoss(h: TitanHarness): TitanAliveState {
  const b = h.boss;
  h.game.god = true;
  b.attackCd = 999;
  step(h.game, TITAN_TUNING.introTime + 0.1);
  b.state = 'idle';
  b.graceT = 0;
  b.invulnT = 0;
  b.attackCd = 0;
  b.tokenHeld = false;
  h.game.tokenHolders.clear();
  const st = titanStateOf(b)!;
  st.drinkTimer = 999;
  st.mode = 'idle';
  return st;
}

function centerBoss(h: TitanHarness): void {
  const b = h.boss;
  b.x = h.game.arenaCenterX;
  b.z = h.game.arenaCenterZ;
  b.prevX = b.x;
  b.prevZ = b.z;
}

function forceAttack(h: TitanHarness, kind: string, maxSeconds = 25): TitanAliveState {
  const b = h.boss;
  const st = titanStateOf(b)!;
  st.drinkTimer = 999;
  st.mode = 'idle';
  for (let i = 0; i < Math.round(maxSeconds * 60); i++) {
    if (b.state === 'telegraph' && b.attackKind === kind) return st;
    if (b.state === 'idle') b.attackCd = 0;
    if (b.phase === 1) b.hp = b.maxHp;
    h.game.stepFixed(1 / 60);
  }
  throw new Error(`Attack ${kind} never started`);
}

function armHero(h: TitanHarness): void {
  const hero = h.game.activeHero();
  hero.maxHp = 1000000;
  hero.hp = 1000000;
  hero.down = false;
  hero.invuln = 0;
  h.game.god = false;
  h.game.noHeroDown = false;
}

function isletPool(
  game: Game,
  islet: number,
  state: 'lava' | 'glass' | 'empty',
  exclude = -1
): { index: number; x: number; z: number; r: number } {
  const rule = game.rule as unknown as {
    pools: readonly { x: number; z: number; r: number; islet: number; state: string }[];
  };
  for (let i = 0; i < rule.pools.length; i++) {
    if (i === exclude) continue;
    const p = rule.pools[i]!;
    if (p.islet === islet && p.state === state) {
      return { index: i, x: p.x, z: p.z, r: p.r };
    }
  }
  throw new Error(`no ${state} pool on islet ${islet}`);
}

function poolState(game: Game, index: number): string {
  const rule = game.rule as unknown as { pools: readonly { state: string }[] };
  return rule.pools[index]!.state;
}

function placeNearPool(h: TitanHarness, pool: { x: number; z: number }): void {
  const b = h.boss;
  const cx = h.game.arenaCenterX;
  const cz = h.game.arenaCenterZ;
  const dx = cx - pool.x;
  const dz = cz - pool.z;
  const l = Math.hypot(dx, dz) || 1;
  b.x = pool.x + (dx / l) * 3.2;
  b.z = pool.z + (dz / l) * 3.2;
  b.prevX = b.x;
  b.prevZ = b.z;
}

class EmptyRule implements StageRule {
  readonly pools: readonly { x: number; z: number; r: number; islet: number; state: string }[] = [];
  readonly surges: readonly { ax: number; az: number; bx: number; bz: number; w: number; state: string; t: number }[] =
    [];
  reset(): void {}
  update(): void {}
}

function placeInFront(b: { x: number; z: number; attackDir: number }, hero: { x: number; z: number }): void {
  hero.x = b.x + Math.sin(b.attackDir) * TITAN_TUNING.slam.fistReach;
  hero.z = b.z + Math.cos(b.attackDir) * TITAN_TUNING.slam.fistReach;
}

describe('Ember Titan', () => {
  it('spawns with the design stats, no plates or armour, and plain view state', () => {
    const h = makeTitan(77);
    const b = h.boss as TitanBoss;
    expect(b.maxHp).toBe(TITAN_TUNING.hp);
    expect(b.hp).toBe(TITAN_TUNING.hp);
    expect(b.wild).toBe('emberTitan');
    expect(b.name).toBe('Ember Titan');
    expect(EMBER_TITAN.plates).toBeUndefined();
    expect(b.armorFactor).toBe(1);
    expect(b.frontalDot).toBe(0);
    expect(b.heat01).toBe(0);
    expect(b.door01).toBe(0);
    expect(b.drinkTarget).toBeNull();
    expect(EMBER_TITAN.damageFactor!(h.game, b)).toBeCloseTo(1, 5);
    readyBoss(h);
    b.phase = 3;
    expect(EMBER_TITAN.damageFactor!(h.game, b)).toBeCloseTo(1, 5);
  });

  it('slam telegraphs two fists and a ring wave: hits inside, misses outside, dodge avoids', () => {
    const h = makeTitan(81);
    readyBoss(h);
    centerBoss(h);
    const st = forceAttack(h, 'slam');
    const b = h.boss;
    expect(b.attackDur).toBeCloseTo(TITAN_TUNING.slam.telegraph, 2);
    expect(st.slamRadius).toBeCloseTo(TITAN_TUNING.slam.radius, 5);
    expect(st.ringMax).toBeCloseTo(TITAN_TUNING.slam.ringRadius, 5);
    expect(b.telegraph).not.toBeNull();
    expect(st.fistViewB).not.toBeNull();
    expect(st.ringView).not.toBeNull();
    const hero = h.game.activeHero();
    placeInFront(b, hero);
    armHero(h);
    const left = b.attackDur - b.attackT;
    step(h.game, left + 0.03);
    expect(h.game.stats.damageTakenBySource.slam).toBe(TITAN_TUNING.slam.damage);
    expect(b.telegraph).toBeNull();
    expect(st.fistViewB).toBeNull();
    expect(st.ringView).toBeNull();

    const h2 = makeTitan(82);
    readyBoss(h2);
    centerBoss(h2);
    forceAttack(h2, 'slam');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    hero2.x = b2.x + 10;
    hero2.z = b2.z;
    armHero(h2);
    step(h2.game, b2.attackDur - b2.attackT + 0.02);
    expect(h2.game.stats.damageTakenBySource.slam ?? 0).toBe(0);

    const h3 = makeTitan(83);
    readyBoss(h3);
    centerBoss(h3);
    forceAttack(h3, 'slam');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    placeInFront(b3, hero3);
    armHero(h3);
    step(h3.game, Math.max(0, b3.attackDur - b3.attackT - 0.12));
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.2);
    expect(h3.game.stats.damageTakenBySource.slam ?? 0).toBe(0);
  });

  it('ring wave reaches its radius, hits once and stops at its edge', () => {
    const h = makeTitan(84);
    readyBoss(h);
    centerBoss(h);
    forceAttack(h, 'slam');
    const b = h.boss;
    const hero = h.game.activeHero();
    hero.x = b.x + 8;
    hero.z = b.z;
    armHero(h);
    step(h.game, b.attackDur - b.attackT + 0.03);
    const st = titanStateOf(b)!;
    expect(st.ringActive).toBe(true);
    step(h.game, 0.32);
    expect(h.game.stats.damageTakenBySource.ringWave).toBe(TITAN_TUNING.slam.ringDamage);
    step(h.game, 1.3);
    expect(h.game.stats.damageTakenBySource.ringWave).toBe(TITAN_TUNING.slam.ringDamage);
    expect(st.ringActive).toBe(false);

    const h2 = makeTitan(85);
    readyBoss(h2);
    centerBoss(h2);
    forceAttack(h2, 'slam');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    hero2.x = b2.x + 18;
    hero2.z = b2.z;
    armHero(h2);
    step(h2.game, b2.attackDur - b2.attackT + 0.03);
    step(h2.game, 1.6);
    expect(h2.game.stats.damageTakenBySource.ringWave ?? 0).toBe(0);
  });

  it('bellows cone telegraphs 0.8 s, length 9 and 70 degrees: hits inside, misses outside, dodge avoids', () => {
    const h = makeTitan(91);
    readyBoss(h);
    centerBoss(h);
    const st = forceAttack(h, 'bellows');
    const b = h.boss;
    expect(b.attackDur).toBeCloseTo(TITAN_TUNING.bellows.telegraph, 2);
    expect(st.bellowsLength).toBeCloseTo(9, 5);
    expect(st.bellowsAngle).toBeCloseTo((70 * Math.PI) / 180, 5);
    const hero = h.game.activeHero();
    hero.x = b.x + Math.sin(b.attackDir) * 6;
    hero.z = b.z + Math.cos(b.attackDir) * 6;
    armHero(h);
    step(h.game, b.attackDur - b.attackT + 0.03);
    expect(h.game.stats.damageTakenBySource.bellows).toBe(TITAN_TUNING.bellows.damage);

    const h2 = makeTitan(92);
    readyBoss(h2);
    centerBoss(h2);
    forceAttack(h2, 'bellows');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    const off = b2.attackDir + TITAN_TUNING.bellows.angle * 0.5 + 0.4;
    hero2.x = b2.x + Math.sin(off) * 5;
    hero2.z = b2.z + Math.cos(off) * 5;
    armHero(h2);
    step(h2.game, b2.attackDur - b2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.bellows ?? 0).toBe(0);

    const h3 = makeTitan(93);
    readyBoss(h3);
    centerBoss(h3);
    forceAttack(h3, 'bellows');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    hero3.x = b3.x + Math.sin(b3.attackDir) * 10;
    hero3.z = b3.z + Math.cos(b3.attackDir) * 10;
    armHero(h3);
    step(h3.game, b3.attackDur - b3.attackT + 0.03);
    expect(h3.game.stats.damageTakenBySource.bellows ?? 0).toBe(0);

    const h4 = makeTitan(94);
    readyBoss(h4);
    centerBoss(h4);
    forceAttack(h4, 'bellows');
    const b4 = h4.boss;
    const hero4 = h4.game.activeHero();
    hero4.x = b4.x + Math.sin(b4.attackDir) * 4;
    hero4.z = b4.z + Math.cos(b4.attackDir) * 4;
    armHero(h4);
    step(h4.game, Math.max(0, b4.attackDur - b4.attackT - 0.12));
    hero4.dodgeActive = true;
    hero4.dodgeT = 0.01;
    step(h4.game, 0.2);
    expect(h4.game.stats.damageTakenBySource.bellows ?? 0).toBe(0);
  });

  it('three coals telegraph 1 s, radius 1.9: hit inside any coal, miss away, dodge avoids', () => {
    const h = makeTitan(101);
    readyBoss(h);
    centerBoss(h);
    const st = forceAttack(h, 'coals');
    const b = h.boss;
    expect(b.attackDur).toBeCloseTo(TITAN_TUNING.coals.telegraph, 2);
    expect(st.coalRadius).toBeCloseTo(1.9, 5);
    expect(st.coalViews.every((v) => v !== null)).toBe(true);
    const hero = h.game.activeHero();
    hero.x = st.coalX[0]!;
    hero.z = st.coalZ[0]!;
    armHero(h);
    step(h.game, b.attackDur - b.attackT + 0.03);
    expect(h.game.stats.damageTakenBySource.coals).toBe(TITAN_TUNING.coals.damage);
    expect(st.coalViews.every((v) => v === null)).toBe(true);

    const h2 = makeTitan(102);
    readyBoss(h2);
    centerBoss(h2);
    const st2 = forceAttack(h2, 'coals');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    hero2.x = st2.coalX[0]! + 9;
    hero2.z = st2.coalZ[0]! + 9;
    armHero(h2);
    step(h2.game, b2.attackDur - b2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.coals ?? 0).toBe(0);

    const h3 = makeTitan(103);
    readyBoss(h3);
    centerBoss(h3);
    const st3 = forceAttack(h3, 'coals');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    hero3.x = st3.coalX[0]!;
    hero3.z = st3.coalZ[0]!;
    armHero(h3);
    step(h3.game, Math.max(0, b3.attackDur - b3.attackT - 0.12));
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.2);
    expect(h3.game.stats.damageTakenBySource.coals ?? 0).toBe(0);
  });

  it('undenied drink takes 2.5 s, heals nothing and makes the next three attacks 1.5x as large, not stronger', () => {
    const h = makeTitan(111);
    const st = readyBoss(h);
    const b = h.boss as TitanBoss;
    const pool = isletPool(h.game, 4, 'lava');
    placeNearPool(h, pool);
    const hero = h.game.activeHero();
    hero.x = h.game.arenaCenterX + 12;
    hero.z = h.game.arenaCenterZ;
    hero.maxHp = 1000000;
    hero.hp = 1000000;
    b.hp = b.maxHp - 500;
    st.drinkTimer = 0;
    b.state = 'idle';
    b.attackCd = 0;
    h.game.stepFixed(1 / 60);
    expect(b.state).toBe('charge');
    expect(b.attackKind).toBe('drinkWalk');
    expect(b.drinkTarget).not.toBeNull();
    expect(b.drinkTarget!.index).toBe(pool.index);
    expect(st.lineView).not.toBeNull();
    let walkT = 0;
    let drinkT = 0;
    for (let i = 0; i < 60 * 8; i++) {
      h.game.stepFixed(1 / 60);
      if ((b.state as string) === 'charge' && b.attackKind === 'drinkWalk') walkT += 1 / 60;
      if ((b.state as string) === 'storm' && b.attackKind === 'drink') drinkT += 1 / 60;
      if ((b.state as string) === 'recovery') break;
    }
    expect(walkT).toBeLessThanOrEqual(TITAN_TUNING.drink.maxWalk + 0.05);
    expect(drinkT).toBeGreaterThan(TITAN_TUNING.drink.drinkTime - 0.1);
    expect(drinkT).toBeLessThanOrEqual(TITAN_TUNING.drink.drinkTime + 0.05);
    expect(st.empowered).toBe(3);
    expect(b.heat01).toBe(1);
    expect(b.hp).toBe(b.maxHp - 500);
    expect(b.drinkTarget).toBeNull();
    const baseDamage: Record<string, number> = {
      slam: TITAN_TUNING.slam.damage,
      bellows: TITAN_TUNING.bellows.damage,
      coals: TITAN_TUNING.coals.damage,
    };
    for (let n = 0; n < 4; n++) {
      centerBoss(h);
      b.state = 'idle';
      b.attackKind = null;
      b.attackCd = 0;
      b.tokenHeld = false;
      h.game.tokenHolders.clear();
      st.drinkTimer = 999;
      st.mode = 'idle';
      const heroNow = h.game.activeHero();
      heroNow.invuln = 0;
      heroNow.dodgeActive = false;
      h.game.god = false;
      h.game.stepFixed(1 / 60);
      expect(b.state).toBe('telegraph');
      const kind = b.attackKind!;
      if (n < 3) {
        if (kind === 'slam') expect(st.slamRadius).toBeCloseTo(3 * 1.5, 4);
        else if (kind === 'bellows') expect(st.bellowsLength).toBeCloseTo(9 * 1.5, 4);
        else expect(st.coalRadius).toBeCloseTo(1.9 * 1.5, 4);
      } else if (kind === 'slam') {
        expect(st.slamRadius).toBeCloseTo(3, 4);
      } else if (kind === 'bellows') {
        expect(st.bellowsLength).toBeCloseTo(9, 4);
      } else {
        expect(st.coalRadius).toBeCloseTo(1.9, 4);
      }
      if (kind === 'slam') {
        placeInFront(b, heroNow);
      } else if (kind === 'bellows') {
        heroNow.x = b.x + Math.sin(b.attackDir) * 2;
        heroNow.z = b.z + Math.cos(b.attackDir) * 2;
      } else {
        heroNow.x = st.coalX[0]!;
        heroNow.z = st.coalZ[0]!;
      }
      const before = h.game.stats.damageTakenBySource[kind] ?? 0;
      step(h.game, b.attackDur - b.attackT + 0.03);
      const dealt = (h.game.stats.damageTakenBySource[kind] ?? 0) - before;
      expect(dealt).toBeCloseTo(baseDamage[kind]!, 4);
      expect(st.empowered).toBe(Math.max(0, 2 - n));
    }
  });

  it('glass at the bite denies the drink: 4 s stun, door open, 30% more damage for 6 s', () => {
    const h = makeTitan(121);
    const st = readyBoss(h);
    const b = h.boss as TitanBoss;
    const pool = isletPool(h.game, 4, 'lava');
    placeNearPool(h, pool);
    const hero = h.game.activeHero();
    hero.x = h.game.arenaCenterX + 10;
    hero.z = h.game.arenaCenterZ;
    st.drinkTimer = 0;
    b.state = 'idle';
    b.attackCd = 0;
    h.game.stepFixed(1 / 60);
    expect(b.attackKind).toBe('drinkWalk');
    hardenPool(h.game, pool.index);
    expect(poolState(h.game, pool.index)).toBe('glass');
    for (let i = 0; i < 60 * 6 && (b.state as string) !== 'stunned'; i++) h.game.stepFixed(1 / 60);
    expect(b.state).toBe('stunned');
    expect(b.stunT).toBeGreaterThan(3.9);
    expect(b.stunT).toBeLessThanOrEqual(4);
    expect(st.empowered).toBe(0);
    expect(b.heat01).toBe(0);
    expect(b.drinkTarget).toBeNull();
    expect(EMBER_TITAN.damageFactor!(h.game, b)).toBeCloseTo(1.3, 5);
    step(h.game, 0.25);
    expect(b.door01).toBeGreaterThan(0.9);
    const hpBefore = b.hp;
    const dealt = damageEnemy(h.game, b, 100, null, 'test');
    expect(dealt).toBeCloseTo(130, 4);
    expect(hpBefore - b.hp).toBeCloseTo(130, 4);
    step(h.game, 3.85);
    expect(b.state).not.toBe('stunned');
    expect(EMBER_TITAN.damageFactor!(h.game, b)).toBeCloseTo(1.3, 5);
    step(h.game, 0.3);
    expect(b.door01).toBeLessThan(0.2);
    step(h.game, 1.8);
    expect(EMBER_TITAN.damageFactor!(h.game, b)).toBeCloseTo(1, 5);
  });

  it('glass turning while he drinks denies the drink immediately', () => {
    const h = makeTitan(122);
    const st = readyBoss(h);
    const b = h.boss as TitanBoss;
    const pool = isletPool(h.game, 4, 'lava');
    placeNearPool(h, pool);
    const hero = h.game.activeHero();
    hero.x = h.game.arenaCenterX + 10;
    hero.z = h.game.arenaCenterZ;
    st.drinkTimer = 0;
    b.state = 'idle';
    b.attackCd = 0;
    h.game.stepFixed(1 / 60);
    let drank = false;
    for (let i = 0; i < 60 * 7; i++) {
      h.game.stepFixed(1 / 60);
      if ((b.state as string) === 'storm' && b.attackKind === 'drink') {
        drank = true;
        break;
      }
    }
    expect(drank).toBe(true);
    step(h.game, 0.4);
    expect(b.state).toBe('storm');
    hardenPool(h.game, pool.index);
    h.game.stepFixed(1 / 60);
    expect(b.state).toBe('stunned');
    expect(b.stunT).toBeGreaterThan(3.85);
    expect(st.empowered).toBe(0);
    expect(b.heat01).toBe(0);
    expect(b.drinkTarget).toBeNull();
  });

  it('skips the drink and slams instead when no pool is lava', () => {
    const h = makeTitan(131, () => new EmptyRule());
    const st = readyBoss(h);
    const b = h.boss;
    st.drinkTimer = 0;
    b.state = 'idle';
    b.attackCd = 0;
    b.tokenHeld = false;
    h.game.tokenHolders.clear();
    h.game.stepFixed(1 / 60);
    expect(b.state).toBe('telegraph');
    expect(b.attackKind).toBe('slam');
    expect((b as TitanBoss).drinkTarget).toBeNull();
    expect(st.mode).toBe('idle');
    expect(st.drinkTimer).toBeCloseTo(TITAN_TUNING.drink.interval, 3);

    const h2 = makeTitan(132);
    const st2 = readyBoss(h2);
    const b2 = h2.boss;
    for (let i = 0; i < 16; i++) {
      const candidate = isletPool(h2.game, 4, 'lava', -1);
      hardenPool(h2.game, candidate.index);
      if (!existsLavaOnIslet(h2.game, 4)) break;
      void i;
    }
    if (existsLavaOnIslet(h2.game, 4)) {
      // pool states are plain data; mark remaining islet pools glass through the rule path
      const rule = h2.game.rule as unknown as {
        pools: readonly { islet: number; state: string }[];
      };
      for (const p of rule.pools) {
        if (p.islet === 4 && p.state === 'lava') p.state = 'glass';
      }
    }
    st2.drinkTimer = 0;
    b2.state = 'idle';
    b2.attackCd = 0;
    b2.tokenHeld = false;
    h2.game.tokenHolders.clear();
    h2.game.stepFixed(1 / 60);
    expect(b2.state).toBe('telegraph');
    expect(b2.attackKind).toBe('slam');
  });

  it('a burst under or beside him deals 250, at most once every 5 s', () => {
    const h = makeTitan(141);
    readyBoss(h);
    const b = h.boss;
    const pool = isletPool(h.game, 4, 'lava');
    placeNearPool(h, pool);
    hardenPool(h.game, pool.index);
    const hp0 = b.hp;
    burstPool(h.game, pool.index);
    expect(hp0 - b.hp).toBeCloseTo(TITAN_TUNING.drink.burstDamage, 3);
    const hp1 = b.hp;
    titanBurstHit(h.game, b.x, b.z, TITAN_TUNING.drink.burstRadius);
    expect(b.hp).toBe(hp1);
    const pool2 = isletPool(h.game, 4, 'lava', pool.index);
    placeNearPool(h, pool2);
    hardenPool(h.game, pool2.index);
    burstPool(h.game, pool2.index);
    expect(b.hp).toBe(hp1);
    step(h.game, 5.05);
    hardenPool(h.game, pool2.index);
    burstPool(h.game, pool2.index);
    expect(hp1 - b.hp).toBeCloseTo(TITAN_TUNING.drink.burstDamage, 3);

    const h2 = makeTitan(142);
    readyBoss(h2);
    const b2 = h2.boss;
    const far = isletPool(h2.game, 4, 'lava');
    hardenPool(h2.game, far.index);
    b2.x = h2.game.arenaCenterX;
    b2.z = h2.game.arenaCenterZ;
    const dx = b2.x - far.x;
    const dz = b2.z - far.z;
    const l = Math.hypot(dx, dz) || 1;
    b2.x = far.x + (dx / l) * 12;
    b2.z = far.z + (dz / l) * 12;
    const hpFar = b2.hp;
    burstPool(h2.game, far.index);
    expect(b2.hp).toBe(hpFar);
  });

  it('phases at 60% (surges and two Foxfires) and 28% (12 s drink, faster attacks, damage <= 1.15x)', () => {
    const h = makeTitan(151);
    const st = readyBoss(h);
    const b = h.boss;
    centerBoss(h);
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    expect(b.phase).toBe(2);
    expect(b.state).toBe('phase');
    expect(b.invulnT).toBeGreaterThan(0);
    step(h.game, TITAN_TUNING.transitionTime + 0.1);
    expect(b.state).not.toBe('phase');
    const foxes = h.game.enemies.filter((e) => e.wild === 'foxfire');
    expect(foxes).toHaveLength(2);
    expect(st.summoned).toHaveLength(2);
    const rule = h.game.rule as unknown as {
      surges: readonly { state: string; t: number }[];
    };
    expect(rule.surges.length).toBeGreaterThan(0);
    step(h.game, 12.3);
    expect(rule.surges.some((s) => s.state === 'warn' || s.state === 'flow')).toBe(true);
    b.hp = b.maxHp * 0.27;
    h.game.stepFixed(1 / 60);
    expect(b.phase).toBe(3);
    step(h.game, TITAN_TUNING.transitionTime + 0.1);
    expect(b.phase).toBe(3);
    expect(st.drinkTimer).toBeLessThanOrEqual(TITAN_TUNING.drink.intervalPhase3 + 0.01);
    expect(EMBER_TITAN.damageFactor!(h.game, b)).toBeCloseTo(1, 5);
    st.drinkTimer = 999;
    st.mode = 'idle';
    b.hp = b.maxHp * 0.27;
    forceAttack(h, 'slam');
    expect(b.attackDur).toBeCloseTo(TITAN_TUNING.slam.telegraph * TITAN_TUNING.phase3TimeFactor, 2);
    expect(b.attackDur).toBeLessThan(TITAN_TUNING.slam.telegraph);
    const hero = h.game.activeHero();
    placeInFront(b, hero);
    armHero(h);
    step(h.game, b.attackDur - b.attackT + 0.03);
    const taken = h.game.stats.damageTakenBySource.slam!;
    expect(taken).toBeCloseTo(TITAN_TUNING.slam.damage * 1.15, 3);
    expect(taken).toBeLessThanOrEqual(TITAN_TUNING.slam.damage * 1.15 + 1e-6);
  });

  it('a phase change waits for the denied stun to end', () => {
    const h = makeTitan(171);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss;
    b.state = 'stunned';
    b.stunT = 1;
    b.hp = b.maxHp * 0.5;
    step(h.game, 0.5);
    expect(b.state).toBe('stunned');
    expect(b.phase).toBe(1);
    step(h.game, 0.7);
    expect(b.phase).toBe(2);
  });

  it('shattering the pool he walks to still denies the drink', () => {
    const h = makeTitan(172);
    const st = readyBoss(h);
    const b = h.boss as TitanBoss;
    centerBoss(h);
    st.drinkTimer = 0;
    for (let i = 0; i < 300 && st.mode !== 'drinkWalk'; i++) h.game.stepFixed(1 / 60);
    expect(st.mode).toBe('drinkWalk');
    const rule = h.game.rule as EmberRule;
    const index = st.drinkPoolIndex;
    expect(rule.hardenPool(h.game, index)).toBe(true);
    step(h.game, 0.1);
    expect(rule.burstPool(h.game, index)).toBe(true);
    for (let i = 0; i < 300 && st.mode === 'drinkWalk'; i++) h.game.stepFixed(1 / 60);
    expect(b.state).toBe('stunned');
  });

  it('the ring wave only hits inside its drawn band', () => {
    const { ringStart, ringRadius } = TITAN_TUNING.slam;
    for (const [distance, hits] of [
      [ringStart - 0.4, false],
      [ringStart + 0.3, true],
      [ringRadius - 0.3, true],
      [ringRadius + 0.4, false],
    ] as const) {
      const h = makeTitan(173);
      readyBoss(h);
      centerBoss(h);
      forceAttack(h, 'slam');
      const b = h.boss;
      const hero = h.game.activeHero();
      hero.x = b.x - Math.sin(b.attackDir) * distance;
      hero.z = b.z - Math.cos(b.attackDir) * distance;
      armHero(h);
      step(h.game, b.attackDur - b.attackT + 0.6);
      expect((h.game.stats.damageTakenBySource.ringWave ?? 0) > 0).toBe(hits);
    }
  });

  it('everything he owns is gone the moment he is freed and on dispose', () => {
    const h = makeTitan(161);
    readyBoss(h);
    const b = h.boss as TitanBoss;
    centerBoss(h);
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    step(h.game, TITAN_TUNING.transitionTime + 0.1);
    expect(h.game.enemies.filter((e) => e.wild === 'foxfire')).toHaveLength(2);
    forceAttack(h, 'slam');
    const st = titanStateOf(b)!;
    expect(b.telegraph).not.toBeNull();
    expect(st.fistViewB).not.toBeNull();
    expect(st.ringView).not.toBeNull();
    h.game.killAll();
    expect(b.state).toBe('purified');
    expect(b.telegraph).toBeNull();
    expect(st.lineView).toBeNull();
    expect(st.fistViewB).toBeNull();
    expect(st.ringView).toBeNull();
    expect(st.coalViews.every((v) => v === null)).toBe(true);
    expect(st.ringActive).toBe(false);
    expect(st.summoned).toHaveLength(0);
    expect(h.game.enemies.filter((e) => e.wild === 'foxfire')).toHaveLength(0);
    expect(h.game.enemies).toHaveLength(1);
    expect(b.heat01).toBe(0);
    expect(b.door01).toBe(0);
    expect(b.drinkTarget).toBeNull();
    const rule = h.game.rule as unknown as { surges: readonly { state: string; t: number }[] };
    for (const s of rule.surges) {
      expect(s.state).toBe('idle');
      expect(s.t).toBe(0);
    }

    const h2 = makeTitan(162);
    readyBoss(h2);
    centerBoss(h2);
    forceAttack(h2, 'slam');
    const b2 = h2.boss as TitanBoss;
    const st2 = titanStateOf(b2)!;
    expect(b2.telegraph).not.toBeNull();
    h2.game.dispose();
    expect(b2.telegraph).toBeNull();
    expect(st2.fistViewB).toBeNull();
    expect(st2.ringView).toBeNull();
    expect(st2.ringActive).toBe(false);
    expect(b2.heat01).toBe(0);
    expect(b2.door01).toBe(0);
    expect(b2.drinkTarget).toBeNull();

    const h3 = makeTitan(163);
    const st3 = readyBoss(h3);
    const b3 = h3.boss as TitanBoss;
    centerBoss(h3);
    forceAttack(h3, 'slam');
    step(h3.game, b3.attackDur - b3.attackT + 0.03);
    expect(st3.ringActive).toBe(true);
    h3.game.killAll();
    expect(b3.state).toBe('purified');
    expect(st3.ringActive).toBe(false);

    const h4 = makeTitan(164);
    const st4 = readyBoss(h4);
    const b4 = h4.boss as TitanBoss;
    const pool4 = isletPool(h4.game, 4, 'lava');
    placeNearPool(h4, pool4);
    st4.drinkTimer = 0;
    b4.state = 'idle';
    b4.attackCd = 0;
    h4.game.stepFixed(1 / 60);
    expect(b4.attackKind).toBe('drinkWalk');
    expect(st4.lineView).not.toBeNull();
    h4.game.killAll();
    expect(b4.state).toBe('purified');
    expect(st4.lineView).toBeNull();
    expect(b4.drinkTarget).toBeNull();
    expect(st4.summoned).toHaveLength(0);
  });

  it('200 simulated seconds with random hero movement: every state ends within its design time', () => {
    const h = makeTitan(171);
    const st = readyBoss(h);
    st.drinkTimer = 0;
    const b = h.boss as TitanBoss;
    const hero = h.game.activeHero();
    hero.maxHp = 1e9;
    hero.hp = 1e9;
    h.game.god = false;
    const rng = mulberry32(0x51ee7);
    let stateName = b.state;
    let stateT = 0;
    let maxStateT = 0;
    let maxStateName = stateName;
    let lastDirT = 0;
    let dirX = 0;
    let dirZ = 0;
    const counts: Record<string, number> = {};
    const dt = 1 / 60;
    const total = 200 * 60;
    for (let i = 0; i < total; i++) {
      lastDirT -= dt;
      if (lastDirT <= 0) {
        lastDirT = 0.25 + rng() * 0.35;
        const a = rng() * Math.PI * 2;
        dirX = Math.sin(a);
        dirZ = Math.cos(a);
      }
      h.frame.autoAim = true;
      h.frame.moveX = dirX;
      h.frame.moveZ = dirZ;
      b.hp = b.maxHp;
      if (hero.hp < hero.maxHp) hero.hp = hero.maxHp;
      h.game.stepFixed(dt);
      if (b.state !== stateName) {
        stateName = b.state;
        stateT = 0;
      }
      stateT += dt;
      if (stateT > maxStateT) {
        maxStateT = stateT;
        maxStateName = stateName;
      }
      counts[b.state] = (counts[b.state] ?? 0) + 1;
      if (gameOver(h.game)) break;
    }
    expect(maxStateT).toBeLessThanOrEqual(TITAN_TUNING.drink.maxWalk + 0.08);
    expect(maxStateName).not.toBe('phase');
    expect(counts.charge ?? 0).toBeGreaterThan(0);
    expect(counts.storm ?? 0).toBeGreaterThan(0);
    expect(counts.telegraph ?? 0).toBeGreaterThan(0);
    expect(b.attackCount).toBeGreaterThan(30);
  });
});

function gameOver(game: Game): boolean {
  return game.mode !== 'playing';
}

function existsLavaOnIslet(game: Game, islet: number): boolean {
  const rule = game.rule as unknown as {
    pools: readonly { islet: number; state: string }[];
  };
  return rule.pools.some((p) => p.islet === islet && p.state === 'lava');
}
