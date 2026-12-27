import * as THREE from 'three';
import type { BlizzardView, CampFire } from '../game/second/blizzard-rule.ts';
import type { BlockView } from '../game/frost/shared.ts';
import { createFlameMaterial, makeFlameGeometry } from '../world/frost/fire.ts';
import { FIRE_WARMTH, FROST_FIRES, FROST_ISLET_DEFS } from '../world/frost/layout.ts';
import { frostNoiseGLSL } from '../world/frost/uniforms.ts';
import { NOISE_TEXTURE_UNIFORM } from '../world/noiseTexture.ts';
import { hash01, makeInstanced, smoothstep } from './common.ts';

export interface BlizzardRuleLike {
  blizzard?: BlizzardView;
  fires?: readonly CampFire[];
  chill?: readonly number[];
  frozenT?: number;
}

interface HeroLike {
  x: number;
  z: number;
  index: number;
  down: boolean;
  radius: number;
}

type AddGlow = (x: number, z: number, r: number, cr: number, cg: number, cb: number, a: number, seed: number) => void;

export interface FrostBlizzard {
  root: THREE.Group;
  sync(rule: BlizzardRuleLike | null, hero: HeroLike | null, dt: number, time: number, addGlow: AddGlow): void;
  hide(): void;
  /** The ice round a frozen hero, drawn like any other block. */
  heroBlock(rule: BlizzardRuleLike | null, hero: HeroLike | null, frozenTime: number): BlockView | null;
}

const MAX_FIRES = FROST_FIRES.flat().length;
const FLAMES = 5;

const FLAKE_VERT = /* glsl */ `
attribute vec4 iBase;
uniform float uTime;
uniform vec3 uCenter;
uniform vec2 uDir;
uniform float uForce;
varying vec2 vUv;
varying float vA;
void main() {
  float R = uCenter.z;
  vec2 perp = vec2(-uDir.y, uDir.x);
  float speed = 12.0 + iBase.w * 11.0;
  float along = (fract(iBase.x + uTime * speed / (R * 2.4)) * 2.0 - 1.0) * R * 1.2;
  float across = iBase.y * R * 1.1 + sin(uTime * 1.7 + iBase.w * 30.0) * 0.5;
  float h = 0.25 + iBase.z * iBase.z * 7.0 + 0.3 * sin(uTime * 2.6 + iBase.x * 40.0);
  vec3 c = vec3(uCenter.x + uDir.x * along + perp.x * across, h, uCenter.y + uDir.y * along + perp.y * across);
  vec3 travel = normalize(vec3(uDir.x, -0.1, uDir.y));
  vec3 side = normalize(cross(travel, cameraPosition - c));
  float len = 0.35 + iBase.w * 0.75;
  float wid = 0.028 + 0.03 * fract(iBase.w * 7.3);
  vec3 wp = c + travel * position.x * len + side * position.y * wid;
  vUv = position.xy;
  // nothing in front of the lens, and none beyond the shore
  vA = uForce * smoothstep(6.0, 11.0, distance(cameraPosition, c)) * (1.0 - smoothstep(R * 0.95, R * 1.2, length(vec2(along, across))));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FLAKE_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vA;
void main() {
  float a = (1.0 - vUv.x * vUv.x) * (1.0 - smoothstep(0.2, 1.0, abs(vUv.y))) * vA * 0.75;
  if (a < 0.01) discard;
  gl_FragColor = vec4(0.9, 0.95, 1.0, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const DRIFT_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const DRIFT_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uCenter;
uniform vec2 uDir;
uniform float uForce;
uniform float uWarn;
uniform vec4 uFires[3];
varying vec2 vP;
${frostNoiseGLSL}
void main() {
  float edge = 1.0 - smoothstep(0.82, 1.04, distance(vP, uCenter.xy) / uCenter.z);
  vec2 l = vec2(dot(vP, uDir), dot(vP, vec2(-uDir.y, uDir.x)));
  float ribbons = frostFbm(vec2(l.x * 0.16 - uTime * 1.5, l.y * 0.8 + sin(l.x * 0.3 - uTime * 0.7) * 0.5));
  float fine = frostNoise(vec2(l.x * 0.5 - uTime * 4.2, l.y * 2.6));
  float a = smoothstep(0.4, 0.78, ribbons) * (0.55 + 0.45 * fine) * uForce * 0.6;
  // before it breaks, rime creeps over the ground
  float vein = 1.0 - smoothstep(0.0, 0.07, abs(frostFbm(vP * 0.55) - 0.5));
  a = max(a, uWarn * (0.1 + vein * 0.5) * (0.7 + 0.3 * sin(uTime * 7.0)));
  float warm = 0.0;
  for (int i = 0; i < 3; i++) {
    float d = distance(vP, uFires[i].xy);
    warm = max(warm, uFires[i].z * (1.0 - smoothstep(uFires[i].w - 0.5, uFires[i].w + 0.1, d)));
  }
  a *= edge * (1.0 - warm);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.84, 0.91, 1.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const RING_FRAG = /* glsl */ `
uniform float uTime;
uniform float uFill;
uniform float uAlpha;
uniform float uWarm;
varying vec2 vUv;
${frostNoiseGLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  // clockwise from the top of the picture
  float turn = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
  float on = 1.0 - smoothstep(uFill - 0.006, uFill + 0.006, turn);
  vec3 col;
  float a;
  if (uWarm > 0.5) {
    float line = 1.0 - smoothstep(0.018, 0.034, abs(r - 0.955));
    a = max(line * mix(0.22, 0.95, on), (0.27 + 0.38 * (1.0 - smoothstep(0.0, 0.75, r))) * mix(0.45, 1.0, uFill) * step(r, 0.955));
    col = mix(vec3(1.25, 0.42, 0.05), vec3(1.0, 0.8, 0.42), max(line * on, 0.45 * (1.0 - smoothstep(0.0, 0.5, r))));
  } else {
    float line = 1.0 - smoothstep(0.05, 0.075, abs(r - 0.88));
    float back = 1.0 - smoothstep(0.075, 0.11, abs(r - 0.88));
    float rays = pow(abs(cos(atan(p.y, p.x) * 3.0)), 26.0);
    float star = rays * (1.0 - smoothstep(0.0, 0.78, r)) * smoothstep(0.35, 1.0, uFill);
    float beat = uFill > 0.7 ? 0.72 + 0.28 * sin(uTime * 13.0) : 1.0;
    a = max(max(back * 0.6, line * on * beat), star * 0.7 * beat);
    col = mix(vec3(0.1, 0.24, 0.5), mix(vec3(0.42, 0.78, 1.0), vec3(1.0), uFill * 0.8), max(line * on, star));
  }
  a *= uAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The storm, the flames of the camp fires and the cold that closes on a hero in the second Frostpeak. */
export function createFrostBlizzard(quality: 'high' | 'low'): FrostBlizzard {
  const root = new THREE.Group();
  root.name = 'frost_blizzard';
  root.visible = false;
  const storm = {
    uNoiseTex: NOISE_TEXTURE_UNIFORM,
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3(0, 0, 1) },
    uDir: { value: new THREE.Vector2(1, 0) },
    uForce: { value: 0 },
    uWarn: { value: 0 },
    uFires: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
  };

  const count = quality === 'high' ? 700 : 300;
  const quad = new THREE.PlaneGeometry(2, 2);
  const flakes = makeInstanced(
    quad,
    new THREE.ShaderMaterial({
      uniforms: storm,
      vertexShader: FLAKE_VERT,
      fragmentShader: FLAKE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    [['iBase', 4]],
    count
  );
  const base = flakes.attrs.iBase!.array as Float32Array;
  for (let i = 0; i < count; i++) {
    base[i * 4] = hash01(i, 1);
    base[i * 4 + 1] = hash01(i, 2) * 2 - 1;
    base[i * 4 + 2] = hash01(i, 3);
    base[i * 4 + 3] = hash01(i, 4);
  }
  flakes.attrs.iBase!.needsUpdate = true;
  flakes.geo.instanceCount = count;
  flakes.mesh.frustumCulled = false;
  flakes.mesh.renderOrder = 6;
  root.add(flakes.mesh);

  const flat = new THREE.PlaneGeometry(2, 2);
  flat.rotateX(-Math.PI / 2);
  const drift = new THREE.Mesh(
    flat,
    new THREE.ShaderMaterial({
      uniforms: storm,
      vertexShader: DRIFT_VERT,
      fragmentShader: DRIFT_FRAG,
      transparent: true,
      depthWrite: false,
    })
  );
  drift.renderOrder = 0.7;
  root.add(drift);

  const ring = (warm: boolean): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> => {
    const mesh = new THREE.Mesh(
      flat,
      new THREE.ShaderMaterial({
        uniforms: {
          uNoiseTex: NOISE_TEXTURE_UNIFORM,
          uTime: storm.uTime,
          uFill: { value: 0 },
          uAlpha: { value: 0 },
          uWarm: { value: warm ? 1 : 0 },
        },
        vertexShader: UV_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    mesh.renderOrder = warm ? 0.8 : 2.4;
    mesh.visible = false;
    root.add(mesh);
    return mesh;
  };
  const warmRings = FROST_FIRES.flat().map((f) => {
    const mesh = ring(true);
    mesh.position.set(f.x, 0.075, f.z);
    mesh.scale.setScalar(FIRE_WARMTH / 0.955);
    return mesh;
  });
  const coldRing = ring(false);

  const flames = new THREE.InstancedMesh(makeFlameGeometry(), createFlameMaterial(), MAX_FIRES * FLAMES);
  flames.frustumCulled = false;
  flames.renderOrder = 5;
  flames.count = 0;
  root.add(flames);
  const dummy = new THREE.Object3D();
  const heights: number[] = new Array<number>(MAX_FIRES).fill(1);
  let force = 0;
  let coldEase = 0;

  const syncFires = (fires: readonly CampFire[], stormy: boolean, dt: number, addGlow: AddGlow): void => {
    let n = 0;
    fires.forEach((f, i) => {
      const target = f.lit ? 0.35 + 0.65 * f.fuel : 0;
      heights[i] = heights[i]! + (target - heights[i]!) * Math.min(1, dt * 7);
      const h = heights[i]!;
      const u = warmRings[i]!.material.uniforms;
      u.uFill!.value = f.fuel;
      u.uAlpha!.value = (f.lit ? 1 : 0.22) * (stormy ? 1 : 0.6);
      warmRings[i]!.visible = true;
      addGlow(f.x, f.z, FIRE_WARMTH * 1.5, 1, 0.55, 0.2, 0.14 + 0.46 * h, i * 1.7);
      if (h < 0.05) return;
      for (let k = 0; k < FLAMES; k++) {
        const a = (k / (FLAMES - 1)) * Math.PI * 2;
        const r = k === 0 ? 0 : 0.21;
        dummy.position.set(f.x + Math.cos(a) * r, 0.14, f.z + Math.sin(a) * r);
        dummy.scale.set((k === 0 ? 1.9 : 1.05) * (0.55 + 0.45 * h), (k === 0 ? 1.9 : 1.2) * h, 1);
        dummy.updateMatrix();
        flames.setMatrixAt(n++, dummy.matrix);
      }
    });
    flames.count = n;
    flames.instanceMatrix.needsUpdate = true;
  };

  const block: BlockView = {
    id: -9001,
    kind: 'enemy',
    enemyId: 0,
    x: 0,
    z: 0,
    radius: 0.84,
    state: 'rest',
    vx: 0,
    vz: 0,
    t: 0,
    left: 1,
    cracks: 0,
    travelled: 0,
    hits: 0,
  };

  return {
    root,
    hide(): void {
      root.visible = false;
      force = coldEase = 0;
      heights.fill(1);
    },
    heroBlock(rule, hero, frozenTime): BlockView | null {
      const left = rule?.frozenT ?? 0;
      if (left <= 0 || !hero || hero.down) return null;
      block.x = hero.x;
      block.z = hero.z;
      block.left = 1;
      block.cracks = 1 - left / frozenTime;
      return block;
    },
    sync(rule, hero, dt, time, addGlow): void {
      const b = rule?.blizzard;
      root.visible = !!b;
      if (!b || !rule?.fires) return;
      const blowing = b.state === 'blow';
      force += ((blowing ? 1 : 0) - force) * Math.min(1, dt * (blowing ? 3 : 1.6));
      const def = FROST_ISLET_DEFS[b.islet];
      const warn = b.state === 'warn' ? smoothstep(0, 0.8, b.t / b.dur) : 0;
      const shown = !!def && (force > 0.01 || warn > 0);
      flakes.mesh.visible = shown;
      drift.visible = shown;
      storm.uTime.value = time;
      if (shown && def) {
        storm.uCenter.value.set(def.x, def.z, def.radius);
        storm.uDir.value.set(b.dirX, b.dirZ);
        storm.uForce.value = Math.max(force, warn * 0.3);
        storm.uWarn.value = warn;
        drift.position.set(def.x, 0.066, def.z);
        drift.scale.setScalar(def.radius * 1.2);
        const here = rule.fires.filter((f) => f.islet === b.islet);
        storm.uFires.value.forEach((v, i) => {
          const f = here[i];
          v.set(f?.x ?? 0, f?.z ?? 0, f?.lit ? 1 : 0, FIRE_WARMTH);
        });
      }
      syncFires(rule.fires, blowing || b.state === 'warn', dt, addGlow);

      const cold = hero && !hero.down ? (rule.chill?.[hero.index] ?? 0) : 0;
      const u = coldRing.material.uniforms;
      coldEase += ((cold > 0.06 ? 1 : 0) - coldEase) * Math.min(1, dt * 9);
      coldRing.visible = coldEase > 0.02 && !!hero;
      if (hero && coldRing.visible) {
        coldRing.position.set(hero.x, 0.095, hero.z);
        coldRing.scale.setScalar(1.75);
        u.uFill!.value = (rule.frozenT ?? 0) > 0 ? 1 : cold;
        u.uAlpha!.value = coldEase;
      }
    },
  };
}
