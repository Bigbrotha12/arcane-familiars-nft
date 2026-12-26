import * as THREE from 'three';
import type {
  Element,
  ProjectileView,
  TelegraphShape,
  TelegraphView,
  VfxName,
  VfxOptions,
  VfxSystem,
} from '../core/contracts.ts';
import { Particles } from './particles.ts';
import { SlashPool } from './slash.ts';
import { GroundDecals } from './decals.ts';
import type { HallShape } from './decals.ts';
import { Ribbons } from './ribbons.ts';
import { Projectiles } from './projectiles.ts';
import { DamageText } from './text.ts';
import { Effects } from './effects.ts';
import { rgb } from './colors.ts';

export interface VfxSystemFull extends VfxSystem {
  setGround(fn: (x: number, z: number) => number): void;
  /** Hostile warnings end at the walls of this hall, and very large ones are drawn quietly; null for no hall. */
  setHall(hall: HallShape | null): void;
  clear(): void;
  dispose(): void;
  stats(): { particles: number; ribbons: number; glyphs: number; decals: number };
  /** Visible draw calls owned by this VFX system (pooled meshes + instanced batches). */
  drawCalls(): number;
}

export function createVfx(): VfxSystemFull {
  const root = new THREE.Group();
  root.name = 'vfx';

  const particles = new Particles(root);
  const slashes = new SlashPool(root);
  const decals = new GroundDecals(root);
  const ribbons = new Ribbons(root);
  const text = new DamageText(root);
  const effects = new Effects({ particles, slashes, decals, ribbons });
  const projectiles = new Projectiles(root, ribbons, (element, x, y, z, radius) => {
    effects.projectileBurst(element, x, y, z, radius);
  });

  let time = 0;
  let disposed = false;

  const system: VfxSystemFull = {
    root,

    burst(name: VfxName, position: THREE.Vector3, options?: VfxOptions): void {
      if (disposed) return;
      effects.burst(name, position, options);
    },

    projectile(element: Element, radius: number): ProjectileView {
      return projectiles.create(element, radius);
    },

    telegraph(shape: TelegraphShape, hostile: boolean, color?: number): TelegraphView {
      return decals.telegraph(shape, hostile, color);
    },

    beam(from: () => THREE.Vector3, to: () => THREE.Vector3, color: number, seconds: number, width?: number): void {
      if (disposed) return;
      ribbons.spawnBeam(from, to, rgb(color), seconds, width ?? 0.32);
    },

    damageNumber(
      position: THREE.Vector3,
      textValue: string,
      style: 'normal' | 'crit' | 'reaction' | 'heal' | 'hurt'
    ): void {
      if (disposed) return;
      text.spawn(position, textValue, style);
    },

    update(dt: number, camera: THREE.PerspectiveCamera): void {
      if (disposed) return;
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
      time += step;
      slashes.update(step);
      decals.update(step, time);
      ribbons.update(step, camera, time);
      projectiles.update(step);
      particles.update(step);
      text.update(step, camera);
    },

    setGround(fn: (x: number, z: number) => number): void {
      decals.setGround(fn);
    },

    setHall(hall: HallShape | null): void {
      decals.setHall(hall);
    },

    clear(): void {
      particles.clear();
      slashes.clear();
      decals.clear();
      ribbons.clear();
      projectiles.clear();
      text.clear();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      particles.dispose();
      slashes.dispose();
      decals.dispose();
      ribbons.dispose();
      projectiles.dispose();
      text.dispose();
      root.clear();
    },

    stats(): { particles: number; ribbons: number; glyphs: number; decals: number } {
      return {
        particles: particles.activeCount,
        ribbons: ribbons.activeCount,
        glyphs: text.activeGlyphs,
        decals: decals.activeCount + projectiles.activeCount,
      };
    },

    drawCalls(): number {
      let n = 0;
      if (particles.mesh.visible && particles.geometry.instanceCount > 0) n++;
      if (ribbons.mesh.visible) n++;
      if (projectiles.mesh.visible && projectiles.geometry.instanceCount > 0) n++;
      if (text.mesh.visible && text.geometry.instanceCount > 0) n++;
      n += slashes.activeCount;
      n += decals.activeCount;
      return n;
    },
  };

  if (import.meta.env.DEV && typeof window !== 'undefined') {
    (window as unknown as { __vfxDebug?: unknown }).__vfxDebug = system;
  }
  return system;
}
