import { describe, expect, it } from 'vitest';
import type { WildId } from '../../core/contracts.ts';
import { createBot, botThink } from '../bot.ts';
import type { BotState } from '../bot.ts';
import type { EnemyState } from '../entities.ts';
import { damageEnemy } from '../combat.ts';
import { forestPlan, forestWildThreat, moonthiefThreat } from '../forest/bot-forest.ts';
import { forestHazards } from '../forest/enemies.ts';
import { moonthiefAimBias, moonthiefTimers } from '../forest/moonthief.ts';
import type { MoonthiefBoss } from '../forest/moonthief.ts';
import { onAmbush } from '../forest/shared.ts';
import type { ForestRuleLike } from '../forest/shared.ts';
import { MOONTHIEF_TUNING as M } from '../forest/tuning-enemies.ts';
import { FIXED_DT } from '../tuning.ts';
import { dist } from '../util.ts';
import { dummy, hideIn, makeForest, moveHero, old, run } from './forest-rule-harness.ts';
import type { ForestHarness } from './forest-rule-harness.ts';

const THREAT = { time: 0, dirX: 0, dirZ: 0, sub: 0 };

/** Lets the bot play for some seconds or until something has happened; returns how long it took. */
function play(h: ForestHarness, bot: BotState, seconds: number, until?: () => boolean): number {
  for (let t = 0; t < seconds; t += FIXED_DT) {
    botThink(h.game, bot, h.frame, FIXED_DT);
    h.game.stepFixed(FIXED_DT);
    if (until?.()) return t;
  }
  return seconds;
}

/** Only claws: no ability, swap or dodge that would open another shade or carry the hero off. */
function clawsOnly(h: ForestHarness): void {
  for (const hero of h.game.heroes) Object.assign(hero.cooldowns, { q: 1e6, e: 1e6, swap: 1e6 });
}

function awake(h: ForestHarness, wild: WildId, x: number, z: number): EnemyState {
  const e = h.game.spawnEnemy(wild, x, z);
  e.graceT = 0;
  e.state = 'idle';
  e.attackCd = 0;
  return e;
}

function fight(seed = 7): { h: ForestHarness; boss: MoonthiefBoss; timers: { searchT: number; diveT: number } } {
  const h = makeForest(4, undefined, seed);
  h.game.director.startBoss(h.game);
  for (const hero of h.game.heroes) hero.hp = hero.maxHp = 1e6;
  run(h, M.introTime + 0.1);
  const boss = h.game.boss as MoonthiefBoss;
  const timers = moonthiefTimers(boss)!;
  boss.attackCd = 1e6;
  Object.assign(timers, { searchT: 1e6, diveT: 1e6 });
  return { h, boss, timers };
}

function startSearch(f: ReturnType<typeof fight>): void {
  moveHero(f.h, f.boss.x, f.boss.z + 6);
  f.timers.searchT = 0;
  for (let i = 0; i < 600 && f.boss.search.state === 'none'; i++) f.h.game.stepFixed(FIXED_DT);
  expect(f.boss.search.state).toBe('lift');
}

describe('the bot in the forest', () => {
  it('hides at the start door, so that it opens long before twelve seconds', () => {
    for (const seed of [1, 2, 3]) {
      const h = makeForest(0);
      const t = play(h, createBot(seed, true), 12, () => h.rule.door.state === 'open');
      expect(h.rule.door.state).toBe('open');
      expect(t).toBeLessThan(6);
    }
  });

  it('uses about two thirds of the shades beside it, mostly waits for the eyes, and strikes out of them', () => {
    let entered = 0;
    let ambushes = 0;
    let full = 0;
    const tries = 120;
    for (let seed = 1; seed <= tries; seed++) {
      const h = makeForest(1);
      const s = old(h);
      const way = Math.atan2(h.game.arenaCenterX - s.x, h.game.arenaCenterZ - s.z);
      moveHero(h, s.x + Math.sin(way) * 3.5, s.z + Math.cos(way) * 3.5);
      const e = dummy(h, s.x + Math.sin(way) * 3.6, s.z + Math.cos(way) * 3.6, 1e6);
      clawsOnly(h);
      onAmbush(h.game, (_g, _e, charge) => {
        ambushes++;
        if (charge >= 1) full++;
      });
      let hid = false;
      play(h, createBot(seed, true), 4.5, () => {
        const { state, x, z } = h.rule.hide;
        if (!hid && state === 'hidden') {
          hid = true;
          // It comes sniffing around the spot, as they do.
          e.x = x + Math.sin(way) * 2.3;
          e.z = z + Math.cos(way) * 2.3;
        }
        return hid && h.rule.hide.state === 'lockout';
      });
      if (hid) entered++;
    }
    expect(entered / tries).toBeGreaterThan(0.5);
    expect(entered / tries).toBeLessThan(0.85);
    expect(ambushes).toBeGreaterThanOrEqual(entered * 0.9);
    expect(full / ambushes).toBeGreaterThan(0.7);
    expect(full).toBeLessThan(ambushes);
  });

  it('does not walk into a shade under a warning', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const h = makeForest(1);
      const s = old(h);
      moveHero(h, s.x + 3.5, s.z);
      dummy(h, s.x + 5, s.z, 1e6);
      clawsOnly(h);
      const bot = createBot(seed, true);
      for (let t = 0; t < 3; t += FIXED_DT) {
        if (h.rule.briars.every((b) => b.state !== 'warn')) {
          h.rule.burstBriars(h.game, s.x, s.z, 1.5, { warn: 1, heroDamage: 0, enemyDamage: 0, root: 0 });
        }
        botThink(h.game, bot, h.frame, FIXED_DT);
        expect(forestPlan.kind).toBe('none');
        h.game.stepFixed(FIXED_DT);
      }
    }
  });

  it('walks out of moon dust and off lying briars', () => {
    const h = makeForest(1);
    const x = h.game.arenaCenterX;
    const z = h.game.arenaCenterZ;
    moveHero(h, x, z + 0.4);
    dummy(h, x + 1.5, z, 1e6);
    const luna = awake(h, 'lunadust', x + 9, z);
    luna.attackCd = 1e6;
    const hz = forestHazards(h.game);
    (hz.dust as unknown[]).push({ active: true, x, z, radius: 2.2, t: 0, dur: 30 });
    const hero = h.game.activeHero();
    const out = play(h, createBot(5, true), 2, () => dist(hero.x, hero.z, x, z) > 2.2);
    expect(out).toBeLessThan(1.2);
  });

  it('sees the lines and circles of the wild ones, and the way out of them', () => {
    const h = makeForest(1);
    const { game } = h;
    const hero = game.activeHero();
    const x = game.arenaCenterX;
    const z = game.arenaCenterZ;
    for (const [wild, kind] of [
      ['duskpaw', 'pounce'],
      ['briarfang', 'briars'],
      ['lunadust', 'dust'],
    ] as const) {
      moveHero(h, x, z);
      const e = awake(h, wild, x + 4, z);
      let seen = false;
      for (let i = 0; i < 240 && !seen; i++) {
        moveHero(h, x, z);
        hero.hp = hero.maxHp;
        game.stepFixed(FIXED_DT);
        seen = e.state === 'telegraph' && e.attackKind === kind && forestWildThreat(e, hero, THREAT);
      }
      expect(seen).toBe(true);
      expect(THREAT.time).toBeGreaterThan(0.3);
      const away = { x: hero.x + THREAT.dirX * 2.9, z: hero.z + THREAT.dirZ * 2.9, radius: hero.radius };
      expect(`${wild} ${forestWildThreat(e, away, THREAT)}`).toBe(`${wild} false`);
      damageEnemy(game, e, 1e6, null, 'melee');
      if (game.enemies.includes(e)) game.enemies.splice(game.enemies.indexOf(e), 1);
    }
  });

  it('hides from the search and knocks the moon down in some fights, not in all', () => {
    let hidden = 0;
    let falls = 0;
    const tries = 40;
    for (let seed = 1; seed <= tries; seed++) {
      const f = fight(seed);
      startSearch(f);
      let hid = false;
      play(f.h, createBot(seed, true), 8, () => {
        hid ||= f.h.rule.hide.state === 'hidden';
        return f.boss.search.state === 'none';
      });
      if (hid) hidden++;
      if (f.boss.state === 'stunned') falls++;
    }
    expect(hidden / tries).toBeGreaterThan(0.5);
    expect(falls / tries).toBeGreaterThan(0.1);
    expect(falls / tries).toBeLessThan(0.7);
  }, 20000);

  it('sees his claws and his line, and nothing when he only walks', () => {
    const f = fight();
    const hero = f.h.game.activeHero();
    expect(moonthiefThreat(f.boss, hero, THREAT)).toBe(false);
    const kinds = new Set<string>();
    for (let i = 0; i < 1800 && kinds.size < 2; i++) {
      moveHero(f.h, f.boss.x, f.boss.z + 4.5);
      if (f.boss.state === 'idle') f.boss.attackCd = 0;
      f.h.game.stepFixed(FIXED_DT);
      if (f.boss.state !== 'telegraph' || f.boss.attackKind === 'wisps') continue;
      expect(moonthiefThreat(f.boss, hero, THREAT)).toBe(true);
      kinds.add(f.boss.attackKind!);
    }
    expect([...kinds].sort()).toEqual(['briarLine', 'swipe']);
  });
});

describe('the ambush that is meant for the Moonthief', () => {
  /** The hero hides in a search shade, full, with a Duskpaw between them and him. */
  function besideHim(): ReturnType<typeof fight> & { paw: EnemyState } {
    const f = fight();
    startSearch(f);
    const { game } = f.h;
    const rule = f.h.rule as ForestRuleLike;
    const s = rule.shades.find((q) => q.kind === 'search' && q.state === 'open')!;
    hideIn(f.h, s, 1.1);
    expect(rule.hide.charge).toBe(1);
    const l = dist(f.boss.x, f.boss.z, s.x, s.z);
    const ux = (f.boss.x - s.x) / l;
    const uz = (f.boss.z - s.z) / l;
    moveHero(f.h, s.x + ux * 1.7, s.z + uz * 1.7);
    f.boss.x = s.x + ux * 5;
    f.boss.z = s.z + uz * 5;
    const paw = dummy(f.h, s.x + ux * 2.9 + uz * 0.5, s.z + uz * 2.9 - ux * 0.5, 1e6, 'duskpaw');
    expect(game.enemies).toContain(paw);
    return { ...f, paw };
  }

  it('auto-aim goes for him while he searches, also without his shadow', () => {
    const f = besideHim();
    expect(f.boss.shadow.alive).toBe(false);
    expect(moonthiefAimBias(f.h.game, f.boss)).toBeLessThan(-5);
    expect(moonthiefAimBias(f.h.game, f.paw)).toBe(0);
    f.h.game.stepFixed(FIXED_DT);
    expect(f.h.game.activeHero().targetId).toBe(f.boss.id);
  });

  it('is his when one swing touches him and a Duskpaw, whoever was aimed at', () => {
    const f = besideHim();
    const { game, rule } = f.h;
    const hero = game.activeHero();
    let prey: EnemyState | null = null;
    onAmbush(game, (_g, e) => (prey = e));
    hero.targetId = f.paw.id;
    const castId = 990001;
    rule.onHeroCast!(game, hero, castId, 'attack');
    const hit = { heroHit: true, heavy: false, ability: false, dirX: 0, dirZ: 1, castId };
    rule.onHeroHit!(game, f.boss, hit, false);
    rule.onHeroHit!(game, f.paw, hit, false);
    game.stepFixed(FIXED_DT);
    expect(prey).toBe(f.boss);
    expect(f.boss.state).toBe('stunned');
  });

  it('is the Duskpaw’s as before when he does not search', () => {
    const f = besideHim();
    const { game, rule } = f.h;
    f.boss.search.state = 'none';
    let prey: EnemyState | null = null;
    onAmbush(game, (_g, e) => (prey = e));
    const hero = game.activeHero();
    hero.targetId = f.paw.id;
    rule.onHeroCast!(game, hero, 990002, 'attack');
    const hit = { heroHit: true, heavy: false, ability: false, dirX: 0, dirZ: 1, castId: 990002 };
    rule.onHeroHit!(game, f.boss, hit, false);
    rule.onHeroHit!(game, f.paw, hit, false);
    game.stepFixed(FIXED_DT);
    expect(prey).toBe(f.paw);
  });
});

describe('the time between two searches', () => {
  it('is hardly longer than 16 s, also when the hero keeps running away', () => {
    const f = fight();
    const { game } = f.h;
    f.timers.searchT = M.search.interval;
    f.boss.attackCd = 0;
    let last = -1;
    let was = 'none';
    let longest = 0;
    let searches = 0;
    for (let i = 0; i < 100 / FIXED_DT; i++) {
      const a = Math.atan2(game.activeHero().x - f.boss.x, game.activeHero().z - f.boss.z);
      f.h.frame.moveX = Math.sin(a + 0.9);
      f.h.frame.moveZ = Math.cos(a + 0.9);
      game.stepFixed(FIXED_DT);
      if (f.boss.search.state === 'lift' && was !== 'lift') {
        if (last >= 0) longest = Math.max(longest, game.time - last);
        last = game.time;
        searches++;
      }
      was = f.boss.search.state;
    }
    expect(searches).toBeGreaterThanOrEqual(5);
    // The walk of 2.5 s, and an attack or a chase that may still have to end.
    expect(longest).toBeLessThan(M.search.interval + 2.5 + 2.5);
  });
});

it('keeps the density of ember: enemies per arena, and six alive at most', async () => {
  const { FOREST } = await import('../stages/forest.ts');
  const ember = [38, 35, 43];
  for (const islet of [1, 2, 3] as const) {
    const waves = FOREST.arenas[islet].waves;
    const sizes = waves.map((w) => w.entries.reduce((n, e) => n + e.count, 0));
    const total = sizes.reduce((a, b) => a + b, 0);
    expect(Math.abs(total / ember[islet - 1]! - 1)).toBeLessThanOrEqual(0.15);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(6);
    if (islet < 3) expect(waves.some((w) => w.entries.some((e) => e.elite))).toBe(false);
  }
  for (const v of [
    M.swipe.damage,
    M.briarLine.damage,
    M.sink.damage,
    M.wisps.damage,
    M.search.caughtDamage,
    M.duskpaws.pounceDamage,
  ]) {
    expect(v).toBeLessThanOrEqual(26);
  }
  for (const a of [M.swipe, M.briarLine, M.wisps, M.sink]) expect(a.recovery).toBeGreaterThanOrEqual(0.4);
  expect(M.attackCooldown).toBeGreaterThanOrEqual(0.5);
  expect(M.attackCooldown * M.phase3GapFactor).toBeGreaterThanOrEqual(0.4);
  expect(M.swipe.radius).toBeLessThanOrEqual(6.2);
  expect(M.swipe.angle).toBeLessThanOrEqual((140 * Math.PI) / 180);
  expect(M.briarLine.width).toBeLessThanOrEqual(2.2);
  expect(M.sink.interval).toBeGreaterThanOrEqual(8);
  expect(M.duskpaws.again).toBeGreaterThanOrEqual(20);
  expect(M.hp).toBeGreaterThanOrEqual(6500);
  expect(M.hp).toBeLessThanOrEqual(8000);
});

describe('the curios', () => {
  it('takes the jar always, and the well when somebody is hurt', () => {
    for (const [islet, hurt, taken] of [
      [1, false, true],
      [2, true, true],
      [2, false, false],
    ] as const) {
      const h = makeForest(islet);
      h.game.director.state = 'cleared';
      h.rule.onArenaCleared!(h.game, islet);
      if (hurt) h.game.heroes[2]!.hp *= 0.6;
      expect(h.rule.curio.kind).toBe(islet === 1 ? 'fireflyJar' : 'moonWell');
      play(h, createBot(3, true), 6, () => h.rule.curio.used);
      expect(h.rule.curio.used).toBe(taken);
    }
  });
});
