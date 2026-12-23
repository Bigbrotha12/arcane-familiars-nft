import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { CAVE_KITS } from '../game/caves/kits.ts';
import { TUNING } from '../game/tuning.ts';
import { mulberry32 } from '../game/util.ts';
import {
  ColorWriter,
  TAU,
  buildCrystalClusterGeometry,
  clamp,
  disposeRoot,
  hash01,
  makeInstanced,
  smoothstep,
  type StageViews,
  type ViewDeps,
} from './common.ts';
import { MoteField } from './particles.ts';

const GEODE_CAP = 4;
const MOUND_CAP = 8;

const MOUND_VERT = /* glsl */ `
uniform float uTime;
attribute vec3 color;
attribute vec3 iPos;
attribute vec4 iMound;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  float scale = iMound.x;
  float phase = iMound.y;
  float strength = iMound.z;
  vec3 p = position;
  float spin = (uTime * 0.7 + phase * 2.0) * strength;
  float cs = cos(spin);
  float ss = sin(spin);
  p.xz = vec2(p.x * cs - p.z * ss, p.x * ss + p.z * cs);
  float ang = atan(p.z, p.x);
  float r = length(p.xz);
  float wob = sin(uTime * 7.4 + phase * 3.1 + r * 5.2 + ang * 2.0);
  float wob2 = sin(uTime * 10.2 + phase * 1.7 + p.x * 5.0 + p.z * 3.5);
  p.y *= 1.0 + 0.16 * wob * strength;
  p.y += 0.035 * wob2 * strength * smoothstep(0.1, 0.85, r);
  p.xz *= 1.0 + 0.05 * wob2 * strength;
  p *= scale;
  vec3 n = normal;
  n.xz = vec2(n.x * cs - n.z * ss, n.x * ss + n.z * cs);
  vec4 wp = modelMatrix * vec4(p + iPos, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * n);
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const MOUND_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.42, 0.78, 0.54));
  float ndl = max(dot(N, L), 0.0);
  float toon = 0.44 + 0.36 * smoothstep(0.02, 0.22, ndl) + 0.28 * smoothstep(0.4, 0.64, ndl);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6);
  vec3 col = vColor * toon;
  col += vColor * rim * 0.3 + vec3(0.4, 0.46, 0.85) * rim * 0.14;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const GEODE_VERT = /* glsl */ `
attribute float aGrad;
attribute float aFacet;
attribute float aKind;
attribute vec3 iPos;
attribute vec4 iState;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vKind;
varying vec4 vState;
void main() {
  vec3 p = position * iState.x;
  vec4 wp = vec4(p + iPos, 1.0);
  vWorld = wp.xyz;
  vNormal = normal;
  vGrad = aGrad;
  vFacet = aFacet;
  vKind = aKind;
  vState = iState;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GEODE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vGrad;
varying float vFacet;
varying float vKind;
varying vec4 vState;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(-0.45, 0.78, 0.52));
  float ndl = max(dot(N, L), 0.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.4);
  float facet = clamp(vFacet, 0.55, 1.45);
  float phase = vState.y;
  float charge = clamp(vState.z, 0.0, 1.0);
  float flash = clamp(vState.w, 0.0, 1.5);
  vec3 col;
  if (vKind < 0.5) {
    vec3 rockA = vec3(0.07, 0.08, 0.16);
    vec3 rockB = vec3(0.2, 0.22, 0.4);
    vec3 rc = mix(rockA, rockB, clamp(vGrad * 0.7 + ndl * 0.45, 0.0, 1.0));
    rc *= 0.72 + 0.45 * facet;
    col = rc * (0.56 + 0.56 * ndl) + vec3(0.34, 0.36, 0.62) * rim * 0.3;
  } else {
    vec3 hue = vec3(1.0, 0.62, 0.1);
    vec3 deep = hue * 0.22 + vec3(0.025, 0.01, 0.0);
    vec3 mid = mix(hue, vec3(1.0, 0.9, 0.64), 0.18);
    vec3 hot = mix(hue, vec3(1.0, 0.97, 0.86), 0.46);
    col = mix(deep, mid, smoothstep(0.0, 0.58, vGrad));
    col = mix(col, hot, smoothstep(0.7, 1.0, vGrad));
    col *= 0.76 + 0.5 * facet;
    col *= 0.82 + 0.38 * ndl;
    col += hot * rim * 0.46;
    float beat = 0.5 + 0.5 * sin(uTime * (2.4 + charge * 7.0) + phase);
    col *= 1.06 + 0.14 * beat + 0.07 * charge;
    col += hue * (1.0 - smoothstep(0.52, 0.95, vGrad)) * 0.26;
    col += vec3(1.0, 0.94, 0.78) * flash * 0.62;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const BUBBLE_VERT = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BUBBLE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAlpha;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = abs(dot(N, V));
  float fres = pow(1.0 - ndv, 2.3);
  float bandA = 0.5 + 0.5 * sin(vWorld.y * 4.4 + vWorld.x * 1.9 + uTime * 1.5);
  float bandB = 0.5 + 0.5 * sin(vWorld.z * 3.8 - vWorld.y * 2.6 - uTime * 1.1);
  float film = smoothstep(0.72, 0.98, bandA * 0.6 + bandB * 0.45) * 0.16;
  float sparkle = pow(max(0.0, sin(vWorld.x * 5.5 + uTime * 1.9) * sin(vWorld.z * 4.8 - uTime * 1.4)), 22.0) * 0.7;
  float glint = pow(max(0.0, dot(N, normalize(vec3(-0.35, 0.82, 0.45)))), 8.0) * 0.22;
  vec3 base = mix(uColorA, uColorB, smoothstep(-0.4, 0.85, N.y * 0.75 + bandB * 0.25));
  vec3 col = base * (0.58 + 0.55 * fres);
  col += mix(uColorB, vec3(1.0, 1.0, 1.0), 0.55) * film;
  col += vec3(0.9, 0.98, 1.0) * (sparkle + glint);
  float alpha = 0.024 + fres * 0.38 + film * (0.45 + fres * 0.4) + sparkle * 0.3 + glint * 0.4;
  alpha *= uAlpha;
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildMoundGeometry(): THREE.BufferGeometry {
  const cw = new ColorWriter();
  const soilDark = new THREE.Color(0x4a3028);
  const soilA = new THREE.Color(0x8b5f3f);
  const soilB = new THREE.Color(0xb37a4f);
  const soilC = new THREE.Color(0xd09665);
  const pebbleA = new THREE.Color(0x8b84b8);
  const pebbleB = new THREE.Color(0xb9aa8e);
  const pebbleC = new THREE.Color(0x5a4e8c);
  const segs = 14;
  const rings = [
    { r: 0.95, y: -0.03, col: soilDark, shade: 0.8 },
    { r: 0.86, y: 0.08, col: soilA, shade: 0.92 },
    { r: 0.66, y: 0.26, col: soilB, shade: 1.0 },
    { r: 0.4, y: 0.38, col: soilC, shade: 1.02 },
  ];
  const ref: [number, number, number] = [0, 0.05, 0];
  const pt = (r: number, y: number, a: number, k: number): [number, number, number] => {
    const wob = 1 + 0.06 * Math.sin(a * 4 + k * 1.7) + 0.04 * Math.sin(a * 7 - k);
    return [Math.cos(a) * r * wob, y + 0.022 * Math.sin(a * 5 + k * 2.1), Math.sin(a) * r * wob];
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k]!;
    const r1 = rings[k + 1]!;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * TAU;
      const a1 = ((s + 1) / segs) * TAU;
      const p00 = pt(r0.r, r0.y, a0, k);
      const p01 = pt(r0.r, r0.y, a1, k);
      const p10 = pt(r1.r, r1.y, a1, k + 1);
      const p11 = pt(r1.r, r1.y, a0, k + 1);
      const mixCol = (s + k) % 3 === 0 ? r0.col : (s + k) % 3 === 1 ? r1.col : r0.col;
      const shade = r0.shade * (0.9 + (0.16 * ((s * 13) % 5)) / 5);
      cw.tri(p00, p01, p10, mixCol, shade, 0, ref);
      cw.tri(p00, p10, p11, mixCol, shade * 0.95, 0, ref);
    }
  }
  for (let s = 0; s < segs; s++) {
    const a0 = (s / segs) * TAU;
    const a1 = ((s + 1) / segs) * TAU;
    cw.tri(pt(0.4, 0.38, a0, 3), pt(0.4, 0.38, a1, 3), [0, 0.44, 0], soilC, 0.98, 0, ref);
  }
  const pebble = (x: number, y: number, z: number, r: number, col: THREE.Color, seed: number): void => {
    const c: [number, number, number] = [x, y, z];
    const v: [number, number, number][] = [
      [x + r, y, z],
      [x - r * 0.9, y, z],
      [x, y + r * 0.8, z],
      [x, y - r * 0.65, z],
      [x, y, z + r * 1.05],
      [x, y, z - r * 0.95],
    ];
    const faces: [number, number, number][] = [
      [0, 2, 4],
      [4, 2, 1],
      [1, 2, 5],
      [5, 2, 0],
      [4, 3, 0],
      [1, 3, 4],
      [5, 3, 1],
      [0, 3, 5],
    ];
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i]!;
      cw.tri(v[f[0]]!, v[f[1]]!, v[f[2]]!, col, 0.82 + (0.3 * ((seed + i) % 3)) / 3, 0, c);
    }
  };
  const pebbleSpots: [number, number, number, number, number][] = [
    [0.62, 0.17, 0.26, 0.13, 0],
    [-0.5, 0.22, 0.48, 0.11, 1],
    [0.18, 0.35, 0.48, 0.1, 0],
    [-0.36, 0.33, -0.38, 0.12, 2],
    [0.58, 0.22, -0.42, 0.1, 1],
    [-0.66, 0.14, 0.08, 0.09, 0],
  ];
  for (let i = 0; i < pebbleSpots.length; i++) {
    const p = pebbleSpots[i]!;
    const col = p[4] === 0 ? pebbleA : p[4] === 1 ? pebbleB : pebbleC;
    pebble(p[0], p[1], p[2], p[3], col, i * 5 + 3);
  }
  return cw.geometry();
}

interface GeodeEntry {
  active: boolean;
  x: number;
  z: number;
  age: number;
  fade: number;
  seen: boolean;
  flash: number;
  phase: number;
  sparkT: number;
}

export function createKitViews(deps: ViewDeps): StageViews {
  const { scene, world, quality } = deps;
  const high = quality === 'high';
  const root = new THREE.Group();
  root.name = 'kit_views';
  scene.add(root);
  const uTime = { value: 0 };
  const rng = mulberry32(0x1c1175);

  const geodeRadius = CAVE_KITS.geode.visualRadius;
  const geodeDuration = CAVE_KITS.geode.duration;
  const bubbleRadius = CAVE_KITS.tidalShell.bubbleRadius;
  const allyRadius = TUNING.assist.geodig.radius;

  // --- burrow mounds ---
  const moundMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: MOUND_VERT,
    fragmentShader: MOUND_FRAG,
  });
  const moundBase = buildMoundGeometry();
  const mounds = makeInstanced(
    moundBase,
    moundMat,
    [
      ['iPos', 3],
      ['iMound', 4],
    ],
    MOUND_CAP
  );
  mounds.mesh.renderOrder = 1;
  root.add(mounds.mesh);
  const mPos = mounds.attrs.iPos!.array as Float32Array;
  const mVal = mounds.attrs.iMound!.array as Float32Array;

  // --- geode crystals ---
  const geodeMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: GEODE_VERT,
    fragmentShader: GEODE_FRAG,
  });
  const geodeBase = buildCrystalClusterGeometry('geode');
  const geodes = makeInstanced(
    geodeBase,
    geodeMat,
    [
      ['iPos', 3],
      ['iState', 4],
    ],
    GEODE_CAP
  );
  geodes.mesh.renderOrder = 2;
  root.add(geodes.mesh);
  const gPos = geodes.attrs.iPos!.array as Float32Array;
  const gState = geodes.attrs.iState!.array as Float32Array;

  // --- tidal bubble ---
  const bubbleMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uAlpha: { value: 0 },
      uColorA: { value: new THREE.Color(0x3b9cf6) },
      uColorB: { value: new THREE.Color(0x8fe9ff) },
    },
    vertexShader: BUBBLE_VERT,
    fragmentShader: BUBBLE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
  });
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), bubbleMat);
  bubble.frustumCulled = false;
  bubble.renderOrder = 3;
  bubble.visible = false;
  root.add(bubble);

  // --- motes ---
  const motes = high ? new MoteField(48, 0x1c1176) : null;
  if (motes) root.add(motes.mesh);

  const geodeEntries: GeodeEntry[] = [];
  for (let i = 0; i < GEODE_CAP; i++) {
    geodeEntries.push({ active: false, x: 0, z: 0, age: 0, fade: 0, seen: false, flash: 0, phase: 0, sparkT: 0 });
  }
  const foundGeodeX = new Float32Array(GEODE_CAP);
  const foundGeodeZ = new Float32Array(GEODE_CAP);
  const foundAllyX = new Float32Array(2);
  const foundAllyZ = new Float32Array(2);
  const foundAllyP = new Float32Array(2);
  let bubbleFound = false;
  let bubbleX = 0;
  let bubbleZ = 0;
  let bubbleFade = 0;
  let time = 0;
  let disposed = false;
  let moundCount = 0;

  const addMound = (x: number, z: number, scale: number, phase: number, strength: number): void => {
    if (moundCount >= MOUND_CAP) return;
    const gy = world.heightAt(x, z);
    const o3 = moundCount * 3;
    const o4 = moundCount * 4;
    mPos[o3] = x;
    mPos[o3 + 1] = gy;
    mPos[o3 + 2] = z;
    mVal[o4] = scale;
    mVal[o4 + 1] = phase;
    mVal[o4 + 2] = strength;
    mVal[o4 + 3] = 0;
    moundCount++;
    if (motes && rng() < 0.14) {
      const a = rng() * TAU;
      motes.spawn(
        x + Math.cos(a) * 0.55 * scale,
        gy + 0.26 + rng() * 0.2,
        z + Math.sin(a) * 0.55 * scale,
        Math.cos(a) * (0.3 + rng() * 0.5),
        0.35 + rng() * 0.45,
        Math.sin(a) * (0.3 + rng() * 0.5),
        0.5 + rng() * 0.45,
        0.11 + rng() * 0.08,
        0.56,
        0.42,
        0.3,
        -1.5,
        0.9,
        0.3
      );
    }
  };

  const reset = (): void => {
    for (let i = 0; i < GEODE_CAP; i++) {
      const e = geodeEntries[i]!;
      e.active = false;
      e.age = 0;
      e.fade = 0;
      e.flash = 0;
    }
    bubbleFade = 0;
    bubbleFound = false;
    bubble.visible = false;
    mounds.geo.instanceCount = 0;
    mounds.mesh.visible = false;
    geodes.geo.instanceCount = 0;
    geodes.mesh.visible = false;
    if (motes) motes.clear();
  };

  const views: StageViews = {
    sync(game: Game, realDt: number, timeNow: number): void {
      if (disposed) return;
      const dt = clamp(Number.isFinite(realDt) ? realDt : 0, 0, 0.1);
      time = Number.isFinite(timeNow) ? timeNow : time + dt;
      uTime.value = time;
      root.visible = true;

      // --- scan friendly VFX ground circles for kit objects ---
      let geodeCount = 0;
      let allyCount = 0;
      bubbleFound = false;
      const vfxRoot = (game.vfx as unknown as { root?: THREE.Object3D } | undefined)?.root;
      if (vfxRoot && vfxRoot.children) {
        const children = vfxRoot.children;
        for (let i = 0; i < children.length; i++) {
          const mesh = children[i] as THREE.Mesh;
          if (!mesh || !mesh.isMesh || !mesh.visible) continue;
          const mat = mesh.material as THREE.ShaderMaterial;
          const u = mat?.uniforms;
          if (!u || !u.uMode || !u.uCenter || !u.uDims || !u.uFriendly || !u.uAlpha) continue;
          if (u.uMode.value !== 0 || u.uFriendly.value < 0.5 || u.uAlpha.value < 0.5) continue;
          const radius = u.uDims.value.x as number;
          const cx = u.uCenter.value.x as number;
          const cz = u.uCenter.value.y as number;
          if (Math.abs(radius - geodeRadius) < 0.035) {
            if (geodeCount < GEODE_CAP) {
              foundGeodeX[geodeCount] = cx;
              foundGeodeZ[geodeCount] = cz;
              geodeCount++;
            }
          } else if (Math.abs(radius - bubbleRadius) < 0.035) {
            bubbleFound = true;
            bubbleX = cx;
            bubbleZ = cz;
          } else if (Math.abs(radius - allyRadius) < 0.035) {
            if (allyCount < 2) {
              foundAllyX[allyCount] = cx;
              foundAllyZ[allyCount] = cz;
              foundAllyP[allyCount] = clamp(u.uProgress?.value ?? 0.5, 0, 1);
              allyCount++;
            }
          }
        }
      }

      // --- burrow mounds ---
      moundCount = 0;
      const heroes = game.heroes;
      if (heroes) {
        for (let i = 0; i < heroes.length; i++) {
          const h = heroes[i] as HeroState;
          if (!h || h.down) continue;
          if ((h.leapKind as string) === 'burrow') {
            addMound(h.x, h.z, 0.95, i * 2.17 + 0.5, 1.0);
          }
        }
      }
      const enemies = game.enemies;
      if (enemies) {
        for (let i = 0; i < enemies.length; i++) {
          const e = enemies[i] as EnemyState;
          if (!e) continue;
          if (e.wild === 'geodig' && e.state === 'charge' && e.attackKind === 'burrow') {
            const scale = 0.82 * (e.radius / 0.65);
            addMound(e.x, e.z, clamp(scale, 0.7, 1.3), e.id * 1.37, 1.05);
          }
        }
      }
      for (let i = 0; i < allyCount; i++) {
        const p = foundAllyP[i]!;
        addMound(
          foundAllyX[i]!,
          foundAllyZ[i]!,
          0.86 + p * 0.26,
          Math.floor((foundAllyX[i]! + foundAllyZ[i]!) * 0.5) * 0.7,
          1.35
        );
      }
      mounds.geo.instanceCount = moundCount;
      mounds.mesh.visible = moundCount > 0;
      if (moundCount > 0) {
        mounds.attrs.iPos!.needsUpdate = true;
        mounds.attrs.iMound!.needsUpdate = true;
      }

      // --- geode entries ---
      for (let i = 0; i < GEODE_CAP; i++) {
        const e = geodeEntries[i]!;
        if (e.active) {
          e.age += dt;
          e.seen = false;
          e.flash = Math.max(0, e.flash - dt * 5.5);
        }
      }
      for (let i = 0; i < geodeCount; i++) {
        const x = foundGeodeX[i]!;
        const z = foundGeodeZ[i]!;
        let entry: GeodeEntry | null = null;
        for (let k = 0; k < GEODE_CAP; k++) {
          const e = geodeEntries[k]!;
          if (e.active && !e.seen && Math.hypot(e.x - x, e.z - z) < 0.4) {
            entry = e;
            break;
          }
        }
        if (!entry) {
          for (let k = 0; k < GEODE_CAP; k++) {
            const e = geodeEntries[k]!;
            if (!e.active) {
              entry = e;
              entry.active = true;
              entry.x = x;
              entry.z = z;
              entry.age = 0;
              entry.fade = 1;
              entry.flash = 1;
              entry.phase = hash01(i + 3, 17) * TAU;
              entry.sparkT = 0;
              break;
            }
          }
        }
        if (entry) {
          entry.x = x;
          entry.z = z;
          entry.seen = true;
          entry.fade = 1;
        }
      }
      // Pulse when the geode fires shards.
      const projectiles = game.projectiles;
      if (projectiles) {
        for (let p = 0; p < projectiles.length; p++) {
          const pr = projectiles[p]!;
          if (pr.kind !== 'shard' || pr.dead) continue;
          if (pr.t > 0.09) continue;
          for (let k = 0; k < GEODE_CAP; k++) {
            const e = geodeEntries[k]!;
            if (!e.active) continue;
            if (Math.hypot(pr.x - e.x, pr.z - e.z) < 1.3) e.flash = Math.max(e.flash, 1);
          }
        }
      }
      let gCount = 0;
      for (let i = 0; i < GEODE_CAP; i++) {
        const e = geodeEntries[i]!;
        if (!e.active) continue;
        if (!e.seen) {
          e.fade -= dt / 0.16;
          if (e.fade <= 0) {
            e.active = false;
            continue;
          }
        }
        const gy = world.heightAt(e.x, e.z);
        const grow = smoothstep(0, 0.24, e.age);
        const charge = e.age > geodeDuration - 0.9 ? clamp((e.age - (geodeDuration - 0.9)) / 0.9, 0, 1) : 0;
        const scale = grow * clamp(e.fade, 0, 1) * (1.0 + e.flash * 0.1);
        const o3 = gCount * 3;
        const o4 = gCount * 4;
        gPos[o3] = e.x;
        gPos[o3 + 1] = gy;
        gPos[o3 + 2] = e.z;
        gState[o4] = scale;
        gState[o4 + 1] = e.phase;
        gState[o4 + 2] = charge;
        gState[o4 + 3] = e.flash;
        gCount++;
        if (motes) {
          e.sparkT -= dt;
          if (e.sparkT <= 0) {
            e.sparkT = 0.14 + rng() * 0.2;
            const a = rng() * TAU;
            const r = rng() * 0.34;
            motes.spawn(
              e.x + Math.cos(a) * r,
              gy + 0.35 + rng() * 0.6,
              e.z + Math.sin(a) * r,
              (rng() - 0.5) * 0.25,
              0.45 + rng() * 0.45,
              (rng() - 0.5) * 0.25,
              0.65 + rng() * 0.5,
              0.1 + rng() * 0.07,
              1.0,
              0.86,
              0.46,
              0,
              0.4,
              0.25
            );
          }
        }
      }
      geodes.geo.instanceCount = gCount;
      geodes.mesh.visible = gCount > 0;
      if (gCount > 0) {
        geodes.attrs.iPos!.needsUpdate = true;
        geodes.attrs.iState!.needsUpdate = true;
      }

      // --- tidal bubble ---
      bubbleFade = clamp(bubbleFade + (bubbleFound ? dt : -dt) / 0.14, 0, 1);
      if (bubbleFade > 0.001) {
        const activeIndex = Number.isFinite(game.activeIndex) ? game.activeIndex : 0;
        const hero = heroes?.[activeIndex] ?? heroes?.[0];
        let bx = bubbleX;
        let bz = bubbleZ;
        if (hero) {
          bx = hero.x;
          bz = hero.z;
        }
        const gy = world.heightAt(bx, bz);
        const breathe = 1 + 0.012 * Math.sin(time * 2.1);
        bubble.position.set(bx, gy + 0.72, bz);
        bubble.scale.set(bubbleRadius * breathe, bubbleRadius * 0.78 * breathe, bubbleRadius * breathe);
        bubbleMat.uniforms.uAlpha!.value = clamp(bubbleFade, 0, 1);
        bubble.visible = true;
        if (motes && rng() < dt * 3.2) {
          const a = rng() * TAU;
          motes.spawn(
            bx + Math.cos(a) * bubbleRadius * 0.55,
            gy + 0.25 + rng() * 0.5,
            bz + Math.sin(a) * bubbleRadius * 0.55,
            0,
            0.25 + rng() * 0.3,
            0,
            0.8 + rng() * 0.6,
            0.1 + rng() * 0.07,
            0.62,
            0.86,
            1.0,
            0,
            0.2,
            0.3
          );
        }
      } else {
        bubble.visible = false;
        bubbleMat.uniforms.uAlpha!.value = 0;
      }

      if (motes) motes.update(dt, time);
    },

    clear(): void {
      if (disposed) return;
      root.visible = false;
      reset();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      reset();
      disposeRoot(root);
    },
  };
  return views;
}
