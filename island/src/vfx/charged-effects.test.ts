import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Blow, BlowLook } from '../game/charged-attacks.ts';
import type { Game } from '../game/sim.ts';
import { createChargedKitFx } from '../view/charged-kits.ts';

describe('what charged attacks throw', () => {
  it('is drawn with its outline on the way, and gone afterwards', () => {
    const root = new THREE.Group();
    const world = { heightAt: () => 0 };
    const fx = createChargedKitFx({ world, quality: 'high' } as never, root, { value: 0 });
    const blows: Blow[] = [];
    const game = { blows } as unknown as Game;
    const drawn = (look: BlowLook): number[] =>
      ['', '_line'].map((part) => {
        const mesh = root.getObjectByName(`charged_${look}${part}`) as THREE.Mesh;
        return mesh.visible ? (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount : 0;
      });
    for (const look of ['boulder', 'moon', 'blade'] as const) {
      expect(drawn(look), look).toEqual([0, 0]);
      blows.push({ look, element: 'earth', t: 0.2, dur: 0.5, x: 1, z: 2, y: 1, size: 1 } as Blow);
      fx.sync(game, 1);
      expect(drawn(look), look).toEqual([1, 1]);
      blows.length = 0;
      fx.sync(game, 1.1);
      expect(drawn(look), look).toEqual([0, 0]);
    }
    fx.dispose();
    expect(root.children).toHaveLength(0);
  });
});
