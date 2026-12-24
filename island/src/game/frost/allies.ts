import { Vector3 } from 'three';
import type { Game } from '../sim.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { dist, yawFromDir } from '../util.ts';
import { damageEnemy, sfx, showDamageNumber } from '../combat.ts';
import { allyDamageStyle, chooseAllyTarget, registerAlly } from '../assist.ts';

const ALLY_COLORS: Record<FrostAllyKind, number> = {
  glinthare: 0xffe08a,
  hushowl: 0x6f8fe0,
  mammoss: 0x8fb35a,
};

type FrostAllyKind = 'glinthare' | 'hushowl' | 'mammoss';
type AllyAction = 'bound' | 'dive' | 'roll' | null;

interface FrostAllyState {
  kind: FrostAllyKind | null;
  act: AllyAction;
  t: number;
  dur: number;
  sx: number;
  sz: number;
  ex: number;
  ez: number;
  bx: number;
  bz: number;
}

const allyStates = new WeakMap<AssistState, FrostAllyState>();
const tmpPos = new Vector3();

function stateOf(a: AssistState): FrostAllyState {
  let s = allyStates.get(a);
  if (!s) {
    s = { kind: null, act: null, t: 0, dur: 0, sx: 0, sz: 0, ex: 0, ez: 0, bx: 0, bz: 0 };
    allyStates.set(a, s);
  }
  return s;
}

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

function levelMul(a: AssistState): number {
  return Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
}

function aimTarget(game: Game, a: AssistState): EnemyState | null {
  if (a.attackCd > 0) return null;
  const target = chooseAllyTarget(game, a);
  if (!target) return null;
  a.attackCd = TUNING.assist[a.wild].cooldown * (game.boons.has('bramblePact') ? TUNING.boons.brambleCooldownMul : 1);
  if (game.boons.has('bramblePact')) game.boonProc('bramblePact');
  a.attackSeq++;
  a.yaw = yawFromDir(target.x - a.x, target.z - a.z);
  return target;
}

function allyStrike(
  game: Game,
  a: AssistState,
  e: EnemyState,
  amount: number,
  knockback: number,
  dirX: number,
  dirZ: number
): number {
  if (e.wavering && game.enemies.some((o) => o !== e && isAliveTarget(o) && !o.wavering)) return 0;
  const dealt = damageEnemy(game, e, amount, null, 'assist', {
    knockback,
    dirX,
    dirZ,
    silentNumber: true,
    silentSound: true,
    noImpact: true,
    leaveAtOne: e.wavering,
  });
  if (dealt > 0) {
    tmpPos.set(e.x, e.y + e.height + 0.35, e.z);
    showDamageNumber(game, tmpPos, `${Math.round(dealt)}`, allyDamageStyle(a.wild));
  }
  return dealt;
}

function finishLanding(game: Game, a: AssistState, st: FrostAllyState): void {
  const kind = st.kind!;
  const C = TUNING.assist[kind];
  const amount = C.damage * levelMul(a);
  const py = game.world.heightAt(st.ex, st.ez);
  if (kind === 'glinthare') {
    game.vfx.burst('lightBurst', { x: st.ex, y: py + 0.3, z: st.ez } as never, { radius: C.radius });
    sfx(game, 'lightCast', st.ex, st.ez, 0.4, 1.15);
  } else if (kind === 'hushowl') {
    game.vfx.burst('windBurst', { x: st.ex, y: py + 0.35, z: st.ez } as never, { radius: C.radius });
    game.vfx.burst('snowPuff', { x: st.ex, y: py + 0.25, z: st.ez } as never, { radius: C.radius * 0.7 });
    sfx(game, 'owlDive', st.ex, st.ez, 0.45);
  } else {
    game.vfx.burst('earthBurst', { x: st.ex, y: py + 0.3, z: st.ez } as never, { radius: C.radius });
    game.vfx.burst('snowPuff', { x: st.ex, y: py + 0.2, z: st.ez } as never, { radius: C.radius * 0.8 });
    sfx(game, 'snowRoll', st.ex, st.ez, 0.45);
  }
  const list = game.enemies.slice();
  for (const e of list) {
    if (!isAliveTarget(e)) continue;
    if (dist(e.x, e.z, st.ex, st.ez) > C.radius + e.radius) continue;
    const dx = e.x - st.ex;
    const dz = e.z - st.ez;
    const l = Math.hypot(dx, dz) || 1;
    allyStrike(game, a, e, amount, kind === 'glinthare' ? 0.4 : 0.6, dx / l, dz / l);
    if (e.state === 'dead' || e.state === 'purified') continue;
    if (kind === 'glinthare') {
      e.mark = 'light';
      e.markT = TUNING.markDuration;
    } else if (kind === 'mammoss') {
      const slow = 'slow' in C ? C.slow : 0;
      const slowTime = 'slowTime' in C ? C.slowTime : 0;
      if (slow > 0 && slowTime > 0) {
        e.slowT = Math.max(e.slowT, slowTime);
        e.slowFactor = Math.min(e.slowFactor, 1 - slow);
      }
    }
  }
  st.act = null;
}

function updateFrostAlly(game: Game, a: AssistState, dt: number): void {
  const st = stateOf(a);
  const kind = a.wild as FrostAllyKind;
  st.kind = kind;
  if (st.act) {
    st.t += dt;
    const p = Math.min(1, st.t / Math.max(0.001, st.dur));
    if (st.act === 'bound' || st.act === 'dive') {
      const ease = st.act === 'bound' ? 1 - (1 - p) * (1 - p) : p * p;
      a.x = st.sx + (st.ex - st.sx) * ease;
      a.z = st.sz + (st.ez - st.sz) * ease;
    } else {
      // The snowball rolls ahead while Mammoss stays behind it.
      st.bx = st.sx + (st.ex - st.sx) * p;
      st.bz = st.sz + (st.ez - st.sz) * p;
    }
    if (p >= 1) finishLanding(game, a, st);
    return;
  }
  const target = aimTarget(game, a);
  if (!target) return;
  const C = TUNING.assist[kind];
  st.sx = a.x;
  st.sz = a.z;
  let tx = target.x;
  let tz = target.z;
  if (kind === 'mammoss') {
    const dx = tx - a.x;
    const dz = tz - a.z;
    const d = Math.hypot(dx, dz) || 1;
    // Stop the ball on the target when it is near, otherwise roll as far as the reach allows.
    const travel = Math.min(C.reach, d);
    tx = a.x + (dx / d) * travel;
    tz = a.z + (dz / d) * travel;
    game.moveEntity(a.x, a.z, tx - a.x, tz - a.z, 0.4);
    st.ex = game.moveResX;
    st.ez = game.moveResZ;
    st.bx = st.sx;
    st.bz = st.sz;
    st.dur = 0.26;
    setAnim(a.anim, 'cast', st.dur);
    sfx(game, 'snowRoll', a.x, a.z, 0.35);
  } else if (kind === 'hushowl') {
    game.moveEntity(a.x, a.z, tx - a.x, tz - a.z, 0.4);
    st.ex = game.moveResX;
    st.ez = game.moveResZ;
    st.dur = 0.24;
    setAnim(a.anim, 'leap', st.dur);
    sfx(game, 'windCast', a.x, a.z, 0.3, 1.2);
  } else {
    game.moveEntity(a.x, a.z, tx - a.x, tz - a.z, 0.4);
    st.ex = game.moveResX;
    st.ez = game.moveResZ;
    st.dur = TUNING.assist.lungeTime;
    setAnim(a.anim, 'leap', st.dur);
    sfx(game, 'lightCast', a.x, a.z, 0.3, 1.2);
  }
  a.yaw = yawFromDir(st.ex - st.sx, st.ez - st.sz);
  st.act = kind === 'glinthare' ? 'bound' : kind === 'hushowl' ? 'dive' : 'roll';
  st.t = 0;
}

function makeBehavior(kind: FrostAllyKind, role: string, hoverY: number): AllyBehaviour {
  return {
    color: ALLY_COLORS[kind],
    role,
    hoverY,
    update(game: Game, a: AssistState, dt: number): void {
      updateFrostAlly(game, a, dt);
    },
  };
}

export const FROST_ALLY_BEHAVIOURS: Record<FrostAllyKind, AllyBehaviour> = {
  glinthare: makeBehavior('glinthare', 'Joins you: bounds onto your target and marks it with light', 0),
  hushowl: makeBehavior('hushowl', 'Joins you: dives at your target', 0.35),
  mammoss: makeBehavior('mammoss', 'Joins you: snowballs your target and slows it', 0),
};

export function registerFrostAllies(): void {
  registerAlly('glinthare', FROST_ALLY_BEHAVIOURS.glinthare);
  registerAlly('hushowl', FROST_ALLY_BEHAVIOURS.hushowl);
  registerAlly('mammoss', FROST_ALLY_BEHAVIOURS.mammoss);
}

registerFrostAllies();
