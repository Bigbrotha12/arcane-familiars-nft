import type { Element, WorldLight } from '../../core/contracts.ts';
import { sfx } from '../combat.ts';
import { CavesRuleImpl } from '../caves/rule.ts';
import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { clamp, dist } from '../util.ts';
import { DARK } from './tuning.ts';

export const DARK_HINTS = [
  'Crystals burn out here. Always wake the next one',
  'Every combo leaves a spark of light behind',
  'Foes in the dark are tougher and hit harder. Light them up',
] as const;

/** Long enough to never run out within a run. */
const FOR_GOOD = 1e6;
const MAX_LIGHTS = 8;

interface Spark {
  x: number;
  z: number;
  left: number;
}

/** How much of a light with this radius reaches a place: whole up to half way, then fading to nothing. */
function reach(d: number, radius: number): number {
  const t = clamp((d / radius - 0.5) * 2, 0, 1);
  return 1 - t * t * (3 - 2 * t);
}

/** The second Caves: no light but what the heroes wake. */
export class DarkRule extends CavesRuleImpl {
  readonly sparks: Spark[] = [];
  wakes = 0;
  private freed = false;
  protected override readonly burnTime: number = DARK.burn;
  protected override readonly lightRadius: number = DARK.crystalRadius;
  private rest: number[] = [];
  private heroX = 0;
  private heroZ = 0;
  private readonly sparkLights: WorldLight[] = Array.from({ length: DARK.maxSparks }, () => ({
    x: 0,
    z: 0,
    radius: DARK.sparkRadius,
    intensity: 0,
  }));
  private readonly steps = DARK_HINTS.map((text) => ({ text, done: false }));

  hintSteps(): readonly { text: string; done: boolean }[] {
    return this.steps;
  }

  override reset(game: Game): void {
    super.reset(game);
    this.sparks.length = 0;
    this.wakes = 0;
    this.freed = false;
    this.rest = this.crystals.map(() => 0);
    for (const step of this.steps) step.done = false;
    this.followHero(game);
  }

  protected override canWake(index: number): boolean {
    return this.litT[index]! <= 0 && !(this.rest[index]! > 0);
  }

  override update(game: Game, dt: number): void {
    this.followHero(game);
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      this.sparks[i]!.left -= dt;
      if (this.sparks[i]!.left <= 0) this.sparks.splice(i, 1);
    }
    for (let i = 0; i < this.rest.length; i++) this.rest[i] = Math.max(0, this.rest[i]! - dt);
    const before = this.litT.map((t) => t > 0);
    // Set before the crystals burn down, so a hero beside one does not wake it in the same moment.
    for (let i = 0; i < before.length; i++) if (before[i] && this.litT[i]! <= dt) this.rest[i] = DARK.rest;
    super.update(game, dt);
    for (let i = 0; i < before.length; i++) {
      const lit = this.litT[i]! > 0;
      const c = this.crystals[i]!;
      if (lit && !before[i] && c.islet > 0) {
        this.wakes++;
        if (this.wakes >= 2) this.steps[0]!.done = true;
      } else if (!lit && before[i]) {
        sfx(game, 'crystalChime', c.x, c.z, 0.35, 0.55);
      }
      c.asleep = this.rest[i]! > 0;
    }
  }

  private followHero(game: Game): void {
    const hero = game.activeHero();
    this.heroX = hero.x;
    this.heroZ = hero.z;
  }

  gloomAt(x: number, z: number): number {
    if (this.freed) return 0;
    let light = reach(dist(x, z, this.heroX, this.heroZ), DARK.heroRadius);
    for (const l of this.lights) light = Math.max(light, reach(dist(x, z, l.x, l.z), l.radius) * l.intensity);
    return 1 - light;
  }

  isDark(x: number, z: number): boolean {
    return this.gloomAt(x, z) > 1 - DARK.darkBelow;
  }

  damageFactor(game: Game, x: number, z: number): number {
    if (!this.isDark(x, z)) return 1;
    const { boss } = game;
    return boss && boss.x === x && boss.z === z ? DARK.bossFactor : DARK.foeFactor;
  }

  strikeFactor(game: Game, attackerId: number): number {
    const e = game.enemies.find((foe) => foe.id === attackerId);
    return e && !e.isBoss && this.isDark(e.x, e.z) ? DARK.strikeFactor : 1;
  }

  aimBias(_game: Game, e: EnemyState): number {
    return this.isDark(e.x, e.z) ? DARK.aimPenalty : 0;
  }

  override onReaction(game: Game, x: number, z: number, element: Element): void {
    super.onReaction(game, x, z, element);
    if (game.mode !== 'playing') return;
    // Two foes hit by one swing set off two combos in nearly the same place: one spark is enough.
    const same = this.sparks.find((s) => dist(s.x, s.z, x, z) < 2);
    if (same) same.left = DARK.sparkTime;
    else {
      if (this.sparks.length >= DARK.maxSparks) this.sparks.shift();
      this.sparks.push({ x, z, left: DARK.sparkTime });
    }
    if (game.islet > 0) {
      if (this.steps[1]!.done) this.steps[2]!.done = true;
      this.steps[1]!.done = true;
    }
  }

  /** The Warden puts out the crystal that stands here. */
  snuffAt(_game: Game, x: number, z: number): void {
    const i = this.crystals.findIndex((c) => c.x === x && c.z === z);
    if (i < 0) return;
    this.litT[i] = 0;
    this.crystals[i]!.lit = 0;
    this.rest[i] = DARK.snuffedRest;
  }

  /** A won island keeps its light. */
  override onArenaCleared(game: Game, islet: number): void {
    super.onArenaCleared(game, islet);
    this.lightForGood(islet);
  }

  /** The lights go on again in the whole cavern. */
  override onBossFreed(game: Game): void {
    super.onBossFreed(game);
    this.lightForGood(4);
    this.freed = true;
    game.world.setNight?.(0);
  }

  private lightForGood(islet: number): void {
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]!;
      if (c.islet !== islet) continue;
      this.litT[i] = this.litMax[i] = FOR_GOOD;
      this.rest[i] = 0;
      c.lit = 1;
      c.flashSeq++;
    }
  }

  protected override updateLights(game: Game): void {
    super.updateLights(game);
    // Sparks burn where the fight is, so they win over the farthest crystals.
    const free = MAX_LIGHTS - this.sparks.length;
    if (this.lights.length > free) this.lights.length = free;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i]!;
      const light = this.sparkLights[i]!;
      light.x = s.x;
      light.z = s.z;
      light.intensity = Math.min(1, s.left / 1.2);
      this.lights.push(light);
    }
  }
}

export function getDarkRule(game: Game): DarkRule | null {
  return game.rule instanceof DarkRule ? game.rule : null;
}
