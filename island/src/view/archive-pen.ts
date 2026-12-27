import * as THREE from 'three';
import type { HeroState } from '../game/entities.ts';
import { getPenRule } from '../game/second/pen-rule.ts';
import type { Game } from '../game/sim.ts';
import { PEN, SECOND_READER_TUNING } from '../game/second/tuning.ts';
import { FramePool, GLOW, NOISE, OUTPUT, flatQuad } from '../vfx/forest.ts';
import type { GlowField } from '../vfx/forest.ts';
import { NOISE_TEXTURE_UNIFORM } from '../world/noiseTexture.ts';
import { redPenGeometry } from './archive-shapes.ts';
import { clamp, smoothstep } from './common.ts';
import type { MoteField } from './particles.ts';

const MODE = { shadow: 0, cross: 1, under: 2, line: 3, lane: 4, page: 5 } as const;

const VERT = /* glsl */ `
attribute vec4 i0; // x, y, z, half width
attribute vec4 i1; // half length, yaw, mode, alpha
attribute vec4 i2; // progress, seed, -, -
varying vec2 vP;
varying vec2 vHalf;
varying vec4 vA;
void main() {
  vHalf = vec2(i0.w, i1.x);
  vP = position.xz * vHalf;
  vA = vec4(i1.z, i1.w, i2.x, i2.y);
  float s = sin(i1.y);
  float c = cos(i1.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(i0.x + vP.x * c + vP.y * s, i0.y, i0.z - vP.x * s + vP.y * c, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uLane;
varying vec2 vP;
varying vec2 vHalf;
varying vec4 vA; // mode, alpha, progress, seed
${NOISE}
/** Ink of a brush drawn along x from -l to l; y runs across. Thins out where the brush lifts. */
float brush(vec2 p, float l, float w, float drawn, float seed) {
  float u = (p.x + l) / (2.0 * l);
  float bend = (fxNoise(vec2(u * 2.0 + seed * 9.0, seed)) - 0.5) * w * 1.6;
  float hair = fxNoise(vec2(p.x * 1.2 + seed * 5.0, p.y * 16.0 / w));
  float thick = w * (0.55 + 0.45 * smoothstep(0.0, 0.16, u)) * (1.0 - 0.6 * smoothstep(0.7, 1.0, u));
  float d = abs(p.y - bend) - thick * (0.8 + 0.4 * hair);
  float ink = 1.0 - smoothstep(-0.03, 0.03, d);
  ink *= 1.0 - 0.75 * smoothstep(0.62, 1.0, u) * step(0.5, hair);
  return ink * step(0.0, u) * step(u, drawn);
}
void main() {
  float alpha = vA.y;
  float p = vA.z;
  float seed = vA.w;
  vec3 red = vec3(0.86, 0.03, 0.09);
  vec3 gold = vec3(1.25, 0.74, 0.18);
  vec3 col = red;
  float a = 0.0;
  if (vA.x < 0.5) {
    a = (1.0 - smoothstep(0.1, 1.0, length(vP / vHalf))) * 0.5;
    col = vec3(0.02, 0.01, 0.04);
  } else if (vA.x < 1.5) {
    // three hasty turns of the pen around the feet
    float r = length(vP);
    float ang = atan(vP.y, vP.x);
    float turnT = (ang + 3.14159) / 6.28318;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float want = 1.24 + 0.13 * (fk - 1.0) + 0.1 * sin(ang + fk * 2.1 + seed) + 0.05 * sin(ang * 2.0 + fk);
      float shown = step(turnT + fk, p * 3.0);
      float hair = fxNoise(vec2(turnT * 40.0, fk * 7.0));
      a = max(a, (1.0 - smoothstep(0.035, 0.065, abs(r - want))) * shown * (0.75 + 0.25 * hair));
    }
    col = mix(red, vec3(1.3, 0.16, 0.2), 0.35 + 0.25 * sin(uTime * 5.0));
  } else if (vA.x < 2.5) {
    // two golden strokes under whoever is underlined
    float one = brush(vP - vec2(0.0, -0.05), 1.15, 0.085, p, 0.3);
    float two = brush(vP - vec2(0.1, 0.27), 0.8, 0.06, p * 1.4 - 0.4, 0.7);
    a = max(one, two);
    col = gold * (0.95 + 0.25 * sin(uTime * 3.0 - vP.x * 3.0));
    float haze = exp(-abs(vP.y - 0.08) * 6.0) * (1.0 - smoothstep(0.6, 1.4, abs(vP.x)));
    col = mix(gold * 0.8, col, a);
    a = max(a, haze * 0.34 * p);
  } else if (vA.x < 3.5) {
    // the wet line itself, with splashes along it
    vec2 q = vec2(vP.y, vP.x);
    float w = vHalf.x * 0.56;
    a = brush(q, vHalf.y, w, p, seed);
    float drops = fxNoise(vP * 5.0 + seed * 31.0);
    float reach = 1.0 - smoothstep(w, vHalf.x, abs(vP.x));
    a = max(a, step(0.78, drops) * reach * step((vP.y + vHalf.y) / (2.0 * vHalf.y), p));
    float wet = smoothstep(0.55, 0.8, fxFbm(vP * 2.4 + seed));
    col = mix(vec3(0.5, 0.0, 0.05), vec3(1.15, 0.07, 0.13), wet * 0.7 + 0.3);
    // hot where the pen has just been
    col += vec3(1.1, 0.25, 0.2) * smoothstep(p - 0.18, p, (vP.y + vHalf.y) / (2.0 * vHalf.y)) * step(p, 0.999);
  } else if (vA.x > 4.5) {
    // the page under correction: red at once, and struck through line by line
    vec2 e = abs(vP);
    float wall = max(max(e.x, e.y), (e.x + e.y) * 0.7071);
    if (wall > vHalf.x || abs(vP.x - seed) < uLane) discard;
    float row = floor(vP.x / 1.25);
    float turn = (row * 1.25 + vHalf.x) / (2.0 * vHalf.x);
    float across01 = (vP.y + vHalf.y) / (2.0 * vHalf.y);
    float drawn = clamp((p * 1.12 - turn) * 9.0, 0.0, 1.0);
    float hair = fxNoise(vec2(vP.y * 0.9 + row * 3.0, vP.x * 13.0));
    float bend = (fxNoise(vec2(vP.y * 0.35, row * 7.0)) - 0.5) * 0.3;
    float d = abs(fract(vP.x / 1.25) - 0.5 + bend) * 1.25 - 0.2 - 0.09 * hair;
    float stroke = (1.0 - smoothstep(-0.03, 0.03, d)) * step(across01, drawn);
    a = max(0.3 * smoothstep(0.0, 0.08, p), stroke * 0.85);
    col = mix(vec3(0.75, 0.02, 0.08), vec3(1.1, 0.06, 0.13), stroke);
  } else {
    // the one line of the page that stays
    float edge = vHalf.x - abs(vP.x);
    float rough = (fxNoise(vec2(vP.y * 1.6, seed)) - 0.5) * 0.12;
    float border = 1.0 - smoothstep(0.05, 0.12, abs(edge - 0.2 + rough));
    float run = fract(vP.y * 0.22 - uTime * 0.9);
    float text = step(0.45, fxNoise(vec2(vP.y * 2.6, floor(vP.x * 1.2)))) * (1.0 - smoothstep(0.1, 0.2, abs(fract(vP.x * 1.2) - 0.5)));
    a = max(border, 0.2 + 0.2 * smoothstep(0.7, 1.0, run) + 0.32 * text) * step(0.0, edge) * smoothstep(0.0, 0.12, p);
    a *= 1.0 - smoothstep(vHalf.y * 0.86, vHalf.y, abs(vP.y));
    col = gold * (0.85 + 0.5 * border + 0.3 * p);
  }
  a *= alpha;
  if (a < 0.006) discard;
  gl_FragColor = vec4(col, a);
  ${OUTPUT}
}
`;

/** Ink on the floor, over the pages and under every warning but the golden line. */
class InkMarks extends FramePool {
  constructor(capacity: number, time: THREE.IUniform<number>, order: number) {
    super(
      flatQuad(),
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: time,
          uLane: { value: SECOND_READER_TUNING.page.lane / 2 },
          uNoiseTex: NOISE_TEXTURE_UNIFORM,
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
      }),
      3,
      capacity,
      order
    );
    this.mesh.name = 'archive_red_ink';
  }

  add(
    mode: number,
    x: number,
    y: number,
    z: number,
    halfX: number,
    halfZ: number,
    yaw: number,
    alpha: number,
    p: number,
    seed: number
  ): void {
    if (this.count >= this.capacity || alpha <= 0.004) return;
    this.set(0, x, y, z, halfX);
    this.set(1, halfZ, yaw, mode, alpha);
    this.set(2, p, seed, 0, 0);
    this.count++;
  }
}

/** Lines that stay on the floor for a while. */
interface Written {
  x: number;
  z: number;
  dir: number;
  length: number;
  t: number;
  seed: number;
}

const STAY = 3.2;
const RED = [1, 0.12, 0.16] as const;

export interface PenView {
  readonly pools: readonly FramePool[];
  readonly root: THREE.Object3D;
  sync(game: Game, hero: HeroState, dt: number, now: number, heightAt: (x: number, z: number) => number): void;
  hide(): void;
}

export function createPenView(
  time: THREE.IUniform<number>,
  material: THREE.Material,
  glows: GlowField,
  motes: MoteField
): PenView {
  const under = new InkMarks(16, time, 0.86);
  const over = new InkMarks(4, time, 1.4);
  const root = new THREE.Group();
  const quill = new THREE.Mesh(redPenGeometry(), material);
  quill.name = 'red_pen';
  quill.castShadow = false;
  root.add(quill);
  root.visible = false;
  const lines: Written[] = [];
  const lean = new THREE.Vector3(0.35, 1, -0.2).normalize();
  const want = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let seenSeq = 0;
  let size = 0;
  let height = 1.6;
  let crossP = 0;
  let underP = 0;
  let last = -1;

  const sync: PenView['sync'] = (game, hero, dt, now, heightAt) => {
    const rule = getPenRule(game);
    if (!rule) {
      root.visible = false;
      return;
    }
    const { pen, redPage } = rule;
    const away = pen.state === 'away';
    size += ((away ? 0 : redPage.active ? 5.2 : 3.4) - size) * (1 - Math.exp(-dt * 5));
    root.visible = size > 0.05;
    const gy = heightAt(pen.x, pen.z);
    const dry = rule.dryT > 0;

    // where the tip is, and which way the feather leans
    const writing = pen.state === 'write' || pen.state === 'page';
    const tip = writing ? 0.05 : pen.state === 'aim' ? 0.9 - 0.8 * smoothstep(0.6, 1, pen.t / PEN.aimTime) : 1.5;
    height += (tip + (writing ? 0 : 0.16 * Math.sin(now * 2.1)) - height) * (1 - Math.exp(-dt * 12));
    if (writing) want.set(-Math.sin(pen.dir) * 0.7, 0.75, -Math.cos(pen.dir) * 0.7);
    else if (pen.state === 'aim') want.set(-Math.sin(pen.dir) * 0.35, 1, -Math.cos(pen.dir) * 0.35);
    else if (dry) want.set(0.95, 0.3, -0.1);
    else want.set(0.35 + 0.1 * Math.sin(now * 1.3), 1, -0.25 + 0.1 * Math.cos(now * 1.7));
    if (redPage.active) want.set(0.4 * Math.cos(now * 9), 0.9, 0.3);
    lean.lerp(want.normalize(), 1 - Math.exp(-dt * 9)).normalize();
    quill.position.set(pen.x, gy + height, pen.z);
    quill.quaternion.setFromUnitVectors(up, lean);
    quill.scale.setScalar(size);
    if (root.visible) {
      under.add(MODE.shadow, pen.x + 0.5, gy + 0.03, pen.z, size * 0.24, size * 0.16, 0, 0.8, 1, 0);
      const hot = dry ? 0.12 : pen.state === 'aim' ? 0.75 + 0.25 * Math.sin(now * 22) : 0.5;
      glows.add(GLOW.dot, pen.x, gy + height + 0.08, pen.z, 0.75, hot * Math.min(1, size), 0, ...RED);
      if (!away && Math.random() < dt * (writing ? 90 : dry ? 3 : 9)) {
        const s = writing ? 2.6 : 0.3;
        motes.spawn(
          pen.x,
          gy + height,
          pen.z,
          (Math.random() - 0.5) * s,
          writing ? 1.6 + Math.random() * 1.4 : -0.1,
          (Math.random() - 0.5) * s,
          0.7,
          writing ? 0.17 : 0.11,
          0.95,
          0.06,
          0.12,
          4.5
        );
      }
    }

    // the lines it leaves
    if (pen.state === 'write' && pen.seq !== seenSeq) {
      seenSeq = pen.seq;
      lines.push({ x: pen.lineX, z: pen.lineZ, dir: pen.dir, length: pen.length, t: 0, seed: (pen.seq * 0.37) % 1 });
      if (lines.length > 6) lines.shift();
    }
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i]!;
      l.t += dt;
      if (l.t > STAY) {
        lines.splice(i, 1);
        continue;
      }
      const drawn = clamp(l.t / PEN.writeTime, 0, 1);
      const half = l.length / 2;
      const x = l.x + Math.sin(l.dir) * half;
      const z = l.z + Math.cos(l.dir) * half;
      const left = 1 - smoothstep(STAY * 0.45, STAY, l.t);
      under.add(
        MODE.line,
        x,
        heightAt(x, z) + 0.035 + i * 0.001,
        z,
        PEN.width / 2,
        half,
        l.dir,
        left * 0.92,
        drawn,
        l.seed
      );
    }

    // the page he crosses out
    if (redPage.active) {
      const x = redPage.x + Math.cos(redPage.dir) * redPage.lane;
      const z = redPage.z - Math.sin(redPage.dir) * redPage.lane;
      const p = redPage.t / SECOND_READER_TUNING.page.time;
      const half = Math.sqrt(Math.max(1, redPage.half ** 2 - redPage.lane ** 2));
      under.add(
        MODE.page,
        redPage.x,
        heightAt(redPage.x, redPage.z) + 0.04,
        redPage.z,
        redPage.half * 0.96,
        redPage.half * 0.96,
        redPage.dir,
        1,
        p,
        redPage.lane
      );
      over.add(
        MODE.lane,
        x,
        heightAt(x, z) + 0.07,
        z,
        SECOND_READER_TUNING.page.lane / 2,
        half,
        redPage.dir,
        1,
        p,
        0.4
      );
    }

    // what it has done to whoever is out
    if (hero.index !== last) {
      last = hero.index;
      crossP = underP = 0;
    }
    const mark = hero.down ? null : rule.heroMark(game, hero);
    crossP = clamp(crossP + (mark === 'crossed' ? dt / 0.5 : -dt / 0.2), 0, 1);
    underP = clamp(underP + (mark === 'underlined' ? dt / 0.4 : -dt / 0.2), 0, 1);
    const hy = heightAt(hero.x, hero.z) + 0.045;
    if (crossP > 0) over.add(MODE.cross, hero.x, hy + 0.02, hero.z, 1.6, 1.6, 0, 0.95, crossP, 0.2);
    if (underP > 0) over.add(MODE.under, hero.x, hy + 0.02, hero.z + 1.15, 1.7, 0.8, 0, 1, underP, 0.5);
  };

  return {
    pools: [under, over],
    root,
    sync,
    hide(): void {
      root.visible = false;
      size = 0;
      lines.length = 0;
      crossP = underP = 0;
    },
  };
}
