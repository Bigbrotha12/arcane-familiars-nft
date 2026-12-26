import type { SfxName, TelegraphShape, TelegraphView, VfxName } from '../../core/contracts.ts';
import { damageHero, sfx } from '../combat.ts';
import type { HeroDamageResult } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import {
  ENEMY_COLORS,
  beginEnemyRecovery,
  faceTarget,
  moveEnemy,
  registerWild,
  startEnemyTelegraph,
  targetPos,
} from '../enemies.ts';
import { onLine } from '../forest/enemies.ts';
import type { Game } from '../sim.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { dist, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { inkSplash, wipeWord } from './shared.ts';
import { WILD_TUNING } from './tuning-enemies.ts';

/** Quillcoil's signature: three splashes in the order they land. */
export interface QuillSignature {
  readonly x: readonly number[];
  readonly z: readonly number[];
  radius: number;
  /** How many have landed. */
  landed: number;
  /** Seconds since the quill began to draw. */
  t: number;
}

/** Glyphstone's board, rows along z, cells along x; it lies square to the hall. */
export interface GlyphBoard {
  x: number;
  z: number;
  cell: number;
  pattern: 'cross' | 'x';
  /** Nine cells, x first. */
  readonly lit: readonly boolean[];
}

/** Foldwing's two blades. They start at x, z and are `out` metres along both lines. */
export interface FoldBlades {
  active: boolean;
  x: number;
  z: number;
  readonly dirs: readonly number[];
  length: number;
  width: number;
  out: number;
  back: boolean;
  /** Seconds since they were thrown. */
  t: number;
}

interface WildState {
  rng: Rng;
  sign: QuillSignature & { x: number[]; z: number[] };
  board: GlyphBoard & { lit: boolean[] };
  blades: FoldBlades & { dirs: number[] };
  bladeDamage: number;
  /** This leg of the blades has struck. */
  legHit: boolean;
}

const states = new WeakMap<EnemyState, WildState>();

function stateOf(game: Game, e: EnemyState): WildState {
  let s = states.get(e);
  if (!s) {
    s = {
      rng: mulberry32(((game.seed + e.id * 7919) ^ 0x51c8a3d) >>> 0),
      sign: { x: [0, 0, 0], z: [0, 0, 0], radius: 0, landed: 0, t: 0 },
      board: {
        x: 0,
        z: 0,
        cell: 0,
        pattern: 'x',
        lit: [false, false, false, false, false, false, false, false, false],
      },
      blades: { active: false, x: 0, z: 0, dirs: [0, 0], length: 0, width: 0, out: 0, back: false, t: 0 },
      bladeDamage: TUNING.enemies.foldwing.bladeDamage,
      legHit: false,
    };
    states.set(e, s);
  }
  return s;
}

/** The signature a Quillcoil is writing, or null. */
export function quillSignature(e: EnemyState): QuillSignature | null {
  return e.attackKind === 'splash' ? (states.get(e)?.sign ?? null) : null;
}

/** The board a Glyphstone has raised, or null. */
export function glyphBoard(e: EnemyState): GlyphBoard | null {
  return e.state === 'telegraph' && e.attackKind === 'board' ? (states.get(e)?.board ?? null) : null;
}

/** The blades a Foldwing has marked or thrown, or null. */
export function foldBlades(e: EnemyState): FoldBlades | null {
  return e.attackKind === 'blades' ? (states.get(e)?.blades ?? null) : null;
}

/** Lets one Foldwing cut for another damage than its kind. */
export function setBladeDamage(game: Game, e: EnemyState, damage: number): void {
  stateOf(game, e).bladeDamage = damage;
}

/** Several warnings that live and die as one. */
class TelegraphGroup implements TelegraphView {
  private readonly parts: (TelegraphView | null)[];
  /** How soon each part is full, as a factor on the progress of the group. */
  private readonly rates: readonly number[];

  constructor(parts: TelegraphView[], rates: readonly number[]) {
    this.parts = parts;
    this.rates = rates;
  }

  setProgress(t: number): void {
    for (let i = 0; i < this.parts.length; i++) this.parts[i]?.setProgress(Math.min(1, t * (this.rates[i] ?? 1)));
  }

  drop(i: number): void {
    this.parts[i]?.destroy();
    this.parts[i] = null;
  }

  destroy(): void {
    for (let i = 0; i < this.parts.length; i++) this.drop(i);
  }
}

const NO_RATES: readonly number[] = [];

function areaMul(e: EnemyState): number {
  return e.elite ? WILD_TUNING.eliteArea : 1;
}

function misses(e: EnemyState, s: WildState): boolean {
  return e.missT > 0 && s.rng() < TUNING.react.steam.missChance;
}

function dropWarning(e: EnemyState): void {
  e.telegraph?.destroy();
  e.telegraph = null;
}

function rest(e: EnemyState, s: WildState, seconds: number, cooldown: number): void {
  beginEnemyRecovery(e, seconds);
  e.attackKind = null;
  e.attackCd = cooldown * (0.85 + s.rng() * 0.35);
}

function burst(game: Game, name: VfxName, x: number, z: number, radius: number): void {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.2, z), { radius });
}

/** Marks several shapes at once and starts the warning. */
function warn(
  game: Game,
  e: EnemyState,
  kind: string,
  seconds: number,
  shapes: readonly TelegraphShape[],
  dir: number,
  sound: SfxName,
  rates: readonly number[] = NO_RATES
): void {
  startEnemyTelegraph(game, e, kind, seconds, shapes[0]!, dir);
  e.telegraph = groupOf(game, shapes, rates, e.telegraph!);
  sfx(game, sound, e.x, e.z, 0.35, 1.2);
}

function groupOf(
  game: Game,
  shapes: readonly TelegraphShape[],
  rates: readonly number[],
  first?: TelegraphView
): TelegraphGroup {
  const group = new TelegraphGroup(
    shapes.map((shape, i) => (i === 0 && first ? first : game.vfx.telegraph(shape, true))),
    rates
  );
  group.setProgress(0);
  return group;
}

/** Walks up, backs off, or circles its target between the two distances. */
function roam(
  game: Game,
  e: EnemyState,
  tx: number,
  tz: number,
  min: number,
  max: number,
  turnRate: number,
  dt: number
): void {
  const dx = tx - e.x;
  const dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  const step = e.speed * (e.slowT > 0 ? e.slowFactor : 1) * dt;
  faceTarget(e, tx, tz, dt, turnRate);
  let along = 0;
  let side = 0;
  if (d > max) along = step;
  else if (d < min) along = -step * 0.8;
  else side = (e.id % 2 === 0 ? 1 : -1) * step * 0.6;
  moveEnemy(game, e, (dx / d) * along - (dz / d) * side, (dz / d) * along + (dx / d) * side, dt);
}

function strike(
  game: Game,
  e: EnemyState,
  s: WildState,
  damage: number,
  source: string,
  knockback: number,
  fromX: number,
  fromZ: number
): HeroDamageResult | null {
  if (misses(e, s)) return null;
  const h = game.activeHero();
  const dx = h.x - fromX;
  const dz = h.z - fromZ;
  const d = Math.hypot(dx, dz) || 1;
  return damageHero(game, h, damage, source, { dirX: dx / d, dirZ: dz / d, knockback, attackerId: e.id });
}

// ---------------------------------------------------------------- Quillcoil

const SPLASHES = 3;
const Q = TUNING.enemies.quillcoil;
const SIGN_TIME = Q.splashTelegraph + Q.splashGap * (SPLASHES - 1);
/** The group runs on the time to the last splash; each circle is full when its own lands. */
const SPLASH_RATES = Array.from({ length: SPLASHES }, (_, i) => SIGN_TIME / (Q.splashTelegraph + Q.splashGap * i));

function updateQuillcoilIdle(game: Game, e: EnemyState, dt: number): void {
  const W = WILD_TUNING.quillcoil;
  const tgt = targetPos(game, e);
  const d = dist(tgt.x, tgt.z, e.x, e.z);
  e.y = 0;
  if (e.attackCd > 0 || d > W.range || !game.requestToken(e)) {
    roam(game, e, tgt.x, tgt.z, W.keepMin, W.keepMax, 8, dt);
    return;
  }
  const { sign } = stateOf(game, e);
  const dir = yawFromDir(tgt.x - e.x, tgt.z - e.z);
  const ux = Math.sin(dir);
  const uz = Math.cos(dir);
  const swing = W.swing * (e.attackSeq % 2 === 0 ? 1 : -1);
  sign.radius = Q.splashRadius * areaMul(e);
  sign.landed = 0;
  sign.t = 0;
  for (let i = 0; i < SPLASHES; i++) {
    const back = (SPLASHES - 1 - i) * W.step;
    const side = Math.sin((i / (SPLASHES - 1)) * Math.PI) * swing;
    sign.x[i] = tgt.x - ux * back + uz * side;
    sign.z[i] = tgt.z - uz * back - ux * side;
  }
  const shapes = sign.x.map((x, i) => ({ kind: 'circle', x, z: sign.z[i]!, radius: sign.radius }) as const);
  warn(game, e, 'splash', Q.splashTelegraph, shapes, dir, 'waterCast', SPLASH_RATES);
}

function landSplash(game: Game, e: EnemyState, s: WildState): void {
  const i = s.sign.landed++;
  const x = s.sign.x[i]!;
  const z = s.sign.z[i]!;
  const { radius } = s.sign;
  if (e.telegraph instanceof TelegraphGroup) e.telegraph.drop(i);
  burst(game, 'inkSplash', x, z, radius);
  sfx(game, 'waterBurst', x, z, 0.4, 0.85 + i * 0.12);
  const h = game.activeHero();
  if (!h.down && dist(h.x, h.z, x, z) <= radius + h.radius * 0.5) {
    if (strike(game, e, s, Q.splashDamage, 'inkSplash', WILD_TUNING.quillcoil.knockback, x, z) === 'hit') {
      wipeWord(game);
    }
  }
  inkSplash(game, x, z, radius, Q.inkTime);
}

const QUILLCOIL: WildBehaviour = {
  color: ENEMY_COLORS.quillcoil,
  hoverY: 0,
  updateIdle: updateQuillcoilIdle,
  resolveAttack(game: Game, e: EnemyState): void {
    const s = stateOf(game, e);
    s.sign.t = Q.splashTelegraph;
    e.state = 'charge';
    e.stateT = 0;
    setAnim(e.anim, 'attack1', SIGN_TIME - Q.splashTelegraph);
    landSplash(game, e, s);
  },
  updateCharge(game: Game, e: EnemyState, dt: number): void {
    const s = stateOf(game, e);
    s.sign.t += dt;
    moveEnemy(game, e, 0, 0, dt);
    e.telegraph?.setProgress(s.sign.t / SIGN_TIME);
    if (s.sign.t + 1e-6 < Q.splashTelegraph + Q.splashGap * s.sign.landed) return;
    landSplash(game, e, s);
    if (s.sign.landed < SPLASHES) return;
    dropWarning(e);
    rest(e, s, Q.restTime, Q.attackCooldown);
  },
};

// ---------------------------------------------------------------- Glyphstone

const CROSS = [1, 3, 4, 5, 7];
const DIAGONALS = [0, 2, 4, 6, 8];

/** Another board lies where this one would: together they would leave no square to stand on. */
function boardTaken(game: Game, e: EnemyState, x: number, z: number, cell: number): boolean {
  for (let i = 0; i < game.enemies.length; i++) {
    const o = game.enemies[i]!;
    const other = o === e || o.wild !== 'glyphstone' ? null : glyphBoard(o);
    if (!other) continue;
    const reach = (cell + other.cell) * 1.5;
    if (Math.abs(other.x - x) < reach && Math.abs(other.z - z) < reach) return true;
  }
  return false;
}

function updateGlyphstoneIdle(game: Game, e: EnemyState, dt: number): void {
  const G = TUNING.enemies.glyphstone;
  const W = WILD_TUNING.glyphstone;
  const tgt = targetPos(game, e);
  const d = dist(tgt.x, tgt.z, e.x, e.z);
  e.y = 0;
  const cell = G.cell * areaMul(e);
  if (e.attackCd > 0 || d > W.range || boardTaken(game, e, tgt.x, tgt.z, cell) || !game.requestToken(e)) {
    roam(game, e, tgt.x, tgt.z, W.keepMin, W.keepMax, 5, dt);
    return;
  }
  const { board } = stateOf(game, e);
  board.x = tgt.x;
  board.z = tgt.z;
  board.cell = cell;
  board.pattern = board.pattern === 'cross' ? 'x' : 'cross';
  board.lit.fill(false);
  const shapes = (board.pattern === 'cross' ? CROSS : DIAGONALS).map((i) => {
    board.lit[i] = true;
    return {
      kind: 'line',
      x: board.x + ((i % 3) - 1) * cell,
      z: board.z + (Math.floor(i / 3) - 1.5) * cell,
      dir: 0,
      length: cell,
      width: cell,
    } as const;
  });
  warn(game, e, 'board', G.boardTelegraph, shapes, yawFromDir(tgt.x - e.x, tgt.z - e.z), 'tabletStamp');
}

/** The cell of the board under this point, or -1. */
export function boardCell(board: GlyphBoard, x: number, z: number): number {
  const cx = Math.floor((x - board.x) / board.cell + 1.5);
  const cz = Math.floor((z - board.z) / board.cell + 1.5);
  return cx < 0 || cx > 2 || cz < 0 || cz > 2 ? -1 : cz * 3 + cx;
}

const GLYPHSTONE: WildBehaviour = {
  color: ENEMY_COLORS.glyphstone,
  hoverY: 0,
  updateIdle: updateGlyphstoneIdle,
  resolveAttack(game: Game, e: EnemyState): void {
    const G = TUNING.enemies.glyphstone;
    const s = stateOf(game, e);
    const { board } = s;
    dropWarning(e);
    for (let i = 0; i < board.lit.length; i++) {
      if (!board.lit[i]) continue;
      const x = board.x + ((i % 3) - 1) * board.cell;
      const z = board.z + (Math.floor(i / 3) - 1) * board.cell;
      burst(game, 'fireBurst', x, z, board.cell / 2);
    }
    sfx(game, 'tabletStamp', board.x, board.z, 0.7, 0.9);
    setAnim(e.anim, 'attack1', 0.3);
    const h = game.activeHero();
    // Only the middle of the hero counts: a dark cell is safe over its whole width.
    const cell = boardCell(board, h.x, h.z);
    if (!h.down && cell >= 0 && board.lit[cell]) {
      strike(game, e, s, G.boardDamage, 'board', WILD_TUNING.glyphstone.knockback, e.x, e.z);
    }
    rest(e, s, G.restTime, G.attackCooldown);
  },
};

// ---------------------------------------------------------------- Foldwing

const FOLD_HOVER = 0.45;

function bladeShapes(blades: FoldBlades): TelegraphShape[] {
  const { x, z, length, width } = blades;
  return blades.dirs.map((dir) => ({ kind: 'line', x, z, dir, length, width }));
}

function updateFoldwingIdle(game: Game, e: EnemyState, dt: number): void {
  const F = TUNING.enemies.foldwing;
  const W = WILD_TUNING.foldwing;
  const tgt = targetPos(game, e);
  const d = dist(tgt.x, tgt.z, e.x, e.z);
  e.y = FOLD_HOVER + Math.sin(game.time * 4 + e.id) * 0.07;
  if (e.attackCd > 0 || d > W.range || !game.requestToken(e)) {
    roam(game, e, tgt.x, tgt.z, F.keepDistance - W.margin, F.keepDistance + W.margin, 8, dt);
    return;
  }
  const { blades } = stateOf(game, e);
  const dir = yawFromDir(tgt.x - e.x, tgt.z - e.z);
  blades.active = false;
  blades.x = e.x;
  blades.z = e.z;
  // One blade flies at the hero, the other beside them, left and right in turn.
  blades.dirs[0] = dir;
  blades.dirs[1] = dir + F.spread * (e.attackSeq % 2 === 0 ? 1 : -1);
  blades.length = F.bladeLength;
  blades.width = F.bladeWidth * areaMul(e);
  blades.out = 0;
  blades.back = false;
  blades.t = 0;
  warn(game, e, 'blades', F.bladeTelegraph, bladeShapes(blades), dir, 'paperFold');
}

function cut(game: Game, e: EnemyState, s: WildState, from: number, to: number): void {
  const { blades } = s;
  const h = game.activeHero();
  if (s.legHit || h.down) return;
  for (let i = 0; i < blades.dirs.length; i++) {
    const dir = blades.dirs[i]!;
    if (!onLine(h.x, h.z, h.radius * 0.5, blades.x, blades.z, dir, from, to, blades.width / 2)) continue;
    s.legHit = true;
    const way = blades.back ? 100 : -100;
    const fromX = h.x + Math.sin(dir) * way;
    const fromZ = h.z + Math.cos(dir) * way;
    strike(game, e, s, s.bladeDamage, 'paperBlade', WILD_TUNING.foldwing.knockback, fromX, fromZ);
    return;
  }
}

const FOLDWING: WildBehaviour = {
  color: ENEMY_COLORS.foldwing,
  hoverY: FOLD_HOVER,
  updateIdle: updateFoldwingIdle,
  resolveAttack(game: Game, e: EnemyState): void {
    const s = stateOf(game, e);
    dropWarning(e);
    // The same lines again: they fill until the blades turn back.
    e.telegraph = groupOf(game, bladeShapes(s.blades), NO_RATES);
    e.state = 'charge';
    e.stateT = 0;
    s.blades.active = true;
    s.legHit = false;
    setAnim(e.anim, 'attack1', 0.35);
    burst(game, 'pageBurst', e.x, e.z, 0.7);
    sfx(game, 'paperFold', e.x, e.z, 0.5, 1.4);
  },
  updateCharge(game: Game, e: EnemyState, dt: number): void {
    const F = TUNING.enemies.foldwing;
    const s = stateOf(game, e);
    const { blades } = s;
    e.y = FOLD_HOVER + Math.sin(game.time * 4 + e.id) * 0.07;
    moveEnemy(game, e, 0, 0, dt);
    blades.t += dt;
    e.telegraph?.setProgress(blades.t / F.returnDelay);
    const before = blades.out;
    if (!blades.back) {
      blades.out = Math.min(blades.length, blades.t * F.bladeSpeed);
      if (before < blades.length) cut(game, e, s, before, blades.out);
      if (blades.t < F.returnDelay) return;
      blades.back = true;
      s.legHit = false;
      sfx(game, 'paperFold', e.x, e.z, 0.4, 1.7);
      return;
    }
    blades.out = Math.max(0, blades.length - (blades.t - F.returnDelay) * F.bladeSpeed);
    cut(game, e, s, blades.out, before);
    if (blades.out > 0) return;
    blades.active = false;
    dropWarning(e);
    rest(e, s, F.recovery, F.attackCooldown);
  },
};

export function registerArchiveWilds(): void {
  registerWild('quillcoil', QUILLCOIL);
  registerWild('glyphstone', GLYPHSTONE);
  registerWild('foldwing', FOLDWING);
}
