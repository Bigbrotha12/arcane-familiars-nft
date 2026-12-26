import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { StageDef } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubVfx } from './stubs.ts';
import { EMBER_ISLETS } from '../../world/ember/layout.ts';
import { EMBER_TITAN } from '../ember/titan.ts';
import { emberPools, registerEmberFamiliars } from '../ember/enemies.ts';
import { createEmberRule } from '../ember/rule.ts';
import { hardenPool } from '../ember/shared.ts';
import { EMBER } from '../stages/ember.ts';
import { CAVES } from '../stages/caves.ts';
import { plainStats } from './helpers.ts';

function emberStage(): StageDef {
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
    createRule: () => createEmberRule(),
    moods: { explore: 'ember', boss: 'emberBoss' },
    music: 'ember',
  };
}

interface Harness {
  game: Game;
  vfx: StubVfx;
  audio: StubAudio;
  frame: InputFrame;
}

function makeGame(seed = 1234, islet = 1): Harness {
  registerEmberFamiliars();
  const world = createStubWorld({ layout: EMBER_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const team: readonly PlayableId[] = HERO_ORDER;
  const game = new Game({ world, vfx, audio, stage }, seed, team, emberStage());
  plainStats(game);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, vfx, audio, frame };
}

function step(game: Game, seconds: number): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) {
    game.stepFixed(1 / 60);
    if (game.mode !== 'playing') break;
  }
}

function spawnWild(
  game: Game,
  wild: 'foxfire' | 'basaltusk' | 'kettletoad',
  x: number,
  z: number,
  elite = false
): EnemyState {
  const e = game.spawnEnemy(wild, x, z, elite);
  e.graceT = 0;
  e.state = 'circle';
  e.attackCd = 0;
  return e;
}

function dummy(game: Game, x: number, z: number, hp = 400): EnemyState {
  const e = game.spawnEnemy('fernhop', x, z);
  e.graceT = 0;
  e.hp = hp;
  e.maxHp = hp;
  e.waverUsed = true;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  return e;
}

function poolOnIslet(game: Game, islet: number): { index: number; x: number; z: number; r: number } {
  const pools = emberPools(game);
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.islet === islet) return { index: i, x: p.x, z: p.z, r: p.r };
  }
  throw new Error('no pool');
}

describe('Ember wild familiars', () => {
  it('registers the three ember familiars idempotently', () => {
    registerEmberFamiliars();
    registerEmberFamiliars();
    const h = makeGame(101);
    for (const wild of ['foxfire', 'basaltusk', 'kettletoad'] as const) {
      const e = h.game.spawnEnemy(wild, 38, -4);
      expect(e.wild).toBe(wild);
      h.game.addAssist(wild);
      expect(h.game.assists[0]!.wild).toBe(wild);
    }
  });

  it('Foxfire lobs at a marked circle, hits inside it, misses outside it and is dodged', () => {
    const h = makeGame(111);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h.game, 'foxfire', c.x + 5, c.z);
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    expect(e.attackKind).toBe('lob');
    expect(e.attackDur).toBeCloseTo(TUNING.enemies.foxfire.lobTelegraph, 2);
    const left = e.attackDur - e.attackT;
    hero.invuln = 0;
    step(h.game, left + 0.03);
    expect(h.game.stats.damageTakenBySource.lob).toBe(TUNING.enemies.foxfire.lobDamage);

    const h2 = makeGame(112);
    const c2 = h2.game.isletCenter(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c2.x;
    hero2.z = c2.z;
    const e2 = spawnWild(h2.game, 'foxfire', c2.x + 5, c2.z);
    step(h2.game, 1 / 60);
    const f = TUNING.enemies.foxfire;
    hero2.x = c2.x + f.lobRadius + hero2.radius * 0.5 + 0.4;
    hero2.invuln = 0;
    step(h2.game, e2.attackDur - e2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.lob ?? 0).toBe(0);

    const h3 = makeGame(113);
    const c3 = h3.game.isletCenter(1);
    const hero3 = h3.game.activeHero();
    hero3.x = c3.x;
    hero3.z = c3.z;
    const e3 = spawnWild(h3.game, 'foxfire', c3.x + 5, c3.z);
    step(h3.game, 1 / 60);
    const left3 = e3.attackDur - e3.attackT;
    step(h3.game, Math.max(0, left3 - 0.12));
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    hero3.invuln = 0;
    step(h3.game, 0.2);
    expect(h3.game.stats.damageTakenBySource.lob ?? 0).toBe(0);
  });

  it('Foxfire keeps its distance and blinks away on a 4 s cooldown when cornered', () => {
    const h = makeGame(121);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h.game, 'foxfire', c.x + 1.4, c.z);
    e.attackCd = 999;
    step(h.game, 1 / 60);
    const f = TUNING.enemies.foxfire;
    const moved = Math.hypot(e.x - hero.x, e.z - hero.z);
    expect(moved).toBeGreaterThan(f.blinkDistance - 0.3);
    expect(moved).toBeLessThan(f.blinkDistance + 0.3);
    expect(e.blinkCd).toBeGreaterThan(f.blinkCooldown - 0.1);
    expect(e.blinkCd).toBeLessThanOrEqual(f.blinkCooldown);
  });

  it('Foxfire and Basaltusk ignore lava and never rest inside a pool', () => {
    for (const wild of ['foxfire', 'basaltusk'] as const) {
      const h = makeGame(131);
      const pool = poolOnIslet(h.game, 1);
      const hero = h.game.activeHero();
      hero.x = pool.x + 9;
      hero.z = pool.z;
      const e = spawnWild(h.game, wild, pool.x, pool.z);
      e.attackCd = 999;
      const hp = e.hp;
      step(h.game, 2);
      expect(e.hp).toBe(hp);
      expect(Math.hypot(e.x - pool.x, e.z - pool.z)).toBeGreaterThan(pool.r);
    }
  });

  it('Basaltusk charge shows its line, hits inside it, misses beside it, and is dodged', () => {
    const h = makeGame(141);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h.game, 'basaltusk', c.x + 5, c.z);
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    expect(e.attackKind).toBe('charge');
    const B = TUNING.enemies.basaltusk;
    expect(e.attackDur).toBeCloseTo(B.chargeTelegraph, 2);
    hero.x = e.x - 3.6;
    hero.z = e.z;
    hero.invuln = 0;
    const left = e.attackDur - e.attackT;
    step(h.game, left + 0.02);
    expect(e.state).toBe('charge');
    step(h.game, 0.5);
    expect(h.game.stats.damageTakenBySource.charge).toBe(B.chargeDamage);

    const h2 = makeGame(142);
    const c2 = h2.game.isletCenter(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c2.x;
    hero2.z = c2.z;
    const e2 = spawnWild(h2.game, 'basaltusk', c2.x + 5, c2.z);
    step(h2.game, 1 / 60);
    const dirX = Math.sin(e2.attackDir);
    const dirZ = Math.cos(e2.attackDir);
    const lateral = B.chargeWidth * 0.5 + hero2.radius * 0.5 + 0.5;
    hero2.x = e2.x - dirX * 3.5 - dirZ * lateral;
    hero2.z = e2.z - dirZ * 3.5 + dirX * lateral;
    hero2.invuln = 0;
    step(h2.game, e2.attackDur - e2.attackT + 0.02 + 0.6);
    expect(h2.game.stats.damageTakenBySource.charge ?? 0).toBe(0);

    const h3 = makeGame(143);
    const c3 = h3.game.isletCenter(1);
    const hero3 = h3.game.activeHero();
    hero3.x = c3.x;
    hero3.z = c3.z;
    const e3 = spawnWild(h3.game, 'basaltusk', c3.x + 5, c3.z);
    step(h3.game, 1 / 60);
    hero3.x = e3.x - 2.4;
    hero3.z = e3.z;
    step(h3.game, e3.attackDur - e3.attackT + 0.01);
    hero3.invuln = 0;
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.12);
    expect(h3.game.stats.damageTakenBySource.charge ?? 0).toBe(0);
  });

  it('Basaltusk charging onto glass bursts it and is stunned 2.5 s', () => {
    const h = makeGame(151);
    const pool = poolOnIslet(h.game, 1);
    hardenPool(h.game, pool.index);
    expect(emberPools(h.game)[pool.index]!.state).toBe('glass');
    h.game.god = true;
    const e = spawnWild(h.game, 'basaltusk', pool.x - pool.r - 1.0, pool.z);
    e.attackDir = Math.PI / 2;
    e.state = 'charge';
    e.attackKind = 'charge';
    e.chargeDist = 0;
    e.chargeMax = 11;
    e.chargeHit = false;
    e.anim.name = 'charge';
    for (let i = 0; i < 60 && (e.state as string) !== 'stunned'; i++) h.game.stepFixed(1 / 60);
    expect(e.state).toBe('stunned');
    expect(e.stunT).toBeGreaterThan(2.35);
    expect(e.stunT).toBeLessThanOrEqual(2.5);
    expect(e.anim.name).toBe('stun');
    expect(emberPools(h.game)[pool.index]!.state).not.toBe('glass');
  });

  it('Kettletoad swells for 1.2 s, then hits only its steam ring band and can be dodged', () => {
    const h = makeGame(161);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h.game, 'kettletoad', c.x + 3, c.z);
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    expect(e.attackKind).toBe('swell');
    const K = TUNING.enemies.kettletoad;
    expect(e.attackDur).toBeCloseTo(K.swellTime, 2);
    hero.x = e.x + K.ringRadius;
    hero.z = e.z;
    hero.invuln = 0;
    step(h.game, e.attackDur - e.attackT + 0.03);
    expect(h.game.stats.damageTakenBySource.ring).toBe(K.ringDamage);

    const h2 = makeGame(162);
    const c2 = h2.game.isletCenter(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c2.x;
    hero2.z = c2.z;
    const e2 = spawnWild(h2.game, 'kettletoad', c2.x + 3, c2.z);
    step(h2.game, 1 / 60);
    hero2.x = e2.x + 2;
    hero2.z = e2.z;
    hero2.invuln = 0;
    step(h2.game, e2.attackDur - e2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.ring ?? 0).toBe(0);

    const h3 = makeGame(163);
    const c3 = h3.game.isletCenter(1);
    const hero3 = h3.game.activeHero();
    hero3.x = c3.x;
    hero3.z = c3.z;
    const e3 = spawnWild(h3.game, 'kettletoad', c3.x + 3, c3.z);
    step(h3.game, 1 / 60);
    hero3.x = e3.x + K.ringRadius + K.ringWidth * 0.5 + hero3.radius + 0.6;
    hero3.z = e3.z;
    hero3.invuln = 0;
    step(h3.game, e3.attackDur - e3.attackT + 0.03);
    expect(h3.game.stats.damageTakenBySource.ring ?? 0).toBe(0);

    const h4 = makeGame(164);
    const c4 = h4.game.isletCenter(1);
    const hero4 = h4.game.activeHero();
    hero4.x = c4.x;
    hero4.z = c4.z;
    const e4 = spawnWild(h4.game, 'kettletoad', c4.x + 3, c4.z);
    step(h4.game, 1 / 60);
    hero4.x = e4.x + K.ringRadius;
    hero4.z = e4.z;
    const left4 = e4.attackDur - e4.attackT;
    step(h4.game, Math.max(0, left4 - 0.12));
    hero4.dodgeActive = true;
    hero4.dodgeT = 0.01;
    hero4.invuln = 0;
    step(h4.game, 0.2);
    expect(h4.game.stats.damageTakenBySource.ring ?? 0).toBe(0);
  });

  it('ember allies fight for the player', () => {
    const h = makeGame(171);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const target = dummy(h.game, c.x + 3, c.z);
    h.game.addAssist('foxfire');
    const a = h.game.assists[0]!;
    a.x = c.x + 1;
    a.z = c.z;
    a.attackCd = 0;
    step(h.game, 0.6);
    expect(target.hp).toBeCloseTo(400 - TUNING.assist.foxfire.damage, 3);
    expect(h.vfx.stats.lastNumberStyle).toBe('allyFoxfire');

    const h2 = makeGame(172);
    const c2 = h2.game.isletCenter(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c2.x;
    hero2.z = c2.z;
    const target2 = dummy(h2.game, c2.x + 3, c2.z);
    h2.game.addAssist('basaltusk');
    const a2 = h2.game.assists[0]!;
    a2.x = c2.x + 1;
    a2.z = c2.z;
    a2.attackCd = 0;
    step(h2.game, 0.35);
    expect(target2.hp).toBeCloseTo(400 - TUNING.assist.basaltusk.damage, 3);
    expect(h2.vfx.stats.lastNumberStyle).toBe('allyBasaltusk');

    const h3 = makeGame(173);
    const c3 = h3.game.isletCenter(1);
    const hero3 = h3.game.activeHero();
    hero3.x = c3.x;
    hero3.z = c3.z;
    const target3 = dummy(h3.game, c3.x + 3, c3.z);
    h3.game.addAssist('kettletoad');
    const a3 = h3.game.assists[0]!;
    a3.x = c3.x + 1;
    a3.z = c3.z;
    a3.attackCd = 0;
    step(h3.game, 1 / 60);
    expect(target3.hp).toBeCloseTo(400 - TUNING.assist.kettletoad.damage, 3);
    expect(target3.slowT).toBeGreaterThan(0);
    expect(target3.slowFactor).toBeLessThanOrEqual(0.7);
    expect(h3.vfx.stats.lastNumberStyle).toBe('allyKettletoad');
  });

  it('Kettletoad ally hardens the nearest pool every 12 s', () => {
    const h = makeGame(181);
    const pool = poolOnIslet(h.game, 1);
    h.game.god = true;
    const hero = h.game.activeHero();
    hero.x = pool.x + 5;
    hero.z = pool.z + 5;
    h.game.addAssist('kettletoad');
    const a = h.game.assists[0]!;
    a.attackCd = 999;
    expect(emberPools(h.game)[pool.index]!.state).toBe('lava');
    step(h.game, TUNING.assist.kettletoad.hardenEvery - 0.2);
    expect(emberPools(h.game)[pool.index]!.state).toBe('lava');
    step(h.game, 0.4);
    expect(emberPools(h.game)[pool.index]!.state).toBe('glass');
  });
});

describe('Ember stage ring', () => {
  it('sets the Ember Titan as boss and has the right roster and arena totals', () => {
    const total = (def: { waves: { entries: { count: number }[] }[] }): number => {
      let n = 0;
      for (const w of def.waves) for (const e of w.entries) n += e.count;
      return n;
    };
    expect(EMBER.boss).toBe(EMBER_TITAN);
    expect(EMBER.boss.id).toBe('emberTitan');
    for (const islet of [1, 2, 3] as const) {
      expect(EMBER.arenas[islet].waves).toHaveLength(islet === 3 ? 6 : 5);
      const inCaves = total(CAVES.arenas[islet]);
      expect(total(EMBER.arenas[islet])).toBe(islet === 3 ? inCaves - 5 : inCaves);
    }
    const wildsOf = (islet: 1 | 2 | 3): Set<string> => {
      const set = new Set<string>();
      for (const w of EMBER.arenas[islet].waves) for (const e of w.entries) set.add(e.wild);
      return set;
    };
    expect(wildsOf(1)).toEqual(new Set(['foxfire', 'fernhop']));
    expect(wildsOf(2)).toEqual(new Set(['kettletoad', 'foxfire']));
    expect(wildsOf(3)).toEqual(new Set(['foxfire', 'basaltusk', 'kettletoad']));
    const eliteWaves = EMBER.arenas[3].waves
      .map((w, i) => (w.entries.some((e) => e.elite) ? i + 1 : 0))
      .filter((i) => i > 0);
    expect(eliteWaves).toEqual([4]);
    for (const e of EMBER.arenas[3].waves[3]!.entries) {
      if (e.elite) expect(e.count).toBe(1);
    }
    const elites = new Set(EMBER.arenas[3].waves[3]!.entries.filter((e) => e.elite).map((e) => e.wild));
    expect(elites).toEqual(new Set(['foxfire', 'basaltusk', 'kettletoad']));
  });
});
