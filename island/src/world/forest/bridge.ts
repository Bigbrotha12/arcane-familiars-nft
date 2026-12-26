import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import type { BridgeDef } from './layout.ts';
import { BRIDGE_DECK_Y, BRIDGE_WIDTH } from './layout.ts';
import { mushroom } from './landmarks.ts';
import { SURFACE, Sculpt } from './sculpt.ts';
import type { Vec3 } from './sculpt.ts';
import { createForestMaterial } from './toon.ts';
import { WOOD } from './trees.ts';

const GROW_SECONDS = 2.5;

export interface ForestBridgeView {
  root: THREE.Group;
  openBridge(index: number): Promise<void>;
  isOpen(index: number): boolean;
  reset(): void;
  update(dt: number): void;
  setProgressDebug(index: number, progress: number, open: boolean): void;
}

/** Living roots woven across the gap: a moss deck between two thick pale roots that mark its edges. */
function buildBridge(def: BridgeDef, quality: 'high' | 'low'): THREE.BufferGeometry {
  const sc = new Sculpt();
  const rnd = mulberry32(7700 + def.index * 91);
  const L = def.length;
  const half = BRIDGE_WIDTH / 2;
  const at = (t: number, lat: number, y: number): Vec3 => [
    def.startX + def.dirX * t + def.nx * lat,
    y,
    def.startZ + def.dirZ * t + def.nz * lat,
  ];
  const steps = Math.ceil(L * (quality === 'high' ? 1.8 : 1.1));
  const weave = (
    lat: (t: number) => number,
    y: (t: number) => number,
    r: number,
    hex: number,
    moss: number,
    sides: number
  ): void => {
    const path: Vec3[] = [];
    const radii: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const t = -1.3 + ((L + 2.6) * k) / steps;
      path.push(at(t, lat(t), y(t)));
      const end = Math.min(1, Math.min(k, steps - k) / (steps * 0.12) + 0.35);
      radii.push(r * end * (0.94 + 0.1 * Math.sin(t * 1.3 + r * 40)));
    }
    sc.tube(path, radii, hex, {
      surface: hex === WOOD.birch ? SURFACE.birch : SURFACE.oak,
      sides,
      moss,
      lobes: 0.04,
      seed: r * 90,
    });
  };

  // the deck: overlapping moss-backed roots, flat enough to walk on
  const lanes = [-1.75, -1.25, -0.75, -0.25, 0.25, 0.75, 1.25, 1.75];
  lanes.forEach((lane, k) => {
    const ph = k * 1.9 + def.index;
    const r = 0.4;
    weave(
      (t) => lane + 0.13 * Math.sin(t * 0.75 + ph),
      (t) => BRIDGE_DECK_Y - r + 0.02 * Math.sin(t * 1.1 + ph),
      r,
      0x6d8a78,
      0.9,
      8
    );
  });
  // roots that cross below and between them
  for (let k = 0; k < Math.round(L / 1.5); k++) {
    const t = ((k + 0.5) * L) / Math.round(L / 1.5);
    const dir = k % 2 ? 1 : -1;
    const skew = 0.9 + rnd() * 0.5;
    const pts: Vec3[] = [];
    for (let j = 0; j <= 8; j++) {
      const u = j / 8;
      pts.push(
        at(
          t + (u - 0.5) * skew * 2 * dir,
          (u - 0.5) * (BRIDGE_WIDTH + 0.5),
          BRIDGE_DECK_Y - 0.19 + 0.08 * Math.sin(u * 13 + k)
        )
      );
    }
    sc.tube(
      pts,
      pts.map(() => 0.17),
      WOOD.oak,
      { surface: SURFACE.oak, sides: 6, moss: 0.6, seed: k }
    );
  }
  // pale edge roots, twisting a thinner one around each
  for (const side of [-1, 1]) {
    weave(
      (t) => side * (half + 0.14 + 0.13 * Math.sin(t * 1.15 + side)),
      (t) => 0.13 + 0.08 * Math.sin(t * 0.8 + side * 2),
      0.27,
      WOOD.birch,
      0.2,
      10
    );
    weave(
      (t) => side * (half + 0.12) + 0.3 * Math.sin(t * 1.7 + side),
      (t) => 0.16 + 0.27 * Math.cos(t * 1.7 + side),
      0.1,
      WOOD.oak,
      0.3,
      6
    );
    const lamps = Math.round(L / 1.7);
    for (let k = 0; k < lamps; k++) {
      const t = ((k + 0.5 + (rnd() - 0.5) * 0.3) * L) / lamps;
      const p = at(t, side * (half + 0.2), 0.34);
      const s = 0.85 + rnd() * 0.35;
      mushroom(sc, p[0], p[1], p[2], 0.2 * s, 0.17 * s, k % 2 ? 0xffc474 : 0xf6d8a4, 1.1);
      const q = at(t + 0.26, side * (half + 0.24), 0.32);
      mushroom(sc, q[0], q[1], q[2], 0.12 * s, 0.1 * s, 0xf6d8a4, 1.1);
    }
  }
  // threads that hang into the mist
  for (let k = 0; k < Math.round(L * 1.4); k++) {
    const t = rnd() * L;
    const lat = (rnd() - 0.5) * (BRIDGE_WIDTH + 0.6);
    const len = 1 + rnd() * 2.6;
    sc.tube(
      [at(t, lat, -0.4), at(t + 0.15, lat * 1.05, -0.4 - len * 0.5), at(t - 0.1, lat, -0.4 - len)],
      [0.08, 0.05, 0.01],
      WOOD.oak,
      { surface: SURFACE.oak, sides: 5 }
    );
  }

  const geo = sc.geometry();
  const rise = new Float32Array(sc.count);
  for (let k = 0; k < rise.length; k++) {
    const t = (sc.pos[k * 3]! - def.startX) * def.dirX + (sc.pos[k * 3 + 2]! - def.startZ) * def.dirZ;
    rise[k] = Math.min(1, Math.max(0, t / L));
  }
  geo.setAttribute('aRise', new THREE.BufferAttribute(rise, 1));
  return geo;
}

interface BridgeState {
  mesh: THREE.Mesh;
  progress: THREE.IUniform<number>;
  growing: boolean;
  open: boolean;
  resolvers: (() => void)[];
}

export function createForestBridges(defs: readonly BridgeDef[], quality: 'high' | 'low'): ForestBridgeView {
  const root = new THREE.Group();
  root.name = 'forest_bridges';
  const states = defs.map((def): BridgeState => {
    const progress = { value: 0 };
    const mesh = new THREE.Mesh(buildBridge(def, quality), createForestMaterial({ islet: -1, rise: progress }));
    mesh.name = `forest_bridge_${def.index}`;
    mesh.receiveShadow = true;
    mesh.visible = false;
    root.add(mesh);
    return { mesh, progress, growing: false, open: false, resolvers: [] };
  });
  const settle = (st: BridgeState): void => {
    for (const r of st.resolvers.splice(0)) r();
  };
  return {
    root,
    openBridge(index): Promise<void> {
      const st = states[index];
      if (!st || st.open) return Promise.resolve();
      if (!st.growing) {
        st.growing = true;
        st.progress.value = 0;
      }
      return new Promise((resolve) => st.resolvers.push(resolve));
    },
    isOpen: (index) => states[index]?.open ?? false,
    reset(): void {
      for (const st of states) {
        st.open = false;
        st.growing = false;
        st.progress.value = 0;
        st.mesh.visible = false;
        settle(st);
      }
    },
    update(dt): void {
      for (let k = 0; k < states.length; k++) {
        const st = states[k]!;
        if (!st.growing) continue;
        st.progress.value = Math.min(1, st.progress.value + dt / GROW_SECONDS);
        st.mesh.visible = true;
        if (st.progress.value >= 1) {
          st.growing = false;
          st.open = true;
          settle(st);
        }
      }
    },
    setProgressDebug(index, progress, open): void {
      const st = states[index];
      if (!st) return;
      st.progress.value = open ? 1 : progress;
      st.open = open;
      st.growing = false;
      st.mesh.visible = open || progress > 0;
    },
  };
}
