import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../caves/shared.ts', () => ({ breakPlates: vi.fn() }));

import { breakPlates } from '../caves/shared.ts';
import { Game } from '../sim.ts';
import type { TestHarness } from './helpers.ts';
import { hitEnemy, step, plainStats } from './helpers.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { StageDef } from '../stages/types.ts';
import { createCavesRule } from '../caves/rule.ts';
import type { CavesRule } from '../caves/rule.ts';
import {
  CAVES_BRIDGES,
  CAVES_CRYSTALS,
  CAVES_ISLETS,
  CAVE_ISLET_DEFS,
  PATH_WIDTH,
  pathDistanceAt,
} from '../../world/caves/layout.ts';
import { RULE_TUNING } from '../caves/tuning-rule.ts';
import { ALLY_BEHAVIOURS, registerAlly } from '../assist.ts';
import { WILD_BEHAVIOURS, registerWild } from '../enemies.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const CAVES_STAGE: StageDef = {
  ...MEADOW,
  id: 'caves',
  layout: CAVES_ISLETS as unknown as StageDef['layout'],
  crystals: { kind: 'resonance', perIslet: [1, 4, 4, 4, 4] },
  startPuddles: false,
  boons: ['longEcho', 'echoChamber', 'caveIn', 'lanternHeart'],
  enemyHpMul: 1.1,
  createRule: createCavesRule,
  moods: { explore: 'caves', boss: 'cavesBoss' },
  music: 'caves',
};

function makeCaves(seed = 101, islet = 1, team: readonly PlayableId[] = HERO_ORDER): TestHarness & { rule: CavesRule } {
  const world = createStubWorld({ layout: CAVES_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, CAVES_STAGE);
  plainStats(game);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, rule: game.rule as CavesRule };
}

function dummy(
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

function light(h: { game: Game }, x: number, z: number): void {
  h.game.damageCrystalsAt(x, z, 0.1, 1);
}

if (!ALLY_BEHAVIOURS.geodig) {
  registerAlly('geodig', {
    color: 0xffd15c,
    role: 'Joins you: erupts under your target',
    hoverY: 0,
    update: () => {},
  });
}

if (!WILD_BEHAVIOURS.pingwing) {
  registerWild('pingwing', {
    color: 0x7c8cf0,
    hoverY: 0.4,
    updateIdle: () => {},
    resolveAttack: () => {},
  });
}

describe('caves rule: resonance crystals', () => {
  it('places the resonance crystals from CAVES_CRYSTALS and starts dark', () => {
    const h = makeCaves();
    let expected = 0;
    for (let islet = 0; islet < CAVES_CRYSTALS.length; islet++) {
      const spots = CAVES_CRYSTALS[islet]!;
      expected += spots.length;
      const list = h.rule.crystals.filter((c) => c.islet === islet);
      expect(list).toHaveLength(spots.length);
      for (let i = 0; i < spots.length; i++) {
        expect(list[i]!.x).toBeCloseTo(spots[i]!.x, 6);
        expect(list[i]!.z).toBeCloseTo(spots[i]!.z, 6);
        expect(list[i]!.lit).toBe(0);
      }
    }
    expect(h.rule.crystals).toHaveLength(expected);
    expect(expected).toBe(1 + 4 * 4);
    expect(h.rule.lights).toHaveLength(0);
    expect(h.game.crystals).toHaveLength(0);
  });

  it('lights by walking within 2 m, lasts 16 s, and refreshes on any touch', () => {
    const h = makeCaves();
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    const hero = h.game.activeHero();
    hero.x = c.x + 2.05;
    hero.z = c.z;
    h.rule.update(h.game, 0.01);
    expect(c.lit).toBe(0);
    hero.x = c.x + 1.99;
    h.rule.update(h.game, 0.01);
    expect(c.lit).toBe(1);
    expect(c.flashSeq).toBeGreaterThan(0);
    expect(RULE_TUNING.crystal.lightDuration).toBe(16);
    expect(h.rule.lights).toHaveLength(1);
    expect(h.rule.lights[0]!.radius).toBe(9);
    expect(h.rule.lights[0]!.intensity).toBe(1);
    expect(h.vfx.stats.burstNames.get('crystalLight')).toBe(1);
    hero.x = c.x + 20;
    hero.z = c.z + 20;
    h.rule.update(h.game, 8);
    expect(c.lit).toBeCloseTo(0.5, 2);
    h.rule.update(h.game, 0.1);
    expect(c.lit).toBeLessThan(0.5);
    h.rule.update(h.game, 8.1);
    expect(c.lit).toBe(0);
    expect(h.rule.lights).toHaveLength(0);
    // touch again
    h.game.damageCrystalsAt(c.x, c.z, 0.1, 1);
    expect(c.lit).toBe(1);
    h.rule.update(h.game, 10);
    expect(c.lit).toBeCloseTo(6 / 16, 2);
    h.game.damageCrystalsAt(c.x, c.z, 0.1, 1);
    expect(c.lit).toBe(1);
  });

  it('lights on any hero hit through damageCrystalsAt, including projectiles', () => {
    const h = makeCaves();
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    h.game.damageCrystalsAt(c.x + 1.5, c.z, 0.8, 5);
    expect(c.lit).toBe(0);
    h.game.damageCrystalsAt(c.x + 1.5, c.z, 1.0, 5);
    expect(c.lit).toBe(1);
    const h2 = makeCaves();
    const c2 = h2.rule.crystals.find((x) => x.islet === 1)!;
    h2.game.spawnProjectile({
      kind: 'shard',
      element: 'light',
      owner: 'hero',
      source: 'bolt',
      x: c2.x,
      y: h2.world.heightAt(c2.x, c2.z) + 0.9,
      z: c2.z,
      dirX: 0,
      dirZ: 1,
      speed: 0,
      radius: 0.2,
      damage: 5,
      maxT: 1,
      homing: 0,
    });
    h2.game.stepFixed(1 / 60);
    expect(c2.lit).toBeGreaterThan(0.99);
  });

  it('the first lighting of each crystal drops a heal or mote pickup once', () => {
    const h = makeCaves();
    const arena = h.rule.crystals.filter((x) => x.islet === 1);
    light(h, arena[0]!.x, arena[0]!.z);
    expect(h.game.drops).toHaveLength(1);
    expect(h.game.drops[0]!.kind).toBe('heal');
    light(h, arena[1]!.x, arena[1]!.z);
    expect(h.game.drops).toHaveLength(2);
    expect(h.game.drops[1]!.kind).toBe('mote');
    light(h, arena[0]!.x, arena[0]!.z);
    expect(h.game.drops).toHaveLength(2);
    h.rule.update(h.game, 16.1);
    expect(arena[0]!.lit).toBe(0);
    light(h, arena[0]!.x, arena[0]!.z);
    expect(h.game.drops).toHaveLength(2);
  });

  it('Long Echo doubles the lit time to 32 s', () => {
    const base = makeCaves();
    const c0 = base.rule.crystals.find((x) => x.islet === 1)!;
    light(base, c0.x, c0.z);
    base.rule.update(base.game, 8);
    expect(c0.lit).toBeCloseTo(0.5, 2);
    const h = makeCaves();
    h.game.giveBoon('longEcho');
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    light(h, c.x, c.z);
    h.rule.update(h.game, 8);
    expect(c.lit).toBeCloseTo(24 / 32, 2);
    expect(RULE_TUNING.crystal.lightDuration * RULE_TUNING.crystal.longEchoMul).toBe(32);
  });

  it('rule.lights holds the nearest 8 lit crystals with no new light objects per frame', () => {
    const h = makeCaves();
    for (const c of h.rule.crystals) light(h, c.x, c.z);
    h.rule.update(h.game, 0.01);
    expect(h.rule.lights).toHaveLength(8);
    const hero = h.game.activeHero();
    const expected = h.rule.crystals
      .map((c) => ({ c, d: Math.hypot(c.x - hero.x, c.z - hero.z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 8)
      .map((v) => v.c);
    for (let i = 0; i < 8; i++) {
      expect(h.rule.lights[i]!.x).toBe(expected[i]!.x);
      expect(h.rule.lights[i]!.z).toBe(expected[i]!.z);
    }
    const first = h.rule.lights[0]!;
    h.rule.update(h.game, 0.01);
    expect(h.rule.lights[0]).toBe(first);
  });

  it('litCrystalAt, snuffAll and unlitCrystalNear behave as the boss and bot expect', () => {
    const h = makeCaves();
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    expect(h.rule.litCrystalAt(c.x, c.z, 0.5)).toBe(false);
    expect(h.rule.unlitCrystalNear(c.x, c.z, 0.1)).toBe(c);
    light(h, c.x, c.z);
    expect(h.rule.litCrystalAt(c.x, c.z, 0.5)).toBe(true);
    expect(h.rule.litCrystalAt(c.x + 2, c.z, 0.5)).toBe(false);
    expect(h.rule.unlitCrystalNear(c.x, c.z, 0.1)).toBeNull();
    h.rule.snuffAll();
    expect(c.lit).toBe(0);
    expect(h.rule.litCrystalAt(c.x, c.z, 0.5)).toBe(false);
    expect(h.rule.lights).toHaveLength(0);
  });

  it('all four lit at once triggers resonance: 26 damage, 1 s stagger, breakPlates all, 20 s lockout', () => {
    const h = makeCaves();
    vi.mocked(breakPlates).mockClear();
    h.game.giveBoon('longEcho');
    const center = h.game.isletCenter(1);
    const foes = [
      dummy(h, 'fernhop', center.x + 1, center.z, 1000, 'idle'),
      dummy(h, 'fernhop', center.x - 2, center.z, 1000, 'idle'),
      dummy(h, 'honeyguard', center.x, center.z + 2, 1000, 'idle'),
    ];
    const elsewhere = makeCaves();
    const far = dummy(
      elsewhere,
      'fernhop',
      elsewhere.game.isletCenter(2).x,
      elsewhere.game.isletCenter(2).z,
      1000,
      'idle'
    );
    const arena = h.rule.crystals.filter((x) => x.islet === 1);
    for (const c of arena) light(h, c.x, c.z);
    h.rule.update(h.game, 0.01);
    expect(vi.mocked(breakPlates)).toHaveBeenCalledWith(h.game, 'all');
    for (const e of foes) {
      expect(e.hp).toBe(1000 - 26);
      expect(e.state).toBe('stunned');
      expect(e.stunT).toBeGreaterThanOrEqual(1);
    }
    expect(far.hp).toBe(1000);
    expect(h.vfx.stats.burstNames.get('resonance')).toBe(1);
    expect(h.audio.count('resonance')).toBe(1);
    expect(h.rule.resonanceCharge).toBe(0);
    expect(h.rule.resonanceSeq).toBe(1);
    // lockout: still all lit at t=19, no second resonance
    for (const e of foes) {
      e.hp = 1000;
      e.maxHp = 1000;
      e.state = 'idle';
      e.stunT = 0;
      e.waverUsed = true;
    }
    h.rule.update(h.game, 19);
    expect(foes[0]!.hp).toBe(1000);
    expect(h.rule.resonanceCharge).toBeCloseTo(0.95, 5);
    expect(h.rule.resonanceSeq).toBe(1);
    // after 20 s the lockout ends and the still-lit crystals answer again
    h.rule.update(h.game, 1.1);
    expect(foes[0]!.hp).toBe(1000 - 26);
    expect(h.rule.resonanceSeq).toBe(2);
  });

  it('chimes when the next resonance is ready, only with an enemy about', () => {
    for (const enemy of [true, false]) {
      const h = makeCaves();
      const isl = h.game.isletCenter(1);
      const foe = dummy(h, 'fernhop', isl.x + 1, isl.z, 1000, 'idle');
      for (const c of h.rule.crystals.filter((x) => x.islet === 1)) light(h, c.x, c.z);
      h.rule.update(h.game, 0.01);
      expect(h.rule.resonanceSeq).toBe(1);
      h.rule.update(h.game, 19);
      if (!enemy) foe.state = 'dead';
      const chimes = h.audio.count('crystalChime');
      h.rule.update(h.game, 1.1);
      expect(h.rule.resonanceCharge).toBe(1);
      expect(h.audio.count('crystalChime') - chimes).toBe(enemy ? 1 : 0);
      h.rule.update(h.game, 0.1);
      expect(h.audio.count('crystalChime') - chimes).toBe(enemy ? 1 : 0);
    }
  });

  it('crystals work the same on the boss terrace as in the arenas', () => {
    const h = makeCaves(101, 4);
    const boss = dummy(h, 'honeyguard', h.game.isletCenter(4).x, h.game.isletCenter(4).z, 1000, 'idle');
    const arena = h.rule.crystals.filter((x) => x.islet === 4);
    expect(arena).toHaveLength(4);
    for (const c of arena) light(h, c.x, c.z);
    h.rule.update(h.game, 0.01);
    expect(boss.hp).toBe(1000 - 26);
    expect(boss.stunT).toBeGreaterThanOrEqual(1);
  });

  it('echo: 0.35 s later beams hit the 2 nearest enemies within 7 m for 20 damage and the element mark, with 1.5 s cooldown per crystal', () => {
    const h = makeCaves();
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    const hero = h.game.activeHero();
    const isl = h.game.isletCenter(1);
    hero.x = isl.x;
    hero.z = isl.z;
    light(h, c.x, c.z);
    const target = dummy(h, 'honeyguard', c.x + 4.5, c.z, 5000);
    const e1 = dummy(h, 'fernhop', c.x - 1, c.z, 1000);
    const e2 = dummy(h, 'fernhop', c.x - 1, c.z + 1, 1000);
    const e3 = dummy(h, 'fernhop', c.x - 1, c.z - 1, 1000);
    const outOfRange = dummy(h, 'fernhop', c.x - 8, c.z, 1000);
    e1.mark = 'fire';
    e1.markT = 5;
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    expect(h.vfx.stats.burstNames.get('crystalEcho')).toBe(1);
    const flash = c.flashSeq;
    const comboBefore = h.game.combo;
    const reactionsBefore = h.game.stats.reactions;
    const procsBefore = { ...h.game.boonProcs };
    const eventsBefore = h.game.events.length;
    step(h.game, 0.3);
    expect(e1.hp).toBe(1000);
    expect(e2.hp).toBe(1000);
    expect(e3.hp).toBe(1000);
    const beamsBefore = h.vfx.stats.beams;
    const chimesBefore = h.audio.count('crystalChime');
    step(h.game, 0.1);
    const echoTargets = [e1, e2, e3].filter((e) => e.hp < 1000);
    expect(echoTargets).toHaveLength(2);
    expect(c.flashSeq).toBe(flash + 1);
    for (const e of echoTargets) {
      expect(e.hp).toBe(1000 - 20);
      expect(e.mark).toBe('earth');
      expect(e.markT).toBeCloseTo(TUNING.markDuration, 1);
    }
    expect(outOfRange.hp).toBe(1000);
    expect(e1.mark).toBe('earth');
    expect(h.vfx.stats.beams - beamsBefore).toBe(2);
    expect(h.audio.count('crystalChime') - chimesBefore).toBe(2);
    expect(h.vfx.stats.beamWidths.slice(-2).every((w) => (w ?? 0) > 0.32)).toBe(true);
    expect(h.vfx.stats.numberTexts).toContain('ECHO');
    expect(h.game.combo).toBe(comboBefore);
    expect(h.game.stats.reactions).toBe(reactionsBefore);
    expect(h.game.events.length).toBe(eventsBefore);
    expect(h.game.boonProcs).toEqual(procsBefore);
    // cooldown blocks an immediate second combo
    const hpBeforeSecond = echoTargets[0]!.hp;
    target.mark = null;
    target.markT = 0;
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    step(h.game, 0.4);
    expect(echoTargets[0]!.hp).toBe(hpBeforeSecond);
    // after 1.5 s from the first combo the crystal answers again
    step(h.game, 1.2);
    target.mark = null;
    target.markT = 0;
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    step(h.game, 0.4);
    expect(echoTargets[0]!.hp).toBe(hpBeforeSecond - 20);
  });

  it('Echo Chamber hits four enemies instead of two', () => {
    const h = makeCaves();
    h.game.giveBoon('echoChamber');
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    light(h, c.x, c.z);
    const target = dummy(h, 'honeyguard', c.x + 4.5, c.z, 5000);
    const foes: EnemyState[] = [];
    for (let i = -2; i <= 2; i++) foes.push(dummy(h, 'fernhop', c.x - 1, c.z + i, 1000));
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    step(h.game, 0.45);
    const hit = foes.filter((e) => e.hp < 1000);
    expect(hit).toHaveLength(4);
    for (const e of hit) expect(e.hp).toBe(1000 - 20);
  });

  it('an echo never counts as a combo, chains, or triggers a power-up', () => {
    const h = makeCaves();
    h.game.giveBoon('prismHeart');
    h.game.giveBoon('chainSpark');
    h.game.giveBoon('steamEngine');
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    const hero = h.game.activeHero();
    const isl = h.game.isletCenter(1);
    hero.x = isl.x;
    hero.z = isl.z;
    light(h, c.x, c.z);
    const target = dummy(h, 'honeyguard', c.x + 5.4, c.z, 5000);
    const e1 = dummy(h, 'fernhop', c.x - 1, c.z, 1000);
    const e2 = dummy(h, 'fernhop', c.x - 1, c.z + 1, 1000);
    e1.mark = 'fire';
    e1.markT = 5;
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    h.game.boonProcs = {};
    hero.cooldowns.q = 5;
    hero.cooldowns.e = 5;
    const comboBefore = h.game.combo;
    const reactionsBefore = h.game.stats.reactions;
    const eventsBefore = h.game.events.length;
    const fxBefore = h.game.reactionFx.length;
    step(h.game, 0.45);
    expect([e1, e2].some((e) => e.hp === 1000 - 20)).toBe(true);
    expect(e1.hp === 1000 - 20 || e2.hp === 1000 - 20).toBe(true);
    expect(h.game.combo).toBe(comboBefore);
    expect(h.game.stats.reactions).toBe(reactionsBefore);
    expect(h.game.events.length).toBe(eventsBefore);
    expect(h.game.boonProcs).toEqual({});
    expect(h.game.reactionFx.length).toBe(fxBefore);
    expect(hero.cooldowns.q).toBeGreaterThan(4.4);
    expect(hero.cooldowns.e).toBeGreaterThan(4.4);
    expect(e1.mark).toBe('earth');
  });

  it('Lantern Heart makes the hero a lit crystal source for echoes', () => {
    const h = makeCaves();
    h.game.giveBoon('lanternHeart');
    const isl = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = isl.x;
    hero.z = isl.z;
    expect(h.rule.crystals.every((c) => c.lit === 0)).toBe(true);
    const target = dummy(h, 'honeyguard', hero.x + 4.8, hero.z, 5000);
    const e1 = dummy(h, 'fernhop', hero.x - 1, hero.z, 1000);
    const e2 = dummy(h, 'fernhop', hero.x - 1, hero.z + 1, 1000);
    const e3 = dummy(h, 'fernhop', hero.x - 1, hero.z - 1, 1000);
    const beamsBefore = h.vfx.stats.beams;
    hitEnemy(h, target, 'fire', 5);
    hitEnemy(h, target, 'water', 5);
    step(h.game, 0.45);
    const hit = [e1, e2, e3].filter((e) => e.hp < 1000);
    expect(hit).toHaveLength(2);
    for (const e of hit) expect(e.hp).toBe(1000 - 20);
    expect(h.vfx.stats.beams - beamsBefore).toBe(2);
    expect(h.rule.crystals.every((c) => c.lit === 0)).toBe(true);
  });

  it('a combo more than 6 m from a lit crystal does not echo', () => {
    const h = makeCaves();
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    light(h, c.x, c.z);
    const target = dummy(h, 'honeyguard', c.x + 6.3, c.z, 5000);
    const near = dummy(h, 'fernhop', c.x - 1, c.z, 1000);
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    step(h.game, 0.45);
    expect(near.hp).toBe(1000);
  });

  it('an echo kill does not trigger Wildfire or other power-up effects', () => {
    const h = makeCaves();
    h.game.giveBoon('wildfire');
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    light(h, c.x, c.z);
    const target = dummy(h, 'honeyguard', c.x + 4.5, c.z, 5000);
    const victim = dummy(h, 'fernhop', c.x - 1, c.z, 5);
    victim.maxHp = 100;
    victim.burnT = 2;
    victim.burnDps = 6;
    const igniteBefore = h.world.igniteCount;
    hitEnemy(h, target, 'water', 5);
    hitEnemy(h, target, 'earth', 5);
    step(h.game, 0.45);
    expect(h.game.enemies.includes(victim)).toBe(false);
    expect(h.world.igniteCount).toBe(igniteBefore);
    expect(h.game.boonProcCount('wildfire')).toBe(0);
  });

  it('Cave-In drops a stalactite on the attacker on a perfect dodge', () => {
    const h = makeCaves();
    const e = dummy(h, 'fernhop', 10, 10, 500);
    h.rule.onPerfectDodge(h.game, e.id);
    expect(h.rule.stalactites).toHaveLength(0);
    h.game.giveBoon('caveIn');
    h.rule.onPerfectDodge(h.game, e.id);
    expect(h.rule.stalactites).toHaveLength(1);
    expect(h.rule.stalactites[0]!.x).toBe(10);
    expect(h.rule.stalactites[0]!.z).toBe(10);
    expect(h.game.boonProcCount('caveIn')).toBe(1);
  });
});

describe('caves rule: resonance needs a target', () => {
  it('does not trigger resonance on an empty islet and answers once an enemy is there', () => {
    const h = makeCaves();
    vi.mocked(breakPlates).mockClear();
    const arena = h.rule.crystals.filter((x) => x.islet === 1);
    for (const c of arena) light(h, c.x, c.z);
    h.rule.update(h.game, 0.01);
    expect(vi.mocked(breakPlates)).not.toHaveBeenCalled();
    expect(h.vfx.stats.burstNames.get('resonance') ?? 0).toBe(0);
    const isl = h.game.isletCenter(1);
    const foe = dummy(h, 'fernhop', isl.x + 1, isl.z, 1000, 'idle');
    h.rule.update(h.game, 0.01);
    expect(vi.mocked(breakPlates)).toHaveBeenCalledWith(h.game, 'all');
    expect(foe.hp).toBe(1000 - RULE_TUNING.crystal.resonanceDamage);
    expect(h.vfx.stats.numberTexts).toContain('RESONANCE!');
  });

  it('ignores dead, purified and out-of-islet enemies', () => {
    const h = makeCaves();
    const arena = h.rule.crystals.filter((x) => x.islet === 1);
    for (const c of arena) light(h, c.x, c.z);
    const isl = h.game.isletCenter(1);
    const other = h.game.isletCenter(2);
    const far = dummy(h, 'fernhop', other.x + 1, other.z, 1000, 'idle');
    const dead = dummy(h, 'fernhop', isl.x, isl.z + 1, 1000, 'dead');
    h.rule.update(h.game, 0.01);
    expect(far.hp).toBe(1000);
    expect(dead.hp).toBe(1000);
    expect(h.vfx.stats.burstNames.get('resonance') ?? 0).toBe(0);
  });
});

describe('caves rule: friendly stalactites', () => {
  it('hero-caused stalactites use the friendly decal and never hurt heroes', () => {
    const h = makeCaves();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.hp = 100;
    const near = dummy(h, 'honeyguard', 1, 0, 500, 'idle');
    h.rule.onHeavySlam(h.game, 0, 0);
    expect(h.vfx.stats.telegraphHostile.at(-1)).toBe(false);
    h.rule.update(h.game, 1.2);
    expect(hero.hp).toBe(100);
    expect(near.hp).toBe(500 - 60);
  });

  it('Cave-In stalactites use the friendly decal and never hurt heroes', () => {
    const h = makeCaves();
    h.game.giveBoon('caveIn');
    const hero = h.game.activeHero();
    hero.x = 10;
    hero.z = 10;
    hero.hp = 100;
    const e = dummy(h, 'fernhop', 10, 10, 500);
    h.rule.onPerfectDodge(h.game, e.id);
    expect(h.rule.stalactites).toHaveLength(1);
    expect(h.vfx.stats.telegraphHostile.at(-1)).toBe(false);
    h.rule.update(h.game, 1.2);
    expect(hero.hp).toBe(100);
  });

  it('enemy and boss slams stay hostile, red and hurt heroes', () => {
    const h = makeCaves();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.hp = 100;
    h.rule.onHeavySlam(h.game, 0, 0, false);
    expect(h.vfx.stats.telegraphHostile.at(-1)).toBe(true);
    h.rule.update(h.game, 1.2);
    expect(hero.hp).toBe(100 - RULE_TUNING.stalactite.heroDamage);
  });
});

describe('caves rule: stalactites', () => {
  it('warn for 1.1 s, radius 2.2, deal 14 to heroes and 60 with 1 s stagger to enemies', () => {
    const h = makeCaves();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.hp = 100;
    const near = dummy(h, 'honeyguard', 1, 0, 500, 'idle');
    const far = dummy(h, 'fernhop', 4.5, 0, 500, 'idle');
    h.rule.onHeavySlam(h.game, 0, 0, false);
    expect(h.rule.stalactites).toHaveLength(1);
    const s = h.rule.stalactites[0]!;
    expect(s.warn).toBe(true);
    expect(s.fallen).toBe(false);
    h.rule.update(h.game, 1.0);
    expect(s.warn).toBe(true);
    expect(near.hp).toBe(500);
    expect(hero.hp).toBe(100);
    h.rule.update(h.game, 0.11);
    expect(s.warn).toBe(false);
    expect(s.fallen).toBe(true);
    expect(near.hp).toBe(500 - 60);
    expect(near.stunT).toBeCloseTo(1, 2);
    expect(far.hp).toBe(500);
    expect(far.stunT).toBe(0);
    expect(hero.hp).toBe(100 - 14);
    expect(h.vfx.stats.burstNames.get('rockfall')).toBe(1);
    expect(RULE_TUNING.stalactite.radius).toBe(2.2);
    expect(RULE_TUNING.stalactite.warnTime).toBe(1.1);
  });

  it('never takes a hero or enemy below the taming threshold and never kills', () => {
    const h = makeCaves();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const floor = hero.maxHp * TUNING.enemies.tameThreshold;
    hero.hp = floor + 3;
    h.rule.onHeavySlam(h.game, 0, 0, false);
    h.rule.update(h.game, 1.2);
    expect(hero.hp).toBeGreaterThanOrEqual(floor - 1e-6);
    expect(hero.hp).toBeCloseTo(floor, 4);
    expect(hero.down).toBe(false);
    const h2 = makeCaves();
    const hero2 = h2.game.activeHero();
    hero2.x = 0;
    hero2.z = 0;
    hero2.hp = 5;
    h2.rule.onHeavySlam(h2.game, 0, 0, false);
    h2.rule.update(h2.game, 1.2);
    expect(hero2.hp).toBe(5);
    expect(hero2.down).toBe(false);

    const h3 = makeCaves();
    const hero3 = h3.game.activeHero();
    hero3.x = 1000;
    hero3.z = 1000;
    const e = dummy(h3, 'fernhop', 0, 0, 50, 'idle');
    e.maxHp = 150;
    const eFloor = e.maxHp * TUNING.enemies.tameThreshold;
    h3.rule.onHeavySlam(h3.game, 0, 0, false);
    h3.rule.update(h3.game, 1.2);
    expect(e.hp).toBeGreaterThanOrEqual(eFloor - 1e-6);
    expect(e.hp).toBeCloseTo(eFloor, 4);
    expect(e.state).not.toBe('dead');
    const h4 = makeCaves();
    const hero4 = h4.game.activeHero();
    hero4.x = 1000;
    hero4.z = 1000;
    const low = dummy(h4, 'fernhop', 0, 0, 20, 'idle');
    low.maxHp = 150;
    h4.rule.onHeavySlam(h4.game, 0, 0, false);
    h4.rule.update(h4.game, 1.2);
    expect(low.hp).toBe(20);
    expect(low.state).not.toBe('dead');
  });

  it('drops one every 7 s in arena 2 and every 5 s in arena 3, aimed at an enemy near the hero', () => {
    const h = makeCaves(101, 2);
    const hero = h.game.activeHero();
    const isl = h.game.isletCenter(2);
    hero.x = isl.x;
    hero.z = isl.z;
    const e = dummy(h, 'fernhop', isl.x + 3, isl.z, 500);
    h.rule.update(h.game, 6.9);
    expect(h.rule.stalactites).toHaveLength(0);
    h.rule.update(h.game, 0.2);
    expect(h.rule.stalactites).toHaveLength(1);
    expect(h.rule.stalactites[0]!.x).toBeCloseTo(e.x, 4);
    expect(h.rule.stalactites[0]!.z).toBeCloseTo(e.z, 4);

    const h3 = makeCaves(102, 3);
    const hero3 = h3.game.activeHero();
    const isl3 = h3.game.isletCenter(3);
    hero3.x = isl3.x;
    hero3.z = isl3.z;
    dummy(h3, 'fernhop', isl3.x + 3, isl3.z, 500);
    h3.rule.update(h3.game, 4.9);
    expect(h3.rule.stalactites).toHaveLength(0);
    h3.rule.update(h3.game, 0.2);
    expect(h3.rule.stalactites).toHaveLength(1);

    const empty = makeCaves(103, 2);
    const heroEmpty = empty.game.activeHero();
    const islEmpty = empty.game.isletCenter(2);
    heroEmpty.x = islEmpty.x;
    heroEmpty.z = islEmpty.z;
    empty.rule.update(empty.game, 8);
    expect(empty.rule.stalactites).toHaveLength(0);
  });

  it('heavy ground slams also drop one, at most every 4 s', () => {
    const h = makeCaves();
    h.rule.onHeavySlam(h.game, 0, 0, false);
    expect(h.rule.stalactites).toHaveLength(1);
    h.rule.onHeavySlam(h.game, 1, 1, false);
    expect(h.rule.stalactites).toHaveLength(1);
    h.rule.update(h.game, 4.1);
    h.rule.onHeavySlam(h.game, 2, 2, false);
    expect(h.rule.stalactites).toHaveLength(1);
    expect(h.rule.stalactites[0]!.x).toBe(2);
  });

  it('rain places eight stalactites over 6 s and never hurts what the boss summoned during the rain', () => {
    const h = makeCaves(101, 4);
    const hero = h.game.activeHero();
    const isl = h.game.isletCenter(4);
    hero.x = isl.x;
    hero.z = isl.z;
    hero.hp = 100;
    const old = dummy(h, 'fernhop', isl.x + 1, isl.z, 500, 'stunned');
    h.rule.rain(8, 6);
    const ping = dummy(h, 'pingwing', isl.x + 2, isl.z, 100);
    const spawned = dummy(h, 'fernhop', isl.x + 3, isl.z, 500);
    h.rule.update(h.game, 0.01);
    expect(h.rule.stalactites).toHaveLength(1);
    const s = h.rule.stalactites[0]!;
    for (const e of [old, ping, spawned]) {
      e.x = s.x;
      e.z = s.z;
      e.prevX = s.x;
      e.prevZ = s.z;
    }
    hero.x = s.x + 1;
    hero.z = s.z;
    h.rule.update(h.game, 1.2);
    expect(ping.hp).toBe(100);
    expect(spawned.hp).toBe(500);
    expect(old.hp).toBe(500 - 60);
    expect(hero.hp).toBe(100 - 14);

    const h2 = makeCaves(102, 4);
    h2.rule.rain(8, 6);
    for (let i = 0; i < 60; i++) h2.rule.update(h2.game, 0.1);
    expect(h2.vfx.stats.telegraphs).toBe(8);
  });
});

describe('caves rule: curios', () => {
  beforeEach(() => {
    void createFreshSave();
    void createStubUi();
  });

  it('nest appears after arena 1 only when there is no ally', () => {
    const h = makeCaves(101, 1);
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.curio.kind).toBe('nest');
    expect(h.rule.curio.islet).toBe(1);
    expect(h.rule.curio.prompt.length).toBeGreaterThan(12);
    expect(h.rule.curio.progress).toBe(0);
    expect(h.rule.curio.used).toBe(false);
    expect(h.world.isWalkable(h.rule.curio.x, h.rule.curio.z)).toBe(true);
    const withAlly = makeCaves(101, 1);
    withAlly.game.addAssist('fernhop');
    withAlly.rule.onArenaCleared(withAlly.game, 1);
    expect(withAlly.rule.curio.kind).toBeNull();
  });

  it('pool appears after arena 2, takes 20 HP (never below 1) and asks for two power-up choices', () => {
    const h = makeCaves(101, 2);
    h.rule.onArenaCleared(h.game, 2);
    expect(h.rule.curio.kind).toBe('pool');
    const curio = h.rule.curio;
    const hero = h.game.activeHero();
    h.game.heroes[0]!.hp = 50;
    h.game.heroes[1]!.hp = 5;
    h.game.heroes[2]!.hp = 1;
    hero.x = curio.x;
    hero.z = curio.z;
    h.frame.tameHeld = true;
    step(h.game, 1.2, h.frame);
    h.frame.tameHeld = false;
    expect(curio.used).toBe(true);
    expect(curio.progress).toBe(1);
    expect(h.game.heroes[0]!.hp).toBe(30);
    expect(h.game.heroes[1]!.hp).toBeGreaterThanOrEqual(1);
    expect(h.game.heroes[1]!.hp).toBeLessThan(1.2);
    expect(h.game.heroes[2]!.hp).toBeGreaterThanOrEqual(1);
    expect(h.game.heroes[2]!.hp).toBeLessThan(1.2);
    for (const heroState of h.game.heroes) {
      expect(heroState.hp).toBeGreaterThanOrEqual(1);
      expect(heroState.down).toBe(false);
    }
    const ev = h.game.events.find((e) => (e as { type: string }).type === 'curioBoon') as
      { type: string; choices?: number } | undefined;
    expect(ev?.choices).toBe(2);
  });

  it('nest joins through the assist functions, preferring Geodig, without pushing a tamed event', () => {
    const h = makeCaves(101, 1);
    h.rule.onArenaCleared(h.game, 1);
    const curio = h.rule.curio;
    const hero = h.game.activeHero();
    const tamedBefore = h.game.stats.tamed.length;
    hero.x = curio.x;
    hero.z = curio.z;
    h.frame.tameHeld = true;
    step(h.game, 1.2, h.frame);
    h.frame.tameHeld = false;
    expect(curio.used).toBe(true);
    expect(h.game.assists).toHaveLength(1);
    expect(h.game.assists[0]!.wild).toBe('geodig');
    expect(h.game.assists[0]!.level).toBe(1);
    expect(h.game.stats.tamed.length).toBe(tamedBefore);
    expect(h.game.events.some((e) => (e as { type: string }).type === 'tamed')).toBe(false);
  });

  it('is used only within 2.2 m while holding the tame button and nothing can be tamed', () => {
    const h = makeCaves(101, 1);
    h.rule.onArenaCleared(h.game, 1);
    const curio = h.rule.curio;
    const hero = h.game.activeHero();
    hero.x = curio.x + 2.3;
    hero.z = curio.z;
    h.frame.tameHeld = true;
    step(h.game, 0.5, h.frame);
    expect(curio.progress).toBe(0);
    // the hold began out of range, so walking in while still holding does not count
    hero.x = curio.x + 2.1;
    hero.z = curio.z;
    step(h.game, 0.3, h.frame);
    expect(curio.progress).toBe(0);
    h.frame.tameHeld = false;
    step(h.game, 0.1, h.frame);
    // a fresh hold that starts in range does count
    h.frame.tameHeld = true;
    step(h.game, 0.3, h.frame);
    expect(curio.progress).toBeGreaterThan(0.1);
    h.frame.tameHeld = false;
    step(h.game, 0.5, h.frame);
    expect(curio.progress).toBe(0);
    // a tameable enemy in range blocks the curio
    hero.x = curio.x;
    hero.z = curio.z;
    const e = dummy(h, 'fernhop', hero.x + 1, hero.z, 20);
    e.wavering = true;
    e.state = 'waver';
    e.waverT = 30;
    h.frame.tameHeld = true;
    step(h.game, 0.3, h.frame);
    expect(curio.progress).toBe(0);
  });
});

describe('caves rule: curio placement and hold start', () => {
  it('stands beside the exit bridge, off the path and never in the centre', () => {
    for (const islet of [1, 2]) {
      const h = makeCaves(101, islet);
      h.rule.onArenaCleared(h.game, islet);
      const curio = h.rule.curio;
      expect(curio.kind).not.toBeNull();
      const def = CAVE_ISLET_DEFS[islet]!;
      expect(Math.hypot(curio.x - def.x, curio.z - def.z)).toBeGreaterThan(3);
      const b = CAVES_BRIDGES[islet]!;
      expect(Math.hypot(curio.x - b.startX, curio.z - b.startZ)).toBeLessThan(6.5);
      expect(pathDistanceAt(islet, curio.x, curio.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.9);
      expect(h.world.isWalkable(curio.x, curio.z)).toBe(true);
    }
  });

  it('a hold that began before the curio existed does not count', () => {
    const h = makeCaves(101, 1);
    const hero = h.game.activeHero();
    hero.hp = 100;
    h.frame.tameHeld = true;
    step(h.game, 0.2, h.frame);
    h.rule.onArenaCleared(h.game, 1);
    const curio = h.rule.curio;
    expect(curio.kind).toBe('nest');
    hero.x = curio.x;
    hero.z = curio.z;
    step(h.game, 1.3, h.frame);
    expect(curio.used).toBe(false);
    expect(curio.progress).toBe(0);
    h.frame.tameHeld = false;
    step(h.game, 0.1, h.frame);
    h.frame.tameHeld = true;
    step(h.game, 1.3, h.frame);
    expect(curio.used).toBe(true);
  });
});

describe('caves rule: reset', () => {
  it('clears crystals, stalactites, lights and curio on a new run', () => {
    const h = makeCaves(101, 1);
    const c = h.rule.crystals.find((x) => x.islet === 1)!;
    light(h, c.x, c.z);
    h.rule.onHeavySlam(h.game, 0, 0, false);
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.stalactites.length).toBe(1);
    h.rule.reset(h.game);
    expect(h.rule.crystals.every((x) => x.lit === 0 && x.flashSeq === 0)).toBe(true);
    expect(h.rule.stalactites).toHaveLength(0);
    expect(h.rule.lights).toHaveLength(0);
    expect(h.rule.curio.kind).toBeNull();
    expect(h.rule.curio.progress).toBe(0);
  });
});
