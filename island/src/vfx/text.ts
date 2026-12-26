import * as THREE from 'three';
import { PAL, rainbowAt, type RGB } from './colors.ts';

export type NumberStyle =
  | 'normal'
  | 'crit'
  | 'strong'
  | 'soft'
  | 'reaction'
  | 'heal'
  | 'hurt'
  | 'allyFernhop'
  | 'allyZephyrPip'
  | 'allyHoneyguard'
  | 'note'
  | 'perfect'
  | 'ambush';

const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ!?+-%.,:x/^_';
const COLS = 8;
const ROWS = Math.ceil(CHARSET.length / COLS);
const CELL_W = 132;
const CELL_H = 144;
const FONT_SIZE = 80;

const VERT = /* glsl */ `
attribute vec3 iAnchor;
attribute vec2 iOff;
attribute vec2 iGlyph;
attribute vec4 iMetrics;
attribute vec3 iColorA;
attribute vec3 iColorB;
attribute vec3 iInk;
varying vec2 vUv;
varying vec3 vColorA;
varying vec3 vColorB;
varying vec3 vInk;
varying float vAlpha;
varying float vGlyphY;
const vec2 CELL_UV = vec2(132.0 / 80.0, 144.0 / 80.0);
void main() {
  vec4 vp = viewMatrix * vec4(iAnchor, 1.0);
  float H = -vp.z * 2.0 / projectionMatrix[1][1];
  vp.y += iMetrics.z * H;
  float fs = iMetrics.x * H;
  vec2 local = position.xy;
  vec2 quad = local * CELL_UV * 0.5 * fs;
  vp.xy += vec2(iOff.x * fs, iOff.y * fs) + quad;
  gl_Position = projectionMatrix * vp;

  float col = iGlyph.x;
  float row = iGlyph.y;
  float fx = local.x * 0.5 + 0.5;
  float fy = 1.0 - (local.y * 0.5 + 0.5);
  vUv = vec2((col + fx) / ${COLS}.0, 1.0 - (row + fy) / ${ROWS}.0);
  vColorA = iColorA;
  vColorB = iColorB;
  vInk = iInk;
  vAlpha = iMetrics.y;
  vGlyphY = local.y * 0.5 + 0.5;
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tAtlas;
varying vec2 vUv;
varying vec3 vColorA;
varying vec3 vColorB;
varying vec3 vInk;
varying float vAlpha;
varying float vGlyphY;
void main() {
  vec3 t = texture2D(tAtlas, vUv).rgb;
  float ink = t.r;
  float fill = t.g;
  float sum = ink + fill;
  if (sum < 0.03) discard;
  vec3 fillCol = mix(vColorB, vColorA, smoothstep(0.15, 0.85, vGlyphY));
  vec3 col = (vInk * ink + fillCol * fill) / max(sum, 1e-4);
  gl_FragColor = vec4(col, clamp(sum, 0.0, 1.0) * vAlpha);
}
`;

const MAX_ITEMS = 24;
const MAX_ACTIVE = 8;
const MAX_GLYPHS = 900;
const MAX_CHARS = 22;

interface StyleDef {
  size: number;
  life: number;
  pop: number;
  driftUp: number;
  driftSide: number;
  fillA: RGB;
  fillB: RGB;
  /** Outline; the common dark ink when absent. */
  ink?: RGB;
}

const STYLES: Record<NumberStyle, StyleDef> = {
  normal: {
    size: 0.052,
    life: 0.82,
    pop: 1.28,
    driftUp: 0.95,
    driftSide: 0.4,
    fillA: PAL.cream,
    fillB: rgbMix(PAL.cream, PAL.peach, 0.5),
  },
  crit: {
    size: 0.075,
    life: 0.96,
    pop: 1.45,
    driftUp: 1.15,
    driftSide: 0.3,
    fillA: PAL.goldPale,
    fillB: PAL.gold,
  },
  strong: {
    size: 0.064,
    life: 0.92,
    pop: 1.4,
    driftUp: 1.1,
    driftSide: 0.35,
    fillA: hexLin(0xfff3b8),
    fillB: hexLin(0xff9a3d),
  },
  soft: {
    size: 0.042,
    life: 0.72,
    pop: 1.1,
    driftUp: 0.7,
    driftSide: 0.35,
    fillA: hexLin(0xd7d3e8),
    fillB: hexLin(0x9b97b8),
  },
  reaction: {
    size: 0.056,
    life: 1.05,
    pop: 1.38,
    driftUp: 1.0,
    driftSide: 0,
    fillA: PAL.goldPale,
    fillB: PAL.gold,
  },
  heal: {
    size: 0.058,
    life: 0.95,
    pop: 1.26,
    driftUp: 1.0,
    driftSide: 0.35,
    fillA: [0.78, 1.0, 0.94],
    fillB: PAL.teal,
  },
  hurt: {
    size: 0.052,
    life: 0.75,
    pop: 1.2,
    driftUp: 0.7,
    driftSide: 0.3,
    fillA: [1.0, 0.72, 0.78],
    fillB: [1.0, 0.18, 0.28],
  },
  allyFernhop: {
    size: 0.042,
    life: 0.72,
    pop: 1.18,
    driftUp: 0.8,
    driftSide: 0.35,
    fillA: hexLin(0xd9fff2),
    fillB: hexLin(0x10b981),
  },
  allyZephyrPip: {
    size: 0.042,
    life: 0.72,
    pop: 1.18,
    driftUp: 0.8,
    driftSide: 0.35,
    fillA: hexLin(0xdcf9ff),
    fillB: hexLin(0x22d3ee),
  },
  allyHoneyguard: {
    size: 0.042,
    life: 0.72,
    pop: 1.18,
    driftUp: 0.8,
    driftSide: 0.35,
    fillA: hexLin(0xfff1c8),
    fillB: hexLin(0xf59e0b),
  },
  note: {
    size: 0.032,
    life: 1.0,
    pop: 1.08,
    driftUp: 0.42,
    driftSide: 0.1,
    fillA: hexLin(0xd7d3e8),
    fillB: hexLin(0x9b97b8),
  },
  perfect: {
    size: 0.04,
    life: 0.86,
    pop: 1.24,
    driftUp: 0.82,
    driftSide: 0,
    fillA: hexLin(0xfff8d8),
    fillB: hexLin(0xffc23d),
  },
  ambush: {
    size: 0.088,
    life: 1.05,
    pop: 1.55,
    driftUp: 1.2,
    driftSide: 0.2,
    fillA: hexLin(0xffffff),
    fillB: hexLin(0xb9c6e6),
    ink: hexLin(0x1f1a5c),
  },
};

const COMMON_INK: RGB = [PAL.ink[0] * 1.05, PAL.ink[1] * 1.05, PAL.ink[2] * 1.05];

function s2l(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function rgbMix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function hexLin(hex: number): RGB {
  return [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)];
}

interface TextItem {
  active: boolean;
  text: string;
  style: NumberStyle;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  seed: number;
  size: number;
  pop: number;
  driftUp: number;
  driftX: number;
  fillA: RGB;
  fillB: RGB;
  ink: RGB;
  rainbow: boolean;
}

function makeItem(): TextItem {
  return {
    active: false,
    text: '',
    style: 'normal',
    x: 0,
    y: 0,
    z: 0,
    age: 0,
    life: 1,
    seed: 0,
    size: 0.07,
    pop: 1.3,
    driftUp: 1,
    driftX: 0,
    fillA: PAL.cream,
    fillB: PAL.cream,
    ink: COMMON_INK,
    rainbow: false,
  };
}

function easeOutBack(t: number, c1: number): number {
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

export class DamageText {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.InstancedBufferGeometry;
  readonly material: THREE.ShaderMaterial;
  private readonly items: TextItem[] = [];
  private readonly advances = new Float32Array(128).fill(0.62);
  private readonly glyphIndex = new Int16Array(128).fill(-1);
  private atlasCanvas: HTMLCanvasElement | null = null;
  private atlasTexture: THREE.Texture;
  private readonly aAnchor: THREE.InstancedBufferAttribute;
  private readonly aOff: THREE.InstancedBufferAttribute;
  private readonly aGlyph: THREE.InstancedBufferAttribute;
  private readonly aMetrics: THREE.InstancedBufferAttribute;
  private readonly aColorA: THREE.InstancedBufferAttribute;
  private readonly aColorB: THREE.InstancedBufferAttribute;
  private readonly aInk: THREE.InstancedBufferAttribute;
  private glyphCount = 0;
  private cursor = 0;
  private readonly rects = new Float32Array(4 * 12);
  private readonly rectKinds = new Uint8Array(12);
  private readonly projTmp = new THREE.Vector3();

  get activeGlyphs(): number {
    return this.glyphCount;
  }

  constructor(root: THREE.Object3D) {
    const chars = CHARSET;
    for (let i = 0; i < chars.length; i++) {
      const code = chars.charCodeAt(i);
      if (code < 128) this.glyphIndex[code] = i;
    }
    this.advances.fill(0.62);
    if (typeof document !== 'undefined') {
      this.atlasCanvas = document.createElement('canvas');
      this.atlasCanvas.width = COLS * CELL_W;
      this.atlasCanvas.height = ROWS * CELL_H;
      this.drawAtlas();
      const tex = new THREE.CanvasTexture(this.atlasCanvas);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.NoColorSpace;
      this.atlasTexture = tex;
      this.loadFont();
    } else {
      const data = new Uint8Array([0, 0, 0, 0]);
      const tex = new THREE.DataTexture(data, 1, 1);
      tex.needsUpdate = true;
      this.atlasTexture = tex;
    }

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const alloc = (size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLYPHS * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aAnchor = alloc(3);
    this.aOff = alloc(2);
    this.aGlyph = alloc(2);
    this.aMetrics = alloc(4);
    this.aColorA = alloc(3);
    this.aColorB = alloc(3);
    this.aInk = alloc(3);
    geo.setAttribute('iAnchor', this.aAnchor);
    geo.setAttribute('iOff', this.aOff);
    geo.setAttribute('iGlyph', this.aGlyph);
    geo.setAttribute('iMetrics', this.aMetrics);
    geo.setAttribute('iColorA', this.aColorA);
    geo.setAttribute('iColorB', this.aColorB);
    geo.setAttribute('iInk', this.aInk);
    geo.instanceCount = 0;
    this.geometry = geo;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { tAtlas: { value: this.atlasTexture } },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    root.add(this.mesh);

    for (let i = 0; i < MAX_ITEMS; i++) this.items.push(makeItem());
  }

  private drawAtlas(): void {
    const canvas = this.atlasCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const font = `700 ${FONT_SIZE}px VfxFredoka, Fredoka, "Arial Rounded MT Bold", Arial, sans-serif`;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 17;
    for (let i = 0; i < CHARSET.length; i++) {
      const ch = CHARSET[i];
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const cx = col * CELL_W + CELL_W * 0.5;
      const cy = row * CELL_H + CELL_H * 0.5 + 4;
      // '^' and '_' are the small arrows after a number that hit harder or softer.
      if (ch === '^' || ch === '_') {
        const up = ch === '^' ? 1 : -1;
        this.advances[ch.charCodeAt(0)] = 0.62;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 20 * up);
        ctx.lineTo(cx + 22, cy + 16 * up);
        ctx.lineTo(cx - 22, cy + 16 * up);
        ctx.closePath();
        ctx.strokeStyle = '#ff0000';
        ctx.stroke();
        ctx.fillStyle = '#00ff00';
        ctx.fill();
        continue;
      }
      const m = ctx.measureText(ch);
      this.advances[ch.charCodeAt(0)] = Math.max(0.25, (m.width / FONT_SIZE) * 1.02);
      ctx.strokeStyle = '#ff0000';
      ctx.strokeText(ch, cx, cy);
      ctx.fillStyle = '#00ff00';
      ctx.fillText(ch, cx, cy);
    }
  }

  private loadFont(): void {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
    try {
      const url = new URL('./fredoka-bold.woff2', import.meta.url).href;
      const face = new FontFace('VfxFredoka', `url(${url})`, { weight: '700' });
      face
        .load()
        .then((loaded) => {
          document.fonts.add(loaded);
          const redraw = () => {
            // A fresh canvas is used because an existing 2D context keeps its old font rasterizer.
            const canvas = document.createElement('canvas');
            canvas.width = COLS * CELL_W;
            canvas.height = ROWS * CELL_H;
            this.atlasCanvas = canvas;
            this.drawAtlas();
            if (this.atlasTexture instanceof THREE.CanvasTexture) {
              this.atlasTexture.image = canvas;
              this.atlasTexture.needsUpdate = true;
            }
          };
          setTimeout(redraw, 40);
          setTimeout(redraw, 350);
        })
        .catch(() => {});
    } catch {
      // fallback font stays
    }
  }

  spawn(position: THREE.Vector3, text: string, style: NumberStyle): void {
    const raw = (text ?? '').toString().toUpperCase().slice(0, MAX_CHARS);
    if (!raw) return;
    // Keep at most 8 numbers on screen: retire the oldest active one.
    let active = 0;
    let oldest: TextItem | null = null;
    for (const it of this.items) {
      if (!it.active) continue;
      active++;
      if (!oldest || it.age > oldest.age) oldest = it;
    }
    if (active >= MAX_ACTIVE && oldest) oldest.active = false;
    let item: TextItem | null = null;
    for (let n = 0; n < MAX_ITEMS; n++) {
      const idx = (this.cursor + n) % MAX_ITEMS;
      if (!this.items[idx].active) {
        item = this.items[idx];
        this.cursor = (idx + 1) % MAX_ITEMS;
        break;
      }
    }
    if (!item) {
      item = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_ITEMS;
    }
    const def = STYLES[style] ?? STYLES.normal;
    item.active = true;
    item.text = raw;
    item.style = style;
    const reaction = style === 'reaction';
    item.x = position.x + (reaction ? 0.4 : 0);
    item.y = position.y + (reaction ? 3.05 : 0.85);
    item.z = position.z + (reaction ? 0.1 : 0);
    item.age = 0;
    item.life = def.life;
    item.seed = Math.random();
    item.size = def.size;
    item.pop = def.pop;
    item.driftUp = def.driftUp;
    item.driftX = reaction ? 0.1 : (Math.random() - 0.5) * 2 * def.driftSide;
    item.fillA = def.fillA;
    item.fillB = def.fillB;
    item.ink = def.ink ?? COMMON_INK;
    item.rainbow = false;
    if (reaction) {
      const t = raw;
      if (t.includes('PRISM')) {
        item.rainbow = true;
      } else if (t === 'ECHO') {
        item.size *= 1.35;
        item.fillA = hexLin(0xf0fffc);
        item.fillB = hexLin(0x5ff0e2);
      } else if (t.includes('STEAM')) {
        item.fillA = hexLin(0xd8fbff);
        item.fillB = hexLin(0x18b4dd);
      } else if (t.includes('SOLAR')) {
        item.fillA = hexLin(0xfff8cc);
        item.fillB = hexLin(0xff8a2a);
      } else if (t.includes('GALE')) {
        item.fillA = hexLin(0xdcfbff);
        item.fillB = hexLin(0x22d3ee);
      } else if (t.includes('BLOOM')) {
        item.fillA = hexLin(0xd9fff2);
        item.fillB = hexLin(0x10b981);
      } else if (t.includes('HEAL') || t.includes('BLESS')) {
        item.fillA = hexLin(0xe0fff4);
        item.fillB = hexLin(0x2dd4bf);
      } else {
        item.fillA = hexLin(0xfff6cc);
        item.fillB = hexLin(0xff7ac2);
      }
    }
  }

  private emitItem(item: TextItem, camera: THREE.PerspectiveCamera, aspect: number, maxWidthEm: number): number {
    const anchor = this.aAnchor.array as Float32Array;
    const off = this.aOff.array as Float32Array;
    const glyph = this.aGlyph.array as Float32Array;
    const metrics = this.aMetrics.array as Float32Array;
    const colA = this.aColorA.array as Float32Array;
    const colB = this.aColorB.array as Float32Array;
    const ink = this.aInk.array as Float32Array;
    const t = item.age / item.life;
    const tp = Math.min(1, item.age / 0.16);
    const pop = 0.15 + 0.85 * easeOutBack(tp, item.pop - 1);
    const te = 1 - Math.pow(1 - t, 2.4);
    const px = item.x + item.driftX * te;
    const py = item.y + item.driftUp * te;
    const pz = item.z;
    const alpha = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;

    const text = item.text;
    let widthEm = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (ch === 32) {
        widthEm += 0.3;
        continue;
      }
      const gi = ch < 128 ? this.glyphIndex[ch] : -1;
      if (gi < 0) continue;
      widthEm += this.advances[ch] + 0.035;
    }
    widthEm = Math.max(0.1, widthEm - 0.035);
    let size = item.size * pop;
    const totalScreenW = widthEm * size;
    const capW = (item.style === 'reaction' ? 0.62 : 0.74) * aspect;
    const maxW = Math.min(maxWidthEm, capW);
    if (totalScreenW > maxW) size *= maxW / totalScreenW;

    // Screen-space rect (in screen-height units) for overlap avoidance.
    const proj = this.projTmp.set(px, py, pz).project(camera);
    let sx = (proj.x * 0.5 + 0.5) * aspect;
    const rawSy = proj.y * 0.5 + 0.5;
    let sy = rawSy;
    const w = widthEm * size * 1.3 + 0.018;
    const h = size * 1.4;
    sx = Math.min(aspect - w * 0.5 - 0.01, Math.max(w * 0.5 + 0.01, sx));
    sy = Math.min(0.95 - h * 0.5, Math.max(0.05 + h * 0.5, sy));
    const gap = 0.012;
    const isReaction = item.style === 'reaction';
    for (let pass = 0; pass < 5; pass++) {
      let hit = false;
      for (let k = 0; k < this.placedCount; k++) {
        const rx0 = this.rects[k * 4];
        const ry0 = this.rects[k * 4 + 1];
        const rx1 = this.rects[k * 4 + 2];
        const ry1 = this.rects[k * 4 + 3];
        if (sx + w * 0.5 > rx0 && sx - w * 0.5 < rx1 && sy + h * 0.5 > ry0 && sy - h * 0.5 < ry1) {
          if (!isReaction && this.rectKinds[k] === 1) {
            // Reaction text owns the top slot; smaller numbers slot in below it.
            sy = ry0 - gap - h * 0.5;
          } else {
            sy = ry1 + gap + h * 0.5;
          }
          hit = true;
        }
      }
      if (!hit) break;
    }
    if (this.placedCount < 12) {
      this.rects[this.placedCount * 4] = sx - w * 0.5;
      this.rects[this.placedCount * 4 + 1] = sy - h * 0.5;
      this.rects[this.placedCount * 4 + 2] = sx + w * 0.5;
      this.rects[this.placedCount * 4 + 3] = sy + h * 0.5;
      this.rectKinds[this.placedCount] = isReaction ? 1 : 0;
      this.placedCount++;
    }
    const shiftY = sy - rawSy;

    let vc = 0;
    let cursorEm = -widthEm * 0.5;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (ch === 32) {
        cursorEm += 0.3;
        continue;
      }
      const gi = ch < 128 ? this.glyphIndex[ch] : -1;
      if (gi < 0) continue;
      const adv = this.advances[ch];
      if (this.glyphCursor < MAX_GLYPHS) {
        const o3 = this.glyphCursor * 3;
        const o2 = this.glyphCursor * 2;
        const o4 = this.glyphCursor * 4;
        anchor[o3] = px;
        anchor[o3 + 1] = py;
        anchor[o3 + 2] = pz;
        const wave = item.style === 'reaction' ? Math.sin(item.age * 10 + i * 0.8) * 0.03 * t : 0;
        off[o2] = cursorEm + adv * 0.5;
        off[o2 + 1] = wave;
        glyph[o2] = gi % COLS;
        glyph[o2 + 1] = Math.floor(gi / COLS);
        metrics[o4] = size;
        metrics[o4 + 1] = alpha;
        metrics[o4 + 2] = shiftY;
        metrics[o4 + 3] = 0;
        let a = item.fillA;
        let b = item.fillB;
        if (item.rainbow) {
          const u = (cursorEm + widthEm * 0.5) / widthEm;
          const r1 = rainbowAt(u * 0.9 + item.age * 0.25);
          const r2 = rainbowAt(u * 0.9 + 0.08 + item.age * 0.25);
          a = rgbMix(r1, [1, 1, 1], 0.45);
          b = r2;
        }
        colA[o3] = a[0];
        colA[o3 + 1] = a[1];
        colA[o3 + 2] = a[2];
        colB[o3] = b[0];
        colB[o3 + 1] = b[1];
        colB[o3 + 2] = b[2];
        ink[o3] = item.ink[0];
        ink[o3 + 1] = item.ink[1];
        ink[o3 + 2] = item.ink[2];
        this.glyphCursor++;
        vc++;
      }
      cursorEm += adv + 0.035;
    }
    return vc;
  }

  private placedCount = 0;
  private glyphCursor = 0;

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    const aspect = camera.aspect || 16 / 9;
    const maxWidthEm = 0.84 * aspect;
    this.placedCount = 0;
    this.glyphCursor = 0;
    // Reactions claim space first so normal numbers slot around them.
    for (let pass = 0; pass < 2; pass++) {
      for (const item of this.items) {
        if (!item.active) continue;
        const reaction = item.style === 'reaction';
        if ((pass === 0) !== reaction) continue;
        item.age += dt;
        if (item.age >= item.life) {
          item.active = false;
          continue;
        }
        this.emitItem(item, camera, aspect, maxWidthEm);
      }
    }
    const vc = this.glyphCursor;
    this.glyphCount = vc;
    this.geometry.instanceCount = vc;
    this.mesh.visible = vc > 0;
    if (vc > 0) {
      const mark = (attr: THREE.InstancedBufferAttribute, size: number) => {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, vc * size);
        attr.needsUpdate = true;
      };
      mark(this.aAnchor, 3);
      mark(this.aOff, 2);
      mark(this.aGlyph, 2);
      mark(this.aMetrics, 4);
      mark(this.aColorA, 3);
      mark(this.aColorB, 3);
      mark(this.aInk, 3);
    }
  }

  clear(): void {
    for (const item of this.items) item.active = false;
    this.glyphCount = 0;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
    this.atlasTexture.dispose();
  }
}
