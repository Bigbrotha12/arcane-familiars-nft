import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AnimName } from '../core/contracts.ts';
import { Animator } from './animator.ts';
import { decodeMesh } from './format.ts';
import type { CreatureAsset } from './format.ts';
import { PROFILES } from './profiles.ts';
import type { CreatureStyle } from './profiles.ts';

interface RigFixture {
  animator: Animator;
  rigRoot: THREE.Group;
  bones: THREE.Bone[];
  asset: CreatureAsset;
  positions: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
}

function loadRig(id: 'cinderKit' | 'cometPup' | 'rippleDrake'): RigFixture {
  const json = readFileSync(new URL(`../../public/creatures/${id}.json`, import.meta.url), 'utf8');
  const asset = JSON.parse(json) as CreatureAsset;
  const bin = readFileSync(new URL(`../../public/creatures/${id}.bin`, import.meta.url));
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
  return { animator, rigRoot, bones, asset, positions: decoded.positions, joints, weights };
}

function lowestBodyY(f: RigFixture): number {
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

function step(f: RigFixture, seconds: number, dt = 1 / 60, onFrame?: () => void): void {
  let left = seconds;
  while (left > 1e-6) {
    const s = Math.min(dt, left);
    f.animator.update(s, f.rigRoot);
    onFrame?.();
    left -= s;
  }
}

function pose(id: 'cinderKit' | 'cometPup' | 'rippleDrake', anim: AnimName, seconds = 1.4): RigFixture {
  const f = loadRig(id);
  f.animator.play(anim, 10);
  step(f, seconds);
  return f;
}

describe('animator sleep and sit poses', () => {
  it('holds sleep and sit until stopped or replaced', () => {
    const f = loadRig('cinderKit');
    f.animator.play('sleep', 0.5);
    step(f, 3);
    expect(f.animator.currentAnim).toBe('sleep');
    expect(f.animator.eyeOpen).toBeLessThan(0.06);
    f.animator.play('sit', 0.5);
    step(f, 3);
    expect(f.animator.currentAnim).toBe('sit');
    expect(f.animator.eyeOpen).toBeGreaterThan(0.9);
    f.animator.play('happy', 1.15);
    step(f, 2);
    expect(f.animator.currentAnim).toBeNull();
    f.animator.play('sit', 1);
    f.animator.stopAnim();
    expect(f.animator.currentAnim).toBeNull();
  });

  it('rests the body on the ground for sleep and sit on all starters', () => {
    for (const id of ['cinderKit', 'cometPup', 'rippleDrake'] as const) {
      const sleep = pose(id, 'sleep');
      const sleepY = lowestBodyY(sleep);
      expect(sleepY).toBeGreaterThan(-0.005);
      expect(sleepY).toBeLessThan(0.03);
      const sit = pose(id, 'sit');
      const sitY = lowestBodyY(sit);
      expect(sitY).toBeGreaterThan(-0.005);
      expect(sitY).toBeLessThan(0.03);
    }
  });

  it('blends into and out of sleep without a pop', () => {
    const f = loadRig('cinderKit');
    f.animator.play('sleep', 10);
    let maxEntry = 0;
    const prev = f.bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
    step(f, 1.3, 1 / 60, () => {
      for (let i = 0; i < f.bones.length; i++) {
        const p = f.bones[i].getWorldPosition(new THREE.Vector3());
        maxEntry = Math.max(maxEntry, p.distanceTo(prev[i]));
        prev[i].copy(p);
      }
    });
    expect(maxEntry).toBeLessThan(0.08);
    f.animator.stopAnim();
    let maxExit = 0;
    step(f, 0.65, 1 / 60, () => {
      for (let i = 0; i < f.bones.length; i++) {
        const p = f.bones[i].getWorldPosition(new THREE.Vector3());
        maxExit = Math.max(maxExit, p.distanceTo(prev[i]));
        prev[i].copy(p);
      }
    });
    expect(maxExit).toBeLessThan(0.08);
    expect(f.animator.eyeOpen).toBeGreaterThan(0.9);
  });

  it('eases the look target and turns it off at weight zero', () => {
    const f = pose('cinderKit', 'sit');
    const g = pose('cinderKit', 'sit');
    const head = f.bones.find((b) => b.name === 'head')!;
    const base = head.quaternion.clone();
    f.animator.setLook(0.8, 0.25, 1);
    step(f, 1);
    step(g, 1);
    const turned = head.quaternion.clone();
    expect(turned.angleTo(base)).toBeGreaterThan(0.25);
    f.animator.setLook(0.8, 0.25, 0);
    step(f, 2.5);
    step(g, 2.5);
    const gh = g.bones.find((b) => b.name === 'head')!;
    expect(head.quaternion.angleTo(gh.quaternion)).toBeLessThan(0.01);
  });

  it('leaves generic creatures working with the held poses', () => {
    for (const style of ['hop', 'float', 'biped', 'stag'] as CreatureStyle[]) {
      const bones: THREE.Bone[] = [];
      const map = new Map<string, number>();
      for (const name of ['hips', 'spine', 'chest', 'neck', 'head', 'foreLUpper', 'foreRUpper', 'tail1']) {
        const b = new THREE.Bone();
        b.name = name;
        map.set(name, bones.length);
        bones.push(b);
      }
      const rigRoot = new THREE.Group();
      rigRoot.add(bones[0]);
      const animator = new Animator(style, 1.5, bones, map);
      animator.play('sleep', 10);
      for (let i = 0; i < 90; i++) animator.update(1 / 60, rigRoot);
      expect(animator.currentAnim).toBe('sleep');
      expect(Number.isFinite(rigRoot.position.y)).toBe(true);
    }
  });
});
