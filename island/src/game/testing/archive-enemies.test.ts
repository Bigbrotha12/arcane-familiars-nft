import { describe, expect, it } from 'vitest';
import type { TelegraphShape, WildId } from '../../core/contracts.ts';
import { archiveAllyMove } from '../archive/allies.ts';
import { boardCell, foldBlades, glyphBoard, quillSignature, setBladeDamage } from '../archive/enemies.ts';
import { addAssist } from '../assist.ts';
import { damageEnemy, staggerEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { loseHero } from '../senses.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import { dummy, makeArchive, moveHero, react, run } from './archive-rule-harness.ts';
import type { ArchiveHarness } from './archive-rule-harness.ts';

interface Bout extends ArchiveHarness {
  e: EnemyState;
  shapes: TelegraphShape[];
  hx: number;
  hz: number;
}

/** One wild familiar `far` metres from a hero who stands in the middle of the hall. */
function bout(wild: WildId, far = 5, elite = false): Bout {
  const h = makeArchive(1);
  const shapes: TelegraphShape[] = [];
  const telegraph = h.vfx.telegraph.bind(h.vfx);
  h.vfx.telegraph = (shape, hostile, color) => {
    if (hostile) shapes.push(shape);
    return telegraph(shape, hostile, color);
  };
  const c = h.game.isletCenter(1);
  moveHero(h, c.x, c.z);
  for (const hero of h.game.heroes) hero.hp = hero.maxHp = 1e5;
  const e = h.game.spawnEnemy(wild, c.x, c.z - far, elite);
  e.graceT = 0;
  e.state = 'circle';
  e.attackCd = 0;
  return Object.assign(h, { e, shapes, hx: c.x, hz: c.z });
}

function until(h: ArchiveHarness, done: () => boolean, seconds = 6): number {
  for (let t = 0; t < seconds; t += FIXED_DT) {
    if (done()) return t;
    h.game.stepFixed(FIXED_DT);
  }
  throw new Error('did not happen in time');
}

const warned = (h: Bout): number => until(h, () => h.e.state === 'telegraph');
const hero = (h: Bout) => h.game.activeHero();

describe('Quillcoil', () => {
  it('shows three circles at once, along a curve that ends at the hero, and each strikes only where it lands', () => {
    const lands = [0.75, 1.05, 1.35];
    for (let k = 0; k < 3; k++) {
      const h = bout('quillcoil');
      warned(h);
      expect(h.shapes).toHaveLength(3);
      const sign = quillSignature(h.e)!;
      expect(h.shapes).toEqual(sign.x.map((x, i) => ({ kind: 'circle', x, z: sign.z[i], radius: 1.5 })));
      expect(dist(sign.x[2]!, sign.z[2]!, h.hx, h.hz)).toBeLessThan(0.05);
      // Not on one line: the middle one swings out.
      const mx = (sign.x[0]! + sign.x[2]!) / 2;
      const mz = (sign.z[0]! + sign.z[2]!) / 2;
      expect(dist(sign.x[1]!, sign.z[1]!, mx, mz)).toBeGreaterThan(1);
      // Outside the other two circles.
      const out = k === 0 ? -1.2 : k === 2 ? 1.2 : 0;
      moveHero(h, sign.x[k]!, sign.z[k]! + out);
      const hp = hero(h).hp;
      const t = until(h, () => hero(h).hp < hp);
      expect(t).toBeCloseTo(lands[k]!, 1);
      expect(hp - hero(h).hp).toBeCloseTo(20);
      hero(h).invuln = 0;
      run(h, 1);
      expect(hp - hero(h).hp).toBeCloseTo(20);
    }
  });

  it('misses a hero who has left the curve, and leaves ink for 2 s', () => {
    const h = bout('quillcoil');
    warned(h);
    const sign = quillSignature(h.e)!;
    const [x, z] = [sign.x[2]!, sign.z[2]!];
    moveHero(h, h.hx + 6, h.hz);
    const hp = hero(h).hp;
    until(h, () => h.e.state === 'recovery');
    expect(hero(h).hp).toBe(hp);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(h.rule.inkAt(x, z)).toBe(true);
    run(h, 1.9);
    expect(h.rule.inkAt(x, z)).toBe(true);
    run(h, 0.2);
    expect(h.rule.inkAt(x, z)).toBe(false);
  });

  it('wipes the last word when it lands, not when it is dodged or misses', () => {
    for (const way of ['hit', 'safe', 'miss'] as const) {
      const h = bout('quillcoil');
      const other = dummy(h, 9, 0);
      warned(h);
      react(h, other, 'light');
      expect(h.rule.page.words).toEqual(['light']);
      if (way === 'safe') hero(h).invuln = 3;
      if (way === 'miss') moveHero(h, h.hx + 6, h.hz);
      until(h, () => h.e.state === 'recovery');
      expect(h.rule.page.words).toEqual(way === 'hit' ? [] : ['light']);
    }
  });
});

describe('Glyphstone', () => {
  it('marks five of nine squares around the hero, cross and X in turn', () => {
    const h = bout('glyphstone', 4);
    const seen: string[] = [];
    for (let round = 0; round < 4; round++) {
      moveHero(h, h.hx, h.hz);
      h.e.attackCd = 0;
      h.shapes.length = 0;
      warned(h);
      const board = glyphBoard(h.e)!;
      seen.push(board.pattern);
      expect(board.lit.filter(Boolean)).toHaveLength(5);
      expect(h.shapes).toHaveLength(5);
      for (const s of h.shapes) {
        expect(s).toMatchObject({ kind: 'line', length: 1.9, width: 1.9, dir: 0 });
        if (s.kind !== 'line') continue;
        // The middle of every square lies in a lit cell of the board.
        expect(board.lit[boardCell(board, s.x, s.z + s.length / 2)]).toBe(true);
      }
      expect(board).toMatchObject({ x: h.hx, z: h.hz });
      hero(h).invuln = 9;
      until(h, () => h.e.state === 'circle');
    }
    expect(new Set(seen).size).toBe(2);
    expect(seen[0]).toBe(seen[2]);
    expect(seen[1]).toBe(seen[3]);
  });

  it('strikes after 1.1 s what stands on a lit cell; dark cells are safe over 1.9 m', () => {
    for (const pattern of [0, 1]) {
      for (let cell = 0; cell < 9; cell++) {
        for (const off of [-0.9, 0, 0.9]) {
          const h = bout('glyphstone', 4);
          if (pattern === 1) {
            hero(h).invuln = 9;
            warned(h);
            until(h, () => h.e.state === 'circle');
            h.e.attackCd = 0;
            moveHero(h, h.hx, h.hz);
          }
          warned(h);
          const board = glyphBoard(h.e)!;
          moveHero(h, board.x + ((cell % 3) - 1) * 1.9 + off, board.z + (Math.floor(cell / 3) - 1) * 1.9 + off);
          hero(h).invuln = 0;
          const hp = hero(h).hp;
          expect(until(h, () => h.e.state !== 'telegraph')).toBeCloseTo(1.1, 1);
          expect(hp - hero(h).hp).toBeCloseTo(board.lit[cell] ? 30 : 0);
        }
      }
    }
  });
});

describe('several Glyphstones', () => {
  it('never lay one board over another, and still take turns', () => {
    const h = bout('glyphstone', 4);
    const others = [3, -3].map((dx) => {
      const o = h.game.spawnEnemy('glyphstone', h.hx + dx, h.hz + 3);
      o.graceT = 0;
      o.state = 'circle';
      o.attackCd = 0;
      return o;
    });
    const stones = [h.e, ...others];
    run(h, 20, () => {
      hero(h).invuln = 1;
      moveHero(h, h.hx, h.hz);
      expect(stones.filter((s) => glyphBoard(s)).length).toBeLessThanOrEqual(1);
    });
    for (const s of stones) expect(s.attackSeq).toBeGreaterThanOrEqual(2);
  });
});

describe('Foldwing', () => {
  it('marks two lines 0.5 rad apart; the blades go out and come back along them 0.8 s later', () => {
    const h = bout('foldwing', 7);
    warned(h);
    const blades = foldBlades(h.e)!;
    expect(Math.abs(blades.dirs[1]! - blades.dirs[0]!)).toBeCloseTo(0.5);
    const lines = blades.dirs.map((dir) => ({ kind: 'line', x: blades.x, z: blades.z, dir, length: 9, width: 1.1 }));
    expect(h.shapes).toEqual(lines);
    const hp = hero(h).hp;
    until(h, () => blades.active);
    // The way back is shown before it happens, on the same lines.
    expect(h.shapes).toEqual([...lines, ...lines]);
    expect(h.vfx.stats.activeTelegraphs).toBe(2);
    const out = until(h, () => hero(h).hp < hp);
    expect(out).toBeCloseTo(7 / 15, 1);
    expect(hp - hero(h).hp).toBeCloseTo(24);
    hero(h).invuln = 0;
    moveHero(h, blades.x + Math.sin(blades.dirs[0]!) * 5, blades.z + Math.cos(blades.dirs[0]!) * 5);
    const back = until(h, () => hp - hero(h).hp > 30);
    expect(out + back).toBeCloseTo(0.8 + 4 / 15, 1);
    expect(hp - hero(h).hp).toBeCloseTo(48);
    until(h, () => h.e.state === 'recovery');
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(foldBlades(h.e)).toBeNull();
  });

  it('cuts nobody between or beside the lines', () => {
    for (const side of [-1.2, 0.5, 1.7]) {
      const h = bout('foldwing', 7);
      warned(h);
      const blades = foldBlades(h.e)!;
      const a = blades.dirs[0]! + (blades.dirs[1]! - blades.dirs[0]!) * side;
      moveHero(h, blades.x + Math.sin(a) * 7, blades.z + Math.cos(a) * 7);
      const hp = hero(h).hp;
      until(h, () => h.e.state === 'recovery');
      expect(hero(h).hp).toBe(hp);
    }
  });

  it('can be told to cut softer', () => {
    const h = bout('foldwing', 7);
    setBladeDamage(h.game, h.e, 8);
    warned(h);
    const hp = hero(h).hp;
    until(h, () => hero(h).hp < hp);
    expect(hp - hero(h).hp).toBeCloseTo(8);
  });
});

describe('all three', () => {
  const KINDS: readonly WildId[] = ['quillcoil', 'glyphstone', 'foldwing'];

  it('aim at the spot where a lost hero was last seen', () => {
    for (const wild of KINDS) {
      const h = bout(wild);
      loseHero(h.game, h.hx, h.hz, 5, 'cloak', false);
      moveHero(h, h.hx + 5, h.hz + 3);
      warned(h);
      const aim =
        wild === 'glyphstone'
          ? glyphBoard(h.e)!
          : wild === 'quillcoil'
            ? { x: quillSignature(h.e)!.x[2]!, z: quillSignature(h.e)!.z[2]! }
            : { x: h.e.x + Math.sin(h.e.attackDir) * 5, z: h.e.z + Math.cos(h.e.attackDir) * 5 };
      expect(dist(aim.x, aim.z, h.hx, h.hz)).toBeLessThan(0.1);
    }
  });

  it('leave no warning behind when staggered or beaten at any moment of an attack', () => {
    for (const wild of KINDS) {
      for (const at of [0.1, 0.6, 0.9, 1.2, 1.6]) {
        for (const kill of [false, true]) {
          const h = bout(wild);
          warned(h);
          hero(h).invuln = 9;
          run(h, at);
          if (kill) {
            h.e.waverUsed = true;
            damageEnemy(h.game, h.e, 1e6, null, 'melee');
          } else staggerEnemy(h.game, h.e, 1);
          expect(h.vfx.stats.activeTelegraphs).toBe(0);
          const hp = hero(h).hp;
          hero(h).invuln = 0;
          run(h, 0.8);
          expect(hero(h).hp).toBe(hp);
        }
      }
    }
  });

  it('never hit harder than 30 and breathe 0.8 s, elites strike wider', () => {
    const { quillcoil, glyphstone, foldwing } = TUNING.enemies;
    for (const d of [quillcoil.splashDamage, glyphstone.boardDamage, foldwing.bladeDamage]) {
      expect(d).toBeLessThanOrEqual(30);
    }
    for (const w of [quillcoil, glyphstone, foldwing]) expect(w.attackCooldown).toBeGreaterThanOrEqual(0.8);
    const h = bout('glyphstone', 4, true);
    warned(h);
    expect(glyphBoard(h.e)!.cell).toBeCloseTo(1.9 * 1.2);
  });

  it('help as allies: ink slows and marks, the stamp burns, the blade goes through a whole row', () => {
    for (const wild of KINDS) {
      const h = makeArchive(1);
      const c = h.game.isletCenter(1);
      moveHero(h, c.x, c.z);
      const near = dummy(h, 0, -4);
      const behind = dummy(h, 0, -5.4);
      const ally = addAssist(h.game, wild);
      ally.x = c.x;
      ally.z = c.z - 1;
      ally.attackCd = 0;
      let flying = false;
      for (let i = 0; i < 90; i++) {
        h.game.stepFixed(FIXED_DT);
        flying ||= archiveAllyMove(ally) !== null;
        if (near.hp < 1000) break;
      }
      expect(flying).toBe(true);
      expect(archiveAllyMove(ally)).toBeNull();
      expect(1000 - near.hp).toBeCloseTo(TUNING.assist[wild].damage, 0);
      if (wild === 'glyphstone') expect(near.burnT).toBeGreaterThan(1);
      else expect(near.mark).toBe(wild === 'quillcoil' ? 'water' : 'wind');
      if (wild === 'quillcoil') expect(near.slowFactor).toBeCloseTo(0.7);
      if (wild === 'foldwing') expect(behind.mark).toBe('wind');
      expect(h.rule.page.words).toEqual([]);
    }
  });
});

describe('the waves', () => {
  it('hold as many waves and enemies as the forest, with the elites last', () => {
    const [archive, forest] = [stageById('archive'), stageById('forest')];
    const count = (def: typeof archive, i: 1 | 2 | 3): number[] =>
      def.arenas[i].waves.map((w) => w.entries.reduce((n, e) => n + e.count, 0));
    for (const i of [1, 2, 3] as const) expect(count(archive, i)).toEqual(count(forest, i));
    const wilds = (i: 1 | 2 | 3) => new Set(archive.arenas[i].waves.flatMap((w) => w.entries.map((e) => e.wild)));
    expect(wilds(1)).toEqual(new Set(['quillcoil', 'fernhop']));
    expect(wilds(2)).toEqual(new Set(['foldwing', 'quillcoil']));
    expect(wilds(3)).toEqual(new Set(['quillcoil', 'foldwing', 'glyphstone']));
    expect(archive.arenas[3].waves.at(-1)!.entries.filter((e) => e.elite)).toHaveLength(3);
  });
});
