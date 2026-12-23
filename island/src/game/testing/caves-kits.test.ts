import { describe, expect, it, vi } from 'vitest';
import { makeGame, spawnDummyAt, step } from './helpers.ts';
import type { TestHarness } from './helpers.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy, damageHero } from '../combat.ts';
import { FIXED_DT, PLAYABLES } from '../tuning.ts';
import { CAVE_KITS, activeGeodeCount, hasActiveTidalShell, isBurrowLocked } from '../caves/kits.ts';
import { caveKitBotUse } from '../caves/bot-kits.ts';
import { PLAYABLES as UI_PLAYABLES, type AbilityIcon } from '../../ui/data.ts';
import { icon } from '../../ui/icons.ts';
import type { EnemyState } from '../entities.ts';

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
      duration: 8,
      shardCount: 3,
      shardDamage: 9,
      shardInterval: 0.6,
      shatterDamage: 20,
      shatterRadius: 2.8,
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
    h.world.resolveMove = (from, to, radius) => {
      if (from.x <= 3 && to.x > 3) {
        to.x = from.x;
        to.z = from.z;
      }
      return original(from, to, radius);
    };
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
    const near = dummy(h, 6.1, 0, 2000);
    const far = dummy(h, -0.5, 0, 2000);
    h.frame.cursorX = 4;
    h.frame.cursorZ = 0;
    cast(h, 'ePressed');
    expect(hero.cooldowns.e).toBeCloseTo(12, 3);
    expect(activeGeodeCount(h.game)).toBe(1);
    const spawned: number[] = [];
    const originalSpawn = h.game.spawnProjectile.bind(h.game);
    h.game.spawnProjectile = (params) => {
      if (params.kind === 'shard' && params.source === 'ability') {
        spawned.push(params.damage);
        expect(params.element).toBe('light');
      }
      return originalSpawn(params);
    };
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
    near.x = 6.1;
    near.z = 0;
    near.vx = 0;
    near.vz = 0;
    damageEnemy(h.game, near, 5, 'earth', 'test', { heroHit: true });
    h.game.stepFixed(FIXED_DT);
    expect(spawned.length).toBe(6);
    expect(near.hp).toBeLessThan(hpAfterFirst);
  });

  it('shatters after 8 s for 20 damage in radius 2.8', () => {
    const h = makeGame(132, 0, ['geodig', 'cometPup', 'fernhop']);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    h.frame.cursorX = 4;
    h.frame.cursorZ = 0;
    cast(h, 'ePressed');
    const near = dummy(h, 5.2, 0);
    const far = dummy(h, 8.8, 0);
    step(h.game, 7.8);
    expect(activeGeodeCount(h.game)).toBe(1);
    expect(near.hp).toBe(300);
    step(h.game, 0.4);
    expect(activeGeodeCount(h.game)).toBe(0);
    expect(300 - near.hp).toBeCloseTo(20, 3);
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
    expect(caveKitBotUse('geode', { ...base, many: true })).toBe(true);
    expect(caveKitBotUse('geode', { ...base, many: true, target: { ...target, isBoss: true } as never })).toBe(false);
    expect(caveKitBotUse('swoop', base)).toBe(true);
    expect(caveKitBotUse('sonar', base)).toBe(true);
    expect(caveKitBotUse('sonar', { ...base, target: null })).toBe(false);
  });
});
