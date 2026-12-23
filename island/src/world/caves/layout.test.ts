import { describe, expect, it } from 'vitest';
import {
  BRIDGE_WIDTH,
  CAVES_BRIDGES,
  CAVES_CRYSTALS,
  CAVES_ECHO,
  CAVES_ISLETS,
  CAVES_PATHS,
  CAVE_ISLET_DEFS,
  PATH_WIDTH,
  boundaryRadius,
  heightAtIslet,
  insideIslet,
  isMossAt,
  pathDistanceAt,
} from './layout.ts';

describe('crystal caves layout', () => {
  it('has five terraces with radii 12, 16, 17, 18, 23', () => {
    expect(CAVES_ISLETS.map((d) => d.radius)).toEqual([12, 16, 17, 18, 23]);
    expect(CAVES_ISLETS).toHaveLength(5);
    for (let i = 0; i < 5; i++) {
      const d = CAVES_ISLETS[i]!;
      const c = CAVE_ISLET_DEFS[i]!;
      expect(c.x).toBe(d.x);
      expect(c.z).toBe(d.z);
      // terraces do not overlap: every neighbouring pair has water between the rims
      for (let j = i + 1; j < 5; j++) {
        const o = CAVES_ISLETS[j]!;
        expect(Math.hypot(d.x - o.x, d.z - o.z)).toBeGreaterThan(d.radius + o.radius);
      }
    }
  });

  it('has organic outlines with a moderate radial variation', () => {
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < CAVE_ISLET_DEFS.length; i++) {
      const d = CAVE_ISLET_DEFS[i]!;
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
    for (let i = 0; i < CAVE_ISLET_DEFS.length; i++) {
      const d = CAVE_ISLET_DEFS[i]!;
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

  it('walks the centre of every terrace and joins consecutive terraces by an 8-14 m bridge', () => {
    expect(CAVES_BRIDGES).toHaveLength(4);
    for (let i = 0; i < CAVES_ISLETS.length; i++) {
      const d = CAVES_ISLETS[i]!;
      expect(insideIslet(i, d.x, d.z, 1.5)).toBe(true);
      expect(Math.abs(heightAtIslet(i, d.x, d.z))).toBeLessThan(0.02);
    }
    for (let i = 0; i < CAVES_BRIDGES.length; i++) {
      const b = CAVES_BRIDGES[i]!;
      expect(b.from).toBe(i);
      expect(b.to).toBe(i + 1);
      expect(b.length).toBeGreaterThanOrEqual(8);
      expect(b.length).toBeLessThanOrEqual(14);
      expect(insideIslet(i, b.startX, b.startZ, -0.02)).toBe(true);
      expect(insideIslet(i + 1, b.endX, b.endZ, -0.02)).toBe(true);
      expect(b.colLength).toBeGreaterThan(b.length);
      const a = CAVES_ISLETS[i]!;
      const c = CAVES_ISLETS[i + 1]!;
      for (let s = 0; s <= 80; s++) {
        const t = s / 80;
        const x = a.x + (c.x - a.x) * t;
        const z = a.z + (c.z - a.z) * t;
        let supported = insideIslet(i, x, z, -0.02) || insideIslet(i + 1, x, z, -0.02);
        if (!supported) {
          const dx = x - b.startX;
          const dz = z - b.startZ;
          const along = dx * b.dirX + dz * b.dirZ;
          const lat = dx * b.nx + dz * b.nz;
          supported = along >= -0.2 && along <= b.length + 0.2 && Math.abs(lat) <= BRIDGE_WIDTH * 0.5;
        }
        expect(supported).toBe(true);
      }
    }
  });

  it('winds the path inside each terrace instead of running straight across it', () => {
    for (let i = 0; i < CAVES_ISLETS.length; i++) {
      const segs = CAVES_PATHS[i]!;
      expect(segs.length).toBeGreaterThanOrEqual(3);
      const first = segs[0]!;
      const last = segs[segs.length - 1]!;
      const dx = last.bx - first.ax;
      const dz = last.bz - first.az;
      const chord = Math.hypot(dx, dz) || 1;
      let maxDev = 0;
      for (const s of segs) {
        for (const p of [
          [s.ax, s.az],
          [s.bx, s.bz],
        ] as const) {
          const dev = Math.abs((p[0] - first.ax) * dz - (p[1] - first.az) * dx) / chord;
          maxDev = Math.max(maxDev, dev);
        }
      }
      expect(maxDev).toBeGreaterThan(3);
      for (const s of segs) {
        expect(insideIslet(i, s.ax, s.az, -0.02)).toBe(true);
        expect(insideIslet(i, s.bx, s.bz, -0.02)).toBe(true);
      }
    }
  });

  it('places one crystal on the start and four walkable resonance crystals off the path on every arena and the boss terrace', () => {
    expect(CAVES_CRYSTALS.map((list) => list.length)).toEqual([1, 4, 4, 4, 4]);
    for (let i = 0; i < CAVE_ISLET_DEFS.length; i++) {
      const def = CAVE_ISLET_DEFS[i]!;
      const r = (def.radius - 1.6) * 0.55;
      const spots = CAVES_CRYSTALS[i]!;
      for (const c of spots) {
        expect(insideIslet(i, c.x, c.z, 1.5)).toBe(true);
        expect(pathDistanceAt(i, c.x, c.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.35);
        const dist = Math.hypot(c.x - def.x, c.z - def.z);
        expect(dist).toBeCloseTo(r, 4);
        if (i > 0) expect(dist).toBeGreaterThanOrEqual(7.5);
        if (i === 4) expect(dist).toBeGreaterThanOrEqual(11.5);
        expect(Math.abs(heightAtIslet(i, c.x, c.z))).toBeLessThan(0.4);
        expect(isMossAt(i, c.x, c.z)).toBe(false);
        for (const b of CAVES_BRIDGES) {
          if (b.from !== i && b.to !== i) continue;
          const hx = b.from === i ? b.startX : b.endX;
          const hz = b.from === i ? b.startZ : b.endZ;
          expect(Math.hypot(c.x - hx, c.z - hz)).toBeGreaterThan(3);
        }
      }
      if (spots.length === 4) {
        const angles = spots.map((c) => Math.atan2(c.z - def.z, c.x - def.x)).sort((a, b) => a - b);
        for (let k = 0; k < 4; k++) {
          let diff = angles[(k + 1) % 4]! - angles[k]!;
          if (diff <= 0) diff += Math.PI * 2;
          expect(diff).toBeCloseTo(Math.PI / 2, 4);
        }
      }
    }
    const start = CAVES_CRYSTALS[0]![0]!;
    expect(Math.hypot(start.x - CAVE_ISLET_DEFS[0]!.x, start.z - CAVE_ISLET_DEFS[0]!.z)).toBeCloseTo(
      (CAVE_ISLET_DEFS[0]!.radius - 1.6) * 0.55,
      4
    );
  });

  it('covers each terrace about half in burnable glow-moss away from paths', () => {
    for (let i = 0; i < CAVE_ISLET_DEFS.length; i++) {
      const def = CAVE_ISLET_DEFS[i]!;
      let total = 0;
      let moss = 0;
      for (let x = -def.radius * 1.15; x < def.radius * 1.15; x += 0.3) {
        for (let z = -def.radius * 1.15; z < def.radius * 1.15; z += 0.3) {
          const wx = def.x + x;
          const wz = def.z + z;
          if (!insideIslet(i, wx, wz, 0.22)) continue;
          if (pathDistanceAt(i, wx, wz) < PATH_WIDTH * 0.62) continue;
          total++;
          if (isMossAt(i, wx, wz)) moss++;
        }
      }
      const frac = moss / total;
      expect(frac).toBeGreaterThan(0.38);
      expect(frac).toBeLessThan(0.6);
    }
  });

  it('puts the carved echo wall low beside the start path, clear of the crystal', () => {
    expect(insideIslet(0, CAVES_ECHO.x, CAVES_ECHO.z, 1.0)).toBe(true);
    expect(pathDistanceAt(0, CAVES_ECHO.x, CAVES_ECHO.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.3);
    expect(pathDistanceAt(0, CAVES_ECHO.x, CAVES_ECHO.z)).toBeLessThan(2.2);
    const crystal = CAVES_CRYSTALS[0]![0]!;
    expect(Math.hypot(CAVES_ECHO.x - crystal.x, CAVES_ECHO.z - crystal.z)).toBeGreaterThan(4);
  });
});
