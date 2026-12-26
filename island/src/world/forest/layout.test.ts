import { describe, expect, it } from 'vitest';
import { CAVES_ISLETS } from '../caves/layout.ts';
import { EMBER_ISLETS } from '../ember/layout.ts';
import { FROST_ISLETS } from '../frost/layout.ts';
import { ISLETS } from '../layout.ts';
import {
  BRIDGE_WIDTH,
  FOREST_BRIDGES,
  FOREST_CURIO,
  FOREST_DOOR,
  FOREST_ECHO,
  FOREST_ISLET_DEFS,
  FOREST_ISLETS,
  FOREST_LANDMARK_COLLIDERS,
  FOREST_LANDMARKS,
  FOREST_PATHS,
  FOREST_ROCKS,
  FOREST_SHADES,
  PATH_WIDTH,
  boundaryRadius,
  bridgeHeadOnIslet,
  heightAtIslet,
  insideIslet,
  isletAt,
  pathDistanceAt,
} from './layout.ts';

const SOLIDS = [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS];
const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const headsOf = (islet: number) => FOREST_BRIDGES.flatMap((b) => bridgeHeadOnIslet(b.index, islet) ?? []);

describe('shadow forest layout', () => {
  it('has five clearings with radii 12, 16, 17, 19, 23 that do not overlap', () => {
    expect(FOREST_ISLETS.map((d) => d.radius)).toEqual([12, 16, 17, 19, 23]);
    for (let i = 0; i < 5; i++) {
      const d = FOREST_ISLETS[i]!;
      for (let j = i + 1; j < 5; j++) {
        const o = FOREST_ISLETS[j]!;
        expect(gap(d, o)).toBeGreaterThan(d.radius + o.radius + 6);
      }
    }
  });

  it('has organic outlines', () => {
    for (const d of FOREST_ISLET_DEFS) {
      const r = Array.from({ length: 180 }, (_, k) => boundaryRadius(d.index, (k / 90) * Math.PI) / d.radius);
      expect(Math.max(...r) - Math.min(...r)).toBeGreaterThan(0.08);
      expect(Math.min(...r)).toBeGreaterThan(0.85);
      expect(Math.max(...r)).toBeLessThan(1.15);
    }
  });

  it('winds along a route of its own', () => {
    const turns = (islets: readonly { x: number; z: number }[]): string =>
      islets
        .slice(1)
        .map((p, k) => Math.round(Math.atan2(p.z - islets[k]!.z, p.x - islets[k]!.x) / (Math.PI / 4)))
        .join(',');
    for (const other of [ISLETS, CAVES_ISLETS, EMBER_ISLETS, FROST_ISLETS]) {
      expect(turns(FOREST_ISLETS)).not.toBe(turns(other));
    }
    for (let i = 1; i < 4; i++) {
      const a = FOREST_BRIDGES[i - 1]!;
      const b = FOREST_BRIDGES[i]!;
      expect(a.dirX * b.dirX + a.dirZ * b.dirZ).toBeLessThan(0.7);
    }
  });

  it('keeps the centres flat, walkable and clear of solid props', () => {
    for (let i = 0; i < 5; i++) {
      const d = FOREST_ISLETS[i]!;
      expect(isletAt(d.x, d.z)).toBe(i);
      expect(insideIslet(i, d.x, d.z, 1.5)).toBe(true);
      expect(heightAtIslet(i, d.x, d.z)).toBe(0);
      for (const c of SOLIDS)
        if (c.islet === i) expect(gap(d, c)).toBeGreaterThan(c.r + FOREST_ISLET_DEFS[i]!.arenaRadius);
    }
  });

  it('joins the clearings with four bridges of 8 to 14 m', () => {
    expect(FOREST_BRIDGES).toHaveLength(4);
    for (const [i, b] of FOREST_BRIDGES.entries()) {
      expect([b.from, b.to]).toEqual([i, i + 1]);
      expect(b.length).toBeGreaterThanOrEqual(8);
      expect(b.length).toBeLessThanOrEqual(14);
      expect(Math.hypot(b.endX - b.startX, b.endZ - b.startZ)).toBeCloseTo(b.length, 5);
      expect(insideIslet(i, b.startX, b.startZ, -0.02)).toBe(true);
      expect(insideIslet(i + 1, b.endX, b.endZ, -0.02)).toBe(true);
      expect(insideIslet(i, b.colStartX, b.colStartZ)).toBe(true);
      expect(insideIslet(i + 1, b.colEndX, b.colEndZ)).toBe(true);
    }
  });

  it('winds each path inside its clearing from bridge to bridge, around the solid props', () => {
    for (let i = 0; i < 5; i++) {
      const segs = FOREST_PATHS[i]!;
      expect(segs.length).toBeGreaterThanOrEqual(3);
      expect(segs.length).toBeLessThanOrEqual(7);
      for (const s of segs) {
        expect(insideIslet(i, s.ax, s.az, -0.02)).toBe(true);
        expect(insideIslet(i, s.bx, s.bz, -0.02)).toBe(true);
      }
      if (i > 0) expect(gap({ x: segs[0]!.ax, z: segs[0]!.az }, bridgeHeadOnIslet(i - 1, i)!)).toBeLessThan(0.01);
      const last = segs.at(-1)!;
      if (i < 4) expect(gap({ x: last.bx, z: last.bz }, bridgeHeadOnIslet(i, i)!)).toBeLessThan(0.01);
      for (const c of SOLIDS) {
        if (c.islet === i) expect(pathDistanceAt(i, c.x, c.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + c.r);
      }
    }
  });

  it('keeps rocks solid, sparse, out of the boss clearing and 5 m away from bridge ends', () => {
    for (let i = 0; i < 5; i++) {
      const rocks = FOREST_ROCKS.filter((r) => r.islet === i);
      expect(rocks.length).toBeLessThanOrEqual(i === 4 ? 0 : 3);
      for (const r of rocks) {
        expect(insideIslet(i, r.x, r.z, r.r + 0.3)).toBe(true);
        for (const h of headsOf(i)) expect(gap(r, h)).toBeGreaterThan(5 + r.r);
        for (const c of FOREST_LANDMARK_COLLIDERS) if (c.islet === i) expect(gap(r, c)).toBeGreaterThan(r.r + c.r + 1);
        for (const o of rocks) if (o !== r) expect(gap(r, o)).toBeGreaterThan(r.r + o.r + 4);
      }
    }
  });

  it('puts one old shade beside the start path 5 to 7 m before the first bridge', () => {
    const start = FOREST_SHADES.filter((s) => s.islet === 0);
    expect(start).toHaveLength(1);
    const s = start[0]!;
    const toBridge = gap(s, bridgeHeadOnIslet(0, 0)!);
    expect(toBridge).toBeGreaterThanOrEqual(5);
    expect(toBridge).toBeLessThanOrEqual(7);
    expect(pathDistanceAt(0, s.x, s.z)).toBeGreaterThan(PATH_WIDTH * 0.5);
    expect(pathDistanceAt(0, s.x, s.z)).toBeLessThan(3.5);
  });

  it('puts two old shades in every arena and the boss clearing, well apart', () => {
    for (let i = 1; i < 5; i++) {
      const shades = FOREST_SHADES.filter((s) => s.islet === i);
      expect(shades).toHaveLength(2);
      expect(gap(shades[0]!, shades[1]!)).toBeGreaterThanOrEqual(9);
      for (const s of shades) {
        const frac = gap(s, FOREST_ISLETS[i]!) / FOREST_ISLETS[i]!.radius;
        expect(frac).toBeGreaterThanOrEqual(0.45);
        expect(frac).toBeLessThanOrEqual(0.6);
      }
    }
  });

  it('leaves 3 m of free ground around every old shade', () => {
    for (const s of FOREST_SHADES) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 12) * Math.PI;
        expect(insideIslet(s.islet, s.x + Math.cos(a) * 3, s.z + Math.sin(a) * 3)).toBe(true);
      }
      for (const c of SOLIDS) if (c.islet === s.islet) expect(gap(s, c)).toBeGreaterThan(c.r + 3);
      for (const c of FOREST_CURIO) if (c.islet === s.islet) expect(gap(s, c)).toBeGreaterThan(1.2 + 3);
    }
  });

  it('closes the first bridge with the root door', () => {
    const b = FOREST_BRIDGES[0]!;
    expect(FOREST_DOOR.dir).toBeCloseTo(Math.atan2(b.dirZ, b.dirX), 5);
    expect(FOREST_DOOR.w).toBeGreaterThan(BRIDGE_WIDTH);
    const dx = FOREST_DOOR.x - b.startX;
    const dz = FOREST_DOOR.z - b.startZ;
    expect(Math.abs(dx * b.nx + dz * b.nz)).toBeLessThan(0.05);
    expect(dx * b.dirX + dz * b.dirZ).toBeGreaterThan(0);
    expect(dx * b.dirX + dz * b.dirZ).toBeLessThan(1);
  });

  it('puts the echo beside the start path, clear of the shade and the door', () => {
    expect(insideIslet(0, FOREST_ECHO.x, FOREST_ECHO.z, 1)).toBe(true);
    const d = pathDistanceAt(0, FOREST_ECHO.x, FOREST_ECHO.z);
    expect(d).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.3);
    expect(d).toBeLessThan(2.8);
    expect(gap(FOREST_ECHO, FOREST_SHADES[0]!)).toBeGreaterThan(4);
    expect(gap(FOREST_ECHO, FOREST_DOOR)).toBeGreaterThan(5);
  });

  it('places the firefly jar and the moon well near the way out of arenas 1 and 2', () => {
    expect(FOREST_CURIO.map((c) => [c.kind, c.islet])).toEqual([
      ['fireflyJar', 1],
      ['moonWell', 2],
    ]);
    for (const c of FOREST_CURIO) {
      const d = gap(c, bridgeHeadOnIslet(c.islet, c.islet)!);
      expect(d).toBeGreaterThan(2.4);
      expect(d).toBeLessThan(5.2);
      expect(insideIslet(c.islet, c.x, c.z, 1.2)).toBe(true);
      expect(pathDistanceAt(c.islet, c.x, c.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 1.2);
      for (const s of SOLIDS) if (s.islet === c.islet) expect(gap(c, s)).toBeGreaterThan(s.r + 1);
    }
  });

  it('keeps landmarks at the back rim, solid and away from the bridges', () => {
    for (const c of FOREST_LANDMARK_COLLIDERS) {
      for (const h of headsOf(c.islet)) expect(gap(c, h)).toBeGreaterThan(c.r + 3);
    }
    for (const [i, s] of [
      [0, FOREST_LANDMARKS.stair],
      [1, FOREST_LANDMARKS.stump],
      [2, FOREST_LANDMARKS.watcher],
      [3, FOREST_LANDMARKS.pond],
      [4, FOREST_LANDMARKS.archiveDoor],
    ] as const) {
      const d = FOREST_ISLET_DEFS[i]!;
      expect(s.z).toBeLessThan(d.z - d.radius * 0.4);
      expect(gap(s, d)).toBeGreaterThan(d.clearRadius);
    }
  });
});
