import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createForestWorld } from './world.ts';
import { FOREST_BRIDGES, FOREST_ISLET_DEFS } from './layout.ts';

/** From a spot on the ground to the camera that looks at it. */
const TO_CAMERA = new THREE.Vector3(0, 18.5, 15.5);
const DIR = TO_CAMERA.clone().normalize();
const REACH = TO_CAMERA.length();
/** Everything solid; light, mist, air leaves and the plants at ankle height are not in the way. */
const SOLID = /^forest_(wood|far_wood|rim|bridge|leaves|far_leaves)/;

type Triangle = readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3];

function solids(root: THREE.Object3D): {
  columns: Map<number, Triangle[]>;
  sprays: Map<number, THREE.Vector4[]>;
  names: Set<string>;
} {
  const columns = new Map<number, Triangle[]>();
  const sprays = new Map<number, THREE.Vector4[]>();
  const names = new Set<string>();
  const add = <T>(map: Map<number, T[]>, lo: number, hi: number, item: T): void => {
    for (let c = Math.floor(lo); c <= Math.floor(hi); c++) {
      const list = map.get(c);
      if (list) list.push(item);
      else map.set(c, [item]);
    }
  };
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !SOLID.test(mesh.name)) return;
    names.add(mesh.name);
    const spot = mesh.geometry.getAttribute('iSpot');
    if (spot) {
      for (let i = 0; i < spot.count; i++) {
        const s = new THREE.Vector4(spot.getX(i), spot.getY(i), spot.getZ(i), spot.getW(i));
        add(sprays, s.x - s.w, s.x + s.w, s);
      }
      return;
    }
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index!;
    const v = (i: number): THREE.Vector3 =>
      new THREE.Vector3().fromBufferAttribute(pos, index.getX(i)).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i + 2 < index.count; i += 3) {
      const t: Triangle = [v(i), v(i + 1), v(i + 2)];
      add(columns, Math.min(t[0].x, t[1].x, t[2].x), Math.max(t[0].x, t[1].x, t[2].x), t);
    }
  });
  return { columns, sprays, names };
}

describe('shadow forest trunks, crowns and roots', () => {
  it.each(['high', 'low'] as const)('never stand between the camera and walkable ground (%s quality)', (quality) => {
    const world = createForestWorld(quality);
    for (let i = 0; i < FOREST_BRIDGES.length; i++) void world.openBridge(i);
    for (let i = 0; i < 80; i++) world.update(0.05, new THREE.Vector3());
    const { columns, sprays, names } = solids(world.root);
    expect([...names].filter((n) => n.startsWith('forest_wood')).length).toBe(5);
    expect([...names].filter((n) => n.startsWith('forest_leaves')).length).toBe(5);

    const ray = new THREE.Ray(new THREE.Vector3(), DIR);
    const hit = new THREE.Vector3();
    const hidden: string[] = [];
    let spots = 0;
    const check = (x: number, z: number): void => {
      if (!world.isWalkable(x, z)) return;
      spots++;
      ray.origin.set(x, world.heightAt(x, z) + 0.8, z);
      for (const t of columns.get(Math.floor(x)) ?? []) {
        if (ray.intersectTriangle(t[0], t[1], t[2], false, hit) && hit.distanceTo(ray.origin) < REACH) {
          hidden.push(`wood ${x.toFixed(1)},${z.toFixed(1)} at ${hit.y.toFixed(1)}`);
          return;
        }
      }
      for (const s of sprays.get(Math.floor(x)) ?? []) {
        hit.set(s.x, s.y, s.z);
        // a spray is mostly air towards its corners
        if (ray.distanceToPoint(hit) < s.w * 0.7 && hit.distanceTo(ray.origin) < REACH) {
          hidden.push(`leaves ${x.toFixed(1)},${z.toFixed(1)} at ${s.y.toFixed(1)}`);
          return;
        }
      }
    };
    for (const def of FOREST_ISLET_DEFS) {
      const pad = Math.ceil(def.radius * 1.12);
      for (let i = -pad; i <= pad; i++)
        for (let j = -pad; j <= pad; j++) check(Math.round(def.x) + i, Math.round(def.z) + j);
    }
    for (const b of FOREST_BRIDGES) {
      const steps = Math.ceil(b.length / 0.5);
      for (let s = 0; s <= steps; s++) {
        const t = (s / steps) * b.length;
        for (let lat = -1.7; lat <= 1.71; lat += 0.4)
          check(b.startX + b.dirX * t + b.nx * lat, b.startZ + b.dirZ * t + b.nz * lat);
      }
    }
    expect(spots).toBeGreaterThan(3000);
    expect(hidden).toEqual([]);
    world.dispose();
  });
});
