import { readFileSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AnimName, CreatureId } from '../core/contracts.ts';
import {
  CREATURE_IDS,
  STARTER_CREATURES,
  setCreatureFurnace,
  setCreaturePlates,
  setCreatureLighting,
  setFurnace,
  setQueen,
  setCreatureQueen,
  setMoonthief,
  setReader,
  bookAnchor,
  moonAnchor,
} from './index.ts';
import { createBodyMaterial } from './material.ts';
import { Animator } from './animator.ts';
import { decodeMesh } from './format.ts';
import type { CreatureAsset } from './format.ts';
import { buildFoldwing } from './foldShape.ts';
import { PROFILES } from './profiles.ts';

const NEW_IDS: CreatureId[] = ['driftshell', 'geodig', 'pingwing', 'caveWarden'];
const EMBER_IDS: CreatureId[] = ['foxfire', 'basaltusk', 'kettletoad', 'emberTitan'];
const FROST_IDS: CreatureId[] = ['glinthare', 'hushowl', 'mammoss', 'frostQueen'];
const FOREST_IDS: CreatureId[] = ['duskpaw', 'lunadust', 'briarfang', 'moonthief'];
const ARCHIVE_IDS: CreatureId[] = ['quillcoil', 'glyphstone', 'foldwing', 'reader'];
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
    expect(CREATURE_IDS.length).toBe(27);
    for (const id of NEW_IDS) expect(CREATURE_IDS).toContain(id);
    for (const id of EMBER_IDS) expect(CREATURE_IDS).toContain(id);
    for (const id of FROST_IDS) expect(CREATURE_IDS).toContain(id);
    for (const id of FOREST_IDS) expect(CREATURE_IDS).toContain(id);
    for (const id of ARCHIVE_IDS) expect(CREATURE_IDS).toContain(id);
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

describe('Ember Hollow creature assets', () => {
  it('bakes every Ember creature under its size budget with a real rig', () => {
    for (const id of EMBER_IDS) {
      const asset = JSON.parse(readFileSync(assetPath(id, 'json'), 'utf8')) as CreatureAsset;
      const bytes = statSync(assetPath(id, 'bin')).size + statSync(assetPath(id, 'json')).size;
      const budget = id === 'emberTitan' ? 650 * 1024 : 350 * 1024;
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

  it('gives the Ember creatures their own profiles', () => {
    expect(PROFILES.foxfire.style).toBe('fox');
    expect(PROFILES.basaltusk.style).toBe('bulldog');
    expect(PROFILES.kettletoad.style).toBe('toad');
    expect(PROFILES.emberTitan.style).toBe('titan');
    expect(PROFILES.emberTitan.blightCracks).toBe(true);
    expect(PROFILES.emberTitan.blightPose).toBe(true);
    expect(PROFILES.emberTitan.height).toBeCloseTo(4.4, 1);
    expect(PROFILES.foxfire.tailFlame?.bone).toBe('tail5');
    expect(PROFILES.basaltusk.tailFlame?.bone).toBe('tail3');
    expect(PROFILES.emberTitan.furnace?.radius).toBeGreaterThan(0.3);
    expect(PROFILES.emberTitan.crownFlame?.scale).toBeGreaterThan(0.3);
  });
});

describe('Ember Hollow creature animations', () => {
  it('runs every animation on each Ember creature without breaking the rig', () => {
    for (const id of EMBER_IDS) {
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

  it('rests sleep and sit near the ground for every Ember creature', () => {
    for (const id of EMBER_IDS) {
      for (const anim of ['sleep', 'sit'] as AnimName[]) {
        const f = loadRig(id);
        f.animator.play(anim, 10);
        step(f, 2.2);
        expect(f.animator.currentAnim).toBe(anim);
        const y = lowestBodyY(f);
        expect(y).toBeGreaterThan(-0.03);
        expect(y).toBeLessThan(id === 'emberTitan' ? 0.12 : 0.06);
        f.animator.stopAnim();
        step(f, 0.8);
        expect(f.animator.currentAnim).toBeNull();
      }
    }
  });

  it('swells Kettletoad like a kettle coming to the boil in windup', () => {
    const f = loadRig('kettletoad');
    f.animator.play('windup', 0.9);
    step(f, 0.6);
    expect(f.rigRoot.scale.y).toBeGreaterThan(1.12);
    expect(f.rigRoot.scale.x).toBeGreaterThan(1.06);
    expect(f.rigRoot.scale.z).toBeGreaterThan(1.06);
    expect(f.animator.currentAnim).toBe('windup');
  });

  it('keeps Foxfire\u2019s flame tail on the tail chain as it flicks and follows', () => {
    const f = loadRig('foxfire');
    const tailIdx = f.asset.bones.findIndex((b) => b.name === 'tail5');
    expect(tailIdx).toBeGreaterThan(0);
    const anchor = PROFILES.foxfire.tailFlame!.anchor;
    const rest = f.asset.bones[tailIdx].rest;
    expect(Math.hypot(anchor[0] - rest[0], anchor[1] - rest[1], anchor[2] - rest[2])).toBeLessThan(0.2);
    const tail = f.bones[tailIdx];
    f.animator.setLocomotion(1, 0);
    step(f, 0.2);
    f.rigRoot.updateMatrixWorld(true);
    const p0 = tail.getWorldPosition(new THREE.Vector3());
    step(f, 0.6);
    f.rigRoot.updateMatrixWorld(true);
    const p1 = tail.getWorldPosition(new THREE.Vector3());
    expect(p0.distanceTo(p1)).toBeGreaterThan(0.01);
  });

  it('slams one fist for attack1 and attack2 and both for attack3 on EmberTitan', () => {
    const pawPos = (anim: AnimName) => {
      const f = loadRig('emberTitan');
      const dur = anim === 'attack3' ? 0.65 : 0.45;
      f.animator.play(anim, dur);
      step(f, dur * 0.25);
      f.rigRoot.updateMatrixWorld(true);
      const l = f.bones.find((b) => b.name === 'foreLPaw')!.getWorldPosition(new THREE.Vector3());
      const r = f.bones.find((b) => b.name === 'foreRPaw')!.getWorldPosition(new THREE.Vector3());
      return { l: l.y, r: r.y };
    };
    const idle = loadRig('emberTitan');
    idle.rigRoot.updateMatrixWorld(true);
    const idleL = idle.bones.find((b) => b.name === 'foreLPaw')!.getWorldPosition(new THREE.Vector3()).y;
    const idleR = idle.bones.find((b) => b.name === 'foreRPaw')!.getWorldPosition(new THREE.Vector3()).y;
    const a1 = pawPos('attack1');
    const a2 = pawPos('attack2');
    const a3 = pawPos('attack3');
    expect(a1.r).toBeGreaterThan(a1.l + 0.4);
    expect(a2.l).toBeGreaterThan(a2.r + 0.4);
    expect(a3.l).toBeGreaterThan(idleL + 0.4);
    expect(a3.r).toBeGreaterThan(idleR + 0.4);
  });

  it('kneels head-down in sit and sits back dazed in stun for EmberTitan', () => {
    const idle = loadRig('emberTitan');
    step(idle, 0.4);
    idle.rigRoot.updateMatrixWorld(true);
    const idleHead = idle.bones.find((b) => b.name === 'head')!.getWorldPosition(new THREE.Vector3()).y;
    const sit = loadRig('emberTitan');
    sit.animator.play('sit', 10);
    step(sit, 2.2);
    sit.rigRoot.updateMatrixWorld(true);
    const sitHead = sit.bones.find((b) => b.name === 'head')!.getWorldPosition(new THREE.Vector3()).y;
    expect(sitHead).toBeLessThan(idleHead * 0.75);
    expect(lowestBodyY(sit)).toBeLessThan(0.12);
    const stun = loadRig('emberTitan');
    stun.animator.play('stun', 1.4);
    step(stun, 0.6);
    stun.rigRoot.updateMatrixWorld(true);
    const e = new THREE.Euler().setFromQuaternion(stun.rigRoot.quaternion, 'XYZ');
    expect(e.x).toBeLessThan(-0.2);
    expect(stun.animator.currentAnim).toBe('stun');
  });
});

describe('ember lighting and furnace helper', () => {
  it('lights ember with a peach key, plum fill and cool pale rim, then restores day', () => {
    const a = createBodyMaterial({ height: 2 });
    const b = createBodyMaterial({ height: 4 });
    setCreatureLighting('ember');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffc39a);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0x9a6ee0);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0xc47a9e);
    expect(a.uniforms.uRimColor.value.getHex()).toBe(0xd2e8ff);
    expect(a.uniforms.uFillMul.value).toBeCloseTo(0.3, 6);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(1.18, 6);
    expect(a.uniforms.uSunColor.value).toBe(b.uniforms.uSunColor.value);
    setCreatureLighting('day');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffe2b0);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0xa9b8ff);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0xffc9a0);
    expect(a.uniforms.uRimColor.value.getHex()).toBe(0xfff0d0);
    expect(a.uniforms.uFillMul.value).toBeCloseTo(0.1, 6);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(0.45, 6);
  });

  it('calls the optional setFurnace through the helper and tolerates its absence', () => {
    let heat = -1;
    let door = -1;
    const view = {
      setFurnace(h: number, d: number) {
        heat = h;
        door = d;
      },
    } as unknown as Parameters<typeof setFurnace>[0];
    setFurnace(view, 0.2, 0.8);
    expect(heat).toBe(0.2);
    expect(door).toBe(0.8);
    setCreatureFurnace(view, 1, 0);
    expect(heat).toBe(1);
    expect(door).toBe(0);
    expect(() => setFurnace({} as Parameters<typeof setFurnace>[0], 0.5, 0.5)).not.toThrow();
  });
});

describe('Frostpeak creature assets', () => {
  it('bakes every Frostpeak creature under its size budget with a real rig', () => {
    for (const id of FROST_IDS) {
      const asset = JSON.parse(readFileSync(assetPath(id, 'json'), 'utf8')) as CreatureAsset;
      const bytes = statSync(assetPath(id, 'bin')).size + statSync(assetPath(id, 'json')).size;
      const budget = id === 'frostQueen' ? 650 * 1024 : 350 * 1024;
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

  it('gives the Frostpeak creatures their own profiles', () => {
    expect(PROFILES.glinthare.style).toBe('hare');
    expect(PROFILES.glinthare.starMarks?.length).toBeGreaterThanOrEqual(5);
    expect(PROFILES.hushowl.style).toBe('owl');
    expect(PROFILES.hushowl.eyes.heavyLid).toBe(true);
    expect(PROFILES.hushowl.glowCracks?.length).toBeGreaterThanOrEqual(4);
    expect(PROFILES.hushowl.crystals?.length).toBe(2);
    expect(PROFILES.mammoss.style).toBe('mammoth');
    expect(PROFILES.frostQueen.style).toBe('queen');
    expect(PROFILES.frostQueen.height).toBeCloseTo(4.6, 1);
    expect(PROFILES.frostQueen.blightCracks).toBe(true);
    expect(PROFILES.frostQueen.queenDress).toBe(true);
  });
});

describe('Frostpeak creature animations', () => {
  it('runs every animation on each Frostpeak creature without breaking the rig', () => {
    for (const id of FROST_IDS) {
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

  it('rests sleep and sit near the ground for every Frostpeak creature', () => {
    for (const id of FROST_IDS) {
      for (const anim of ['sleep', 'sit'] as AnimName[]) {
        const f = loadRig(id);
        f.animator.play(anim, 10);
        step(f, 2.2);
        expect(f.animator.currentAnim).toBe(anim);
        const y = lowestBodyY(f);
        expect(y).toBeGreaterThan(-0.03);
        expect(y).toBeLessThan(id === 'frostQueen' ? 0.3 : 0.08);
        f.animator.stopAnim();
        step(f, 0.8);
        expect(f.animator.currentAnim).toBeNull();
      }
    }
  });

  it('bounds Glinthare with both forelegs together and a lifted body', () => {
    const f = loadRig('glinthare');
    f.animator.setLocomotion(1, 0);
    let maxLift = 0;
    let maxPairDiff = 0;
    const fl = f.bones.find((b) => b.name === 'foreLUpper')!;
    const fr = f.bones.find((b) => b.name === 'foreRUpper')!;
    for (let i = 0; i < 90; i++) {
      f.animator.update(1 / 60, f.rigRoot);
      maxLift = Math.max(maxLift, f.rigRoot.position.y);
      maxPairDiff = Math.max(maxPairDiff, fl.quaternion.angleTo(fr.quaternion));
    }
    expect(maxLift).toBeGreaterThan(0.05);
    expect(maxPairDiff).toBeLessThan(0.02);
  });

  it('makes Hushowl sit at idle, hover when moving, rise and spread wings in windup', () => {
    const idle = loadRig('hushowl');
    idle.animator.setLocomotion(0, 0);
    step(idle, 0.6);
    const idleY = idle.rigRoot.position.y;
    expect(idleY).toBeLessThan(0.12);
    const run = loadRig('hushowl');
    run.animator.setLocomotion(1, 0);
    step(run, 0.6);
    expect(run.rigRoot.position.y).toBeGreaterThan(0.15);
    const wind = loadRig('hushowl');
    wind.animator.play('windup', 0.9);
    step(wind, 0.8);
    expect(wind.rigRoot.position.y).toBeGreaterThan(0.25);
    const wing = wind.bones.find((b) => b.name === 'wingL1')!;
    expect(wing.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.5);
  });

  it('dives with folded wings and sits dazed with crossed eyes for Hushowl', () => {
    const leap = loadRig('hushowl');
    leap.animator.play('leap', 0.8);
    step(leap, 0.5);
    const e = new THREE.Euler().setFromQuaternion(leap.rigRoot.quaternion, 'XYZ');
    expect(e.x).toBeGreaterThan(0.3);
    const stun = loadRig('hushowl');
    stun.animator.play('stun', 1.4);
    step(stun, 0.7);
    expect(stun.animator.crossEye).toBeGreaterThan(0.8);
    expect(stun.rigRoot.scale.x).toBeGreaterThan(1.04);
  });

  it('rolls Mammoss\u2019s trunk in windup, swings it in attacks and shoves with the head in cast', () => {
    const wind = loadRig('mammoss');
    wind.animator.play('windup', 0.9);
    step(wind, 0.6);
    const trunk = wind.bones.find((b) => b.name === 'trunk1')!;
    const q0 = trunk.quaternion.clone();
    step(wind, 0.15);
    expect(trunk.quaternion.angleTo(q0)).toBeGreaterThan(0.08);
    const a1 = loadRig('mammoss');
    a1.animator.play('attack1', 0.45);
    step(a1, 0.17);
    const a2 = loadRig('mammoss');
    a2.animator.play('attack2', 0.45);
    step(a2, 0.17);
    const t1 = a1.bones.find((b) => b.name === 'trunk1')!;
    const t2 = a2.bones.find((b) => b.name === 'trunk1')!;
    expect(t1.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.3);
    expect(t2.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.3);
    expect(t1.quaternion.angleTo(t2.quaternion)).toBeGreaterThan(0.2);
    const cast = loadRig('mammoss');
    cast.animator.play('cast', 0.8);
    step(cast, 0.42);
    expect(cast.rigRoot.position.z).toBeGreaterThan(0.1);
  });

  it('gives the Queen her own action poses, star shine and stillness control', () => {
    const cast = loadRig('frostQueen');
    cast.animator.play('cast', 0.8);
    step(cast, 0.36);
    expect(cast.animator.queenShine).toBeGreaterThan(0.5);
    const spin = loadRig('frostQueen');
    spin.animator.play('attack3', 0.65);
    step(spin, 0.3);
    expect(spin.rigRoot.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(1.0);
    const idle = loadRig('frostQueen');
    idle.animator.setLocomotion(0, 0);
    step(idle, 0.6);
    const sit = loadRig('frostQueen');
    sit.animator.play('sit', 10);
    step(sit, 1);
    const idleHead = idle.bones.find((b) => b.name === 'head')!.getWorldPosition(new THREE.Vector3()).y;
    const sitHead = sit.bones.find((b) => b.name === 'head')!.getWorldPosition(new THREE.Vector3()).y;
    expect(sitHead).toBeLessThan(idleHead - 0.15);
    const still = loadRig('frostQueen');
    still.animator.setStillness(0.7);
    still.animator.setLocomotion(0, 0);
    const flowing = loadRig('frostQueen');
    flowing.animator.setStillness(0);
    flowing.animator.setLocomotion(0, 0);
    step(still, 0.4);
    step(flowing, 0.4);
    const sh = still.bones.find((b) => b.name === 'hairL2')!;
    const fh = flowing.bones.find((b) => b.name === 'hairL2')!;
    const sq = sh.quaternion.clone();
    const fq = fh.quaternion.clone();
    step(still, 0.5);
    step(flowing, 0.5);
    const stillMove = sh.quaternion.angleTo(sq);
    const flowMove = fh.quaternion.angleTo(fq);
    expect(flowMove).toBeGreaterThan(stillMove * 2);
  });
});

describe('frost lighting and Queen helper', () => {
  it('lights frost with a peach side key, lavender-blue fill and cool rim, then restores day', () => {
    const a = createBodyMaterial({ height: 2 });
    const b = createBodyMaterial({ height: 4 });
    setCreatureLighting('frost');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffd0a4);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0xaebcff);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0x9fa4ec);
    expect(a.uniforms.uRimColor.value.getHex()).toBe(0xd4efff);
    expect(a.uniforms.uFillMul.value).toBeCloseTo(0.26, 6);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(1.1, 6);
    expect(a.uniforms.uSunColor.value).toBe(b.uniforms.uSunColor.value);
    setCreatureLighting('day');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffe2b0);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0xa9b8ff);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0xffc9a0);
    expect(a.uniforms.uRimColor.value.getHex()).toBe(0xfff0d0);
    expect(a.uniforms.uFillMul.value).toBeCloseTo(0.1, 6);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(0.45, 6);
  });

  it('calls the optional setQueen through the helper and tolerates its absence', () => {
    let got: unknown = null;
    const view = {
      setQueen(opts: unknown) {
        got = opts;
      },
    } as unknown as Parameters<typeof setQueen>[0];
    const opts = { crown: 1, eyes01: 0.4, stillness01: 0.2 };
    setQueen(view, opts);
    expect(got).toEqual(opts);
    setCreatureQueen(view, { crown: 0 });
    expect(got).toEqual({ crown: 0 });
    expect(() => setQueen({} as Parameters<typeof setQueen>[0], { crown: 2 })).not.toThrow();
  });
});

function boneAt(f: ReturnType<typeof loadRig>, name: string): THREE.Vector3 {
  f.rigRoot.updateMatrixWorld(true);
  return f.bones.find((b) => b.name === name)!.getWorldPosition(new THREE.Vector3());
}

describe('Shadow Forest creature assets', () => {
  it('bakes every forest creature under its size budget with a real rig', () => {
    for (const id of FOREST_IDS) {
      const asset = JSON.parse(readFileSync(assetPath(id, 'json'), 'utf8')) as CreatureAsset;
      const bytes = statSync(assetPath(id, 'bin')).size + statSync(assetPath(id, 'json')).size;
      expect(bytes).toBeLessThan((id === 'moonthief' ? 680 : 350) * 1024);
      expect(asset.id).toBe(id);
      expect(asset.triangleCount).toBeGreaterThan(8000);
      const names = new Set(asset.bones.map((b) => b.name));
      for (const req of ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'jaw']) expect(names.has(req)).toBe(true);
      for (const leg of id === 'moonthief' ? ['foreL', 'foreR'] : ['foreL', 'foreR', 'hindL', 'hindR']) {
        for (const part of ['Upper', 'Lower', 'Paw']) expect(names.has(leg + part)).toBe(true);
      }
      expect(asset.anchors.eyes.length).toBe(2);
    }
  });

  it('ships a portrait of the usual weight for each of them', () => {
    for (const id of FOREST_IDS) {
      const size = statSync(new URL(`../../public/ui/${id}.webp`, import.meta.url)).size;
      expect(size).toBeGreaterThan(6 * 1024);
      expect(size).toBeLessThan(24 * 1024);
    }
  });

  it('gives them their own profiles', () => {
    expect(PROFILES.duskpaw.style).toBe('cat');
    expect(PROFILES.duskpaw.eyes.look).toBe('slit');
    expect(PROFILES.lunadust.style).toBe('moth');
    expect(PROFILES.briarfang.style).toBe('wolf');
    expect(PROFILES.moonthief.style).toBe('lord');
    expect(PROFILES.moonthief.height).toBeCloseTo(4.8, 1);
  });
});

describe('Shadow Forest creature animations', () => {
  it('runs every animation on each forest creature without breaking the rig', () => {
    for (const id of FOREST_IDS) {
      for (const mode of ['idle', 'run', ...ALL_ANIMS] as const) {
        const f = loadRig(id);
        f.animator.setLocomotion(mode === 'run' ? 1 : 0, 0);
        if (mode !== 'idle' && mode !== 'run') f.animator.play(mode, 0.8);
        step(f, 0.55);
        f.rigRoot.updateMatrixWorld(true);
        expect(Number.isFinite(f.rigRoot.position.y)).toBe(true);
        for (const b of f.bones) expect(Number.isFinite(b.quaternion.x + b.quaternion.w)).toBe(true);
      }
    }
  });

  it('rests sleep and sit on the ground', () => {
    for (const id of FOREST_IDS) {
      if (id === 'moonthief') continue;
      for (const anim of ['sleep', 'sit'] as AnimName[]) {
        const f = loadRig(id);
        f.animator.play(anim, 10);
        step(f, 2.2);
        const y = lowestBodyY(f);
        expect(y).toBeGreaterThan(-0.03);
        expect(y).toBeLessThan(0.08);
        f.animator.stopAnim();
        step(f, 0.8);
        expect(f.animator.currentAnim).toBeNull();
      }
    }
  });

  it('crouches Duskpaw with the rump up before the pounce, and stretches it in the air', () => {
    const f = loadRig('duskpaw');
    f.animator.play('windup', 0.9);
    step(f, 0.5);
    expect(boneAt(f, 'hips').y).toBeGreaterThan(boneAt(f, 'chest').y + 0.04);
    const before = f.bones.find((b) => b.name === 'hips')!.quaternion.clone();
    step(f, 0.12);
    expect(f.bones.find((b) => b.name === 'hips')!.quaternion.angleTo(before)).toBeGreaterThan(0.03);
    const leap = loadRig('duskpaw');
    leap.animator.play('leap', 0.8);
    step(leap, 0.38);
    expect(leap.rigRoot.position.y).toBeGreaterThan(0.25);
    expect(boneAt(leap, 'foreLPaw').z - boneAt(leap, 'hindLPaw').z).toBeGreaterThan(1);
  });

  it('keeps Lunadust in the air with beating wings and closes them around it in sleep', () => {
    const f = loadRig('lunadust');
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 100; i++) {
      f.animator.update(1 / 60, f.rigRoot);
      const y = boneAt(f, 'wingL3').y - boneAt(f, 'wingL1').y;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    expect(hi - lo).toBeGreaterThan(0.25);
    expect(f.rigRoot.position.y).toBeGreaterThan(0.1);
    const open = boneAt(f, 'wingL3').x;
    f.animator.play('sleep', 10);
    step(f, 2);
    expect(boneAt(f, 'wingL3').x).toBeLessThan(open * 0.6);
    expect(boneAt(f, 'wingL3').z).toBeGreaterThan(0.2);
  });

  it('throws Briarfang\u2019s head back to howl', () => {
    const f = loadRig('briarfang');
    f.animator.play('cast', 0.8);
    step(f, 0.4);
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(
      f.bones.find((b) => b.name === 'head')!.getWorldQuaternion(new THREE.Quaternion())
    );
    expect(nose.y).toBeGreaterThan(0.8);
  });

  it('swipes with one hand and then the other, and sinks the Moonthief to his horns in charge', () => {
    const idle = loadRig('moonthief');
    step(idle, 0.4);
    for (const [anim, hand, other] of [
      ['attack1', 'foreRPaw', 'foreLPaw'],
      ['attack2', 'foreLPaw', 'foreRPaw'],
    ] as const) {
      const f = loadRig('moonthief');
      f.animator.play(anim, 0.45);
      step(f, 0.2);
      expect(boneAt(f, hand).distanceTo(boneAt(idle, hand))).toBeGreaterThan(
        boneAt(f, other).distanceTo(boneAt(idle, other)) + 0.4
      );
    }
    const dive = loadRig('moonthief');
    dive.animator.play('charge', 0.9);
    step(dive, 0.7);
    expect(boneAt(dive, 'head').y).toBeLessThan(0);
    dive.animator.stopAnim();
    step(dive, 0.15);
    const rising = boneAt(dive, 'head').y;
    expect(rising).toBeLessThan(2.4);
    step(dive, 0.5);
    expect(boneAt(dive, 'head').y).toBeGreaterThan(2.4);
  });

  it('lifts the Moonthief\u2019s face for the Gaze and bows it low in sit', () => {
    const facing = (f: ReturnType<typeof loadRig>): number =>
      new THREE.Vector3(0, 0, 1).applyQuaternion(
        f.bones.find((b) => b.name === 'head')!.getWorldQuaternion(new THREE.Quaternion())
      ).y;
    const idle = loadRig('moonthief');
    step(idle, 0.5);
    const gaze = loadRig('moonthief');
    gaze.animator.setGaze(1);
    step(gaze, 0.5);
    boneAt(idle, 'head');
    boneAt(gaze, 'head');
    expect(facing(gaze)).toBeGreaterThan(facing(idle) + 0.15);
    const sit = loadRig('moonthief');
    sit.animator.play('sit', 10);
    step(sit, 2);
    expect(boneAt(sit, 'head').y).toBeLessThan(boneAt(idle, 'head').y - 0.8);
  });
});

describe('forest lighting and Moonthief helpers', () => {
  it('lights the forest with a silver key and restores day', () => {
    const a = createBodyMaterial({ height: 2 });
    setCreatureLighting('forest');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xeef3fa);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0x9cc4bf);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0xf0a860);
    expect(a.uniforms.uRimColor.value.getHex()).toBe(0xc4e8ff);
    setCreatureLighting('day');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffe2b0);
    expect(a.uniforms.uRimMul.value).toBeCloseTo(0.45, 6);
  });

  it('passes options on and copes with other creatures', () => {
    let got: unknown = null;
    const root = new THREE.Group();
    const view = {
      root,
      height: 2,
      setMoonthief(opts: unknown) {
        got = opts;
      },
    } as unknown as Parameters<typeof setMoonthief>[0];
    setMoonthief(view, { moon01: 0, gaze01: 0.5 });
    expect(got).toEqual({ moon01: 0, gaze01: 0.5 });
    const plain = { root, height: 2 } as unknown as Parameters<typeof setMoonthief>[0];
    expect(() => setMoonthief(plain, { double01: 1 })).not.toThrow();
    expect(moonAnchor(plain, new THREE.Vector3()).y).toBeGreaterThan(0);
  });
});

describe('Sunken Archive creature assets', () => {
  it('bakes every archive creature under its size budget with a real rig', () => {
    for (const id of ARCHIVE_IDS) {
      const asset = JSON.parse(readFileSync(assetPath(id, 'json'), 'utf8')) as CreatureAsset;
      const bytes = statSync(assetPath(id, 'bin')).size + statSync(assetPath(id, 'json')).size;
      expect(bytes).toBeLessThan((id === 'reader' ? 720 : 350) * 1024);
      expect(asset.id).toBe(id);
      expect(asset.anchors.eyes.length).toBe(2);
      const names = new Set(asset.bones.map((b) => b.name));
      for (const req of ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'jaw']) expect(names.has(req)).toBe(true);
      const own = {
        quillcoil: ['quill1', 'quill2', 'coil1', 'coil12'],
        glyphstone: ['foreLPaw', 'foreRPaw', 'hindLPaw', 'hindRPaw', 'slabL', 'slabR'],
        foldwing: ['wingL3', 'wingR3', 'ribbon3', 'boat', 'sheet'],
        reader: ['foreLPaw', 'foreRPaw', 'book', 'bookL', 'bookR', 'leaf', 'beard3'],
      }[id as string]!;
      for (const b of own) expect(names.has(b)).toBe(true);
    }
  });

  it('keeps the baked Foldwing in step with the sheet its skin is painted for', () => {
    const asset = JSON.parse(readFileSync(assetPath('foldwing', 'json'), 'utf8')) as CreatureAsset;
    const mesh = buildFoldwing();
    expect(asset.vertexCount).toBe(mesh.positions.length / 3);
    expect(asset.triangleCount).toBe(mesh.indices.length / 3);
    expect(mesh.uvs.length / 2).toBe(asset.vertexCount);
    for (const v of mesh.uvs) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('ships a portrait for each of them', () => {
    for (const id of ARCHIVE_IDS) {
      const size = statSync(new URL(`../../public/ui/${id}.webp`, import.meta.url)).size;
      expect(size).toBeGreaterThan(5 * 1024);
      expect(size).toBeLessThan(24 * 1024);
    }
  });
});

describe('Sunken Archive creature animations', () => {
  it('runs every animation on each archive creature without breaking the rig', () => {
    for (const id of ARCHIVE_IDS) {
      for (const mode of ['idle', 'run', ...ALL_ANIMS] as const) {
        const f = loadRig(id);
        const idle = loadRig(id);
        step(idle, 0.55);
        f.animator.setLocomotion(mode === 'run' ? 1 : 0, 0);
        if (mode !== 'idle' && mode !== 'run') f.animator.play(mode, 0.8);
        step(f, 0.55);
        expect(Number.isFinite(f.rigRoot.position.y)).toBe(true);
        let moved = f.rigRoot.position.distanceTo(idle.rigRoot.position);
        f.bones.forEach((b, i) => {
          expect(Number.isFinite(b.quaternion.x + b.quaternion.w + b.position.x + b.scale.x)).toBe(true);
          moved += b.quaternion.angleTo(idle.bones[i].quaternion);
        });
        if (mode !== 'idle') expect(moved).toBeGreaterThan(0.1);
      }
    }
  });

  it('stretches Quillcoil out flat in charge and lifts it in windup', () => {
    const idle = loadRig('quillcoil');
    step(idle, 0.5);
    const up = loadRig('quillcoil');
    up.animator.play('windup', 0.9);
    step(up, 0.7);
    expect(boneAt(up, 'head').z).toBeLessThan(boneAt(idle, 'head').z - 0.1);
    const flat = loadRig('quillcoil');
    flat.animator.play('charge', 0.9);
    step(flat, 0.5);
    expect(boneAt(flat, 'head').y).toBeLessThan(boneAt(idle, 'head').y - 0.15);
    const length = (f: ReturnType<typeof loadRig>): number => boneAt(f, 'coil1').distanceTo(boneAt(f, 'coil12'));
    expect(length(flat)).toBeGreaterThan(length(idle) * 2);
  });

  it('folds Foldwing into a boat in sleep, opens the sheet in faint and hides both otherwise', () => {
    const size = (f: ReturnType<typeof loadRig>, name: string): number => f.bones.find((b) => b.name === name)!.scale.x;
    for (const [anim, shown] of [
      ['idle', 'hips'],
      ['attack1', 'hips'],
      ['sleep', 'boat'],
      ['faint', 'sheet'],
    ] as const) {
      const f = loadRig('foldwing');
      if (anim !== 'idle') f.animator.play(anim, anim === 'sleep' ? 10 : 0.8);
      step(f, anim === 'sleep' ? 2 : 0.78);
      for (const part of ['hips', 'boat', 'sheet']) {
        if (part === shown) expect(size(f, part)).toBeGreaterThan(0.95);
        else expect(size(f, part)).toBeLessThan(0.01);
      }
    }
  });

  it('closes the Reader\u2019s book, slams it down and brings it back', () => {
    const f = loadRig('reader');
    step(f, 0.5);
    const open = f.bones.find((b) => b.name === 'bookL')!.quaternion.clone();
    f.animator.setReading(1, 1);
    step(f, 0.2);
    expect(f.bones.find((b) => b.name === 'bookL')!.quaternion.angleTo(open)).toBeGreaterThan(1);
    f.animator.setReading(0, 0);
    step(f, 0.2);
    const rest = boneAt(f, 'book').y;
    f.animator.play('attack1', 0.45);
    step(f, 0.2);
    expect(boneAt(f, 'book').y).toBeLessThan(rest - 1);
    step(f, 1);
    expect(boneAt(f, 'book').y).toBeCloseTo(rest, 0);
  });
});

describe('archive lighting and Reader helpers', () => {
  it('lights the archive from above with moving caustics and restores day', () => {
    const a = createBodyMaterial({ height: 2 });
    setCreatureLighting('archive');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xfff0cf);
    expect(a.uniforms.uSkyFill.value.getHex()).toBe(0x6fd8d4);
    expect(a.uniforms.uGroundBounce.value.getHex()).toBe(0xffe6bc);
    expect(a.uniforms.uCaustic.value).toBeGreaterThan(0);
    for (const mode of ['day', 'cave', 'ember', 'frost', 'forest'] as const) {
      setCreatureLighting(mode);
      expect(a.uniforms.uCaustic.value).toBe(0);
    }
    setCreatureLighting('day');
    expect(a.uniforms.uSunColor.value.getHex()).toBe(0xffe2b0);
  });

  it('passes options on and copes with other creatures', () => {
    let got: unknown = null;
    const root = new THREE.Group();
    const view = {
      root,
      height: 5,
      setReader(opts: unknown) {
        got = opts;
      },
    } as unknown as Parameters<typeof setReader>[0];
    setReader(view, { eyes01: 1, words: 3 });
    expect(got).toEqual({ eyes01: 1, words: 3 });
    const plain = { root, height: 2 } as unknown as Parameters<typeof setReader>[0];
    expect(() => setReader(plain, { ink01: 1 })).not.toThrow();
    expect(bookAnchor(plain, new THREE.Vector3()).y).toBeGreaterThan(0);
  });
});
