import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createVfx } from './index.ts';
import { createFrostViews } from '../view/frost.ts';
import { createKitViews } from '../view/kits.ts';
import type { Game } from '../game/sim.ts';
import type { BlockView } from '../game/frost/shared.ts';

function makeBlock(extra: Partial<BlockView> & { id: number }): BlockView {
  return {
    kind: 'enemy',
    enemyId: extra.id,
    x: 0,
    z: 0,
    radius: 0.5,
    state: 'rest',
    vx: 0,
    vz: 0,
    t: 0,
    left: 1,
    cracks: 0,
    travelled: 0,
    hits: 0,
    ...extra,
  };
}

function makeEnemy(id: number, wild: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    wild,
    name: wild,
    state: 'idle',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    radius: 0.5,
    height: 1.6,
    elite: false,
    wavering: false,
    graceT: 0,
    isBoss: false,
    frost: 0,
    attackSeq: 1,
    anim: { name: null, duration: 0, seq: 0 },
    ...extra,
  };
}

describe('frost vfx bursts', () => {
  it('spawns freeze, iceShatter and snowPuff particles and drains them', () => {
    const vfx = createVfx();
    const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.3, 600);
    cam.position.set(0, 18.5, 15.5);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    vfx.burst('freeze', new THREE.Vector3(0, 1, 0), { radius: 1.4 });
    vfx.update(0, cam);
    const afterFreeze = vfx.stats().particles;
    expect(afterFreeze).toBeGreaterThan(12);
    vfx.burst('iceShatter', new THREE.Vector3(0, 0.5, 0), { radius: 1.4 });
    vfx.burst('snowPuff', new THREE.Vector3(0, 0.2, 0), { radius: 1.6 });
    for (let i = 0; i < 6; i++) vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBeGreaterThan(afterFreeze + 20);
    for (let i = 0; i < 240; i++) vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBe(0);
    vfx.clear();
    vfx.dispose();
    expect(vfx.root.children.length).toBe(0);
  });
});

describe('createFrostViews', () => {
  it('draws blocks, slide trails, shatter rings, rime, snowman, wall, sigh, winter and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const world = { heightAt: () => 0 } as never;
    const views = createFrostViews({ scene, world, quality: 'high' });
    const root = scene.getObjectByName('frost_views')!;
    expect(root).toBeTruthy();

    const blocks: BlockView[] = [
      makeBlock({ id: 1, cracks: 0.5, x: 0, z: 0 }),
      makeBlock({ id: -10, kind: 'sentinel', enemyId: 0, radius: 0.8, left: 0.25, x: 3, z: 1 }),
    ];
    const enemies: Record<string, unknown>[] = [makeEnemy(1, 'glinthare', { state: 'frozen', x: 0, z: 0 })];
    const game: Record<string, unknown> = {
      mode: 'playing',
      islet: 2,
      heroes: [],
      enemies,
      boss: null,
      boons: new Set<string>(),
      vfx: { burst: () => {} },
      rule: {
        blocks,
        sigh: { state: 'idle', t: 0, dirX: 1, dirZ: 0, strength: 0 },
        wall: { state: 'whole', t: 0 },
        snowman: { present: true, x: 3.1, z: 10.0, radius: 0.8, respawnT: 0 },
        curio: { kind: null as string | null, x: 0, z: 0, islet: -1, progress: 0, used: false },
      },
    };
    let time = 0;
    const step = (dt = 1 / 60): void => {
      time += dt;
      views.sync(game as unknown as Game, dt, time);
    };
    for (let i = 0; i < 10; i++) step();
    const blocksMesh = root.getObjectByName('frost_blocks') as THREE.Mesh;
    const sentMesh = root.getObjectByName('frost_sentinels') as THREE.Mesh;
    expect(blocksMesh.visible).toBe(true);
    expect((blocksMesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);
    expect(sentMesh.visible).toBe(true);
    expect((sentMesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);

    // a launched block draws a polished streak that fades after 2 s
    const slider = makeBlock({ id: 7, enemyId: 7, x: -3, z: 2, state: 'slide', vx: 13, vz: 0 });
    blocks.push(slider);
    enemies.push(makeEnemy(7, 'hushowl', { state: 'frozen', x: -3, z: 2 }));
    const trails = root.getObjectByName('frost_trails') as THREE.Mesh;
    for (let i = 0; i < 24; i++) {
      slider.x += 13 / 60;
      slider.travelled += 13 / 60;
      step();
    }
    expect(trails.visible).toBe(true);
    expect(trails.geometry.drawRange.count).toBeGreaterThan(30);

    // removing the sliding block shatters it: pieces, a white ring as wide as the rule radius
    blocks.splice(blocks.indexOf(slider), 1);
    step();
    const chunks = root.getObjectByName('frost_chunks') as THREE.Mesh;
    const rings = root.getObjectByName('frost_rings') as THREE.Mesh;
    expect(chunks.visible).toBe(true);
    expect((chunks.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeGreaterThan(6);
    expect(rings.visible).toBe(true);
    for (let i = 0; i < 30; i++) step();
    const ringDims = rings.geometry.getAttribute('iDims') as THREE.InstancedBufferAttribute;
    expect(ringDims.array[0]).toBeGreaterThan(2.4);
    expect(ringDims.array[0]).toBeLessThan(2.6);

    // frost marks lay rime crystals on the enemy
    enemies.push(makeEnemy(9, 'mammoss', { x: -2, z: 1, frost: 2, radius: 0.8, height: 1.8 }));
    step();
    const rime = root.getObjectByName('frost_rime') as THREE.Mesh;
    expect(rime.visible).toBe(true);
    expect((rime.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeGreaterThanOrEqual(6);

    // sigh warning shows arrows and streaks
    (game.rule as { sigh: Record<string, unknown> }).sigh = {
      state: 'warn',
      t: 0.8,
      dirX: 1,
      dirZ: 0,
      strength: 0,
    };
    step();
    expect((root.getObjectByName('frost_sigh_streaks') as THREE.Mesh).visible).toBe(true);
    expect((root.getObjectByName('frost_sigh_arrows') as THREE.Mesh).visible).toBe(true);

    // snowman and wall live on the start islet, the wall bursts when broken
    game.islet = 0;
    step();
    const snow = root.getObjectByName('frost_snowman')!;
    const wall = root.getObjectByName('frost_wall')!;
    expect(snow.visible).toBe(true);
    expect(wall.visible).toBe(true);
    (game.rule as { wall: Record<string, unknown> }).wall = { state: 'broken', t: 0 };
    step();
    expect(wall.visible).toBe(false);
    expect((chunks.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeGreaterThan(6);

    // curios
    (game.rule as { curio: Record<string, unknown> }).curio = {
      kind: 'fishingHole',
      x: 0,
      z: 0,
      islet: 0,
      progress: 0,
      used: true,
    };
    step();
    expect(root.getObjectByName('frost_fishing_hole')!.visible).toBe(true);
    (game.rule as { curio: Record<string, unknown> }).curio = {
      kind: 'woolTent',
      x: 2,
      z: 0,
      islet: 0,
      progress: 0.5,
      used: false,
    };
    step();
    expect(root.getObjectByName('frost_wool_tent')!.visible).toBe(true);
    expect(root.getObjectByName('frost_ember_orb')!.visible).toBe(true);

    // Long Winter overlay creeps and flashes on a bite, freed raises the sunrise
    game.islet = 4;
    const winter = {
      t: 2.9,
      dur: 4.2,
      phase: 1,
      spots: [
        { x: -1.5, z: 0, r: 2.6 },
        { x: 3.5, z: 1, r: 2.6 },
        { x: -4, z: 3, r: 2.6 },
      ],
    };
    const boss: Record<string, unknown> = {
      wild: 'frostQueen',
      state: 'idle',
      x: 1,
      z: 4,
      yaw: 0,
      crown: 3,
      eyes01: 0,
      height: 5.7,
      winter,
    };
    game.boss = boss;
    const winterMesh = root.getObjectByName('frost_winter') as THREE.Mesh;
    for (let i = 0; i < 4; i++) step();
    expect(winterMesh.visible).toBe(true);
    winter.t = 3.02;
    winter.phase = 2;
    step();
    expect((winterMesh.material as THREE.ShaderMaterial).uniforms.uBite!.value).toBeGreaterThan(0.3);
    boss.crown = 1;
    step();
    boss.state = 'purified';
    boss.eyes01 = 1;
    for (let i = 0; i < 40; i++) step();
    expect((root.getObjectByName('frost_sunrise') as THREE.Mesh).visible).toBe(true);

    views.clear();
    expect(root.visible).toBe(false);
    step();
    expect(root.visible).toBe(true);

    views.dispose();
    expect(scene.getObjectByName('frost_views')).toBeUndefined();
    expect(scene.children.length).toBe(0);
  });
});

describe('frost kit visuals', () => {
  it('draws hare, woolly glow, snowballs and feathers, then disposes cleanly', () => {
    const scene = new THREE.Scene();
    const world = { heightAt: () => 0 } as never;
    const kits = createKitViews({ scene, world, quality: 'high' });
    const hero = {
      index: 0,
      id: 'mammoss',
      active: true,
      down: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      radius: 0.45,
      anim: { name: null, duration: 0, seq: 0 },
      castId: 0,
    };
    const game = {
      mode: 'playing',
      heroes: [hero],
      blows: [],
      enemies: [
        makeEnemy(4, 'mammoss', {
          state: 'charge',
          attackKind: 'roll',
          attackDir: Math.PI / 2,
          chargeDist: 2,
          x: -2,
          z: 0,
        }),
      ],
      assists: [],
      kits: { visuals: [] },
      frostKits: {
        hares: [{ x: 1, z: 1, remaining: 2, duration: 2.5, castId: 1, view: null }],
        trails: [],
        rolls: [
          {
            x: 0,
            z: 0,
            dirX: 1,
            dirZ: 0,
            travelled: 2,
            maxDist: 10,
            radius: 0.7,
            damage: 18,
            castId: 1,
            hitIds: new Set<number>(),
            hitCrystalIds: new Set<number>(),
            vfxT: 0,
          },
        ],
        runs: [],
        huddles: [{ heroIndex: 0, remaining: 2, shield: 20, full: 20, castId: 1 }],
        trailTick: 1,
      },
    };
    let time = 0;
    for (let i = 0; i < 12; i++) {
      time += 1 / 60;
      kits.sync(game as unknown as Game, 1 / 60, time);
    }
    const root = scene.getObjectByName('kit_views')!;
    expect(root).toBeTruthy();
    expect((root.getObjectByName('kit_frost_hare') as THREE.Mesh).visible).toBe(true);
    expect((root.getObjectByName('kit_frost_wool_glow') as THREE.Mesh).visible).toBe(true);
    const snowballs = root.getObjectByName('kit_frost_snowball') as THREE.Mesh;
    expect(snowballs.visible).toBe(true);
    // hero snowball (warm) and wild Mammoss snowball (cool) are both drawn
    expect((snowballs.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(2);
    kits.clear();
    expect(root.visible).toBe(false);
    kits.dispose();
    expect(scene.getObjectByName('kit_views')).toBeUndefined();
    expect(scene.children.length).toBe(0);
  });
});
