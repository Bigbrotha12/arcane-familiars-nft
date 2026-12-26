import { describe, expect, it } from 'vitest';
import type { PlayableId, TelegraphShape } from '../../core/contracts.ts';
import { FOREST_ISLETS, FOREST_LANDMARK_COLLIDERS } from '../../world/forest/layout.ts';
import { damageEnemy } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import type { InputFrame } from '../entities.ts';
import { forestHazards } from '../forest/enemies.ts';
import {
  MOONTHIEF,
  moonthiefAimBias,
  moonthiefAimProps,
  moonthiefStrike,
  moonthiefTimers,
} from '../forest/moonthief.ts';
import type { MoonthiefBoss } from '../forest/moonthief.ts';
import { createForestRule } from '../forest/rule.ts';
import { ambushCharge, getForestRule, heroHidden, openShade } from '../forest/shared.ts';
import type { Shade } from '../forest/shared.ts';
import { MOONTHIEF_TUNING as M } from '../forest/tuning-enemies.ts';
import { Game } from '../sim.ts';
import { stageById } from '../stages/index.ts';
import type { HitInfo } from '../stages/types.ts';
import { FIXED_DT, HERO_ORDER, TUNING } from '../tuning.ts';
import { angleDiff, dist, mulberry32, yawFromDir } from '../util.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubVfx } from './stubs.ts';
import { plainStats } from './helpers.ts';

interface Fight {
  game: Game;
  boss: MoonthiefBoss;
  timers: { searchT: number; diveT: number; summonT: number };
  vfx: StubVfx;
  audio: StubAudio;
  frame: InputFrame;
  shapes: TelegraphShape[];
}

const HIT: HitInfo = { heroHit: true, heavy: false, ability: false, dirX: 0, dirZ: 1, castId: 1 };
const SOLIDS = FOREST_LANDMARK_COLLIDERS.filter((c) => c.islet === 4);

function start(team: readonly PlayableId[] = HERO_ORDER, seed = 7): Fight {
  const world = createStubWorld({ layout: FOREST_ISLETS });
  const flat = world.resolveMove.bind(world);
  world.resolveMove = (from, to, radius) => {
    flat(from, to, radius);
    for (const c of SOLIDS) {
      const d = Math.hypot(to.x - c.x, to.z - c.z);
      if (d >= c.r + radius || d < 1e-6) continue;
      const k = (c.r + radius + 0.001) / d;
      to.x = c.x + (to.x - c.x) * k;
      to.z = c.z + (to.z - c.z) * k;
    }
    return to;
  };
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const shapes: TelegraphShape[] = [];
  const telegraph = vfx.telegraph.bind(vfx);
  vfx.telegraph = (shape, hostile, color) => {
    shapes.push(shape);
    return telegraph(shape, hostile, color);
  };
  const def = {
    ...stageById('forest'),
    layout: FOREST_ISLETS as unknown as ReturnType<typeof stageById>['layout'],
    createRule: createForestRule,
  };
  const game = new Game({ world, vfx, audio, stage: createStubStage() }, seed, team, def);
  plainStats(game);
  game.placeAtIslet(4);
  game.prepareIsletCombat(4);
  game.director.startBoss(game);
  const frame = createInputFrame();
  frame.autoAim = true;
  game.frame = frame;
  for (const hero of game.heroes) hero.hp = hero.maxHp = 1e6;
  const boss = game.boss as MoonthiefBoss;
  const timers = moonthiefTimers(boss)!;
  const f = { game, boss, timers, vfx, audio, frame, shapes };
  run(f, M.introTime + 0.1);
  boss.x = game.arenaCenterX;
  boss.z = game.arenaCenterZ;
  quiet(f);
  return f;
}

/** Nothing begins by itself until a test asks for it. */
function quiet(f: Fight): void {
  f.boss.attackCd = 1e6;
  f.timers.searchT = 1e6;
  f.timers.diveT = 1e6;
  f.timers.summonT = 1e6;
}

function tick(f: Fight): void {
  f.game.stepFixed(FIXED_DT);
}

function run(f: Fight, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) tick(f);
}

function until(f: Fight, done: () => boolean, seconds = 12): number {
  for (let t = 0; t < seconds; t += FIXED_DT) {
    if (done()) return t;
    tick(f);
  }
  throw new Error('did not happen in time');
}

function putHero(f: Fight, dx: number, dz: number): void {
  const h = f.game.activeHero();
  h.x = f.boss.x + dx;
  h.z = f.boss.z + dz;
  h.vx = h.vz = 0;
}

function attack(f: Fight, kind: string): void {
  for (let i = 0; i < 400; i++) {
    if (f.boss.state === 'telegraph' && f.boss.attackKind === kind) return;
    if (f.boss.state === 'idle') {
      f.boss.attackCd = 0;
      f.shapes.length = 0;
    }
    if (f.boss.state === 'telegraph') f.game.activeHero().invuln = 5;
    tick(f);
  }
  throw new Error(`${kind} never came`);
}

function clearHurt(f: Fight): number {
  f.game.activeHero().invuln = 0;
  return f.game.activeHero().hp;
}

function search(f: Fight, state: 'lift' | 'sweep' = 'lift'): void {
  f.timers.searchT = 0;
  until(f, () => f.boss.search.state === state);
  f.timers.searchT = 1e6;
}

function searchShades(f: Fight): Shade[] {
  return getForestRule(f.game)!.shades.filter(
    (s) => s.kind === 'search' && (s.state === 'open' || s.state === 'opening')
  );
}

function toPhase(f: Fight, phase: 2 | 3): void {
  f.boss.hp = f.boss.maxHp * (M.phase2At - 0.01);
  until(f, () => f.boss.phase === 2 && f.boss.state === 'idle');
  if (phase === 3) {
    f.boss.hp = f.boss.maxHp * (M.phase3At - 0.01);
    until(f, () => f.boss.phase === 3 && f.boss.state === 'idle');
  }
  for (const e of [...f.game.enemies]) {
    if (e.isBoss) continue;
    e.graceT = 0;
    damageEnemy(f.game, e, 1e6, null, 'melee');
  }
  expect(f.game.enemies).toHaveLength(1);
  quiet(f);
}

describe('his attacks', () => {
  it('swipes a cone of 140 degrees and 6.2 m for 26, and nothing outside it', () => {
    for (const [angle, r, hits] of [
      [0, 4, true],
      [60, 5, true],
      [-60, 5, true],
      [100, 4, false],
      [0, 7.1, false],
      [180, 3, false],
    ] as const) {
      const f = start();
      putHero(f, 0, 4.5);
      attack(f, 'swipe');
      expect(f.shapes.at(-1)).toMatchObject({ kind: 'cone', radius: 6.2, angle: (140 * Math.PI) / 180 });
      const a = f.boss.attackDir + (angle * Math.PI) / 180;
      putHero(f, Math.sin(a) * r, Math.cos(a) * r);
      // A wisp from the attack before may still be flying.
      f.game.projectiles.length = 0;
      const hp = clearHurt(f);
      const t = until(f, () => f.boss.state !== 'telegraph');
      expect(t).toBeCloseTo(0.7, 1);
      expect(hp - f.game.activeHero().hp).toBeCloseTo(hits ? 26 : 0);
    }
  });

  it('draws a line of briars, 12 by 2.2, for 26', () => {
    for (const [along, side, hits] of [
      [6, 0, true],
      [11.5, 1, true],
      [6, 2, false],
      [12.6, 0, false],
    ] as const) {
      const f = start();
      putHero(f, 0, 7);
      attack(f, 'briarLine');
      expect(f.shapes.at(-1)).toMatchObject({ kind: 'line', length: 12, width: 2.2 });
      const d = f.boss.attackDir;
      putHero(f, Math.sin(d) * along + Math.cos(d) * side, Math.cos(d) * along - Math.sin(d) * side);
      const hp = clearHurt(f);
      expect(until(f, () => f.boss.state !== 'telegraph')).toBeCloseTo(0.8, 1);
      expect(hp - f.game.activeHero().hp).toBeCloseTo(hits ? 26 : 0);
    }
  });

  it('sends four slow wisps that follow, go out over shade, and end after 6 s', () => {
    const f = start();
    putHero(f, 0, 7);
    attack(f, 'wisps');
    until(f, () => f.boss.state !== 'telegraph');
    const wisps = () => f.game.projectiles.filter((p) => p.source === 'wisp' && !p.dead);
    expect(wisps()).toHaveLength(4);
    for (const w of wisps()) {
      expect(w.damage).toBe(23);
      expect(Math.hypot(w.vx, w.vz)).toBeCloseTo(4);
      expect(w.maxT).toBe(6);
    }
    const hp = clearHurt(f);
    until(f, () => f.game.activeHero().hp < hp);
    expect(hp - f.game.activeHero().hp).toBeCloseTo(23);
    const left = wisps();
    if (left.length > 0) {
      const w = left[0]!;
      openShade(f.game, w.x, w.z, 'combo', { delay: 0 });
      until(f, () => w.dead, 1);
    }
    f.boss.attackCd = 1e6;
    expect(until(f, () => wisps().length === 0)).toBeLessThan(6);
  });

  it('is not moved by reactions and staggers', () => {
    const f = start();
    putHero(f, 0, 4.5);
    attack(f, 'swipe');
    damageEnemy(f.game, f.boss, 5, 'fire', 'melee', { heroHit: true });
    damageEnemy(f.game, f.boss, 5, 'water', 'melee', { heroHit: true, stagger: 2 });
    expect(f.game.stats.reactions).toBe(1);
    expect(f.boss.state).toBe('telegraph');
  });
});

/** Hides the hero in the nearest search shade until the eyes are open. */
function hide(f: Fight, seconds = 1.4): void {
  const h = f.game.activeHero();
  const s = [...searchShades(f)].sort((a, b) => dist(a.x, a.z, h.x, h.z) - dist(b.x, b.z, h.x, h.z))[0]!;
  h.x = s.x;
  h.z = s.z;
  run(f, seconds);
  expect(heroHidden(f.game)).toBe(true);
}

function strikeBoss(f: Fight): void {
  const h = f.game.activeHero();
  const a = Math.atan2(h.x - f.boss.x, h.z - f.boss.z);
  h.x = f.boss.x + Math.sin(a) * 3.4;
  h.z = f.boss.z + Math.cos(a) * 3.4;
  h.yaw = a + Math.PI;
  f.frame.attackPressed = true;
  tick(f);
  f.frame.attackPressed = false;
  run(f, 0.4);
}

describe('the search', () => {
  it('bursts every shade and opens three near him, apart, one in reach, at most one behind him', () => {
    for (let k = 0; k < 40; k++) {
      const f = start(HERO_ORDER, k + 1);
      const rng = mulberry32(k * 77 + 3);
      const a = rng() * Math.PI * 2;
      const r = rng() * (f.game.arenaRadius - 3);
      f.boss.x = f.game.arenaCenterX + Math.sin(a) * r;
      f.boss.z = f.game.arenaCenterZ + Math.cos(a) * r;
      const b = rng() * Math.PI * 2;
      const q = rng() * (f.game.arenaRadius - 1);
      const h = f.game.activeHero();
      h.x = f.game.arenaCenterX + Math.sin(b) * q;
      h.z = f.game.arenaCenterZ + Math.cos(b) * q;
      openShade(f.game, f.game.arenaCenterX, f.game.arenaCenterZ, 'combo');
      search(f);
      const open = searchShades(f);
      expect(open).toHaveLength(3);
      const others = getForestRule(f.game)!.shades.filter((s) => s.kind !== 'search' && s.state === 'open');
      expect(others).toHaveLength(0);
      // Far away when his walk of 2.5 s was over: still time to get there at 5.5 m/s before the light comes round.
      const light = M.search.liftTime + (Math.PI - M.search.half) / M.search.turnSpeed;
      const nearest = Math.min(...open.map((s) => dist(s.x, s.z, h.x, h.z)));
      expect(nearest).toBeLessThan(5.5 * light);
      if (dist(f.boss.x, f.boss.z, h.x, h.z) <= M.search.startRange) expect(nearest).toBeLessThanOrEqual(6);
      let behind = 0;
      const facing = yawFromDir(h.x - f.boss.x, h.z - f.boss.z);
      for (const s of open) {
        const d = dist(s.x, s.z, f.boss.x, f.boss.z);
        expect(d).toBeGreaterThanOrEqual(4);
        expect(d).toBeLessThanOrEqual(6);
        expect(f.game.world.isWalkable(s.x, s.z)).toBe(true);
        if (Math.abs(angleDiff(yawFromDir(s.x - f.boss.x, s.z - f.boss.z), facing)) > Math.PI / 2 + 1e-6) behind++;
        for (const o of open) if (o !== s) expect(dist(s.x, s.z, o.x, o.z)).toBeGreaterThanOrEqual(4);
      }
      expect(behind).toBeLessThanOrEqual(1);
    }
  });

  it('turns steadily towards the hero from one side and lights every place once', () => {
    const f = start();
    putHero(f, 0, 6);
    f.game.activeHero().dodgeActive = false;
    search(f);
    expect(until(f, () => f.boss.search.state === 'sweep')).toBeCloseTo(1.5, 1);
    const h = f.game.activeHero();
    const aside = angleDiff(yawFromDir(h.x - f.boss.x, h.z - f.boss.z), f.boss.search.dir);
    expect(Math.abs(aside)).toBeCloseTo(M.search.startAngle, 1);
    const lit = new Set<number>();
    let last = f.boss.search.dir;
    let sign = 0;
    for (;;) {
      for (let deg = 0; deg < 360; deg++) {
        if (Math.abs(angleDiff((deg * Math.PI) / 180, f.boss.search.dir)) <= f.boss.search.half) lit.add(deg);
      }
      h.dodgeActive = true;
      h.dodgeT = 0;
      tick(f);
      if (f.boss.search.state !== 'sweep') break;
      const turn = angleDiff(f.boss.search.dir, last);
      expect(Math.abs(turn)).toBeCloseTo(M.search.turnSpeed * FIXED_DT, 5);
      sign ||= Math.sign(turn);
      expect(Math.sign(turn)).toBe(sign);
      expect(sign).toBe(Math.sign(aside));
      last = f.boss.search.dir;
    }
    expect(f.boss.search.caught).toBe(false);
    expect(lit.size).toBe(360);
  });

  it('a full ambush knocks the moon out: 3.5 s stunned, 30% more damage for 6 s', () => {
    const f = start();
    putHero(f, 0, 5);
    search(f);
    hide(f);
    expect(ambushCharge(f.game)).toBe(1);
    strikeBoss(f);
    expect(f.boss.state).toBe('stunned');
    expect(f.boss.moon01).toBe(0);
    expect(f.boss.search.state).toBe('none');
    expect(f.audio.count('moonFall')).toBe(1);
    putHero(f, 0, 15);
    const hp = f.boss.hp;
    damageEnemy(f.game, f.boss, 100, null, 'melee');
    expect(hp - f.boss.hp).toBeCloseTo(130);
    const stunned = until(f, () => f.boss.state !== 'stunned');
    expect(stunned).toBeGreaterThan(2.9);
    expect(stunned).toBeLessThan(3.6);
    run(f, 2.6);
    expect(f.boss.moon01).toBe(1);
    const later = f.boss.hp;
    damageEnemy(f.game, f.boss, 100, null, 'melee');
    expect(later - f.boss.hp).toBeCloseTo(100);
  });

  it('a hasty ambush is only its damage', () => {
    const f = start();
    putHero(f, 0, 5);
    search(f);
    hide(f, 0.5);
    strikeBoss(f);
    expect(f.game.events.some((e) => e.type === 'ambush')).toBe(true);
    expect(f.boss.moon01).toBe(1);
    expect(f.boss.search.state).not.toBe('none');
  });

  it('caught by the light: three bursts of briars where the hero is, and the shades stay 2 s', () => {
    const f = start();
    putHero(f, 0, 9);
    search(f, 'sweep');
    until(f, () => f.boss.search.state === 'none');
    expect(f.boss.search.caught).toBe(true);
    const rule = getForestRule(f.game)!;
    const seen = new Map<number, { t: number; near: number }>();
    const hp = clearHurt(f);
    let t = 0;
    let openFor = 0;
    let hits = 0;
    let last = hp;
    const h = f.game.activeHero();
    while (t < 3.2) {
      f.boss.attackCd = 1e6;
      tick(f);
      t += FIXED_DT;
      for (const b of rule.briars) if (!seen.has(b.id)) seen.set(b.id, { t, near: dist(b.x, b.z, h.x, h.z) });
      if (searchShades(f).length > 0) openFor = t;
      if (h.hp < last) {
        hits++;
        expect(last - h.hp).toBeCloseTo(24);
        last = h.hp;
        h.invuln = 0;
      }
    }
    const list = [...seen.values()];
    expect(list).toHaveLength(3);
    for (const b of list) expect(b.near).toBeLessThan(0.6);
    expect(list[1]!.t - list[0]!.t).toBeCloseTo(0.6, 1);
    expect(list[2]!.t - list[1]!.t).toBeCloseTo(0.6, 1);
    expect(openFor).toBeCloseTo(2, 1);
    expect(hits).toBe(3);
  });

  it('passes over a hero who sleeps in the shade, then he snorts and goes on', () => {
    const f = start();
    putHero(f, 0, 5);
    search(f);
    hide(f, 0.5);
    f.boss.attackCd = 1e6;
    until(f, () => f.boss.search.state === 'none');
    expect(f.boss.search.caught).toBe(false);
    expect(f.boss.moon01).toBe(1);
    run(f, 0.1);
    expect(heroHidden(f.game)).toBe(false);
    until(f, () => f.boss.state === 'idle', 1);
  });

  it('does not catch a dodging hero', () => {
    const f = start();
    putHero(f, 0, 9);
    search(f, 'sweep');
    const h = f.game.activeHero();
    while (f.boss.search.state === 'sweep') {
      h.dodgeActive = true;
      h.dodgeT = 0;
      h.dodgePerfectDone = true;
      tick(f);
    }
    expect(f.boss.search.caught).toBe(false);
  });

  it('starts no other attack, and comes every 16 s', () => {
    const f = start();
    putHero(f, 0, 6);
    f.timers.searchT = 0;
    until(f, () => f.boss.search.state === 'lift');
    expect(f.timers.searchT).toBeCloseTo(16, 1);
    f.boss.attackCd = 0;
    f.shapes.length = 0;
    hide(f, 1);
    until(f, () => f.boss.search.state === 'none');
    expect(f.shapes).toHaveLength(0);
  });
});

describe('a slow melee hero', () => {
  it('reaches the nearest shade, waits and strikes in time from every start position', () => {
    const failed: string[] = [];
    let n = 0;
    for (const [bx, bz] of [
      [0, 0],
      [14, 0],
      [-9, -11],
      [2, -14],
    ] as const) {
      for (const r of [2.8, 6, 10, 16, 24]) {
        for (let k = 0; k < 8; k++) {
          const f = start(['honeyguard', 'cinderKit', 'rippleDrake'], n + 1);
          f.boss.x += bx;
          f.boss.z += bz;
          const a = (k / 8) * Math.PI * 2 + 0.2;
          const x = f.boss.x + Math.sin(a) * r;
          const z = f.boss.z + Math.cos(a) * r;
          if (dist(x, z, f.game.arenaCenterX, f.game.arenaCenterZ) > f.game.arenaRadius - 0.6) continue;
          if (SOLIDS.some((c) => dist(x, z, c.x, c.z) < c.r + 0.8)) continue;
          n++;
          putHero(f, x - f.boss.x, z - f.boss.z);
          expect(f.game.activeHero().speed).toBe(6);
          search(f);
          if (!walkHideStrike(f)) failed.push(`${bx},${bz} r${r} k${k}`);
        }
      }
    }
    expect(n).toBeGreaterThan(90);
    expect(failed).toEqual([]);
  });
});

/** Plays with the stick and the button only. */
function walkHideStrike(f: Fight): boolean {
  const { game, frame, boss } = f;
  const h = game.activeHero();
  const goal = [...searchShades(f)].sort((a, b) => dist(a.x, a.z, h.x, h.z) - dist(b.x, b.z, h.x, h.z))[0]!;
  let ready = false;
  for (let i = 0; i < 9 / FIXED_DT; i++) {
    if (boss.moon01 < 1) return true;
    if (boss.search.state === 'none') return false;
    ready ||= ambushCharge(game) >= 1;
    const to = ready ? boss : goal;
    const d = dist(h.x, h.z, to.x, to.z);
    const go = d > (ready ? 3.6 : 0.4);
    frame.moveX = go ? (to.x - h.x) / d : 0;
    frame.moveZ = go ? (to.z - h.z) / d : 0;
    frame.attackPressed = ready && !go;
    tick(f);
  }
  return false;
}

describe('outside the search', () => {
  it('an ambush breaks off the attack he warns of, at most every 6 s', () => {
    const f = start();
    const spring = (): void => {
      putHero(f, 0, 3.4);
      attack(f, 'swipe');
      const h = f.game.activeHero();
      h.invuln = 5;
      const cast = f.game.newCast(h, 'attack');
      void cast;
    };
    spring();
    const rule = getForestRule(f.game)!;
    const h = f.game.activeHero();
    const ambush = (): void => {
      (rule.hide as { state: string; charge: number }).state = 'hidden';
      (rule.hide as { state: string; charge: number }).charge = 0.5;
      const id = f.game.newCast(h, 'attack');
      damageEnemy(f.game, f.boss, 5, null, 'melee', { heroHit: true, castId: id, dirX: 0, dirZ: -1 });
    };
    ambush();
    tick(f);
    tick(f);
    expect(f.boss.state).toBe('recovery');
    expect(f.vfx.stats.activeTelegraphs).toBe(0);
    expect(f.boss.moon01).toBe(1);
    attack(f, 'swipe');
    h.invuln = 5;
    ambush();
    tick(f);
    tick(f);
    expect(f.boss.state).toBe('telegraph');
  });

  it('phase 2: two Duskpaws join, and again after 20 s when none is left', () => {
    const f = start();
    putHero(f, 0, 6);
    f.boss.hp = f.boss.maxHp * 0.59;
    until(f, () => f.boss.phase === 2);
    const paws = () => f.game.enemies.filter((e) => e.wild === 'duskpaw');
    expect(paws()).toHaveLength(2);
    f.game.god = true;
    f.timers.searchT = f.timers.diveT = 1e6;
    until(f, () => f.boss.state === 'idle');
    f.boss.attackCd = 1e6;
    for (const e of paws()) {
      e.graceT = 0;
      damageEnemy(f.game, e, 1e6, null, 'melee');
    }
    expect(paws()).toHaveLength(0);
    const t = until(f, () => paws().length > 0, 30);
    expect(t).toBeGreaterThan(18);
    expect(t).toBeLessThan(20.1);
  });

  it('his Duskpaws pounce for 24, wild ones for more', () => {
    const f = start();
    putHero(f, 0, 6);
    f.boss.hp = f.boss.maxHp * 0.59;
    until(f, () => f.boss.phase === 2);
    until(f, () => f.boss.state === 'idle');
    f.timers.searchT = f.timers.diveT = 1e6;
    f.boss.attackCd = 1e6;
    const h = f.game.activeHero();
    h.hp = h.maxHp = 5000;
    let last = h.hp;
    const hits: number[] = [];
    for (let t = 0; t < 12; t += FIXED_DT) {
      f.boss.attackCd = 1e6;
      f.game.stepFixed(FIXED_DT);
      if (h.hp < last - 1) hits.push(last - h.hp);
      last = h.hp;
    }
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) expect(hit).toBeCloseTo(24);
    expect(TUNING.enemies.duskpaw.pounceDamage).toBeGreaterThan(24);
  });

  it('phase 2: he sinks untouchable and rises behind the hero in exactly the circle shown', () => {
    for (const stay of [true, false]) {
      const f = start();
      putHero(f, 0, 6);
      toPhase(f, 2);
      const h = f.game.activeHero();
      h.yaw = 1.1;
      f.timers.diveT = 0;
      until(f, () => f.boss.dive.state === 'sink');
      const hp = f.boss.hp;
      damageEnemy(f.game, f.boss, 50, null, 'melee', { heroHit: true });
      expect(f.boss.hp).toBe(hp);
      expect(until(f, () => f.boss.dive.state === 'rise')).toBeCloseTo(0.8, 1);
      const D = f.boss.dive;
      expect(f.shapes.at(-1)).toEqual({ kind: 'circle', x: D.x, z: D.z, radius: 3.5 });
      expect(Math.abs(angleDiff(yawFromDir(D.x - h.x, D.z - h.z), h.yaw + Math.PI))).toBeLessThan(0.1);
      damageEnemy(f.game, f.boss, 50, null, 'melee', { heroHit: true });
      expect(f.boss.hp).toBe(hp);
      if (!stay) {
        const out = 3.5 + h.radius * 0.5 + 0.05;
        const a = yawFromDir(h.x - D.x, h.z - D.z);
        h.x = D.x + Math.sin(a) * out;
        h.z = D.z + Math.cos(a) * out;
      }
      const before = clearHurt(f);
      expect(until(f, () => f.boss.dive.state === 'none')).toBeCloseTo(0.9, 1);
      expect(before - h.hp).toBeCloseTo(stay ? 26 : 0);
      damageEnemy(f.game, f.boss, 50, null, 'melee', { heroHit: true });
      expect(f.boss.hp).toBeLessThan(hp);
      expect(f.timers.diveT).toBeGreaterThan(1e5 - 1e6);
    }
  });

  it('a phase waits until the search is over', () => {
    const f = start();
    putHero(f, 0, 5);
    search(f);
    hide(f, 0.5);
    damageEnemy(f.game, f.boss, f.boss.maxHp * 0.5, null, 'melee');
    run(f, 0.2);
    expect(f.boss.phase).toBe(1);
    until(f, () => f.boss.phase === 2);
    expect(f.boss.search.state).toBe('none');
  });
});

describe('his shadow', () => {
  it('searches beside him in phase 3 with a light of its own', () => {
    const f = start();
    f.boss.x += 9;
    putHero(f, -5, 0);
    search(f);
    expect(f.boss.shadow.alive).toBe(false);
    until(f, () => f.boss.state === 'idle', 20);
    toPhase(f, 3);
    f.timers.searchT = 0;
    until(f, () => f.boss.search.state === 'lift');
    expect(f.timers.searchT).toBeCloseTo(14, 1);
    const s = f.boss.shadow;
    expect(s.alive).toBe(true);
    expect(dist(s.x, s.z, f.boss.x, f.boss.z)).toBeGreaterThanOrEqual(M.shadow.minGap - 1e-6);
    until(f, () => f.boss.search.state === 'sweep');
    const h = f.game.activeHero();
    let byHim = 0;
    until(
      f,
      () => {
        if (f.boss.search.state === 'none') return true;
        h.x = s.x + Math.sin(s.dir) * 3;
        h.z = s.z + Math.cos(s.dir) * 3;
        const off = angleDiff(yawFromDir(h.x - f.boss.x, h.z - f.boss.z), f.boss.search.dir);
        byHim = Math.abs(off) <= M.search.half ? byHim + 1 : 0;
        return false;
      },
      3
    );
    expect(byHim).toBe(0);
    expect(f.boss.search.caught).toBe(true);
    expect(s.alive).toBe(false);
  });

  it('pops when a hero strikes it and costs no ambush; auto-aim prefers the real one', () => {
    const f = start();
    putHero(f, 0, 5);
    toPhase(f, 3);
    putHero(f, 0, 5);
    expect(moonthiefAimProps(f.game)).toHaveLength(0);
    search(f);
    const s = f.boss.shadow;
    const props = moonthiefAimProps(f.game);
    expect(props).toHaveLength(1);
    expect(props[0]).toMatchObject({ x: s.x, z: s.z });
    expect(props[0]!.id).toBeLessThan(0);
    expect(moonthiefAimProps(f.game)).toBe(props);
    expect(moonthiefAimBias(f.game, f.boss)).toBe(0);
    hide(f);
    expect(moonthiefAimBias(f.game, f.boss)).toBeLessThan(-5);
    expect(moonthiefStrike(f.game, s.x, s.z, 1, { ...HIT, heroHit: false })).toBe(false);
    expect(moonthiefStrike(f.game, s.x + 9, s.z, 1, HIT)).toBe(false);
    expect(f.game.damageCrystalsAt(s.x, s.z, 1, 10, HIT)).toBe(true);
    expect(s.alive).toBe(false);
    expect(f.vfx.stats.burstNames.get('shadeBurst')).toBeGreaterThan(0);
    expect(heroHidden(f.game)).toBe(true);
    expect(ambushCharge(f.game)).toBe(1);
    expect(moonthiefAimProps(f.game)).toHaveLength(0);
    strikeBoss(f);
    expect(f.boss.moon01).toBe(0);
  });
});

function everythingGone(f: Fight): void {
  const { boss, game } = f;
  expect(f.vfx.stats.activeTelegraphs).toBe(0);
  expect(boss.search.state).toBe('none');
  expect(boss.shadow.alive).toBe(false);
  expect(boss.dive.state).toBe('none');
  expect(game.projectiles.filter((p) => p.source === 'wisp' && !p.dead)).toHaveLength(0);
  expect(game.enemies.filter((e) => e.wild === 'duskpaw')).toHaveLength(0);
  expect(getForestRule(game)!.briars).toHaveLength(0);
  expect(searchShades(f)).toHaveLength(0);
  expect(forestHazards(game).briars.some((b) => b.active)).toBe(false);
  expect(forestHazards(game).dust.some((b) => b.active)).toBe(false);
}

describe('when it is over', () => {
  const moments: Record<string, (f: Fight) => void> = {
    'a warning': (f) => attack(f, 'briarLine'),
    wisps: (f) => {
      attack(f, 'wisps');
      until(f, () => f.boss.state === 'recovery');
      f.game.spawnEnemy('duskpaw', f.boss.x, f.boss.z + 3);
    },
    'the search': (f) => search(f),
    'the chase': (f) => {
      putHero(f, 0, 9);
      search(f, 'sweep');
      until(f, () => f.boss.search.caught);
      run(f, 0.7);
    },
    'the dive': (f) => {
      f.timers.diveT = 0;
      until(f, () => f.boss.dive.state === 'rise');
    },
  };
  for (const [name, prepare] of Object.entries(moments)) {
    it(`leaves nothing behind, freed or left during ${name}`, () => {
      for (const freed of [true, false]) {
        const f = start();
        putHero(f, 0, 6);
        toPhase(f, 3);
        putHero(f, 0, 6);
        prepare(f);
        if (freed) {
          f.boss.graceT = f.boss.invulnT = 0;
          damageEnemy(f.game, f.boss, 1e6, null, 'melee');
          expect(f.game.mode).toBe('victory');
          expect(f.boss.moon01).toBe(1);
          everythingGone(f);
        }
        f.game.dispose();
        if (!freed) for (const e of [...f.game.enemies]) if (!e.isBoss) expect(e.telegraph).toBeNull();
        expect(f.vfx.stats.activeTelegraphs).toBe(0);
        expect(f.boss.search.state).toBe('none');
        expect(f.boss.shadow.alive).toBe(false);
      }
    });
  }
});

describe('two hundred seconds', () => {
  it('never keeps him standing longer than his longest state, and stays on the ground', () => {
    const kinds = new Set<string>();
    for (const [seed, phase] of [
      [3, 1],
      [4, 3],
    ] as const) {
      const f = start(HERO_ORDER, seed);
      const { game, boss, frame } = f;
      putHero(f, 0, 6);
      if (phase === 3) toPhase(f, 3);
      boss.attackCd = 0;
      Object.assign(f.timers, { searchT: 16, diveT: phase === 3 ? 12 : 1e6 });
      const walk = mulberry32(seed);
      let still = 0;
      let longest = 0;
      let searches = 0;
      let was = 'none';
      for (let i = 0; i < 200 / FIXED_DT; i++) {
        if (i % 50 === 0) {
          const a = walk() * Math.PI * 2;
          frame.moveX = Math.sin(a);
          frame.moveZ = Math.cos(a);
        }
        const { x, z } = boss;
        tick(f);
        if (boss.attackKind) kinds.add(boss.attackKind);
        if (boss.search.state === 'lift' && was !== 'lift') {
          searches++;
          expect(searchShades(f)).toHaveLength(3);
        }
        was = boss.search.state;
        const moved = dist(x, z, boss.x, boss.z);
        still = moved > 0.002 ? 0 : still + FIXED_DT;
        longest = Math.max(longest, still);
        expect(dist(boss.x, boss.z, game.arenaCenterX, game.arenaCenterZ)).toBeLessThanOrEqual(game.arenaRadius);
        for (const c of SOLIDS) expect(dist(boss.x, boss.z, c.x, c.z)).toBeGreaterThan(c.r);
      }
      const { liftTime, sweepTime, caughtGap, caughtWarn } = M.search;
      expect(longest).toBeLessThan(liftTime + sweepTime + caughtGap * 2 + caughtWarn + 0.3);
      expect(searches).toBeGreaterThanOrEqual(9);
      expect(boss.hp).toBeGreaterThan(0);
    }
    for (const k of ['swipe', 'wisps', 'briarLine', 'dive']) expect(kinds).toContain(k);
  }, 30_000);

  it('is the boss of the forest: 7800 health, steadfast', () => {
    expect(stageById('forest').boss).toBe(MOONTHIEF);
    expect(MOONTHIEF.steadfast).toBe(true);
    expect(start().boss.maxHp).toBe(7800);
    expect(M.phase3GapFactor).toBeGreaterThanOrEqual(0.88);
  });
});
