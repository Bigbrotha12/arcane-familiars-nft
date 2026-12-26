import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createVfx } from './index.ts';
import { createForestViews } from '../view/forest.ts';
import { createKitViews } from '../view/kits.ts';
import { createForestKitState } from '../game/forest/kits.ts';
import { createSenses } from '../game/senses.ts';
import type { Shade } from '../game/forest/shared.ts';
import type { Game } from '../game/sim.ts';

const world = { heightAt: () => 0, setMoon: () => {} } as never;

function drawn(root: THREE.Object3D, name: string): number {
  const mesh = root.getObjectByName(name) as THREE.Mesh;
  return mesh.visible ? (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount : 0;
}

function makeHero(id: string): Record<string, unknown> {
  return {
    index: 0,
    id,
    active: true,
    down: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    radius: 0.45,
    height: 1.5,
    anim: { name: null, duration: 0, seq: 0 },
  };
}

function makeGame(heroId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const hero = makeHero(heroId);
  return {
    mode: 'playing',
    islet: 1,
    time: 0,
    heroes: [hero],
    activeIndex: 0,
    activeHero: () => hero,
    enemies: [],
    assists: [],
    projectiles: [],
    fireZones: [],
    puddles: [],
    boss: null,
    boons: new Set<string>(),
    senses: createSenses(),
    forestKits: createForestKitState(),
    blows: [],
    vfx: { burst: () => {} },
    world,
    ...extra,
  };
}

const shade = (id: number, extra: Partial<Shade> = {}): Shade => ({
  id,
  x: id * 4,
  z: 0,
  radius: 2,
  kind: 'combo',
  state: 'open',
  t: 1,
  left: 1,
  ...extra,
});

describe('forest vfx bursts', () => {
  it('spawns moths, briars and dust and drains them', () => {
    const vfx = createVfx();
    const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.3, 600);
    cam.position.set(0, 18.5, 15.5);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    let before = 0;
    for (const name of ['shadeBurst', 'briarBurst', 'moonDust'] as const) {
      vfx.burst(name, new THREE.Vector3(0, 0.3, 0), { radius: 2 });
      vfx.update(0, cam);
      expect(vfx.stats().particles).toBeGreaterThan(before + 5);
      before = vfx.stats().particles;
    }
    vfx.burst('shadeBurst', new THREE.Vector3(0, 0.7, 0), { radius: 2, dir: 1, scale: 1 });
    vfx.update(0, cam);
    expect(vfx.stats().particles).toBeGreaterThan(before + 5);
    for (let i = 0; i < 300; i++) vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBe(0);
    vfx.dispose();
  });
});

describe('createForestViews', () => {
  it('draws shade, the watching eyes and the gaze, and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const views = createForestViews({ scene, world, quality: 'high' });
    const root = scene.children[0]!;
    const hide = { state: 'seen', t: 0, charge: 0, shadeId: 0, x: 0, z: 0 };
    const gaze = { state: 'idle', x: 0, z: 0, t: 0 };
    const shades = [shade(1), shade(2, { kind: 'old', state: 'resting', left: 0.4 })];
    const rule = {
      shades,
      briars: [] as unknown[],
      hide,
      gaze,
      door: { state: 'awake', t: 0 },
      curio: { kind: null, x: 0, z: 0, islet: -1, prompt: '', progress: 0, used: false },
    };
    const game = makeGame('emberfox', { rule }) as unknown as Game;
    let time = 0;
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) views.sync(game, 1 / 60, (time += 1 / 60));
    };
    run(5);
    expect(drawn(root, 'forest_shade')).toBe(2);
    const eyes = drawn(root, 'forest_eyes');

    hide.state = 'hidden';
    hide.shadeId = 1;
    hide.charge = 0.5;
    run(20);
    const half = drawn(root, 'forest_eyes');
    expect(half).toBeGreaterThan(eyes);
    hide.charge = 1;
    run(20);
    expect(drawn(root, 'forest_eyes')).toBeGreaterThan(half);

    const still = drawn(root, 'forest_ground');
    gaze.state = 'follow';
    run(20);
    expect(drawn(root, 'forest_ground')).toBeGreaterThan(still);
    expect(drawn(root, 'forest_shafts')).toBeGreaterThan(0);

    shades.length = 0;
    hide.state = 'seen';
    hide.charge = 0;
    gaze.state = 'idle';
    run(120);
    expect(drawn(root, 'forest_shade')).toBe(0);
    expect(drawn(root, 'forest_shafts')).toBe(0);

    views.clear();
    expect(root.visible).toBe(false);
    views.dispose();
    expect(scene.children.length).toBe(0);
    expect(() => views.sync(game, 1 / 60, time)).not.toThrow();
  });

  it('draws nothing in a stage without the forest rule', () => {
    const scene = new THREE.Scene();
    const views = createForestViews({ scene, world, quality: 'low' });
    views.sync(makeGame('emberfox', { rule: null }) as unknown as Game, 1 / 60, 0);
    expect(scene.children[0]!.visible).toBe(false);
    views.dispose();
  });
});

describe('forest kits', () => {
  it('draws every kit state while it lasts and nothing afterwards', () => {
    const scene = new THREE.Scene();
    const views = createKitViews({ scene, world, quality: 'high' });
    const root = scene.getObjectByName('kit_views')!;
    const kits = createForestKitState();
    const game = makeGame('lunadust', { forestKits: kits });
    let time = 0;
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) views.sync(game as unknown as Game, 1 / 60, (time += 1 / 60));
    };
    const pools = ['shade', 'ground', 'glow', 'marks', 'shafts', 'briars'].map((n) => `forest_${n}`);
    const nothing = (): void => {
      for (const name of pools) expect(drawn(root, name), name).toBe(0);
    };
    run(1);
    nothing();

    kits.dusks.push({ x: 0, z: 0, radius: 1.6, remaining: 1.5, view: null });
    kits.lives.push({ heroIndex: 0, remaining: 3, castId: 1 });
    kits.beams.push({ heroIndex: 0, x: 0, z: 0, radius: 1.5, remaining: 1, tickT: 0, castId: 1 });
    kits.sleepers.push({ enemyId: 5, remaining: 1.5, stunBefore: 0 });
    kits.strips.push({
      heroIndex: 0,
      x0: 0,
      z0: 0,
      x1: 5,
      z1: 0,
      radius: 0.9,
      growing: false,
      remaining: 1.8,
      tickT: 0,
      castId: 1,
      rooted: new Set(),
      view: null,
    });
    (game.enemies as unknown[]).push({ id: 5, x: 1, y: 0, z: 1, yaw: 0, radius: 0.5, state: 'stunned', anim: {} });
    run(1);
    for (const name of pools) expect(drawn(root, name), name).toBeGreaterThan(0);
    expect(drawn(root, 'forest_glow')).toBe(9);

    kits.dusks.length = kits.beams.length = kits.sleepers.length = kits.strips.length = kits.lives.length = 0;
    run(1);
    // The flame that saved its hero flares before it goes out.
    expect(drawn(root, 'forest_glow')).toBeGreaterThan(0);
    run(60);
    nothing();

    kits.howlT = 5;
    run(2);
    expect(drawn(root, 'forest_ground')).toBe(3);
    views.clear();
    kits.howlT = 0;
    run(1);
    nothing();
    views.dispose();
    expect(scene.children.length).toBe(0);
  });
});
