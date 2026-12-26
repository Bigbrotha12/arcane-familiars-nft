import { describe, expect, it } from 'vitest';
import type { Element, PlayableId, TelegraphShape } from '../../core/contracts.ts';
import { ARCHIVE_LECTERNS } from '../../world/archive/layout.ts';
import { PAPER_CHAPTERS } from '../archive/chapters.ts';
import { readerClock, readerHud, wordDue } from '../archive/reader.ts';
import type { ReaderBoss, SpokenWord } from '../archive/reader.ts';
import { castSpell, writeWord } from '../archive/shared.ts';
import { READER_TUNING as R } from '../archive/tuning-enemies.ts';
import { damageEnemy } from '../combat.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, HERO_ORDER, TUNING } from '../tuning.ts';
import { angleDiff, dist, mulberry32, yawFromDir } from '../util.ts';
import { makeArchive, moveHero, run as step } from './archive-rule-harness.ts';
import type { ArchiveHarness } from './archive-rule-harness.ts';

const W = R.words;

interface Fight extends ArchiveHarness {
  boss: ReaderBoss;
  clock: { clock: number; quietT: number; chapters: number; summoned: number[] };
  shapes: TelegraphShape[];
}

function start(team: readonly PlayableId[] = HERO_ORDER, seed = 7): Fight {
  const h = makeArchive(4, team, seed);
  h.game.director.queue.length = 0;
  const shapes: TelegraphShape[] = [];
  const telegraph = h.vfx.telegraph.bind(h.vfx);
  h.vfx.telegraph = (shape, hostile, color) => {
    if (hostile) shapes.push(shape);
    return telegraph(shape, hostile, color);
  };
  h.game.director.startBoss(h.game);
  for (const hero of h.game.heroes) hero.hp = hero.maxHp = 1e6;
  const boss = h.game.boss as ReaderBoss;
  const f: Fight = Object.assign(h, { boss, clock: readerClock(boss)!, shapes });
  step(h, R.introTime + 0.1);
  boss.x = boss.hall.x;
  boss.z = boss.hall.z;
  putHero(f, 0, 7);
  return f;
}

function putHero(f: Fight, dx: number, dz: number): void {
  moveHero(f, f.boss.x + dx, f.boss.z + dz);
}

function until(f: Fight, done: () => boolean, seconds = 25): number {
  for (let t = 0; t < seconds; t += FIXED_DT) {
    if (done()) return t;
    f.game.stepFixed(FIXED_DT);
  }
  throw new Error('did not happen in time');
}

const hero = (f: Fight) => f.game.activeHero();

/** Lets time pass with the hero out of harm's way. */
function safe(f: Fight, seconds: number): void {
  step(f, seconds, () => {
    hero(f).invuln = 1;
  });
  hero(f).invuln = 0;
}

function read(f: Fight): void {
  f.clock.clock = 1e3;
  hero(f).invuln = 30;
  until(f, () => f.boss.reading.state === 'open');
  hero(f).invuln = 0;
}

/** Opens a reading whose first word is `word`, up to its warning; the others are struck so nothing else happens. */
function speak(f: Fight, word: Element, slot = 0): SpokenWord {
  read(f);
  f.boss.reading.words[slot]!.word = word;
  const lone = f.boss.reading.words;
  lone.forEach((w, i) => {
    if (i !== slot) w.struck = true;
  });
  f.boss.reading.index = slot;
  hero(f).invuln = 30;
  until(f, () => f.boss.spoken[slot]!.active);
  hero(f).invuln = 0;
  return f.boss.spoken[slot]!;
}

function strike(f: Fight): void {
  step(f, 0.65);
  expect(writeWord(f.game, 'light', 'dodge', 0)).toBe(true);
}

function toPhase(f: Fight, phase: 2 | 3): void {
  for (const p of [2, 3] as const) {
    if (p > phase || f.boss.phase >= p) continue;
    f.boss.hp = f.boss.maxHp * ((p === 2 ? R.phase2At : R.phase3At) - 0.01);
    hero(f).invuln = 60;
    until(f, () => f.boss.phase === p && f.boss.state === 'idle', 40);
    hero(f).invuln = 0;
  }
  for (const e of [...f.game.enemies]) {
    if (e.isBoss) continue;
    e.graceT = 0;
    e.waverUsed = true;
    damageEnemy(f.game, e, 1e6, null, 'melee');
  }
  expect(f.game.enemies).toHaveLength(1);
}

function attack(f: Fight, kind: string): TelegraphShape {
  for (let i = 0; i < 200; i++) {
    f.clock.clock = 0;
    f.clock.chapters = Infinity;
    f.shapes.length = 0;
    hero(f).invuln = 60;
    until(f, () => f.boss.state === 'telegraph');
    if (f.boss.attackKind === kind) {
      hero(f).invuln = 0;
      return f.shapes.at(-1)!;
    }
    until(f, () => f.boss.state === 'idle');
  }
  throw new Error(`${kind} never came`);
}

describe('his own blows', () => {
  it('slams a circle of 4 m for 30', () => {
    for (const [off, hits] of [
      [0, true],
      [3.9, true],
      [4.6, false],
    ] as const) {
      const f = start();
      const s = attack(f, 'slam');
      expect(s).toMatchObject({ kind: 'circle', radius: 4 });
      moveHero(f, s.x + off, s.z);
      const hp = hero(f).hp;
      expect(until(f, () => f.boss.state !== 'telegraph')).toBeCloseTo(0.8, 1);
      expect(hp - hero(f).hp).toBeCloseTo(hits ? 30 : 0);
    }
  });

  it('fans pages over 8 m and 110 degrees for 30', () => {
    for (const [deg, r, hits] of [
      [0, 7.5, true],
      [52, 5, true],
      [-52, 5, true],
      [65, 5, false],
      [0, 8.6, false],
    ] as const) {
      const f = start();
      putHero(f, 0, 6);
      const s = attack(f, 'fan');
      expect(s).toMatchObject({ kind: 'cone', radius: 8, angle: (110 * Math.PI) / 180 });
      const a = f.boss.attackDir + (deg * Math.PI) / 180;
      putHero(f, Math.sin(a) * r, Math.cos(a) * r);
      const hp = hero(f).hp;
      until(f, () => f.boss.state !== 'telegraph');
      expect(hp - hero(f).hp).toBeCloseTo(hits ? 30 : 0);
    }
  });

  it('draws a line of ink, 12 by 3, for 30, which wipes the last word only when it lands', () => {
    for (const [along, side, hits] of [
      [6, 0, true],
      [11.8, 1.3, true],
      [6, 2.3, false],
      [12.8, 0, false],
    ] as const) {
      const f = start();
      const s = attack(f, 'inkLine');
      expect(s).toMatchObject({ kind: 'line', length: 12, width: 3 });
      const d = f.boss.attackDir;
      putHero(f, Math.sin(d) * along + Math.cos(d) * side, Math.cos(d) * along - Math.sin(d) * side);
      writeWord(f.game, 'light', 'dodge', 0);
      const hp = hero(f).hp;
      until(f, () => f.boss.state !== 'telegraph');
      expect(hp - hero(f).hp).toBeCloseTo(hits ? 30 : 0);
      expect(f.rule.page.words).toHaveLength(hits ? 0 : 1);
    }
  });
});

describe('the words that come true', () => {
  it('fire: six circles of 1.7 for 34, after a second of warning', () => {
    for (const spot of [0, 3, -1]) {
      const f = start();
      f.shapes.length = 0;
      const e = speak(f, 'fire');
      expect(f.shapes.slice(-6)).toEqual(e.spots.map((s) => ({ kind: 'circle', x: s.x, z: s.z, radius: 1.7 })));
      expect(dist(e.spots[0]!.x, e.spots[0]!.z, hero(f).x, hero(f).z)).toBeLessThan(0.1);
      if (spot >= 0) moveHero(f, e.spots[spot]!.x + 1.5, e.spots[spot]!.z);
      else moveHero(f, f.boss.x - 12, f.boss.z - 6);
      const hp = hero(f).hp;
      expect(until(f, () => e.state === 'live')).toBeCloseTo(1, 1);
      step(f, 0.5);
      expect(hp - hero(f).hp).toBeCloseTo(spot >= 0 ? 34 : 0);
    }
  });

  it('water: a wave through the hall at 9 m/s for 34, with one gap of 5 m within reach', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const [side, hits] of [
        [0, false],
        [2.4, false],
        [-2.4, false],
        [2.7, true],
        [-2.7, true],
      ] as const) {
        const f = start(HERO_ORDER, seed);
        f.shapes.length = 0;
        const e = speak(f, 'water');
        const vx = Math.cos(e.dir);
        const vz = -Math.sin(e.dir);
        const h = hero(f);
        const at = (h.x - e.x) * vx + (h.z - e.z) * vz;
        expect(Math.abs(at - e.gap)).toBeGreaterThan(2.5);
        // A walking hero reaches it before the wave does.
        expect(Math.abs(at - e.gap) - 2.5).toBeLessThan(3.6);
        for (const s of f.shapes.slice(-2)) expect(s).toMatchObject({ kind: 'line', dir: e.dir, length: e.reach });
        // The two red lanes leave exactly the gap open.
        const lanes = f.shapes.slice(-2).map((s) => {
          if (s.kind !== 'line') throw new Error('no lane');
          const mid = (s.x - e.x) * vx + (s.z - e.z) * vz;
          return [mid - s.width / 2, mid + s.width / 2] as const;
        });
        expect(lanes[1]![0] - lanes[0]![1]).toBeCloseTo(5);
        expect((lanes[1]![0] + lanes[0]![1]) / 2).toBeCloseTo(e.gap);
        const along = (h.x - e.x) * Math.sin(e.dir) + (h.z - e.z) * Math.cos(e.dir);
        moveHero(
          f,
          e.x + Math.sin(e.dir) * along + vx * (e.gap + side),
          e.z + Math.cos(e.dir) * along + vz * (e.gap + side)
        );
        const hp = hero(f).hp;
        step(f, 1);
        expect(hero(f).hp).toBe(hp);
        const t = until(f, () => e.front >= along);
        expect(t).toBeCloseTo(along / 9, 1);
        step(f, 0.1);
        expect(hp - hero(f).hp).toBeCloseTo(hits ? 34 : 0);
      }
    }
  });

  it('wind: a ring to dodge through for 34, and a push towards the rim for 1.5 s', () => {
    for (const [r, way] of [
      [6, 'stand'],
      [6, 'dodge'],
      [15.5, 'stand'],
    ] as const) {
      const f = start();
      f.shapes.length = 0;
      const e = speak(f, 'wind');
      expect(f.shapes.at(-1)).toMatchObject({ kind: 'ring', inner: 1.5, outer: 14 });
      // On the far side of the hall's middle, so there is room to be pushed.
      const { hall } = f.boss;
      const way0 = yawFromDir(hall.x - e.x, hall.z - e.z);
      moveHero(f, e.x + Math.sin(way0) * r, e.z + Math.cos(way0) * r);
      const out = () => dist(hero(f).x, hero(f).z, e.x, e.z);
      const hp = hero(f).hp;
      until(f, () => e.state === 'live');
      const from = out();
      let pushed = 0;
      for (let i = 0; i < 100; i++) {
        if (way === 'dodge' && Math.abs(e.front - out()) < 1 && !hero(f).dodgeActive) {
          f.frame.moveX = -Math.sin(way0);
          f.frame.moveZ = -Math.cos(way0);
          f.frame.dodgePressed = true;
        }
        f.game.stepFixed(FIXED_DT);
        f.frame.dodgePressed = false;
        if (way === 'stand') hero(f).vx = hero(f).vz = 0;
        if (e.active) pushed = out() - from;
      }
      expect(hp - hero(f).hp).toBeCloseTo(way === 'stand' && r < 14 ? 34 : 0);
      if (r > 14) expect(pushed).toBeCloseTo(2.5 * 1.5, 0);
    }
  });

  it('light: three beams of 14 by 1.2 that turn 25 degrees a second for 2.5 s, 14 a hit, at most every 0.6 s', () => {
    const f = start();
    f.shapes.length = 0;
    const e = speak(f, 'light');
    const [a, b, c] = f.shapes.slice(-3);
    for (const s of [a, b, c]) expect(s).toMatchObject({ kind: 'line', length: 14, width: 1.2 });
    if (a?.kind !== 'line' || b?.kind !== 'line') throw new Error('no beams');
    expect(Math.abs(angleDiff(b.dir, a.dir))).toBeCloseTo((2 * Math.PI) / 3);
    until(f, () => e.state === 'live');
    const from = e.dir;
    // Riding along inside a beam is the worst that can happen.
    const hp = hero(f).hp;
    const hits: number[] = [];
    let last = hp;
    let t = 0;
    while (e.active) {
      moveHero(f, e.x + Math.sin(e.dir) * 7, e.z + Math.cos(e.dir) * 7);
      hero(f).invuln = 0;
      const { dir } = e;
      f.game.stepFixed(FIXED_DT);
      t += FIXED_DT;
      if (e.active) expect(Math.abs(angleDiff(e.dir, dir)) / FIXED_DT).toBeCloseTo((25 * Math.PI) / 180);
      if (hero(f).hp < last) hits.push(t);
      last = hero(f).hp;
    }
    expect(t).toBeCloseTo(2.5, 1);
    expect(Math.abs(angleDiff(e.dir, from))).toBeCloseTo((62.5 * Math.PI) / 180, 1);
    expect(hp - last).toBeCloseTo(hits.length * 14);
    expect(hits.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < hits.length; i++) expect(hits[i]! - hits[i - 1]!).toBeGreaterThan(0.59);
  });

  it('earth: five columns of 1.5, one after another every 0.18 s, towards the hero, for 34', () => {
    for (const k of [0, 2, 4, -1]) {
      const f = start();
      f.shapes.length = 0;
      const e = speak(f, 'earth');
      expect(f.shapes.slice(-5)).toEqual(
        e.spots.slice(0, 5).map((s) => ({ kind: 'circle', x: s.x, z: s.z, radius: 1.5 }))
      );
      expect(dist(e.spots[2]!.x, e.spots[2]!.z, hero(f).x, hero(f).z)).toBeLessThan(0.6);
      if (k >= 0) moveHero(f, e.spots[k]!.x, e.spots[k]!.z);
      else moveHero(f, e.spots[2]!.x + Math.cos(e.dir) * 2.2, e.spots[2]!.z - Math.sin(e.dir) * 2.2);
      const hp = hero(f).hp;
      if (k >= 0) expect(until(f, () => hero(f).hp < hp)).toBeCloseTo(1 + Math.max(0, k - 0.5) * 0.18, 0);
      // Until the last column is up; after that he slams again.
      until(f, () => e.spots[4]!.struck);
      expect(hp - hero(f).hp).toBeCloseTo(k >= 0 ? 34 : 0);
    }
  });

  it('spares whoever had more than a quarter of their health when the last word lands, and nobody else', () => {
    for (const [share, slot, left] of [
      [0.26, 2, 1],
      [0.2, 2, 0],
      [0.26, 0, 0],
    ] as const) {
      const f = start(['cometPup', 'cinderKit', 'rippleDrake']);
      const e = speak(f, 'fire', slot);
      const h = hero(f);
      h.maxHp = 50;
      h.hp = h.maxHp * share;
      moveHero(f, e.spots[0]!.x, e.spots[0]!.z);
      until(f, () => e.state === 'live');
      expect(h.hp).toBeCloseTo(left);
      expect(h.down).toBe(left === 0);
    }
  });

  it('none hits harder than 34, no blow of his harder than 30, or 32 in phase 3, no old chapter harder than 30', () => {
    const { fire, water, wind, light, earth } = W;
    for (const x of [fire, water, wind, light, earth]) expect(x.damage).toBeLessThanOrEqual(34);
    for (const x of [R.slam, R.fan, R.inkLine]) {
      expect(x.damage).toBeLessThanOrEqual(30);
      expect(x.phase3Damage).toBeLessThanOrEqual(32);
    }
    for (const c of PAPER_CHAPTERS) for (const beat of c.beats) expect(beat.damage).toBeLessThanOrEqual(30);
  });
});

describe('a reading', () => {
  it('never holds the same word twice in a row, three words, four in phase 3', () => {
    const f = start();
    const seen = new Set<Element>();
    for (let i = 0; i < 30; i++) {
      read(f);
      const { words } = f.boss.reading;
      expect(words).toHaveLength(3);
      words.forEach((w, k) => {
        seen.add(w.word);
        if (k > 0) expect(w.word).not.toBe(words[k - 1]!.word);
      });
      hero(f).invuln = 60;
      until(f, () => f.boss.reading.state === 'none');
      hero(f).invuln = 0;
    }
    expect(seen.size).toBe(5);
    toPhase(f, 3);
    read(f);
    expect(f.boss.reading.words).toHaveLength(4);
  });

  it('comes every 28 s, in phase 3 every 24 s; its words come true 2.4 s apart, there two at a time', () => {
    for (const [phase, round, due] of [
      [1, 28, [2.4, 4.8, 7.2]],
      [2, 28, [2.4, 4.8, 7.2]],
      [3, 24, [2.4, 3.2, 4.8, 5.6]],
    ] as const) {
      const f = start();
      if (phase !== 1) toPhase(f, phase);
      const begins: number[] = [];
      const spoken: number[] = [];
      let was = 'none';
      let n = 0;
      let t = 0;
      step(f, 110, () => {
        hero(f).invuln = 1;
        const { state, words } = f.boss.reading;
        if (state === 'open' && was === 'none') begins.push(t);
        // Fire as the last word burns at once, and the page is empty in the same step.
        const now = was === 'open' && state === 'none' ? due.length : words.filter((w) => w.spoken).length;
        if (now > n) spoken.push(t - begins.at(-1)!);
        n = now;
        was = state;
        t += FIXED_DT;
      });
      expect(begins.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < begins.length; i++) {
        expect(begins[i]! - begins[i - 1]!).toBeGreaterThan(round - 0.05);
        expect(begins[i]! - begins[i - 1]!).toBeLessThan(round + 1);
      }
      due.forEach((at, i) => expect(spoken[i]!).toBeCloseTo(at, 1));
      expect(f.boss.lost).toBe(false);
    }
  });

  it('strikes out the next unread word with every word of the page, and only one per blow', () => {
    const f = start();
    read(f);
    const { words } = f.boss.reading;
    writeWord(f.game, 'light', 'reaction', 77);
    expect(words.map((w) => w.struck)).toEqual([true, false, false]);
    expect(f.boss.reading.index).toBe(1);
    // The same swing again, and another one right after it.
    writeWord(f.game, 'fire', 'lectern', 77);
    writeWord(f.game, 'fire', 'lectern', 78);
    step(f, 0.65);
    writeWord(f.game, 'fire', 'lectern', 77);
    expect(words.map((w) => w.struck)).toEqual([true, false, false]);
    writeWord(f.game, 'fire', 'lectern', 79);
    expect(words.map((w) => w.struck)).toEqual([true, true, false]);
    expect(readerHud(f.boss)!.words).toHaveLength(3);
  });

  it('reads the words that are left, and forgets a warning whose word is struck out', () => {
    const f = start();
    read(f);
    safe(f, 1.7);
    expect(f.boss.spoken[0]!.active).toBe(true);
    expect(f.vfx.stats.activeTelegraphs).toBeGreaterThan(0);
    const hp = hero(f).hp;
    writeWord(f.game, 'light', 'dodge', 0);
    expect(f.boss.spoken[0]!.active).toBe(false);
    expect(f.vfx.stats.activeTelegraphs).toBe(0);
    step(f, 1.6);
    expect(hero(f).hp).toBe(hp);
    const { words } = f.boss.reading;
    until(f, () => {
      hero(f).invuln = 1;
      return words[1]?.spoken ?? false;
    });
    expect(words.map((w) => [w.struck, w.spoken])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
    until(f, () => {
      hero(f).invuln = 1;
      return f.boss.reading.state === 'none';
    });
    expect(f.boss.lost).toBe(false);
    expect(f.boss.state).not.toBe('stunned');
  });

  it('all struck out: he is stunned for 3 s, takes 25% more for 6 s, and a spell then takes 2% on top', () => {
    const f = start();
    read(f);
    for (let i = 0; i < 3; i++) strike(f);
    expect(f.boss).toMatchObject({ lost: true, state: 'stunned' });
    expect(f.boss.reading.state).toBe('none');
    // The third word also began to be read as a spell: it comes 0.4 s later.
    const def = stageById('archive').boss;
    expect(def.damageFactor!(f.game, f.boss)).toBeCloseTo(1.25);
    const seen = f.game.stats.damageBySource;
    step(f, 0.5);
    expect(seen.lostPlace).toBeCloseTo(0.02 * R.hp);
    castSpell(f.game, 'fire', 1, f.boss.x, f.boss.z, false);
    expect(seen.lostPlace).toBeCloseTo(0.04 * R.hp);
    expect(0.5 + until(f, () => f.boss.state !== 'stunned')).toBeCloseTo(3, 1);
    expect(until(f, () => !f.boss.lost)).toBeCloseTo(3, 1);
    expect(def.damageFactor!(f.game, f.boss)).toBe(1);
    castSpell(f.game, 'fire', 1, f.boss.x, f.boss.z, false);
    expect(seen.lostPlace).toBeCloseTo(0.04 * R.hp);
  });

  it('a spell of three equal words tears 4% out of the book, others do not', () => {
    const f = start();
    const seen = f.game.stats.damageBySource;
    castSpell(f.game, 'water', 1.25, f.boss.x, f.boss.z, false);
    expect(seen.chant ?? 0).toBe(0);
    castSpell(f.game, 'water', 1.5, f.boss.x, f.boss.z, false);
    expect(seen.chant).toBeCloseTo(0.04 * R.hp);
  });

  it('a team of one element tears 12% out with it, and gets the tide from the first reading', () => {
    const f = start(['rippleDrake', 'driftshell', 'quillcoil']);
    castSpell(f.game, 'water', 1.5, f.boss.x, f.boss.z, false);
    expect(f.game.stats.damageBySource.chant).toBeCloseTo(0.12 * R.hp);
    expect(f.rule.tide.state).toBe('idle');
    read(f);
    expect(f.boss.phase).toBe(1);
    expect(f.rule.tide.state).toBe('warn');
  });

  it('brings the tide from phase 2 on', () => {
    const f = start();
    read(f);
    expect(f.rule.tide.state).toBe('idle');
    safe(f, 12);
    toPhase(f, 2);
    until(f, () => f.rule.tide.state === 'idle');
    safe(f, 1);
    read(f);
    expect(f.rule.tide.state).toBe('warn');
  });
});

describe('Old Chapters', () => {
  function open(f: Fight, figure: string): void {
    f.boss.phase = 2;
    for (let i = 0; i < 60; i++) {
      f.clock.clock = R.oldChapter.at;
      f.clock.chapters = 0;
      f.shapes.length = 0;
      hero(f).invuln = 60;
      until(f, () => f.boss.chapter !== null);
      if (f.boss.chapter!.figure === figure) {
        hero(f).invuln = 0;
        return;
      }
      until(f, () => f.boss.chapter === null);
    }
    throw new Error(`${figure} never came`);
  }

  it('strike once each, with a warning of a second, exactly where it showed', () => {
    const want: Record<string, readonly Partial<TelegraphShape>[]> = {
      meadowGuardian: Array.from({ length: 3 }, () => ({ kind: 'circle' })),
      caveWarden: [{ kind: 'line' }, { kind: 'line' }],
      emberTitan: [{ kind: 'circle' }, { kind: 'ring', inner: 5, outer: 9 }],
      frostQueen: Array.from({ length: 6 }, () => ({ kind: 'line' })),
      moonthief: [{ kind: 'cone' }],
    };
    expect(PAPER_CHAPTERS.map((c) => c.figure).sort()).toEqual(Object.keys(want).sort());
    for (const c of PAPER_CHAPTERS) {
      for (const beat of c.beats) expect(beat.warn).toBeGreaterThanOrEqual(1);
      const f = start();
      open(f, c.figure);
      f.game.stepFixed(FIXED_DT);
      const total = f.boss.chapter!.dur;
      const hp = hero(f).hp;
      // Whoever stays is hit, for 30.
      const t = until(f, () => hero(f).hp < hp, 3);
      expect(t).toBeGreaterThan(0.95);
      expect(hp - hero(f).hp).toBeCloseTo(30);
      until(f, () => f.boss.chapter === null, 3);
      expect(f.shapes).toHaveLength(want[c.figure]!.length);
      want[c.figure]!.forEach((s, i) => expect(f.shapes[i]).toMatchObject(s));
      expect(total).toBeLessThan(2.5);
      expect(f.vfx.stats.activeTelegraphs).toBe(0);
      expect(hp - hero(f).hp).toBeLessThanOrEqual(90);
    }
  });

  it('stand beside him on the screen, not behind his body', () => {
    // The camera looks towards -z.
    for (const c of PAPER_CHAPTERS.filter((k) => k.stand.from === 'reader')) {
      for (let i = 0; i < 12; i++) {
        const f = start();
        const at = (i / 12) * Math.PI * 2;
        putHero(f, Math.sin(at) * 6, Math.cos(at) * 6);
        open(f, c.figure);
        const { x, z } = f.boss.chapter!;
        const h = hero(f);
        const way = yawFromDir(f.boss.x - h.x, f.boss.z - h.z);
        const spots = [1, -1].map((side) => {
          const a = way + side * c.stand.angle;
          f.game.moveEntity(h.x, h.z, Math.sin(a) * c.stand.dist, Math.cos(a) * c.stand.dist, 0.6);
          return { x: f.game.moveResX, z: f.game.moveResZ };
        });
        const hidden = (s: { x: number; z: number }) => s.z < f.boss.z && Math.abs(s.x - f.boss.x) < 3;
        const taken = spots.find((s) => dist(s.x, s.z, x, z) < 1e-6)!;
        const other = spots.find((s) => s !== taken)!;
        expect(taken).toBeDefined();
        if (hidden(taken)) expect(hidden(other)).toBe(true);
        if (hidden(taken) === hidden(other)) {
          expect(Math.abs(taken.x - f.boss.x)).toBeGreaterThanOrEqual(Math.abs(other.x - f.boss.x) - 1e-9);
        }
      }
    }
  });

  it('the Warden bounces off the rim, the Moonthief stands behind the hero', () => {
    const f = start();
    putHero(f, 4, 7);
    open(f, 'caveWarden');
    f.game.stepFixed(FIXED_DT);
    const [a, b] = f.shapes;
    if (a?.kind !== 'line' || b?.kind !== 'line') throw new Error('no roll');
    const ex = a.x + Math.sin(a.dir) * a.length;
    const ez = a.z + Math.cos(a.dir) * a.length;
    expect(dist(ex, ez, b.x, b.z)).toBeLessThan(1e-6);
    expect(dist(ex, ez, f.boss.hall.x, f.boss.hall.z)).toBeCloseTo(f.boss.hall.radius - 1.3);
    const inward = yawFromDir(f.boss.hall.x - ex, f.boss.hall.z - ez);
    expect(angleDiff(b.dir, inward)).toBeCloseTo(-angleDiff(a.dir + Math.PI, inward));
    expect(
      dist(b.x + Math.sin(b.dir) * b.length, b.z + Math.cos(b.dir) * b.length, f.boss.hall.x, f.boss.hall.z)
    ).toBeLessThan(f.boss.hall.radius);

    const g = start();
    hero(g).yaw = 0.7;
    open(g, 'moonthief');
    const c = g.boss.chapter!;
    const back = yawFromDir(c.x - hero(g).x, c.z - hero(g).z);
    expect(Math.abs(angleDiff(back, hero(g).yaw + Math.PI))).toBeLessThan(0.05);
  });
});

describe('phases', () => {
  it('phase 2 at 75% and phase 3 at 45% bring four Foldwings each, once', () => {
    const f = start();
    f.boss.hp = f.boss.maxHp * 0.76;
    safe(f, 0.5);
    expect(f.boss.phase).toBe(1);
    f.boss.hp = f.boss.maxHp * 0.74;
    hero(f).invuln = 99;
    until(f, () => f.boss.phase === 2);
    const cranes = f.game.enemies.filter((e) => e.wild === 'foldwing');
    expect(cranes).toHaveLength(4);
    // Three of them may strike at once, and no more.
    expect(f.game.maxTokens).toBe(3);
    expect(R.foldwings.bladeDamage).toBeLessThanOrEqual(TUNING.enemies.foldwing.bladeDamage);
    until(f, () => f.boss.reading.state === 'open', 4);
    toPhase(f, 3);
    step(f, 45, () => {
      hero(f).invuln = 1;
    });
    expect(f.game.enemies).toHaveLength(1);
    expect(f.clock.summoned).toHaveLength(8);
  });

  it('in phase 3 the guardians answer: five times 1%, half a second apart, and never the last blow', () => {
    for (const [share, end] of [
      [0.27, 0.22],
      [0.08, 0.05],
      [0.04, 0.04],
    ] as const) {
      const f = start();
      toPhase(f, 3);
      read(f);
      f.boss.reading.words.length = 1;
      strike(f);
      expect(f.boss.lost).toBe(true);
      f.boss.hp = f.boss.maxHp * share;
      const seen: string[] = [];
      const times: number[] = [];
      let t = 0;
      step(f, 4, () => {
        hero(f).invuln = 1;
        for (const a of f.boss.answer) {
          if (seen.includes(a.figure)) continue;
          seen.push(a.figure);
          times.push(t);
          expect(dist(a.x, a.z, hero(f).x, hero(f).z)).toBeLessThan(3.5);
        }
        t += FIXED_DT;
      });
      expect(seen).toEqual(['meadowGuardian', 'caveWarden', 'emberTitan', 'frostQueen', 'moonthief']);
      for (let i = 1; i < 5; i++) expect(times[i]! - times[i - 1]!).toBeCloseTo(0.5, 1);
      expect(f.boss.hp / f.boss.maxHp).toBeCloseTo(end, 3);
      expect(f.boss.answer).toHaveLength(0);
      expect(f.boss.state).not.toBe('purified');
    }
  });

  it('nothing of his is left when he is freed, or when the run ends', () => {
    for (const way of ['freed', 'dispose'] as const) {
      for (const at of [0.4, 2.4, 3.2, 5.6, 9.3, 13.4, 14.1, 17]) {
        const f = start();
        f.boss.hp = f.boss.maxHp * 0.5;
        hero(f).invuln = 99;
        until(f, () => f.boss.phase === 2);
        until(f, () => f.boss.reading.state === 'open');
        step(f, at);
        if (way === 'freed') {
          f.boss.invulnT = 0;
          damageEnemy(f.game, f.boss, 1e6, null, 'melee', { heroHit: true });
          expect(f.game.mode).toBe('victory');
          expect(f.boss).toMatchObject({ eyes01: 1, book01: 1 });
          expect(f.game.enemies.filter((e) => !e.isBoss)).toHaveLength(0);
        } else f.game.dispose();
        expect(f.vfx.stats.activeTelegraphs).toBe(0);
        expect(f.boss).toMatchObject({ lost: false, chapter: null });
        expect(f.boss.reading).toMatchObject({ state: 'none', words: [] });
        expect(f.boss.answer).toHaveLength(0);
        expect(f.boss.spoken.some((s) => s.active)).toBe(false);
        expect(f.rule.tide.state === 'warn' || f.rule.tide.state === 'high').toBe(false);
      }
    }
  });
});

describe('over a long fight', () => {
  it('floats on through 200 s in every phase, and nothing of his is announced while something else strikes', () => {
    for (const phase of [1, 2, 3] as const) {
      for (const seed of [3, 11]) {
        const f = start(HERO_ORDER, seed);
        if (phase !== 1) toPhase(f, phase);
        const rng = mulberry32(seed * 977 + phase);
        let still = 0;
        let longest = 0;
        let t = 0;
        let lastEnd = -9;
        let busy = false;
        let blows = 0;
        let blowing = false;
        let breath = false;
        let figure: string | null = null;
        const figures: string[] = [];
        let near = 0;
        const distances: number[] = [];
        step(f, 200, () => {
          hero(f).invuln = 1;
          if (t >= near) {
            const a = rng() * Math.PI * 2;
            f.frame.moveX = Math.sin(a);
            f.frame.moveZ = Math.cos(a);
            near = t + 0.4 + rng() * 1.4;
          }
          const b = f.boss;
          still = dist(b.x, b.z, b.prevX, b.prevZ) < 1e-4 ? still + FIXED_DT : 0;
          longest = Math.max(longest, still);
          distances.push(dist(b.x, b.z, hero(f).x, hero(f).z));
          const blow = b.state === 'telegraph';
          const chapter = b.chapter !== null;
          const words = b.reading.state !== 'none';
          expect(Number(blow) + Number(chapter) + Number(words)).toBeLessThanOrEqual(1);
          if (chapter && figure === null) figures.push(b.chapter!.figure);
          figure = b.chapter?.figure ?? null;
          const now = blow || chapter || words;
          if (now && !busy) expect(t - lastEnd).toBeGreaterThan(breath ? 1.48 : phase === 3 ? 0.58 : 0.78);
          if (blowing && !blow) breath = ++blows % 3 === 0;
          else if (now) breath = false;
          blowing = blow;
          if (!now && busy) lastEnd = t;
          busy = now;
          t += FIXED_DT;
        });
        // Beams that run into the next warning hold him longest; in phase 3 they can run from the first pair to the last.
        const pairs = phase === 3 ? wordDue(3, 3) - wordDue(3, 0) : 0;
        expect(longest).toBeLessThan(W.light.time + R.reading.warn + pairs + 0.05);
        distances.sort((a, b) => a - b);
        const mid = distances[Math.floor(distances.length / 2)]!;
        expect(mid).toBeGreaterThan(4);
        expect(mid).toBeLessThan(10);
        if (phase === 1) expect(figures).toHaveLength(0);
        else expect(figures.length).toBeGreaterThanOrEqual(5);
        for (let i = 1; i < figures.length; i++) expect(figures[i]).not.toBe(figures[i - 1]);
      }
    }
  });
});

// ---------------------------------------------------------------- a decent player

const LECTERNS = ARCHIVE_LECTERNS.filter((l) => l.islet === 4);

interface Skill {
  /** Seconds between two decisions. */
  look: number;
  /** Keeps swaps and abilities for the reading. */
  saves: boolean;
  phase: 1 | 3;
}

/** Goes in to swap, and writes on lecterns when no reaction can be had. */
function play(f: Fight, seconds: number, skill: Skill): { readings: number; won: number } {
  const { game, frame, boss } = f;
  const out = { readings: 0, won: 0 };
  let look = 0;
  let seq = 0;
  let wait = 0;
  let was = 'none';
  let lost = false;
  const single = new Set(game.heroes.map((h) => h.element)).size === 1;
  step(f, seconds, () => {
    frame.dodgePressed = false;
    frame.qPressed = false;
    frame.ePressed = false;
    frame.pickHero = -1;
    boss.hp = Math.max(boss.hp, boss.maxHp * (skill.phase === 1 ? 0.9 : 0.2));
    const { state } = boss.reading;
    if (state === 'open' && was === 'none') {
      out.readings++;
    }
    if (boss.lost && !lost) out.won++;
    lost = boss.lost;
    was = state;
    look -= FIXED_DT;
    if (look > 0) return;
    look = skill.look;
    const h = game.activeHero();
    const next = (skill.phase === 3 ? R.reading.phase3Interval : R.reading.interval) - f.clock.clock;
    const open = state === 'open';
    const lectern = LECTERNS.map((l, i) => ({ ...l, i }))
      .filter((l) => f.rule.lecterns.find((v) => v.x === l.x && v.z === l.z)!.rest === 0)
      .sort((a, b) => dist(a.x, a.z, h.x, h.z) - dist(b.x, b.z, h.x, h.z))[0];
    const write = single && (open || next < 3 || !skill.saves) && lectern;
    const tx = write ? lectern.x : boss.x;
    const tz = write ? lectern.z : boss.z;
    const d = dist(tx, tz, h.x, h.z);
    const ux = (tx - h.x) / (d || 1);
    const uz = (tz - h.z) / (d || 1);
    const stop = write ? 1.6 : boss.radius + 1.2;
    frame.autoAim = !write;
    frame.aimX = ux;
    frame.aimZ = uz;
    frame.cursorX = tx;
    frame.cursorZ = tz;
    frame.moveX = d > stop ? ux : 0;
    frame.moveZ = d > stop ? uz : 0;
    frame.attackHeld = !write && d < 6;
    if (d > stop + 5 && open) frame.dodgePressed = true;
    const ready = (['q', 'e'] as const).find((k) => h.cooldowns[k] <= 0);
    if (write) {
      if ((!open && skill.saves) || d > 2.2) return;
      if (ready) frame[ready === 'q' ? 'qPressed' : 'ePressed'] = true;
      else {
        frame.pickHero = game.heroes.findIndex(
          (o) => o !== h && !o.down && o.cooldowns.swap <= 0 && (o.cooldowns.q <= 0 || o.cooldowns.e <= 0)
        );
      }
      return;
    }
    if (single) return;
    if (ready && !open && (next > 6 || !skill.saves)) frame[ready === 'q' ? 'qPressed' : 'ePressed'] = true;
    // The page takes a word every 0.6 s: a swap before that is wasted.
    if (f.rule.page.seq !== seq) {
      seq = f.rule.page.seq;
      wait = 0.6;
    }
    wait -= skill.look;
    if ((!open && skill.saves) || wait > 0 || d > TUNING.swap.radius + boss.radius) return;
    const mark = boss.markT > 0 ? boss.mark : null;
    if (mark) frame.pickHero = game.heroes.findIndex((o) => o !== h && o.cooldowns.swap <= 0 && o.element !== mark);
  });
  return out;
}

const TEAMS = {
  'three elements': ['cinderKit', 'cometPup', 'rippleDrake'],
  'two and one': ['cinderKit', 'foxfire', 'rippleDrake'],
  'one element': ['cinderKit', 'foxfire', 'glyphstone'],
} as const satisfies Record<string, readonly PlayableId[]>;

/** Share of readings in which every word was struck out. */
function share(name: keyof typeof TEAMS, skill: Skill): number {
  let readings = 0;
  let won = 0;
  for (const seed of [5, 17, 29, 41]) {
    const f = start(TEAMS[name], seed);
    if (skill.phase === 3) toPhase(f, 3);
    const r = play(f, 165, skill);
    readings += r.readings;
    won += r.won;
  }
  expect(readings).toBeGreaterThanOrEqual(20);
  return won / readings;
}

describe('a decent player', () => {
  it.each([
    ['three elements', 0.6],
    ['two and one', 0.6],
    ['one element', 0.35],
  ] as const)('strikes out all three words often enough with %s', (name, least) => {
    expect(share(name, { look: 0.5, saves: true, phase: 1 })).toBeGreaterThanOrEqual(least);
  });
});
