import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createVfx } from './index.ts';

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

describe('cave VFX bursts', () => {
  it('crystalLight wakes with particles, a teal floor pulse and drains completely', () => {
    const vfx = createVfx();
    const cam = camera();
    vfx.setGround(() => 0);
    vfx.burst('crystalLight', new THREE.Vector3(0, 0.7, 0), { radius: 9 });
    step(vfx, cam, 0.3);
    expect(vfx.stats().particles).toBeGreaterThan(20);
    expect(vfx.stats().decals).toBe(1);
    // Floor pulse color stays in the cool teal range, never hostile red-magenta.
    let checked = false;
    vfx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const u = (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (!u || !u.uMode || !u.uMode.value || u.uMode.value === 0) return;
      if (u.uMode.value === 1) {
        checked = true;
        const c = u.uColor.value as THREE.Vector3;
        expect(c.y).toBeGreaterThan(c.x * 1.4);
        expect(c.z).toBeGreaterThan(c.x);
      }
    });
    expect(checked).toBe(true);
    step(vfx, cam, 2.2);
    expect(vfx.stats()).toEqual({ particles: 0, ribbons: 0, glyphs: 0, decals: 0 });
    vfx.dispose();
    expect(vfx.root.children.length).toBe(0);
  });

  it('resonance ring spans the islet radius from options', () => {
    const vfx = createVfx();
    const cam = camera();
    vfx.setGround(() => 0);
    vfx.burst('resonance', new THREE.Vector3(0, 0.8, 0), { radius: 5.4 });
    step(vfx, cam, 0.3);
    expect(vfx.stats().particles).toBeGreaterThan(36);
    const radii: number[] = [];
    vfx.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const u = (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
      if (u && u.uMode && u.uMode.value === 1 && u.uDims) radii.push(u.uDims.value.x);
    });
    expect(radii.length).toBeGreaterThanOrEqual(1);
    expect(Math.max(...radii)).toBeCloseTo(5.4, 4);
    expect(vfx.stats().decals).toBeLessThanOrEqual(16);
    step(vfx, cam, 2.4);
    expect(vfx.stats()).toEqual({ particles: 0, ribbons: 0, glyphs: 0, decals: 0 });
    vfx.dispose();
  });

  it('rockfall throws rock chunks and drains', () => {
    const vfx = createVfx();
    const cam = camera();
    vfx.setGround(() => 0.2);
    vfx.burst('rockfall', new THREE.Vector3(2, 0.4, -1), { radius: 2.2 });
    step(vfx, cam, 0.1);
    expect(vfx.stats().particles).toBeGreaterThan(24);
    expect(vfx.stats().decals).toBe(1);
    step(vfx, cam, 2.2);
    expect(vfx.stats()).toEqual({ particles: 0, ribbons: 0, glyphs: 0, decals: 0 });
    vfx.dispose();
  });

  it('respects the decal and particle pools under repeated bursts', () => {
    const vfx = createVfx();
    const cam = camera();
    vfx.setGround(() => 0);
    for (let i = 0; i < 60; i++) {
      vfx.burst('rockfall', new THREE.Vector3(i * 0.2, 0.2, 0), { radius: 2.2 });
      vfx.burst('crystalLight', new THREE.Vector3(-i * 0.2, 0.7, 0), { radius: 9 });
      vfx.burst('resonance', new THREE.Vector3(0, 0.8, 0), { radius: 8 });
    }
    vfx.update(1 / 60, cam);
    expect(vfx.stats().decals).toBeLessThanOrEqual(16);
    expect(vfx.stats().particles).toBeLessThanOrEqual(1400);
    step(vfx, cam, 3.5);
    expect(vfx.stats()).toEqual({ particles: 0, ribbons: 0, glyphs: 0, decals: 0 });
    vfx.dispose();
  });
});
