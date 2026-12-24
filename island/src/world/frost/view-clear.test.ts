import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createFrostWorld } from './world.ts';
import { FROST_BRIDGES, FROST_ISLET_DEFS } from './layout.ts';

const TO_CAMERA = new THREE.Vector3(0, 18.5, 15.5).multiplyScalar(0.72);
const SKIP_NAMES = new Set([
  'frost_backdrop',
  'frost_cloud_sea',
  'frost_distant_peaks',
  'frost_mist',
  'frost_snowfall',
  'frost_wind_streaks',
  'frost_steam_puffs',
  'frost_flames',
]);

function collectTriangles(world: { root: THREE.Object3D }): Map<number, THREE.Triangle[]> {
  const columns = new Map<number, THREE.Triangle[]>();
  world.root.updateMatrixWorld(true);
  world.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.name.startsWith('frost_ground_') || mesh.name.startsWith('frost_bridge_slabs_')) return;
    // tall props fade out around the camera-to-focus line in their shader
    if (mesh.userData.fadeNearFocus) return;
    if (SKIP_NAMES.has(mesh.name)) return;
    const mat = mesh.material as THREE.Material | undefined;
    if (mat && (mat as THREE.Material & { transparent?: boolean }).transparent) return;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const index = geo.index;
    const count = index ? index.count : pos.count;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(pos, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(pos, ic).applyMatrix4(mesh.matrixWorld);
      const lo = Math.floor(Math.min(a.x, b.x, c.x));
      const hi = Math.floor(Math.max(a.x, b.x, c.x));
      for (let col = lo; col <= hi; col++) {
        let list = columns.get(col);
        if (!list) {
          list = [];
          columns.set(col, list);
        }
        list.push(new THREE.Triangle(a.clone(), b.clone(), c.clone()));
      }
    }
  });
  return columns;
}

describe('frostpeak backdrop and rim', () => {
  it.each(['high', 'low'] as const)('never stands between the camera and walkable ground (%s quality)', (quality) => {
    const world = createFrostWorld(quality);
    const propsMesh = world.root.getObjectByName('frost_props_merged');
    const pinesMesh = world.root.getObjectByName('frost_pines');
    expect(propsMesh?.userData.fadeNearFocus).toBe(true);
    expect(pinesMesh?.userData.fadeNearFocus).toBe(true);
    for (let i = 0; i < FROST_BRIDGES.length; i++) void world.openBridge(i);
    for (let i = 0; i < 80; i++) world.update(0.05, new THREE.Vector3());
    const columns = collectTriangles(world);
    const ray = new THREE.Ray(new THREE.Vector3(), TO_CAMERA.clone().normalize());
    const hit = new THREE.Vector3();
    const dir = TO_CAMERA.clone();
    const maxDist = dir.length();
    dir.normalize();
    const hidden: string[] = [];
    let spots = 0;
    const isBlocked = (x: number, y: number, z: number): boolean => {
      ray.origin.set(x, y, z);
      const list = columns.get(Math.floor(x)) ?? [];
      for (let i = 0; i < list.length; i++) {
        if (
          ray.intersectTriangle(list[i]!.a, list[i]!.b, list[i]!.c, false, hit) &&
          hit.distanceTo(ray.origin) < maxDist
        ) {
          return true;
        }
      }
      return false;
    };

    for (const def of FROST_ISLET_DEFS) {
      const pad = def.radius * 1.05;
      for (let x = Math.floor(def.x - pad); x <= Math.ceil(def.x + pad); x++) {
        for (let z = Math.floor(def.z - pad); z <= Math.ceil(def.z + pad); z++) {
          if (!world.isWalkable(x, z)) continue;
          spots++;
          if (isBlocked(x, world.heightAt(x, z) + 0.8, z)) hidden.push(`${x},${z}`);
        }
      }
    }

    // every walkable point of every open bridge
    for (const b of FROST_BRIDGES) {
      const steps = Math.ceil(b.length / 0.5);
      for (let s = 0; s <= steps; s++) {
        const t = (s / steps) * b.length;
        for (let lat = -1.7; lat <= 1.71; lat += 0.4) {
          const x = b.startX + b.dirX * t + b.nx * lat;
          const z = b.startZ + b.dirZ * t + b.nz * lat;
          if (!world.isWalkable(x, z)) continue;
          spots++;
          if (isBlocked(x, world.heightAt(x, z) + 0.8, z)) hidden.push(`${x.toFixed(1)},${z.toFixed(1)}`);
        }
      }
    }

    expect(spots).toBeGreaterThan(3000);
    expect(hidden).toEqual([]);
    world.dispose();
  });
});
