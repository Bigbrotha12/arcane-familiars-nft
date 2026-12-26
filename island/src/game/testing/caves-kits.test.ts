import { describe, expect, it, vi } from 'vitest';
import { makeGame, spawnDummyAt, step, plainStats } from './helpers.ts';
import type { TestHarness } from './helpers.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy, damageHero } from '../combat.ts';
import { FIXED_DT, PLAYABLES } from '../tuning.ts';
import {
  CAVE_KITS,
  activeGeodeCount,
  castTidalShell,
  hasActiveTidalShell,
  isBurrowLocked,
  kitStepPost,
} from '../caves/kits.ts';
import { caveKitBotUse } from '../caves/bot-kits.ts';
import { PLAYABLES as UI_PLAYABLES, type AbilityIcon } from '../../ui/data.ts';
import { icon } from '../../ui/icons.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import { CAVES } from '../stages/caves.ts';
import type { CavesRule } from '../caves/rule.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubStage, StubVfx, StubWorld } from './stubs.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';

function dummy(h: TestHarness, x: number, z: number, hp = 300): EnemyState {
  const e = spawnDummyAt(h, 'fernhop', x, z);
  e.hp = hp;
  e.maxHp = hp;
  e.waverUsed = true;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  return e;
}

function cast(h: TestHarness, key: 'qPressed' | 'ePressed'): void {
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
}

function press(h: TestHarness, key: 'qPressed' | 'ePressed' | 'dodgePressed' | 'swapPressed'): void {
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
}

interface PoolHarness {
  game: Game;
  world: StubWorld;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  frame: InputFrame;
  rule: CavesRule;
}

function makeCaveGame(seed: number, team: readonly PlayableId[]): PoolHarness {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, CAVES);
  plainStats(game);
  game.placeAtIslet(2);
  const frame = {
    autoAim: false,
    facingCone: 0,
    moveX: 0,
    moveZ: 0,
    aimX: 0,
    aimZ: -1,
    cursorX: 0,
    cursorZ: 0,
    attackHeld: false,
    attackPressed: false,
    hold: 'chain' as const,
    dodgePressed: false,
    qPressed: false,
    ePressed: false,
    swapPressed: false,
    pickHero: -1,
    tameHeld: false,
    pausePressed: false,
  };
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, rule: game.rule as CavesRule };
}

describe('cave kits table, texts and icons', () => {
  it('keeps all kit numbers in the table and uses them for definitions', () => {
    expect(CAVE_KITS.shellSpin).toMatchObject({ cooldown: 7, damage: 24, distance: 9 });
    expect(CAVE_KITS.tidalShell).toMatchObject({ cooldown: 13, absorb: 35, duration: 4, puddleCount: 3 });
    expect(CAVE_KITS.burrow).toMatchObject({
      cooldown: 9,
      duration: 0.9,
      damage: 34,
      radius: 2.6,
      speedMul: 1.5,
      vulnDuration: 0.35,
    });
    expect(CAVE_KITS.geode).toMatchObject({
      cooldown: 12,
      duration: 4,
      healPerSec: 4,
      healRadius: 3.2,
      shardCount: 3,
      shardDamage: 9,
      shardInterval: 0.6,
      shatterDamage: 26,
      shatterRadius: 3.2,
    });
    expect(CAVE_KITS.swoop).toMatchObject({
      cooldown: 6,
      distance: 8,
      damage: 20,
      hover: 0.2,
      refund: 2,
      refundHits: 3,
    });
    expect(CAVE_KITS.sonar).toMatchObject({
      cooldown: 11,
      radius: 8,
      expandTime: 0.6,
      damage: 10,
      slow: 0.35,
      slowDuration: 3,
    });
    for (const [hero, q, e] of [
      ['driftshell', 'shellSpin', 'tidalShell'],
      ['geodig', 'burrow', 'geode'],
      ['pingwing', 'swoop', 'sonar'],
    ] as const) {
      const def = PLAYABLES[hero];
      expect(def.qId).toBe(q);
      expect(def.eId).toBe(e);
      expect(ABILITY_DEFS[def.qId].cooldown).toBe(CAVE_KITS[q].cooldown);
      expect(ABILITY_DEFS[def.eId].cooldown).toBe(CAVE_KITS[e].cooldown);
      expect(ABILITY_DEFS[def.qId].icon).toBe(UI_PLAYABLES[hero].q.icon);
      expect(ABILITY_DEFS[def.eId].icon).toBe(UI_PLAYABLES[hero].e.icon);
    }
  });

  it('gives the six abilities their own icons and one-sentence texts', () => {
    const icons: AbilityIcon[] = ['shellSpin', 'tidalShell', 'burrow', 'geode', 'swoop', 'sonar'];
    expect(new Set(icons).size).toBe(6);
    for (const name of icons) {
      const svg = icon(name as never);
      expect(svg).toContain('<svg');
      expect(svg.length).toBeGreaterThan(80);
    }
    for (const hero of ['driftshell', 'geodig', 'pingwing'] as const) {
      const info = UI_PLAYABLES[hero];
      for (const ab of [info.q, info.e]) {
        expect(icons).toContain(ab.icon);
        expect(ab.desc.endsWith('.')).toBe(true);
        expect(ab.desc.split('.').filter((s) => s.trim().length > 0).length).toBe(1);
      }
    }
  });
});

describe('Shell Spin', () => {
  it('dashes, hits each enemy once per leg, and halves damage taken while spinning', () => {
    const h = makeGame(101, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = dummy(h, 4, 0);
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(7, 3);
    expect(hero.dashKind as string).toBe('shellSpin');
    expect(hero.dashT).toBeGreaterThan(0);
    expect(hero.guardT).toBeGreaterThan(0);
    hero.invuln = 0;
    const hp = hero.hp;
    expect(damageHero(h.game, hero, 20, 'test')).toBe('hit');
    expect(hp - hero.hp).toBeCloseTo(10, 3);
    step(h.game, 0.15);
    expect(hp - hero.hp).toBeCloseTo(10, 3);
    expect(300 - e.hp).toBeCloseTo(24, 3);
    expect(e.mark).toBe('water');
    step(h.game, 0.4);
    expect(300 - e.hp).toBeCloseTo(24, 3);
    expect(hero.dashT).toBe(0);
    expect(hero.dashKind).toBeNull();
  });

  it('bounces off the arena edge and hits enemies on the return leg', () => {
    const h = makeGame(102, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 9;
    hero.z = 0;
    const behind = dummy(h, 6, 0);
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    cast(h, 'qPressed');
    step(h.game, 0.5);
    expect(300 - behind.hp).toBeCloseTo(24, 3);
    expect(hero.x).toBeLessThan(9);
    expect(hero.dashT).toBe(0);
  });

  it('reflects off heavy props through resolveMove', () => {
    const h = makeGame(103, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const behind = dummy(h, -4, 0);
    const original = h.world.resolveMove.bind(h.world);
    vi.spyOn(h.world, 'resolveMove').mockImplementation((from, to, radius) => {
      if (from.x <= 3 && to.x > 3) {
        to.x = from.x;
        to.z = from.z;
      }
      return original(from, to, radius);
    });
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    cast(h, 'qPressed');
    step(h.game, 0.55);
    expect(300 - behind.hp).toBeCloseTo(24, 3);
    expect(hero.x).toBeLessThan(0);
  });
});

describe('Tidal Shell', () => {
  it('absorbs 35 damage across the team, then bursts into three puddles and pushes enemies back', () => {
    const h = makeGame(111, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const ally = h.game.heroes[1]!;
    const enemy = dummy(h, 3, 0);
    const soak0 = h.world.soakCount;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(13, 3);
    expect(hasActiveTidalShell(h.game)).toBe(true);
    hero.invuln = 0;
    const hp0 = hero.hp;
    damageHero(h.game, hero, 20, 'test');
    expect(hero.hp).toBe(hp0);
    ally.invuln = 0;
    const allyHp = ally.hp;
    damageHero(h.game, ally, 20, 'test');
    expect(allyHp - ally.hp).toBeCloseTo(5, 3);
    expect(hasActiveTidalShell(h.game)).toBe(false);
    expect(h.world.soakCount - soak0).toBe(3);
    expect(enemy.x).toBeGreaterThan(3.3);
    hero.invuln = 0;
    const before = hero.hp;
    damageHero(h.game, hero, 20, 'test');
    expect(before - hero.hp).toBeCloseTo(20, 3);
  });

  it('expires after four seconds and leaves puddles once', () => {
    const h = makeGame(112, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const soak0 = h.world.soakCount;
    cast(h, 'ePressed');
    step(h.game, 3.8);
    expect(hasActiveTidalShell(h.game)).toBe(true);
    expect(h.world.soakCount - soak0).toBe(0);
    step(h.game, 0.3);
    expect(hasActiveTidalShell(h.game)).toBe(false);
    expect(h.world.soakCount - soak0).toBe(3);
    hero.invuln = 0;
    const hp0 = hero.hp;
    damageHero(h.game, hero, 15, 'test');
    expect(hp0 - hero.hp).toBeCloseTo(15, 3);
  });
});

describe('Burrow', () => {
  it('stays untouchable while steering, erupts early on attack, and electrifies puddles', () => {
    const h = makeGame(121, 0, ['geodig', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const near = dummy(h, 4, 0);
    const far = dummy(h, 9, 0);
    h.world.soak(hero.x, hero.z, 2.5);
    const elec0 = h.world.electrifyCount;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(9, 3);
    expect(hero.leapKind as string).toBe('burrow');
    expect(hero.leapDur).toBeCloseTo(0.9, 3);
    h.frame.moveX = 1;
    h.frame.moveZ = 0;
    step(h.game, 0.2);
    expect(hero.x).toBeGreaterThan(1.7);
    expect(hero.invuln).toBeGreaterThan(0);
    expect(damageHero(h.game, hero, 50, 'test')).toBe('immune');
    h.frame.moveX = 0;
    h.frame.attackPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackPressed = false;
    expect(hero.leapDur).toBe(0);
    expect(hero.leapKind).toBeNull();
    expect(hero.y).toBe(0);
    expect(300 - near.hp).toBeCloseTo(34, 3);
    expect(near.mark).toBe('light');
    expect(far.hp).toBe(300);
    expect(h.world.electrifyCount).toBeGreaterThan(elec0);
    expect(hero.invuln).toBe(0);
    expect(isBurrowLocked(h.game, hero)).toBe(true);
  });

  it('erupts automatically after 0.9 s and keeps a 0.35 s vulnerable window without dodge, swap or Star Guard', () => {
    const h = makeGame(122, 0, ['geodig', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const near = dummy(h, 2.0, 0);
    cast(h, 'qPressed');
    step(h.game, 0.9 + FIXED_DT * 0.5);
    expect(hero.leapDur).toBe(0);
    expect(300 - near.hp).toBeCloseTo(34, 3);
    expect(isBurrowLocked(h.game, hero)).toBe(true);
    expect(hero.invuln).toBe(0);
    hero.dodgeCharges = 2;
    press(h, 'dodgePressed');
    expect(hero.dodgeActive).toBe(false);
    expect(hero.invuln).toBe(0);
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
    expect(h.game.activeIndex).toBe(0);
    const ctx = { frame: h.frame, aimX: 0, aimZ: -1, target: null, auto: false, prefYaw: hero.yaw };
    expect(ABILITY_DEFS.starGuard.cast(h.game, hero, ctx)).toBe(false);
    hero.invuln = 0;
    const before = hero.hp;
    expect(damageHero(h.game, hero, 15, 'test')).toBe('hit');
    expect(before - hero.hp).toBeCloseTo(15, 3);
    step(h.game, 0.4);
    expect(isBurrowLocked(h.game, hero)).toBe(false);
  });
});

describe('Geode', () => {
  it('throws three light shards on hero hits near it, at most every 0.6 s', () => {
    const h = makeGame(131, 0, ['geodig', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const near = dummy(h, 2.6, 0, 2000);
    const far = dummy(h, -4.5, 0, 2000);
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(12, 3);
    expect(activeGeodeCount(h.game)).toBe(1);
    const spawned: number[] = [];
    const originalSpawn = h.game.spawnProjectile.bind(h.game);
    vi.spyOn(h.game, 'spawnProjectile').mockImplementation((params) => {
      if (params.kind === 'shard' && params.source === 'ability') {
        spawned.push(params.damage);
        expect(params.element).toBe('light');
      }
      return originalSpawn(params);
    });
    const hpAfterFirst = near.hp;
    damageEnemy(h.game, near, 5, 'earth', 'test', { heroHit: true });
    h.game.stepFixed(FIXED_DT);
    expect(spawned.length).toBe(3);
    expect(spawned.every((d) => d === 9)).toBe(true);
    damageEnemy(h.game, near, 5, 'earth', 'test', { heroHit: true });
    h.game.stepFixed(FIXED_DT);
    expect(spawned.length).toBe(3);
    damageEnemy(h.game, far, 5, 'earth', 'test', { heroHit: true });
    h.game.stepFixed(FIXED_DT);
    expect(spawned.length).toBe(3);
    step(h.game, 0.7);
    near.x = 2.6;
    near.z = 0;
    near.vx = 0;
    near.vz = 0;
    damageEnemy(h.game, near, 5, 'earth', 'test', { heroHit: true });
    h.game.stepFixed(FIXED_DT);
    expect(spawned.length).toBe(6);
    expect(near.hp).toBeLessThan(hpAfterFirst);
  });

  it('stands where it was planted, heals the familiar beside it and shatters after 4 s for 26 damage in radius 3.2', () => {
    const h = makeGame(132, 0, ['geodig', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.hp = 40;
    cast(h, 'ePressed');
    const near = dummy(h, 2.4, 0);
    const far = dummy(h, 5.8, 0);
    step(h.game, 2);
    expect(hero.hp).toBeCloseTo(48, 0);
    hero.x = -6;
    const away = hero.hp;
    step(h.game, 1.8);
    expect(hero.hp).toBe(away);
    expect(activeGeodeCount(h.game)).toBe(1);
    expect(near.hp).toBe(300);
    step(h.game, 0.4);
    expect(activeGeodeCount(h.game)).toBe(0);
    expect(300 - near.hp).toBeCloseTo(26, 3);
    expect(near.mark).toBe('light');
    expect(far.hp).toBe(300);
  });
});

describe('Swoop', () => {
  it('dashes 8 m through enemies, hovers 0.2 s and refunds 2 s for three hits', () => {
    const h = makeGame(141, 0, ['pingwing', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const a = dummy(h, 2, 0);
    const b = dummy(h, 4, 0);
    const c = dummy(h, 6, 0);
    const off = dummy(h, 4, 3);
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    cast(h, 'qPressed');
    expect(hero.cooldowns.q).toBeCloseTo(6, 3);
    expect(hero.dashKind as string).toBe('swoop');
    step(h.game, FIXED_DT * 10);
    expect(hero.y).toBeGreaterThan(0);
    step(h.game, FIXED_DT * 10);
    expect(hero.cooldowns.q).toBeCloseTo(6 - 20 * FIXED_DT - 2, 2);
    expect(300 - a.hp).toBeCloseTo(20, 3);
    expect(300 - b.hp).toBeCloseTo(20, 3);
    expect(300 - c.hp).toBeCloseTo(20, 3);
    expect(a.mark).toBe('wind');
    expect(off.hp).toBe(300);
    expect(hero.dashT).toBeGreaterThan(0);
    expect(hero.dashKind as string).toBe('swoop');
    step(h.game, 0.21);
    expect(hero.dashT).toBe(0);
    expect(hero.dashKind).toBeNull();
    expect(hero.y).toBe(0);
  });

  it('does not refund with fewer than three hits', () => {
    const h = makeGame(142, 0, ['pingwing', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    dummy(h, 2, 0);
    dummy(h, 4, 0);
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    cast(h, 'qPressed');
    step(h.game, FIXED_DT * 20);
    expect(hero.cooldowns.q).toBeCloseTo(6 - 20 * FIXED_DT, 2);
  });
});

describe('Sonar', () => {
  it('grows to 8 m in 0.6 s, damages and slows once, marks wind, and calls damageCrystalsAt along the way', () => {
    const h = makeGame(151, 0, ['pingwing', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const near = dummy(h, 3, 0);
    const far = dummy(h, 9.5, 0);
    const spy = vi.spyOn(h.game, 'damageCrystalsAt');
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(11, 3);
    step(h.game, 0.2);
    expect(spy).toHaveBeenCalled();
    expect(300 - near.hp).toBeCloseTo(10, 3);
    expect(near.mark).toBe('wind');
    expect(near.slowFactor).toBeCloseTo(0.65, 3);
    expect(near.slowT).toBeGreaterThan(2.5);
    expect(far.hp).toBe(300);
    step(h.game, 0.5);
    expect(300 - near.hp).toBeCloseTo(10, 3);
    step(h.game, 3.2);
    expect(near.slowT).toBeLessThanOrEqual(0);
    expect(near.slowFactor).toBe(1);
    expect(spy.mock.calls.length).toBeGreaterThan(5);
    spy.mockRestore();
  });
});

describe('cave kit bot triggers', () => {
  it('uses each ability in its intended range and skips when no target or already covered', () => {
    const h = makeGame(161, 0, ['driftshell', 'geodig', 'pingwing']);
    const hero = h.game.activeHero();
    const target = dummy(h, 4, 0);
    const base = { game: h.game, hero, target, d: 4, bossThreat: false, many: false };
    expect(caveKitBotUse('shellSpin', base)).toBe(true);
    expect(caveKitBotUse('shellSpin', { ...base, d: 0.2 })).toBe(false);
    expect(caveKitBotUse('shellSpin', { ...base, d: 9.5 })).toBe(false);
    expect(caveKitBotUse('tidalShell', base)).toBe(false);
    expect(caveKitBotUse('tidalShell', { ...base, bossThreat: true })).toBe(false);
    expect(caveKitBotUse('tidalShell', { ...base, many: true })).toBe(false);
    const hp = hero.hp;
    hero.hp = hero.maxHp * 0.3;
    expect(caveKitBotUse('tidalShell', { ...base, many: true })).toBe(true);
    hero.hp = hp;
    expect(caveKitBotUse('burrow', base)).toBe(true);
    expect(caveKitBotUse('burrow', { ...base, d: 0.2 })).toBe(false);
    expect(caveKitBotUse('geode', base)).toBe(false);
    expect(caveKitBotUse('geode', { ...base, many: true })).toBe(false);
    expect(caveKitBotUse('geode', { ...base, d: 2.5, many: true })).toBe(true);
    expect(caveKitBotUse('geode', { ...base, d: 2.5, many: true, target: { ...target, isBoss: true } as never })).toBe(
      false
    );
    expect(caveKitBotUse('swoop', base)).toBe(true);
    expect(caveKitBotUse('sonar', base)).toBe(true);
    expect(caveKitBotUse('sonar', { ...base, target: null })).toBe(false);
  });
});

describe('Tidal Shell hooks', () => {
  it('absorbs full hits without a hurt reaction, chains several hits, and lets overflow through', () => {
    const h = makeGame(171, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const ally = h.game.heroes[1]!;
    hero.invuln = 0;
    ally.invuln = 0;
    const soak0 = h.world.soakCount;
    cast(h, 'ePressed');
    expect(hasActiveTidalShell(h.game)).toBe(true);
    const hp = hero.hp;
    const hurt0 = h.game.stats.hurtCount;
    const flash0 = hero.flashSeq;
    hero.anim.name = null;
    expect(damageHero(h.game, hero, 10, 'pounce')).toBe('hit');
    expect(hero.hp).toBe(hp);
    expect(hero.invuln).toBe(0);
    expect(hero.hurtTimer).toBe(0);
    expect(hero.anim.name).toBeNull();
    expect(hero.flashSeq).toBe(flash0);
    expect(h.game.stats.hurtCount).toBe(hurt0);
    ally.invuln = 0;
    const allyHp = ally.hp;
    damageHero(h.game, ally, 12, 'projectile');
    expect(ally.hp).toBe(allyHp);
    hero.invuln = 0;
    damageHero(h.game, hero, 8, 'charge');
    expect(hero.hp).toBe(hp);
    expect(hasActiveTidalShell(h.game)).toBe(true);
    expect(hero.invuln).toBe(0);
    hero.invuln = 0;
    const before = hero.hp;
    expect(damageHero(h.game, hero, 11, 'stomp')).toBe('hit');
    expect(before - hero.hp).toBeCloseTo(6, 3);
    expect(hero.invuln).toBeGreaterThan(0);
    expect(hero.hurtTimer).toBeGreaterThan(0);
    expect(hero.anim.name).toBe('hurt');
    expect(h.game.stats.hurtCount).toBe(hurt0 + 1);
    expect(hasActiveTidalShell(h.game)).toBe(false);
    expect(h.world.soakCount - soak0).toBe(3);
    hero.invuln = 0;
    const after = hero.hp;
    damageHero(h.game, hero, 10, 'test');
    expect(after - hero.hp).toBeCloseTo(10, 3);
  });

  it('stacks two bubbles and drains the first before the second', () => {
    const h = makeGame(172, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.invuln = 0;
    const soak0 = h.world.soakCount;
    expect(castTidalShell(h.game, hero)).toBe(true);
    expect(castTidalShell(h.game, hero)).toBe(true);
    expect(h.game.kits.tidal).toHaveLength(2);
    const hp = hero.hp;
    hero.invuln = 0;
    damageHero(h.game, hero, 20, 'test');
    expect(hero.hp).toBe(hp);
    expect(h.world.soakCount - soak0).toBe(0);
    expect(h.game.kits.tidal).toHaveLength(2);
    expect(h.game.kits.tidal[0]!.remaining).toBeCloseTo(15, 3);
    expect(h.game.kits.tidal[1]!.remaining).toBeCloseTo(35, 3);
    hero.invuln = 0;
    damageHero(h.game, hero, 20, 'test');
    expect(hero.hp).toBe(hp);
    expect(h.world.soakCount - soak0).toBe(3);
    expect(h.game.kits.tidal).toHaveLength(1);
    expect(h.game.kits.tidal[0]!.remaining).toBeCloseTo(30, 3);
    expect(hasActiveTidalShell(h.game)).toBe(true);
    hero.invuln = 0;
    damageHero(h.game, hero, 30, 'test');
    expect(hero.hp).toBe(hp);
    expect(h.game.kits.tidal).toHaveLength(0);
    expect(hasActiveTidalShell(h.game)).toBe(false);
    expect(h.world.soakCount - soak0).toBe(6);
  });

  it('does not absorb the HP willingly given at the Glowing Pool', () => {
    const h = makeCaveGame(173, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    h.rule.onArenaCleared(h.game, 2);
    const curio = h.rule.curio;
    expect(curio.kind).toBe('pool');
    for (const x of h.game.heroes) x.hp = x.maxHp;
    const expected = h.game.heroes.map((x) => x.maxHp - 20);
    expect(castTidalShell(h.game, hero)).toBe(true);
    hero.x = curio.x;
    hero.z = curio.z;
    for (let i = 0; i < 240 && !curio.used; i++) h.rule.curioInteraction(h.game, hero, true, FIXED_DT);
    expect(curio.used).toBe(true);
    for (let i = 0; i < h.game.heroes.length; i++) {
      expect(h.game.heroes[i]!.hp).toBeCloseTo(expected[i]!, 3);
    }
    expect(hasActiveTidalShell(h.game)).toBe(true);
    hero.invuln = 0;
    const before = hero.hp;
    damageHero(h.game, hero, 10, 'test');
    expect(hero.hp).toBe(before);
  });

  it('keeps protecting the team after a hero swap and the bubble visual follows the active hero', () => {
    const h = makeGame(174, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero0 = h.game.activeHero();
    hero0.x = 0;
    hero0.z = 0;
    hero0.invuln = 0;
    cast(h, 'ePressed');
    expect(hasActiveTidalShell(h.game)).toBe(true);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    const hero1 = h.game.activeHero();
    hero1.invuln = 0;
    hero1.x = 4;
    hero1.z = 3;
    h.game.stepFixed(FIXED_DT);
    const hpBefore = hero1.hp;
    damageHero(h.game, hero1, 20, 'test');
    expect(hero1.hp).toBe(hpBefore);
    const visual = h.game.kits.visuals.find((v) => v.kind === 'tidalShell');
    expect(visual).toBeDefined();
    expect(visual!.x).toBeCloseTo(hero1.x, 5);
    expect(visual!.z).toBeCloseTo(hero1.z, 5);
    expect(hasActiveTidalShell(h.game)).toBe(true);
  });

  it('ends by time and then stops absorbing', () => {
    const h = makeGame(175, 0, ['driftshell', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.invuln = 0;
    cast(h, 'ePressed');
    step(h.game, 3.9);
    expect(hasActiveTidalShell(h.game)).toBe(true);
    expect(h.game.kits.visuals.some((v) => v.kind === 'tidalShell')).toBe(true);
    step(h.game, 0.2);
    expect(hasActiveTidalShell(h.game)).toBe(false);
    expect(h.game.kits.visuals.some((v) => v.kind === 'tidalShell')).toBe(false);
    hero.invuln = 0;
    const before = hero.hp;
    damageHero(h.game, hero, 9, 'test');
    expect(before - hero.hp).toBeCloseTo(9, 3);
  });
});

describe('kit lifecycle and visuals', () => {
  it('publishes a read-only visual list covering geodes, bubbles and burrow mounds', () => {
    registerCaveFamiliars();
    const h = makeGame(181, 0, ['geodig', 'driftshell', 'pingwing']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    h.frame.cursorX = 5;
    h.frame.cursorZ = 0;
    cast(h, 'ePressed');
    cast(h, 'qPressed');
    const tideHero = h.game.heroes[1]!;
    castTidalShell(h.game, tideHero);
    step(h.game, 0.1);
    const kinds = h.game.kits.visuals.map((v) => v.kind);
    expect(kinds).toContain('geode');
    expect(kinds).toContain('tidalShell');
    expect(kinds).toContain('burrowHero');
    const geode = h.game.kits.visuals.find((v) => v.kind === 'geode')!;
    expect(geode.remaining).toBeGreaterThan(0);
    expect(geode.remaining).toBeLessThanOrEqual(1);
    expect(geode.x).toBeCloseTo(0, 3);
    const tide = h.game.kits.visuals.find((v) => v.kind === 'tidalShell')!;
    expect(tide.strength).toBe(1);
    expect(tide.remaining).toBeGreaterThan(0);
    expect(tide.remaining).toBeLessThanOrEqual(1);
    const mound = h.game.kits.visuals.find((v) => v.kind === 'burrowHero')!;
    expect(mound.strength).toBe(1.0);
    expect(mound.x).toBeCloseTo(hero.x, 5);
    expect(mound.remaining).toBeGreaterThan(0);
    const enemy = dummy(h, 4, 3);
    enemy.wild = 'geodig' as never;
    enemy.state = 'charge';
    enemy.attackKind = 'burrow';
    enemy.attackDur = 1;
    enemy.attackT = 0.25;
    kitStepPost(h.game, 0);
    const enemyMound = h.game.kits.visuals.find((v) => v.kind === 'burrowEnemy')!;
    expect(enemyMound).toBeDefined();
    expect(enemyMound.x).toBeCloseTo(enemy.x, 5);
    expect(enemyMound.strength).toBe(1.05);
    expect(enemyMound.remaining).toBeCloseTo(0.75, 5);
  });

  it('restarts cleanly in the middle of a tidal shell, geode, sonar, burrow, swoop and shell spin', () => {
    const tidal = makeGame(182, 0, ['driftshell', 'cometPup', 'fernhop']);
    tidal.game.activeHero().x = 0;
    cast(tidal, 'ePressed');
    expect(hasActiveTidalShell(tidal.game)).toBe(true);
    const destroyedTidal = tidal.vfx.stats.destroyedTelegraphs;
    tidal.game.resetRun(182);
    expect(hasActiveTidalShell(tidal.game)).toBe(false);
    expect(tidal.game.kits.tidal).toHaveLength(0);
    expect(tidal.game.kits.visuals).toHaveLength(0);
    expect(tidal.vfx.stats.destroyedTelegraphs).toBeGreaterThan(destroyedTidal);
    step(tidal.game, 4.2);
    expect(tidal.world.soakCount).toBe(0);

    const geode = makeGame(183, 0, ['geodig', 'cometPup', 'fernhop']);
    geode.game.activeHero().x = 0;
    geode.frame.cursorX = 4;
    geode.frame.cursorZ = 0;
    cast(geode, 'ePressed');
    expect(activeGeodeCount(geode.game)).toBe(1);
    const destroyedGeode = geode.vfx.stats.destroyedTelegraphs;
    geode.game.resetRun(183);
    expect(activeGeodeCount(geode.game)).toBe(0);
    expect(geode.game.kits.geodes).toHaveLength(0);
    expect(geode.game.kits.visuals).toHaveLength(0);
    expect(geode.vfx.stats.destroyedTelegraphs).toBeGreaterThan(destroyedGeode);
    const near = dummy(geode, 4, 0);
    step(geode.game, 8.4);
    expect(near.hp).toBe(300);

    const sonar = makeGame(184, 0, ['pingwing', 'cometPup', 'fernhop']);
    sonar.game.activeHero().x = 0;
    cast(sonar, 'ePressed');
    expect(sonar.game.kits.sonars).toHaveLength(1);
    sonar.game.resetRun(184);
    expect(sonar.game.kits.sonars).toHaveLength(0);
    expect(sonar.game.kits.visuals).toHaveLength(0);
    const nearSonar = dummy(sonar, 3, 0);
    step(sonar.game, 0.7);
    expect(nearSonar.hp).toBe(300);

    const burrow = makeGame(185, 0, ['geodig', 'cometPup', 'fernhop']);
    const bh = burrow.game.activeHero();
    bh.x = 0;
    bh.z = 0;
    cast(burrow, 'qPressed');
    step(burrow.game, 0.3);
    expect(bh.leapKind).toBe('burrow');
    expect(burrow.game.kits.visuals.some((v) => v.kind === 'burrowHero')).toBe(true);
    burrow.game.resetRun(185);
    expect(burrow.game.kits.visuals).toHaveLength(0);
    expect(burrow.game.kits.vulnLocks.every((v) => v === 0)).toBe(true);
    const nearBurrow = dummy(burrow, 2, 0);
    step(burrow.game, 1.1);
    expect(burrow.game.mode).toBe('playing');
    expect(nearBurrow.hp).toBe(300);

    const lock = makeGame(186, 0, ['geodig', 'cometPup', 'fernhop']);
    const lh = lock.game.activeHero();
    lh.x = 0;
    lh.z = 0;
    cast(lock, 'qPressed');
    step(lock.game, 0.95);
    expect(isBurrowLocked(lock.game, lh)).toBe(true);
    lock.game.resetRun(186);
    expect(isBurrowLocked(lock.game, lh)).toBe(false);
    expect(lock.game.kits.vulnLocks.every((v) => v === 0)).toBe(true);

    const swoop = makeGame(187, 0, ['pingwing', 'cometPup', 'fernhop']);
    const sh = swoop.game.activeHero();
    sh.x = 0;
    sh.z = 0;
    swoop.frame.aimX = 1;
    swoop.frame.aimZ = 0;
    cast(swoop, 'qPressed');
    step(swoop.game, 0.1);
    expect(sh.dashKind).toBe('swoop');
    swoop.game.resetRun(187);
    expect(swoop.game.kits.swoopPhase.every((v) => v === 0)).toBe(true);
    expect(swoop.game.kits.swoopTravelLeft.every((v) => v === 0)).toBe(true);
    const sh2 = swoop.game.activeHero();
    sh2.x = 0;
    sh2.z = 0;
    swoop.frame.aimX = 1;
    swoop.frame.aimZ = 0;
    cast(swoop, 'qPressed');
    expect(sh2.dashKind).toBe('swoop');
    expect(sh2.dashT).toBeGreaterThan(0);

    const spin = makeGame(188, 0, ['driftshell', 'cometPup', 'fernhop']);
    const ph = spin.game.activeHero();
    ph.x = 0;
    ph.z = 0;
    spin.frame.aimX = 1;
    spin.frame.aimZ = 0;
    cast(spin, 'qPressed');
    expect(ph.dashKind).toBe('shellSpin');
    spin.game.resetRun(188);
    expect(spin.game.kits.visuals).toHaveLength(0);
    const ph2 = spin.game.activeHero();
    expect(ph2.dashKind).toBeNull();
    expect(ph2.dashT).toBe(0);
  });
});
