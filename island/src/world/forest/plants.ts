import * as THREE from 'three';
import { mulberry32 } from '../noise.ts';
import { FOREST_ISLET_DEFS, FOREST_LANDMARKS, boundaryRadius } from './layout.ts';
import { freeGround } from './places.ts';
import { mushroom } from './landmarks.ts';
import { hexColor } from './sculpt.ts';
import type { Vec3 } from './sculpt.ts';
import type { Painted } from './trees.ts';
import { FOREST_UNIFORMS, MOON_DIR, forestStateGLSL, stateUniforms } from './uniforms.ts';

export interface ForestPlantsView {
  root: THREE.Group;
  flowerCount: number;
  setPushers(list: readonly { x: number; z: number; r: number }[]): void;
}

/** A plant's shape twice, open and closed, so that the shader can let it bloom. */
class PlantShape {
  private readonly open: number[] = [];
  private readonly shut: number[] = [];
  private readonly nrm: number[] = [];
  private readonly col: number[] = [];
  private readonly glow: number[] = [];

  tri(open: readonly Vec3[], shut: readonly Vec3[], n: Vec3, hexes: readonly number[], glow = 0): void {
    for (let k = 0; k < 3; k++) {
      this.open.push(...open[k]!);
      this.shut.push(...shut[k]!);
      this.nrm.push(...n);
      const c = hexColor(hexes[k % hexes.length]!);
      this.col.push(c.r, c.g, c.b);
      this.glow.push(glow);
    }
  }

  build(spots: readonly number[]): THREE.InstancedBufferGeometry {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.open, 3));
    geo.setAttribute('aShut', new THREE.Float32BufferAttribute(this.shut, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    // x, z, scale, yaw
    geo.setAttribute('iPlace', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
    geo.instanceCount = spots.length / 4;
    return geo;
  }
}

function moonflower(): PlantShape {
  const s = new PlantShape();
  const h = 0.4;
  const stem = 0x5d8b78;
  for (const [dx, dz] of [
    [0.014, 0],
    [0, 0.014],
  ] as const) {
    const a: Vec3 = [-dx, 0, -dz];
    const b: Vec3 = [dx, 0, dz];
    const c: Vec3 = [0, h, 0];
    s.tri([a, b, c], [a, b, c], [0, 1, 0], [stem]);
  }
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + 0.4;
    const c = Math.cos(a);
    const n = Math.sin(a);
    const leaf: Vec3[] = [
      [c * 0.02 - n * 0.05, 0.03, n * 0.02 + c * 0.05],
      [c * 0.02 + n * 0.05, 0.03, n * 0.02 - c * 0.05],
      [c * 0.24, 0.13, n * 0.24],
    ];
    s.tri(leaf, leaf, [0, 1, 0], [0x4d7a6c, 0x4d7a6c, 0x7fa98c]);
  }
  for (let ring = 0; ring < 2; ring++) {
    const petals = ring === 0 ? 6 : 5;
    const reach = ring === 0 ? 0.185 : 0.12;
    const lift = ring === 0 ? 0.035 : 0.075;
    for (let k = 0; k < petals; k++) {
      const a = ((k + ring * 0.5) / petals) * Math.PI * 2;
      const c = Math.cos(a);
      const n = Math.sin(a);
      const w = reach * 0.36;
      const at = (r: number, side: number, y: number): Vec3 => [c * r - n * side, h + y, n * r + c * side];
      const o = {
        mid: at(0, 0, 0.01),
        l: at(reach * 0.55, -w, lift),
        r: at(reach * 0.55, w, lift),
        tip: at(reach, 0, lift * 1.1),
      };
      const u = { mid: at(0, 0, -0.02), l: at(0.03, -0.024, 0.07), r: at(0.03, 0.024, 0.07), tip: at(0.008, 0, 0.17) };
      const inner = ring === 0 ? 0x86a2dc : 0xb4c8f4;
      const outer = ring === 0 ? 0xc2d2fa : 0xe4ebff;
      s.tri([o.mid, o.l, o.r], [u.mid, u.l, u.r], [0, 1, 0], [inner, outer, outer], 0.22);
      s.tri([o.l, o.tip, o.r], [u.l, u.tip, u.r], [0, 1, 0], [outer], 0.22);
    }
  }
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const b = ((k + 1) / 5) * Math.PI * 2;
    const o: Vec3[] = [
      [0, h + 0.1, 0],
      [Math.cos(a) * 0.036, h + 0.06, Math.sin(a) * 0.036],
      [Math.cos(b) * 0.036, h + 0.06, Math.sin(b) * 0.036],
    ];
    const u = o.map((v): Vec3 => [v[0] * 0.2, h + 0.02, v[2] * 0.2]);
    s.tri(o, u, [0, 1, 0], [0xffd98a, 0xf0a94a, 0xf0a94a], 1);
  }
  return s;
}

function fern(): PlantShape {
  const s = new PlantShape();
  const fronds = 8;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + 0.3 * Math.sin(f * 2.3);
    const c = Math.cos(a);
    const n = Math.sin(a);
    const len = 0.52 + 0.12 * Math.sin(f * 3.1);
    const spine = (t: number): Vec3 => [
      c * len * t,
      0.05 + 0.36 * Math.sin(t * 2.5) * (0.9 + 0.1 * Math.cos(f)),
      n * len * t,
    ];
    const steps = 6;
    for (let k = 0; k < steps; k++) {
      const t0 = 0.1 + (k / steps) * 0.86;
      const t1 = 0.1 + ((k + 0.86) / steps) * 0.86;
      const w = 0.17 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.8 * t0)) * (1.05 - 0.6 * t0);
      for (const side of [-1, 1]) {
        const p0 = spine(t0);
        const p1 = spine(t1);
        const m = spine(Math.min(1, t1 + 0.08));
        const tip: Vec3 = [m[0] - n * w * side, m[1] - 0.035, m[2] + c * w * side];
        const dark = 0x3f7468;
        const light = k > 3 ? 0xa3c394 : 0x7fae8a;
        s.tri([p0, p1, tip], [p0, p1, tip], [-n * side * 0.35, 0.93, c * side * 0.35], [dark, dark, light]);
      }
    }
  }
  return s;
}

function sedge(): PlantShape {
  const s = new PlantShape();
  for (let k = 0; k < 11; k++) {
    const a = k * 2.4;
    const lean = 0.1 + 0.13 * ((k * 0.37) % 1);
    const h = 0.2 + 0.2 * ((k * 0.61) % 1);
    const c = Math.cos(a);
    const n = Math.sin(a);
    const w = 0.022;
    const blade: Vec3[] = [
      [c * 0.05 - n * w, 0, n * 0.05 + c * w],
      [c * 0.05 + n * w, 0, n * 0.05 - c * w],
      [c * lean, h, n * lean],
    ];
    s.tri(blade, blade, [0, 1, 0], [0x4f7a70, 0x4f7a70, k % 4 === 0 ? 0xd0a870 : 0xa4c49c]);
  }
  return s;
}

function plantMaterial(name: string, blooms: boolean): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: { ...stateUniforms(), uMoonDir: { value: MOON_DIR } },
    vertexShader: /* glsl */ `
      attribute vec3 aShut;
      attribute float aGlow;
      attribute vec4 iPlace;
      uniform vec4 uPushers[12];
      uniform int uPusherCount;
      ${forestStateGLSL}
      varying vec3 vCol;
      varying vec3 vNrm;
      varying vec3 vWPos;
      varying float vHeal;
      varying float vGlow;
      void main() {
        int idx = forestNearest(iPlace.xy);
        float heal = forestBloom(iPlace.xy, idx);
        float late = fract(iPlace.w * 3.7) * 0.35;
        float open = ${blooms ? 'smoothstep(0.3 + late, 0.62 + late, heal)' : '1.0'};
        open = open + sin(open * 3.14159) * 0.16;
        vec3 q = mix(aShut, position, open) * iPlace.z;
        ${blooms ? 'q.y *= 0.62 + 0.38 * open;' : ''}
        float c = cos(iPlace.w);
        float s = sin(iPlace.w);
        vec3 p = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z);
        float high = q.y * q.y * 2.2;
        float t = uClock[idx];
        p.x += (sin(t * 1.1 + iPlace.x * 0.7 + iPlace.y * 0.5) * 0.12 + sin(t * 2.3 + iPlace.w) * 0.03) * high;
        p.z += cos(t * 0.9 + iPlace.y * 0.8) * 0.07 * high;
        p.xz += iPlace.xy;
        for (int k = 0; k < 12; k++) {
          if (k >= uPusherCount) break;
          vec2 away = iPlace.xy - uPushers[k].xy;
          float d = length(away);
          float push = 1.0 - smoothstep(uPushers[k].z * 0.4, uPushers[k].z + 0.5, d);
          p.xz += away / max(d, 0.05) * push * q.y * 0.9;
          p.y -= push * q.y * 0.55;
        }
        vCol = color;
        vNrm = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
        vWPos = p;
        vHeal = heal;
        vGlow = aGlow * open;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoonDir;
      varying vec3 vCol;
      varying vec3 vNrm;
      varying vec3 vWPos;
      varying float vHeal;
      varying float vGlow;
      ${forestStateGLSL}
      void main() {
        float lit = 0.66 + 0.4 * clamp(dot(normalize(vNrm), uMoonDir), 0.0, 1.0);
        vec3 c = forestTint(vCol, vHeal) * lit;
        c *= 0.72 + 0.28 * smoothstep(0.0, 0.2, vWPos.y);
        c = forestNight(c);
        c += vCol * vGlow * max(vHeal, 0.8 * uNight) * (1.0 + 3.0 * uNight) * (0.16 + 0.05 * sin(uTime * 1.3 + vWPos.x * 2.0));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => `forest_plant_${name}`;
  return mat;
}

/** Spots at the rim, gathered in patches; the inner 60% stays free. */
function patches(
  seed: number,
  perIslet: (radius: number) => number,
  members: (rnd: () => number) => number,
  spread: number,
  inner: number,
  scale: readonly [number, number],
  room: number
): { islet: number; spots: number[] }[] {
  const rnd = mulberry32(seed);
  return FOREST_ISLET_DEFS.map((d) => {
    const spots: number[] = [];
    const n = perIslet(d.radius);
    for (let k = 0; k < n; k++) {
      const a = ((k + rnd() * 0.8) / n) * Math.PI * 2;
      const r = boundaryRadius(d.index, a) * (inner + (0.96 - inner) * rnd());
      const cx = d.x + Math.cos(a) * r;
      const cz = d.z + Math.sin(a) * r;
      const count = members(rnd);
      for (let m = 0; m < count; m++) {
        const b = m * 2.39996 + k;
        const q = spread * Math.sqrt((m + 0.4) / count) * (0.85 + 0.3 * rnd());
        const x = cx + Math.cos(b) * q * 1.35;
        const z = cz + Math.sin(b) * q;
        const at = Math.hypot(x - d.x, z - d.z) / boundaryRadius(d.index, Math.atan2(z - d.z, x - d.x));
        if (at > 0.965 || at < 0.62 || !freeGround(d.index, x, z, room)) continue;
        spots.push(x, z, scale[0] + (scale[1] - scale[0]) * rnd(), rnd() * Math.PI * 2);
      }
    }
    return { islet: d.index, spots };
  });
}

export function addMushrooms(p: Painted, quality: 'high' | 'low'): void {
  const rnd = mulberry32(2718);
  const hexes = [0xe6d8cc, 0xd8c8e0, 0xefe4d2, 0xcf8a72];
  const rings = patches(
    1618,
    (r) => Math.round(r * (quality === 'high' ? 0.62 : 0.4)),
    (q) => 3 + Math.floor(q() * 4),
    0.5,
    0.74,
    [0.75, 1.5],
    0.15
  );
  for (const { islet, spots } of rings) {
    for (let k = 0; k < spots.length; k += 4) {
      const s = spots[k + 2]! * (k % 12 === 0 ? 1.35 : 0.85);
      mushroom(
        p.sculpts[islet]!,
        spots[k]!,
        -0.02,
        spots[k + 1]!,
        0.2 * s,
        0.15 * s,
        hexes[Math.floor(rnd() * hexes.length)]!
      );
      if (k % 12 === 0) p.glows.push({ x: spots[k]!, y: 0.3, z: spots[k + 1]!, r: 0.95, hex: 0xc8dcff, strength: 0.3 });
    }
  }
}

export function createForestPlants(quality: 'high' | 'low'): ForestPlantsView {
  const root = new THREE.Group();
  root.name = 'forest_plants';
  const high = quality === 'high';
  const flowers = patches(
    909,
    (r) => Math.round(r * 0.62),
    (rnd) => (high ? 15 + Math.floor(rnd() * 26) : 9 + Math.floor(rnd() * 12)),
    1.35,
    0.78,
    [0.8, 1.3],
    0.2
  );
  // the pond and the start's snow keep their own banks
  const pond = FOREST_LANDMARKS.pond;
  for (let k = 0; k < (high ? 34 : 16); k++) {
    const a = -0.5 + 0.9 * Math.floor(k / 8) + 0.55 * Math.sin(k * 5.1);
    const r = pond.r + 0.75 + 0.45 * (1 + Math.sin(k * 7.7));
    flowers[3]!.spots.push(pond.x + Math.cos(a) * r, pond.z + Math.sin(a) * r, 0.8 + (k % 7) * 0.07, k);
  }
  const ferns = patches(
    4711,
    (r) => Math.round(r * (high ? 1.0 : 0.6)),
    (rnd) => 1 + Math.floor(rnd() * 3),
    0.85,
    0.8,
    [0.85, 1.6],
    0.3
  );
  const tufts = patches(
    3301,
    (r) => Math.round(r * (high ? 2.4 : 1.2)),
    (rnd) => 3 + Math.floor(rnd() * 5),
    0.8,
    0.68,
    [0.7, 1.25],
    0.1
  );
  let flowerCount = 0;
  for (const [name, shape, sets, blooms] of [
    ['moonflower', moonflower(), flowers, true],
    ['fern', fern(), ferns, false],
    ['sedge', sedge(), tufts, false],
  ] as const) {
    const material = plantMaterial(name, blooms);
    for (const { islet, spots } of sets) {
      if (blooms) flowerCount += spots.length / 4;
      const def = FOREST_ISLET_DEFS[islet]!;
      const geo = shape.build(spots);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(def.x, 0.4, def.z), def.radius + 1);
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `forest_${name}s_${islet}`;
      root.add(mesh);
    }
  }
  return {
    root,
    flowerCount,
    setPushers(list): void {
      const n = Math.min(12, list.length);
      for (let k = 0; k < n; k++) {
        const p = list[k]!;
        FOREST_UNIFORMS.uPushers.value[k]!.set(p.x, p.z, Math.max(0.15, p.r), 1);
      }
      FOREST_UNIFORMS.uPusherCount.value = n;
    },
  };
}
