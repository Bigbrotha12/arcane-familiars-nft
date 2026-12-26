import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Element, PlayableId } from '../core/contracts.ts';
import type { ArchiveRule } from '../game/archive/rule.ts';
import { createInputFrame } from '../game/entities.ts';
import { Game } from '../game/sim.ts';
import { stageById } from '../game/stages/index.ts';
import { createStubAudio, createStubStage, createStubWorld } from '../game/testing/stubs.ts';
import { FIXED_DT } from '../game/tuning.ts';
import { createArchiveViews } from '../view/archive.ts';
import { createKitViews } from '../view/kits.ts';
import { createVfx } from './index.ts';

const TEAM: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.3, 600);
  cam.position.set(0, 18.5, 15.5);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

function visibleInstances(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const geo = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
    if (o.visible && geo?.isInstancedBufferGeometry) n += geo.instanceCount;
  });
  return n;
}

describe('archive vfx bursts', () => {
  it('spawns ink and pages and drains them', () => {
    const vfx = createVfx();
    const cam = camera();
    let before = 0;
    for (const name of ['inkSplash', 'pageBurst'] as const) {
      vfx.burst(name, new THREE.Vector3(0, 0.3, 0), { radius: 2 });
      vfx.update(0, cam);
      expect(vfx.stats().particles).toBeGreaterThan(before + 5);
      before = vfx.stats().particles;
    }
    for (let i = 0; i < 300; i++) vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBe(0);
    vfx.dispose();
  });
});

describe('createArchiveViews', () => {
  function setup(quality: 'high' | 'low') {
    const scene = new THREE.Scene();
    const vfx = createVfx();
    const world = createStubWorld();
    const game = new Game(
      { world, vfx, audio: createStubAudio(), stage: createStubStage() },
      7,
      TEAM,
      stageById('archive')
    );
    game.placeAtIslet(1);
    game.frame = createInputFrame();
    const empty = scene.children.length;
    const views = createArchiveViews({ scene, world, quality, vfx } as Parameters<typeof createArchiveViews>[0]);
    const root = scene.children[empty]!;
    let time = 0;
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) {
        game.stepFixed(FIXED_DT);
        views.sync(game, FIXED_DT, (time += FIXED_DT));
      }
    };
    return { scene, vfx, game, views, root, run, empty };
  }

  for (const quality of ['high', 'low'] as const) {
    it(`draws written words and every spell, and disposes cleanly (${quality})`, () => {
      const { scene, vfx, game, views, root, run, empty } = setup(quality);
      const rule = game.rule as ArchiveRule;
      run(5);
      const quiet = visibleInstances(root);
      rule.writeWord(game, 'fire', 'lectern', 0);
      run(10);
      expect(visibleInstances(root)).toBeGreaterThan(quiet);
      const hero = game.activeHero();
      for (const word of ['fire', 'water', 'wind', 'light', 'earth'] as readonly Element[]) {
        rule.castSpell(game, word, 1.5, hero.x, hero.z, false);
        run(30);
        expect(visibleInstances(root), word).toBeGreaterThan(quiet);
        run(120);
      }
      views.clear();
      expect(root.visible).toBe(false);
      views.dispose();
      expect(scene.children.length).toBe(empty);
      expect(() => views.sync(game, FIXED_DT, 1)).not.toThrow();
      vfx.dispose();
    });
  }

  it('never draws from the random stream of the game', () => {
    const { vfx, game, views, run } = setup('high');
    (game.rule as ArchiveRule).writeWord(game, 'wind', 'lectern', 0);
    run(3);
    const real = game.rng;
    let calls = 0;
    game.rng = (() => (calls++, 0.5)) as typeof game.rng;
    for (let i = 0; i < 60; i++) views.sync(game, FIXED_DT, i * FIXED_DT);
    game.rng = real;
    expect(calls).toBe(0);
    views.dispose();
    vfx.dispose();
  });
});

describe('archive kits', () => {
  it('draws a ward stone while it stands and nothing afterwards', () => {
    const scene = new THREE.Scene();
    const vfx = createVfx();
    const world = createStubWorld();
    const game = new Game(
      { world, vfx, audio: createStubAudio(), stage: createStubStage() },
      7,
      ['glyphstone', 'quillcoil', 'foldwing'] as readonly PlayableId[],
      stageById('archive')
    );
    const views = createKitViews({ scene, world, quality: 'high' });
    const root = scene.getObjectByName('kit_views')!;
    let time = 0;
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) views.sync(game, 1 / 60, (time += 1 / 60));
    };
    run(2);
    const quiet = visibleInstances(root);
    game.archiveKits.wards.push({
      x: 0,
      z: 0,
      radius: 2.4,
      remaining: 2,
      castId: 1,
      view: { destroy: () => {} },
    } as unknown as (typeof game.archiveKits.wards)[number]);
    run(20);
    expect(visibleInstances(root)).toBeGreaterThan(quiet);
    game.archiveKits.wards.length = 0;
    run(240);
    expect(visibleInstances(root)).toBe(quiet);
    views.dispose();
    expect(scene.children.length).toBe(0);
    vfx.dispose();
  });
});
