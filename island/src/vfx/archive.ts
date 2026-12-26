import * as THREE from 'three';
import type { Element } from '../core/contracts.ts';
import { SCREEN_DOOR_GLSL } from '../creatures/material.ts';
import { GLYPH_STROKES } from '../ui/glyphs.ts';
import { NOISE_TEXTURE_UNIFORM } from '../world/noiseTexture.ts';
import { FramePool, HASH, NOISE, OUTPUT, flatQuad, uprightQuad } from './forest.ts';

/**
 * Pools for the Sunken Archive and its kits: letters, pages, folded paper, signs on the floor, waves, brush strokes
 * and pop-up figures. The instanced ones are filled anew every frame, see `FramePool`.
 */

type P2 = readonly [number, number];
type Uniforms = Record<string, THREE.IUniform>;

export const LETTERS: readonly Element[] = ['fire', 'water', 'wind', 'light', 'earth'];
export const LETTER: Record<Element, number> = { fire: 0, water: 1, wind: 2, light: 3, earth: 4 };

/** Glowing ink of the five elements, linear. */
export const INK_LIGHT: Record<Element, readonly [number, number, number]> = {
  fire: [1.0, 0.27, 0.035],
  water: [0.05, 0.46, 1.0],
  wind: [0.2, 0.95, 0.72],
  light: [1.0, 0.68, 0.1],
  earth: [0.3, 0.86, 0.12],
};

// ---------------------------------------------------------------- the five letters

/** Half the width of a cell of the atlas, in units of a letter. */
const CELL_HALF = 1.35;
const CELL = 96;
const RANGE = 0.4;

/** The page on the HUD is drawn in a box of 40; half of its pen is 2.1 there. */
const SPAN = 17;
const PEN = 2.1 / SPAN;

/** The drawings of the HUD as lines of points, one list for every time the pen comes down. */
export function glyphLines(paths: readonly string[]): P2[][] {
  const lines: P2[][] = [];
  let line: P2[] = [];
  let x = 0;
  let y = 0;
  let bendX = 0;
  let bendY = 0;
  const to = (nx: number, ny: number): void => {
    line.push([nx, ny]);
    x = nx;
    y = ny;
  };
  const curve = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): void => {
    const [ox, oy] = [x, y];
    for (let k = 1; k <= 14; k++) {
      const u = k / 14;
      const w = 1 - u;
      const [p, q, r, s] = [w * w * w, 3 * w * w * u, 3 * w * u * u, u * u * u];
      to(p * ox + q * ax + r * bx + s * cx, p * oy + q * ay + r * by + s * cy);
    }
  };
  const quadratic = (dx: number, dy: number): void => {
    const [cx, cy] = [x + dx, y + dy];
    curve(
      x + (2 / 3) * (bendX - x),
      y + (2 / 3) * (bendY - y),
      cx + (2 / 3) * (bendX - cx),
      cy + (2 / 3) * (bendY - cy),
      cx,
      cy
    );
  };
  /** Part of a circle: `large` and `sweep` as in the path of an SVG. */
  const arc = (r: number, large: number, sweep: number, dx: number, dy: number): void => {
    const half = Math.hypot(dx, dy) / 2;
    const side = (large === sweep ? -1 : 1) * (Math.sqrt(Math.max(0, r * r - half * half)) / (2 * half));
    const [cx, cy] = [x + dx / 2 - side * dy, y + dy / 2 + side * dx];
    const from = Math.atan2(y - cy, x - cx);
    let turn = Math.atan2(y + dy - cy, x + dx - cx) - from;
    if (sweep && turn < 0) turn += Math.PI * 2;
    if (!sweep && turn > 0) turn -= Math.PI * 2;
    for (let k = 1; k <= 40; k++) {
      const a = from + (turn * k) / 40;
      to(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };
  for (const path of paths) {
    for (const [, op, rest] of path.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
      const n = (rest!.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
      if (op === 'M') {
        lines.push((line = []));
        to(n[0]!, n[1]!);
      } else if (op === 'L') to(n[0]!, n[1]!);
      else if (op === 'l') to(x + n[0]!, y + n[1]!);
      else if (op === 'H') to(n[0]!, y);
      else if (op === 'h') to(x + n[0]!, y);
      else if (op === 'V') to(x, n[0]!);
      else if (op === 'v') to(x, y + n[0]!);
      else if (op === 'C')
        for (let i = 0; i < n.length; i += 6) curve(n[i]!, n[i + 1]!, n[i + 2]!, n[i + 3]!, n[i + 4]!, n[i + 5]!);
      else if (op === 'q') {
        bendX = x + n[0]!;
        bendY = y + n[1]!;
        quadratic(n[2]!, n[3]!);
      } else if (op === 't') {
        bendX = 2 * x - bendX;
        bendY = 2 * y - bendY;
        quadratic(n[0]!, n[1]!);
      } else if (op === 'a') arc(n[0]!, n[3]!, n[4]!, n[5]!, n[6]!);
      else throw new Error(`glyph path: ${op}`);
    }
  }
  return lines.map((l) => l.map((p): P2 => [(p[0] - 20) / SPAN, (20 - p[1]) / SPAN]));
}

/** Dots so close that they make a line, and how far along the whole letter each lies. */
function penLine(word: Element): [x: number, y: number, t: number][] {
  const out: [number, number, number][] = [];
  let gone = 0;
  for (const line of glyphLines(GLYPH_STROKES[word])) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1]!;
      const [bx, by] = line[i]!;
      const span = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(span / 0.04));
      for (let k = i > 1 ? 1 : 0; k <= steps; k++) {
        const u = k / steps;
        out.push([ax + (bx - ax) * u, ay + (by - ay) * u, gone + span * u]);
      }
      gone += span;
    }
  }
  for (const d of out) d[2] /= gone;
  return out;
}

let atlasData: Uint8Array<ArrayBuffer> | null = null;

/** Red: distance to the ink. Green: how far along the pen had come there. */
function letterAtlas(): THREE.DataTexture {
  const w = CELL * LETTERS.length;
  if (!atlasData) {
    atlasData = new Uint8Array(new ArrayBuffer(w * CELL * 4));
    for (let l = 0; l < LETTERS.length; l++) {
      const dots = penLine(LETTERS[l]!);
      for (let y = 0; y < CELL; y++) {
        for (let x = 0; x < CELL; x++) {
          const px = ((x + 0.5) / CELL - 0.5) * 2 * CELL_HALF;
          const py = ((y + 0.5) / CELL - 0.5) * 2 * CELL_HALF;
          let best = Infinity;
          let t = 0;
          for (const d of dots) {
            const e = Math.hypot(px - d[0], py - d[1]) - PEN;
            if (e < best) {
              best = e;
              t = d[2];
            }
          }
          const o = (y * w + l * CELL + x) * 4;
          atlasData[o] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - best / (2 * RANGE))));
          atlasData[o + 1] = Math.round(255 * t);
          atlasData[o + 3] = 255;
        }
      }
    }
  }
  const tex = new THREE.DataTexture(atlasData, w, CELL, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const TURN_GLSL = /* glsl */ `
vec3 turnY(vec3 p, float a) { float c = cos(a); float s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
vec3 turnX(vec3 p, float a) { float c = cos(a); float s = sin(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
vec3 turnZ(vec3 p, float a) { float c = cos(a); float s = sin(a); return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }
`;

/** Light laid over a picture that is already encoded looks too strong where it is faint; this thins its rim. */
const SOFT_GLOW = /* glsl */ `
vec3 softGlow(vec3 c) { return c * c / (c + 0.22); }
`;

const LETTER_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
attribute vec4 i3;
varying vec2 vP;
varying vec4 vA;
varying vec4 vCol;
varying float vDrip;
${TURN_GLSL}
void main() {
  vP = position.xy * ${CELL_HALF.toFixed(2)};
  // Room below for what runs off.
  if (i3.w > 0.0 && position.y < 0.0) vP.y -= 1.2 * i3.w;
  vA = i1;
  vCol = i2;
  vDrip = i3.w;
  vec2 q = vP * i0.w;
  if (i3.x < 0.5) {
    vec4 mv = viewMatrix * vec4(i0.xyz, 1.0);
    float c = cos(i3.y);
    float s = sin(i3.y);
    mv.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    mv.xyz *= 1.0 - i3.z / max(1.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  } else {
    vec3 wp = i0.xyz + turnY(turnX(vec3(q, 0.0), i3.z), i3.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
}
`;

const LETTER_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform float uTime;
varying vec2 vP;
varying vec4 vA; // letter, written 0..1, burnt 0..1, alpha
varying vec4 vCol; // rgb, struck out 0..1
varying float vDrip;
${NOISE}
${SOFT_GLOW}
void main() {
  vec2 p = vP;
  if (vDrip > 0.0) {
    float run = fxNoise(vec2(p.x * 3.4 + vA.x * 5.0, 3.7));
    p.y += vDrip * (0.15 + 1.25 * run * run) * (1.0 - smoothstep(-0.6, 1.1, p.y));
  }
  vec2 cell = clamp(p / ${(CELL_HALF * 2).toFixed(2)} + 0.5, 0.006, 0.994);
  vec4 t = texture2D(uAtlas, vec2((cell.x + floor(vA.x + 0.5)) / ${LETTERS.length.toFixed(1)}, cell.y));
  float aa = clamp(length(vec2(dFdx(vP.x), dFdy(vP.y))) * 0.75, 0.004, 0.25);
  float d = (0.5 - t.r) * ${(2 * RANGE).toFixed(2)} - aa * 0.35;
  float pen = vA.y * 1.04 - t.g;
  float drawn = smoothstep(0.0, 0.03, pen);
  float wet = (1.0 - smoothstep(0.0, 0.28, pen)) * drawn * step(vA.y, 0.999);
  float body = (1.0 - smoothstep(-aa, aa, d)) * drawn;
  float dark = (1.0 - smoothstep(0.085 - aa, 0.085 + aa, d)) * drawn;
  float glow = exp(-max(d, 0.0) * 8.0) * drawn;
  float heart = 1.0 - smoothstep(-0.085, -0.01, d);
  vec3 col = mix(vCol.rgb * 0.95, vCol.rgb * 1.3 + 0.16, heart * 0.55);
  col += wet * vec3(1.0, 0.95, 0.85);
  glow *= smoothstep(0.0, 0.4, 1.35 - max(abs(vP.x), abs(vP.y))) * (1.0 - dark * 0.85);
  vec3 add = vCol.rgb * glow * (0.34 + wet);
  if (vA.z > 0.0) {
    float n = fxFbm(p * 1.9 + vA.x * 3.1) * 0.75 + 0.25 * (0.5 - 0.35 * p.y);
    float eat = vA.z * 1.15 - n;
    float left = 1.0 - smoothstep(-0.015, 0.015, eat);
    float ember = smoothstep(-0.17, -0.01, eat);
    col = mix(col, vec3(1.9, 0.75, 0.12), ember);
    body *= left;
    dark *= left;
    add *= left;
  }
  float ink = 0.0;
  if (vCol.a > 0.0) {
    float along = (vP.x * 0.94 + vP.y * 0.34) / 1.3;
    float off = vP.y * 0.94 - vP.x * 0.34 + 0.09 * sin(along * 3.2);
    float w = 0.17 * (1.0 - 0.55 * abs(along)) * (0.75 + 0.5 * fxNoise(vec2(along * 7.0, off * 9.0)));
    ink = (1.0 - smoothstep(w - aa, w + aa, abs(off))) * step(abs(along), 1.0);
    ink *= 1.0 - smoothstep(vCol.a * 2.1 - 1.05 - 0.02, vCol.a * 2.1 - 1.05, along);
    float rim = 1.0 - smoothstep(0.0, 0.1, abs(abs(off) - w));
    add += vec3(0.3, 0.85, 1.0) * rim * ink * 0.5;
  }
  float a = max(body, dark * 0.86);
  vec3 rgb = col * body + vec3(0.008, 0.014, 0.05) * max(0.0, a - body) + add;
  rgb = mix(rgb, vec3(0.012, 0.03, 0.085), ink) + add * ink;
  a = max(a, ink);
  rgb = mix(softGlow(rgb), rgb, a);
  float seen = vA.w;
  if (max(a, max(rgb.r, max(rgb.g, rgb.b))) * seen < 0.004) discard;
  gl_FragColor = vec4(rgb, a);
  ${OUTPUT}
  gl_FragColor *= seen;
}
`;

const OVER_AND_ADD = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

/** The five letters in glowing ink, turned to the camera or lying in a plane. */
export class LetterField extends FramePool {
  private readonly atlas: THREE.DataTexture;

  constructor(capacity: number, time: THREE.IUniform<number>) {
    const atlas = letterAtlas();
    const material = new THREE.ShaderMaterial({
      uniforms: { uAtlas: { value: atlas }, uTime: time, uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: LETTER_VERT,
      fragmentShader: LETTER_FRAG,
      ...OVER_AND_ADD,
    });
    super(uprightQuad(), material, 4, capacity, 5.4);
    this.atlas = atlas;
    this.mesh.name = 'archive_letters';
  }

  private put(
    word: Element,
    x: number,
    y: number,
    z: number,
    size: number,
    written: number,
    burnt: number,
    alpha: number,
    struck: number,
    bright: number,
    drip: number,
    lies: number,
    a: number,
    b: number,
    c: readonly [number, number, number] = INK_LIGHT[word]
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004 || size <= 0.005) return;
    this.set(0, x, y, z, size);
    this.set(1, LETTER[word], written, burnt, alpha);
    this.set(2, c[0] * bright, c[1] * bright, c[2] * bright, struck);
    this.set(3, lies, a, b, drip);
    this.count++;
  }

  /** `near` pulls it that many metres towards the eye, so that no head cuts it in half. */
  add(
    word: Element,
    x: number,
    y: number,
    z: number,
    size: number,
    written: number,
    alpha: number,
    tilt = 0,
    near = 0.3,
    burnt = 0,
    struck = 0,
    drip = 0,
    bright = 1,
    color?: readonly [number, number, number]
  ): void {
    this.put(word, x, y, z, size, written, burnt, alpha, struck, bright, drip, 0, tilt, near, color);
  }

  /** On a surface that faces `yaw` and leans back by `pitch`: -PI / 2 lies on the floor. */
  addOn(
    word: Element,
    x: number,
    y: number,
    z: number,
    size: number,
    written: number,
    alpha: number,
    yaw: number,
    pitch: number,
    burnt = 0,
    bright = 1
  ): void {
    this.put(word, x, y, z, size, written, burnt, alpha, 0, bright, 0, 1, yaw, pitch);
  }

  override dispose(): void {
    super.dispose();
    this.atlas.dispose();
  }
}

// ---------------------------------------------------------------- pages

function sheetGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const pos: number[] = [];
  const idx: number[] = [];
  const nx = 5;
  const ny = 2;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pos.push(i / nx - 0.5, j / ny - 0.5, 0);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

const SHEET_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
attribute vec4 i3;
varying vec2 vUvw;
varying vec3 vN;
varying vec4 vA;
varying vec4 vCol;
${TURN_GLSL}
void main() {
  vUvw = position.xy + 0.5;
  vA = i2;
  vCol = i3;
  float hinge = step(5.0, i2.x);
  float curl = i2.x - hinge * 10.0;
  float x = position.x + 0.5 * hinge;
  // The page is a piece of a cylinder: it bends without growing.
  float a = x * curl;
  vec3 p = abs(curl) > 0.01 ? vec3(sin(a) / curl, position.y * 1.35, (1.0 - cos(a)) / curl) : vec3(x, position.y * 1.35, 0.0);
  vec3 n = vec3(-sin(a), 0.0, cos(a));
  p = turnY(turnX(turnZ(turnY(p, i1.w), i1.z), i1.y), i1.x);
  vN = turnY(turnX(turnZ(turnY(n, i1.w), i1.z), i1.y), i1.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(i0.xyz + p * i0.w, 1.0);
}
`;

const SHEET_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUvw;
varying vec3 vN;
varying vec4 vA; // curl, burnt, alpha, seed
varying vec4 vCol; // rgb of its light, how much of it
${NOISE}
${HASH}
void main() {
  if (vA.z < 0.99 && cellHash(ivec2(gl_FragCoord.xy)) > vA.z) discard;
  vec2 uv = vUvw;
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  float l = dot(n, normalize(vec3(-0.46, 0.74, 0.49)));
  float toon = 0.62 + 0.2 * smoothstep(-0.15, 0.05, l) + 0.26 * smoothstep(0.4, 0.6, l);
  vec3 col = vec3(0.86, 0.75, 0.53) * toon;
  vec2 g = vec2(uv.x * 13.0, uv.y * 11.0);
  float row = floor(g.y);
  float inside = step(0.12, uv.x) * step(uv.x, 0.88) * step(0.1, uv.y) * step(uv.y, 0.9);
  float word = step(0.24, fxNoise(vec2(g.x * 0.9 + vA.w * 31.0, row * 3.7)));
  float text = inside * word * smoothstep(0.24, 0.32, fract(g.y)) * (1.0 - smoothstep(0.62, 0.7, fract(g.y)));
  col = mix(col, vec3(0.1, 0.1, 0.17), text * 0.62);
  float rim = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  col *= 0.82 + 0.18 * smoothstep(0.0, 0.05, rim);
  col = mix(col, vCol.rgb * (1.25 - 0.75 * text), min(1.0, vCol.a) * 0.72);
  col += vCol.rgb * vCol.a * 0.35;
  if (vA.y > 0.0) {
    float eat = vA.y * 1.3 - (fxFbm(uv * 3.1 + vA.w * 17.0) * 0.72 + rim * 1.1);
    if (eat > 0.0) discard;
    float hot = smoothstep(-0.16, 0.0, eat);
    col = mix(col, vec3(0.05, 0.02, 0.015), smoothstep(-0.34, -0.14, eat) * 0.85);
    col = mix(col, vec3(2.3, 0.72, 0.08), hot);
  }
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
}
`;

/** Loose pages of a book: they bend, glow and burn. */
export class SheetField extends FramePool {
  constructor(capacity: number) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: SHEET_VERT,
      fragmentShader: SHEET_FRAG,
      side: THREE.DoubleSide,
    });
    super(sheetGeometry(), material, 4, capacity, 0);
    this.mesh.name = 'archive_sheets';
  }

  /** `size` is the width. `fold` turns it around its upright middle, or around its left edge with `hinged`. */
  add(
    x: number,
    y: number,
    z: number,
    size: number,
    yaw: number,
    pitch: number,
    roll: number,
    fold: number,
    curl: number,
    seed: number,
    alpha = 1,
    burnt = 0,
    light: readonly [number, number, number] = NO_LIGHT,
    glow = 0,
    hinged = false
  ): void {
    if (this.count >= this.capacity || alpha <= 0.01 || size <= 0.01) return;
    this.set(0, x, y, z, size);
    this.set(1, yaw, pitch, roll, fold);
    this.set(2, curl + (hinged ? 10 : 0), burnt, alpha, seed);
    this.set(3, light[0], light[1], light[2], glow);
    this.count++;
  }
}

const NO_LIGHT = [0, 0, 0] as const;

// ---------------------------------------------------------------- solid things

const SOLID_VERT = /* glsl */ `
attribute vec3 color;
attribute float aGlow;
attribute float aFlap;
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
attribute vec4 i3;
varying vec3 vN;
varying vec3 vWorld;
varying vec3 vColor;
varying float vGlow;
varying vec3 vLight;
varying float vSeen;
${TURN_GLSL}
void main() {
  vec3 p = position * i3.xyz;
  vec3 n = normal;
  float f = aFlap * i1.w * sign(position.x);
  p = turnZ(p, f);
  n = turnZ(n, f);
  p = turnY(turnX(turnZ(p, i1.z), i1.y), i1.x);
  vN = turnY(turnX(turnZ(n, i1.z), i1.y), i1.x);
  vec4 wp = vec4(i0.xyz + p * i0.w, 1.0);
  vWorld = wp.xyz;
  vColor = color;
  vGlow = aGlow;
  vLight = i2.rgb;
  vSeen = i2.a;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SOLID_FRAG = /* glsl */ `
precision highp float;
varying vec3 vN;
varying vec3 vWorld;
varying vec3 vColor;
varying float vGlow;
varying vec3 vLight;
varying float vSeen;
${HASH}
void main() {
  if (vSeen < 0.99 && cellHash(ivec2(gl_FragCoord.xy)) > vSeen) discard;
  vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndl = max(dot(N, normalize(vec3(-0.45, 0.78, 0.52))), 0.0);
  float toon = 0.44 + 0.34 * smoothstep(0.02, 0.2, ndl) + 0.3 * smoothstep(0.38, 0.62, ndl);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.6);
  float shine = smoothstep(0.86, 0.95, dot(N, normalize(vec3(-0.2, 0.86, 0.75))));
  vec3 col = vColor * (toon + rim * 0.3 + shine * 0.35);
  col = mix(col, vLight, vGlow * min(1.0, max(vLight.r, max(vLight.g, vLight.b))) * 0.85) + vLight * vGlow * 0.3;
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
}
`;

/** Many copies of one painted shape. Vertices with `aFlap` swing about the long axis like wings. */
export class SolidField extends FramePool {
  constructor(name: string, geometry: THREE.BufferGeometry, capacity: number) {
    if (!geometry.getAttribute('aFlap')) {
      const n = geometry.getAttribute('position').count;
      geometry.setAttribute('aFlap', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    }
    const material = new THREE.ShaderMaterial({
      vertexShader: SOLID_VERT,
      fragmentShader: SOLID_FRAG,
      side: THREE.DoubleSide,
    });
    super(geometry, material, 4, capacity, 0);
    this.mesh.name = name;
  }

  add(
    x: number,
    y: number,
    z: number,
    size: number,
    yaw: number,
    pitch = 0,
    roll = 0,
    flap = 0,
    r = 0,
    g = 0,
    b = 0,
    seen = 1,
    sx = 1,
    sy = 1,
    sz = 1
  ): void {
    if (this.count >= this.capacity || seen <= 0.01 || size <= 0.005) return;
    this.set(0, x, y, z, size);
    this.set(1, yaw, pitch, roll, flap);
    this.set(2, r, g, b, seen);
    this.set(3, sx, sy, sz, 0);
    this.count++;
  }
}

// ---------------------------------------------------------------- signs on the floor

export const FLOOR = {
  /** Glossy puddle of ink; `p` 1 = whole, 0 = shrunk away. */
  ink: 0,
  /** Open book of light; `p` how far it has flashed open. */
  book: 1,
  /** Rune of the Ward Stone; `p` time left. */
  ward: 2,
  /** Round plate with a socket for a letter; `p` how far somebody has stood on it, `q` lit. */
  plate: 3,
  /** Ring of light that runs outwards; `p` where it is. */
  ring: 4,
  /** Strip of ink along z with a hot edge; `p` time left. */
  beam: 5,
  /** Dotted line along z; `p` how much of it is there. */
  dots: 6,
  /** Clean white paper that flares and goes. */
  flash: 7,
  light: 8,
  /** Roots of green ink; `p` how far they have grown. */
  vines: 9,
  ripple: 10,
  /** Lines of wind that turn around the middle. */
  swirl: 11,
  /** Dark ink in the round with a hot edge, for a place the Reader strikes; its colour is that of his word. */
  blot: 12,
  /** The ring of his wind; `p` where it is. */
  gale: 13,
  /** The hot foot of his wave: a line across, with the danger behind it. */
  foot: 14,
  shadow: 15,
} as const;

/** Distance to the wall of the hall that `uHall` describes: x, z, half its width, 0 round or 1 eight-sided. */
export const HALL_GLSL = /* glsl */ `
float hallEdge(vec2 w, vec4 hall) {
  vec2 q = abs(w - hall.xy);
  float eight = max(max(q.x, q.y), (q.x + q.y) * 0.70710678);
  return mix(length(q), eight, hall.w) - hall.z;
}
`;

const FLOOR_VERT = /* glsl */ `
attribute vec4 i0;
attribute vec4 i1;
attribute vec4 i2;
attribute vec4 i3;
varying vec2 vP;
varying vec2 vM;
varying vec2 vWorld;
varying vec2 vHalf;
varying vec4 vA;
varying vec4 vCol;
void main() {
  vHalf = vec2(i0.w, i1.x);
  vM = position.xz * (vHalf + 0.6);
  vP = vM / vHalf;
  vA = vec4(i1.z, i1.w, i2.x, i2.y);
  vCol = vec4(i3.rgb, i2.z);
  float c = cos(i1.y);
  float s = sin(i1.y);
  vec3 wp = vec3(i0.x + vM.x * c + vM.y * s, i0.y, i0.z - vM.x * s + vM.y * c);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FLOOR_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec4 uHall;
varying vec2 vP;
varying vec2 vM;
varying vec2 vWorld;
varying vec2 vHalf;
varying vec4 vA; // mode, alpha, p, seed
varying vec4 vCol; // rgb, q
${NOISE}
${HASH}
${HALL_GLSL}
${SOFT_GLOW}
const vec3 DEEP = vec3(0.006, 0.012, 0.045);
const vec3 TEAL = vec3(0.008, 0.085, 0.1);
const vec3 HOT = vec3(1.55, 0.05, 0.24);
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float rune(vec2 p, int id) {
  float h1 = cellHash(ivec2(id, 3));
  float h2 = cellHash(ivec2(id, 11));
  float h3 = cellHash(ivec2(id, 23));
  float d = seg(p, vec2(0.0, -0.8), vec2(0.0, 0.8));
  vec2 a = vec2(0.0, h1 * 1.4 - 0.7);
  d = min(d, seg(p, a, vec2(h2 > 0.5 ? 0.55 : -0.55, a.y + 0.5)));
  d = min(d, h3 > 0.5 ? abs(length(p - vec2(0.0, 0.35)) - 0.3) : seg(p, vec2(-0.45, -0.35), vec2(0.45, -0.1)));
  return d;
}
/** Runes in a circle of radius rr, each hh metres high. */
float runeRing(float ang, float r, float rr, float hh, float cells, float turn) {
  float ca = (ang + turn) / 6.28318 * cells;
  int id = int(mod(floor(ca), cells));
  vec2 rp = vec2((fract(ca) - 0.5) * 6.28318 / cells * rr, r - rr) / hh;
  return 1.0 - smoothstep(0.14, 0.27, rune(rp, id));
}
/** The Reader's ink: dark, with the light of the word he read running in it. */
vec3 hisInk(float vein) {
  return mix(mix(vec3(0.01, 0.045, 0.075), vCol.rgb * 0.18, 0.4), mix(vec3(0.05, 0.4, 0.42), vCol.rgb * 1.15, 0.9), vein);
}
float line(float d, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(d)); }
/** Ink that lies wet on stone: dark in the middle, a soft edge and the light of the hall on it. */
vec3 gloss(vec2 w, float thick, vec3 body, vec3 sheen) {
  float a = fxFbm(w * 1.15 + uTime * 0.05);
  float b = fxFbm(w * 1.15 + vec2(0.09, 0.13) + uTime * 0.05);
  float slope = (a - b) * 7.0;
  float gleam = smoothstep(0.5, 0.85, slope) * smoothstep(0.25, 0.7, thick);
  return body * (0.8 + 0.9 * a) + sheen * gleam;
}
void main() {
  if (uHall.z > 0.0 && hallEdge(vWorld, uHall) > 0.0) discard;
  float mode = vA.x;
  float r = length(vM);
  float R = vHalf.x;
  float m = r - R;
  float aa = max(length(fwidth(vM)) * 0.7, 0.002);
  float ang = atan(vM.x, vM.y);
  vec3 col = vCol.rgb;
  vec3 add = vec3(0.0);
  float a = 0.0;
  if (mode < 0.5) {
    vec2 u = vM / max(r, 0.01);
    float lobes = fxNoise(u * 1.35 + vA.w * 23.0) * 0.6 + fxNoise(u * 3.1 + vA.w * 11.0) * 0.3;
    float size = R * (0.52 + 0.62 * lobes) * vA.z;
    float d = r - size;
    // A few drops that flew farther than the rest.
    for (int k = 0; k < 4; k++) {
      float h = cellHash(ivec2(int(vA.w * 997.0), k));
      float da = h * 6.28318;
      float dr = R * (0.82 + 0.2 * cellHash(ivec2(int(vA.w * 997.0), k + 9)));
      d = min(d, length(vM - vec2(sin(da), cos(da)) * dr) - R * 0.09 * (0.6 + h) * vA.z);
    }
    a = 1.0 - smoothstep(-0.13, 0.035, d);
    col = gloss(vWorld, clamp(-d * 2.2, 0.0, 1.0), vCol.rgb, vec3(0.3, 0.5, 0.85));
    col += vec3(0.07, 0.14, 0.34) * (1.0 - smoothstep(0.0, 0.1, abs(d + 0.13)));
    a *= 0.95;
  } else if (mode < 1.5) {
    vec2 q = vec2(abs(vP.x), vP.y);
    float open = vA.z;
    q.x /= max(0.05, open);
    // Two pages that dip towards the spine.
    float dip = 0.1 * exp(-q.x * 6.0) - 0.05 * sin(q.x * 3.14159);
    float d = max(q.x - 0.96, abs(q.y + dip) - 0.68);
    float page = 1.0 - smoothstep(-0.02, 0.02, d);
    float rows = (q.y + dip) * 9.0;
    float words = step(0.3, fxNoise(vec2(q.x * 12.0 + sign(vP.x) * 7.0, floor(rows) * 3.1)));
    float text = words * (1.0 - smoothstep(0.16, 0.26, abs(fract(rows) - 0.5))) * step(0.12, q.x) * step(q.x, 0.86) * step(abs(q.y + dip), 0.56);
    float spine = 1.0 - smoothstep(0.0, 0.05, q.x);
    float rim = 1.0 - smoothstep(0.0, 0.05, abs(d));
    float halo = exp(-max(d, 0.0) * 6.0) * (1.0 - page);
    a = page * 0.72;
    col = mix(vec3(0.92, 0.8, 0.56), vCol.rgb * 0.45, text * 0.9);
    col = mix(col, vec3(0.7, 0.45, 0.2), spine * 0.5);
    halo *= smoothstep(0.0, 0.3, 1.0 + 0.6 / vHalf.x - max(abs(vP.x), abs(vP.y)));
    add = vCol.rgb * (rim * 0.8 + halo * 0.55) + vec3(0.7, 0.62, 0.42) * page * vCol.a;
  } else if (mode < 2.5) {
    float left = step(fract(ang / 6.28318 + 0.5), vA.z);
    float edge = line(m + 0.05, 0.05, aa) * mix(0.3, 1.0, left);
    float edge2 = line(m + 0.68, 0.025, aa);
    float turn = uTime * 0.12;
    float ru = runeRing(ang, r, R - 0.34, 0.24, 14.0, turn);
    // Three nested triangles of a clay seal.
    float tri = 9.0;
    float a3 = mod(ang - turn * 2.0 + 1.0472, 2.0944) - 1.0472;
    tri = r * cos(a3) - R * 0.36;
    float a4 = mod(ang + turn * 2.0 + 1.0472 + 3.14159, 2.0944) - 1.0472;
    float tri2 = r * cos(a4) - R * 0.36;
    float seal = max(line(tri, 0.035, aa), line(tri2, 0.035, aa)) * step(r, R * 0.74);
    float core = line(r - R * 0.2, 0.03, aa);
    float bed = (1.0 - smoothstep(-0.02, 0.02, m)) * (0.05 + 0.1 * smoothstep(0.2, 1.0, r / R));
    float marks = max(max(edge, edge2 * 0.7), max(ru * 0.95, max(seal, core) * 0.8));
    a = max(bed, marks);
    col = vCol.rgb * mix(0.8, 0.62, marks);
    add = vCol.rgb * exp(-abs(m) * 6.0) * 0.18;
  } else if (mode < 3.5) {
    float disc = 1.0 - smoothstep(-aa, aa, m);
    float lit = vCol.a;
    vec3 brass = vec3(0.42, 0.24, 0.075) * (0.75 + 0.5 * fxNoise(vWorld * 2.0));
    vec3 stone = vec3(0.26, 0.25, 0.225) * (0.85 + 0.3 * fxFbm(vWorld * 1.7));
    float band = smoothstep(R - 0.17, R - 0.15, r) + line(r - R * 0.6, 0.022, aa) * 0.8;
    col = mix(stone, brass, min(1.0, band));
    float ru = runeRing(ang, r, R * 0.71, 0.1, 12.0, 0.0);
    col = mix(col, stone * 0.3, ru * (1.0 - lit));
    col *= 1.0 - 0.45 * smoothstep(R - 0.05, R, r);
    float fill = step(fract(ang / 6.28318 + 0.5), vA.z) * line(r - R + 0.09, 0.05, aa);
    float shine = max(fill, lit * max(ru, max(line(r - R + 0.09, 0.05, aa), exp(-r * 2.4) * 0.7)));
    col = mix(col, vCol.rgb * 1.3, min(1.0, shine));
    add = vCol.rgb * lit * exp(-max(m, 0.0) * 5.0) * 0.35;
    a = disc;
  } else if (mode < 4.5) {
    float d = r - vA.z * R;
    float w = 0.05 + 0.16 * (1.0 - vA.z);
    a = line(d, w, aa) + smoothstep(-1.4, 0.0, d) * step(d, 0.0) * 0.22;
    add = vCol.rgb * exp(-abs(d) * 3.5) * 0.45;
    col *= 1.2;
  } else if (mode < 5.5) {
    float side = abs(vM.x) - vHalf.x;
    float ends = abs(vM.y) - vHalf.y;
    float d = max(side, ends);
    float rag = 0.12 * fxNoise(vec2(vM.y * 1.3 - uTime * 2.0, vA.w * 9.0));
    float body = 1.0 - smoothstep(-0.12, 0.0, d + rag * 0.4);
    float flow = fxFbm(vec2(vM.x * 3.2, vM.y * 0.55 - uTime * 3.4) + vA.w * 7.0);
    col = hisInk(smoothstep(0.5, 0.7, flow));
    float edge = line(d + 0.05, 0.05, aa);
    col = mix(col, HOT, edge);
    a = max(body * 0.9, edge) * smoothstep(0.0, 0.12, vA.z);
    add = HOT * exp(-abs(d) * 7.0) * 0.22 * step(-0.1, d);
  } else if (mode < 6.5) {
    float y = vM.y + vHalf.y;
    float cell = fract(y / 0.5) - 0.5;
    float d = max(abs(vM.x) - vHalf.x, abs(cell) * 0.5 - 0.15);
    a = (1.0 - smoothstep(-aa, aa, d)) * step(y, vA.z * vHalf.y * 2.0) * step(0.0, y);
    float ink = (1.0 - smoothstep(0.03, 0.03 + aa * 2.0, d)) * step(y, vA.z * vHalf.y * 2.0) * step(0.0, y);
    col = mix(DEEP, vCol.rgb, a);
    a = max(a, ink * 0.7);
  } else if (mode < 7.5) {
    float d = max(abs(vP.x), abs(vP.y));
    float page = 1.0 - smoothstep(0.86, 1.0, d);
    float flare = pow(max(0.0, 1.0 - d * 0.8), 1.5);
    a = page * 0.66;
    col = vec3(1.0, 0.97, 0.88);
    add = vec3(1.0, 0.95, 0.8) * flare * 0.35;
  } else if (mode < 8.5) {
    float f = max(0.0, 1.0 - r / R);
    add = vCol.rgb * f * f * 0.62;
  } else if (mode < 9.5) {
    float front = vA.z * R;
    float w = 0.0;
    float hot = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float n = 7.0 + fk * 4.0;
      float bend = 0.55 * sin(r * (0.9 + fk * 0.35) + fk * 2.1 + vA.w * 6.0) + 0.22 * sin(r * 2.7 + fk * 4.0);
      float s = (ang + bend / max(0.6, r) * 1.4) / 6.28318 * n + fk * 0.33;
      float id = floor(s);
      float reach = front * (0.62 + 0.4 * cellHash(ivec2(int(mod(id, n)) + k * 31, int(vA.w * 91.0))));
      float side = (abs(fract(s) - 0.5)) * 6.28318 / n * r;
      float wide = (0.17 - 0.03 * fk) * clamp((reach - r) / (R * 0.45), 0.0, 1.0) * (0.3 + 0.7 * smoothstep(0.5, 2.6, r));
      float stem = (1.0 - smoothstep(wide - aa, wide + aa, side)) * step(r, reach);
      // Leaves to the left and the right of every stem.
      float beat = fract(r * 1.35 + fk * 0.4);
      float leaf = length(vec2((beat - 0.5) / 1.35, side - 0.2) * vec2(1.0, 1.7)) - 0.17;
      stem = max(stem, (1.0 - smoothstep(-aa, aa, leaf)) * step(r, reach - 0.5) * step(0.6, r));
      w = max(w, stem);
      hot = max(hot, stem * smoothstep(0.8, 0.0, reach - r));
    }
    a = w * 0.94;
    col = mix(vec3(0.012, 0.085, 0.035), vCol.rgb * 0.62, 0.25 + 0.75 * hot);
    float fade = vCol.a;
    a *= fade;
    add = vCol.rgb * hot * 0.5 * fade;
  } else if (mode < 10.5) {
    float w = 0.0;
    for (int k = 0; k < 2; k++) {
      float u = fract(vA.z + float(k) * 0.5);
      float d = r - R * (0.25 + 0.75 * u) + 0.03 * sin(ang * 5.0 + uTime * 3.0);
      w += line(d, 0.014 + 0.012 * (1.0 - u), aa) * (1.0 - u) * smoothstep(0.0, 0.2, u);
    }
    a = min(1.0, w) * 0.9;
  } else if (mode < 11.5) {
    float turn = ang * 5.0 / 6.28318 + log(max(r, 0.05)) * 0.85 + uTime * 1.5 + vA.w;
    float arm = fract(turn);
    float w = smoothstep(0.72, 0.96, arm) * (1.0 - smoothstep(0.96, 1.0, arm));
    w *= 0.4 + 0.6 * fxNoise(vec2(r * 3.0, floor(turn) + ang * 2.0));
    a = w * smoothstep(0.1, 0.5, r) * (1.0 - smoothstep(R * 0.72, R, r)) * 0.55;
    add = vCol.rgb * w * 0.1 * (1.0 - smoothstep(R * 0.5, R, r));
  } else if (mode < 12.5) {
    vec2 u = vM / max(r, 0.01);
    float rag = fxNoise(u * 2.2 + vA.w * 9.0) * 0.16;
    float d = r - R * vA.z * (0.84 + rag);
    a = (1.0 - smoothstep(-0.12, 0.02, d)) * 0.93;
    float crack = abs(fxFbm(vWorld * 1.5 + vA.w * 7.0 + uTime * 0.12) - 0.5);
    col = gloss(vWorld, 0.8, hisInk(0.0), vCol.rgb * 0.5);
    col = mix(col, hisInk(1.0) * 1.15, (1.0 - smoothstep(0.015, 0.075, crack)) * smoothstep(0.0, 0.25, -d));
    float edge = 1.0 - smoothstep(0.0, 0.09, abs(d + 0.08));
    col = mix(col, HOT, edge * vCol.a);
  } else if (mode < 13.5) {
    float d = r - vA.z * R;
    float curl = fract(ang * 5.0 / 6.28318 + d * 0.32 - uTime * 0.7);
    float swept = smoothstep(-3.2, -0.2, d) * step(d, 0.0);
    float streak = smoothstep(0.6, 0.95, curl) * (1.0 - smoothstep(0.95, 1.0, curl));
    float ink = (1.0 - smoothstep(0.18, 0.3, abs(d + 0.3 + 0.08 * sin(ang * 14.0 + uTime * 7.0))));
    float edge = line(d, 0.07, aa);
    a = max(max(ink * 0.92, swept * (0.3 + 0.55 * streak)), edge);
    col = hisInk(streak * 0.9);
    col = mix(col, HOT, edge);
    add = HOT * exp(-abs(d) * 6.0) * 0.25 * step(0.0, d);
  } else if (mode > 14.5) {
    float f = max(0.0, 1.0 - r / R);
    a = f * (2.0 - f) * 0.6;
    col = vec3(0.01, 0.015, 0.04);
  } else {
    // Its front is the far long side.
    float d = vHalf.y - vM.y;
    float inside = step(abs(vM.x), vHalf.x) * step(0.0, d);
    float edge = line(d - 0.06, 0.06, aa) * step(abs(vM.x), vHalf.x);
    float wash = exp(-d * 1.1) * inside;
    float n = fxFbm(vec2(vM.x * 0.8, vM.y * 1.6 + uTime * 1.2));
    a = max(wash * (0.45 + 0.6 * n), edge);
    col = mix(hisInk(smoothstep(0.45, 0.7, n) * 0.7), HOT, edge);
    add = HOT * edge * 0.3;
  }
  a = clamp(a, 0.0, 1.0);
  vec3 rgb = col * a + softGlow(add);
  if (max(a, max(rgb.r, max(rgb.g, rgb.b))) * vA.y < 0.004) discard;
  gl_FragColor = vec4(rgb, a);
  ${OUTPUT}
  gl_FragColor *= vA.y;
}
`;

/** Everything that lies flat on the floor, over ink and carpet and under every warning. */
export class FloorField extends FramePool {
  readonly hall: THREE.Vector4;

  /** Warnings have the order 1; several fields can share one `hall`. */
  constructor(capacity: number, time: THREE.IUniform<number>, order = 0.8, hall = new THREE.Vector4()) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uHall: { value: hall }, uNoiseTex: NOISE_TEXTURE_UNIFORM } as Uniforms,
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      ...OVER_AND_ADD,
    });
    super(flatQuad(), material, 4, capacity, order);
    this.hall = hall;
    this.mesh.name = 'archive_floor';
  }

  /** `halfZ` and `yaw` matter for strips and pages; their long way is +z turned by `yaw`. */
  add(
    mode: number,
    x: number,
    y: number,
    z: number,
    halfX: number,
    alpha: number,
    p: number,
    seed: number,
    r: number,
    g: number,
    b: number,
    q = 0,
    halfZ = halfX,
    yaw = 0
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004 || halfX <= 0.01) return;
    this.set(0, x, y, z, halfX);
    this.set(1, halfZ, yaw, mode, alpha);
    this.set(2, p, seed, q, 0);
    this.set(3, r, g, b, 0);
    this.count++;
  }
}

// ---------------------------------------------------------------- waves

/** Along the way it runs, and up: a wave that stands on its heel and throws its claws forward. */
const WAVE_PROFILE: readonly P2[] = [
  [-1.9, 0],
  [-1.45, 0.14],
  [-1.05, 0.36],
  [-0.72, 0.64],
  [-0.4, 0.88],
  [-0.05, 1.02],
  [0.32, 1.04],
  [0.62, 0.92],
  [0.8, 0.72],
  [0.8, 0.5],
];

function waveGeometry(segs: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const rows = WAVE_PROFILE.length;
  for (let i = 0; i <= segs; i++) {
    for (let k = 0; k < rows; k++) pos.push(i / segs, k / (rows - 1), 0);
  }
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < rows - 1; k++) {
      const a = i * rows + k;
      idx.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
    }
  }
  const prof: number[] = [];
  for (let i = 0; i <= segs; i++) for (const p of WAVE_PROFILE) prof.push(p[0], p[1]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aProfile', new THREE.Float32BufferAttribute(prof, 2));
  geo.setIndex(idx);
  return geo;
}

const WAVE_VERT = /* glsl */ `
attribute vec2 aProfile;
uniform vec4 uFrom; // x, z, way it runs, half its width; a width of 0 runs in a circle
uniform vec4 uShape; // how far the crest is, height, middle of the gap, width of the gap
uniform float uTime;
varying vec2 vAt;
varying vec2 vWorld;
varying float vUp;
varying float vS;
${NOISE}
void main() {
  float s;
  vec2 ahead;
  vec2 base;
  float R = uShape.x;
  if (uFrom.w < 0.01) {
    float a = position.x * 6.2831853;
    ahead = vec2(sin(a), cos(a));
    s = position.x * 44.0;
    base = uFrom.xy;
  } else {
    ahead = vec2(sin(uFrom.z), cos(uFrom.z));
    s = (position.x * 2.0 - 1.0) * uFrom.w;
    base = uFrom.xy + vec2(ahead.y, -ahead.x) * s;
  }
  float swell = uFrom.w < 0.01 ? 0.5 + 0.5 * sin(position.x * 6.2831853 * 7.0 + uTime * 2.0) : fxNoise(vec2(s * 0.42, uTime * 0.6));
  float h = uShape.y * (0.72 + 0.5 * swell);
  if (uShape.w > 0.0) h *= smoothstep(0.0, 1.1, abs(s - uShape.z) - uShape.w * 0.5) * 0.75 + 0.25;
  float along = R + (aProfile.x - 0.62) * h * 0.95;
  vec2 xz = base + ahead * max(0.05, along);
  vAt = vec2(s, position.y);
  vS = s;
  vWorld = base + ahead * R;
  vUp = aProfile.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, aProfile.y * h + 0.02, xz.y, 1.0);
}
`;

const WAVE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec4 uShape;
uniform vec4 uHall;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uFoam;
uniform float uAlpha;
varying vec2 vAt;
varying vec2 vWorld;
varying float vUp;
varying float vS;
${NOISE}
${HASH}
${HALL_GLSL}
void main() {
  if (uHall.z > 0.0 && hallEdge(vWorld, uHall) > -0.1) discard;
  if (uShape.w > 0.0 && abs(vS - uShape.z) < uShape.w * 0.5) discard;
  if (uAlpha < 0.99 && cellHash(ivec2(gl_FragCoord.xy)) > uAlpha) discard;
  float s = vAt.x;
  float v = vAt.y;
  // Claws of foam: every finger ends in a round tip of its own length.
  float f = s * 1.7 + 0.5 * sin(s * 0.9);
  float id = floor(f);
  float fx = fract(f) - 0.5;
  float len = 0.78 + 0.22 * cellHash(ivec2(int(id), 5)) + 0.03 * sin(uTime * 6.0 + id);
  float claw = v - len + fx * fx * 0.55;
  if (claw > 0.0) discard;
  float wob = 0.06 * sin(s * 1.3 + uTime * 1.6) + 0.05 * fxNoise(vec2(s * 0.8, v * 3.0));
  float band = fract(v * 6.0 + wob * 6.0 - uTime * 0.5);
  float stripe = smoothstep(0.5, 0.56, band) * (1.0 - smoothstep(0.86, 0.92, band));
  vec3 col = mix(uDeep, uMid, smoothstep(0.0, 0.75, v));
  col = mix(col, uMid * 1.45 + 0.03, stripe * 0.75);
  float foam = smoothstep(-0.17, -0.14, claw);
  float dots = step(0.62, fxNoise(vec2(s * 3.7, v * 13.0 - uTime * 1.4))) * smoothstep(0.52, 0.64, v);
  float web = smoothstep(0.62, 0.66, v + 0.09 * sin(f * 6.28318)) * step(0.5, fract(v * 14.0 + fx * 2.0));
  foam = max(foam, max(dots * 0.9, web * 0.55));
  col = mix(col, uFoam, foam);
  float outline = smoothstep(-0.035, -0.02, claw);
  col = mix(col, uDeep * 0.7, outline * 0.8);
  if (!gl_FrontFacing) col *= 0.62;
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
}
`;

/** One curling wave, in a circle around where it began or as a straight front with a gap in it. */
export class Wave {
  readonly mesh: THREE.Mesh;
  private readonly from = new THREE.Vector4();
  private readonly shape = new THREE.Vector4();
  private readonly alpha = { value: 1 };
  private readonly material: THREE.ShaderMaterial;

  constructor(
    segments: number,
    time: THREE.IUniform<number>,
    hall: THREE.Vector4,
    deep: number,
    mid: number,
    foam: number
  ) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: time,
        uNoiseTex: NOISE_TEXTURE_UNIFORM,
        uFrom: { value: this.from },
        uShape: { value: this.shape },
        uHall: { value: hall },
        uAlpha: this.alpha,
        uDeep: { value: new THREE.Color(deep) },
        uMid: { value: new THREE.Color(mid) },
        uFoam: { value: new THREE.Color(foam) },
      } as Uniforms,
      vertexShader: WAVE_VERT,
      fragmentShader: WAVE_FRAG,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(waveGeometry(segments), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'archive_wave';
  }

  hide(): void {
    this.mesh.visible = false;
  }

  circle(x: number, z: number, crest: number, height: number, alpha: number): void {
    this.show(x, z, 0, 0, crest, height, 0, 0, alpha);
  }

  show(
    x: number,
    z: number,
    dir: number,
    half: number,
    crest: number,
    height: number,
    gap: number,
    gapWidth: number,
    alpha: number
  ): void {
    this.mesh.visible = alpha > 0.01 && height > 0.02;
    this.from.set(x, z, dir, half);
    this.shape.set(crest, height, gap, gapWidth);
    this.alpha.value = alpha;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------- strokes of a brush

const STROKE_POINTS = 16;

const STROKE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec2 uPts[${STROKE_POINTS}];
uniform int uCount;
uniform vec4 uPen; // half width, drawn length, what is left of it, seed
uniform vec4 uLook; // rgb of the rim, 1 for a wet stroke of ink or 0 for a thin line of light
varying vec2 vWorld;
${NOISE}
void main() {
  float best = 1e3;
  float along = 0.0;
  float side = 0.0;
  float gone = 0.0;
  for (int i = 0; i < ${STROKE_POINTS - 1}; i++) {
    if (i >= uCount - 1) break;
    vec2 a = uPts[i];
    vec2 ba = uPts[i + 1] - a;
    float len = max(length(ba), 1e-3);
    vec2 u = ba / len;
    vec2 pa = vWorld - a;
    float t = clamp(dot(pa, u), 0.0, len);
    t = clamp(t, 0.0, max(0.0, uPen.y - gone));
    float d = length(pa - u * t);
    if (d < best && gone <= uPen.y) {
      best = d;
      along = gone + dot(pa, u);
      side = pa.x * u.y - pa.y * u.x;
    }
    gone += len;
  }
  if (uCount == 1) best = length(vWorld - uPts[0]);
  float wide = uPen.x;
  if (best > wide * 1.25) discard;
  vec3 col;
  float a;
  vec3 add = vec3(0.0);
  if (uLook.w > 0.5) {
    float hair = fxNoise(vec2(side * 5.5 + uPen.w * 7.0, along * 0.32)) * 0.65 + fxNoise(vec2(side * 13.0, along * 0.7 + 3.0)) * 0.35;
    float rag = fxNoise(vWorld * 1.9 + uPen.w) * 0.2 + fxNoise(vWorld * 5.0) * 0.07;
    float d = best - wide * (0.8 + rag) * mix(0.25, 1.0, uPen.z);
    a = 1.0 - smoothstep(-0.07, 0.03, d);
    // The brush runs dry towards its edges and leaves streaks.
    a *= 1.0 - smoothstep(0.62, 0.74, hair) * smoothstep(0.3, 0.95, best / wide) * 0.85;
    a *= smoothstep(0.0, 0.25, uPen.z);
    float gleam = smoothstep(0.1, 0.17, fxFbm(vWorld * 1.2 + uTime * 0.05) - fxFbm(vWorld * 1.2 + vec2(0.1, 0.14) + uTime * 0.05));
    col = mix(vec3(0.006, 0.02, 0.055), vec3(0.012, 0.075, 0.13), hair) + vec3(0.22, 0.5, 0.75) * gleam * 0.7;
    float rim = 1.0 - smoothstep(0.0, 0.07, abs(d + 0.06));
    col = mix(col, uLook.rgb, rim * 0.6);
    a *= 0.93;
  } else {
    float aa = max(length(fwidth(vWorld)) * 0.7, 0.002);
    float w = wide * (0.62 + 0.38 * sin(along * 1.5 + 0.7));
    a = 1.0 - smoothstep(w * 0.45 - aa, w * 0.45 + aa, best);
    float dark = 1.0 - smoothstep(w * 0.45 + 0.06 - aa, w * 0.45 + 0.06 + aa, best);
    float wet = smoothstep(uPen.y - 1.0, uPen.y, along);
    col = mix(vec3(0.006, 0.02, 0.06), uLook.rgb * (0.9 + wet), a);
    add = uLook.rgb * exp(-best * 7.0) * (0.25 + wet) * uPen.z;
    a = max(a, dark * 0.85) * uPen.z;
  }
  if (max(a, max(add.r, max(add.g, add.b))) < 0.004) discard;
  gl_FragColor = vec4(col * a + add, a);
  ${OUTPUT}
}
`;

const STROKE_VERT = /* glsl */ `
varying vec2 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/** One stroke on the floor through a handful of points: wet ink, or a thin line that is being drawn. */
export class BrushStroke {
  readonly mesh: THREE.Mesh;
  private readonly pts = Array.from({ length: STROKE_POINTS }, () => new THREE.Vector2());
  private readonly count = { value: 0 };
  private readonly pen = new THREE.Vector4();
  private readonly look = new THREE.Vector4();
  private readonly material: THREE.ShaderMaterial;

  constructor(geometry: THREE.BufferGeometry, time: THREE.IUniform<number>, order: number) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: time,
        uNoiseTex: NOISE_TEXTURE_UNIFORM,
        uPts: { value: this.pts },
        uCount: this.count,
        uPen: { value: this.pen },
        uLook: { value: this.look },
      } as Uniforms,
      vertexShader: STROKE_VERT,
      fragmentShader: STROKE_FRAG,
      ...OVER_AND_ADD,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    this.mesh.name = 'archive_stroke';
  }

  begin(): void {
    this.count.value = 0;
  }

  point(x: number, z: number): void {
    if (this.count.value >= STROKE_POINTS) return;
    this.pts[this.count.value++]!.set(x, z);
  }

  /** Length of the points put in so far. */
  length(): number {
    let l = 0;
    for (let i = 1; i < this.count.value; i++) l += this.pts[i]!.distanceTo(this.pts[i - 1]!);
    return l;
  }

  end(
    y: number,
    halfWidth: number,
    drawn: number,
    left: number,
    seed: number,
    r: number,
    g: number,
    b: number,
    wet: boolean
  ): void {
    const n = this.count.value;
    this.mesh.visible = n > 0 && left > 0.005;
    if (!this.mesh.visible) return;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]!;
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.y);
      z1 = Math.max(z1, p.y);
    }
    const pad = halfWidth * 1.3 + 0.1;
    this.mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    this.mesh.scale.set((x1 - x0) / 2 + pad, 1, (z1 - z0) / 2 + pad);
    this.pen.set(halfWidth, drawn, left, seed);
    this.look.set(r, g, b, wet ? 1 : 0);
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.material.dispose();
  }
}

// ---------------------------------------------------------------- pop-up figures

const FIGURE_COLS = 6;
const FIGURE_ROWS = 6;

/** Card behind, drawing in the middle, a low strip of torn page in front: `aLayer` 0, 1, 2. */
function figureGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const layer: number[] = [];
  const idx: number[] = [];
  for (let l = 0; l < 3; l++) {
    const first = pos.length / 3;
    for (let j = 0; j <= FIGURE_ROWS; j++) {
      for (let i = 0; i <= FIGURE_COLS; i++) {
        pos.push((i / FIGURE_COLS) * 2 - 1, j / FIGURE_ROWS, 0);
        layer.push(l);
      }
    }
    for (let j = 0; j < FIGURE_ROWS; j++) {
      for (let i = 0; i < FIGURE_COLS; i++) {
        const a = first + j * (FIGURE_COLS + 1) + i;
        idx.push(a, a + 1, a + FIGURE_COLS + 2, a, a + FIGURE_COLS + 2, a + FIGURE_COLS + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layer, 1));
  geo.setIndex(idx);
  return geo;
}

/** The sheet is a little larger than the picture, so that the outline has room. */
const ROOM = '#define ROOM 1.13\n';

const FIGURE_VERT = /* glsl */ `
${ROOM}attribute float aLayer;
uniform vec4 uAt;
uniform vec4 uPose; // yaw, height, unfolded 0..1, lunge
varying vec2 vUvw;
varying float vLayer;
varying float vSide;
${TURN_GLSL}
void main() {
  float open = uPose.z;
  float h = uPose.y;
  vUvw = vec2(position.x * 0.5 + 0.5, position.y);
  vLayer = aLayer;
  vSide = position.x;
  vec3 p = vec3(position.x * h * 0.5, position.y * h, 0.0) * ROOM;
  if (aLayer > 1.5) p *= vec3(0.8, 0.18, 1.0);
  // Folded along the middle like a card, the more the less it is open.
  float fold = 0.1 + (1.0 - clamp(open, 0.0, 1.0)) * 1.2;
  p.z = -abs(p.x) * sin(fold) * 0.62;
  p.x *= cos(fold * 0.8);
  p.z += (aLayer - 1.0) * (aLayer > 1.5 ? 0.5 : 0.09) * h * 0.25 * open;
  // Stands up out of the floor around its lower edge, leaning back a little to face the high camera.
  p = turnX(p, -0.42 - (1.0 - open) * 1.1 + uPose.w * 0.4);
  p = turnY(p, uPose.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(uAt.xyz + p, 1.0);
}
`;

const FIGURE_FRAG = /* glsl */ `
precision highp float;
${ROOM}
uniform sampler2D uMap;
uniform vec4 uBox; // where the figure lies in its picture
uniform vec4 uAt;
uniform float uWarm;
uniform float uInside;
uniform float uTime;
varying vec2 vUvw;
varying float vLayer;
varying float vSide;
${NOISE}
${SCREEN_DOOR_GLSL}
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
vec4 pic(vec2 uv) {
  vec4 c = texture2D(uMap, uv);
  c.a *= step(0.002, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  return c;
}
/** 1 up to r away from the figure. */
float near(vec2 uv, float r) {
  float a = 0.0;
  for (int k = 0; k < 8; k++) a = max(a, pic(uv + vec2(cos(float(k) * 0.7854), sin(float(k) * 0.7854)) * r).a);
  return smoothstep(0.35, 0.6, a);
}
void main() {
  vec2 uv = mix(uBox.xy, uBox.zw, (vUvw - vec2(0.5, 0.0)) * 1.06 * ROOM + vec2(0.5, -0.02));
  float grain = fxNoise(vUvw * 23.0) * 0.5 + fxNoise(vUvw * 61.0) * 0.5;
  vec3 paper = vec3(0.8, 0.69, 0.48) * (0.88 + 0.2 * grain);
  vec3 gold = vec3(1.25, 0.72, 0.2);
  float shade = vSide < 0.0 ? 1.0 : 0.8;
  float crease = 1.0 - smoothstep(0.0, 0.025, abs(vSide));
  vec3 col;
  // While it makes way for somebody behind it the contour stays: a story is told there all the same.
  float seen = uAt.w * uInside;
  if (vLayer > 1.5) {
    float torn = 0.62 + 0.2 * fxNoise(vec2(vUvw.x * 7.0, 1.0)) + 0.22 * abs(fract(vUvw.x * 5.0 + 0.5) - 0.5);
    if (vUvw.y > torn || abs(vSide) > 0.97) discard;
    float rows = vUvw.y * 9.0;
    float text = step(0.3, fxNoise(vec2(vUvw.x * 34.0, floor(rows) * 5.0))) * (1.0 - smoothstep(0.18, 0.28, abs(fract(rows) - 0.5)));
    col = mix(paper * 0.92, vec3(0.07, 0.09, 0.15), text * 0.55 * step(vUvw.y, torn - 0.1));
    col = mix(col, vec3(0.93, 0.87, 0.72), smoothstep(torn - 0.05, torn - 0.03, vUvw.y));
    col = mix(col, col * gold * 1.25 + gold * 0.1, uWarm);
  } else {
    vec4 c = pic(uv);
    float border = max(c.a, near(uv, vLayer < 0.5 ? 0.052 : 0.016));
    if (border < 0.45) discard;
    if (vLayer < 0.5) {
      float inner = max(c.a, near(uv, 0.031));
      seen = uAt.w * mix(max(uInside, 0.85), uInside, near(uv, 0.016));
      // A thick line of ink all round, and inside it an edge that glows like a page held against a lamp.
      vec3 edge = mix(vec3(1.5, 0.27, 0.17), vec3(1.6, 0.8, 0.16), smoothstep(0.1, 0.9, vUvw.y + 0.12 * sin(uTime * 3.0)));
      col = mix(vec3(0.012, 0.016, 0.06), edge, inner);
      col = mix(col, gold * 1.3, uWarm * 0.9);
    } else {
      // Three flat washes and a few brush lines, judged against the picture's own middle tone.
      vec2 e = vec2(0.008, 0.0);
      float l = sqrt(lum(texture2D(uMap, uv, 1.5).rgb));
      float dx = lum(texture2D(uMap, uv + e, 1.5).rgb) - lum(texture2D(uMap, uv - e, 1.5).rgb);
      float dy = lum(texture2D(uMap, uv + e.yx, 1.5).rgb) - lum(texture2D(uMap, uv - e.yx, 1.5).rgb);
      float drawnLine = smoothstep(0.12, 0.26, abs(dx) + abs(dy));
      float wash = 0.34 * (1.0 - smoothstep(0.58, 0.64, l)) + 0.52 * (1.0 - smoothstep(0.3, 0.36, l));
      float ink = c.a * max(drawnLine * 0.95, wash * (0.9 + 0.2 * grain));
      vec3 inked = mix(paper * 1.12, vec3(0.012, 0.05, 0.075), ink);
      vec3 lit = mix(gold * 0.75 + 0.2, c.rgb * 1.5 + gold * 0.16, c.a);
      col = mix(inked, lit, uWarm);
      float edge = 1.0 - smoothstep(0.5, 0.9, border);
      col = mix(col, mix(vec3(0.93, 0.87, 0.72), gold * 1.5, uWarm), max(edge, 1.0 - smoothstep(0.4, 0.6, c.a)));
    }
  }
  if (screenDoor(seen)) discard;
  col *= mix(shade, 1.0, uWarm * 0.6);
  col *= 1.0 - crease * 0.3;
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
}
`;

export const FIGURE_BOX: Record<string, readonly [number, number, number, number]> = {
  meadowGuardian: [-0.02, 0.1, 0.985, 0.96],
  caveWarden: [0.02, 0.04, 0.98, 0.92],
  emberTitan: [-0.02, 0.03, 0.98, 0.985],
  frostQueen: [0.03, 0.0, 0.99, 0.92],
  moonthief: [0.06, 0.0, 0.98, 0.86],
};

/** A guardian of an older story, cut from paper. */
export class PaperFigure {
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.Vector4();
  private readonly pose = new THREE.Vector4();
  private readonly box = new THREE.Vector4();
  private readonly map: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly warm = { value: 0 };
  private readonly inside = { value: 1 };
  private readonly material: THREE.ShaderMaterial;

  constructor(geometry: THREE.BufferGeometry, time: THREE.IUniform<number>) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: time,
        uNoiseTex: NOISE_TEXTURE_UNIFORM,
        uMap: this.map,
        uBox: { value: this.box },
        uAt: { value: this.at },
        uPose: { value: this.pose },
        uWarm: this.warm,
        uInside: this.inside,
      } as Uniforms,
      vertexShader: FIGURE_VERT,
      fragmentShader: FIGURE_FRAG,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'archive_figure';
  }

  /** `inside` below 1 opens the figure within its contour, for whoever stands behind it. */
  show(
    figure: string,
    map: THREE.Texture | null,
    x: number,
    y: number,
    z: number,
    yaw: number,
    height: number,
    open: number,
    lunge: number,
    alpha: number,
    warm: number,
    inside = 1
  ): void {
    this.mesh.visible = map !== null && open > 0.01 && alpha > 0.01;
    this.map.value = map;
    this.at.set(x, y, z, alpha);
    this.pose.set(yaw, height, open, lunge);
    const b = FIGURE_BOX[figure];
    if (b) this.box.set(b[0], b[1], b[2], b[3]);
    this.warm.value = warm;
    this.inside.value = inside;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.material.dispose();
  }
}

export { figureGeometry };
