import { describe, expect, it } from 'vitest';
import { CAVES_ISLETS } from '../caves/layout.ts';
import { ISLETS } from '../layout.ts';
import {
  BRIDGE_WIDTH,
  EMBER_BRIDGES,
  EMBER_CHANNELS,
  EMBER_CURIO,
  EMBER_ECHO,
  EMBER_FORGE_SPOTS,
  EMBER_HEARTH,
  EMBER_ISLET_DEFS,
  EMBER_ISLETS,
  EMBER_PATHS,
  EMBER_POOLS,
  EMBER_SPRINGS,
  EMBER_STAIR,
  PATH_WIDTH,
  POOL_RADIUS,
  POOL_RIM,
  boundaryRadius,
  channelDistance,
  heightAtIslet,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';

describe('ember hollow layout', () => {
  it('has five basalt terraces with radii 12, 16, 17, 18, 23 that do not overlap', () => {
    expect(EMBER_ISLETS.map((d) => d.radius)).toEqual([12, 16, 17, 18, 23]);
    expect(EMBER_ISLETS).toHaveLength(5);
    for (let i = 0; i < 5; i++) {
      const d = EMBER_ISLETS[i]!;
      const c = EMBER_ISLET_DEFS[i]!;
      expect(c.x).toBe(d.x);
      expect(c.z).toBe(d.z);
      for (let j = i + 1; j < 5; j++) {
        const o = EMBER_ISLETS[j]!;
        expect(Math.hypot(d.x - o.x, d.z - o.z)).toBeGreaterThan(d.radius + o.radius + 2);
      }
    }
  });

  it('has organic outlines within a moderate radial band', () => {
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
      const d = EMBER_ISLET_DEFS[i]!;
      for (let k = 0; k < 96; k++) {
        const r = boundaryRadius(i, (k / 96) * Math.PI * 2);
        min = Math.min(min, r / d.radius);
        max = Math.max(max, r / d.radius);
      }
    }
    expect(max - min).toBeGreaterThan(0.12);
    expect(min).toBeGreaterThan(0.87);
    expect(max).toBeLessThan(1.13);
  });

  it('takes a route different from the meadow and the caves', () => {
    const signature = (islets: readonly { x: number; z: number }[]) =>
      islets.map((d) => `${d.x.toFixed(1)},${d.z.toFixed(1)}`).join('|');
    expect(signature(EMBER_ISLETS)).not.toBe(signature(ISLETS));
    expect(signature(EMBER_ISLETS)).not.toBe(signature(CAVES_ISLETS));
    const first = EMBER_BRIDGES[0]!;
    const last = EMBER_BRIDGES[3]!;
    expect(Math.sign(first.dirZ)).not.toBe(Math.sign(last.dirZ));
  });

  it('keeps terraces flat and walkable at their centres', () => {
    for (let i = 0; i < EMBER_ISLETS.length; i++) {
      const d = EMBER_ISLETS[i]!;
      expect(insideIslet(i, d.x, d.z, 1.5)).toBe(true);
      expect(Math.abs(heightAtIslet(i, d.x, d.z))).toBeLessThan(0.01);
      for (let a = 0; a < Math.PI * 2; a += 0.4) {
        const R = boundaryRadius(i, a);
        expect(Math.abs(heightAtIslet(i, d.x + Math.cos(a) * R * 0.5, d.z + Math.sin(a) * R * 0.5))).toBeLessThan(0.01);
      }
    }
  });

  it('joins consecutive terraces with four bridges 8 to 14 m long', () => {
    expect(EMBER_BRIDGES).toHaveLength(4);
    for (let i = 0; i < EMBER_BRIDGES.length; i++) {
      const b = EMBER_BRIDGES[i]!;
      expect(b.from).toBe(i);
      expect(b.to).toBe(i + 1);
      expect(b.length).toBeGreaterThanOrEqual(8);
      expect(b.length).toBeLessThanOrEqual(14);
      expect(insideIslet(i, b.startX, b.startZ, -0.02)).toBe(true);
      expect(insideIslet(i + 1, b.endX, b.endZ, -0.02)).toBe(true);
      expect(b.colLength).toBeGreaterThan(b.length);
      const a = EMBER_ISLETS[i]!;
      const c = EMBER_ISLETS[i + 1]!;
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

  it('winds each path inside its terrace and connects the stair, bridge heads and arenas', () => {
    for (let i = 0; i < EMBER_ISLETS.length; i++) {
      const segs = EMBER_PATHS[i]!;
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
        expect(insideIslet(i, s.ax, s.az, -0.02)).toBe(true);
        expect(insideIslet(i, s.bx, s.bz, -0.02)).toBe(true);
      }
      expect(maxDev).toBeGreaterThan(2);
    }
    expect(Math.hypot(EMBER_PATHS[0]![0]!.ax - EMBER_STAIR.x, EMBER_PATHS[0]![0]!.az - EMBER_STAIR.z)).toBeLessThan(
      0.01
    );
    const b0 = EMBER_BRIDGES[0]!;
    const startLast = EMBER_PATHS[0]![EMBER_PATHS[0]!.length - 1]!;
    expect(Math.hypot(startLast.bx - b0.startX, startLast.bz - b0.startZ)).toBeLessThan(0.01);
  });

  it('places pools per terrace at 0.45 to 0.6 of the radius, 6 m apart, clear of bridges, spawn centre and props', () => {
    expect(EMBER_POOLS.map((list) => list.length)).toEqual([1, 2, 3, 3, 3]);
    const landmarks = [
      ...EMBER_FORGE_SPOTS.map((f) => ({ x: f.x, z: f.z, r: f.radius + 0.6, islet: f.islet })),
      { x: EMBER_ECHO.x, z: EMBER_ECHO.z, r: 1.6, islet: 0 },
      { x: EMBER_STAIR.x, z: EMBER_STAIR.z, r: 1.1, islet: 0 },
      { x: EMBER_HEARTH.x, z: EMBER_HEARTH.z, r: 5.2, islet: 4 },
      ...EMBER_CURIO.map((c) => ({ x: c.x, z: c.z, r: 1.8, islet: c.islet })),
    ];
    for (let i = 0; i < EMBER_ISLETS.length; i++) {
      const def = EMBER_ISLET_DEFS[i]!;
      const pools = EMBER_POOLS[i]!;
      for (const p of pools) {
        expect(p.r).toBe(POOL_RADIUS);
        const dist = Math.hypot(p.x - def.x, p.z - def.z);
        expect(dist / def.radius).toBeGreaterThanOrEqual(0.45);
        expect(dist / def.radius).toBeLessThanOrEqual(0.6);
        expect(insideIslet(i, p.x, p.z, POOL_RADIUS + POOL_RIM + 0.15)).toBe(true);
        expect(dist - p.r).toBeGreaterThan(3.6);
        for (const b of EMBER_BRIDGES) {
          if (b.from !== i && b.to !== i) continue;
          const hx = b.from === i ? b.startX : b.endX;
          const hz = b.from === i ? b.startZ : b.endZ;
          expect(Math.hypot(p.x - hx, p.z - hz)).toBeGreaterThan(POOL_RADIUS + 4.5);
        }
        for (const lm of landmarks) {
          if (lm.islet !== i) continue;
          expect(Math.hypot(p.x - lm.x, p.z - lm.z)).toBeGreaterThan(p.r + lm.r - 0.01);
        }
        for (const s of EMBER_SPRINGS[i]!) {
          expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(p.r + s.r + 0.8);
        }
      }
      for (let a = 0; a < pools.length; a++) {
        for (let b = a + 1; b < pools.length; b++) {
          expect(Math.hypot(pools[a]!.x - pools[b]!.x, pools[a]!.z - pools[b]!.z)).toBeGreaterThanOrEqual(6);
        }
      }
    }
  });

  it('puts the start pool across the path with room to pass on both sides', () => {
    const pool = EMBER_POOLS[0]![0]!;
    expect(pathDistanceAt(0, pool.x, pool.z)).toBeLessThan(0.15);
    const seg = EMBER_PATHS[0]![1]!;
    const dx = seg.bx - seg.ax;
    const dz = seg.bz - seg.az;
    const len = Math.hypot(dx, dz);
    const px = -dz / len;
    const pz = dx / len;
    for (const side of [-1, 1]) {
      const x = pool.x + px * side * (pool.r + 1.5);
      const z = pool.z + pz * side * (pool.r + 1.5);
      expect(insideIslet(0, x, z, 0.8)).toBe(true);
      for (const ch of EMBER_CHANNELS[0]!) expect(channelDistance(ch, x, z)).toBeGreaterThan(0);
    }
  });

  it('runs straight channels from rim to rim on arenas 2, 3 and the boss, clear of bridge ends and spawns', () => {
    expect(EMBER_CHANNELS.map((list) => list.length)).toEqual([0, 0, 2, 2, 2]);
    for (let i = 2; i < 5; i++) {
      const pools = EMBER_POOLS[i]!;
      const def = EMBER_ISLET_DEFS[i]!;
      for (const c of EMBER_CHANNELS[i]!) {
        expect(c.w).toBe(2);
        let startRim = false;
        let endRim = false;
        for (const p of pools) {
          if (Math.abs(Math.hypot(c.ax - p.x, c.az - p.z) - p.r) < 1e-6) startRim = true;
          if (Math.abs(Math.hypot(c.bx - p.x, c.bz - p.z) - p.r) < 1e-6) endRim = true;
        }
        expect(startRim).toBe(true);
        expect(endRim).toBe(true);
        expect(insideIslet(i, c.ax, c.az, 0.3)).toBe(true);
        expect(insideIslet(i, c.bx, c.bz, 0.3)).toBe(true);
        expect(channelDistance(c, def.x, def.z)).toBeGreaterThan(c.w * 0.5 + 1.2);
        for (const b of EMBER_BRIDGES) {
          if (b.from !== i && b.to !== i) continue;
          const hx = b.from === i ? b.startX : b.endX;
          const hz = b.from === i ? b.startZ : b.endZ;
          expect(channelDistance(c, hx, hz)).toBeGreaterThan(c.w * 0.5 + 3.0);
        }
        for (const p of pools) {
          expect(channelDistance(c, p.x, p.z)).toBeGreaterThanOrEqual(p.r - 0.01);
        }
        for (let s = 0; s <= 20; s++) {
          const t = s / 20;
          const x = c.ax + (c.bx - c.ax) * t;
          const z = c.az + (c.bz - c.az) * t;
          for (const f of EMBER_FORGE_SPOTS) {
            if (f.islet !== i) continue;
            expect(Math.hypot(x - f.x, z - f.z)).toBeGreaterThan(f.radius + c.w * 0.5);
          }
        }
      }
    }
  });

  it('puts the echo carving low beside the start path, clear of the pool and the stair', () => {
    expect(insideIslet(0, EMBER_ECHO.x, EMBER_ECHO.z, 1.0)).toBe(true);
    expect(pathDistanceAt(0, EMBER_ECHO.x, EMBER_ECHO.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.3);
    expect(pathDistanceAt(0, EMBER_ECHO.x, EMBER_ECHO.z)).toBeLessThan(2.2);
    const pool = EMBER_POOLS[0]![0]!;
    expect(Math.hypot(EMBER_ECHO.x - pool.x, EMBER_ECHO.z - pool.z)).toBeGreaterThan(pool.r + 1.6);
    expect(Math.hypot(EMBER_ECHO.x - EMBER_STAIR.x, EMBER_ECHO.z - EMBER_STAIR.z)).toBeGreaterThan(3);
  });

  it('places the two curios near the outgoing bridges of arenas 1 and 2, clear of pools and channels', () => {
    expect(EMBER_CURIO.map((c) => c.kind)).toEqual(['brazier', 'spring']);
    expect(EMBER_CURIO.map((c) => c.islet)).toEqual([1, 2]);
    for (const cur of EMBER_CURIO) {
      const i = cur.islet;
      const b = EMBER_BRIDGES[i]!;
      expect(Math.hypot(cur.x - b.startX, cur.z - b.startZ)).toBeLessThan(5.2);
      expect(Math.hypot(cur.x - b.startX, cur.z - b.startZ)).toBeGreaterThan(2.4);
      expect(insideIslet(i, cur.x, cur.z, 1.2)).toBe(true);
      for (const p of EMBER_POOLS[i]!) {
        expect(Math.hypot(cur.x - p.x, cur.z - p.z)).toBeGreaterThan(p.r + 2);
      }
      for (const c of EMBER_CHANNELS[i]!) {
        expect(channelDistance(c, cur.x, cur.z)).toBeGreaterThan(c.w * 0.5 + 1.5);
      }
      expect(pathDistanceAt(i, cur.x, cur.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 1.2);
    }
  });

  it('keeps forge remains, the hearth and hot springs clear of pools, channels and paths', () => {
    expect(EMBER_FORGE_SPOTS.length).toBeGreaterThanOrEqual(7);
    for (const f of EMBER_FORGE_SPOTS) {
      expect(insideIslet(f.islet, f.x, f.z, 1.0)).toBe(true);
      for (const p of EMBER_POOLS[f.islet]!) {
        expect(Math.hypot(f.x - p.x, f.z - p.z)).toBeGreaterThan(p.r + f.radius + 0.5);
      }
      for (const c of EMBER_CHANNELS[f.islet]!) {
        expect(channelDistance(c, f.x, f.z)).toBeGreaterThan(c.w * 0.5 + f.radius);
      }
      expect(pathDistanceAt(f.islet, f.x, f.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + f.radius * 0.75);
    }
    expect(insideIslet(4, EMBER_HEARTH.x, EMBER_HEARTH.z, 0)).toBe(true);
    for (const p of EMBER_POOLS[4]!) {
      expect(Math.hypot(EMBER_HEARTH.x - p.x, EMBER_HEARTH.z - p.z)).toBeGreaterThan(8);
    }
    const b3 = EMBER_BRIDGES[3]!;
    expect(Math.hypot(EMBER_HEARTH.x - b3.endX, EMBER_HEARTH.z - b3.endZ)).toBeGreaterThan(12);

    expect(EMBER_SPRINGS.map((list) => list.length)).toEqual([2, 2, 2, 2, 3]);
    for (let i = 0; i < EMBER_ISLETS.length; i++) {
      const def = EMBER_ISLET_DEFS[i]!;
      for (const s of EMBER_SPRINGS[i]!) {
        expect(insideIslet(i, s.x, s.z, s.r + 0.3)).toBe(true);
        const R = boundaryRadius(i, Math.atan2(s.z - def.z, s.x - def.x));
        expect(Math.hypot(s.x - def.x, s.z - def.z)).toBeGreaterThan(R * 0.72);
        expect(pathDistanceAt(i, s.x, s.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + s.r);
        for (const p of EMBER_POOLS[i]!) {
          expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeGreaterThan(p.r + s.r + 0.8);
        }
        for (const c of EMBER_CHANNELS[i]!) {
          expect(channelDistance(c, s.x, s.z)).toBeGreaterThan(c.w * 0.5 + s.r + 0.8);
        }
        for (const b of EMBER_BRIDGES) {
          if (b.from !== i && b.to !== i) continue;
          const hx = b.from === i ? b.startX : b.endX;
          const hz = b.from === i ? b.startZ : b.endZ;
          expect(Math.hypot(s.x - hx, s.z - hz)).toBeGreaterThan(s.r + 2.4);
        }
      }
      for (let a = 0; a < EMBER_SPRINGS[i]!.length; a++) {
        for (let b = a + 1; b < EMBER_SPRINGS[i]!.length; b++) {
          const sa = EMBER_SPRINGS[i]![a]!;
          const sb = EMBER_SPRINGS[i]![b]!;
          expect(Math.hypot(sa.x - sb.x, sa.z - sb.z)).toBeGreaterThan(sa.r + sb.r + 2);
        }
      }
    }
  });
});
