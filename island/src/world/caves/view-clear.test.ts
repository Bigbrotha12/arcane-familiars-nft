import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createCavesWorld } from './world.ts';

// Direction from the player to the camera; matches CAM_OFFSET and the default zoom in the stage.
const TO_CAMERA = new THREE.Vector3(0, 18.5, 15.5).multiplyScalar(0.72);

describe('crystal caves backdrop', () => {
  it.each(['high', 'low'] as const)('never stands between the camera and the player (%s quality)', (quality) => {
    const world = createCavesWorld(quality);
    for (let i = 0; i < 4; i++) void world.openBridge(i);
    for (let i = 0; i < 100; i++) world.update(0.05, new THREE.Vector3());
    const rock = world.root.getObjectByName('cave_background_rock') as THREE.Mesh;
    expect(rock).toBeTruthy();
    const pos = rock.geometry.getAttribute('position');
    const index = rock.geometry.index!;
    // Rays keep a constant x, so triangles are bucketed by the metre columns they cover.
    const columns = new Map<number, THREE.Triangle[]>();
    for (let i = 0; i < index.count; i += 3) {
      const t = new THREE.Triangle();
      t.a.fromBufferAttribute(pos, index.getX(i));
      t.b.fromBufferAttribute(pos, index.getX(i + 1));
      t.c.fromBufferAttribute(pos, index.getX(i + 2));
      const lo = Math.floor(Math.min(t.a.x, t.b.x, t.c.x));
      const hi = Math.floor(Math.max(t.a.x, t.b.x, t.c.x));
      for (let c = lo; c <= hi; c++) columns.set(c, [...(columns.get(c) ?? []), t]);
    }
    const ray = new THREE.Ray(new THREE.Vector3(), TO_CAMERA.clone().normalize());
    const hit = new THREE.Vector3();
    const hidden: string[] = [];
    let spots = 0;
    for (let x = -90; x < 60; x++) {
      for (let z = -60; z < 50; z++) {
        if (!world.isWalkable(x, z)) continue;
        spots++;
        ray.origin.set(x, world.heightAt(x, z) + 0.8, z);
        const blocked = (columns.get(x) ?? []).some(
          (t) => ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.distanceTo(ray.origin) < TO_CAMERA.length()
        );
        if (blocked) hidden.push(`${x},${z}`);
      }
    }
    expect(spots).toBeGreaterThan(3000);
    expect(hidden).toEqual([]);
    world.dispose();
  });
});
