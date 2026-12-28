import { describe, expect, it } from 'vitest';
import type { Element, PlayableId, RunSummary, StageId, WildId } from '../../core/contracts.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageHero } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import type { CrystalState, EnemyState } from '../entities.ts';
import { targetPos, wildBehaviour } from '../enemies.ts';
import {
  FROST_KITS,
  activeHareCount,
  activeRollCount,
  frostAimPoint,
  frostHuddleActive,
  frostSpeedMul,
} from '../frost/kits.ts';
import { frostKitBotUse, frostThreatForEnemy } from '../frost/bot-kits.ts';
import type { FrostRule } from '../frost/rule.ts';
import { FROST } from '../stages/frost.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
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
  hits: { id: number; hit: { heroHit: boolean; heavy: boolean; ability: boolean; castId: number } }[];
  slams: { x: number; z: number; friendly: boolean }[];
}

function makeProbe(): { rule: StageRule; probe: Probe } {
  const probe: Probe = { abilities: [], hits: [], slams: [] };
  const rule: StageRule = {
    reset() {},
    update() {},
    onAbility(_game, x, z, radius, element) {
      probe.abilities.push({ x, z, radius, element });
    },
    onEnemyHit(_game, e, hit) {
      probe.hits.push({
        id: e.id,
        hit: { heroHit: hit.heroHit, heavy: hit.heavy, ability: hit.ability, castId: hit.castId },
      });
    },
    onHeavySlam(_game, x, z, friendly) {
      probe.slams.push({ x, z, friendly: !!friendly });
    },
    dispose() {},
  };
  return { rule, probe };
}

function makeDriftRule(drift: { vx: number; vz: number; speedMul: number }): StageRule {
  return {
    reset() {},
    update() {},
    heroDrift: () => drift,
    dispose() {},
  };
}

const FROST_TEAM: Record<string, readonly PlayableId[]> = {
  glinthare: ['glinthare', 'cometPup', 'rippleDrake'],
  hushowl: ['hushowl', 'cometPup', 'rippleDrake'],
  mammoss: ['mammoss', 'cometPup', 'rippleDrake'],
};

function makeFrostStage(rule: StageRule | null, id: StageId): StageDef {
  return {
    ...MEADOW,
    id,
    name: 'Test Stage',
    next: null,
    wilds: ['fernhop', 'zephyrPip', 'honeyguard'],
    createRule: rule ? () => rule : null,
  };
}

interface FrostHarness extends TestHarness {
  probe: Probe;
}

function makeFrostGame(
  seed: number,
  team: readonly PlayableId[],
  opts: { rule?: StageRule | null; probe?: boolean; stageId?: StageId; islet?: number } = {}
): FrostHarness {
  const built = opts.probe === false ? null : makeProbe();
  const rule = opts.rule !== undefined ? opts.rule : (built?.rule ?? null);
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, makeFrostStage(rule, opts.stageId ?? 'meadow'));
  plainStats(game);
  game.placeAtIslet(opts.islet ?? 0);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, probe: built?.probe ?? { abilities: [], hits: [], slams: [] } };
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

function addCrystal(h: TestHarness, x: number, z: number, hp = 100): CrystalState {
  const c: CrystalState = {
    id: h.game.nextId++,
    islet: 0,
    x,
    z,
    hp,
    maxHp: hp,
    radius: 0.48,
    kind: 'heal',
    alive: true,
    phase: 0,
    flashSeq: 0,
    noted: false,
  };
  h.game.crystals.push(c);
  return c;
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

describe('frost kit table, definitions and wiring', () => {
  it('keeps every Frostpeak kit number in the table and wires hero definitions to it', () => {
    expect(FROST_KITS.snowDouble).toMatchObject({
      cooldown: 9,
      distance: 4.5,
      hareDuration: 2.5,
      lureRange: 7,
      burstRadius: 2.4,
      burstDamage: 20,
    });
    expect(FROST_KITS.glitterRun).toMatchObject({
      cooldown: 13,
      duration: 4,
      speedMul: 1.35,
      trailDuration: 2,
      tickInterval: 0.5,
      damage: 6,
    });
    expect(FROST_KITS.silentDive).toMatchObject({
      cooldown: 9,
      airtime: 0.7,
      range: 7,
      radius: 2.2,
      damage: 26,
    });
    expect(FROST_KITS.blizzardWings).toMatchObject({ cooldown: 12, range: 6, damage: 14, push: 3 });
    expect(FROST_KITS.blizzardWings.angle).toBeCloseTo((80 * Math.PI) / 180, 6);
    expect(FROST_KITS.snowball).toMatchObject({
      cooldown: 9,
      range: 10,
      radiusStart: 0.6,
      radiusEnd: 1.2,
      damageStart: 14,
      damageEnd: 30,
    });
    expect(FROST_KITS.woollyHuddle).toMatchObject({ cooldown: 15, duration: 3, shield: 20, heal: 8 });
    const byAbility: Record<string, { cooldown: number; usefulRange: number }> = FROST_KITS;
    for (const [hero, q, e] of [
      ['glinthare', 'snowDouble', 'glitterRun'],
      ['hushowl', 'silentDive', 'blizzardWings'],
      ['mammoss', 'snowball', 'woollyHuddle'],
    ] as const) {
      const def = PLAYABLES[hero];
      expect(def.qId).toBe(q);
      expect(def.eId).toBe(e);
      expect(ABILITY_DEFS[def.qId].cooldown).toBe(byAbility[q].cooldown);
      expect(ABILITY_DEFS[def.eId].cooldown).toBe(byAbility[e].cooldown);
      expect(ABILITY_DEFS[def.qId].usefulRange).toBe(byAbility[q].usefulRange);
      expect(ABILITY_DEFS[def.eId].usefulRange).toBe(byAbility[e].usefulRange);
      expect(ABILITY_DEFS[def.qId].icon).toBe(UI_PLAYABLES[hero].q.icon);
      expect(ABILITY_DEFS[def.eId].icon).toBe(UI_PLAYABLES[hero].e.icon);
    }
  });

  it('works in all four stages, reports its area through onAbility and leaves its element mark', () => {
    let seed = 900;
    for (const stageId of ['meadow', 'caves', 'ember', 'frost'] as const) {
      for (const heroId of ['glinthare', 'hushowl', 'mammoss'] as const) {
        const team = FROST_TEAM[heroId]!;
        const q = makeFrostGame(seed++, team, { stageId });
        resetHero(q);
        const qHero = q.game.activeHero();
        const qPos: [number, number] = heroId === 'glinthare' ? [2, 0] : [2, 0];
        const qVictim = dummy(q, qPos[0], qPos[1]);
        if (heroId === 'hushowl') {
          q.frame.cursorX = 2;
          q.frame.cursorZ = 0;
        }
        const qTable: Record<string, { cooldown: number }> = FROST_KITS;
        cast(q, 'qPressed');
        expect(qHero.cooldowns.q).toBe(qTable[PLAYABLES[heroId].qId]!.cooldown);
        step(q.game, 2.7);
        expect(q.probe.abilities.length).toBeGreaterThan(0);
        expect(q.probe.abilities.every((a) => a.element === qHero.element)).toBe(true);
        expect(qVictim.mark).toBe(qHero.element);
        expect(qVictim.hp).toBeLessThan(300);
        expect(q.game.mode).toBe('playing');

        const e = makeFrostGame(seed++, team, { stageId });
        resetHero(e);
        const eHero = e.game.activeHero();
        const ePos: [number, number] = heroId === 'glinthare' ? [0.8, 0] : [2, 0];
        const eVictim = dummy(e, ePos[0], ePos[1]);
        const hurtHp = eHero.maxHp - 20;
        eHero.hp = hurtHp;
        const eTable: Record<string, { cooldown: number }> = FROST_KITS;
        cast(e, 'ePressed');
        expect(eHero.cooldowns.e).toBe(eTable[PLAYABLES[heroId].eId]!.cooldown);
        if (heroId === 'mammoss') {
          step(e.game, 2.8);
          expect(eHero.hp).toBe(hurtHp);
          step(e.game, 0.4);
          expect(eHero.hp).toBe(hurtHp + 8);
          expect(e.probe.abilities.map((a) => a.element)).toEqual(stageId === 'ember' ? [] : ['earth']);
        } else {
          step(e.game, 1.6);
          expect(e.probe.abilities.length).toBeGreaterThan(0);
          expect(e.probe.abilities.every((a) => a.element === eHero.element)).toBe(true);
          expect(eVictim.mark).toBe(eHero.element);
          expect(eVictim.hp).toBeLessThan(300);
        }
        expect(e.game.mode).toBe('playing');
      }
    }
  });
});

describe('Snow Double', () => {
  it('dashes 4.5 m and leaves a hare that bursts after 2.5 s for 20 in radius 2.4', () => {
    const h = makeFrostGame(101, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const near = dummy(h, 2.5, 0);
    const far = dummy(h, 3.6, 0);
    cast(h, 'qPressed');
    const castId = hero.castId;
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(hero.x).toBeCloseTo(4.5, 3);
    expect(hero.z).toBeCloseTo(0, 3);
    expect(activeHareCount(h.game)).toBe(1);
    expect(h.vfx.stats.activeTelegraphs).toBe(1);
    expect(near.hp).toBe(300);
    step(h.game, 2.2);
    expect(near.hp).toBe(300);
    expect(activeHareCount(h.game)).toBe(1);
    step(h.game, 0.45);
    expect(activeHareCount(h.game)).toBe(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(300 - near.hp).toBeCloseTo(20, 3);
    expect(near.mark).toBe('light');
    expect(far.hp).toBe(300);
    expect(h.probe.abilities.some((a) => a.element === 'light' && a.radius === 2.4 && Math.abs(a.x) < 0.01)).toBe(true);
    const burstHit = h.probe.hits.find((x) => x.id === near.id && x.hit.ability);
    expect(burstHit?.hit).toEqual({ heroHit: true, heavy: true, ability: true, castId });
  });

  it('leaves fire-and-forget world damage: the hare also hits crystals and enemies around it', () => {
    const h = makeFrostGame(102, FROST_TEAM.glinthare!);
    resetHero(h);
    const crystal = addCrystal(h, -1.5, 0.4, 100);
    cast(h, 'qPressed');
    step(h.game, 2.7);
    expect(crystal.hp).toBeCloseTo(100 - 10, 3);
  });

  it('draws enemies within 7 m of the hare instead of the hero', () => {
    const h = makeFrostGame(103, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const enemy = h.game.spawnEnemy('fernhop', 2.5, 0);
    enemy.graceT = 0;
    enemy.state = 'circle';
    enemy.aiT = 0;
    enemy.attackCd = 0;
    cast(h, 'qPressed');
    expect(hero.x).toBeCloseTo(4.5, 3);
    expect(activeHareCount(h.game)).toBe(1);
    const tgt = targetPos(h.game, enemy);
    expect(tgt.isHero).toBe(false);
    expect(tgt.x).toBeCloseTo(0, 3);
    expect(tgt.z).toBeCloseTo(0, 3);
    enemy.x = 8.2;
    enemy.z = 0;
    const farTgt = targetPos(h.game, enemy);
    expect(farTgt.isHero).toBe(true);
    expect(farTgt.x).toBeCloseTo(hero.x, 3);
  });

  it('draws the wilds of every stage, unless they are taunted by the hero', () => {
    const h = makeFrostGame(105, FROST_TEAM.glinthare!);
    resetHero(h);
    cast(h, 'qPressed');
    for (const wild of ['driftshell', 'geodig', 'pingwing', 'foxfire', 'basaltusk', 'kettletoad'] as const) {
      const e = h.game.spawnEnemy(wild, 0, 5);
      e.graceT = 0;
      e.state = 'circle';
      e.attackCd = 9;
      e.yaw = Math.PI;
      for (let i = 0; i < 30; i++) wildBehaviour(wild).updateIdle(h.game, e, FIXED_DT);
      const want = Math.atan2(-e.x, -e.z);
      expect(Math.abs(Math.atan2(Math.sin(e.yaw - want), Math.cos(e.yaw - want))), wild).toBeLessThan(0.15);
      e.heroTauntT = 1;
      expect(frostAimPoint(h.game, e), wild).toBe(h.game.activeHero());
      e.state = 'dead';
    }
  });

  it('really makes a wild fernhop pounce on the hare while the hero stays unhurt, then bursts on it', () => {
    const h = makeFrostGame(104, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const enemy = h.game.spawnEnemy('fernhop', 2.5, 0);
    enemy.graceT = 0;
    enemy.state = 'circle';
    enemy.aiT = 0;
    enemy.attackCd = 0;
    cast(h, 'qPressed');
    step(h.game, 2.2);
    expect(hero.hp).toBe(hero.maxHp);
    expect(activeHareCount(h.game)).toBe(1);
    step(h.game, 0.5);
    expect(hero.hp).toBe(hero.maxHp);
    expect(activeHareCount(h.game)).toBe(0);
    expect(enemy.maxHp - enemy.hp).toBeCloseTo(20, 3);
  });

  it('aims with auto aim at a soft-locked target and falls back to facing', () => {
    const h = makeFrostGame(105, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const target = dummy(h, 0, 4);
    h.frame.autoAim = true;
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    cast(h, 'qPressed');
    expect(hero.x).toBeCloseTo(0, 2);
    expect(hero.z).toBeCloseTo(4.5, 2);
    const h2 = makeFrostGame(106, FROST_TEAM.glinthare!);
    resetHero(h2);
    const hero2 = h2.game.activeHero();
    hero2.yaw = Math.PI;
    h2.frame.autoAim = true;
    cast(h2, 'qPressed');
    expect(hero2.x).toBeCloseTo(0, 2);
    expect(hero2.z).toBeCloseTo(-4.5, 2);
    void target;
  });
});

describe('Glitter Run', () => {
  it('runs 35% faster for 4 s and lays a trail that ticks 6 damage every 0.5 s and lasts 2 s', () => {
    const h = makeFrostGame(112, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const victim = dummy(h, 0.8, 0);
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(13, 3);
    expect(frostSpeedMul(h.game, hero)).toBeCloseTo(1.35, 5);
    expect(h.probe.abilities.some((a) => a.element === 'light' && a.radius === FROST_KITS.glitterRun.trailRadius)).toBe(
      true
    );
    expect(h.vfx.stats.activeTelegraphs).toBe(1);
    const castId = hero.castId;
    step(h.game, 0.45);
    expect(victim.hp).toBe(300);
    step(h.game, 0.1);
    expect(300 - victim.hp).toBeCloseTo(6, 3);
    expect(victim.mark).toBe('light');
    step(h.game, 0.4);
    expect(300 - victim.hp).toBeCloseTo(6, 3);
    step(h.game, 0.1);
    expect(300 - victim.hp).toBeCloseTo(12, 3);
    step(h.game, 0.9);
    expect(300 - victim.hp).toBeCloseTo(18, 3);
    step(h.game, 0.1);
    expect(300 - victim.hp).toBeCloseTo(24, 3);
    expect(h.game.frostKits.trails).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    step(h.game, 0.8);
    expect(300 - victim.hp).toBeCloseTo(24, 3);
    const hits = h.probe.hits.filter((x) => x.id === victim.id);
    expect(hits.length).toBe(4);
    for (const hit of hits) expect(hit.hit).toEqual({ heroHit: true, heavy: true, ability: true, castId });

    const ref = makeFrostGame(114, FROST_TEAM.glinthare!);
    resetHero(ref);
    ref.frame.moveX = 1;
    step(ref.game, 0.9);
    const refX = ref.game.activeHero().x;

    const run = makeFrostGame(113, FROST_TEAM.glinthare!);
    resetHero(run);
    cast(run, 'ePressed');
    run.frame.moveX = 1;
    step(run.game, 0.9);
    const buffX = run.game.activeHero().x;
    expect(buffX / refX).toBeGreaterThan(1.28);
    expect(buffX / refX).toBeLessThan(1.42);
    expect(Math.abs((buffX - refX) / (refX * 0.35) - 1)).toBeLessThan(0.06);

    const slowCheck = makeFrostGame(115, FROST_TEAM.glinthare!);
    resetHero(slowCheck);
    cast(slowCheck, 'ePressed');
    step(slowCheck.game, 4.05);
    expect(slowCheck.game.frostKits.runs).toHaveLength(0);
    expect(frostSpeedMul(slowCheck.game, slowCheck.game.activeHero())).toBe(1);
  });

  it('lays trail along the path while moving and damages once per tick for each enemy standing on it', () => {
    const h = makeFrostGame(115, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const victim = dummy(h, 1.5, 0);
    cast(h, 'ePressed');
    h.frame.moveX = 1;
    step(h.game, 0.5);
    h.frame.moveX = 0;
    expect(h.game.frostKits.trails.length).toBeGreaterThan(2);
    expect(300 - victim.hp).toBeCloseTo(6, 3);
    expect(hero.x).toBeGreaterThan(3.5);
    const crystal = addCrystal(h, 3.5, 0.1, 100);
    step(h.game, 0.5);
    expect(crystal.hp).toBeLessThan(100);
    expect(crystal.hp).toBeLessThan(100);
    step(h.game, 3);
    expect(h.game.frostKits.trails).toHaveLength(0);
    const hpAfter = crystal.hp;
    step(h.game, 1);
    expect(crystal.hp).toBe(hpAfter);
  });
});

describe('Silent Dive', () => {
  it('stays untouchable in the air for 0.7 s then strikes the aimed spot up to 7 m for 26 in radius 2.2', () => {
    const h = makeFrostGame(121, FROST_TEAM.hushowl!);
    resetHero(h);
    const hero = h.game.activeHero();
    h.frame.cursorX = 5;
    h.frame.cursorZ = 0;
    const near = dummy(h, 5.2, 0.8);
    const far = dummy(h, 8.2, 0.5);
    const crystal = addCrystal(h, 4.2, 0.5, 100);
    cast(h, 'qPressed');
    const castId = hero.castId;
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(hero.leapDur).toBeCloseTo(0.7, 5);
    step(h.game, 0.3);
    expect(hero.y).toBeGreaterThan(1);
    expect(hero.x).toBeGreaterThan(1.5);
    expect(damageHero(h.game, hero, 20, 'test')).toBe('immune');
    expect(hero.hp).toBe(hero.maxHp);
    expect(near.hp).toBe(300);
    step(h.game, 0.35);
    expect(hero.leapDur).toBeGreaterThan(0);
    step(h.game, 0.1);
    expect(hero.leapDur).toBe(0);
    expect(hero.y).toBe(0);
    expect(hero.x).toBeCloseTo(5, 2);
    expect(hero.z).toBeCloseTo(0, 2);
    expect(300 - near.hp).toBeCloseTo(26, 3);
    expect(near.mark).toBe('wind');
    expect(far.hp).toBe(300);
    expect(crystal.hp).toBeCloseTo(100 - 13, 3);
    expect(h.probe.abilities.some((a) => a.element === 'wind' && a.radius === 2.2 && Math.abs(a.x - 5) < 0.01)).toBe(
      true
    );
    expect(h.probe.slams).toHaveLength(1);
    const hit = h.probe.hits.find((x) => x.id === near.id && x.hit.ability);
    expect(hit?.hit).toEqual({ heroHit: true, heavy: true, ability: true, castId });
  });

  it('clamps the landing to 7 m and falls back to aim direction for a missing cursor', () => {
    const h = makeFrostGame(122, FROST_TEAM.hushowl!);
    resetHero(h);
    const hero = h.game.activeHero();
    h.frame.cursorX = 20;
    h.frame.cursorZ = 0;
    cast(h, 'qPressed');
    step(h.game, 0.8);
    expect(hero.x).toBeCloseTo(7, 2);
    const h2 = makeFrostGame(123, FROST_TEAM.hushowl!);
    resetHero(h2);
    const hero2 = h2.game.activeHero();
    h2.frame.cursorX = 0;
    h2.frame.cursorZ = 0;
    h2.frame.aimX = 0;
    h2.frame.aimZ = 1;
    cast(h2, 'qPressed');
    step(h2.game, 0.8);
    expect(hero2.x).toBeCloseTo(0, 2);
    expect(hero2.z).toBeCloseTo(7, 2);
  });

  it('works with auto aim on a target and ahead without one', () => {
    const h = makeFrostGame(124, FROST_TEAM.hushowl!);
    resetHero(h);
    const hero = h.game.activeHero();
    const target = dummy(h, 0, 5);
    h.frame.autoAim = true;
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    cast(h, 'qPressed');
    step(h.game, 0.8);
    expect(hero.x).toBeCloseTo(0, 2);
    expect(hero.z).toBeCloseTo(5, 2);
    expect(300 - target.hp).toBeCloseTo(26, 3);

    const h2 = makeFrostGame(125, FROST_TEAM.hushowl!);
    resetHero(h2);
    const hero2 = h2.game.activeHero();
    h2.frame.autoAim = true;
    h2.frame.aimX = 0;
    h2.frame.aimZ = -1;
    cast(h2, 'qPressed');
    step(h2.game, 0.8);
    expect(hero2.x).toBeCloseTo(0, 2);
    expect(hero2.z).toBeCloseTo(7, 2);
  });
});

describe('Blizzard Wings', () => {
  it('hits a 6 m, 80 degree cone for 14 wind damage and pushes light enemies 3 m', () => {
    const h = makeFrostGame(131, FROST_TEAM.hushowl!);
    resetHero(h);
    const hero = h.game.activeHero();
    const inside = dummy(h, 4, 0);
    const edge = dummy(h, 4.1, 2.85);
    const outsideAngle = dummy(h, 2.2, 3.4);
    const outsideRange = dummy(h, 6.8, 0);
    const behind = dummy(h, -2, 0);
    const heavy = dummy(h, 3, 1, 300);
    heavy.carryImmune = true;
    heavy.x = 3;
    heavy.z = 0.8;
    const crystal = addCrystal(h, 3, -0.3, 100);
    const backCrystal = addCrystal(h, -1.5, 0, 100);
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(12, 3);
    expect(300 - inside.hp).toBeCloseTo(14, 3);
    expect(inside.mark).toBe('wind');
    expect(300 - edge.hp).toBeCloseTo(14, 3);
    expect(outsideAngle.hp).toBe(300);
    expect(outsideRange.hp).toBe(300);
    expect(behind.hp).toBe(300);
    expect(300 - heavy.hp).toBeCloseTo(14, 3);
    expect(crystal.hp).toBeCloseTo(100 - 7, 3);
    expect(backCrystal.hp).toBe(100);
    expect(h.probe.abilities.length).toBeGreaterThanOrEqual(3);
    expect(h.probe.abilities.every((a) => a.element === 'wind')).toBe(true);
    expect(h.probe.abilities.some((a) => Math.abs(a.x - 2.1) < 0.01 && Math.abs(a.z) < 0.01)).toBe(true);
    const hit = h.probe.hits.find((x) => x.id === inside.id && x.hit.ability);
    expect(hit?.hit).toEqual({ heroHit: true, heavy: true, ability: true, castId: hero.castId });
    step(h.game, 1.2);
    expect(inside.x).toBeGreaterThan(6.2);
    expect(inside.x).toBeLessThan(7.6);
    expect(Math.abs(inside.z)).toBeLessThan(0.2);
    expect(heavy.x).toBeCloseTo(3, 1);
    expect(outsideAngle.x).toBeCloseTo(2.2, 1);
    expect(outsideAngle.z).toBeCloseTo(3.4, 1);
  });

  it('aims along the aim direction in manual mode and towards the target with auto aim', () => {
    const h = makeFrostGame(132, FROST_TEAM.hushowl!);
    resetHero(h);
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    const north = dummy(h, 0, 4);
    const east = dummy(h, 4, 0);
    cast(h, 'ePressed');
    expect(300 - north.hp).toBeCloseTo(14, 3);
    expect(east.hp).toBe(300);

    const h2 = makeFrostGame(133, FROST_TEAM.hushowl!);
    resetHero(h2);
    h2.frame.autoAim = true;
    const target = dummy(h2, -4, 0);
    cast(h2, 'ePressed');
    expect(300 - target.hp).toBeCloseTo(14, 3);
  });
});

describe('Snowball', () => {
  it('rolls 10 m, growing from radius 0.6 to 1.2 with damage from 14 to 30', () => {
    const h = makeFrostGame(141, FROST_TEAM.mammoss!);
    resetHero(h);
    const hero = h.game.activeHero();
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(activeRollCount(h.game)).toBe(1);
    expect(h.game.frostKits.rolls[0]!.radius).toBeGreaterThanOrEqual(0.6);
    expect(h.game.frostKits.rolls[0]!.radius).toBeLessThan(0.63);
    expect(h.game.frostKits.rolls[0]!.damage).toBeGreaterThanOrEqual(14);
    expect(h.game.frostKits.rolls[0]!.damage).toBeLessThan(14.4);
    step(h.game, 0.5);
    const roll = h.game.frostKits.rolls[0]!;
    expect(roll.x).toBeGreaterThan(3.9);
    expect(roll.x).toBeLessThan(4.3);
    expect(roll.radius).toBeGreaterThan(0.75);
    expect(roll.radius).toBeLessThan(0.95);
    expect(roll.damage).toBeGreaterThan(19);
    expect(roll.damage).toBeLessThan(22);
    step(h.game, 1);
    expect(activeRollCount(h.game)).toBe(0);
    const last = h.probe.abilities.at(-1)!;
    expect(last.x).toBeCloseTo(10, 1);
    expect(last.radius).toBeCloseTo(1.2, 2);
    expect(last.element).toBe('earth');
    expect(h.probe.abilities.every((a) => a.element === 'earth')).toBe(true);
    step(h.game, 1);
    expect(h.probe.abilities.at(-1)!.x).toBeCloseTo(10, 1);
  });

  it('deals 14 near and up to 30 far, passing through light enemies and leaving earth marks', () => {
    const h = makeFrostGame(142, FROST_TEAM.mammoss!);
    resetHero(h);
    const close = dummy(h, 1.0, 0);
    const mid = dummy(h, 4.2, 0);
    const far = dummy(h, 8.6, 0);
    const crystal = addCrystal(h, 6.2, 0, 100);
    cast(h, 'qPressed');
    const castId = h.game.activeHero().castId;
    step(h.game, 1.8);
    expect(activeRollCount(h.game)).toBe(0);
    const dClose = 300 - close.hp;
    const dMid = 300 - mid.hp;
    const dFar = 300 - far.hp;
    expect(dClose).toBeGreaterThanOrEqual(14);
    expect(dClose).toBeLessThanOrEqual(17);
    expect(dMid).toBeGreaterThan(dClose + 2);
    expect(dMid).toBeLessThan(25);
    expect(dFar).toBeGreaterThan(dMid + 2);
    expect(dFar).toBeGreaterThanOrEqual(25);
    expect(dFar).toBeLessThanOrEqual(30);
    expect(close.mark).toBe('earth');
    expect(far.mark).toBe('earth');
    expect(crystal.hp).toBeLessThan(100);
    expect(crystal.hp).toBeGreaterThan(85);
    const hit = h.probe.hits.find((x) => x.id === mid.id && x.hit.ability);
    expect(hit?.hit).toEqual({ heroHit: true, heavy: true, ability: true, castId });
  });

  it('stops at elites, heavy enemies and walls, and never hits what stands behind them', () => {
    const elite = makeFrostGame(143, FROST_TEAM.mammoss!);
    resetHero(elite);
    const eliteDummy = dummy(elite, 4, 0);
    eliteDummy.elite = true;
    const behindElite = dummy(elite, 6.5, 0);
    cast(elite, 'qPressed');
    step(elite.game, 1);
    expect(elite.game.frostKits.rolls).toHaveLength(0);
    expect(300 - eliteDummy.hp).toBeGreaterThan(18);
    expect(behindElite.hp).toBe(300);
    expect(elite.probe.abilities.at(-1)!.x).toBeLessThan(4.6);

    const heavy = makeFrostGame(144, FROST_TEAM.mammoss!);
    resetHero(heavy);
    const heavyDummy = dummy(heavy, 4, 0);
    heavyDummy.carryImmune = true;
    const behindHeavy = dummy(heavy, 6.5, 0);
    cast(heavy, 'qPressed');
    step(heavy.game, 1);
    expect(300 - heavyDummy.hp).toBeGreaterThan(18);
    expect(behindHeavy.hp).toBe(300);
    expect(heavy.game.frostKits.rolls).toHaveLength(0);

    const wall = makeFrostGame(145, FROST_TEAM.mammoss!);
    resetHero(wall, 9.5, 0);
    cast(wall, 'qPressed');
    step(wall.game, 1);
    expect(wall.game.frostKits.rolls).toHaveLength(0);
    const end = wall.probe.abilities.at(-1)!;
    expect(end.x).toBeLessThan(12);
    expect(end.x).toBeGreaterThan(10.5);
  });

  it('aims along the aim direction and with auto aim towards the target', () => {
    const h = makeFrostGame(146, FROST_TEAM.mammoss!);
    resetHero(h);
    const target = dummy(h, 0, 8);
    h.frame.autoAim = true;
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    cast(h, 'qPressed');
    step(h.game, 1.8);
    expect(target.hp).toBeLessThan(300);
    expect(target.hp).toBeGreaterThan(260);
    expect(target.mark).toBe('earth');
  });
});

describe('Woolly Huddle', () => {
  it('shields for 20 for 3 s, blocks pushing and slowing, then heals the whole team 8', () => {
    const h = makeFrostGame(151, FROST_TEAM.mammoss!);
    resetHero(h);
    const hero = h.game.activeHero();
    hero.hp = 60;
    h.game.heroes[1]!.hp = 50;
    h.game.heroes[2]!.hp = 40;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(15, 3);
    expect(frostHuddleActive(h.game, hero)).toBe(true);
    expect(h.game.frostKits.huddles[0]!.shield).toBe(20);
    expect(damageHero(h.game, hero, 12, 'test')).toBe('hit');
    expect(hero.hp).toBe(60);
    expect(h.game.frostKits.huddles[0]!.shield).toBe(8);
    hero.invuln = 0;
    expect(damageHero(h.game, hero, 12, 'test')).toBe('hit');
    expect(hero.hp).toBe(56);
    expect(h.game.frostKits.huddles[0]!.shield).toBe(0);
    hero.invuln = 0;
    expect(damageHero(h.game, hero, 5, 'test')).toBe('hit');
    expect(hero.hp).toBe(51);
    step(h.game, 2.85);
    expect(hero.hp).toBe(51);
    expect(frostHuddleActive(h.game, hero)).toBe(true);
    step(h.game, 0.16);
    expect(frostHuddleActive(h.game, hero)).toBe(false);
    expect(hero.hp).toBe(59);
    expect(h.game.heroes[1]!.hp).toBeGreaterThan(61);
    expect(h.game.heroes[1]!.hp).toBeLessThan(64);
    expect(h.game.heroes[2]!.hp).toBeGreaterThan(51);
    expect(h.game.heroes[2]!.hp).toBeLessThan(54);
  });

  it('blocks knockback and rule drift while huddled, but not after', () => {
    const drift = { vx: 0, vz: -2, speedMul: 0.5 };
    const h = makeFrostGame(152, FROST_TEAM.mammoss!, { rule: makeDriftRule(drift), probe: false });
    resetHero(h);
    const hero = h.game.activeHero();
    hero.hp = 120;
    cast(h, 'ePressed');
    h.frame.moveX = 1;
    step(h.game, 0.5);
    expect(hero.x).toBeGreaterThan(1.6);
    expect(Math.abs(hero.z)).toBeLessThan(0.05);
    h.frame.moveX = 0;

    const free = makeFrostGame(153, FROST_TEAM.mammoss!, { rule: makeDriftRule(drift), probe: false });
    resetHero(free);
    const fHero = free.game.activeHero();
    fHero.hp = 120;
    free.frame.moveX = 1;
    step(free.game, 0.5);
    expect(free.game.activeHero().x).toBeLessThan(hero.x - 0.8);
    expect(free.game.activeHero().z).toBeLessThan(-0.6);
    free.frame.moveX = 0;

    const kb = makeFrostGame(154, FROST_TEAM.mammoss!);
    resetHero(kb);
    const kHero = kb.game.activeHero();
    kHero.hp = 130;
    cast(kb, 'ePressed');
    damageHero(kb.game, kHero, 30, 'test', { dirX: 1, dirZ: 0, knockback: 3 });
    expect(kHero.hp).toBe(120);
    expect(kHero.vx).toBe(0);
    expect(kHero.vz).toBe(0);

    const kb2 = makeFrostGame(155, FROST_TEAM.mammoss!);
    resetHero(kb2);
    const k2 = kb2.game.activeHero();
    k2.hp = 130;
    damageHero(kb2.game, k2, 30, 'test', { dirX: 1, dirZ: 0, knockback: 3 });
    expect(k2.vx).toBeGreaterThan(1);
  });
});

describe('frost kit bot triggers and frost wild threats', () => {
  it('uses each ability at a sensible distance and skips huddle while one is up', () => {
    const g = makeFrostGame(161, FROST_TEAM.glinthare!);
    resetHero(g);
    const gl = g.game.activeHero();
    const gt = dummy(g, 4, 0);
    const gBase = { game: g.game, hero: gl, target: gt, d: 4, bossThreat: false, many: false };
    expect(frostKitBotUse('snowDouble', gBase)).toBe(true);
    expect(frostKitBotUse('snowDouble', { ...gBase, d: 0.5 })).toBe(false);
    expect(frostKitBotUse('snowDouble', { ...gBase, d: 7 })).toBe(false);
    expect(frostKitBotUse('snowDouble', { ...gBase, target: null })).toBe(false);
    expect(frostKitBotUse('glitterRun', { ...gBase, d: 2.8 })).toBe(true);
    expect(frostKitBotUse('glitterRun', { ...gBase, d: 5 })).toBe(false);
    expect(frostKitBotUse('glitterRun', { ...gBase, d: 5, many: true })).toBe(true);
    expect(frostKitBotUse('glitterRun', { ...gBase, d: 6.5, many: true })).toBe(false);
    expect(frostKitBotUse('glitterRun', { ...gBase, target: null })).toBe(false);

    const u = makeFrostGame(162, FROST_TEAM.hushowl!);
    resetHero(u);
    const hu = u.game.activeHero();
    const ut = dummy(u, 4, 0);
    const uBase = { game: u.game, hero: hu, target: ut, d: 4, bossThreat: false, many: false };
    expect(frostKitBotUse('silentDive', uBase)).toBe(true);
    expect(frostKitBotUse('silentDive', { ...uBase, d: 0.6 })).toBe(false);
    expect(frostKitBotUse('silentDive', { ...uBase, d: 7.5 })).toBe(false);
    expect(frostKitBotUse('blizzardWings', uBase)).toBe(true);
    expect(frostKitBotUse('blizzardWings', { ...uBase, d: 5.5 })).toBe(true);
    expect(frostKitBotUse('blizzardWings', { ...uBase, d: 6.5 })).toBe(false);
    expect(frostKitBotUse('blizzardWings', { ...uBase, target: null })).toBe(false);

    const m = makeFrostGame(163, FROST_TEAM.mammoss!);
    resetHero(m);
    const ma = m.game.activeHero();
    const mt = dummy(m, 4, 0);
    const mBase = { game: m.game, hero: ma, target: mt, d: 4, bossThreat: false, many: false };
    expect(frostKitBotUse('snowball', mBase)).toBe(true);
    expect(frostKitBotUse('snowball', { ...mBase, d: 0.8 })).toBe(false);
    expect(frostKitBotUse('snowball', { ...mBase, d: 10 })).toBe(false);
    expect(frostKitBotUse('woollyHuddle', mBase)).toBe(false);
    expect(frostKitBotUse('woollyHuddle', { ...mBase, hero: { ...ma, hp: ma.maxHp * 0.5 } as never })).toBe(true);
    expect(frostKitBotUse('woollyHuddle', { ...mBase, many: true, d: 6 })).toBe(false);
    cast(m, 'ePressed');
    expect(frostKitBotUse('woollyHuddle', mBase)).toBe(false);
    expect(frostKitBotUse('woollyHuddle', { ...mBase, hero: { ...ma, hp: ma.maxHp * 0.5 } as never })).toBe(false);
  });

  it('spots the telegraphed frost wild attacks for dodging', () => {
    const h = makeFrostGame(164, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const out = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };

    const mammoss = dummy(h, 0, -5, 300, 'mammoss');
    mammoss.state = 'telegraph';
    mammoss.attackKind = 'roll';
    mammoss.attackDir = 0;
    mammoss.attackDur = TUNING.enemies.mammoss.rollTime;
    mammoss.attackT = 0.2;
    hero.x = 0;
    hero.z = 0.4;
    expect(frostThreatForEnemy(h.game, mammoss, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(TUNING.enemies.mammoss.rollTime - 0.2 + 5.4 / TUNING.enemies.mammoss.ballSpeed, 3);
    expect(out.dirX).toBeCloseTo(-1, 3);
    expect(out.sub).toBe(1);
    hero.x = 4;
    expect(frostThreatForEnemy(h.game, mammoss, hero, out)).toBe(false);
    hero.x = 0;
    hero.z = 0.4;
    mammoss.state = 'charge';
    mammoss.chargeDist = 3;
    expect(frostThreatForEnemy(h.game, mammoss, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(2.4 / TUNING.enemies.mammoss.ballSpeed, 3);
    expect(out.dirX).toBeCloseTo(-1, 3);

    const hushowl = dummy(h, 5, 0, 300, 'hushowl');
    hushowl.state = 'charge';
    hushowl.attackKind = 'dive';
    hushowl.graceT = 1.0;
    hero.x = 0;
    hero.z = 0;
    expect(frostThreatForEnemy(h.game, hushowl, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(0.95, 3);
    expect(out.dirX).toBeCloseTo(-1, 3);
    expect(out.dirZ).toBeCloseTo(0, 3);
    hushowl.state = 'stunned';
    expect(frostThreatForEnemy(h.game, hushowl, hero, out)).toBe(false);
  });
});

describe('Frostpeak rule integration', () => {
  it('marks enemies through ability hits, freezes on the third mark and launches a sentinel block', () => {
    const world = createStubWorld({ layout: FROST_ISLETS });
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const game = new Game({ world, vfx, audio, stage }, 301, FROST_TEAM.hushowl!, FROST);
    plainStats(game);
    game.placeAtIslet(4);
    const frame = createInputFrame();
    game.frame = frame;
    const rule = game.rule as FrostRule;
    expect(rule).toBeTruthy();
    const hero = game.activeHero();
    hero.x = 67;
    hero.z = 36;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    frame.aimX = 1;
    frame.aimZ = 0;

    const blocks = rule.raiseSentinels(game, 1, 67, 36);
    expect(blocks).toHaveLength(1);
    const block = blocks[0]!;
    step(game, 0.25);

    const dummyEnemy = game.spawnEnemy('fernhop', block.x + 2.2, block.z);
    dummyEnemy.graceT = 0;
    dummyEnemy.state = 'stunned';
    dummyEnemy.stunT = 999;
    dummyEnemy.attackCd = 999;
    dummyEnemy.waverUsed = true;
    dummyEnemy.hp = 500;
    dummyEnemy.maxHp = 500;

    const bx = block.x;
    const bz = block.z;
    hero.x = bx - 2.4;
    hero.z = bz;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    frame.cursorX = bx;
    frame.cursorZ = bz;
    frame.qPressed = true;
    game.stepFixed(FIXED_DT);
    frame.qPressed = false;
    step(game, 0.8);
    expect(hero.x).toBeCloseTo(bx, 1);
    expect(dummyEnemy.frost).toBe(2);
    expect(block.state).toBe('slide');
    expect(block.x).toBeGreaterThan(bx + 0.5);
    expect(dummyEnemy.hp).toBeLessThan(500);
    rule.clearSentinels(game);
    rule.dispose(game);
  });
});

describe('swap, defeat, reset and dispose mid-ability', () => {
  it('ends Glitter Run speed on swap but lets the laid trail fade away', () => {
    const h = makeFrostGame(171, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const victim = dummy(h, 0.8, 0);
    cast(h, 'ePressed');
    h.frame.moveX = 1;
    step(h.game, 0.2);
    h.frame.moveX = 0;
    expect(frostSpeedMul(h.game, hero)).toBeCloseTo(1.35, 5);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    expect(frostSpeedMul(h.game, hero)).toBe(1);
    expect(h.game.frostKits.runs).toHaveLength(0);
    expect(frostSpeedMul(h.game, h.game.activeHero())).toBe(1);
    expect(h.game.frostKits.trails.length).toBeGreaterThan(0);
    expect(frostHuddleActive(h.game, h.game.activeHero())).toBe(false);
    step(h.game, 2.2);
    expect(h.game.frostKits.trails).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    void victim;
  });

  it('refuses swap during Silent Dive, then swaps cleanly after landing', () => {
    const h = makeFrostGame(172, FROST_TEAM.hushowl!);
    resetHero(h);
    const hero = h.game.activeHero();
    h.frame.cursorX = 5;
    h.frame.cursorZ = 0;
    cast(h, 'qPressed');
    step(h.game, 0.2);
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
    expect(h.game.activeIndex).toBe(0);
    expect(hero.leapDur).toBeGreaterThan(0);
    step(h.game, 0.6);
    expect(hero.leapDur).toBe(0);
    expect(hero.y).toBe(0);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
  });

  it('clears Silent Dive on defeat, resetRun and dispose without a delayed strike', () => {
    const h = makeFrostGame(173, FROST_TEAM.hushowl!);
    resetHero(h);
    const hero = h.game.activeHero();
    h.frame.cursorX = 5;
    h.frame.cursorZ = 0;
    const victim = dummy(h, 5, 0);
    cast(h, 'qPressed');
    step(h.game, 0.2);
    expect(hero.leapDur).toBeGreaterThan(0);
    h.game.mode = 'defeat';
    h.game.stepFixed(FIXED_DT);
    expect(hero.leapDur).toBe(0);
    expect(hero.y).toBe(0);
    expect(hero.anim.name).not.toBe('leap');
    step(h.game, 1);
    expect(victim.hp).toBe(300);

    const r = makeFrostGame(174, FROST_TEAM.hushowl!);
    resetHero(r);
    r.frame.cursorX = 5;
    r.frame.cursorZ = 0;
    cast(r, 'qPressed');
    step(r.game, 0.2);
    r.game.resetRun(174);
    expect(r.game.frostKits.hares).toHaveLength(0);
    expect(r.game.frostKits.trails).toHaveLength(0);
    expect(r.game.activeHero().leapDur).toBe(0);
    expect(r.game.activeHero().y).toBe(0);
    expect(r.game.activeHero().cooldowns.q).toBe(0);

    const d = makeFrostGame(175, FROST_TEAM.hushowl!);
    resetHero(d);
    d.frame.cursorX = 5;
    d.frame.cursorZ = 0;
    cast(d, 'qPressed');
    step(d.game, 0.2);
    d.game.dispose();
    expect(d.game.frostKits.hares).toHaveLength(0);
  });

  it('cancels Woolly Huddle on swap and on defeat without healing or shielding anyone else', () => {
    const h = makeFrostGame(176, FROST_TEAM.mammoss!);
    resetHero(h);
    const hero = h.game.activeHero();
    hero.hp = 60;
    h.game.heroes[1]!.hp = 50;
    cast(h, 'ePressed');
    expect(frostHuddleActive(h.game, hero)).toBe(true);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    expect(frostHuddleActive(h.game, hero)).toBe(false);
    expect(h.game.frostKits.huddles).toHaveLength(0);
    expect(hero.hp).toBe(60);
    const next = h.game.activeHero();
    next.invuln = 0;
    next.hp = 70;
    damageHero(h.game, next, 10, 'test');
    expect(next.hp).toBe(60);
    const benchedBefore = hero.hp;
    step(h.game, 3.2);
    expect(hero.hp).toBeCloseTo(benchedBefore + 3.2 * TUNING.benchedRegen, 1);
    expect(hero.hp).toBeLessThan(70);
    expect(h.game.heroes[1]!.hp).toBe(60);
    expect(h.game.heroes[2]!.hp).toBe(h.game.heroes[2]!.maxHp);

    const d = makeFrostGame(177, FROST_TEAM.mammoss!);
    resetHero(d);
    const dHero = d.game.activeHero();
    dHero.hp = 5;
    d.game.heroes[1]!.hp = 40;
    cast(d, 'ePressed');
    dHero.invuln = 0;
    damageHero(d.game, dHero, 100, 'test');
    expect(dHero.down).toBe(true);
    expect(d.game.activeIndex).toBe(1);
    d.game.stepFixed(FIXED_DT);
    expect(d.game.frostKits.huddles).toHaveLength(0);
    step(d.game, 3.2);
    expect(d.game.heroes[1]!.hp).toBeGreaterThanOrEqual(40);
    expect(d.game.heroes[1]!.hp).toBeLessThan(41);
    expect(d.game.enemies.every((e) => e.hp > 0)).toBe(true);
  });

  it('lets Snow Double and Snowball finish as world effects after swapping away', () => {
    const h = makeFrostGame(178, FROST_TEAM.glinthare!);
    resetHero(h);
    const hero = h.game.activeHero();
    const victim = dummy(h, 2.2, 0);
    cast(h, 'qPressed');
    expect(activeHareCount(h.game)).toBe(1);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    expect(activeHareCount(h.game)).toBe(1);
    expect(300 - victim.hp).toBeCloseTo(TUNING.swap.damage, 3);
    step(h.game, 2.6);
    expect(activeHareCount(h.game)).toBe(0);
    expect(300 - victim.hp).toBeCloseTo(20 + TUNING.swap.damage, 3);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    void hero;

    const m = makeFrostGame(179, FROST_TEAM.mammoss!);
    resetHero(m);
    const far = dummy(m, 8.2, 0);
    cast(m, 'qPressed');
    expect(activeRollCount(m.game)).toBe(1);
    press(m, 'swapPressed');
    expect(m.game.activeIndex).toBe(1);
    expect(activeRollCount(m.game)).toBe(1);
    step(m.game, 1.8);
    expect(activeRollCount(m.game)).toBe(0);
    expect(far.hp).toBeLessThan(300);
    expect(far.hp).toBeGreaterThan(240);
    expect(m.game.frostKits.runs).toHaveLength(0);
  });

  it('leaves no effects behind on defeat, resetRun or dispose while several are active', () => {
    const h = makeFrostGame(180, FROST_TEAM.glinthare!);
    resetHero(h);
    const victim = dummy(h, 2.4, 0);
    cast(h, 'qPressed');
    cast(h, 'ePressed');
    expect(activeHareCount(h.game)).toBe(1);
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThan(1);
    h.game.mode = 'defeat';
    h.game.stepFixed(FIXED_DT);
    expect(h.game.frostKits.hares).toHaveLength(0);
    expect(h.game.frostKits.trails).toHaveLength(0);
    expect(h.game.frostKits.runs).toHaveLength(0);
    expect(h.game.frostKits.huddles).toHaveLength(0);
    expect(h.game.frostKits.rolls).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    const hp = victim.hp;
    step(h.game, 1.2);
    expect(victim.hp).toBe(hp);

    const r = makeFrostGame(181, FROST_TEAM.glinthare!);
    resetHero(r);
    const rVictim = dummy(r, 2.4, 0);
    cast(r, 'qPressed');
    cast(r, 'ePressed');
    r.game.resetRun(181);
    expect(r.game.frostKits.hares).toHaveLength(0);
    expect(r.game.frostKits.trails).toHaveLength(0);
    expect(r.game.frostKits.runs).toHaveLength(0);
    expect(r.vfx.stats.activeTelegraphs).toBe(0);
    step(r.game, 1.2);
    expect(rVictim.hp).toBe(300);
    expect(r.game.activeHero().cooldowns.q).toBe(0);
    expect(r.game.activeHero().cooldowns.e).toBe(0);
    cast(r, 'qPressed');
    expect(activeHareCount(r.game)).toBe(1);

    const d = makeFrostGame(182, FROST_TEAM.mammoss!);
    resetHero(d);
    cast(d, 'ePressed');
    cast(d, 'qPressed');
    d.game.dispose();
    expect(d.game.frostKits.hares).toHaveLength(0);
    expect(d.game.frostKits.trails).toHaveLength(0);
    expect(d.game.frostKits.runs).toHaveLength(0);
    expect(d.game.frostKits.huddles).toHaveLength(0);
    expect(d.game.frostKits.rolls).toHaveLength(0);
    expect(d.vfx.stats.activeTelegraphs).toBe(0);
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
      console.error('FROST BALANCE ERROR', seed, err);
    }
    if (summary) {
      finished++;
      if (summary.won) wins++;
    }
    run.dispose();
  }
  return { finished, wins, winRate: finished > 0 ? wins / finished : 0, stuck, runErrors };
}

describe('frost team balance in the meadow (40 bot runs each)', () => {
  const teams: { team: PlayableId[]; startSeed: number }[] = [
    { team: ['cinderKit', 'glinthare', 'rippleDrake'], startSeed: 7400 },
    { team: ['cinderKit', 'cometPup', 'hushowl'], startSeed: 7500 },
    { team: ['mammoss', 'cometPup', 'rippleDrake'], startSeed: 7600 },
  ];
  for (const { team, startSeed } of teams) {
    it(`${team.join(' + ')} wins between 40% and 75%`, async () => {
      const res = await runTeam(team, true, 40, startSeed);
      expect(res.stuck).toBe(0);
      expect(res.runErrors).toBe(0);
      expect(res.finished).toBe(40);
      expect(res.winRate).toBeGreaterThanOrEqual(0.4);
      expect(res.winRate).toBeLessThanOrEqual(0.75);
    }, 180000);
  }
});
