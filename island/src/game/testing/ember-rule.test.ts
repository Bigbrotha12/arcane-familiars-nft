import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { TestHarness } from './helpers.ts';
import { hitEnemy, step, plainStats } from './helpers.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING, BOON_DEFS, BOON_PREFS, boonUsefulForTeam, reactionKind } from '../tuning.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { StageDef } from '../stages/types.ts';
import { createEmberRule } from '../ember/rule.ts';
import type { EmberRule } from '../ember/rule.ts';
import { EMBER_CHANNELS, EMBER_CURIO, EMBER_ISLETS, EMBER_POOLS, channelDistance } from '../../world/ember/layout.ts';
import { RULE_TUNING } from '../ember/tuning-rule.ts';
import {
  burstPool,
  hardenPool,
  nearestPool,
  onBurst,
  onGlass,
  onLava,
  poolAt,
  startBossSurges,
  stopBossSurges,
} from '../ember/shared.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { damageEnemy } from '../combat.ts';

const EMBER_STAGE: StageDef = {
  ...MEADOW,
  id: 'ember',
  layout: EMBER_ISLETS as unknown as StageDef['layout'],
  crystals: { kind: 'pickup', perIslet: [0, 0, 0, 0, 0] },
  startPuddles: false,
  boons: ['slowGlass', 'bigBang', 'fireWalker', 'glassblower'],
  enemyHpMul: 1,
  createRule: createEmberRule,
  moods: { explore: 'ember', boss: 'emberBoss' },
  music: 'ember',
};

interface EmberHarness extends TestHarness {
  rule: EmberRule;
}

function makeEmber(seed = 101, islet = 1, team: readonly PlayableId[] = HERO_ORDER): EmberHarness {
  const world = createStubWorld({ layout: EMBER_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, EMBER_STAGE);
  plainStats(game);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, rule: game.rule as EmberRule };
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

function castArea(
  h: TestHarness,
  x: number,
  z: number,
  radius: number,
  element: 'fire' | 'water' | 'light' | 'wind' | 'earth'
): void {
  h.game.abilityArea(x, z, radius, element);
  h.game.onAbilityUsed?.(h.game.activeHero(), 'q');
}

function poolsOn(h: { rule: EmberRule }, islet: number) {
  return h.rule.pools.filter((p) => p.islet === islet);
}

function poolIndex(h: { rule: EmberRule }, x: number, z: number): number {
  return h.rule.pools.findIndex((p) => p.x === x && p.z === z);
}

describe('ember rule: pools and view', () => {
  it('places pools from EMBER_POOLS with radius 2.4 and the plain view state', () => {
    const h = makeEmber();
    expect(poolAt(h.game, 999, 999)).toBeNull();
    const expected = 1 + 2 + 3 + 3 + 3;
    expect(h.rule.pools).toHaveLength(expected);
    expect(poolsOn(h, 0)).toHaveLength(1);
    expect(poolsOn(h, 1)).toHaveLength(2);
    expect(poolsOn(h, 2)).toHaveLength(3);
    expect(poolsOn(h, 3)).toHaveLength(3);
    expect(poolsOn(h, 4)).toHaveLength(3);
    let idx = 0;
    for (let islet = 0; islet < EMBER_POOLS.length; islet++) {
      for (const spot of EMBER_POOLS[islet]!) {
        const p = h.rule.pools[idx]!;
        expect(p.x).toBe(spot.x);
        expect(p.z).toBe(spot.z);
        expect(p.r).toBe(2.4);
        expect(p.islet).toBe(islet);
        expect(p.state).toBe('lava');
        expect(p.cool).toBe(0);
        expect(p.left).toBe(0);
        expect(p.seq).toBe(0);
        expect(Object.keys(p)).not.toContain('index');
        expect(poolAt(h.game, p.x, p.z)?.index).toBe(idx);
        idx++;
      }
    }
  });

  it('the start pool hardens at once with any ability within 3.5 m of its edge and opens the gate', () => {
    const h = makeEmber(101, 0);
    const start = poolsOn(h, 0)[0]!;
    const startIdx = poolIndex(h, start.x, start.z);
    expect(h.rule.startGateOpen(h.game)).toBe(false);
    castArea(h, start.x + start.r + 3.71, start.z, 0.2, 'fire');
    expect(start.state).toBe('lava');
    expect(h.rule.startGateOpen(h.game)).toBe(false);
    castArea(h, start.x + start.r + 3.5, start.z, 0.2, 'fire');
    expect(start.state).toBe('glass');
    expect(h.rule.startGateOpen(h.game)).toBe(true);
    expect(h.vfx.stats.burstNames.get('crystalLight')).toBe(1);
    expect(h.audio.count('lavaHarden')).toBe(1);
    expect(h.game.events).toContainEqual({ type: 'lavaHarden', x: start.x, z: start.z });
    expect(startIdx).toBe(0);
  });

  it('the start gate also opens after 12 s without any ability', () => {
    const h = makeEmber(101, 0);
    h.rule.update(h.game, 11.9);
    expect(h.rule.startGateOpen(h.game)).toBe(false);
    h.rule.update(h.game, 0.2);
    expect(h.rule.startGateOpen(h.game)).toBe(true);
    expect(RULE_TUNING.start.gateTime).toBe(12);
  });

  it('reset restores lava pools, the closed gate, surges and the curio', () => {
    const h = makeEmber(101, 1);
    const p = poolsOn(h, 1)[0]!;
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.curio.kind).toBe('brazier');
    h.rule.reset(h.game);
    expect(h.rule.pools.every((x) => x.state === 'lava' && x.cool === 0 && x.left === 0 && x.seq === 0)).toBe(true);
    expect(h.rule.curio.kind).toBeNull();
    expect(h.rule.surges.every((s) => s.state === 'idle' && s.t === 0)).toBe(true);
  });
});

describe('ember rule: cooling, hardening and reactions', () => {
  it('a reaction within 3.5 m of the edge hardens, farther does nothing', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const i = poolIndex(h, p.x, p.z);
    h.rule.onReaction(h.game, p.x + p.r + 3.6, p.z, 'fire');
    expect(p.state).toBe('lava');
    h.rule.onReaction(h.game, p.x + p.r + 3.5, p.z, 'fire');
    expect(p.state).toBe('glass');
    expect(p.seq).toBe(1);
    expect(i).toBeGreaterThanOrEqual(0);
  });

  it('water landed or a water ability touching a pool hardens it at once', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    h.rule.onSoak(h.game, p.x + p.r + 1.1, p.z, 1.0);
    expect(p.state).toBe('lava');
    h.game.soak(p.x + p.r + 0.9, p.z, 1.0);
    expect(p.state).toBe('glass');
    const p2 = poolsOn(h, 2)[1]!;
    castArea(h, p2.x, p2.z, 1, 'water');
    expect(p2.state).toBe('glass');
  });

  it('any other ability cools by a third and three casts harden it', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    castArea(h, p.x, p.z, 1.5, 'fire');
    expect(p.state).toBe('lava');
    expect(p.cool).toBeCloseTo(1 / 3, 6);
    expect(p.seq).toBe(0);
    castArea(h, p.x, p.z, 1.5, 'fire');
    expect(p.cool).toBeCloseTo(2 / 3, 6);
    expect(p.state).toBe('lava');
    castArea(h, p.x, p.z, 1.5, 'light');
    expect(p.state).toBe('glass');
    expect(p.cool).toBe(1);
    expect(p.seq).toBe(1);
  });

  it('one ability cast counts once per pool no matter how many times its area reports', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    for (let k = 0; k < 60; k++) h.game.abilityArea(p.x, p.z, 1.5, 'wind');
    expect(p.cool).toBeCloseTo(1 / 3, 6);
    expect(p.state).toBe('lava');
    h.game.onAbilityUsed?.(h.game.activeHero(), 'q');
    for (let k = 0; k < 60; k++) h.game.abilityArea(p.x, p.z, 1.5, 'wind');
    expect(p.cool).toBeCloseTo(2 / 3, 6);
    h.game.onAbilityUsed?.(h.game.activeHero(), 'q');
    h.game.abilityArea(p.x, p.z, 1.5, 'wind');
    expect(p.state).toBe('glass');
  });

  it('a real multi-frame ability cast cools a pool only once', () => {
    const h = makeEmber(101, 2, ['cinderKit', 'cometPup', 'rippleDrake']);
    const p = poolsOn(h, 2)[0]!;
    const hero = h.game.activeHero();
    hero.x = p.x - 3;
    hero.z = p.z;
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.qPressed = true;
    step(h.game, 0.35, h.frame);
    h.frame.qPressed = false;
    expect(p.state).toBe('lava');
    expect(p.cool).toBeCloseTo(1 / 3, 6);
  });

  it('a reaction cannot harden and burst the same pool at once and bursts need 0.6 s of age', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const e = dummy(h, 'honeyguard', p.x, p.z, 500);
    h.game.enemies.splice(h.game.enemies.indexOf(e), 1);
    h.game.enemies.push(e);
    h.rule.onReaction(h.game, p.x, p.z, 'water');
    expect(p.state).toBe('glass');
    expect(e.hp).toBe(500);
    expect(h.game.events.filter((ev) => ev.type === 'glassBurst')).toHaveLength(0);
    h.rule.onReaction(h.game, p.x, p.z, 'water');
    expect(p.state).toBe('glass');
    expect(e.hp).toBe(500);
    h.rule.update(h.game, 0.59);
    h.rule.onReaction(h.game, p.x, p.z, 'water');
    expect(p.state).toBe('glass');
    h.rule.update(h.game, 0.02);
    h.rule.onReaction(h.game, p.x, p.z, 'water');
    expect(p.state).toBe('empty');
    expect(e.hp).toBe(500 - 34);
    expect(e.stunT).toBeGreaterThanOrEqual(1);
    expect(h.game.events).toContainEqual({ type: 'glassBurst', x: p.x, z: p.z });
  });

  it('an ability on old glass bursts it but the ability that hardens it cannot burst it at once', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    castArea(h, p.x, p.z, 1, 'earth');
    castArea(h, p.x, p.z, 1, 'earth');
    castArea(h, p.x, p.z, 1, 'earth');
    expect(p.state).toBe('glass');
    castArea(h, p.x, p.z, 1, 'earth');
    expect(p.state).toBe('glass');
    h.rule.update(h.game, 0.61);
    castArea(h, p.x, p.z, 1, 'earth');
    expect(p.state).toBe('empty');
  });

  it('heavy slams on old glass burst it, never heroes', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const hero = h.game.activeHero();
    hero.x = p.x + 1;
    hero.z = p.z;
    hero.hp = 100;
    const e = dummy(h, 'honeyguard', p.x + 1, p.z, 500);
    const i = poolIndex(h, p.x, p.z);
    h.rule.hardenPool(h.game, i);
    h.rule.onHeavySlam(h.game, p.x, p.z, true);
    expect(p.state).toBe('glass');
    h.rule.update(h.game, 0.61);
    h.rule.onHeavySlam(h.game, p.x, p.z, true);
    expect(p.state).toBe('empty');
    expect(hero.hp).toBe(100);
    expect(e.hp).toBe(500 - 34);
  });

  it('a bloom-only team and a team with no reaction at all can both harden and burst', () => {
    const bloomTeam: PlayableId[] = ['cinderKit', 'fernhop', 'honeyguard'];
    const elements: Record<string, 'fire' | 'earth'> = { cinderKit: 'fire', fernhop: 'earth', honeyguard: 'earth' };
    for (let a = 0; a < bloomTeam.length; a++) {
      for (let b = a + 1; b < bloomTeam.length; b++) {
        const ea = elements[bloomTeam[a]!]!;
        const eb = elements[bloomTeam[b]!]!;
        expect(reactionKind(ea, eb)).toBe(ea === eb ? null : 'bloom');
      }
    }
    const h1 = makeEmber(101, 2, bloomTeam);
    const p1 = poolsOn(h1, 2)[0]!;
    const foe1 = dummy(h1, 'honeyguard', p1.x, p1.z, 500);
    foe1.waverUsed = true;
    hitEnemy(h1, foe1, 'fire', 1);
    hitEnemy(h1, foe1, 'earth', 1);
    expect(p1.state).toBe('glass');
    h1.rule.update(h1.game, 0.7);
    foe1.mark = null;
    foe1.markT = 0;
    hitEnemy(h1, foe1, 'fire', 1);
    hitEnemy(h1, foe1, 'earth', 1);
    expect(p1.state).toBe('empty');

    const noReactTeam: PlayableId[] = ['fernhop', 'honeyguard', 'basaltusk'];
    expect(reactionKind('earth', 'earth')).toBeNull();
    const h2 = makeEmber(101, 2, noReactTeam);
    const p2 = poolsOn(h2, 2)[0]!;
    castArea(h2, p2.x, p2.z, 1, 'earth');
    castArea(h2, p2.x, p2.z, 1, 'earth');
    expect(p2.state).toBe('lava');
    castArea(h2, p2.x, p2.z, 1, 'earth');
    expect(p2.state).toBe('glass');
    h2.rule.update(h2.game, 0.7);
    castArea(h2, p2.x, p2.z, 1, 'earth');
    expect(p2.state).toBe('empty');
  });
});

describe('ember rule: glass, burst and clamps', () => {
  it('glass lasts 10 s, counts down in left, sinks when empty and returns lava 4 s after a burst', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const i = poolIndex(h, p.x, p.z);
    h.rule.hardenPool(h.game, i);
    expect(p.state).toBe('glass');
    expect(p.left).toBe(1);
    h.rule.update(h.game, 5);
    expect(p.left).toBeCloseTo(0.5, 5);
    h.rule.update(h.game, 4.9);
    expect(p.state).toBe('glass');
    h.rule.update(h.game, 0.2);
    expect(p.state).toBe('lava');
    expect(p.left).toBe(0);
    expect(p.cool).toBe(0);
    expect(h.game.events.filter((ev) => ev.type === 'glassBurst')).toHaveLength(0);
    h.rule.hardenPool(h.game, i);
    h.rule.burstPool(h.game, i);
    expect(p.state).toBe('empty');
    h.rule.update(h.game, 3.9);
    expect(p.state).toBe('empty');
    h.rule.update(h.game, 0.2);
    expect(p.state).toBe('lava');
  });

  it('glass running out under an enemy bursts by itself', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    const e = dummy(h, 'honeyguard', p.x + 0.5, p.z, 500);
    h.rule.update(h.game, 10.01);
    expect(p.state).toBe('empty');
    expect(e.hp).toBe(500 - 34);
    expect(h.game.events).toContainEqual({ type: 'glassBurst', x: p.x, z: p.z });
  });

  it('burst deals 34 and 1 s stagger within 5 m, never below the taming threshold, never chains', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const other = poolsOn(h, 2)[1]!;
    const i = poolIndex(h, p.x, p.z);
    const oi = poolIndex(h, other.x, other.z);
    h.rule.hardenPool(h.game, i);
    h.rule.hardenPool(h.game, oi);
    h.rule.update(h.game, 0.61);
    const near = dummy(h, 'honeyguard', p.x + 4.9, p.z, 500);
    const far = dummy(h, 'honeyguard', p.x, p.z + 6.2, 500);
    const low = dummy(h, 'honeyguard', p.x + 1, p.z, 70);
    low.maxHp = 200;
    const comboBefore = h.game.combo;
    const reactionsBefore = h.game.stats.reactions;
    const eventsBefore = h.game.events.length;
    h.rule.onAbility(h.game, p.x, p.z, 0.5, 'fire');
    expect(p.state).toBe('empty');
    expect(other.state).toBe('glass');
    expect(near.hp).toBe(500 - 34);
    expect(near.stunT).toBeGreaterThanOrEqual(1);
    expect(far.hp).toBe(500);
    expect(h.game.combo).toBe(comboBefore);
    expect(h.game.stats.reactions).toBe(reactionsBefore);
    expect(h.game.events.slice(eventsBefore).filter((ev) => ev.type === 'glassBurst')).toHaveLength(1);
    expect(low.hp).toBeGreaterThanOrEqual(200 * TUNING.enemies.tameThreshold - 1e-6);
    expect(low.hp).toBeCloseTo(60, 4);
  });

  it('bursts never trigger power-ups or count as reactions', () => {
    const h = makeEmber(101, 2);
    h.game.giveBoon('prismHeart');
    h.game.giveBoon('chainSpark');
    h.game.giveBoon('steamEngine');
    h.game.giveBoon('wildfire');
    const p = poolsOn(h, 2)[0]!;
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    h.rule.update(h.game, 0.61);
    const e = dummy(h, 'honeyguard', p.x, p.z, 500);
    e.burnT = 2;
    e.burnDps = 5;
    e.mark = 'fire';
    e.markT = 5;
    h.game.boonProcs = {};
    const comboBefore = h.game.combo;
    const reactionsBefore = h.game.stats.reactions;
    h.rule.burstPool(h.game, poolIndex(h, p.x, p.z));
    expect(h.game.combo).toBe(comboBefore);
    expect(h.game.stats.reactions).toBe(reactionsBefore);
    expect(h.game.boonProcs).toEqual({});
    expect(e.mark).toBe('fire');
  });

  it('enemies on glass are knocked back 2.5 times as far', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const offPool = dummy(h, 'honeyguard', 100, 100, 500);
    offPool.x = p.x + 30;
    offPool.z = p.z;
    expect(h.rule.knockbackFactor(h.game, offPool.x, offPool.z)).toBe(1);
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    expect(h.rule.knockbackFactor(h.game, p.x, p.z)).toBe(2.5);
    expect(onGlass(h.game, p.x, p.z)).toBe(true);
    const e = dummy(h, 'honeyguard', p.x, p.z, 500);
    damageEnemy(h.game, e, 5, null, 'test', { knockback: 1, dirX: 0, dirZ: 1 });
    expect(e.vz).toBeCloseTo(2.5 / TUNING.impact.knockbackTau, 3);
  });

  it('glass expiry with no enemy on it sinks back to lava with no burst event', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    h.rule.update(h.game, 10.01);
    expect(p.state).toBe('lava');
    expect(h.game.events.filter((ev) => ev.type === 'glassBurst')).toHaveLength(0);
  });
});

describe('ember rule: boss, bot and shared helpers', () => {
  it('poolAt, nearestPool, hardenPool, burstPool, onLava and onGlass behave as shared expects', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const i = poolIndex(h, p.x, p.z);
    const ref = nearestPool(h.game, p.x + 1, p.z);
    expect(ref?.index).toBe(i);
    expect(ref?.state).toBe('lava');
    expect(poolAt(h.game, p.x, p.z)?.index).toBe(i);
    expect(onLava(h.game, p.x, p.z)).toBe(true);
    expect(onGlass(h.game, p.x, p.z)).toBe(false);
    expect(hardenPool(h.game, i)).toBe(true);
    expect(hardenPool(h.game, i)).toBe(false);
    expect(nearestPool(h.game, p.x, p.z, 'lava')).not.toBe(ref);
    expect(nearestPool(h.game, p.x, p.z, 'glass')?.index).toBe(i);
    expect(onLava(h.game, p.x, p.z)).toBe(false);
    expect(onGlass(h.game, p.x, p.z)).toBe(true);
    expect(burstPool(h.game, i)).toBe(true);
    expect(burstPool(h.game, i)).toBe(false);
    expect(p.state).toBe('empty');
  });

  it('onBurst listeners fire once per burst with location and can unsubscribe', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    const i = poolIndex(h, p.x, p.z);
    const calls: { x: number; z: number; index: number }[] = [];
    const off = onBurst(h.game, (x, z, index) => calls.push({ x, z, index }));
    h.rule.hardenPool(h.game, i);
    h.rule.burstPool(h.game, i);
    expect(calls).toEqual([{ x: p.x, z: p.z, index: i }]);
    off();
    h.rule.hardenPool(h.game, i);
    h.rule.burstPool(h.game, i);
    expect(calls).toHaveLength(1);
  });

  it('blocksSpawn covers pools and channels with a margin', () => {
    const h = makeEmber(101, 2);
    const p = poolsOn(h, 2)[0]!;
    expect(h.rule.blocksSpawn(p.x, p.z, 0.5)).toBe(true);
    expect(h.rule.blocksSpawn(p.x + p.r + RULE_TUNING.pool.blocksMargin + 0.5, p.z, 0.5)).toBe(true);
    expect(h.rule.blocksSpawn(p.x + p.r + RULE_TUNING.pool.blocksMargin + 0.6, p.z, 0.5)).toBe(false);
    const ch = EMBER_CHANNELS[2]![0]!;
    const mx = (ch.ax + ch.bx) * 0.5;
    const mz = (ch.az + ch.bz) * 0.5;
    expect(h.rule.blocksSpawn(mx, mz, 0.5)).toBe(true);
    expect(channelDistance(ch, mx, mz)).toBeCloseTo(0, 5);
    expect(h.rule.blocksSpawn(0, 0, 0.2)).toBe(false);
  });
});

describe('ember rule: lava hurts heroes and enemies', () => {
  it('the active hero takes 5 damage every 0.5 s in lava, dodging passes unhurt, and never below threshold', () => {
    const h = makeEmber(101, 1);
    const p = poolsOn(h, 1)[0]!;
    const hero = h.game.activeHero();
    const other = h.game.heroes[1]!;
    hero.x = p.x;
    hero.z = p.z;
    other.x = p.x;
    other.z = p.z;
    const hp0 = hero.hp;
    const otherHp = other.hp;
    h.rule.update(h.game, 0.49);
    expect(hero.hp).toBe(hp0);
    h.rule.update(h.game, 0.02);
    expect(hero.hp).toBe(hp0 - 5);
    expect(other.hp).toBe(otherHp);
    h.rule.update(h.game, 0.5);
    expect(hero.hp).toBe(hp0 - 10);
    hero.dodgeActive = true;
    h.rule.update(h.game, 1.5);
    expect(hero.hp).toBe(hp0 - 10);
    hero.dodgeActive = false;
    const floor = hero.maxHp * TUNING.enemies.tameThreshold;
    hero.hp = floor + 2;
    h.rule.update(h.game, 0.5);
    expect(hero.hp).toBeCloseTo(floor, 5);
    hero.hp = floor - 5;
    h.rule.update(h.game, 1.0);
    expect(hero.hp).toBe(floor - 5);
    expect(hero.down).toBe(false);
  });

  it('knocked-in enemies take 20 and a 0.6 s stagger once per entry then hop out', () => {
    const h = makeEmber(101, 1);
    const p = poolsOn(h, 1)[0]!;
    const e = dummy(h, 'honeyguard', p.x, p.z, 500);
    h.rule.update(h.game, 0.05);
    expect(e.hp).toBe(500 - 20);
    expect(e.stunT).toBeGreaterThanOrEqual(0.6);
    for (let i = 0; i < 5; i++) h.rule.update(h.game, 0.05);
    expect(e.hp).toBe(500 - 20);
    h.rule.update(h.game, 0.6);
    expect(onLava(h.game, e.x, e.z)).toBe(false);
    e.x = p.x;
    e.z = p.z;
    h.rule.update(h.game, 0.05);
    expect(e.hp).toBe(500 - 40);
  });

  it('knocked-in hurt never goes below the taming threshold', () => {
    const h = makeEmber(101, 1);
    const p = poolsOn(h, 1)[0]!;
    const e = dummy(h, 'honeyguard', p.x, p.z, 70);
    e.maxHp = 200;
    h.rule.update(h.game, 0.05);
    expect(e.hp).toBeCloseTo(60, 4);
  });

  it('Foxfire and Basaltusk are immune to lava but never stop inside a pool', () => {
    for (const wild of ['foxfire', 'basaltusk'] as const) {
      const h = makeEmber(101, 1);
      const p = poolsOn(h, 1)[0]!;
      const e = dummy(h, wild, p.x, p.z, 500);
      e.stunT = 0;
      h.rule.update(h.game, 0.05);
      expect(e.hp).toBe(500);
      expect(e.stunT).toBe(0);
      for (let i = 0; i < 20; i++) h.rule.update(h.game, 0.05);
      expect(onLava(h.game, e.x, e.z)).toBe(false);
    }
  });

  it('enemies walking at a hero across a pool go around it within 3 s and never enter it', () => {
    const h = makeEmber(101, 1);
    const p = poolsOn(h, 1)[0]!;
    const def = EMBER_ISLETS[1]!;
    const ang = Math.atan2(p.z - def.z, p.x - def.x);
    const tx = -Math.sin(ang);
    const tz = Math.cos(ang);
    const hero = h.game.activeHero();
    hero.x = p.x + tx * 4.5;
    hero.z = p.z + tz * 4.5;
    hero.hp = 999;
    const e = dummy(h, 'fernhop', p.x - tx * 4.5, p.z - tz * 4.5, 90, 'circle');
    e.attackCd = 999;
    e.waverUsed = true;
    const hp0 = e.hp;
    let entered = false;
    for (let i = 0; i < 180; i++) {
      step(h.game, 1 / 60);
      if (onLava(h.game, e.x, e.z)) entered = true;
    }
    expect(entered).toBe(false);
    expect(e.hp).toBe(hp0);
    expect(Math.hypot(e.x - hero.x, e.z - hero.z)).toBeLessThan(5.2);
  });

  it('an enemy between two pools is not stuck and walks on toward the hero', () => {
    const h = makeEmber(101, 2);
    const list = poolsOn(h, 2);
    let a = list[0]!;
    let b = list[1]!;
    let best = Math.hypot(a.x - b.x, a.z - b.z);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const d = Math.hypot(list[i]!.x - list[j]!.x, list[i]!.z - list[j]!.z);
        if (d < best) {
          best = d;
          a = list[i]!;
          b = list[j]!;
        }
      }
    }
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    let px = b.z - a.z;
    let pz = -(b.x - a.x);
    const pl = Math.hypot(px, pz);
    px /= pl;
    pz /= pl;
    const hero = h.game.activeHero();
    hero.x = mx + px * 5;
    hero.z = mz + pz * 5;
    hero.hp = 999;
    const e = dummy(h, 'fernhop', mx, mz, 90, 'circle');
    e.attackCd = 999;
    e.waverUsed = true;
    const startDist = Math.hypot(e.x - hero.x, e.z - hero.z);
    let entered = false;
    for (let i = 0; i < 180; i++) {
      step(h.game, 1 / 60);
      if (onLava(h.game, e.x, e.z)) entered = true;
    }
    expect(entered).toBe(false);
    expect(Math.hypot(e.x - hero.x, e.z - hero.z)).toBeLessThan(startDist - 1.5);
  });
});

describe('ember rule: surges', () => {
  it('arena 2 fires a fixed channel every 13 s: warn 1.4 s, flow 2.5 s, width 2, event with x and z', () => {
    const h = makeEmber(101, 2);
    const view = h.rule.surges[0]!;
    expect(view.w).toBe(2);
    expect(RULE_TUNING.surge.arena2Interval).toBe(13);
    expect(RULE_TUNING.surge.warnTime).toBe(1.4);
    expect(RULE_TUNING.surge.flowTime).toBe(2.5);
    h.rule.update(h.game, 12.9);
    expect(view.state).toBe('idle');
    h.rule.update(h.game, 0.2);
    expect(view.state).toBe('warn');
    h.rule.update(h.game, 0.1);
    expect(view.t).toBeCloseTo(0.1, 6);
    expect(view.t).toBeGreaterThan(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(1);
    h.rule.update(h.game, 1.4);
    expect(view.state).toBe('flow');
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    const mx = (view.ax + view.bx) * 0.5;
    const mz = (view.az + view.bz) * 0.5;
    expect(h.game.events).toContainEqual({ type: 'lavaSurge', x: mx, z: mz });
    expect(h.audio.count('lavaSurge')).toBe(1);
    h.rule.update(h.game, 2.5);
    expect(view.state).toBe('idle');
  });

  it('arena 3 fires every 9 s', () => {
    const h = makeEmber(101, 3);
    h.rule.update(h.game, 8.9);
    expect(h.rule.surges.some((s) => s.state !== 'idle')).toBe(false);
    h.rule.update(h.game, 0.2);
    expect(h.rule.surges.some((s) => s.state === 'warn')).toBe(true);
  });

  it('a flowing surge hurts the active hero like a pool and dodging passes over it', () => {
    const h = makeEmber(101, 2);
    const view = h.rule.surges[0]!;
    const mx = (view.ax + view.bx) * 0.5;
    const mz = (view.az + view.bz) * 0.5;
    const hero = h.game.activeHero();
    hero.x = mx;
    hero.z = mz;
    hero.hp = 100;
    h.rule.update(h.game, 13.0);
    h.rule.update(h.game, 1.4);
    expect(view.state).toBe('flow');
    expect(onLava(h.game, mx, mz)).toBe(true);
    h.rule.update(h.game, 0.5);
    expect(hero.hp).toBe(95);
    hero.dodgeActive = true;
    h.rule.update(h.game, 1.0);
    expect(hero.hp).toBe(95);
  });

  it('a glass end bursts when the surge flows', () => {
    const h = makeEmber(101, 2);
    const view = h.rule.surges[0]!;
    const ch = EMBER_CHANNELS[2]![0]!;
    expect(view.ax).toBe(ch.ax);
    const p = h.rule.pools.find((pool) => pool.islet === 2 && h.rule.pools.indexOf(pool) >= 0)!;
    let endIdx = -1;
    for (let i = 0; i < h.rule.pools.length; i++) {
      const pool = h.rule.pools[i]!;
      if (pool.islet !== 2) continue;
      if (Math.hypot(pool.x - view.ax, pool.z - view.az) <= pool.r + 0.01) endIdx = i;
    }
    expect(endIdx).toBeGreaterThanOrEqual(0);
    expect(p).toBeTruthy();
    const end = h.rule.pools[endIdx]!;
    h.rule.update(h.game, 13.0);
    expect(view.state).toBe('warn');
    h.rule.hardenPool(h.game, endIdx);
    expect(end.state).toBe('glass');
    h.rule.update(h.game, 1.4);
    expect(view.state).toBe('flow');
    expect(end.state).toBe('empty');
    expect(h.game.events.some((ev) => ev.type === 'glassBurst')).toBe(true);
  });

  it('startBossSurges starts channels on the boss islet and stopBossSurges cleans up', () => {
    const h = makeEmber(101, 4);
    startBossSurges(h.game);
    h.rule.update(h.game, 0.1);
    expect(h.rule.surges.some((s) => s.state === 'warn')).toBe(true);
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThan(0);
    stopBossSurges(h.game);
    expect(h.rule.surges.every((s) => s.state === 'idle')).toBe(true);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('dispose destroys warning views and listeners', () => {
    const h = makeEmber(101, 2);
    let fired = 0;
    onBurst(h.game, () => {
      fired++;
    });
    h.rule.hardenPool(h.game, poolIndex(h, poolsOn(h, 2)[0]!.x, poolsOn(h, 2)[0]!.z));
    h.rule.update(h.game, 13.0);
    expect(h.vfx.stats.activeTelegraphs).toBe(1);
    h.rule.dispose(h.game);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    h.rule.burstPool(h.game, poolIndex(h, poolsOn(h, 2)[0]!.x, poolsOn(h, 2)[0]!.z));
    expect(fired).toBe(0);
  });
});

describe('ember rule: power-ups and curios', () => {
  it('defines the four ember power-ups for the ember stage', () => {
    const ember = BOON_DEFS.filter((b) => b.stage === 'ember');
    expect(ember.map((b) => b.id)).toEqual(['slowGlass', 'bigBang', 'fireWalker', 'glassblower']);
    expect(ember.map((b) => b.rarity)).toEqual(['common', 'rare', 'rare', 'epic']);
    for (const b of ember) {
      expect(b.description.length).toBeGreaterThan(12);
      expect(BOON_PREFS).toContain(b.id);
      expect(boonUsefulForTeam(b.id, ['cinderKit', 'cometPup', 'rippleDrake'])).toBe(true);
      expect(boonUsefulForTeam(b.id, ['fernhop', 'zephyrPip', 'honeyguard'])).toBe(true);
    }
  });

  it('Slow Glass doubles glass time to 20 s', () => {
    const h = makeEmber(101, 2);
    h.game.giveBoon('slowGlass');
    const p = poolsOn(h, 2)[0]!;
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    h.rule.update(h.game, 5);
    expect(p.left).toBeCloseTo(0.75, 5);
    h.rule.update(h.game, 14.9);
    expect(p.state).toBe('glass');
    h.rule.update(h.game, 0.2);
    expect(p.state).toBe('lava');
    expect(h.game.boonProcCount('slowGlass')).toBe(1);
  });

  it('Big Bang reaches 7 m instead of 5 m', () => {
    const base = makeEmber(101, 2);
    const bp = poolsOn(base, 2)[0]!;
    base.rule.hardenPool(base.game, poolIndex(base, bp.x, bp.z));
    base.rule.update(base.game, 0.61);
    const e1 = dummy(base, 'honeyguard', bp.x + 5.5, bp.z, 500);
    base.rule.burstPool(base.game, poolIndex(base, bp.x, bp.z));
    expect(e1.hp).toBe(500);

    const h = makeEmber(101, 2);
    h.game.giveBoon('bigBang');
    const p = poolsOn(h, 2)[0]!;
    h.rule.hardenPool(h.game, poolIndex(h, p.x, p.z));
    h.rule.update(h.game, 0.61);
    const e2 = dummy(h, 'honeyguard', p.x + 6.9, p.z, 500);
    h.rule.burstPool(h.game, poolIndex(h, p.x, p.z));
    expect(e2.hp).toBe(500 - 34);
    expect(h.game.boonProcCount('bigBang')).toBe(1);
  });

  it('Fire Walker turns lava to glass when the active hero dodges through it', () => {
    const plain = makeEmber(101, 1);
    const p0 = poolsOn(plain, 1)[0]!;
    const hero0 = plain.game.activeHero();
    hero0.x = p0.x;
    hero0.z = p0.z;
    hero0.dodgeActive = true;
    plain.rule.update(plain.game, 0.05);
    expect(p0.state).toBe('lava');
    expect(hero0.hp).toBe(hero0.maxHp);

    const h = makeEmber(101, 1);
    h.game.giveBoon('fireWalker');
    const p = poolsOn(h, 1)[0]!;
    const hero = h.game.activeHero();
    hero.x = p.x;
    hero.z = p.z;
    hero.dodgeActive = true;
    h.rule.update(h.game, 0.05);
    expect(p.state).toBe('glass');
    expect(hero.hp).toBe(hero.maxHp);
    expect(h.game.boonProcCount('fireWalker')).toBe(1);
  });

  it('Glassblower hardens the nearest pool within 8 m and marks enemies near it with water', () => {
    const h = makeEmber(101, 2);
    h.game.giveBoon('glassblower');
    const p = poolsOn(h, 2)[0]!;
    const hero = h.game.activeHero();
    const def = EMBER_ISLETS[2]!;
    const ang = Math.atan2(p.z - def.z, p.x - def.x);
    hero.x = p.x + Math.cos(ang) * 8.1;
    hero.z = p.z + Math.sin(ang) * 8.1;
    h.rule.onPerfectDodge(h.game, null);
    expect(p.state).toBe('lava');
    hero.x = p.x + Math.cos(ang) * 7.9;
    hero.z = p.z + Math.sin(ang) * 7.9;
    const e = dummy(h, 'honeyguard', p.x + 4, p.z, 500);
    const far = dummy(h, 'honeyguard', p.x + 6, p.z, 500);
    h.rule.onPerfectDodge(h.game, null);
    expect(p.state).toBe('glass');
    expect(e.mark).toBe('water');
    expect(e.markT).toBeCloseTo(TUNING.markDuration, 2);
    expect(far.mark).toBeNull();
    expect(h.game.boonProcCount('glassblower')).toBe(1);
    expect(RULE_TUNING.boon.glassblowerRange).toBe(8);
  });

  it('Old Brazier takes 25 HP (never below 1) from the active familiar and adds 15% damage in the next arena', () => {
    const h = makeEmber(101, 1);
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.curio.kind).toBe('brazier');
    const spots = EMBER_CURIO.filter((c) => c.kind === 'brazier');
    expect(h.rule.curio.x).toBe(spots[0]!.x);
    expect(h.rule.curio.z).toBe(spots[0]!.z);
    const hero = h.game.activeHero();
    hero.x = h.rule.curio.x;
    hero.z = h.rule.curio.z;
    hero.hp = 50;
    h.game.heroes[1]!.hp = 80;
    for (let i = 0; i < 12; i++) h.rule.curioInteraction(h.game, hero, true, 0.1);
    expect(h.rule.curio.used).toBe(true);
    expect(hero.hp).toBe(25);
    expect(h.game.heroes[1]!.hp).toBe(80);
    expect(h.rule.damageFactor(h.game, 0, 0)).toBe(1);
    h.game.setIsletGeometry(2);
    expect(h.rule.damageFactor(h.game, 0, 0)).toBeCloseTo(1.15, 6);
    const e = dummy(h, 'honeyguard', 0, 0, 1000);
    const before = e.hp;
    damageEnemy(h.game, e, 100, null, 'test');
    expect(before - e.hp).toBeCloseTo(115, 4);
    h.game.setIsletGeometry(3);
    expect(h.rule.damageFactor(h.game, 0, 0)).toBe(1);

    const h2 = makeEmber(101, 1);
    h2.rule.onArenaCleared(h2.game, 1);
    const hero2 = h2.game.activeHero();
    hero2.hp = 10;
    hero2.x = h2.rule.curio.x;
    hero2.z = h2.rule.curio.z;
    for (let i = 0; i < 12; i++) h2.rule.curioInteraction(h2.game, hero2, true, 0.1);
    expect(hero2.hp).toBe(1);
  });

  it('Hot Spring heals everyone 40% of their maximum HP', () => {
    const h = makeEmber(101, 2);
    h.rule.onArenaCleared(h.game, 2);
    expect(h.rule.curio.kind).toBe('spring');
    const hero = h.game.activeHero();
    for (const x of h.game.heroes) x.hp = 20;
    hero.x = h.rule.curio.x;
    hero.z = h.rule.curio.z;
    for (let i = 0; i < 12; i++) h.rule.curioInteraction(h.game, hero, true, 0.1);
    expect(h.rule.curio.used).toBe(true);
    for (const x of h.game.heroes) {
      expect(x.hp).toBeCloseTo(Math.min(x.maxHp, 20 + x.maxHp * 0.4), 4);
    }
    expect(RULE_TUNING.curio.springHealFrac).toBe(0.4);
  });

  it('curios appear only after their arena and respect blocksSpawn', () => {
    const h = makeEmber(101, 1);
    h.rule.onArenaCleared(h.game, 0);
    expect(h.rule.curio.kind).toBeNull();
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.curio.kind).toBe('brazier');
    const h2 = makeEmber(101, 2);
    h2.rule.onArenaCleared(h2.game, 2);
    expect(h2.rule.curio.kind).toBe('spring');
  });
});
