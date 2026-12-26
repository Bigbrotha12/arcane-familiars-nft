import * as THREE from 'three';
import { Sculpt } from '../forest/sculpt.ts';
import type { Vec3 } from '../forest/sculpt.ts';
import { mulberry32 } from '../noise.ts';
import { frame } from './furnish.ts';
import type { BridgeDef } from './layout.ts';
import { BRIDGE_DECK_Y, BRIDGE_WIDTH } from './layout.ts';
import { openBook } from './landmarks.ts';
import { HUES, PAINT, createPropMaterial } from './paint.ts';

const GROW_SECONDS = 2.5;

export interface ArchiveBridgeView {
  root: THREE.Group;
  openBridge(index: number): Promise<void>;
  isOpen(index: number): boolean;
  reset(): void;
  update(dt: number): void;
  setProgressDebug(index: number, progress: number, open: boolean): void;
}

/** Marble slabs like stepping stones, every third one a giant open book, held by brass chains on both sides. */
function buildBridge(def: BridgeDef): THREE.BufferGeometry {
  const sc = new Sculpt();
  const rnd = mulberry32(7700 + def.index * 91);
  const heading = Math.atan2(def.dirZ, def.dirX);
  const p = (t: number, lat: number, y: number): Vec3 => [
    def.startX + def.dirX * t + def.nx * lat,
    y,
    def.startZ + def.dirZ * t + def.nz * lat,
  ];
  const n = Math.round((def.length + 0.6) / 1.55);
  const pitch = (def.length + 0.6) / n;
  const rise: number[] = [];
  const mark = (t: number): void => {
    while (rise.length < sc.count) rise.push(Math.min(1, Math.max(0, t)));
  };
  const half = BRIDGE_WIDTH / 2;
  for (let k = 0; k < n; k++) {
    const t = -0.3 + (k + 0.5) * pitch;
    const c = p(t, 0, 0);
    const yaw = heading - Math.PI / 2;
    const book = k % 3 === 1 && k < n - 1;
    if (book) {
      openBook(
        sc,
        c[0],
        BRIDGE_DECK_Y - 0.3,
        c[2],
        heading,
        BRIDGE_WIDTH,
        pitch - 0.1,
        [0x2f7a80, 0xb85a50, 0x3f5a86, 0xc8964a][(k + def.index) % 4]!
      );
      sc.box(p(t, 0, BRIDGE_DECK_Y - 0.42), [BRIDGE_WIDTH - 0.1, 0.24, pitch - 0.16], yaw, HUES.paper, {});
      sc.box(p(t, 0, BRIDGE_DECK_Y - 0.57), [BRIDGE_WIDTH + 0.12, 0.08, pitch - 0.06], yaw, 0x2f6a72, {});
    } else {
      const drop = (rnd() - 0.5) * 0.03;
      sc.box(p(t, 0, BRIDGE_DECK_Y - 0.17 + drop), [BRIDGE_WIDTH, 0.34, pitch - 0.1], yaw, HUES.marble, {
        surface: PAINT.marble,
      });
      sc.box(p(t, 0, BRIDGE_DECK_Y - 0.4 + drop), [BRIDGE_WIDTH - 0.5, 0.2, pitch - 0.4], yaw, HUES.marbleShade, {
        surface: PAINT.marble,
        moss: 0.3,
      });
      for (const s of [-1, 1])
        sc.box(p(t, s * (half - 0.3), BRIDGE_DECK_Y + 0.004 + drop), [0.09, 0.02, pitch - 0.1], yaw, HUES.brass, {
          surface: PAINT.brass,
        });
      const f = frame(c[0], c[2], heading);
      const base = sc.count;
      // a teal lozenge let into every slab
      for (const [a, b] of [
        [-0.62, 0],
        [0, -0.42],
        [0.62, 0],
        [0, 0.42],
      ] as const) {
        sc.vertex(f(a, BRIDGE_DECK_Y + 0.012 + drop, b), [0, 1, 0], new THREE.Color(HUES.teal), a, b, {
          surface: PAINT.marble,
        });
      }
      sc.quad(base, base + 1, base + 2, base + 3);
    }
    mark(k / n);
  }
  const posts = Math.max(3, Math.round(def.length / 2.9));
  for (const s of [-1, 1]) {
    const lat = s * (half + 0.2);
    for (let k = 0; k <= posts; k++) {
      const t = (k / posts) * def.length;
      const c = p(t, lat, 0);
      sc.lathe(
        [c[0], -0.75, c[2]],
        [
          [0.001, 0],
          [0.12, 0.1],
          [0.1, 0.5],
          [0.1, 1.06],
          [0.17, 1.12],
          [0.17, 1.2],
          [0.001, 1.3],
        ],
        [HUES.brass],
        { surface: PAINT.brass, segs: 8 }
      );
      sc.blob([c[0], 0.56, c[2]], [0.13, 0.13, 0.13], 0xffe0a4, { segs: 8, rings: 5, lump: 0, glow: 0.8 });
      mark(k / posts);
      if (k === posts) continue;
      const links = 12;
      for (let j = 0; j < links; j++) {
        const u = (j + 0.5) / links;
        const y = 0.36 - Math.sin(u * Math.PI) * 0.26;
        const q = p(t + (u * def.length) / posts, lat, y);
        sc.box(q, j % 2 ? [0.05, 0.1, 0.2] : [0.12, 0.05, 0.2], heading - Math.PI / 2, HUES.brass, {
          surface: PAINT.brass,
        });
      }
      mark((k + 0.5) / posts);
    }
  }
  const geo = sc.geometry();
  geo.setAttribute('aRise', new THREE.Float32BufferAttribute(rise, 1));
  return geo;
}

interface BridgeState {
  mesh: THREE.Mesh;
  progress: THREE.IUniform<number>;
  growing: boolean;
  open: boolean;
  resolvers: (() => void)[];
}

export function createArchiveBridges(defs: readonly BridgeDef[]): ArchiveBridgeView {
  const root = new THREE.Group();
  root.name = 'archive_bridges';
  const states = defs.map((def): BridgeState => {
    const progress = { value: 0 };
    const mesh = new THREE.Mesh(buildBridge(def), createPropMaterial({ islet: -1, rise: progress }));
    mesh.name = `archive_bridge_${def.index}`;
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
