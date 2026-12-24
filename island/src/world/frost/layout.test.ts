import { describe, expect, it } from 'vitest';
import { CAVES_ISLETS } from '../caves/layout.ts';
import { EMBER_ISLETS } from '../ember/layout.ts';
import { ISLETS } from '../layout.ts';
import {
  BRIDGE_WIDTH,
  FROST_BRIDGES,
  FROST_CURIO,
  FROST_ECHO,
  FROST_ISLET_DEFS,
  FROST_ISLETS,
  FROST_LANDMARK_COLLIDERS,
  FROST_LANDMARKS,
  FROST_PATHS,
  FROST_ROCKS,
  FROST_SNOWMAN,
  FROST_WALL,
  PATH_WIDTH,
  boundaryRadius,
  heightAtIslet,
  insideIslet,
  pathDistanceAt,
} from './layout.ts';

describe('frostpeak summit layout', () => {
  it('has five terraces with radii 12, 16, 17, 19, 23 that do not overlap', () => {
    expect(FROST_ISLETS.map((d) => d.radius)).toEqual([12, 16, 17, 19, 23]);
    expect(FROST_ISLETS).toHaveLength(5);
    for (let i = 0; i < 5; i++) {
      const d = FROST_ISLETS[i]!;
      const c = FROST_ISLET_DEFS[i]!;
      expect(c.x).toBe(d.x);
      expect(c.z).toBe(d.z);
      for (let j = i + 1; j < 5; j++) {
        const o = FROST_ISLETS[j]!;
        expect(Math.hypot(d.x - o.x, d.z - o.z)).toBeGreaterThan(d.radius + o.radius + 2);
      }
    }
  });

  it('has organic outlines and a terrace 3 that is longer than wide', () => {
    for (let i = 0; i < FROST_ISLET_DEFS.length; i++) {
      const d = FROST_ISLET_DEFS[i]!;
      let min = Infinity;
      let max = 0;
      for (let k = 0; k < 96; k++) {
        const r = boundaryRadius(i, (k / 96) * Math.PI * 2);
        min = Math.min(min, r / d.radius);
        max = Math.max(max, r / d.radius);
      }
      expect(max - min).toBeGreaterThan(0.08);
      expect(min).toBeGreaterThan(0.76);
      expect(max).toBeLessThan(1.2);
    }
    const d3 = FROST_ISLET_DEFS[3]!;
    const ax = d3.stretchAxis;
    const ux = Math.cos(ax);
    const uz = Math.sin(ax);
    const vx = -uz;
    const vz = ux;
    let umin = Infinity;
    let umax = -Infinity;
    let vmin = Infinity;
    let vmax = -Infinity;
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      const R = boundaryRadius(3, a);
      const x = Math.cos(a) * R;
      const z = Math.sin(a) * R;
      const u = x * ux + z * uz;
      const v = x * vx + z * vz;
      umin = Math.min(umin, u);
      umax = Math.max(umax, u);
      vmin = Math.min(vmin, v);
      vmax = Math.max(vmax, v);
    }
    expect(umax - umin).toBeGreaterThan((vmax - vmin) * 1.2);
  });

  it('takes a route different from the meadow, caves and ember hollow', () => {
    const signature = (islets: readonly { x: number; z: number }[]) =>
      islets.map((d) => `${d.x.toFixed(1)},${d.z.toFixed(1)}`).join('|');
    expect(signature(FROST_ISLETS)).not.toBe(signature(ISLETS));
    expect(signature(FROST_ISLETS)).not.toBe(signature(CAVES_ISLETS));
    expect(signature(FROST_ISLETS)).not.toBe(signature(EMBER_ISLETS));
    const first = FROST_BRIDGES[0]!;
    const last = FROST_BRIDGES[3]!;
    expect(Math.sign(first.dirZ)).not.toBe(Math.sign(last.dirZ));
    expect(Math.sign(first.dirX)).not.toBe(Math.sign(last.dirX));
  });

  it('keeps the centres flat and walkable, clear of every solid prop', () => {
    for (let i = 0; i < FROST_ISLETS.length; i++) {
      const d = FROST_ISLETS[i]!;
      expect(insideIslet(i, d.x, d.z, 1.5)).toBe(true);
      expect(Math.abs(heightAtIslet(i, d.x, d.z))).toBeLessThan(0.01);
      for (let a = 0; a < Math.PI * 2; a += 0.4) {
        const R = boundaryRadius(i, a);
        expect(Math.abs(heightAtIslet(i, d.x + Math.cos(a) * R * 0.5, d.z + Math.sin(a) * R * 0.5))).toBeLessThan(0.01);
      }
      for (const c of [...FROST_ROCKS, ...FROST_LANDMARK_COLLIDERS]) {
        if (c.islet !== i) continue;
        expect(Math.hypot(d.x - c.x, d.z - c.z)).toBeGreaterThan(c.r + 1.5);
      }
    }
  });

  it('joins consecutive terraces with four bridges 8 to 14 m long', () => {
    expect(FROST_BRIDGES).toHaveLength(4);
    for (let i = 0; i < FROST_BRIDGES.length; i++) {
      const b = FROST_BRIDGES[i]!;
      expect(b.from).toBe(i);
      expect(b.to).toBe(i + 1);
      expect(b.length).toBeGreaterThanOrEqual(8);
      expect(b.length).toBeLessThanOrEqual(14);
      expect(insideIslet(i, b.startX, b.startZ, -0.02)).toBe(true);
      expect(insideIslet(i + 1, b.endX, b.endZ, -0.02)).toBe(true);
      expect(b.colLength).toBeGreaterThan(b.length);
      const a = FROST_ISLETS[i]!;
      const c = FROST_ISLETS[i + 1]!;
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

  it('winds each path inside its terrace and joins the bridge heads', () => {
    for (let i = 0; i < FROST_ISLETS.length; i++) {
      const segs = FROST_PATHS[i]!;
      expect(segs.length).toBeGreaterThanOrEqual(3);
      for (const s of segs) {
        expect(insideIslet(i, s.ax, s.az, -0.02)).toBe(true);
        expect(insideIslet(i, s.bx, s.bz, -0.02)).toBe(true);
      }
      if (i === 0) {
        const last = segs[segs.length - 1]!;
        const b0 = FROST_BRIDGES[0]!;
        expect(Math.hypot(last.bx - b0.startX, last.bz - b0.startZ)).toBeLessThan(0.01);
      } else if (i < 4) {
        const first = segs[0]!;
        const last = segs[segs.length - 1]!;
        const inB = FROST_BRIDGES[i - 1]!;
        const outB = FROST_BRIDGES[i]!;
        expect(Math.hypot(first.ax - inB.endX, first.az - inB.endZ)).toBeLessThan(0.01);
        expect(Math.hypot(last.bx - outB.startX, last.bz - outB.startZ)).toBeLessThan(0.01);
      } else {
        const first = segs[0]!;
        const inB = FROST_BRIDGES[3]!;
        expect(Math.hypot(first.ax - inB.endX, first.az - inB.endZ)).toBeLessThan(0.01);
      }
    }
  });

  it('puts the snowman on the start path 5 to 7 m before the first bridge, just before the ice wall', () => {
    const b0 = FROST_BRIDGES[0]!;
    expect(insideIslet(0, FROST_SNOWMAN.x, FROST_SNOWMAN.z, 0.4)).toBe(true);
    expect(pathDistanceAt(0, FROST_SNOWMAN.x, FROST_SNOWMAN.z)).toBeLessThan(0.05);
    const toBridge = Math.hypot(FROST_SNOWMAN.x - b0.startX, FROST_SNOWMAN.z - b0.startZ);
    expect(toBridge).toBeGreaterThanOrEqual(5);
    expect(toBridge).toBeLessThanOrEqual(7);
    // straight along the bridge heading, with the wall in between the snowman and the terrace edge
    const alongSnow = (FROST_SNOWMAN.x - b0.startX) * b0.dirX + (FROST_SNOWMAN.z - b0.startZ) * b0.dirZ;
    expect(alongSnow).toBeCloseTo(-toBridge, 4);
    expect(FROST_WALL.dir).toBeCloseTo(Math.atan2(b0.dirZ, b0.dirX), 4);
    expect(FROST_WALL.w).toBeGreaterThanOrEqual(BRIDGE_WIDTH);
    const wallAlong = (FROST_WALL.x - b0.startX) * b0.dirX + (FROST_WALL.z - b0.startZ) * b0.dirZ;
    const wallLat = (FROST_WALL.x - b0.startX) * b0.nx + (FROST_WALL.z - b0.startZ) * b0.nz;
    expect(Math.abs(wallLat)).toBeLessThan(0.05);
    expect(wallAlong).toBeGreaterThan(-0.1);
    expect(wallAlong).toBeLessThan(1.0);
    const snowToWall = Math.hypot(FROST_WALL.x - FROST_SNOWMAN.x, FROST_WALL.z - FROST_SNOWMAN.z);
    expect(snowToWall).toBeGreaterThanOrEqual(5);
    expect(snowToWall).toBeLessThanOrEqual(7);
    // the wall spans the bridge width perpendicular to its heading
    for (const side of [-1, 1]) {
      const px = FROST_WALL.x + b0.nx * side * (BRIDGE_WIDTH * 0.5);
      const pz = FROST_WALL.z + b0.nz * side * (BRIDGE_WIDTH * 0.5);
      expect(Math.abs((px - FROST_WALL.x) * b0.dirX + (pz - FROST_WALL.z) * b0.dirZ)).toBeLessThan(0.01);
    }
  });

  it('keeps rocks solid, sparse, off the boss court and clear of bridges, paths and landmarks', () => {
    const perIslet = [0, 0, 0, 0, 0];
    for (const r of FROST_ROCKS) {
      perIslet[r.islet] = (perIslet[r.islet] ?? 0) + 1;
      expect(r.r).toBeGreaterThan(0.6);
      expect(insideIslet(r.islet, r.x, r.z, r.r + 0.3)).toBe(true);
      expect(pathDistanceAt(r.islet, r.x, r.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + r.r);
      for (const b of FROST_BRIDGES) {
        for (const h of [
          { x: b.startX, z: b.startZ },
          { x: b.endX, z: b.endZ },
        ]) {
          expect(Math.hypot(r.x - h.x, r.z - h.z)).toBeGreaterThan(5);
        }
      }
      for (const c of FROST_LANDMARK_COLLIDERS) {
        if (c.islet !== r.islet) continue;
        expect(Math.hypot(r.x - c.x, r.z - c.z)).toBeGreaterThan(r.r + c.r);
      }
      const def = FROST_ISLET_DEFS[r.islet]!;
      expect(Math.hypot(r.x - def.x, r.z - def.z)).toBeGreaterThan(def.radius * 0.5);
      // no rock in the central sliding lanes
      for (const e of [
        { x: FROST_SNOWMAN.x, z: FROST_SNOWMAN.z, r: 1.4 },
        { x: FROST_ECHO.x, z: FROST_ECHO.z, r: 1.4 },
      ]) {
        if (r.islet === 0) expect(Math.hypot(r.x - e.x, r.z - e.z)).toBeGreaterThan(r.r + e.r);
      }
      expect(insideIslet(0, FROST_LANDMARKS.basalt.x, FROST_LANDMARKS.basalt.z, 0)).toBe(true);
    }
    expect(perIslet[4]).toBe(0);
    for (let i = 0; i < 5; i++) expect(perIslet[i]!).toBeLessThanOrEqual(3);
    expect(FROST_ROCKS.length).toBeGreaterThanOrEqual(5);
  });

  it('leaves a free straight lane of at least 12 m through the middle of every arena', () => {
    const solids = [...FROST_ROCKS, ...FROST_LANDMARK_COLLIDERS];
    for (let i = 0; i < FROST_ISLETS.length; i++) {
      const def = FROST_ISLET_DEFS[i]!;
      let found = false;
      for (let k = 0; k < 180 && !found; k++) {
        const a = (k / 180) * Math.PI;
        const ux = Math.cos(a);
        const uz = Math.sin(a);
        let clear = true;
        for (let s = -6; s <= 6.0001; s += 0.25) {
          const x = def.x + ux * s;
          const z = def.z + uz * s;
          if (!insideIslet(i, x, z, 0.4)) {
            clear = false;
            break;
          }
          for (const c of solids) {
            if (c.islet !== i) continue;
            if (Math.hypot(x - c.x, z - c.z) < c.r + 0.3) {
              clear = false;
              break;
            }
          }
          if (!clear) break;
        }
        if (clear) found = true;
      }
      expect(found).toBe(true);
    }
  });

  it('puts the echo stone low beside the start path, clear of the snowman and the wall', () => {
    expect(insideIslet(0, FROST_ECHO.x, FROST_ECHO.z, 0.5)).toBe(true);
    const pd = pathDistanceAt(0, FROST_ECHO.x, FROST_ECHO.z);
    expect(pd).toBeGreaterThan(PATH_WIDTH * 0.5 + 0.3);
    expect(pd).toBeLessThan(2.4);
    expect(Math.hypot(FROST_ECHO.x - FROST_SNOWMAN.x, FROST_ECHO.z - FROST_SNOWMAN.z)).toBeGreaterThan(2.5);
    expect(Math.hypot(FROST_ECHO.x - FROST_WALL.x, FROST_ECHO.z - FROST_WALL.z)).toBeGreaterThan(3.0);
    const b0 = FROST_BRIDGES[0]!;
    expect(Math.hypot(FROST_ECHO.x - b0.startX, FROST_ECHO.z - b0.startZ)).toBeGreaterThan(4);
  });

  it('places the fishing hole and wool tent near the outgoing bridges of arenas 1 and 2', () => {
    expect(FROST_CURIO.map((c) => c.kind)).toEqual(['fishingHole', 'woolTent']);
    expect(FROST_CURIO.map((c) => c.islet)).toEqual([1, 2]);
    for (const cur of FROST_CURIO) {
      const i = cur.islet;
      const b = FROST_BRIDGES[i]!;
      const d = Math.hypot(cur.x - b.startX, cur.z - b.startZ);
      expect(d).toBeLessThan(5.2);
      expect(d).toBeGreaterThan(2.4);
      expect(insideIslet(i, cur.x, cur.z, 1.2)).toBe(true);
      expect(pathDistanceAt(i, cur.x, cur.z)).toBeGreaterThan(PATH_WIDTH * 0.5 + 1.2);
      for (const c of [...FROST_ROCKS, ...FROST_LANDMARK_COLLIDERS]) {
        if (c.islet !== i) continue;
        expect(Math.hypot(cur.x - c.x, cur.z - c.z)).toBeGreaterThan(c.r + 1.0);
      }
    }
  });

  it('has one landmark per terrace inside the rim, outside the fighting court and solid', () => {
    const spots = [
      { islet: 0, ...FROST_LANDMARKS.gate },
      { islet: 1, ...FROST_LANDMARKS.shrine },
      { islet: 2, ...FROST_LANDMARKS.bells },
      { islet: 3, x: FROST_LANDMARKS.waterfall.x, z: FROST_LANDMARKS.waterfall.z },
      { islet: 4, ...FROST_LANDMARKS.palace },
    ];
    for (const s of spots) {
      const def = FROST_ISLET_DEFS[s.islet]!;
      expect(insideIslet(s.islet, s.x, s.z, 1.0)).toBe(true);
      expect(Math.hypot(s.x - def.x, s.z - def.z)).toBeGreaterThan(def.clearRadius);
    }
    for (const c of FROST_LANDMARK_COLLIDERS) {
      expect(insideIslet(c.islet, c.x, c.z, 0.1)).toBe(true);
      for (const b of FROST_BRIDGES) {
        if (b.from !== c.islet && b.to !== c.islet) continue;
        const hx = b.from === c.islet ? b.startX : b.endX;
        const hz = b.from === c.islet ? b.startZ : b.endZ;
        expect(Math.hypot(c.x - hx, c.z - hz)).toBeGreaterThan(c.r + 1.5);
      }
    }
    expect(FROST_LANDMARKS.waterfall.width).toBeGreaterThanOrEqual(8);
    expect(FROST_LANDMARKS.waterfall.height).toBeGreaterThanOrEqual(4);
  });
});
