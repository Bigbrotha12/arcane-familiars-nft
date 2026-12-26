import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createVfx } from './index.ts';
import type { VfxName } from '../core/contracts.ts';

const NAMES: VfxName[] = [
  'slash',
  'hit',
  'critHit',
  'dust',
  'dashTrail',
  'landing',
  'fireBurst',
  'waterBurst',
  'lightBurst',
  'windBurst',
  'earthBurst',
  'steam',
  'prism',
  'solarFlare',
  'heal',
  'tameHearts',
  'tameBurst',
  'purify',
  'swapIn',
  'petals',
  'bloomPetals',
  'levelUp',
  'summon',
  'crystalLight',
  'crystalEcho',
  'chargeMotes',
  'chargeReady',
  'resonance',
  'rockfall',
];

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.3, 600);
  cam.position.set(0, 18.5, 15.5);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

function step(vfx: ReturnType<typeof createVfx>, cam: THREE.PerspectiveCamera, total: number, dt = 1 / 60): void {
  const n = Math.ceil(total / dt);
  for (let i = 0; i < n; i++) vfx.update(dt, cam);
}

describe('VFX system', () => {
  it('starts empty and disposes cleanly', () => {
    const vfx = createVfx();
    const cam = camera();
    expect(vfx.stats()).toEqual({ particles: 0, ribbons: 0, glyphs: 0, decals: 0 });
    vfx.burst('steam', new THREE.Vector3(0, 0, 0));
    vfx.burst('prism', new THREE.Vector3(0, 0, 0));
    const p = vfx.projectile('fire', 0.3);
    p.setPosition(1, 1, 1);
    const t = vfx.telegraph({ kind: 'circle', x: 0, z: 0, radius: 2 }, true);
    t.setProgress(0.5);
    vfx.beam(
      () => new THREE.Vector3(0, 1, 0),
      () => new THREE.Vector3(2, 1, 0),
      0x2dd4bf,
      1
    );
    vfx.damageNumber(new THREE.Vector3(0, 1, 0), '123', 'normal');
    step(vfx, cam, 0.2);
    expect(vfx.stats().particles).toBeGreaterThan(0);
    expect(vfx.stats().ribbons).toBeGreaterThan(0);
    vfx.dispose();
    expect(vfx.root.children.length).toBe(0);
    expect(vfx.stats().particles).toBe(0);
    expect(vfx.stats().ribbons).toBe(0);
    // Calls after dispose are inert.
    vfx.burst('hit', new THREE.Vector3());
    vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBe(0);
  });

  it('runs every burst without throwing and drains its pools', () => {
    const vfx = createVfx();
    const cam = camera();
    for (const name of NAMES) vfx.burst(name, new THREE.Vector3(0, 0, 0), { dir: 0.4 });
    vfx.update(0, cam);
    expect(vfx.stats().particles).toBeGreaterThan(100);
    vfx.update(1 / 60, cam);
    vfx.clear();
    expect(vfx.stats().particles).toBe(0);
    expect(vfx.stats().ribbons).toBe(0);
    expect(vfx.stats().glyphs).toBe(0);
    // Reuse after clear still works.
    vfx.burst('hit', new THREE.Vector3(0, 0, 0));
    vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBeGreaterThan(0);
    step(vfx, cam, 5);
    expect(vfx.stats().particles).toBe(0);
    expect(vfx.stats().ribbons).toBe(0);
    expect(vfx.stats().decals).toBe(0);
    vfx.dispose();
  });

  it('lets timers expire particles, ribbons, decals and numbers naturally', () => {
    const vfx = createVfx();
    const cam = camera();
    vfx.burst('tameHearts', new THREE.Vector3(0, 0, 0));
    vfx.damageNumber(new THREE.Vector3(0, 0, 0), 'STEAM BURST!', 'reaction');
    vfx.beam(
      () => new THREE.Vector3(0, 1, 0),
      () => new THREE.Vector3(2, 1, 0),
      0x2dd4bf,
      0.4
    );
    vfx.update(1 / 60, cam);
    expect(vfx.stats().glyphs).toBeGreaterThan(0);
    step(vfx, cam, 3.5);
    expect(vfx.stats()).toEqual({ particles: 0, ribbons: 0, glyphs: 0, decals: 0 });
    vfx.dispose();
  });

  it('samples decal vertices from setGround plus 0.05', () => {
    const vfx = createVfx();
    const ground = (x: number, z: number) => 0.4 * Math.sin(x * 0.5) + 0.2 * Math.cos(z * 0.4);
    vfx.setGround(ground);
    const t = vfx.telegraph({ kind: 'circle', x: 1.5, z: -2, radius: 3 }, false, 0x2dd4bf);
    t.setProgress(0.4);
    let found = 0;
    vfx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const u = (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (!u || !u.uMode || u.uMode.value !== 0) return;
      const pos = mesh.geometry?.attributes?.position;
      if (!pos || pos.count !== 441) return;
      found++;
      const arr = pos.array as ArrayLike<number>;
      for (let i = 0; i < pos.count; i += 17) {
        const x = arr[i * 3];
        const y = arr[i * 3 + 1];
        const z = arr[i * 3 + 2];
        expect(y).toBeCloseTo(ground(x, z) + 0.05, 5);
      }
    });
    expect(found).toBe(1);
    t.destroy();
    expect(vfx.stats().decals).toBe(0);
    vfx.dispose();
  });

  it('ignores stale telegraph handles after a slot is reused', () => {
    const vfx = createVfx();
    const first = vfx.telegraph({ kind: 'circle', x: 0, z: 0, radius: 2 }, true);
    first.setProgress(0.3);
    first.destroy();
    first.destroy();
    const second = vfx.telegraph({ kind: 'line', x: 0, z: 0, dir: 0, length: 4, width: 1 }, true);
    second.setProgress(0.25);
    // The old handle must not mutate the decal that reused its slot.
    first.setProgress(0.99);
    let progress = -1;
    vfx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const u = (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (u && u.uMode && u.uMode.value === 0 && mesh.visible) {
        progress = u.uProgress.value;
      }
    });
    expect(progress).toBeCloseTo(0.25, 5);
    second.destroy();
    vfx.dispose();
  });

  it('releases projectiles on destroy and emits an optional burst', () => {
    const vfx = createVfx();
    const cam = camera();
    const p = vfx.projectile('water', 0.3);
    p.setPosition(-2, 1.2, 0);
    vfx.update(1 / 60, cam);
    p.setPosition(-1.4, 1.24, 0.1);
    vfx.update(1 / 60, cam);
    expect(vfx.stats().decals).toBe(1);
    expect(vfx.stats().ribbons).toBe(1);
    p.destroy(false);
    vfx.update(1 / 60, cam);
    expect(vfx.stats().decals).toBe(0);
    step(vfx, cam, 0.6);
    expect(vfx.stats().ribbons).toBe(0);
    const q = vfx.projectile('light', 0.3);
    q.setPosition(0, 1, 0);
    q.destroy(true);
    q.destroy(true);
    vfx.update(1 / 60, cam);
    expect(vfx.stats().particles).toBeGreaterThan(0);
    vfx.dispose();
  });

  it('keeps ground sun flare and shockwave decals glued to sampled terrain', () => {
    const vfx = createVfx();
    const cam = camera();
    const ground = (x: number, z: number) => 0.3 * Math.sin(x * 0.4) + 0.25 * Math.cos(z * 0.35);
    vfx.setGround(ground);
    vfx.burst('solarFlare', new THREE.Vector3(2, ground(2, -1), -1));
    vfx.update(0.1, cam);
    let decals = 0;
    vfx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const u = (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (!u || !u.uMode) return;
      if (u.uMode.value === 3 || u.uMode.value === 1) {
        const pos = mesh.geometry.attributes.position;
        expect(pos.count).toBe(441);
        const arr = pos.array as ArrayLike<number>;
        for (let i = 0; i < pos.count; i += 37) {
          expect(arr[i * 3 + 1]).toBeCloseTo(ground(arr[i * 3], arr[i * 3 + 2]) + 0.05, 5);
        }
        decals++;
      }
    });
    expect(decals).toBe(2);
    vfx.dispose();
  });

  it('caps damage numbers at 8 and lifts reaction text above them', () => {
    const vfx = createVfx();
    const cam = camera();
    for (let i = 0; i < 12; i++) vfx.damageNumber(new THREE.Vector3(i * 0.1, 0, 0), '1', 'normal');
    vfx.update(0, cam);
    let textMesh: THREE.Mesh | null = null;
    vfx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const u = (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (mesh.isMesh && u && u.tAtlas) textMesh = mesh;
    });
    expect(textMesh).not.toBeNull();
    expect((textMesh!.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(8);

    vfx.clear();
    vfx.damageNumber(new THREE.Vector3(0, 0, 0), '128', 'normal');
    vfx.damageNumber(new THREE.Vector3(0, 0, 0), 'STEAM BURST!', 'reaction');
    vfx.update(0, cam);
    const anchors = textMesh!.geometry.attributes.iAnchor.array as Float32Array;
    const reactionY = anchors[1]; // reaction glyphs emitted first
    const normalGlyph = 11; // 'STEAM BURST!' has 11 rendered glyphs
    const normalY = anchors[normalGlyph * 3 + 1];
    expect(reactionY).toBeGreaterThan(normalY + 1);
    vfx.dispose();
  });
});
