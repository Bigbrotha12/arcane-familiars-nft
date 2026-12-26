import { describe, expect, it } from 'vitest';
import type { TelegraphShape, WildId } from '../../core/contracts.ts';
import { damageEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import {
  briarGrowth,
  clearForestHazards,
  duskpawSink,
  forestHazards,
  forestHeroSlow,
  onLine,
  updateForestHazards,
} from '../forest/enemies.ts';
import { WILD_TUNING } from '../forest/tuning-enemies.ts';
import { loseHero } from '../senses.ts';
import type { Game } from '../sim.ts';
import { stageById } from '../stages/index.ts';
import type { StageRule } from '../stages/types.ts';
import { FIXED_DT, HERO_ORDER, TUNING } from '../tuning.ts';
import { angleDiff, dist, mulberry32, yawFromDir } from '../util.ts';
import type { TestHarness } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

const { duskpaw: D, lunadust: L, briarfang: B } = TUNING.enemies;

/** Only what the forest rule does for the enemies. */
function hazardRule(): StageRule {
  return { reset: clearForestHazards, update: updateForestHazards };
}

interface Setup extends TestHarness {
  shapes: TelegraphShape[];
}

function setup(): Setup {
  const h = makeRuleGame(hazardRule(), HERO_ORDER, stageById('forest'));
  const shapes: TelegraphShape[] = [];
  const telegraph = h.vfx.telegraph.bind(h.vfx);
  h.vfx.telegraph = (shape, hostile, color) => {
    shapes.push(shape);
    return telegraph(shape, hostile, color);
  };
  h.game.placeAtIslet(4);
  for (const hero of h.game.heroes) {
    hero.x = h.game.arenaCenterX;
    hero.z = h.game.arenaCenterZ;
    hero.yaw = 0;
    hero.hp = hero.maxHp = 1e6;
  }
  return { ...h, shapes };
}

function wild(h: TestHarness, id: WildId, dx: number, dz: number, elite = false): EnemyState {
  const hero = h.game.activeHero();
  const e = h.game.spawnEnemy(id, hero.x + dx, hero.z + dz, elite);
  e.graceT = 0;
  e.state = 'circle';
  e.attackCd = 0;
  return e;
}

function tick(game: Game): void {
  game.stepFixed(FIXED_DT);
}

function until(game: Game, done: () => boolean, seconds = 6): number {
  for (let t = 0; t < seconds; t += FIXED_DT) {
    if (done()) return t;
    tick(game);
  }
  throw new Error('did not happen in time');
}

function lostBy(game: Game, from: number): number {
  return Math.round((from - game.activeHero().hp) * 100) / 100;
}

describe('Duskpaw', () => {
  it('sinks for at most 1.4 s, out of reach, its eyes no faster than sinkSpeed, and comes up 3 to 4.5 m behind', () => {
    for (let k = 0; k < 24; k++) {
      const h = setup();
      const { game } = h;
      const hero = game.activeHero();
      const a = (k / 24) * Math.PI * 2;
      const r = 3 + (k % 5);
      hero.yaw = k * 1.7;
      const e = wild(h, 'duskpaw', Math.sin(a) * r, Math.cos(a) * r);
      until(game, () => duskpawSink(e) !== null);
      let sunk = 0;
      while (duskpawSink(e)) {
        const { x, z, hp } = e;
        damageEnemy(game, e, 20, 'light', 'melee', { heroHit: true });
        expect(e.hp).toBe(hp);
        tick(game);
        sunk += FIXED_DT;
        expect(dist(x, z, e.x, e.z)).toBeLessThanOrEqual(D.sinkSpeed * FIXED_DT + 1e-6);
      }
      expect(sunk).toBeLessThanOrEqual(D.sinkTime + FIXED_DT + 1e-6);
      expect(e.state).toBe('telegraph');
      const d = dist(e.x, e.z, hero.x, hero.z);
      expect(d).toBeGreaterThanOrEqual(WILD_TUNING.duskpaw.behindMin);
      expect(d).toBeLessThanOrEqual(WILD_TUNING.duskpaw.behindMax);
      const off = Math.abs(angleDiff(yawFromDir(e.x - hero.x, e.z - hero.z), hero.yaw + Math.PI));
      expect(off).toBeLessThan(Math.PI / 2);
      const hp = e.hp;
      damageEnemy(game, e, 5, null, 'melee', { heroHit: true });
      expect(e.hp).toBeLessThan(hp);
    }
  });

  it('shows the pounce line for the full time and strikes exactly that line, once', () => {
    const h = setup();
    const { game, shapes } = h;
    const hero = game.activeHero();
    const e = wild(h, 'duskpaw', 0, 5);
    until(game, () => e.state === 'telegraph');
    const line = shapes.at(-1)!;
    if (line.kind !== 'line') throw new Error('no line');
    expect(line).toMatchObject({ x: e.x, z: e.z, width: D.pounceWidth });
    expect(line.length).toBeCloseTo(D.pounceLength, 1);
    const hp = hero.hp;
    const warned = until(game, () => e.state !== 'telegraph');
    expect(warned).toBeGreaterThanOrEqual(D.pounceTelegraph - FIXED_DT * 1.5);
    until(game, () => e.state === 'recovery');
    expect(lostBy(game, hp)).toBe(D.pounceDamage);
    expect(
      dist(e.x, e.z, line.x + Math.sin(line.dir) * line.length, line.z + Math.cos(line.dir) * line.length)
    ).toBeLessThan(0.1);
    const rested = until(game, () => e.state !== 'recovery');
    expect(rested).toBeCloseTo(D.restTime, 1);
    expect(lostBy(game, hp)).toBe(D.pounceDamage);
  });

  it('misses a hero who steps off the line', () => {
    const h = setup();
    const { game, shapes } = h;
    const hero = game.activeHero();
    const e = wild(h, 'duskpaw', 0, 5);
    until(game, () => e.state === 'telegraph');
    const line = shapes.at(-1) as Extract<TelegraphShape, { kind: 'line' }>;
    const out = line.width / 2 + hero.radius * 0.5 + 0.05;
    hero.x += Math.cos(line.dir) * out;
    hero.z -= Math.sin(line.dir) * out;
    const hp = hero.hp;
    until(game, () => e.state === 'recovery');
    expect(hero.hp).toBe(hp);
  });

  it('comes up where the hero vanished and looks around when they hide while it is sunk', () => {
    const h = setup();
    const { game } = h;
    const hero = game.activeHero();
    const e = wild(h, 'duskpaw', 0, 5);
    until(game, () => duskpawSink(e) !== null);
    const spot = { x: hero.x, z: hero.z };
    loseHero(game, spot.x, spot.z, 5, 'shade', true);
    hero.x += 9;
    until(game, () => !duskpawSink(e));
    expect(dist(e.x, e.z, spot.x, spot.z)).toBeLessThan(0.6);
    expect(e.tokenHeld).toBe(false);
    for (let t = 0; t < 3; t += FIXED_DT) {
      tick(game);
      expect(e.state === 'telegraph' || e.state === 'charge').toBe(false);
      expect(dist(e.x, e.z, spot.x, spot.z)).toBeLessThan(4);
    }
  });

  it('is not left untouchable when something ends the dive', () => {
    const h = setup();
    const e = wild(h, 'duskpaw', 0, 5);
    until(h.game, () => duskpawSink(e) !== null);
    e.state = 'stunned';
    e.stunT = 1;
    for (let i = 0; i < 3; i++) tick(h.game);
    expect(e.graceT).toBe(0);
    expect(e.y).toBe(0);
    expect(duskpawSink(e)).toBeNull();
  });
});

describe('Lunadust', () => {
  it('warns first, hurts once, then the dust lies 3 s and only slows', () => {
    const h = setup();
    const { game, shapes } = h;
    const hero = game.activeHero();
    const e = wild(h, 'lunadust', 0, 7.5);
    until(game, () => e.state === 'telegraph');
    expect(shapes.at(-1)).toEqual({ kind: 'circle', x: hero.x, z: hero.z, radius: L.dustRadius });
    expect(forestHeroSlow(game)).toBe(1);
    const hp = hero.hp;
    expect(until(game, () => e.state !== 'telegraph')).toBeCloseTo(L.dustTelegraph, 1);
    expect(lostBy(game, hp)).toBe(L.dustDamage);
    expect(forestHeroSlow(game)).toBeCloseTo(1 - L.dustSlow);
    e.attackCd = 99;
    const lay = until(game, () => !forestHazards(game).dust.some((p) => p.active));
    expect(lay).toBeCloseTo(L.dustTime, 1);
    expect(lostBy(game, hp)).toBe(L.dustDamage);
    expect(forestHeroSlow(game)).toBe(1);
  });

  it('keeps its distance', () => {
    const h = setup();
    const e = wild(h, 'lunadust', 0, 2);
    e.attackCd = 99;
    for (let i = 0; i < 240; i++) tick(h.game);
    const hero = h.game.activeHero();
    const d = dist(e.x, e.z, hero.x, hero.z);
    expect(d).toBeGreaterThan(L.keepDistance - 1.6);
    expect(d).toBeLessThan(L.keepDistance + 1.6);
    expect(e.y).toBeGreaterThan(0.2);
  });
});

describe('Briarfang', () => {
  it('grows the line towards the hero, then runs down it and bites once', () => {
    const h = setup();
    const { game, shapes } = h;
    const hero = game.activeHero();
    const e = wild(h, 'briarfang', 0, 6);
    until(game, () => e.state === 'telegraph');
    expect(shapes.at(-1)).toMatchObject({ kind: 'line', length: B.lineLength, width: B.lineWidth });
    let before = briarGrowth(e);
    const hp = hero.hp;
    while (e.state === 'telegraph') {
      expect(briarGrowth(e)).toBeGreaterThanOrEqual(before);
      before = briarGrowth(e);
      expect(hero.hp).toBe(hp);
      tick(game);
    }
    hero.vx = hero.vz = 0;
    until(game, () => e.chargeHit);
    expect(lostBy(game, hp)).toBe(B.biteDamage);
  });

  it('leaves briars for 2 s that prick at most once every 0.6 s and never outside their line', () => {
    const h = setup();
    const { game } = h;
    const hero = game.activeHero();
    const e = wild(h, 'briarfang', 0, 6);
    until(game, () => e.state === 'charge');
    const line = forestHazards(game).briars.find((b) => b.active)!;
    hero.x += 6;
    until(game, () => e.state === 'recovery');
    e.attackCd = 99;
    e.stateT = 99;
    const pricks: number[] = [];
    let t = line.t;
    while (line.active) {
      hero.x = line.x + Math.sin(line.dir) * 4;
      hero.z = line.z + Math.cos(line.dir) * 4;
      const hp = hero.hp;
      tick(game);
      t += FIXED_DT;
      if (hero.hp < hp) {
        expect(hp - hero.hp).toBeCloseTo(B.briarDamage);
        pricks.push(t);
      }
    }
    expect(t).toBeCloseTo(B.briarTime, 1);
    expect(pricks.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < pricks.length; i++) expect(pricks[i]! - pricks[i - 1]!).toBeGreaterThanOrEqual(0.6 - 1e-6);
    expect(onLine(line.x + 5, line.z, 0.2, line.x, line.z, 0, 0, 9, 0.75)).toBe(false);
  });
});

describe('all three', () => {
  it('draw a little wider area as elites', () => {
    for (const [id, dz, size] of [
      ['duskpaw', 5, D.pounceWidth],
      ['lunadust', 7, L.dustRadius],
      ['briarfang', 6, B.lineWidth],
    ] as const) {
      const h = setup();
      const e = wild(h, id, 0, dz, true);
      until(h.game, () => e.state === 'telegraph');
      const s = h.shapes.at(-1)!;
      expect(s.kind === 'line' ? s.width : s.kind === 'circle' ? s.radius : 0).toBeCloseTo(size * 1.2);
    }
  });

  it('aim at the spot where a cloaked hero was', () => {
    for (const id of ['duskpaw', 'lunadust', 'briarfang'] as const) {
      const h = setup();
      const { game, shapes } = h;
      const hero = game.activeHero();
      const spot = { x: hero.x, z: hero.z };
      const e = wild(h, id, 0, 6);
      loseHero(game, spot.x, spot.z, 9, 'cloak', false);
      hero.x += 10;
      until(game, () => e.state === 'telegraph');
      const s = shapes.at(-1)!;
      if (s.kind === 'circle') expect(s).toMatchObject(spot);
      else if (s.kind === 'line') expect(onLine(spot.x, spot.z, 0.1, s.x, s.z, s.dir, 0, s.length, 0)).toBe(true);
    }
  });

  it('leave no warning and no random draw behind, and stay on the ground for a minute', () => {
    const h = setup();
    const { game } = h;
    game.arenaLocked = true;
    const list = (['duskpaw', 'lunadust', 'briarfang'] as const).map((id, i) => wild(h, id, 5 - i * 4, 6));
    let draws = 0;
    const rng = game.rng;
    game.rng = () => (draws++, rng());
    const walk = mulberry32(5);
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 40 === 0) {
        const a = walk() * Math.PI * 2;
        h.frame.moveX = Math.sin(a);
        h.frame.moveZ = Math.cos(a);
      }
      tick(game);
      for (const e of list) {
        expect(game.world.isWalkable(e.x, e.z)).toBe(true);
        expect(Number.isFinite(e.x + e.z + e.y)).toBe(true);
      }
    }
    for (const e of list) expect(e.attackSeq).toBeGreaterThan(8);
    // Being hurt plays a sound that draws; the enemies themselves never do.
    expect(draws).toBe(game.audio && h.audio.count('hurt'));
    const active = () => h.vfx.stats.activeTelegraphs;
    for (const e of [...list]) damageEnemy(game, e, 1e6, null, 'melee', { heroHit: false, silentSound: true });
    expect(active()).toBe(0);
  });
});

describe('the allies', () => {
  it('reach their target, hurt it and leave their touch on it', () => {
    for (const id of ['duskpaw', 'lunadust', 'briarfang'] as const) {
      const h = setup();
      const { game } = h;
      const e = wild(h, 'fernhop', 0, 5);
      e.hp = e.maxHp = 5000;
      e.state = 'stunned';
      e.stunT = 999;
      const a = game.addAssist(id);
      a.x = game.activeHero().x;
      a.z = game.activeHero().z;
      until(game, () => e.hp < 5000, 3);
      expect(5000 - e.hp).toBeCloseTo(TUNING.assist[id].damage);
      if (id === 'duskpaw') expect(e.burnT).toBeGreaterThan(1);
      if (id === 'lunadust') {
        expect(e.mark).toBe('light');
        expect(e.slowFactor).toBeCloseTo(0.65);
      } else {
        expect(dist(a.x, a.z, e.x, e.z)).toBeLessThan(2);
      }
      if (id === 'briarfang') expect(e.state).toBe('stunned');
    }
  });

  it('root for a moment only, and never a boss-like body', () => {
    const h = setup();
    const e = wild(h, 'fernhop', 0, 4);
    e.hp = e.maxHp = 5000;
    h.game.addAssist('briarfang');
    until(h.game, () => e.state === 'stunned', 3);
    expect(e.stunT).toBeCloseTo(TUNING.assist.briarfang.root, 1);
  });
});
