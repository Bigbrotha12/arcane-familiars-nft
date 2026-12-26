import type * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import { FOREST_KITS } from '../game/forest/kits.ts';
import { mulberry32 } from '../game/util.ts';
import {
  BriarField,
  GLOW,
  GROUND,
  GlowField,
  GroundField,
  MARK,
  MarkField,
  ShadeField,
  ShaftField,
  easeOutBack,
} from '../vfx/forest.ts';
import { TAU, clamp, hash01, smoothstep, type ViewDeps } from './common.ts';
import { MoteField } from './particles.ts';

const LIVES = 9;
const FLARE_TIME = 0.7;
const HOWL_SPREAD = 0.55;
/** How far behind the runner a briar has finished growing, in metres. */
const BRIAR_CATCH_UP = 1.3;
const BRIAR_SPEED = 9;

export interface ForestKitFx {
  sync(game: Game, dt: number, time: number): void;
  reset(): void;
  dispose(): void;
}

/** What the three forest familiars leave in the world, in every stage they are played in. */
export function createForestKitFx(
  { world, quality }: ViewDeps,
  root: THREE.Object3D,
  uTime: THREE.IUniform<number>
): ForestKitFx {
  const high = quality === 'high';
  const rng = mulberry32(0x0f0e57);
  const shades = new ShadeField(3, uTime);
  const ground = new GroundField(12, uTime);
  const glows = new GlowField(high ? 64 : 40, uTime);
  const marks = new MarkField(24);
  const shafts = new ShaftField(6, uTime);
  const briars = new BriarField(high ? 120 : 64);
  const pools = [shades, ground, glows, marks, shafts, briars];
  const motes = high ? new MoteField(120, 0x0f0e58) : null;
  for (const p of pools) root.add(p.mesh);
  if (motes) root.add(motes.mesh);

  // The flames of Nine Lives, per hero: seconds they still had, and the flare after one was spent.
  const livesLeft = new Float32Array(3);
  const flareT = new Float32Array(3).fill(-1);
  const flareX = new Float32Array(3);
  const flareZ = new Float32Array(3);
  let howlBefore = 0;
  let howlT = -1;
  let howlX = 0;
  let howlZ = 0;
  let moteAcc = 0;

  const drift = (
    x: number,
    y: number,
    z: number,
    spread: number,
    rise: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number
  ): void => {
    motes?.spawn(
      x + (rng() - 0.5) * spread * 2,
      y,
      z + (rng() - 0.5) * spread * 2,
      (rng() - 0.5) * 0.3,
      rise * (0.6 + rng() * 0.8),
      (rng() - 0.5) * 0.3,
      life * (0.7 + rng() * 0.6),
      size * (0.7 + rng() * 0.6),
      r,
      g,
      b,
      0,
      0.4,
      0.3
    );
  };

  const syncLives = (game: Game, dt: number, time: number): void => {
    for (let i = 0; i < 3; i++) {
      let left = 0;
      for (const l of game.forestKits.lives) if (l.heroIndex === i) left = l.remaining;
      const hero = game.heroes[i];
      if (!hero) continue;
      if (left <= 0 && livesLeft[i]! > 0.15 && !hero.down) {
        flareT[i] = 0;
        flareX[i] = hero.x;
        flareZ[i] = hero.z;
      }
      livesLeft[i] = left;
      const gy = world.heightAt(hero.x, hero.z);
      if (left > 0 && hero.active) {
        const shown = smoothstep(0, 0.3, FOREST_KITS.nineLives.duration - left);
        // One flame after another gutters near the end, so the time left can be counted.
        const lit = clamp(left / 0.9, 0, 1) * LIVES;
        for (let k = 0; k < LIVES; k++) {
          const a = (k / LIVES) * TAU + time * 1.5;
          const size = clamp(lit - k, 0, 1) * shown;
          glows.add(
            GLOW.flame,
            hero.x + Math.sin(a) * 1.0,
            gy + hero.y + 0.62 + 0.09 * Math.sin(time * 3 + k * 2.1),
            hero.z + Math.cos(a) * 1.0,
            0.46 * size,
            0.95 * size,
            k / LIVES,
            1.0,
            0.36,
            0.04
          );
        }
        ground.add(GROUND.light, hero.x, gy + 0.045, hero.z, 1.5, 0.35 * shown, 0, 0, 1, 0.58, 0.2);
      }
      if (flareT[i]! < 0) continue;
      flareT[i] = flareT[i]! + dt;
      const p = flareT[i]! / FLARE_TIME;
      if (p >= 1) {
        flareT[i] = -1;
        continue;
      }
      const fade = 1 - smoothstep(0.35, 1, p);
      const x = flareX[i]!;
      const z = flareZ[i]!;
      const fy = world.heightAt(x, z);
      glows.add(GLOW.flame, x, fy + 1.1 + p * 0.9, z, 1.9 * easeOutBack(p * 4), 0.8 * fade, 0.3, 1.0, 0.36, 0.05);
      for (let k = 1; k < LIVES; k++) {
        const a = (k / LIVES) * TAU + p * 2;
        const r = 1 + 1.5 * smoothstep(0, 1, p);
        glows.add(
          GLOW.flame,
          x + Math.sin(a) * r,
          fy + 0.6,
          z + Math.cos(a) * r,
          0.34 * fade,
          fade,
          k / 9,
          1,
          0.36,
          0.04
        );
      }
      ground.add(GROUND.howl, x, fy + 0.05, z, 2.8, fade, easeOutBack(p * 1.6) * 0.95, 0.2, 1.0, 0.66, 0.26);
    }
  };

  const syncBeams = (game: Game, dt: number): void => {
    for (let i = 0; i < game.forestKits.beams.length; i++) {
      const b = game.forestKits.beams[i]!;
      const gy = world.heightAt(b.x, b.z);
      const on = smoothstep(0, 0.2, FOREST_KITS.moonbeam.duration - b.remaining) * smoothstep(0, 0.25, b.remaining);
      const seed = 0.2 + 0.3 * (b.heroIndex % 3);
      ground.add(GROUND.beam, b.x, gy + 0.05, b.z, b.radius, on, 0, seed, 0.86, 0.93, 1.15);
      shafts.add(b.x, gy, b.z, b.radius * 0.95, 9, 0.34 * on, seed, 0.66, 0.78, 1.0);
      shafts.add(b.x, gy, b.z, b.radius * 0.45, 9, 0.3 * on, seed + 0.4, 0.86, 0.92, 1.0);
      if (rng() < dt * 16) drift(b.x, gy + 0.2, b.z, b.radius * 0.6, 1.3, 1, 0.11, 0.85, 0.92, 1);
    }
  };

  const syncSleepers = (game: Game, dt: number, time: number): void => {
    for (let i = 0; i < game.forestKits.sleepers.length; i++) {
      const s = game.forestKits.sleepers[i]!;
      let e = null;
      for (const other of game.enemies) if (other.id === s.enemyId) e = other;
      if (!e || e.state === 'dead' || e.state === 'purified') continue;
      const gy = world.heightAt(e.x, e.z);
      const fade = smoothstep(0, 0.25, s.remaining);
      for (let k = 0; k < 3; k++) {
        const u = (time * 0.5 + k / 3 + hash01(s.enemyId, 3)) % 1;
        const a = smoothstep(0, 0.18, u) * (1 - smoothstep(0.7, 1, u)) * fade;
        marks.add(
          MARK.sleep,
          e.x + 0.25 + u * 0.45 + 0.1 * Math.sin(u * 7 + k),
          gy + e.y + e.radius * 1.6 + 0.35 + u * 1.0,
          e.z,
          0.24 + 0.2 * u,
          0.25 * Math.sin(u * 5),
          a,
          0.86,
          0.92,
          1.12
        );
      }
      ground.add(GROUND.light, e.x, gy + 0.04, e.z, e.radius * 2.2, 0.4 * fade, 0, 0, 0.7, 0.78, 1.05);
      if (rng() < dt * 5) drift(e.x, gy + 0.3, e.z, e.radius, 0.5, 1.3, 0.1, 0.84, 0.9, 1);
    }
  };

  const syncStrips = (game: Game): void => {
    for (let i = 0; i < game.forestKits.strips.length; i++) {
      const s = game.forestKits.strips[i]!;
      const dx = s.x1 - s.x0;
      const dz = s.z1 - s.z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const ux = dx / len;
      const uz = dz / len;
      const since = s.growing ? 0 : FOREST_KITS.brambleRun.briarTime - s.remaining;
      const step = high ? 0.17 : 0.3;
      const n = Math.floor(len / step);
      for (let k = 0; k <= n; k++) {
        const h = hash01(k * 7 + s.castId, 11);
        const h2 = hash01(k * 5 + s.castId, 23);
        const along = Math.min(len, k * step + h * 0.12);
        const side = ((k % 3) - 1 + (h2 - 0.5) * 0.7) * s.radius * 0.68;
        const x = s.x0 + ux * along - uz * side;
        const z = s.z0 + uz * along + ux * side;
        const grow = easeOutBack((len - along + since * BRIAR_SPEED) / BRIAR_CATCH_UP);
        const wither = 1 - smoothstep(0, 0.55, s.remaining - 0.25 * h);
        briars.add(
          x,
          world.heightAt(x, z) - 0.03,
          z,
          h * TAU,
          0.65 + 0.55 * h2,
          grow,
          s.growing ? 0 : wither,
          0.55,
          1.05,
          0.42,
          0,
          1.25
        );
      }
    }
  };

  const syncHowl = (game: Game, dt: number, time: number): void => {
    const left = game.forestKits.howlT;
    let lead = null;
    for (const h of game.heroes) if (h && h.active) lead = h;
    if (left > howlBefore + 0.3 && lead) {
      howlT = 0;
      howlX = lead.x;
      howlZ = lead.z;
    }
    howlBefore = left;
    if (howlT >= 0) {
      howlT += dt;
      const p = howlT / HOWL_SPREAD;
      if (p >= 1.5) howlT = -1;
      else {
        const gy = world.heightAt(howlX, howlZ) + 0.06;
        const R = FOREST_KITS.packHowl.radius;
        const fade = 1 - smoothstep(0.8, 1.5, p);
        ground.add(GROUND.howl, howlX, gy, howlZ, R, fade, 1 - (1 - Math.min(1, p)) ** 3, 0.4, 0.72, 1.0, 0.34);
        ground.add(GROUND.howl, howlX, gy + 0.01, howlZ, R, 0.6 * fade, 0.72 * Math.min(1, p), 0.7, 1.0, 0.84, 0.34);
      }
    }
    if (left <= 0) return;
    const a = smoothstep(0, 0.4, left) * (0.85 + 0.15 * Math.sin(time * 4));
    if (lead) teamGlow(lead.x, lead.z, 1.0, a, dt);
    for (const ally of game.assists) teamGlow(ally.x, ally.z, 0.9, a, dt);
  };

  const teamGlow = (x: number, z: number, size: number, alpha: number, dt: number): void => {
    const gy = world.heightAt(x, z);
    ground.add(GROUND.light, x, gy + 0.045, z, 1.7 * size, 0.75 * alpha, 0, 0, 0.68, 0.95, 0.3);
    if (rng() < dt * 9) drift(x, gy + 0.15, z, 0.6 * size, 1.2, 0.9, 0.11, 0.8, 1, 0.4);
  };

  /** Lunadust's seeking shots pull a thread of moonlight behind them. */
  const syncShots = (game: Game, dt: number): void => {
    let lunadust = false;
    for (const h of game.heroes) if (h && h.active && h.id === 'lunadust') lunadust = true;
    if (!lunadust) return;
    moteAcc += dt * 45;
    const n = Math.floor(moteAcc);
    moteAcc -= n;
    for (let i = 0; i < game.projectiles.length; i++) {
      const p = game.projectiles[i]!;
      if (p.owner !== 'hero' || p.dead || p.element !== 'light') continue;
      if (p.source !== 'bolt' && p.source !== 'shard') continue;
      const v = Math.hypot(p.vx, p.vz) || 1;
      glows.add(GLOW.star, p.x, p.y, p.z, 0.85, 0.9, hash01(p.id, 9), 0.82, 0.9, 1.0);
      for (let k = 1; k <= 4; k++) {
        const back = k * 0.2;
        glows.add(
          GLOW.dot,
          p.x - (p.vx / v) * back,
          p.y,
          p.z - (p.vz / v) * back,
          0.5 - k * 0.08,
          0.5 - k * 0.1,
          0,
          0.6,
          0.72,
          1.0
        );
      }
      for (let k = 0; k < n; k++) drift(p.x, p.y, p.z, 0.08, 0.1, 0.5, 0.1, 0.85, 0.92, 1);
    }
  };

  const reset = (): void => {
    for (const p of pools) p.clear();
    motes?.clear();
    livesLeft.fill(0);
    flareT.fill(-1);
    howlBefore = 0;
    howlT = -1;
    moteAcc = 0;
  };

  return {
    sync(game, dt, time): void {
      for (const p of pools) p.begin();
      if (game.forestKits) {
        for (let i = 0; i < game.forestKits.dusks.length; i++) {
          const d = game.forestKits.dusks[i]!;
          const total = FOREST_KITS.duskPounce.shadeTime;
          const open = easeOutBack((total - d.remaining) / 0.35);
          const fade = smoothstep(0, 0.35, d.remaining);
          const gy = world.heightAt(d.x, d.z) + 0.035;
          shades.add(d.x, gy, d.z, d.radius, open, clamp(d.remaining / total, 0, 1), fade, 0, hash01(i, 41));
        }
        syncLives(game, dt, time);
        syncBeams(game, dt);
        syncSleepers(game, dt, time);
        syncStrips(game);
        syncHowl(game, dt, time);
        syncShots(game, dt);
      }
      for (const p of pools) p.end();
      motes?.update(dt, time);
    },
    reset,
    dispose(): void {
      for (const p of pools) {
        root.remove(p.mesh);
        p.dispose();
      }
    },
  };
}
