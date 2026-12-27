import * as THREE from 'three';
import { HUNT } from '../game/second/tuning.ts';
import type { Hunter } from '../game/second/hunt-rule.ts';
import type { MoonTrick } from '../game/forest/moonthief.ts';
import { createCreature, setMoonthief } from '../creatures/index.ts';
import type { CreatureView } from '../core/contracts.ts';
import type { EyeField, MarkField } from '../vfx/forest.ts';
import { FramePool, MARK, NOISE, OUTPUT, easeOutBack, flatQuad } from '../vfx/forest.ts';
import { NOISE_TEXTURE_UNIFORM } from '../world/noiseTexture.ts';
import { clamp, hash01, smoothstep } from './common.ts';

export interface HuntRuleLike {
  hunters?: readonly Hunter[];
}

/** Hot pink, the colour of every warning; the amber eyes belong to Duskpaws. */
const HUNT_EYES = [1.25, 0.2, 0.42] as const;
const LOST_EYES = [0.62, 0.6, 0.95] as const;

const VERT = /* glsl */ `
attribute vec4 i0; // x, y, z, size
attribute vec4 i1; // dir, stretch, alpha, seed
attribute vec4 i2; // anger, gait, daze, glow
varying vec2 vP;
varying vec4 vA;
varying vec4 vB;
void main() {
  // the beast looks along +y, its tail trails far behind
  vP = vec2(position.x * 1.25, position.z * 1.9 - 0.75);
  vA = i1;
  vB = i2;
  float s = sin(i1.x);
  float c = cos(i1.x);
  vec2 q = vP * i0.w;
  vec2 w = vec2(q.x * c + q.y * s, -q.x * s + q.y * c);
  gl_Position = projectionMatrix * viewMatrix * vec4(i0.x + w.x, i0.y, i0.z + w.y, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vP;
varying vec4 vA;
varying vec4 vB;
${NOISE}
float limb(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float melt(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
void main() {
  float t = uTime + vA.w * 17.0;
  float gait = t * 7.5;
  float back = clamp(-vP.y, 0.0, 2.6);
  vec2 p = vP;
  // the body follows the head in a slow wave
  p.x += sin(back * 2.2 - t * 5.0) * 0.13 * back * vB.y;
  float d = limb(p, vec2(0.0, 0.5), vec2(0.0, 0.2), 0.2, 0.31);
  d = melt(d, limb(p, vec2(0.0, 0.0), vec2(0.0, -0.75), 0.36, 0.27), 0.14);
  d = melt(d, limb(p, vec2(0.0, -0.75), vec2(0.0, -2.3), 0.22, 0.01), 0.16);
  // ears laid back
  vec2 e = vec2(abs(p.x), p.y);
  d = min(d, limb(e, vec2(0.2, 0.3), vec2(0.5, -0.02), 0.13, 0.012));
  // four paws that reach out in turn
  for (int k = 0; k < 2; k++) {
    float side = k == 0 ? 1.0 : -1.0;
    float reach = sin(gait + side * 1.57) * vB.y;
    d = melt(d, limb(p, vec2(side * 0.22, 0.02), vec2(side * 0.52, 0.36 + reach * 0.3), 0.13, 0.055), 0.09);
    d = melt(d, limb(p, vec2(side * 0.2, -0.7), vec2(side * 0.5, -0.98 - reach * 0.26), 0.13, 0.05), 0.09);
  }
  float ragged = fxFbm(vP * 3.2 + vec2(vA.w * 11.0, t * 0.9));
  d += (ragged - 0.5) * (0.05 + 0.13 * back);
  float body = 1.0 - smoothstep(-0.03, 0.03, d);
  // a clean edge along head and paws, thinner towards the tail
  float wide = mix(0.02, 0.006, clamp(back * 0.5, 0.0, 1.0));
  float rim = 1.0 - smoothstep(wide, wide + 0.03, abs(d));
  float haze = exp(-max(d, 0.0) * 6.5) * 0.42;
  vec3 glow = mix(vec3(0.5, 0.32, 1.0), vec3(1.15, 0.2, 0.55), vB.x);
  glow = mix(glow, vec3(0.75, 0.82, 1.2), vB.z);
  vec3 ink = mix(vec3(0.01, 0.006, 0.03), vec3(0.09, 0.05, 0.2), smoothstep(0.45, 0.7, fxFbm(vP * 2.0 - vec2(0.0, t * 0.7))) * 0.7);
  float shine = clamp(rim * (0.85 + vB.w) + haze * (1.0 - body), 0.0, 1.0);
  float a = max(body * 0.96, shine) * vA.z;
  // melts into the ground from the tail on
  a *= smoothstep(vA.y - 0.35, vA.y + 0.15, (vP.y + 2.6) / 3.4 + (ragged - 0.5) * 0.3);
  if (a < 0.006) discard;
  gl_FragColor = vec4(mix(ink, glow, shine), a);
  ${OUTPUT}
}
`;

/** Beasts of shadow that lie flat on the ground, over shade and under every warning. */
class HunterField extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>) {
    super(
      flatQuad(),
      new THREE.ShaderMaterial({
        uniforms: { uTime: time, uNoiseTex: NOISE_TEXTURE_UNIFORM },
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
      3,
      capacity,
      0.85
    );
    this.mesh.name = 'forest_hunters';
  }

  /** `sunk` runs from 0 = all of it shows to 1.4 = gone into the ground. */
  add(
    at: { x: number; y: number; z: number },
    size: number,
    dir: number,
    sunk: number,
    alpha: number,
    seed: number,
    anger: number,
    gait: number,
    daze: number,
    glow: number
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, at.x, at.y, at.z, size);
    this.set(1, dir, sunk, alpha, seed);
    this.set(2, anger, gait, daze, glow);
    this.count++;
  }
}

interface FalseMoon {
  view: CreatureView;
  out: number;
}

export interface ForestHunt {
  readonly pool: FramePool;
  readonly root: THREE.Group;
  sync(
    rule: HuntRuleLike | null,
    trick: MoonTrick | null,
    bossScale: number,
    dt: number,
    time: number,
    heightAt: (x: number, z: number) => number
  ): void;
  hide(): void;
  dispose(): void;
}

/** The shadows that hunt and the false Moonthieves of the second Shadow Forest. */
export function createForestHunt(time: THREE.IUniform<number>, eyes: EyeField, marks: MarkField): ForestHunt {
  const pool = new HunterField(8, time);
  const root = new THREE.Group();
  root.name = 'forest_false_moons';
  const copies: FalseMoon[] = [];
  const at = { x: 0, y: 0, z: 0 };

  const hunter = (h: Hunter, now: number, y: number): void => {
    const seed = hash01(h.id, 61);
    let sunk = 0;
    let alpha = 1;
    let size = 1.6;
    let open = 1;
    let anger = 0.55;
    let gait = 1;
    let glow = 0;
    if (h.state === 'rise') {
      const p = clamp(h.t / HUNT.riseTime, 0, 1);
      sunk = 1.4 * (1 - smoothstep(0.1, 0.95, p));
      size *= 0.75 + 0.25 * easeOutBack(p);
      open = easeOutBack((p - 0.1) * 2.4);
      gait = 0.25;
      glow = 1 - p;
    } else if (h.state === 'sniff') {
      anger = 0;
      gait = 0.6;
      open = 0.5 + 0.12 * Math.sin(now * 4 + seed * 9);
    } else if (h.state === 'rear') {
      const p = clamp(h.t / HUNT.rearTime, 0, 1);
      anger = 1;
      gait = 0.15;
      glow = 0.4 + 0.6 * p;
      size *= 1 + 0.22 * smoothstep(0, 0.6, p);
    } else if (h.state === 'dazed') {
      anger = 0;
      gait = 0;
      glow = 0.6 + 0.4 * Math.sin(now * 9);
      open = 0.16;
      alpha = 0.92;
    } else if (h.state === 'gone') {
      const p = clamp(h.t / HUNT.fade, 0, 1);
      alpha = 1 - smoothstep(0, 1, p);
      sunk = h.burst ? 0 : 1.4 * p;
      size *= h.burst ? 1 + 0.5 * p : 1;
      open = 1 - p * 2;
      anger = 0;
    }
    at.x = h.x;
    at.y = y + 0.044;
    at.z = h.z;
    pool.add(at, size, h.dir, sunk, alpha, seed, anger, gait, h.state === 'dazed' ? 1 : 0, glow);
    const lost = h.state === 'sniff' || h.state === 'dazed';
    const [r, g, b] = lost ? LOST_EYES : HUNT_EYES;
    if (open > 0.02) {
      const ex = h.x + Math.sin(h.dir) * 0.34 * size;
      const ez = h.z + Math.cos(h.dir) * 0.34 * size;
      const blink = Math.sin(now * 1.7 + seed * 20) > 0.98 ? 0.1 : 1;
      eyes.addPair(ex, y + 0.3, ez, 0.5, open * blink, 0.26, alpha, r, g, b);
    }
    if (h.state === 'sniff') {
      marks.add(
        MARK.question,
        h.x,
        y + 1.25,
        h.z,
        0.42 * easeOutBack(h.t * 4),
        0.2 * Math.sin(now * 3),
        1,
        0.86,
        0.9,
        1.1
      );
    } else if (h.state === 'dazed') {
      marks.add(MARK.sleep, h.x, y + 1.1 + 0.08 * Math.sin(now * 4), h.z, 0.4, 0.1, 1, 0.8, 0.88, 1.15, now);
    }
  };

  const makeCopy = (): FalseMoon => {
    const view = createCreature('moonthief');
    view.root.name = 'false_moon';
    view.root.visible = false;
    setMoonthief(view, { double01: 0, moon01: 0, gaze01: 0, flowers01: 0 });
    view.setBlight(1);
    root.add(view.root);
    const made = { view, out: 1 };
    copies.push(made);
    return made;
  };

  const falseMoon = (
    i: number,
    c: MoonTrick['copies'][number],
    scale: number,
    dt: number,
    now: number,
    y: number
  ): void => {
    const m = copies[i] ?? makeCopy();
    m.out = c.alive ? Math.max(0, m.out - dt / 0.4) : Math.min(1, m.out + dt / 0.35);
    const r = m.view.root;
    r.visible = m.out < 1;
    if (!r.visible) return;
    m.view.setLocomotion(0, 0);
    m.view.setDissolve(m.out);
    r.position.set(0, 0, 0);
    r.rotation.y = 0;
    r.scale.setScalar(1);
    r.updateMatrixWorld(true);
    m.view.update(dt);
    r.position.set(c.x, y + 0.03 * Math.sin(now * 2 + i), c.z);
    r.rotation.y = c.dir;
    r.scale.setScalar(scale);
  };

  return {
    pool,
    root,
    sync(rule, trick, bossScale, dt, now, heightAt): void {
      if (rule?.hunters) for (const h of rule.hunters) hunter(h, now, heightAt(h.x, h.z));
      const list = trick?.copies ?? [];
      // Built one at a time while he arrives, so that the fight does not stop for them.
      if (rule?.hunters && trick && copies.length < 2) makeCopy();
      for (let i = 0; i < Math.max(list.length, copies.length); i++) {
        const c = list[i];
        if (c) falseMoon(i, c, bossScale, dt, now, heightAt(c.x, c.z));
        else if (copies[i]) copies[i]!.view.root.visible = false;
      }
    },
    hide(): void {
      for (const m of copies) {
        m.out = 1;
        m.view.root.visible = false;
      }
    },
    dispose(): void {
      for (const m of copies) {
        m.view.root.removeFromParent();
        m.view.dispose();
      }
      copies.length = 0;
    },
  };
}
