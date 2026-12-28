import { describe, expect, it } from 'vitest';
import { frostAimPoint } from '../frost/kits.ts';
import { targetPos } from '../enemies.ts';
import type { Element, PlayableId, RunSummary, StageId, WildId } from '../../core/contracts.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy, damageHero } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState } from '../entities.ts';
import { EMBER_KITS, activeBoilOverCount, hasActiveBasaltHide, hasActiveCinderCloak } from '../ember/kits.ts';
import { emberKitBotUse, emberThreatForEnemy } from '../ember/bot-kits.ts';
import { RunFlow } from '../run.ts';
import { Game } from '../sim.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { FIXED_DT, PLAYABLES, TUNING } from '../tuning.ts';
import { PLAYABLES as UI_PLAYABLES } from '../../ui/data.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';
import { fullStrength, spawnDummyAt, step, plainStats } from './helpers.ts';
import type { TestHarness } from './helpers.ts';

interface Probe {
  abilities: { x: number; z: number; radius: number; element: Element }[];
  slams: { x: number; z: number; friendly: boolean }[];
  soaks: { x: number; z: number; radius: number }[];
}

function makeProbe(): { rule: StageRule; probe: Probe } {
  const probe: Probe = { abilities: [], slams: [], soaks: [] };
  const rule: StageRule = {
    reset() {},
    update() {},
    onAbility(_game, x, z, radius, element) {
      probe.abilities.push({ x, z, radius, element });
    },
    onHeavySlam(_game, x, z, friendly) {
      probe.slams.push({ x, z, friendly: !!friendly });
    },
    onSoak(_game, x, z, radius) {
      probe.soaks.push({ x, z, radius });
    },
    dispose() {},
  };
  return { rule, probe };
}

function makeEmberStage(rule: StageRule | null, id: StageId): StageDef {
  return {
    ...MEADOW,
    id,
    name: 'Test Stage',
    next: null,
    wilds: ['foxfire', 'basaltusk', 'kettletoad'],
    createRule: rule ? () => rule : null,
  };
}

interface EmberHarness extends TestHarness {
  probe: Probe;
}

function makeEmberGame(
  seed: number,
  team: readonly PlayableId[],
  opts: { rule?: boolean; stageId?: StageId; islet?: number } = {}
): EmberHarness {
  const built = opts.rule === false ? null : makeProbe();
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game(
    { world, vfx, audio, stage },
    seed,
    team,
    makeEmberStage(built?.rule ?? null, opts.stageId ?? 'meadow')
  );
  plainStats(game);
  game.placeAtIslet(opts.islet ?? 0);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, probe: built?.probe ?? { abilities: [], slams: [], soaks: [] } };
}

function dummy(h: TestHarness, x: number, z: number, hp = 300, wild: WildId = 'fernhop'): EnemyState {
  const e = spawnDummyAt(h, wild, x, z);
  e.hp = hp;
  e.maxHp = hp;
  e.waverUsed = true;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  e.graceT = 0;
  e.vx = 0;
  e.vz = 0;
  return e;
}

function press(h: TestHarness, key: 'qPressed' | 'ePressed' | 'dodgePressed' | 'swapPressed'): void {
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
}

function cast(h: TestHarness, key: 'qPressed' | 'ePressed'): void {
  press(h, key);
}

function resetHero(h: TestHarness, x = 0, z = 0): void {
  const hero = h.game.activeHero();
  hero.x = x;
  hero.z = z;
  hero.prevX = x;
  hero.prevZ = z;
  hero.vx = 0;
  hero.vz = 0;
  hero.yaw = 0;
  h.frame.aimX = 1;
  h.frame.aimZ = 0;
  h.frame.cursorX = x + 5;
  h.frame.cursorZ = z;
}

describe('ember kit table, definitions and stages', () => {
  it('keeps every ember kit number in the table and wires definitions to it', () => {
    expect(EMBER_KITS.foxfireTrio).toMatchObject({ cooldown: 9, count: 3, damage: 13 });
    expect(EMBER_KITS.cinderCloak).toMatchObject({ cooldown: 13, vanishTime: 2, window: 4, hitMul: 2 });
    expect(EMBER_KITS.tuskRush).toMatchObject({ cooldown: 9, distance: 8, damage: 24 });
    expect(EMBER_KITS.basaltHide).toMatchObject({ cooldown: 14, duration: 3, damageMul: 0.5, radius: 3.5, damage: 26 });
    expect(EMBER_KITS.bigHop).toMatchObject({ cooldown: 9, range: 6, damage: 24, radius: 2.5, puddleRadius: 2 });
    expect(EMBER_KITS.boilOver).toMatchObject({
      cooldown: 14,
      duration: 4,
      radius: 2.8,
      tickInterval: 0.5,
      damage: 7,
      slowFactor: 0.7,
    });
    expect(EMBER_KITS.kettletoad.pullDistance).toBe(1.5);
    for (const [hero, q, e] of [
      ['foxfire', 'foxfireTrio', 'cinderCloak'],
      ['basaltusk', 'tuskRush', 'basaltHide'],
      ['kettletoad', 'bigHop', 'boilOver'],
    ] as const) {
      const def = PLAYABLES[hero];
      expect(def.qId).toBe(q);
      expect(def.eId).toBe(e);
      expect(ABILITY_DEFS[def.qId].cooldown).toBe(EMBER_KITS[q].cooldown);
      expect(ABILITY_DEFS[def.eId].cooldown).toBe(EMBER_KITS[e].cooldown);
      expect(ABILITY_DEFS[def.qId].usefulRange).toBe(EMBER_KITS[q].usefulRange);
      expect(ABILITY_DEFS[def.eId].usefulRange).toBe(EMBER_KITS[e].usefulRange);
      expect(ABILITY_DEFS[def.qId].icon).toBe(UI_PLAYABLES[hero].q.icon);
      expect(ABILITY_DEFS[def.eId].icon).toBe(UI_PLAYABLES[hero].e.icon);
    }
  });

  it('works in all three stages, reports its hit area through onAbility and leaves its element mark', () => {
    let seed = 900;
    for (const stageId of ['meadow', 'caves', 'ember'] as const) {
      for (const heroId of ['foxfire', 'basaltusk', 'kettletoad'] as const) {
        const team: PlayableId[] = [heroId, 'cometPup', 'rippleDrake'];
        const h = makeEmberGame(seed++, team, { rule: true, stageId });
        resetHero(h);
        const hero = h.game.activeHero();
        const target = dummy(h, 4, 0);
        cast(h, 'qPressed');
        step(h.game, 0.6);
        cast(h, 'ePressed');
        step(h.game, 0.6);
        expect(hero.cooldowns.q).toBeGreaterThan(0);
        expect(hero.cooldowns.e).toBeGreaterThan(0);
        expect(h.probe.abilities.length).toBeGreaterThan(0);
        expect(h.probe.abilities.every((a) => ['fire', 'earth', 'water'].includes(a.element))).toBe(true);
        expect(target.mark).toBe(hero.element === 'fire' ? 'fire' : hero.element === 'earth' ? 'earth' : 'water');
        expect(h.game.mode).toBe('playing');
      }
    }
  });
});

describe('Foxfire Trio', () => {
  it('fires three seeking fire wisps for 13 damage each and marks fire', () => {
    const h = makeEmberGame(101, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const e = dummy(h, 3, -3, 300);
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    const proj0 = h.vfx.stats.projectiles;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(h.game.emberKits.wisps).toHaveLength(3);
    expect(h.vfx.stats.projectiles - proj0).toBe(3);
    expect(
      h.probe.abilities.some((a) => a.element === 'fire' && a.radius === EMBER_KITS.foxfireTrio.castAreaRadius)
    ).toBe(true);
    expect(e.hp).toBe(300);
    step(h.game, 0.8);
    expect(300 - e.hp).toBeCloseTo(39, 3);
    expect(e.mark).toBe('fire');
    expect(h.game.emberKits.wisps).toHaveLength(0);
    expect(h.vfx.stats.destroyedProjectiles).toBeGreaterThanOrEqual(3);
  });
});

describe('Cinder Cloak', () => {
  it('vanishes untargetable for 2 s, then doubles and burns the next hit within 4 s', () => {
    const h = makeEmberGame(111, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const e = dummy(h, 0, -4, 300);
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(13, 3);
    expect(hasActiveCinderCloak(h.game)).toBe(true);
    expect(hero.invuln).toBeGreaterThanOrEqual(1.9);
    expect(damageHero(h.game, hero, 20, 'test')).toBe('immune');
    expect(hero.hp).toBe(hero.maxHp);
    expect(
      h.probe.abilities.some((a) => a.element === 'fire' && a.radius === EMBER_KITS.cinderCloak.castAreaRadius)
    ).toBe(true);
    step(h.game, 2.1);
    expect(hero.invuln).toBe(0);
    expect(hasActiveCinderCloak(h.game)).toBe(true);
    const hp0 = e.hp;
    const dealt = damageEnemy(h.game, e, 10, 'fire', 'ability', { heroHit: true });
    expect(dealt).toBeCloseTo(20, 3);
    expect(hp0 - e.hp).toBeCloseTo(20, 3);
    expect(e.burnT).toBeGreaterThan(2.5);
    expect(e.burnDps).toBeGreaterThan(0);
    expect(e.mark).toBe('fire');
    expect(hasActiveCinderCloak(h.game)).toBe(false);
    damageEnemy(h.game, e, 10, 'fire', 'ability', { heroHit: true });
    expect(hp0 - e.hp).toBeCloseTo(30, 3);
  });

  it('wild familiars keep going for the spot where he vanished until he is back', () => {
    const h = makeEmberGame(114, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const e = dummy(h, 0, -4, 300);
    const [sx, sz] = [hero.x, hero.z];
    cast(h, 'ePressed');
    hero.x += 5;
    const aims = () => [frostAimPoint(h.game, e), targetPos(h.game, e)];
    for (const p of aims()) expect(p).toMatchObject({ x: sx, z: sz });
    step(h.game, 2.1);
    for (const p of aims()) expect(p).toMatchObject({ x: hero.x, z: hero.z });
    hero.cooldowns.e = 0;
    cast(h, 'ePressed');
    hero.x -= 3;
    h.game.activeIndex = 1;
    const next = h.game.activeHero();
    for (const p of aims()) expect(p).toMatchObject({ x: next.x, z: next.z });
  });

  it('is seen again as soon as the strong hit lands', () => {
    const h = makeEmberGame(115, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const e = dummy(h, 0, -4, 300);
    cast(h, 'ePressed');
    hero.x += 5;
    damageEnemy(h.game, e, 10, 'fire', 'ability', { heroHit: true });
    h.game.stepFixed(FIXED_DT);
    expect(targetPos(h.game, e)).toMatchObject({ x: hero.x, z: hero.z });
  });

  it('expires when no hit lands within 4 s', () => {
    const h = makeEmberGame(112, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const e = dummy(h, 0, -4, 300);
    cast(h, 'ePressed');
    step(h.game, 4.05);
    expect(hasActiveCinderCloak(h.game)).toBe(false);
    const hp0 = e.hp;
    const dealt = damageEnemy(h.game, e, 10, 'fire', 'ability', { heroHit: true });
    expect(dealt).toBeCloseTo(10, 3);
    expect(hp0 - e.hp).toBeCloseTo(10, 3);
    expect(e.burnT).toBe(0);
  });

  it('keeps a taming channel running through the cloak and tameable right after', () => {
    const h = makeEmberGame(113, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const waver = dummy(h, 2, 0, 300);
    waver.state = 'waver';
    waver.wavering = true;
    waver.waverT = 8;
    waver.tameProgress = 0;
    h.frame.tameHeld = true;
    step(h.game, 0.3);
    const before = waver.tameProgress;
    expect(before).toBeGreaterThan(0.15);
    h.frame.ePressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.ePressed = false;
    expect(hasActiveCinderCloak(h.game)).toBe(true);
    expect(waver.tameProgress).toBeGreaterThan(before);
    step(h.game, TUNING.enemies.tameTime + 0.2);
    expect(h.game.enemies.includes(waver)).toBe(false);
    expect(h.game.stats.tamed).toContain('fernhop');
    expect(hero.down).toBe(false);
  });
});

describe('Tusk Rush', () => {
  it('charges 8 m for 24 earth damage, carrying small foes but not heavy ones', () => {
    const h = makeEmberGame(121, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const small = dummy(h, 2.5, 0, 300);
    const heavy = dummy(h, 4.5, 0, 300);
    heavy.carryImmune = true;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(hero.dashKind).toBe('tuskRush');
    expect(hero.dashT).toBeCloseTo(8 / 18, 3);
    step(h.game, 0.6);
    expect(hero.dashT).toBe(0);
    expect(hero.dashKind).toBeNull();
    expect(hero.x).toBeCloseTo(8, 1);
    expect(300 - small.hp).toBeCloseTo(24, 3);
    expect(300 - heavy.hp).toBeCloseTo(24, 3);
    expect(small.mark).toBe('earth');
    expect(heavy.mark).toBe('earth');
    expect(small.x).toBeGreaterThan(heavy.x + 1.5);
    expect(h.probe.abilities.some((a) => a.element === 'earth' && a.radius === EMBER_KITS.tuskRush.radius)).toBe(true);
  });

  it('falls back to facing or aim and works with auto-aim', () => {
    const h = makeEmberGame(122, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const target = dummy(h, 0, -4, 300);
    h.frame.autoAim = true;
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    cast(h, 'qPressed');
    expect(hero.dashDirZ).toBeLessThan(-0.9);
    step(h.game, 0.5);
    expect(hero.z).toBeLessThan(-6.5);
    expect(300 - target.hp).toBeCloseTo(24, 3);
  });
});

describe('Basalt Hide', () => {
  it('halves damage for 3 s then releases a 3.5 m shockwave for 26 earth damage', () => {
    const h = makeEmberGame(131, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const near = dummy(h, 3.3, 0, 300);
    const far = dummy(h, 0, 4.7, 300);
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(14, 3);
    expect(hasActiveBasaltHide(h.game, hero)).toBe(true);
    hero.invuln = 0;
    let hp = hero.hp;
    damageHero(h.game, hero, 20, 'test');
    expect(hp - hero.hp).toBeCloseTo(10, 3);
    step(h.game, 2.9);
    expect(hasActiveBasaltHide(h.game, hero)).toBe(true);
    expect(near.hp).toBe(300);
    hero.invuln = 0;
    hp = hero.hp;
    damageHero(h.game, hero, 20, 'test');
    expect(hp - hero.hp).toBeCloseTo(10, 3);
    step(h.game, 0.2);
    expect(hasActiveBasaltHide(h.game, hero)).toBe(false);
    expect(300 - near.hp).toBeCloseTo(26, 3);
    expect(near.mark).toBe('earth');
    expect(far.hp).toBe(300);
    expect(h.probe.abilities.some((a) => a.element === 'earth' && a.radius === 3.5)).toBe(true);
    expect(h.probe.slams).toHaveLength(1);
    hero.invuln = 0;
    hp = hero.hp;
    damageHero(h.game, hero, 20, 'test');
    expect(hp - hero.hp).toBeCloseTo(20, 3);
  });

  it('releases at the hero position after moving, and expires without a shockwave when swapped out', () => {
    const h = makeEmberGame(132, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const near = dummy(h, 4.3, 0, 300);
    cast(h, 'ePressed');
    hero.x = 1;
    hero.z = 0;
    step(h.game, 3.1);
    expect(300 - near.hp).toBeCloseTo(26, 3);
    const h2 = makeEmberGame(133, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h2);
    const hero2 = h2.game.activeHero();
    const victim = dummy(h2, 2, 0, 300);
    cast(h2, 'ePressed');
    press(h2, 'swapPressed');
    expect(h2.game.activeIndex).toBe(1);
    expect(hasActiveBasaltHide(h2.game)).toBe(false);
    expect(hero2.guardT).toBe(0);
    expect(h2.game.emberKits.hides).toHaveLength(0);
    const afterSwap = victim.hp;
    step(h2.game, 3.3);
    expect(victim.hp).toBe(afterSwap);
  });
});

describe('Big Hop', () => {
  it('leaps up to 6 m, slams for 24 water damage in radius 2.5 and leaves a radius 2 puddle', () => {
    const h = makeEmberGame(141, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    h.frame.cursorX = 10;
    h.frame.cursorZ = 0;
    const near = dummy(h, 6, -0.5, 300);
    const far = dummy(h, 6, 3.5, 300);
    const soak0 = h.world.soakCount;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(hero.leapKind).toBe('bigHop');
    expect(hero.leapDur).toBeCloseTo(EMBER_KITS.bigHop.airtime, 3);
    expect(near.hp).toBe(300);
    step(h.game, 0.2);
    expect(hero.y).toBeGreaterThan(0);
    expect(hero.x).toBeGreaterThan(2);
    step(h.game, 0.25);
    expect(hero.x).toBeCloseTo(6, 2);
    expect(hero.y).toBe(0);
    expect(hero.leapDur).toBe(0);
    expect(hero.leapKind).toBeNull();
    expect(300 - near.hp).toBeCloseTo(24, 3);
    expect(near.mark).toBe('water');
    expect(far.hp).toBe(300);
    expect(h.world.soakCount - soak0).toBeGreaterThanOrEqual(1);
    expect(h.probe.soaks.some((s) => Math.abs(s.radius - 2) < 1e-3 && Math.abs(s.x - 6) < 0.1)).toBe(true);
    expect(h.probe.abilities.some((a) => a.element === 'water' && a.radius === 2.5 && Math.abs(a.x - 6) < 0.1)).toBe(
      true
    );
    expect(h.probe.slams).toHaveLength(1);
  });

  it('works with auto-aim onto a target and ahead without a target', () => {
    const h = makeEmberGame(142, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const target = dummy(h, 0, 4, 300);
    h.frame.autoAim = true;
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    cast(h, 'qPressed');
    step(h.game, 0.45);
    expect(hero.x).toBeCloseTo(0, 2);
    expect(hero.z).toBeCloseTo(4, 2);
    expect(300 - target.hp).toBeCloseTo(24, 3);
    hero.cooldowns.q = 0;
    hero.x = 0;
    hero.z = 0;
    target.x = 10;
    target.z = 10;
    h.frame.moveX = 1;
    h.frame.moveZ = 0;
    cast(h, 'qPressed');
    h.frame.moveX = 0;
    h.frame.moveZ = 0;
    step(h.game, 0.45);
    expect(hero.x).toBeCloseTo(6, 1);
    expect(hero.z).toBeCloseTo(0, 1);
  });
});

describe('Boil Over', () => {
  it('follows the hero for 4 s, hits for 7 every 0.5 s, slows 30% and wets nothing', () => {
    const h = makeEmberGame(151, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const near = dummy(h, 2.2, 0, 300);
    const far = dummy(h, 0, 4, 300);
    const soak0 = h.world.soakCount;
    const soaks0 = h.probe.soaks.length;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(14, 3);
    expect(activeBoilOverCount(h.game)).toBe(1);
    expect(h.game.emberKits.clouds[0]!.x).toBeCloseTo(0, 3);
    expect(h.probe.abilities.some((a) => a.element === 'water' && a.radius === 2.8)).toBe(true);
    step(h.game, 0.5);
    expect(300 - near.hp).toBeCloseTo(7, 3);
    expect(near.mark).toBe('water');
    expect(near.slowFactor).toBeCloseTo(0.7, 3);
    expect(near.slowT).toBeGreaterThan(0);
    expect(h.world.soakCount).toBe(soak0);
    expect(h.probe.soaks).toHaveLength(soaks0);
    hero.x = 1.5;
    step(h.game, 0.1);
    expect(h.game.emberKits.clouds[0]!.x).toBeCloseTo(1.5, 3);
    step(h.game, 3.3);
    expect(activeBoilOverCount(h.game)).toBe(1);
    expect(300 - near.hp).toBeCloseTo(49, 3);
    expect(far.hp).toBe(300);
    step(h.game, 0.2);
    expect(activeBoilOverCount(h.game)).toBe(0);
    expect(300 - near.hp).toBeCloseTo(56, 3);
    expect(h.world.soakCount).toBe(soak0);
    expect(h.probe.soaks).toHaveLength(soaks0);
    step(h.game, 0.8);
    expect(300 - near.hp).toBeCloseTo(56, 3);
    expect(near.slowFactor).toBe(1);
    expect(h.probe.abilities.every((a) => a.element === 'water')).toBe(true);
  });
});

describe('Kettletoad tongue lash', () => {
  it('pulls a light target 1.5 m toward the hero on the third step but not a heavy one', () => {
    const h = makeEmberGame(161, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const light = dummy(h, 2.8, 0, 300);
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.attackHeld = true;
    let hits = 0;
    for (let i = 0; i < 180 && hits < 3; i++) {
      const before = light.hp;
      h.game.stepFixed(FIXED_DT);
      if (light.hp < before) hits++;
      if (hits >= 3) break;
      light.x = 2.8;
      light.z = 0;
      light.vx = 0;
      light.vz = 0;
    }
    h.frame.attackHeld = false;
    expect(hits).toBe(3);
    expect(300 - light.hp).toBeCloseTo(7 + 9 + 17, 3);
    expect(light.x).toBeLessThan(2.8 - 1.2);
    expect(light.mark).toBe('water');

    const h2 = makeEmberGame(162, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h2);
    const heavy = dummy(h2, 2.8, 0, 300);
    heavy.carryImmune = true;
    h2.frame.aimX = 1;
    h2.frame.aimZ = 0;
    h2.frame.attackHeld = true;
    let heavyHits = 0;
    for (let i = 0; i < 180 && heavyHits < 3; i++) {
      const before = heavy.hp;
      h2.game.stepFixed(FIXED_DT);
      if (heavy.hp < before) heavyHits++;
      if (heavyHits >= 3) break;
      heavy.x = 2.8;
      heavy.z = 0;
      heavy.vx = 0;
      heavy.vz = 0;
    }
    h2.frame.attackHeld = false;
    expect(heavyHits).toBe(3);
    expect(heavy.x).toBeGreaterThanOrEqual(2.8 - 0.05);
    expect(heavy.z).toBeCloseTo(0, 1);
  });
});

describe('ember kit bot triggers and ember wild threats', () => {
  it('uses each ability in its intended range and skips while the effect is already up', () => {
    const h = makeEmberGame(171, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const target = dummy(h, 4, 0);
    const base = { game: h.game, hero, target, d: 4, bossThreat: false, many: false };
    expect(emberKitBotUse('foxfireTrio', base)).toBe(true);
    expect(emberKitBotUse('foxfireTrio', { ...base, d: 0.4 })).toBe(false);
    expect(emberKitBotUse('foxfireTrio', { ...base, d: 8 })).toBe(false);
    expect(emberKitBotUse('cinderCloak', base)).toBe(false);
    expect(emberKitBotUse('cinderCloak', { ...base, hero: { ...hero, hp: hero.maxHp * 0.5 } as never })).toBe(true);
    cast(h, 'ePressed');
    expect(emberKitBotUse('cinderCloak', { ...base, hero: { ...hero, hp: hero.maxHp * 0.5 } as never })).toBe(false);

    const t = makeEmberGame(172, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(t);
    const bHero = t.game.activeHero();
    const bTarget = dummy(t, 4, 0);
    const bBase = { game: t.game, hero: bHero, target: bTarget, d: 4, bossThreat: false, many: false };
    expect(emberKitBotUse('tuskRush', bBase)).toBe(true);
    expect(emberKitBotUse('tuskRush', { ...bBase, d: 0.5 })).toBe(false);
    expect(emberKitBotUse('tuskRush', { ...bBase, d: 9 })).toBe(false);
    expect(emberKitBotUse('basaltHide', bBase)).toBe(false);
    expect(emberKitBotUse('basaltHide', { ...bBase, d: 1.8 })).toBe(true);
    expect(emberKitBotUse('basaltHide', { ...bBase, hero: { ...bHero, hp: bHero.maxHp * 0.5 } as never })).toBe(true);
    cast(t, 'ePressed');
    expect(emberKitBotUse('basaltHide', bBase)).toBe(false);
    expect(emberKitBotUse('basaltHide', { ...bBase, d: 1.8 })).toBe(false);
    expect(
      emberKitBotUse('basaltHide', { ...bBase, d: 8, many: false, hero: { ...bHero, hp: bHero.maxHp } as never })
    ).toBe(false);

    const k = makeEmberGame(173, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(k);
    const kHero = k.game.activeHero();
    const kTarget = dummy(k, 3, 0);
    const kBase = { game: k.game, hero: kHero, target: kTarget, d: 3, bossThreat: false, many: false };
    expect(emberKitBotUse('bigHop', kBase)).toBe(true);
    expect(emberKitBotUse('bigHop', { ...kBase, d: 0.5 })).toBe(false);
    expect(emberKitBotUse('bigHop', { ...kBase, d: 7 })).toBe(false);
    expect(emberKitBotUse('boilOver', kBase)).toBe(true);
    cast(k, 'ePressed');
    expect(emberKitBotUse('boilOver', kBase)).toBe(false);
  });

  it('detects foxfire lobs, basaltusk charges and kettletoad rings for dodging', () => {
    const h = makeEmberGame(174, ['cinderKit', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const hero = h.game.activeHero();
    const out = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
    const fox = dummy(h, 5, 0, 300, 'foxfire');
    fox.state = 'telegraph';
    fox.attackKind = 'lob';
    fox.attackX = hero.x;
    fox.attackZ = hero.z;
    fox.attackDur = TUNING.enemies.foxfire.lobTelegraph;
    fox.attackT = 0;
    expect(emberThreatForEnemy(h.game, fox, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(TUNING.enemies.foxfire.lobTelegraph, 3);
    hero.x = 6;
    expect(emberThreatForEnemy(h.game, fox, hero, out)).toBe(false);
    hero.x = 0;
    fox.state = 'stunned';
    fox.attackKind = null;

    const basalt = dummy(h, 5, 0, 300, 'basaltusk');
    basalt.graceT = 0;
    basalt.state = 'telegraph';
    basalt.attackKind = 'charge';
    basalt.attackDir = -Math.PI / 2;
    basalt.attackDur = TUNING.enemies.basaltusk.chargeTelegraph;
    basalt.attackT = 0.1;
    expect(emberThreatForEnemy(h.game, basalt, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(TUNING.enemies.basaltusk.chargeTelegraph - 0.1, 3);
    hero.z = 4;
    expect(emberThreatForEnemy(h.game, basalt, hero, out)).toBe(false);
    basalt.state = 'charge';
    basalt.attackKind = null;
    hero.x = 3;
    hero.z = 0;
    expect(emberThreatForEnemy(h.game, basalt, hero, out)).toBe(true);
    expect(out.time).toBeLessThan(1);
    basalt.graceT = 0;

    const toad = dummy(h, 0, 0, 300, 'kettletoad');
    toad.graceT = 0;
    toad.state = 'telegraph';
    toad.attackKind = 'swell';
    toad.attackDur = TUNING.enemies.kettletoad.swellTime;
    toad.attackT = 0;
    hero.x = TUNING.enemies.kettletoad.ringRadius;
    hero.z = 0;
    expect(emberThreatForEnemy(h.game, toad, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(TUNING.enemies.kettletoad.swellTime, 3);
    hero.x = 0;
    expect(emberThreatForEnemy(h.game, toad, hero, out)).toBe(false);
  });
});

describe('swap, defeat, reset and dispose mid-ability', () => {
  it('refuses swap mid-charge or mid-hop and swaps cleanly afterwards', () => {
    const h = makeEmberGame(181, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    cast(h, 'qPressed');
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
    expect(h.game.activeIndex).toBe(0);
    step(h.game, 0.6);
    expect(h.game.activeIndex).toBe(0);
    expect(h.game.activeHero().dashKind).toBeNull();
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);

    const k = makeEmberGame(182, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(k);
    k.frame.cursorX = 5;
    k.frame.cursorZ = 0;
    cast(k, 'qPressed');
    k.frame.swapPressed = true;
    k.game.stepFixed(FIXED_DT);
    k.frame.swapPressed = false;
    expect(k.game.activeIndex).toBe(0);
    step(k.game, 0.5);
    expect(k.game.activeIndex).toBe(0);
    expect(k.game.activeHero().leapKind).toBeNull();
    press(k, 'swapPressed');
    expect(k.game.activeIndex).toBe(1);
  });

  it('cancels Cinder Cloak on swap and keeps Boil Over following the active hero', () => {
    const h = makeEmberGame(183, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    cast(h, 'ePressed');
    expect(hasActiveCinderCloak(h.game)).toBe(true);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    expect(h.game.emberKits.cloaks).toHaveLength(0);
    expect(h.game.heroes[0]!.invuln).toBe(0);
    const e = dummy(h, 0, -3, 300);
    const hp0 = e.hp;
    expect(damageEnemy(h.game, e, 10, 'light', 'ability', { heroHit: true })).toBe(10);
    expect(hp0 - e.hp).toBeCloseTo(10, 3);
    expect(e.burnT).toBe(0);

    const k = makeEmberGame(184, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(k);
    cast(k, 'ePressed');
    expect(activeBoilOverCount(k.game)).toBe(1);
    press(k, 'swapPressed');
    expect(k.game.activeIndex).toBe(1);
    const next = k.game.activeHero();
    next.x = 3;
    next.z = 2;
    step(k.game, 0.1);
    expect(activeBoilOverCount(k.game)).toBe(1);
    expect(k.game.emberKits.clouds[0]!.x).toBeCloseTo(3, 3);
    expect(k.game.emberKits.clouds[0]!.z).toBeCloseTo(2, 3);
    step(k.game, 4.1);
    expect(activeBoilOverCount(k.game)).toBe(0);
  });

  it('clears every ember effect with no leftovers on defeat, resetRun and dispose', () => {
    const h = makeEmberGame(185, ['foxfire', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(h);
    const e = dummy(h, 0, -3, 300);
    cast(h, 'qPressed');
    cast(h, 'ePressed');
    expect(h.game.emberKits.wisps.length).toBe(3);
    expect(h.game.emberKits.cloaks.length).toBe(1);
    const destroyed0 = h.vfx.stats.destroyedProjectiles;
    h.game.mode = 'defeat';
    h.game.stepFixed(FIXED_DT);
    expect(h.game.emberKits.wisps).toHaveLength(0);
    expect(h.game.emberKits.cloaks).toHaveLength(0);
    expect(h.game.emberKits.clouds).toHaveLength(0);
    expect(h.game.emberKits.hides).toHaveLength(0);
    expect(h.vfx.stats.destroyedProjectiles).toBeGreaterThanOrEqual(destroyed0 + 3);
    const hp = e.hp;
    step(h.game, 0.6);
    expect(e.hp).toBe(hp);

    const charge = makeEmberGame(189, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(charge);
    cast(charge, 'qPressed');
    const chargeHero = charge.game.activeHero();
    expect(chargeHero.dashKind).toBe('tuskRush');
    charge.game.mode = 'defeat';
    charge.game.stepFixed(FIXED_DT);
    expect(chargeHero.dashKind).toBeNull();
    expect(chargeHero.carryIds.size).toBe(0);
    expect(charge.game.emberKits.wisps).toHaveLength(0);

    const hop = makeEmberGame(190, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(hop);
    hop.frame.cursorX = 5;
    hop.frame.cursorZ = 0;
    cast(hop, 'qPressed');
    const hopHero = hop.game.activeHero();
    expect(hopHero.leapKind).toBe('bigHop');
    hop.game.mode = 'defeat';
    hop.game.stepFixed(FIXED_DT);
    expect(hopHero.leapKind).toBeNull();
    expect(hopHero.leapDur).toBe(0);
    expect(hopHero.y).toBe(0);

    const cloud = makeEmberGame(186, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(cloud);
    const near = dummy(cloud, 2, 0, 300);
    cast(cloud, 'ePressed');
    expect(activeBoilOverCount(cloud.game)).toBe(1);
    const tel0 = cloud.vfx.stats.destroyedTelegraphs;
    cloud.game.resetRun(186);
    expect(activeBoilOverCount(cloud.game)).toBe(0);
    expect(cloud.game.emberKits.clouds).toHaveLength(0);
    expect(cloud.vfx.stats.destroyedTelegraphs).toBeGreaterThan(tel0);
    expect(cloud.vfx.stats.activeTelegraphs).toBe(0);
    step(cloud.game, 4.3);
    expect(near.hp).toBe(300);
    const freshHero = cloud.game.activeHero();
    expect(freshHero.cooldowns.e).toBe(0);
    cast(cloud, 'ePressed');
    expect(activeBoilOverCount(cloud.game)).toBe(1);

    const hide = makeEmberGame(187, ['basaltusk', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(hide);
    const hideHero = hide.game.activeHero();
    const nearHide = dummy(hide, 2, 0, 300);
    cast(hide, 'ePressed');
    expect(hasActiveBasaltHide(hide.game)).toBe(true);
    hide.game.mode = 'victory';
    hide.game.stepFixed(FIXED_DT);
    expect(hide.game.emberKits.hides).toHaveLength(0);
    expect(hideHero.guardT).toBe(0);
    step(hide.game, 3.2);
    expect(nearHide.hp).toBe(300);

    const disp = makeEmberGame(188, ['kettletoad', 'cometPup', 'rippleDrake'], { rule: true });
    resetHero(disp);
    cast(disp, 'ePressed');
    expect(disp.vfx.stats.activeTelegraphs).toBeGreaterThan(0);
    disp.game.dispose();
    expect(disp.game.emberKits.clouds).toHaveLength(0);
    expect(disp.game.emberKits.wisps).toHaveLength(0);
    expect(disp.game.emberKits.hides).toHaveLength(0);
    expect(disp.game.emberKits.cloaks).toHaveLength(0);
    expect(disp.vfx.stats.activeTelegraphs).toBe(0);
  });
});

interface BalanceResult {
  finished: number;
  wins: number;
  winRate: number;
  stuck: number;
  runErrors: number;
}

async function runTeam(
  team: readonly PlayableId[],
  autoAim: boolean,
  seedCount: number,
  startSeed: number
): Promise<BalanceResult> {
  let finished = 0;
  let wins = 0;
  let stuck = 0;
  let runErrors = 0;
  for (let i = 0; i < seedCount; i++) {
    const seed = startSeed + i;
    const world = createStubWorld();
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const ui = createStubUi();
    const save = createFreshSave();
    save.settings.aim = autoAim ? 'auto' : 'mouse';
    save.tutorialDone = true;
    save.team = [...team];
    save.tamed = team.filter((id): id is WildId => id !== 'cinderKit' && id !== 'cometPup' && id !== 'rippleDrake');
    const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
    const frame = createInputFrame();
    let frames = 0;
    let sawSummary = false;
    let summary: RunSummary | null = null;
    try {
      run.initForRun({ islet: 0, autopilot: true, team: [...team] });
      fullStrength(run.game!);
      const maxFrames = 60 * 60 * 20;
      while (frames < maxFrames) {
        frames++;
        run.update(frame, 1 / 60, 1 / 60);
        world.update(1 / 60, run.game!.tmpVec.set(0, 0, 0));
        if (run.mode === 'transition' || run.mode === 'ending' || run.mode === 'summary') {
          for (let j = 0; j < 24; j++) await Promise.resolve();
        } else if (frames % 30 === 0) {
          await Promise.resolve();
        }
        if (ui.summaries.length > 0) {
          summary = ui.summaries[0] ?? null;
          sawSummary = true;
          break;
        }
        if (run.mode === 'summary') {
          for (let j = 0; j < 4; j++) await Promise.resolve();
          if (ui.summaries.length > 0) {
            summary = ui.summaries[0] ?? null;
            sawSummary = true;
            break;
          }
        }
      }
      if (!sawSummary) stuck++;
    } catch (err) {
      runErrors++;
      console.error('EMBER BALANCE ERROR', seed, err);
    }
    if (summary) {
      finished++;
      if (summary.won) wins++;
    }
    run.dispose();
  }
  return { finished, wins, winRate: finished > 0 ? wins / finished : 0, stuck, runErrors };
}

describe('ember team balance in the meadow (40 bot runs each)', () => {
  const teams: { team: PlayableId[]; startSeed: number }[] = [
    { team: ['foxfire', 'cometPup', 'rippleDrake'], startSeed: 7000 },
    { team: ['cinderKit', 'basaltusk', 'rippleDrake'], startSeed: 7100 },
    { team: ['cinderKit', 'cometPup', 'kettletoad'], startSeed: 7200 },
  ];
  for (const { team, startSeed } of teams) {
    it(`${team.join(' + ')} wins between 40% and 75%`, async () => {
      const res = await runTeam(team, true, 40, startSeed);
      expect(res.stuck).toBe(0);
      expect(res.runErrors).toBe(0);
      expect(res.finished).toBe(40);
      expect(res.winRate).toBeGreaterThanOrEqual(0.4);
      expect(res.winRate).toBeLessThanOrEqual(0.75);
    }, 120000);
  }
});
