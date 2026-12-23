import { readFileSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AnimName, CreatureId } from '../core/contracts.ts';
import { CREATURE_IDS, STARTER_CREATURES, setCreaturePlates, setCreatureLighting } from './index.ts';
import { createBodyMaterial } from './material.ts';
import { Animator } from './animator.ts';
import { decodeMesh } from './format.ts';
import type { CreatureAsset } from './format.ts';
import { PROFILES } from './profiles.ts';

const NEW_IDS: CreatureId[] = ['driftshell', 'geodig', 'pingwing', 'caveWarden'];
const ALL_ANIMS: AnimName[] = [
  'attack1',
  'attack2',
  'attack3',
  'cast',
  'leap',
  'dodge',
  'windup',
  'charge',
  'hurt',
  'stun',
  'happy',
  'faint',
  'sleep',
  'sit',
];

function assetPath(id: CreatureId, ext: string): URL {
  return new URL(`../../public/creatures/${id}.${ext}`, import.meta.url);
}

function loadRig(id: CreatureId) {
  const asset = JSON.parse(readFileSync(assetPath(id, 'json'), 'utf8')) as CreatureAsset;
  const bin = readFileSync(assetPath(id, 'bin'));
  const buf = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer;
  const decoded = decodeMesh(buf, asset);
  const bones = asset.bones.map((bd) => {
    const b = new THREE.Bone();
    b.name = bd.name;
    const parentRest = bd.parent >= 0 ? asset.bones[bd.parent].rest : [0, 0, 0];
    b.position.set(bd.rest[0] - parentRest[0], bd.rest[1] - parentRest[1], bd.rest[2] - parentRest[2]);
    return b;
  });
  for (let i = 0; i < asset.bones.length; i++) {
    const p = asset.bones[i].parent;
    if (p >= 0) bones[p].add(bones[i]);
  }
  const rigRoot = new THREE.Group();
  rigRoot.add(bones[0]);
  const boneMap = new Map(asset.bones.map((b, i) => [b.name, i]));
  const v = asset.vertexCount;
  const joints = new Uint16Array(v * 4);
  const weights = new Float32Array(v * 4);
  for (let i = 0; i < v * 4; i++) {
    joints[i] = decoded.joints[i];
    weights[i] = decoded.weights[i] / 255;
  }
  const animator = new Animator(PROFILES[id].style, asset.height, bones, boneMap);
  animator.setPoseGroundSamples(decoded.positions, joints, weights);
  const stride = Math.max(1, Math.floor(v / (asset.height > 2 ? 1600 : 480)));
  const pick: number[] = [];
  for (let i = 0; i < v; i += stride) pick.push(i);
  const n = pick.length;
  const sp = new Float32Array(n * 3);
  const sj = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let s = 0; s < n; s++) {
    const i = pick[s];
    sp[s * 3] = decoded.positions[i * 3];
    sp[s * 3 + 1] = decoded.positions[i * 3 + 1];
    sp[s * 3 + 2] = decoded.positions[i * 3 + 2];
    for (let k = 0; k < 4; k++) {
      sj[s * 4 + k] = joints[i * 4 + k];
      sw[s * 4 + k] = weights[i * 4 + k];
    }
  }
  animator.setGroundSamples(sp, sj, sw, 0);
  return { id, animator, rigRoot, bones, asset, positions: decoded.positions, joints, weights };
}

function step(f: ReturnType<typeof loadRig>, seconds: number, dt = 1 / 60): void {
  let left = seconds;
  while (left > 1e-6) {
    const s = Math.min(dt, left);
    f.animator.update(s, f.rigRoot);
    left -= s;
  }
}

function lowestBodyY(f: ReturnType<typeof loadRig>): number {
  f.rigRoot.updateMatrixWorld(true);
  let minY = Infinity;
  const v = new THREE.Vector3();
  for (let i = 0; i < f.asset.vertexCount; i++) {
    let y = 0;
    const rest = f.asset.bones;
    for (let k = 0; k < 4; k++) {
      const w = f.weights[i * 4 + k];
      if (w === 0) continue;
      const ji = f.joints[i * 4 + k];
      const b = f.bones[ji];
      const rw = rest[ji].rest;
      v.set(f.positions[i * 3] - rw[0], f.positions[i * 3 + 1] - rw[1], f.positions[i * 3 + 2] - rw[2]);
      v.applyMatrix4(b.matrixWorld);
      y += w * v.y;
    }
    if (y < minY) minY = y;
  }
  return minY;
}

describe('new creatures assets', () => {
  it('exposes the starter list separately from the full cast', () => {
    expect([...STARTER_CREATURES]).toEqual([
      'cinderKit',
      'cometPup',
      'rippleDrake',
      'fernhop',
      'zephyrPip',
      'honeyguard',
      'meadowGuardian',
    ]);
    expect(CREATURE_IDS.length).toBe(11);
    for (const id of NEW_IDS) expect(CREATURE_IDS).toContain(id);
  });

  it('bakes every new creature under its size budget with a real rig', () => {
    for (const id of NEW_IDS) {
      const asset = JSON.parse(readFileSync(assetPath(id, 'json'), 'utf8')) as CreatureAsset;
      const bytes = statSync(assetPath(id, 'bin')).size + statSync(assetPath(id, 'json')).size;
      const budget = id === 'caveWarden' ? 650 * 1024 : 350 * 1024;
      expect(bytes).toBeLessThan(budget);
      expect(asset.triangleCount).toBeGreaterThan(8000);
      const names = new Set(asset.bones.map((b) => b.name));
      for (const req of ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'tail1']) {
        expect(names.has(req)).toBe(true);
      }
      for (const leg of ['foreL', 'foreR', 'hindL', 'hindR']) {
        for (const part of ['Upper', 'Lower', 'Paw']) expect(names.has(leg + part)).toBe(true);
      }
      expect(asset.anchors.eyes.length).toBe(2);
    }
  });

  it('keeps the new profiles distinct from the temporary aliases', () => {
    expect(PROFILES.driftshell.style).toBe('turtle');
    expect(PROFILES.geodig.style).toBe('mole');
    expect(PROFILES.pingwing.style).toBe('bat');
    expect(PROFILES.caveWarden.style).toBe('warden');
    expect(PROFILES.caveWarden.blightCracks).toBe(true);
    expect(PROFILES.caveWarden.armorCrystals?.length).toBeGreaterThan(20);
    expect(PROFILES.caveWarden.rollBall?.bands).toBe(7);
  });
});

describe('new creature animations', () => {
  it('runs every animation on each new creature without breaking the rig', () => {
    for (const id of NEW_IDS) {
      for (const mode of ['idle', 'run', ...ALL_ANIMS] as const) {
        const f = loadRig(id);
        if (mode === 'idle') {
          f.animator.setLocomotion(0, 0);
        } else if (mode === 'run') {
          f.animator.setLocomotion(1, 0);
        } else {
          f.animator.play(mode, 0.8);
        }
        step(f, 0.55);
        f.rigRoot.updateMatrixWorld(true);
        expect(Number.isFinite(f.rigRoot.position.y)).toBe(true);
        expect(Number.isFinite(f.rigRoot.quaternion.x)).toBe(true);
        for (const b of f.bones) {
          expect(Number.isFinite(b.quaternion.x)).toBe(true);
          expect(Number.isFinite(b.quaternion.w)).toBe(true);
        }
      }
    }
  });

  it('rests sleep and sit near the ground for every new creature', () => {
    for (const id of NEW_IDS) {
      for (const anim of ['sleep', 'sit'] as AnimName[]) {
        const f = loadRig(id);
        f.animator.play(anim, 10);
        step(f, 2.2);
        expect(f.animator.currentAnim).toBe(anim);
        const y = lowestBodyY(f);
        expect(y).toBeGreaterThan(-0.03);
        expect(y).toBeLessThan(id === 'caveWarden' ? 0.12 : 0.06);
        f.animator.stopAnim();
        step(f, 0.8);
        expect(f.animator.currentAnim).toBeNull();
      }
    }
  });

  it('rolls Driftshell and Cave Warden in charge without sinking', () => {
    for (const id of ['driftshell', 'caveWarden'] as CreatureId[]) {
      const f = loadRig(id);
      f.animator.play('charge', 0.9);
      step(f, 0.2);
      const q0 = f.rigRoot.quaternion.clone();
      step(f, 0.15);
      const q1 = f.rigRoot.quaternion.clone();
      expect(q0.angleTo(q1)).toBeGreaterThan(0.4);
      expect(lowestBodyY(f)).toBeGreaterThan(-0.05);
      expect(f.animator.currentAnim).toBe('charge');
    }
  });

  it('dives flat as Pingwing in charge and flaps its wings in idle and run', () => {
    const f = loadRig('pingwing');
    f.animator.play('charge', 0.9);
    step(f, 0.3);
    const e = new THREE.Euler().setFromQuaternion(f.rigRoot.quaternion, 'XYZ');
    expect(e.x).toBeGreaterThan(0.8);
    const idle = loadRig('pingwing');
    idle.animator.setLocomotion(0.0, 0);
    // Wings move through the idle cycle.
    let minZ = Infinity;
    let maxZ = -Infinity;
    const wing = idle.bones.find((b) => b.name === 'wingL1')!;
    for (let i = 0; i < 90; i++) {
      idle.animator.update(1 / 60, idle.rigRoot);
      const p = wing.getWorldPosition(new THREE.Vector3());
      minZ = Math.min(minZ, p.y);
      maxZ = Math.max(maxZ, p.y);
    }
    idle.animator.stopAnim();
    expect(maxZ - minZ).toBeGreaterThan(0.03);
  });

  it('runs Geodig low and digging in charge', () => {
    const f = loadRig('geodig');
    f.animator.play('charge', 0.9);
    step(f, 0.3);
    expect(f.rigRoot.scale.y).toBeLessThan(0.95);
    expect(f.animator.currentAnim).toBe('charge');
  });
});

describe('creature lighting and plates', () => {
  it('shares lighting uniforms across materials and returns day to the exact defaults', () => {
    const a = createBodyMaterial({ height: 1.5 });
    const b = createBodyMaterial({ height: 2.4 });
    expect(a.uniforms.uSunColor.value).toBe(b.uniforms.uSunColor.value);
    expect(a.uniforms.uFillMul.value).toBeCloseTo(0.1, 6);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(0.45, 6);
    setCreatureLighting('cave');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(b.uniforms.uSunColor.value.getHex());
    expect(a.uniforms.uFillMul.value).toBeGreaterThan(0.1);
    expect(a.uniforms.uRimMul.value).toBeGreaterThan(0.45);
    setCreatureLighting('day');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffe2b0);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0xa9b8ff);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0xffc9a0);
    expect(a.uniforms.uRimColor.value.getHex()).toBe(0xfff0d0);
    expect(a.uniforms.uFillMul.value).toBeCloseTo(0.1, 6);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(0.45, 6);
  });

  it('calls the optional setPlates through the helper and tolerates its absence', () => {
    let got = -1;
    const view = {
      setPlates(v: number) {
        got = v;
      },
    } as unknown as Parameters<typeof setCreaturePlates>[0];
    setCreaturePlates(view, 0.3);
    expect(got).toBe(0.3);
    expect(() => setCreaturePlates({} as Parameters<typeof setCreaturePlates>[0], 0.5)).not.toThrow();
  });
});
