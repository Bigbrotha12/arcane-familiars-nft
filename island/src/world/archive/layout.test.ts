import { describe, expect, it } from 'vitest';
import { CAVES_ISLETS } from '../caves/layout.ts';
import { EMBER_ISLETS } from '../ember/layout.ts';
import { FROST_ISLETS } from '../frost/layout.ts';
import { FOREST_ISLETS } from '../forest/layout.ts';
import { ISLETS } from '../layout.ts';
import {
  BRIDGE_WIDTH,
  ARCHIVE_BRIDGES,
  ARCHIVE_CURIO,
  ARCHIVE_DOOR,
  ARCHIVE_ECHO,
  ARCHIVE_ISLET_DEFS,
  ARCHIVE_ISLETS,
  ARCHIVE_LANDMARK_COLLIDERS,
  ARCHIVE_LANDMARKS,
  ARCHIVE_LECTERNS,
  ARCHIVE_PATHS,
  ARCHIVE_PLATES,
  ARCHIVE_ROCKS,
  ARCHIVE_SOLIDS,
  PATH_WIDTH,
  boundaryRadius,
  bridgeHeadOnIslet,
  heightAtIslet,
  insideIslet,
  isletAt,
  pathDistanceAt,
} from './layout.ts';

const SOLIDS = ARCHIVE_SOLIDS;
const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const headsOf = (islet: number) => ARCHIVE_BRIDGES.flatMap((b) => bridgeHeadOnIslet(b.index, islet) ?? []);

describe('sunken archive layout', () => {
  it('has five halls with radii 12, 16, 17, 19, 23 that do not overlap', () => {
    expect(ARCHIVE_ISLETS.map((d) => d.radius)).toEqual([12, 16, 17, 19, 23]);
    for (let i = 0; i < 5; i++) {
      const d = ARCHIVE_ISLETS[i]!;
      for (let j = i + 1; j < 5; j++) {
        const o = ARCHIVE_ISLETS[j]!;
        expect(gap(d, o)).toBeGreaterThan(d.radius + o.radius + 6);
      }
    }
  });

  it('has outlines that people built: octagons, a long hall with apses, a round observatory', () => {
    const spread = ARCHIVE_ISLET_DEFS.map((d) => {
      const r = Array.from({ length: 360 }, (_, k) => boundaryRadius(d.index, (k / 180) * Math.PI) / d.radius);
      // no sudden steps, or bodies would jump while sliding along the wall
      for (let k = 0; k < 360; k++) expect(Math.abs(r[k]! - r[(k + 1) % 360]!)).toBeLessThan(0.012);
      expect(Math.min(...r)).toBeGreaterThan(0.84);
      expect(Math.max(...r)).toBeLessThan(1.16);
      return Math.max(...r) - Math.min(...r);
    });
    expect(spread[3]).toBeLessThan(1e-6);
    expect(spread[2]).toBeGreaterThan(0.2);
    for (const i of [0, 1, 4]) expect(spread[i]).toBeGreaterThan(0.04);
  });

  it('winds along a route of its own', () => {
    const turns = (islets: readonly { x: number; z: number }[]): string =>
      islets
        .slice(1)
        .map((p, k) => Math.round(Math.atan2(p.z - islets[k]!.z, p.x - islets[k]!.x) / (Math.PI / 4)))
        .join(',');
    for (const other of [ISLETS, CAVES_ISLETS, EMBER_ISLETS, FROST_ISLETS, FOREST_ISLETS]) {
      expect(turns(ARCHIVE_ISLETS)).not.toBe(turns(other));
    }
    for (let i = 1; i < 4; i++) {
      const a = ARCHIVE_BRIDGES[i - 1]!;
      const b = ARCHIVE_BRIDGES[i]!;
      expect(a.dirX * b.dirX + a.dirZ * b.dirZ).toBeLessThan(0.7);
    }
  });

  it('keeps the centres flat, walkable and clear of solid props', () => {
    for (let i = 0; i < 5; i++) {
      const d = ARCHIVE_ISLETS[i]!;
      expect(isletAt(d.x, d.z)).toBe(i);
      expect(insideIslet(i, d.x, d.z, 1.5)).toBe(true);
      expect(heightAtIslet(i, d.x, d.z)).toBe(0);
      for (const c of SOLIDS)
        if (c.islet === i) expect(gap(d, c)).toBeGreaterThan(c.r + ARCHIVE_ISLET_DEFS[i]!.arenaRadius);
    }
  });

  it('joins the halls with four bridges of 8 to 14 m', () => {
    expect(ARCHIVE_BRIDGES).toHaveLength(4);
    for (const [i, b] of ARCHIVE_BRIDGES.entries()) {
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

  it('winds each path inside its hall from bridge to bridge, around everything solid', () => {
    for (let i = 0; i < 5; i++) {
      const segs = ARCHIVE_PATHS[i]!;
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

  it('keeps rocks solid, sparse, out of the boss hall and 5 m away from bridge ends', () => {
    for (let i = 0; i < 5; i++) {
      const rocks = ARCHIVE_ROCKS.filter((r) => r.islet === i);
      expect(rocks.length).toBeLessThanOrEqual(i === 4 ? 0 : 3);
      for (const r of rocks) {
        expect(insideIslet(i, r.x, r.z, r.r + 0.3)).toBe(true);
        for (const h of headsOf(i)) expect(gap(r, h)).toBeGreaterThan(5 + r.r);
        for (const c of ARCHIVE_LANDMARK_COLLIDERS) if (c.islet === i) expect(gap(r, c)).toBeGreaterThan(r.r + c.r + 1);
        for (const o of rocks) if (o !== r) expect(gap(r, o)).toBeGreaterThan(r.r + o.r + 4);
      }
    }
  });

  it('puts two lecterns in every arena and three in a triangle in the boss hall', () => {
    expect(ARCHIVE_LECTERNS.filter((l) => l.islet === 0)).toHaveLength(0);
    for (let i = 1; i < 5; i++) {
      const own = ARCHIVE_LECTERNS.filter((l) => l.islet === i);
      expect(own).toHaveLength(i === 4 ? 3 : 2);
      for (const l of own) {
        const frac = gap(l, ARCHIVE_ISLETS[i]!) / ARCHIVE_ISLETS[i]!.radius;
        expect(frac).toBeGreaterThanOrEqual(0.45);
        expect(frac).toBeLessThanOrEqual(0.6);
        for (const o of own) if (o !== l) expect(gap(l, o)).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('leaves 2.5 m of free ground around every lectern', () => {
    for (const l of ARCHIVE_LECTERNS) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 12) * Math.PI;
        expect(insideIslet(l.islet, l.x + Math.cos(a) * 3.1, l.z + Math.sin(a) * 3.1)).toBe(true);
      }
      for (const c of SOLIDS) {
        if (c.islet === l.islet && gap(l, c) > 0.01) expect(gap(l, c)).toBeGreaterThan(c.r + 0.6 + 2.5);
      }
      for (const c of ARCHIVE_CURIO) if (c.islet === l.islet) expect(gap(l, c)).toBeGreaterThan(1.2 + 3.1);
    }
  });

  it('lays three rune plates 2.6 m apart on the start path, before the door', () => {
    expect(ARCHIVE_PLATES).toHaveLength(3);
    for (const [k, p] of ARCHIVE_PLATES.entries()) {
      expect(insideIslet(0, p.x, p.z, 1.2)).toBe(true);
      expect(pathDistanceAt(0, p.x, p.z)).toBeLessThan(0.05);
      expect(gap(p, ARCHIVE_DOOR)).toBeGreaterThan(2.4);
      if (k > 0) expect(gap(p, ARCHIVE_PLATES[k - 1]!)).toBeCloseTo(2.6, 5);
      for (const c of SOLIDS) if (c.islet === 0) expect(gap(p, c)).toBeGreaterThan(c.r + 1.2);
    }
  });

  it('closes the first bridge with the brass door', () => {
    const b = ARCHIVE_BRIDGES[0]!;
    expect(ARCHIVE_DOOR.dir).toBeCloseTo(Math.atan2(b.dirZ, b.dirX), 5);
    expect(ARCHIVE_DOOR.w).toBeGreaterThan(BRIDGE_WIDTH);
    const dx = ARCHIVE_DOOR.x - b.startX;
    const dz = ARCHIVE_DOOR.z - b.startZ;
    expect(Math.abs(dx * b.nx + dz * b.nz)).toBeLessThan(0.05);
    expect(dx * b.dirX + dz * b.dirZ).toBeGreaterThan(0);
    expect(dx * b.dirX + dz * b.dirZ).toBeLessThan(1);
  });

  it('puts the echo beside the start path, clear of the plates and the door', () => {
    expect(insideIslet(0, ARCHIVE_ECHO.x, ARCHIVE_ECHO.z, 1)).toBe(true);
    const d = pathDistanceAt(0, ARCHIVE_ECHO.x, ARCHIVE_ECHO.z);
    expect(d).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.3);
    expect(d).toBeLessThan(2.8);
    expect(gap(ARCHIVE_ECHO, ARCHIVE_DOOR)).toBeGreaterThan(5);
  });

  it('places the overdue book and the reading nook near the way out of arenas 1 and 2', () => {
    expect(ARCHIVE_CURIO.map((c) => [c.kind, c.islet])).toEqual([
      ['overdueBook', 1],
      ['readingNook', 2],
    ]);
    for (const c of ARCHIVE_CURIO) {
      const d = gap(c, bridgeHeadOnIslet(c.islet, c.islet)!);
      expect(d).toBeGreaterThan(2.4);
      expect(d).toBeLessThan(5.2);
      expect(insideIslet(c.islet, c.x, c.z, 1.2)).toBe(true);
      expect(pathDistanceAt(c.islet, c.x, c.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 1.2);
      for (const s of SOLIDS) if (s.islet === c.islet) expect(gap(c, s)).toBeGreaterThan(s.r + 1);
    }
  });

  it('keeps landmarks at the back rim, solid and away from the bridges', () => {
    for (const c of ARCHIVE_LANDMARK_COLLIDERS) {
      for (const h of headsOf(c.islet)) expect(gap(c, h)).toBeGreaterThan(c.r + 3);
    }
    for (const [i, s] of [
      [0, ARCHIVE_LANDMARKS.stair],
      [1, ARCHIVE_LANDMARKS.readingTable],
      [2, ARCHIVE_LANDMARKS.bell],
      [3, ARCHIVE_LANDMARKS.orrery],
      [4, ARCHIVE_LANDMARKS.throne],
    ] as const) {
      const d = ARCHIVE_ISLET_DEFS[i]!;
      expect(s.z).toBeLessThan(d.z - d.radius * 0.4);
      expect(gap(s, d)).toBeGreaterThan(d.clearRadius);
    }
  });
});
