import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { FROST_FIRES } from './layout.ts';
import { createFrostToonMaterial } from './toon.ts';

/** Rings of stones with crossed logs in them. The flames belong to the view, which knows how high they burn. */
export function createCampFires(): THREE.Mesh {
  const pos: number[] = [];
  const col: number[] = [];
  const rnd = mulberry32(0xf12e5);
  const c = new THREE.Color();
  const add = (geo: THREE.BufferGeometry, m: THREE.Matrix4, hex: number, vary: number): void => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    const p = g.getAttribute('position');
    const shade = 1 + (rnd() - 0.5) * vary;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      c.setHex(hex).multiplyScalar(shade);
      col.push(c.r, c.g, c.b);
    }
    g.dispose();
  };
  const stone = new THREE.DodecahedronGeometry(1);
  const log = new THREE.CylinderGeometry(0.075, 0.095, 0.86, 7);
  const ash = new THREE.CylinderGeometry(0.5, 0.56, 0.06, 14);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (const f of FROST_FIRES.flat()) {
    add(ash, m.makeTranslation(f.x, 0.03, f.z), 0x2c2430, 0);
    const turn = rnd() * Math.PI;
    for (let k = 0; k < 10; k++) {
      const a = turn + (k / 10) * Math.PI * 2;
      const s = 0.15 + rnd() * 0.05;
      q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
      m.compose(
        new THREE.Vector3(f.x + Math.cos(a) * 0.6, s * 0.55, f.z + Math.sin(a) * 0.6),
        q,
        new THREE.Vector3(s * 1.2, s, s * 1.1)
      );
      add(stone, m, 0xa3a6ba, 0.3);
    }
    for (let k = 0; k < 5; k++) {
      const a = turn + (k / 5) * Math.PI * 2;
      const lean = new THREE.Vector3(-Math.cos(a) * 0.75, 1, -Math.sin(a) * 0.75).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean);
      m.compose(
        new THREE.Vector3(f.x + Math.cos(a) * 0.2, 0.3, f.z + Math.sin(a) * 0.2),
        q,
        new THREE.Vector3(1, 0.85, 1)
      );
      add(log, m, 0xb87a4c, 0.35);
    }
  }
  for (const g of [stone, log, ash]) g.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    createFrostToonMaterial({ vertexColors: true, flatShading: true, islet: -1, rim: 0.12, snowDust: 0 })
  );
  mesh.name = 'frost_camp_fires';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}
