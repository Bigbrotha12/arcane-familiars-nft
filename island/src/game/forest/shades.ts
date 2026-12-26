import { FOREST_LANDMARK_COLLIDERS, FOREST_ROCKS, FOREST_SHADES, insideIslet } from '../../world/forest/layout.ts';
import { sfx } from '../combat.ts';
import type { Game } from '../sim.ts';
import { dist } from '../util.ts';
import type { OpenShadeOpts, Shade, ShadeKind } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const S = RULE_TUNING.shade;
const SOLIDS = [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS];

interface ShadeBody extends Shade {
  delay: number;
  duration: number;
  /** Seconds of its life that are used up. */
  age: number;
}

function isLent(kind: ShadeKind): boolean {
  return kind === 'combo' || kind === 'dodge' || kind === 'kit';
}

/** Open, walkable ground of one clearing with room for a whole circle; bridges do not count. */
function isFreeGround(game: Game, islet: number, x: number, z: number, radius: number): boolean {
  if (!insideIslet(islet, x, z, radius) || !game.world.isWalkable(x, z)) return false;
  for (let i = 0; i < SOLIDS.length; i++) {
    const s = SOLIDS[i]!;
    if (s.islet === islet && dist(x, z, s.x, s.z) < s.r + radius) return false;
  }
  for (let k = 0; k < 40; k++) {
    const rim = k < 32;
    const a = (k / (rim ? 32 : 8)) * Math.PI * 2;
    const r = rim ? radius : radius * 0.5;
    const px = x + Math.sin(a) * r;
    const pz = z + Math.cos(a) * r;
    if (!insideIslet(islet, px, pz) || !game.world.isWalkable(px, pz)) return false;
  }
  return true;
}

/** The patches of shade: where they fit, how long they last, and the old ones that come back. */
export class ShadeSystem {
  readonly shades: ShadeBody[] = [];
  searching = false;
  private nextId = 1;
  private oldIslet = -1;
  private spotX = 0;
  private spotZ = 0;

  reset(): void {
    this.shades.length = 0;
    this.searching = false;
    this.nextId = 1;
    this.oldIslet = -1;
  }

  byId(id: number): Shade | null {
    for (let i = 0; i < this.shades.length; i++) if (this.shades[i]!.id === id) return this.shades[i]!;
    return null;
  }

  /** The open shade nearest to its own middle that covers the point. */
  covering(x: number, z: number): Shade | null {
    let best: Shade | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.shades.length; i++) {
      const s = this.shades[i]!;
      const d = dist(x, z, s.x, s.z);
      if (s.state === 'open' && d <= s.radius && d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  open(game: Game, x: number, z: number, kind: ShadeKind, opts: OpenShadeOpts, hiddenIn: number): Shade | null {
    return this.place(game, x, z, 0, 0, 0, kind, opts, hiddenIn);
  }

  /** `behind` metres past the point along the direction, pulled back towards and past it until it fits. */
  openBehind(game: Game, x: number, z: number, dirX: number, dirZ: number, hiddenIn: number): Shade | null {
    return this.place(game, x, z, dirX, dirZ, S.behind, 'combo', { delay: S.openDelay }, hiddenIn);
  }

  private place(
    game: Game,
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    behind: number,
    kind: ShadeKind,
    opts: OpenShadeOpts,
    hiddenIn: number
  ): Shade | null {
    const base = opts.radius ?? S.radius;
    const dusk = kind !== 'search' && game.boons.has('longDusk');
    let radius = base * (dusk ? RULE_TUNING.boon.longDuskRadiusMul : 1);
    if (kind === 'search') {
      this.spotX = x;
      this.spotZ = z;
    } else {
      const oldest = isLent(kind) ? this.surplus(hiddenIn) : null;
      if (!this.findSpot(game, x, z, dirX, dirZ, behind, radius, oldest)) {
        radius = base;
        if (!dusk || !this.findSpot(game, x, z, dirX, dirZ, behind, radius, oldest)) return null;
      }
      if (oldest) this.sink(oldest);
    }
    const seconds = opts.seconds ?? (kind === 'search' ? 0 : S.duration);
    const shade = this.add(
      this.spotX,
      this.spotZ,
      radius,
      kind,
      seconds * (dusk ? RULE_TUNING.boon.longDuskTimeMul : 1),
      opts.delay ?? 0
    );
    if (dusk) game.boonProc('longDusk');
    sfx(game, 'shadeOpen', shade.x, shade.z, 0.6, 1);
    game.events.push({ type: 'shadeOpen', x: shade.x, z: shade.z });
    return shade;
  }

  private add(x: number, z: number, radius: number, kind: ShadeKind, duration: number, delay: number): ShadeBody {
    const shade: ShadeBody = {
      id: this.nextId++,
      x,
      z,
      radius,
      kind,
      state: delay > 0 ? 'opening' : 'open',
      t: 0,
      left: 1,
      delay,
      duration,
      age: 0,
    };
    this.shades.push(shade);
    return shade;
  }

  /** The shade that has to go before another may open, never the one the hero hides in. */
  private surplus(hiddenIn: number): ShadeBody | null {
    let count = 0;
    let oldest: ShadeBody | null = null;
    for (let i = 0; i < this.shades.length; i++) {
      const s = this.shades[i]!;
      if (!isLent(s.kind) || (s.state !== 'open' && s.state !== 'opening')) continue;
      count++;
      if (s.id !== hiddenIn && (!oldest || s.id < oldest.id)) oldest = s;
    }
    return count >= S.max ? oldest : null;
  }

  private fits(game: Game, x: number, z: number, radius: number, leaving: ShadeBody | null): boolean {
    for (let i = 0; i < this.shades.length; i++) {
      const s = this.shades[i]!;
      if (s === leaving || s.state === 'sinking' || s.state === 'burst') continue;
      const smaller = Math.min(radius, s.radius);
      if (dist(x, z, s.x, s.z) < radius + s.radius - 2 * smaller * S.maxOverlap) return false;
    }
    return isFreeGround(game, game.islet, x, z, radius);
  }

  private findSpot(
    game: Game,
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    behind: number,
    radius: number,
    leaving: ShadeBody | null
  ): boolean {
    const accept = (px: number, pz: number): boolean => {
      if (!this.fits(game, px, pz, radius, leaving)) return false;
      this.spotX = px;
      this.spotZ = pz;
      return true;
    };
    for (let d = behind; d >= -behind; d -= S.placeStep) if (accept(x + dirX * d, z + dirZ * d)) return true;
    for (let ring = 1; ring <= 8; ring++) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + ring * 0.26;
        if (accept(x + Math.sin(a) * ring * 0.5, z + Math.cos(a) * ring * 0.5)) return true;
      }
    }
    const c = game.isletCenter(game.islet);
    const l = dist(x, z, c.x, c.z);
    const steps = Math.ceil(l / S.placeStep);
    for (let k = 1; k <= steps; k++) if (accept(x + ((c.x - x) * k) / steps, z + ((c.z - z) * k) / steps)) return true;
    return false;
  }

  sink(shade: Shade): void {
    if (shade.state !== 'open' && shade.state !== 'opening') return;
    shade.state = 'sinking';
    shade.t = 0;
  }

  burst(game: Game, shade: Shade): boolean {
    if (shade.state !== 'open' && shade.state !== 'opening') return false;
    shade.state = 'burst';
    shade.t = 0;
    game.vfx.burst('shadeBurst', { x: shade.x, y: game.world.heightAt(shade.x, shade.z) + 0.3, z: shade.z } as never, {
      radius: shade.radius,
    });
    return true;
  }

  sinkAll(): void {
    for (let i = 0; i < this.shades.length; i++) this.sink(this.shades[i]!);
  }

  /** Lays out the old shades of a clearing; -1 lets every shade go. */
  enterClearing(game: Game, islet: number): void {
    if (islet === this.oldIslet) return;
    this.oldIslet = islet;
    if (islet < 0) {
      this.sinkAll();
      return;
    }
    this.shades.length = 0;
    const wide = S.radius * (game.boons.has('longDusk') ? RULE_TUNING.boon.longDuskRadiusMul : 1);
    for (const spot of FOREST_SHADES) {
      if (spot.islet !== islet) continue;
      const radius = isFreeGround(game, islet, spot.x, spot.z, wide) ? wide : S.radius;
      if (isFreeGround(game, islet, spot.x, spot.z, radius)) this.add(spot.x, spot.z, radius, 'old', 0, 0);
    }
  }

  update(dt: number, hiddenIn: number): void {
    for (let i = this.shades.length - 1; i >= 0; i--) {
      const s = this.shades[i]!;
      s.t += dt;
      if (s.state === 'opening') {
        if (s.t < s.delay - 1e-6) continue;
        s.state = 'open';
        s.t = 0;
      } else if (s.state === 'open') {
        // It waits for whoever hides in it: the hiding time is the limit then.
        const lasts = s.kind === 'old' || (s.kind === 'search' ? this.searching : s.id === hiddenIn);
        if (lasts) continue;
        s.age += dt;
        s.left = s.duration > 0 ? Math.max(0, 1 - s.age / s.duration) : 0;
        if (s.age >= s.duration - 1e-6) this.sink(s);
      } else if (s.state === 'resting') {
        const rest = S.oldReturnTime;
        s.left = Math.min(1, s.t / rest);
        if (s.t < rest - 1e-6) continue;
        s.state = 'open';
        s.t = 0;
      } else if (s.t >= (s.state === 'burst' ? S.burstTime : S.sinkTime) - 1e-6) {
        if (s.kind === 'old' && this.oldIslet >= 0) {
          // Its way out is part of the rest.
          s.state = 'resting';
          s.left = s.t / S.oldReturnTime;
        } else {
          this.shades.splice(i, 1);
        }
      }
    }
  }
}
