import type { HudState } from '../../core/contracts.ts';
import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';

export type ShadeKind = 'combo' | 'old' | 'dodge' | 'kit' | 'search';
export type ShadePhase = 'opening' | 'open' | 'sinking' | 'burst' | 'resting';

/** Plain state of one patch of shade. Only 'open' hides; 'sinking' and 'burst' are for the view. */
export interface Shade {
  id: number;
  x: number;
  z: number;
  radius: number;
  kind: ShadeKind;
  state: ShadePhase;
  /** Seconds in the current state. */
  t: number;
  /** 0..1 of its life; 1 for old and search shades while open. While 'resting' it fills from 0 to 1. */
  left: number;
}

export interface OpenShadeOpts {
  radius?: number;
  /** How long it stays open; for a search shade, how long after the search is over, 0 when absent. Old shades ignore it. */
  seconds?: number;
  /** Seconds in 'opening' before it hides anybody. */
  delay?: number;
}

export type HidePhase = 'seen' | 'entering' | 'hidden' | 'grace' | 'lockout';

export interface HideView {
  state: HidePhase;
  /** Seconds in the current state. */
  t: number;
  /** 0..1, how far the eyes are open. */
  charge: number;
  /** The shade the hero hides in, or 0. */
  shadeId: number;
  /** Where the hero vanished: what the enemies believe in. */
  x: number;
  z: number;
}

export interface GazeView {
  /** 'lock' is the warning: the ring stands still and the briars come when `t` reaches the warning time. */
  state: 'idle' | 'follow' | 'lock';
  x: number;
  z: number;
  t: number;
}

export interface GazeOpts {
  /** Seconds it follows before it stops; 0 warns at once where it starts. */
  follow?: number;
}

export interface BriarOpts {
  /** Seconds of red warning before they burst; 0 or absent bursts now. */
  warn?: number;
  /** Damage to the active hero; 0 spares them. */
  heroDamage?: number;
  /** Damage to wild familiars, never below the taming threshold; 0 spares them. */
  enemyDamage?: number;
  /** Seconds of root for wild familiars. */
  root?: number;
  /** Id of the enemy or boss they belong to, for the perfect dodge. */
  attackerId?: number;
}

/** A round patch of briars, first as a warning, then burst; it withers after a second. */
export interface BriarView {
  id: number;
  x: number;
  z: number;
  radius: number;
  state: 'warn' | 'burst';
  t: number;
  /** Length of the warning, for its fill. */
  warn: number;
}

export interface DoorView {
  state: 'awake' | 'dozing' | 'open';
  t: number;
}

/** `charge01` is 1 for a full ambush. Runs once per ambush, after its extra damage, also when that defeated the target. */
export type AmbushListener = (game: Game, target: EnemyState, charge01: number) => void;

export interface ForestRuleLike {
  readonly shades: readonly Shade[];
  readonly hide: HideView;
  readonly gaze: GazeView;
  readonly briars: readonly BriarView[];
  readonly door: DoorView;
  openShade(game: Game, x: number, z: number, kind: ShadeKind, opts?: OpenShadeOpts): Shade | null;
  burstShade(game: Game, shade: Shade): void;
  burstAllShades(game: Game): void;
  heroHidden(game: Game): boolean;
  heroVeiled(game: Game): boolean;
  ambushCharge(game: Game): number;
  ambushArmed(game: Game): boolean;
  setSearching(game: Game, on: boolean): void;
  startGaze(game: Game, x: number, z: number, opts?: GazeOpts): void;
  burstBriars(game: Game, x: number, z: number, radius: number, opts?: BriarOpts): void;
  clearBriars(game: Game): void;
  onAmbush(listener: AmbushListener): () => void;
  hud(): HudState['shade'];
}

/** The forest rule of the running stage, or null anywhere else. */
export function getForestRule(game: { rule?: unknown } | null | undefined): ForestRuleLike | null {
  const rule = game?.rule;
  return rule && typeof rule === 'object' && 'shades' in rule && 'hide' in rule ? (rule as ForestRuleLike) : null;
}

/**
 * Opens shade at x, z or as near as solid ground allows. Null outside the forest and when there is no room.
 * A 'search' shade opens exactly at x, z: the caller has checked the ground.
 * At most three 'combo', 'dodge' and 'kit' shades lie open: a fourth sinks the oldest.
 */
export function openShade(game: Game, x: number, z: number, kind: ShadeKind, opts?: OpenShadeOpts): Shade | null {
  return getForestRule(game)?.openShade(game, x, z, kind, opts) ?? null;
}

/** Bursts it into moths. A hero hiding in it is seen again. Old shades rest and come back. */
export function burstShade(game: Game, shade: Shade): void {
  getForestRule(game)?.burstShade(game, shade);
}

export function burstAllShades(game: Game): void {
  getForestRule(game)?.burstAllShades(game);
}

/** The open shade that covers this point, or null. */
export function shadeAt(game: Game, x: number, z: number): Shade | null {
  const rule = getForestRule(game);
  if (!rule) return null;
  for (let i = 0; i < rule.shades.length; i++) {
    const s = rule.shades[i]!;
    if (s.state === 'open' && Math.hypot(x - s.x, z - s.z) <= s.radius) return s;
  }
  return null;
}

export function heroHidden(game: Game): boolean {
  return getForestRule(game)?.heroHidden(game) ?? false;
}

/** Hidden, or within 1.2 s of stepping out: the light of the Moonthief passes over them. */
export function heroVeiled(game: Game): boolean {
  return getForestRule(game)?.heroVeiled(game) ?? false;
}

/** 0..1, how strong an ambush begun now would be; 0 when none can be begun. */
export function ambushCharge(game: Game): number {
  return getForestRule(game)?.ambushCharge(game) ?? 0;
}

/** True while an attack begun now would be an ambush, or one already begun has not landed yet. */
export function ambushArmed(game: Game): boolean {
  return getForestRule(game)?.ambushArmed(game) ?? false;
}

/**
 * While on, 'search' shades never sink, hiding in them does not run out and leaves no lockout.
 * Turning it off lets them live out the `seconds` they were opened with.
 */
export function setSearching(game: Game, on: boolean): void {
  getForestRule(game)?.setSearching(game, on);
}

/** Starts the ring of light at x, z. Replaces one that is under way. */
export function startGaze(game: Game, x: number, z: number, opts?: GazeOpts): void {
  getForestRule(game)?.startGaze(game, x, z, opts);
}

/** Briars burst out of the ground, with their own red warning when `warn` is set. Damage defaults to the gaze's. */
export function burstBriars(game: Game, x: number, z: number, radius: number, opts?: BriarOpts): void {
  getForestRule(game)?.burstBriars(game, x, z, radius, opts);
}

/** Removes all briars and their warnings, also those of the gaze. */
export function clearBriars(game: Game): void {
  getForestRule(game)?.clearBriars(game);
}

/** Tells the listener about every ambush until the returned function is called or the rule is reset. */
export function onAmbush(game: Game, listener: AmbushListener): () => void {
  return getForestRule(game)?.onAmbush(listener) ?? (() => {});
}

/** Hiding on the HUD; null outside the forest. */
export function shadeHud(game: Game): HudState['shade'] {
  return getForestRule(game)?.hud() ?? null;
}
