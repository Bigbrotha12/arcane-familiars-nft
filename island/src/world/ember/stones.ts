import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { EMBER_STONES, STONE_HEIGHT } from './layout.ts';
import { createEmberToonMaterial } from './toon.ts';

const COLUMN = 0.46;
const RAMP = 0.3;

/** How high a place stands on one of the raised stones. */
export function stoneHeightAt(x: number, z: number): number {
  for (const list of EMBER_STONES) {
    for (const s of list) {
      const inside = s.r + RAMP - Math.hypot(x - s.x, z - s.z);
      if (inside > 0) return STONE_HEIGHT * Math.min(1, inside / RAMP);
    }
  }
  return 0;
}

/** Clusters of basalt columns a step above the floor, pale so they read as the safe place. */
export function createEmberStones(): THREE.Mesh {
  const pos: number[] = [];
  const col: number[] = [];
  const rnd = mulberry32(0x57011e5);
  const top = new THREE.Color(0x83799c);
  const cool = new THREE.Color(0x5f9aa6);
  const side = new THREE.Color(0x4d4460);
  const c = new THREE.Color();
  const tri = (a: number[], b: number[], d: number[], shade: THREE.Color): void => {
    pos.push(...a, ...b, ...d);
    for (let i = 0; i < 3; i++) col.push(shade.r, shade.g, shade.b);
  };
  for (const s of EMBER_STONES.flat()) {
    const turn = rnd() * Math.PI;
    for (let q = -4; q <= 4; q++) {
      for (let r = -4; r <= 4; r++) {
        const lx = COLUMN * Math.sqrt(3) * (q + r / 2);
        const lz = COLUMN * 1.5 * r;
        const d = Math.hypot(lx, lz);
        if (d > s.r - COLUMN * 0.45) continue;
        const x = s.x + lx * Math.cos(turn) - lz * Math.sin(turn);
        const z = s.z + lx * Math.sin(turn) + lz * Math.cos(turn);
        const edge = d > s.r - COLUMN * 1.7;
        const h = STONE_HEIGHT + (rnd() - 0.5) * 0.03 - (edge ? 0.03 : 0);
        const size = COLUMN * (0.95 - rnd() * 0.03);
        const corner = (k: number, y: number, m = 1): number[] => {
          const a = turn + ((k + 0.5) / 6) * Math.PI * 2;
          return [x + Math.cos(a) * size * m, y, z + Math.sin(a) * size * m];
        };
        c.copy(top)
          .lerp(cool, edge ? 0.5 : rnd() * 0.18)
          .multiplyScalar(0.86 + rnd() * 0.18);
        const bevel = c.clone().multiplyScalar(1.16);
        const wall = side.clone().multiplyScalar(0.85 + rnd() * 0.3);
        for (let k = 0; k < 6; k++) {
          tri([x, h, z], corner(k + 1, h, 0.84), corner(k, h, 0.84), c);
          tri(corner(k, h, 0.84), corner(k + 1, h, 0.84), corner(k + 1, h - 0.05), bevel);
          tri(corner(k, h, 0.84), corner(k + 1, h - 0.05), corner(k, h - 0.05), bevel);
          tri(corner(k, h - 0.05), corner(k + 1, h - 0.05), corner(k + 1, -0.1), wall);
          tri(corner(k, h - 0.05), corner(k + 1, -0.1), corner(k, -0.1), wall);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    createEmberToonMaterial({ vertexColors: true, flatShading: true, islet: -2, rim: 0.15 })
  );
  mesh.name = 'ember_stones';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}
