import { describe, expect, it } from 'vitest';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { archiveWildThreat, archiveWish, collectReaderThreats, readerThreatAt } from '../archive/bot-archive.ts';
import type { ReaderBoss } from '../archive/reader.ts';
import { READER_TUNING as R } from '../archive/tuning-enemies.ts';
import { RULE_TUNING } from '../archive/tuning-rule.ts';
import { botThink, createBot } from '../bot.ts';
import type { BotState } from '../bot.ts';
import { damageEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { ARCHIVE } from '../stages/archive.ts';
import { FIXED_DT, TUNING } from '../tuning.ts';
import { dummy, makeArchive, moveHero, run } from './archive-rule-harness.ts';
import type { ArchiveHarness } from './archive-rule-harness.ts';

const THREAT = { time: 0, dirX: 0, dirZ: 0, sub: 0 };

/** Lets the bot play for some seconds or until something has happened; returns how long it took. */
function play(h: ArchiveHarness, bot: BotState, seconds: number, until?: () => boolean): number {
  for (let t = 0; t < seconds; t += FIXED_DT) {
    botThink(h.game, bot, h.frame, FIXED_DT);
    h.game.stepFixed(FIXED_DT);
    if (until?.()) return t;
  }
  return seconds;
}

function awake(h: ArchiveHarness, wild: WildId, x: number, z: number): EnemyState {
  const e = h.game.spawnEnemy(wild, x, z);
  e.graceT = 0;
  e.state = 'idle';
  e.attackCd = 0;
  return e;
}

function fight(seed = 7, team?: readonly PlayableId[]): { h: ArchiveHarness; boss: ReaderBoss } {
  const h = makeArchive(4, team, seed);
  h.game.director.queue.length = 0;
  h.game.director.startBoss(h.game);
  for (const hero of h.game.heroes) hero.hp = hero.maxHp = 1e6;
  run(h, R.introTime + 0.1);
  return { h, boss: h.game.boss as ReaderBoss };
}

describe('the bot in the archive', () => {
  it('lights the plates, so that the door opens long before twelve seconds', () => {
    for (const seed of [1, 2, 3]) {
      const h = makeArchive(0);
      const t = play(h, createBot(seed, true), 12, () => h.rule.door.state === 'open');
      expect(h.rule.door.state).toBe('open');
      expect(t).toBeLessThan(10);
    }
  });

  it('writes spells, also with a team of one element', () => {
    for (const team of [
      ['cinderKit', 'cometPup', 'rippleDrake'],
      ['rippleDrake', 'driftshell', 'quillcoil'],
    ] as const) {
      let spells = 0;
      for (const seed of [1, 2, 3]) {
        const h = makeArchive(1, team, seed);
        const before = h.game.stats.damageBySource.spell ?? 0;
        for (const dx of [-3, 0, 3]) dummy(h, dx, 3, 1e6);
        for (const hero of h.game.heroes) hero.hp = hero.maxHp = 1e6;
        play(h, createBot(seed, true), 40);
        if ((h.game.stats.damageBySource.spell ?? 0) > before) spells++;
      }
      expect(spells).toBeGreaterThanOrEqual(2);
    }
  });

  it('wishes for water when hurt, light for the strong, roots or a storm for a crowd', () => {
    const best = (h: ArchiveHarness): string =>
      (['fire', 'water', 'wind', 'light', 'earth'] as const)
        .slice()
        .sort((a, b) => archiveWish(h.game, b) - archiveWish(h.game, a))[0]!;
    const h = makeArchive(1);
    const elite = dummy(h, 3, 0);
    elite.elite = true;
    expect(best(h)).toBe('light');
    elite.elite = false;
    for (let i = 0; i < 4; i++) dummy(h, -3, i);
    expect(['wind', 'earth']).toContain(best(h));
    for (const hero of h.game.heroes) hero.hp = hero.maxHp * 0.4;
    expect(best(h)).toBe('water');
  });

  it('sees ink, boards and blades, and the way out of them', () => {
    const h = makeArchive(1);
    const { game } = h;
    const hero = game.activeHero();
    const { x, z } = game.isletCenter(1);
    for (const [wild, out] of [
      ['quillcoil', 2.6],
      ['glyphstone', 1.9],
      ['foldwing', 1.5],
    ] as const) {
      moveHero(h, x, z);
      const e = awake(h, wild, x + 5, z);
      let seen = false;
      for (let i = 0; i < 900 && !seen; i++) {
        moveHero(h, x, z);
        for (const one of game.heroes) one.hp = one.maxHp;
        game.stepFixed(FIXED_DT);
        seen = e.state === 'telegraph' && archiveWildThreat(e, hero, THREAT);
      }
      expect(`${wild} ${seen}`).toBe(`${wild} true`);
      expect(THREAT.time).toBeGreaterThan(0.3);
      const { sub } = THREAT;
      const away = { x: hero.x + THREAT.dirX * out, z: hero.z + THREAT.dirZ * out, radius: hero.radius };
      const still = archiveWildThreat(e, away, THREAT);
      expect(`${wild} ${still && THREAT.sub === sub}`).toBe(`${wild} false`);
      damageEnemy(game, e, 1e6, null, 'melee');
      if (game.enemies.includes(e)) game.enemies.splice(game.enemies.indexOf(e), 1);
      run(h, 3);
    }
  });

  it('sees his blows and his words, and nothing while he only floats', () => {
    const { h, boss } = fight();
    const hero = h.game.activeHero();
    const kinds = new Set<string>();
    let words = 0;
    for (let i = 0; i < 180 / FIXED_DT; i++) {
      moveHero(h, boss.x, boss.z + 4.5);
      hero.invuln = 1;
      h.game.stepFixed(FIXED_DT);
      const n = collectReaderThreats(boss, hero);
      const quiet = boss.state !== 'telegraph' && !boss.chapter && boss.spoken.every((s) => !s.active);
      if (quiet) expect(n).toBe(0);
      for (let k = 0; k < n; k++) {
        const t = readerThreatAt(k);
        expect(Number.isFinite(t.time + t.dirX + t.dirZ)).toBe(true);
        if (t.sub > 0) words++;
        else if (boss.state === 'telegraph') kinds.add(boss.attackKind!);
      }
    }
    expect([...kinds].sort()).toEqual(['fan', 'inkLine', 'slam']);
    expect(words).toBeGreaterThan(0);
  });

  it('makes him lose his place in most first readings', () => {
    let lost = 0;
    const tries = 24;
    for (let seed = 1; seed <= tries; seed++) {
      const { h, boss } = fight(seed);
      const bot = createBot(seed, true);
      play(h, bot, R.firstReading + 4, () => boss.reading.state === 'open');
      expect(boss.reading.state).toBe('open');
      play(h, bot, 12, () => boss.lost || boss.reading.state !== 'open');
      if (boss.lost) lost++;
    }
    expect(lost / tries).toBeGreaterThan(0.6);
  }, 20000);

  it('does not stay on the Ripple Drake: everybody gets their turn', () => {
    const out = [0, 0, 0];
    for (const seed of [1, 2, 3, 4]) {
      const { h } = fight(seed, ['cinderKit', 'cometPup', 'rippleDrake']);
      play(h, createBot(seed, true), 40, () => {
        out[h.game.activeIndex]!++;
        return false;
      });
    }
    const all = out.reduce((a, b) => a + b, 0);
    for (const n of out) expect(n / all).toBeGreaterThan(0.2);
    expect(out[2]! / all).toBeLessThan(0.5);
  }, 20000);

  it('takes the book mostly, and the nook when somebody is hurt', () => {
    const used = (islet: 1 | 2, hurt: boolean, seed: number): boolean => {
      const h = makeArchive(islet, undefined, seed);
      h.game.director.state = 'cleared';
      h.rule.onArenaCleared!(h.game, islet);
      if (hurt) for (const hero of h.game.heroes) hero.hp *= 0.6;
      expect(h.rule.curio.kind).toBe(islet === 1 ? 'overdueBook' : 'readingNook');
      play(h, createBot(seed, true), 6, () => h.rule.curio.used);
      return h.rule.curio.used;
    };
    const books = Array.from({ length: 30 }, (_, i) => used(1, false, i + 1)).filter(Boolean).length;
    expect(books).toBeGreaterThan(10);
    expect(books).toBeLessThan(28);
    expect(used(2, true, 3)).toBe(true);
    expect(used(2, false, 3)).toBe(false);
  });
});

it('keeps the limits of the balance: density of ember, hits people can take, warnings as long as ever', () => {
  const ember = [38, 35, 43];
  for (const islet of [1, 2, 3] as const) {
    const { waves } = ARCHIVE.arenas[islet];
    const sizes = waves.map((w) => w.entries.reduce((n, e) => n + e.count, 0));
    const total = sizes.reduce((a, b) => a + b, 0);
    expect(Math.abs(total / ember[islet - 1]! - 1)).toBeLessThanOrEqual(0.15);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(6);
    if (islet < 3) expect(waves.some((w) => w.entries.some((e) => e.elite))).toBe(false);
  }
  const { quillcoil, glyphstone, foldwing } = TUNING.enemies;
  expect([quillcoil.splashTelegraph, glyphstone.boardTelegraph, foldwing.bladeTelegraph]).toEqual([0.75, 1.1, 0.7]);
  for (const a of [R.slam, R.fan, R.inkLine]) expect(a.telegraph).toBeGreaterThanOrEqual(0.8);
  expect(R.reading.warn).toBeGreaterThanOrEqual(1);
  // Room to breathe for people on phones.
  expect(R.attackCooldown).toBeGreaterThanOrEqual(0.8);
  expect(R.phase3Cooldown).toBeGreaterThanOrEqual(0.6);
  expect(R.breath.every).toBeLessThanOrEqual(3);
  expect(R.breath.time).toBeGreaterThanOrEqual(1.5);
  expect(R.fan.angle).toBeLessThanOrEqual((110 * Math.PI) / 180 + 1e-9);
  expect(R.slam.radius).toBeLessThanOrEqual(4);
  expect(R.reading.interval).toBeLessThanOrEqual(28);
  expect(R.reading.phase3Interval).toBeLessThanOrEqual(24);
  expect(R.lost.stun).toBeGreaterThanOrEqual(3);
  expect(R.lost.bonusFactor).toBeGreaterThanOrEqual(1.25);
  // Any quicker and a team of two elements can no longer strike out a whole reading.
  expect(R.reading.wordTime).toBeGreaterThanOrEqual(2.2);
  expect(RULE_TUNING.lectern.bossRest).toBeLessThan(R.reading.phase3Interval);
});
