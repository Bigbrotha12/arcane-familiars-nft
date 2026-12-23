import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EmberPuffField, EmberRingPool } from './ember.ts';
import { createEmberViews } from '../view/ember.ts';
import type { Game } from '../game/sim.ts';

describe('EmberPuffField', () => {
  it('spawns, drifts and drains its pool', () => {
    const puffs = new EmberPuffField(16);
    for (let i = 0; i < 10; i++) {
      puffs.spawn(0, 0.2, 0, 0.3 * i, 0.5, 0, 0.8, 0.3, 1.1, 0.9, 0.95, 1, 0.3, 1, 0.2, 0.2);
    }
    puffs.update(1 / 60, 0.1);
    expect(puffs.activeCount).toBe(10);
    expect(puffs.mesh.visible).toBe(true);
    for (let i = 0; i < 80; i++) puffs.update(1 / 60, 0.1 + i / 60);
    expect(puffs.activeCount).toBe(0);
    expect(puffs.mesh.visible).toBe(false);
    puffs.clear();
    puffs.dispose();
  });
});

describe('EmberRingPool', () => {
  it('grows a ring to the exact burst radius and clears cleanly', () => {
    const rings = new EmberRingPool(4);
    rings.spawn(2, 0.1, -3, 0.45, 5, 0.32, 0.42, 0xffffff, 1, true);
    let max = 0;
    for (let i = 0; i < 40; i++) {
      rings.update(1 / 60, i / 60);
      max = Math.max(max, rings.maxRadius());
    }
    expect(max).toBeCloseTo(5, 4);
    expect(rings.mesh.visible).toBe(false);
    rings.spawn(0, 0.1, 0, 0.45, 7, 0.4, 0.4, 0xffffff, 1, true);
    for (let i = 0; i < 10; i++) rings.update(1 / 60, i / 60);
    expect(rings.maxRadius()).toBeGreaterThan(2.5);
    rings.clear();
    expect(rings.maxRadius()).toBe(0);
    rings.dispose();
  });
});

describe('createEmberViews', () => {
  function stubGame(): { game: Game; pools: Record<string, unknown>[]; surges: Record<string, unknown>[] } {
    const pools: Record<string, unknown>[] = [
      { x: 0, z: 0, r: 2.4, islet: 1, state: 'lava', cool: 0, left: 0, seq: 1 },
      { x: 8, z: 0, r: 2.4, islet: 1, state: 'lava', cool: 0, left: 0, seq: 2 },
    ];
    const surges: Record<string, unknown>[] = [
      { ax: 2, az: 0, bx: 6, bz: 0, w: 2, state: 'warn', t: 0.5 },
      { ax: 0, az: 8, bx: 0, bz: 2, w: 2, state: 'flow', t: 1 },
    ];
    const game = {
      mode: 'playing',
      time: 0,
      islet: 1,
      boons: new Set<string>(),
      heroes: [{ x: -1.5, z: 0.2, yaw: 0, down: false }],
      enemies: [],
      assists: [],
      boss: {
        id: 1,
        wild: 'emberTitan',
        state: 'idle',
        x: 0,
        z: 6,
        yaw: 0,
        heat01: 0.7,
        door01: 0,
        drinkTarget: null,
        attackKind: null,
      },
      rule: {
        pools,
        surges,
        curio: { kind: 'brazier', x: 3, z: 3, islet: 1, progress: 0.7, used: false },
      },
    } as unknown as Game;
    return { game, pools, surges };
  }

  it('draws all ember states, reacts to pool changes and disposes everything', () => {
    const scene = new THREE.Scene();
    const world = { heightAt: () => 0 } as never;
    const views = createEmberViews({ scene, world, quality: 'high' });
    const root = scene.getObjectByName('ember_views');
    expect(root).toBeTruthy();
    const { game, pools } = stubGame();
    views.sync(game, 1 / 60, 0.1);
    // harden the first pool and step through the wave
    pools[0]!.state = 'glass';
    pools[0]!.left = 1;
    pools[0]!.seq = 2;
    for (let i = 0; i < 20; i++) views.sync(game, 1 / 60, 0.1 + i / 60);
    // burst it and check that a ring and shards appear
    pools[0]!.state = 'empty';
    pools[0]!.left = 0;
    pools[0]!.seq = 3;
    views.sync(game, 1 / 60, 0.6);
    const ringMesh = root!.children.find((o) => o.renderOrder === 2) as THREE.Mesh;
    expect(ringMesh).toBeTruthy();
    expect(ringMesh.visible).toBe(true);
    const ringDims = ringMesh.geometry.getAttribute('iDims') as THREE.InstancedBufferAttribute;
    expect(ringDims.array[0]).toBeGreaterThan(0.4);
    const shardMesh = root!.children.find((o) => o.renderOrder === 5) as THREE.Mesh;
    expect(shardMesh).toBeTruthy();
    expect(shardMesh.visible).toBe(true);
    views.clear();
    expect(root!.visible).toBe(false);
    views.dispose();
    expect(scene.getObjectByName('ember_views')).toBeUndefined();
    expect(scene.children.length).toBe(0);
  });
});
