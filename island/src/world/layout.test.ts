import { describe, expect, it } from 'vitest';
import {
  BRIDGES,
  ISLET_DEFS,
  ISLET_PATHS,
  boundaryRadius,
  heightAtIslet,
  insideIslet,
  isGrassAt,
  pathDistanceAt,
} from './layout.ts';

describe('island layout', () => {
  it('matches the islet coordinates and radii from the brief', () => {
    expect(ISLET_DEFS.map((d) => [d.x, d.z, d.radius])).toEqual([
      [0, 0, 12],
      [0, -38, 16],
      [34, -66, 17],
      [6, -100, 18],
      [-34, -134, 23],
    ]);
  });

  it('has organic outlines with a moderate radial variation', () => {
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < ISLET_DEFS.length; i++) {
      const d = ISLET_DEFS[i]!;
      for (let k = 0; k < 64; k++) {
        const r = boundaryRadius(i, (k / 64) * Math.PI * 2);
        min = Math.min(min, r / d.radius);
        max = Math.max(max, r / d.radius);
      }
    }
    expect(max - min).toBeGreaterThan(0.08);
    expect(min).toBeGreaterThan(0.85);
    expect(max).toBeLessThan(1.18);
  });

  it('keeps rolling ground within 0.8 m and flat at the rim', () => {
    let maxAbs = 0;
    for (let i = 0; i < ISLET_DEFS.length; i++) {
      const d = ISLET_DEFS[i]!;
      for (let a = 0; a < Math.PI * 2; a += 0.21) {
        const R = boundaryRadius(i, a);
        const rimX = d.x + Math.cos(a) * R;
        const rimZ = d.z + Math.sin(a) * R;
        expect(Math.abs(heightAtIslet(i, rimX, rimZ))).toBeLessThan(0.01);
        for (let rr = 0; rr < R; rr += 1.1) {
          const x = d.x + Math.cos(a) * rr;
          const z = d.z + Math.sin(a) * rr;
          if (!insideIslet(i, x, z)) continue;
          maxAbs = Math.max(maxAbs, Math.abs(heightAtIslet(i, x, z)));
        }
      }
    }
    expect(maxAbs).toBeLessThanOrEqual(0.8);
    expect(maxAbs).toBeGreaterThan(0.1);
  });

  it('links every consecutive islet pair with a 4 m bridge', () => {
    expect(BRIDGES).toHaveLength(4);
    for (let i = 0; i < BRIDGES.length; i++) {
      const b = BRIDGES[i]!;
      expect(b.from).toBe(i);
      expect(b.to).toBe(i + 1);
      expect(b.length).toBeGreaterThan(5);
      expect(b.length).toBeLessThan(16);
      expect(insideIslet(i, b.startX, b.startZ, -0.02)).toBe(true);
      expect(insideIslet(i + 1, b.endX, b.endZ, -0.02)).toBe(true);
      expect(Math.abs(heightAtIslet(i, b.startX, b.startZ))).toBeLessThan(0.01);
      expect(b.colLength).toBeGreaterThan(b.length);
    }
  });

  it('keeps dirt paths inside each islet and excludes them from grass', () => {
    for (let i = 0; i < ISLET_DEFS.length; i++) {
      const segs = ISLET_PATHS[i]!;
      expect(segs.length).toBeGreaterThan(0);
      for (const s of segs) {
        expect(insideIslet(i, s.ax, s.az, -0.02)).toBe(true);
        expect(insideIslet(i, s.bx, s.bz, -0.02)).toBe(true);
        expect(pathDistanceAt(i, s.ax, s.az)).toBeLessThan(0.01);
        expect(isGrassAt(i, s.ax, s.az)).toBe(false);
      }
      const d = ISLET_DEFS[i]!;
      let foundGrass = false;
      for (let a = 0; a < 6.28 && !foundGrass; a += 0.5) {
        const r = d.radius * 0.55;
        if (isGrassAt(i, d.x + Math.cos(a) * r, d.z + Math.sin(a) * r)) foundGrass = true;
      }
      expect(foundGrass).toBe(true);
    }
  });
});
