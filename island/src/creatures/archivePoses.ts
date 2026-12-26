import type { AnimName } from '../core/contracts.ts';
import { COIL_COUNT, coilRest, PAGE_THICKNESS } from './archiveShape.ts';
import type { PoseRig } from './forestPoses.ts';
import type { CreatureStyle } from './profiles.ts';

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
function ss(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function bump(u: number, a: number, peak: number, b: number): number {
  if (u <= a || u >= b) return 0;
  return u <= peak ? ss(a, peak, u) : 1 - ss(peak, b, u);
}

export const hasArchiveBody = (style: CreatureStyle): boolean =>
  style === 'serpent' || style === 'golem' || style === 'crane' || style === 'keeper';

export function archiveBase(r: PoseRig, style: CreatureStyle, dt: number): void {
  if (style === 'serpent') serpentBase(r, dt);
  else if (style === 'golem') golemBase(r, dt);
  else if (style === 'crane') craneBase(r, dt);
  else keeperBase(r, dt);
}

export function archiveAction(r: PoseRig, style: CreatureStyle, name: AnimName, u: number, t: number): boolean {
  if (style === 'serpent') return serpentAction(r, name, u, t);
  if (style === 'golem') return golemAction(r, name, u, t);
  if (style === 'crane') return craneAction(r, name, u, t);
  if (style === 'keeper') return keeperAction(r, name, u, t);
  return false;
}

export function archiveRest(r: PoseRig, style: CreatureStyle, name: 'sleep' | 'sit', t: number): void {
  if (style === 'serpent') serpentRest(r, name, t);
  else if (style === 'golem') golemRest(r, name, t);
  else if (style === 'crane') craneRest(r, name, t);
  else keeperRest(r, name, t);
}

// ---------------------------------------------------------------------------
// Quillcoil
// ---------------------------------------------------------------------------

const COIL = Array.from({ length: COIL_COUNT }, (_, i) => `coil${i + 1}`);
/** Heading of each piece now, and the one an action asks for. */
const now = new Float32Array(COIL_COUNT);
const goal = new Float32Array(COIL_COUNT);

/** Coiled up: a spiral that opens towards the tail. */
const coiled = (i: number): number => 1.75 - i * 0.665 + i * i * 0.0125;

function applyHeadings(r: PoseRig, from: Float32Array | null, to: Float32Array, w: number): void {
  for (let i = 0; i < COIL_COUNT; i++) {
    const rest = coilRest(i) - (i ? coilRest(i - 1) : 0);
    const want = to[i] - (i ? to[i - 1] : 0);
    const have = from ? from[i] - (i ? from[i - 1] : 0) : rest;
    r.rot(COIL[i], 0, -(want - have) * w, 0);
  }
}

/** Moves the body from where the base pose has it towards `goal`. */
function steer(r: PoseRig, w: number): void {
  applyHeadings(r, now, goal, w);
}

function neck(r: PoseRig, x: number, y: number, z: number): void {
  r.rot('spine', x * 0.3, y * 0.3, z * 0.3);
  r.rot('chest', x * 0.4, y * 0.35, z * 0.4);
  r.rot('neck', x * 0.3, y * 0.35, z * 0.3);
}

function quill(r: PoseRig, x: number, z = 0): void {
  r.rot('quill1', x, 0, z);
  r.rot('quill2', x * 0.6, 0, z * 0.6);
}

function fins(r: PoseRig, y: number, z: number): void {
  r.rot('earL1', 0, y, z);
  r.rot('earR1', 0, -y, -z);
  r.rot('earL2', 0, y * 0.5, z * 0.5);
  r.rot('earR2', 0, -y * 0.5, -z * 0.5);
}

function serpentBase(r: PoseRig, dt: number): void {
  const t = r.time;
  const sp = r.speed;
  r.plantMode = 'none';
  r.gaitPhase += dt * TAU * 1.25 * (0.4 + 0.6 * sp) * (sp > 0.01 ? 1 : 0);
  const p = r.gaitPhase;
  const free = ss(0.02, 0.55, sp);
  for (let i = 0; i < COIL_COUNT; i++) {
    const s = Math.min(1, 0.45 + i * 0.16) * 0.98 * Math.sin(p - i * 0.68) - clamp(r.turn * 0.09 * i, -0.8, 0.8);
    now[i] = lerp(coiled(i) + 0.05 * Math.sin(t * 1.2 - i * 0.5), s, free);
  }
  applyHeadings(r, null, now, 1);
  const breath = Math.sin(t * 1.7);
  const sway = Math.sin(t * 0.95);
  r.rigPos.z += 0.38 * free;
  r.rigPos.x += 0.05 * free * Math.sin(p + 0.4);
  neck(r, 0.03 * breath + 0.42 * free, 0.12 * free * Math.sin(p + 0.6), 0.07 * sway - 0.1 * free * Math.sin(p));
  r.rot(
    'head',
    -0.2 - 0.5 * free + 0.025 * Math.sin(t * 1.7 - 0.6),
    0.09 * Math.sin(t * 0.6) - 0.1 * free * Math.sin(p + 0.6) + clamp(r.turn * 0.1, -0.25, 0.25),
    -0.06 * sway + 0.07 * Math.sin(t * 0.47)
  );
  quill(r, -0.05 * breath - 0.16 * free, 0.05 * Math.sin(t * 1.3) + 0.08 * free * Math.sin(p - 0.8));
  fins(r, 0.08 * Math.sin(t * 2.2) + 0.3 * free, 0.08 * Math.sin(t * 1.7 + 0.6));
}

function serpentAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  switch (name) {
    case 'attack1':
    case 'attack2': {
      // Coils tight, then the tail lashes round in one wide arc.
      const s = name === 'attack1' ? 1 : -1;
      const w = ss(0.04, 0.3, u) * (1 - ss(0.62, 0.96, u));
      const back = bump(u, 0, 0.2, 0.36);
      const spin = ss(0.18, 0.62, u);
      for (let i = 0; i < COIL_COUNT; i++) goal[i] = i < 5 ? now[i] : lerp(now[i], now[4] - 0.42 + (i - 5) * 0.05, 1);
      steer(r, w);
      r.rigEuler.y += s * TAU * spin - s * 0.35 * back;
      const turn = s * TAU * spin;
      const face = Math.atan2(Math.sin(turn), Math.cos(turn));
      neck(r, 0.1 * w, -clamp(face, -1.5, 1.5) * 0.4 * w, -s * 0.3 * w);
      r.rot('head', -0.05 * w, -clamp(face, -1.2, 1.2) * 0.25 * w, 0);
      quill(r, 0.15 * w, s * 0.35 * w);
      return true;
    }
    case 'attack3': {
      const back = bump(u, 0, 0.24, 0.4);
      const hit = ss(0.28, 0.42, u) * (1 - ss(0.6, 1, u));
      neck(r, -0.75 * back + 1.15 * hit, 0, 0);
      r.rot('head', 0.35 * back - 0.45 * hit, 0, 0);
      r.rot('jaw', 0.4 * bump(u, 0.12, 0.3, 0.46), 0, 0);
      r.rigPos.z += -0.1 * back + 0.3 * hit;
      quill(r, -0.3 * back + 0.75 * hit);
      fins(r, 0.5 * back, 0.3 * back - 0.2 * hit);
      return true;
    }
    case 'cast': {
      // Writes a flourish in the air with the quill.
      const w = ss(0, 0.24, u) * (1 - ss(0.82, 1, u));
      const a = ss(0.16, 0.8, u) * TAU * 1.5;
      neck(r, -0.22 * w + 0.16 * Math.sin(a) * w, 0.2 * Math.cos(a) * w, 0.34 * Math.sin(a) * w);
      r.rot('head', 0.16 * w - 0.14 * Math.sin(a) * w, 0.2 * Math.cos(a) * w, 0.32 * Math.sin(a) * w);
      quill(r, 0.42 * w + 0.12 * Math.cos(a) * w, 0.28 * Math.sin(a + 0.6) * w);
      fins(r, 0.2 * w, 0.45 * w);
      r.rigPos.y += 0.02 * w;
      r.rigScale.y *= 1 + 0.06 * w;
      return true;
    }
    case 'windup': {
      const w = ss(0, 0.4, u);
      const shake = Math.sin(t * 34) * ss(0.35, 0.6, u);
      neck(r, -0.72 * w, 0, 0.015 * shake);
      r.rot('head', 0.5 * w, 0, 0.02 * shake);
      quill(r, -0.12 * w + 0.03 * shake, 0);
      r.rot('quill1', 0.45 * w, 0, 0);
      fins(r, -0.1 * w, 0.5 * w);
      r.rigScale.y *= 1 + 0.07 * w;
      r.rigPos.z -= 0.06 * w;
      return true;
    }
    case 'charge': {
      // Flat as an arrow, only the tail still beats.
      const w = ss(0, 0.16, t);
      for (let i = 0; i < COIL_COUNT; i++) goal[i] = 0.26 * Math.sin(t * 17 - i * 0.62) * (0.3 + i * 0.09);
      steer(r, w);
      r.rot('spine', 0.72 * w, 0, 0);
      r.rot('chest', 0.52 * w, 0, 0);
      r.rot('neck', 0.18 * w, 0, 0);
      r.rot('head', -1.2 * w, 0, 0.05 * Math.sin(t * 17) * w);
      r.rigPos.z += 0.5 * w;
      quill(r, -0.55 * w);
      fins(r, 0.8 * w, -0.1 * w);
      return true;
    }
    case 'leap': {
      const gather = bump(u, 0, 0.14, 0.28);
      const fly = ss(0.14, 0.32, u) * (1 - ss(0.68, 0.88, u));
      const arc = Math.sin(Math.PI * clamp01((u - 0.14) / 0.68));
      for (let i = 0; i < COIL_COUNT; i++) goal[i] = 0.5 * Math.sin(u * 9 - i * 0.6);
      steer(r, fly);
      r.rigScale.y *= 1 - 0.14 * gather;
      r.rigPos.y += 0.36 * arc;
      r.rigPos.z += 0.45 * fly;
      r.rigEuler.x += lerp(-0.5, 0.45, ss(0.2, 0.8, u)) * fly;
      neck(r, 0.7 * fly - 0.25 * gather, 0, 0);
      r.rot('head', -0.55 * fly, 0, 0);
      quill(r, -0.4 * fly);
      fins(r, 0.5 * fly, 0.35 * fly);
      return true;
    }
    case 'dodge': {
      // Slips aside in one wave.
      const w = Math.sin(Math.PI * clamp01(u));
      for (let i = 0; i < COIL_COUNT; i++) goal[i] = 0.8 * Math.sin(u * TAU * 1.5 - i * 0.7);
      steer(r, ss(0, 0.2, u) * (1 - ss(0.75, 1, u)));
      neck(r, 0.7 * w, 0, 0.6 * w * Math.sin(u * TAU));
      r.rot('head', -0.6 * w, 0, -0.3 * w * Math.sin(u * TAU));
      r.rigPos.z += 0.3 * w;
      quill(r, -0.4 * w);
      return true;
    }
    case 'hurt': {
      const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.9, u);
      neck(r, -0.5 * hit, 0.15 * hit, 0.2 * hit);
      r.rot('head', 0.25 * hit, 0.1 * hit, 0.2 * hit);
      r.rigPos.z -= 0.1 * hit;
      r.rigScale.y *= 1 - 0.07 * hit;
      quill(r, 0.3 * hit, 0.3 * hit);
      fins(r, 0.4 * hit, -0.4 * hit);
      r.eyeOpen = 1 - 0.75 * hit;
      return true;
    }
    case 'stun': {
      const w = ss(0, 0.3, t);
      const a = t * 3.1;
      neck(r, (0.3 + 0.24 * Math.cos(a)) * w, 0, 0.42 * Math.sin(a) * w);
      r.rot('head', 0.24 * w, 0.2 * Math.cos(a) * w, 0.24 * Math.sin(a + 0.7) * w);
      quill(r, 0.2 * w, 0.3 * Math.sin(a - 0.8) * w);
      fins(r, 0.2 * w, -0.55 * w);
      r.eyeOpen = 1 - 0.6 * w;
      return true;
    }
    case 'happy': {
      const w = ss(0, 0.14, u) * (1 - ss(0.86, 1, u));
      const a = u * TAU * 2;
      r.rigEuler.y += TAU * ss(0.1, 0.85, u);
      r.rigPos.y += 0.14 * w * Math.abs(Math.sin(a));
      r.rigScale.y *= 1 + 0.05 * w * Math.sin(a * 2);
      neck(r, -0.1 * w, 0, 0.3 * w * Math.sin(a));
      r.rot('head', -0.08 * w, 0, 0.25 * w * Math.sin(a + 0.5));
      r.rot('jaw', 0.25 * w, 0, 0);
      quill(r, 0, 0.35 * w * Math.sin(a - 0.6));
      fins(r, 0, 0.5 * w * Math.sin(a * 2));
      r.eyeOpen = 1 - 0.82 * w;
      return true;
    }
    case 'faint': {
      const f = ss(0.05, 0.65, u);
      for (let i = 0; i < COIL_COUNT; i++) goal[i] = 0.9 - i * 0.2;
      steer(r, 0.65 * f);
      r.rot('spine', 1.0 * f, 0, 0.1 * f);
      r.rot('chest', 0.9 * f, 0, 0.1 * f);
      r.rot('neck', 0.12 * f, 0.1 * f, 0.1 * f);
      r.rot('head', -1.7 * f, 0.1 * f, 0.62 * f);
      quill(r, -0.3 * f, 0.7 * f);
      fins(r, 0.3 * f, -0.5 * f);
      r.eyeOpen = 1 - 0.96 * ss(0, 0.45, u);
      return true;
    }
  }
  return false;
}

function serpentRest(r: PoseRig, name: 'sleep' | 'sit', at: number): void {
  const t = r.time;
  const breath = Math.sin(t * 1.4);
  r.plantMode = 'none';
  for (let i = 0; i < COIL_COUNT; i++) now[i] = coiled(i);
  applyHeadings(r, null, now, 1);
  r.rigScale.y *= 1 + 0.018 * breath;
  if (name === 'sit') {
    neck(r, -0.04 + 0.03 * breath, 0, 0.05 * Math.sin(t * 0.8));
    r.rot('head', -0.16 + 0.03 * breath, 0.14 * Math.sin(t * 0.5), 0.1 * Math.sin(t * 0.7));
    quill(r, 0, 0.06 * Math.sin(t * 1.1));
    fins(r, 0.06 * breath, 0.08 * breath);
    return;
  }
  // The neck winds round once more and lays the head on the coil.
  r.rot('spine', 0.05, 0.75, 0);
  r.rot('chest', 0.72, 0.6, 0);
  r.rot('neck', 0.85, 0.05, 0);
  r.rot('head', -0.95 + 0.02 * breath, 0.2, 0.22);
  quill(r, -0.7 + 0.03 * breath, 0.1);
  fins(r, 0.3, -0.35);
  r.eyeOpen = 1 - 0.96 * ss(0, 0.5, at);
}

// ---------------------------------------------------------------------------
// Glyphstone
// ---------------------------------------------------------------------------

function fist(r: PoseRig, s: number, swing: number, out: number, bend: number, wrist = 0): void {
  const side = s > 0 ? 'L' : 'R';
  r.rot(`fore${side}Upper`, -swing, 0, s * out);
  r.rot(`fore${side}Lower`, -bend, 0, 0);
  r.rot(`fore${side}Paw`, wrist, 0, 0);
  r.rot(`slab${side}`, -swing * 0.12, 0, s * out * 0.35);
}

function squat(r: PoseRig, d: number): void {
  for (const side of ['L', 'R']) {
    r.rot(`hind${side}Upper`, -d, 0, 0);
    r.rot(`hind${side}Lower`, 2 * d, 0, 0);
    r.rot(`hind${side}Paw`, -d, 0, 0);
  }
}

function golemBase(r: PoseRig, dt: number): void {
  const t = r.time;
  const sp = r.speed;
  r.gaitPhase += dt * TAU * 1.5 * (0.5 + 0.5 * sp) * (sp > 0.01 ? 1 : 0);
  const p = r.gaitPhase;
  const s = Math.sin(p);
  const breath = Math.sin(t * 1.5);
  const thud = Math.pow(Math.abs(Math.cos(p)), 5) * sp;
  // Each tablet settles a moment after the one below.
  r.rot('spine', 0.012 * breath + 0.05 * sp, 0.1 * sp * s, 0.02 * Math.sin(t * 0.8) - 0.05 * sp * s);
  r.rot(
    'chest',
    0.015 * Math.sin(t * 1.5 - 0.5) + 0.06 * sp,
    0.12 * sp * s,
    0.018 * Math.sin(t * 0.8 - 0.5) - 0.04 * sp * s
  );
  r.rot(
    'head',
    -0.24 - 0.08 * sp + 0.02 * breath + 0.08 * thud,
    0.09 * Math.sin(t * 0.5) - 0.16 * sp * s + clamp(r.turn * 0.1, -0.25, 0.25),
    0.045 * Math.sin(t * 0.7)
  );
  fist(r, 1, 0.03 * breath + 0.75 * sp * s, 0.06 + 0.04 * breath + 0.1 * sp, 0.1 + 0.35 * sp);
  fist(r, -1, 0.03 * breath - 0.75 * sp * s, 0.06 + 0.04 * breath + 0.1 * sp, 0.1 + 0.35 * sp);
  for (const side of ['L', 'R']) {
    const k = side === 'L' ? -s : s;
    const lift = Math.max(0, side === 'L' ? -Math.cos(p) : Math.cos(p));
    r.rot(`hind${side}Upper`, -0.62 * sp * k - 0.45 * sp * lift, 0, 0);
    r.rot(`hind${side}Lower`, 0.8 * sp * lift, 0, 0);
    r.rot(`hind${side}Paw`, 0.4 * sp * k, 0, 0);
  }
  r.rigEuler.x += 0.05 * sp;
  r.rigEuler.z += 0.085 * sp * s - clamp(r.turn * 0.04, -0.12, 0.12) * sp;
  r.plantLift = 0.06 * sp * Math.abs(s);
  r.rigScale.y *= 1 - 0.05 * thud;
}

function golemAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  switch (name) {
    case 'attack1':
    case 'attack2': {
      const s = name === 'attack1' ? -1 : 1;
      const back = bump(u, 0, 0.24, 0.38);
      const hit = ss(0.27, 0.4, u) * (1 - ss(0.58, 1, u));
      fist(r, s, -0.9 * back + 1.55 * hit, 0.25 * back - 0.1 * hit, 0.85 * back + 0.05 * hit);
      fist(r, -s, 0.35 * back - 0.4 * hit, 0.15, 0.4 * back);
      r.rot('spine', 0.1 * hit, s * (0.25 * back - 0.32 * hit), 0);
      r.rot('chest', 0.08 * hit, s * (0.35 * back - 0.45 * hit), 0);
      r.rot('head', 0, -s * (0.45 * back - 0.55 * hit), 0);
      r.rigPos.z += -0.06 * back + 0.24 * hit;
      r.rigEuler.x += 0.1 * hit;
      squat(r, 0.15 * back + 0.25 * hit);
      return true;
    }
    case 'attack3': {
      const up = bump(u, 0, 0.27, 0.41);
      const slam = ss(0.3, 0.41, u) * (1 - ss(0.62, 1, u));
      for (const s of [1, -1]) fist(r, s, 2.75 * up + 0.95 * slam, 0.12 * up, 0.25 * up - 0.05 * slam);
      r.rot('spine', -0.15 * up + 0.3 * slam, 0, 0);
      r.rot('chest', -0.15 * up + 0.28 * slam, 0, 0);
      r.rot('head', -0.1 * up - 0.25 * slam, 0, 0);
      squat(r, 0.62 * slam);
      r.rigScale.y *= 1 + 0.05 * up - 0.06 * slam;
      return true;
    }
    case 'cast': {
      // Both fists knocked together, then opened with the runes held out.
      const knock = bump(u, 0.02, 0.2, 0.36);
      const open = ss(0.3, 0.46, u) * (1 - ss(0.8, 1, u));
      for (const s of [1, -1])
        fist(r, s, 1.35 * knock + 1.35 * open, -0.42 * knock + 0.75 * open, 0.2 * knock, -0.4 * open);
      r.rot('chest', -0.12 * open, 0, 0);
      r.rot('head', 0.1 * knock - 0.16 * open, 0, 0);
      squat(r, 0.25 * knock);
      r.rigScale.y *= 1 + 0.04 * open;
      return true;
    }
    case 'windup': {
      const w = ss(0, 0.4, u);
      const shake = Math.sin(t * 36) * ss(0.35, 0.6, u);
      fist(r, 1, 2.6 * w, 0.18 * w, 0.4 * w);
      fist(r, -1, 2.6 * w, 0.18 * w, 0.4 * w);
      r.rot('spine', -0.14 * w, 0, 0.012 * shake);
      r.rot('chest', -0.16 * w, 0, 0.012 * shake);
      r.rot('head', 0.04 * w, 0, 0);
      r.rigPos.z -= 0.06 * w;
      squat(r, 0.3 * w);
      return true;
    }
    case 'charge': {
      const p = t * TAU * 2.3;
      const s = Math.sin(p);
      const w = ss(0, 0.12, t);
      for (const k of [1, -1]) {
        fist(r, k, 1.15 * w + 0.12 * s * k, -0.18 * w, 0.95 * w);
        const side = k > 0 ? 'L' : 'R';
        r.rot(`hind${side}Upper`, (0.7 * s * k - 0.2) * w, 0, 0);
        r.rot(`hind${side}Lower`, 0.6 * Math.max(0, Math.cos(p) * k) * w, 0, 0);
      }
      r.rot('spine', 0.22 * w, 0.08 * s, 0);
      r.rot('chest', 0.26 * w, 0, 0);
      r.rot('head', -0.12 * w, 0, 0);
      r.rigEuler.z += 0.07 * s * w;
      r.plantLift = 0.05 * Math.abs(s);
      return true;
    }
    case 'leap': {
      const gather = bump(u, 0, 0.16, 0.3);
      const fly = ss(0.18, 0.34, u) * (1 - ss(0.66, 0.82, u));
      const land = bump(u, 0.7, 0.82, 1);
      const arc = Math.sin(Math.PI * clamp01((u - 0.16) / 0.64));
      if (arc > 0.02) r.plantMode = 'none';
      r.rigPos.y += 0.34 * arc;
      squat(r, 0.75 * gather + 0.5 * fly + 0.7 * land);
      for (const s of [1, -1]) fist(r, s, -0.6 * gather + 1.9 * fly + 0.5 * land, 0.35 * fly + 0.2 * land, 0.2 * fly);
      r.rot('chest', 0.15 * gather + 0.2 * land, 0, 0);
      r.rigScale.y *= 1 - 0.06 * gather + 0.04 * fly - 0.08 * land;
      return true;
    }
    case 'dodge': {
      // Rolls over its own shoulder like a tumbling brick.
      const w = ss(0, 0.14, u) * (1 - ss(0.84, 1, u));
      r.plantMode = 'mesh';
      r.rigEuler.x += TAU * ss(0.06, 0.92, u);
      squat(r, 0.95 * w);
      for (const s of [1, -1]) fist(r, s, 0.85 * w, -0.16 * w, 0.9 * w);
      r.rot('head', 0.42 * w, 0, 0);
      return true;
    }
    case 'hurt': {
      const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.9, u);
      r.rigEuler.x -= 0.16 * hit;
      r.rigPos.z -= 0.12 * hit;
      r.rot('spine', -0.06 * hit, 0.1 * hit, 0.07 * hit);
      r.rot('chest', -0.06 * hit, 0.1 * hit, -0.09 * hit);
      r.rot('head', -0.08 * hit, -0.16 * hit, 0.14 * hit);
      for (const s of [1, -1]) fist(r, s, 0.6 * hit, 0.4 * hit, 0.5 * hit);
      r.eyeOpen = 1 - 0.75 * hit;
      return true;
    }
    case 'stun': {
      const a = t * 2.8;
      const w = ss(0, 0.25, t);
      r.rot('spine', 0.08 * w, 0, 0.09 * Math.sin(a) * w);
      r.rot('chest', 0.1 * w, 0, 0.1 * Math.sin(a - 0.6) * w);
      r.rot('head', 0.26 * w, 0.18 * Math.cos(a) * w, 0.16 * Math.sin(a - 1.2) * w);
      for (const s of [1, -1]) fist(r, s, 0.25 * w + 0.1 * Math.sin(a + s), 0.05, 0.15 * w);
      squat(r, 0.3 * w);
      r.eyeOpen = 1 - 0.62 * w;
      return true;
    }
    case 'happy': {
      const w = ss(0, 0.14, u) * (1 - ss(0.86, 1, u));
      const hop = Math.abs(Math.sin(u * TAU * 1.5));
      for (const s of [1, -1]) fist(r, s, 2.35 * w, (0.4 + 0.2 * Math.sin(u * TAU * 3)) * w, 0.4 * w);
      r.rigEuler.y += TAU * ss(0.12, 0.84, u);
      r.plantLift = 0.24 * hop * w;
      r.rot('head', -0.06 * w, 0, 0.14 * Math.sin(u * TAU * 3) * w);
      squat(r, 0.4 * (1 - hop) * w);
      r.eyeOpen = 1 - 0.72 * w;
      return true;
    }
    case 'faint': {
      // Sits down hard and slumps, tablet by tablet.
      const drop = ss(0.04, 0.4, u);
      r.plantMode = 'mesh';
      seated(r, drop);
      r.rot('spine', 0.16 * ss(0.3, 0.6, u), 0, 0.05 * drop);
      r.rot('chest', 0.24 * ss(0.4, 0.7, u), 0, 0.08 * drop);
      r.rot('head', 0.62 * ss(0.5, 0.85, u), 0, 0.14 * ss(0.5, 0.85, u));
      for (const s of [1, -1]) fist(r, s, 0.4 * drop, 0.24 * drop, 0.1 * drop);
      r.eyeOpen = 1 - 0.96 * ss(0.3, 0.8, u);
      return true;
    }
  }
  return false;
}

function seated(r: PoseRig, w: number): void {
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    r.rot(`hind${side}Upper`, -1.42 * w, s * 0.28 * w, 0);
    r.rot(`hind${side}Lower`, 0.12 * w, 0, 0);
    r.rot(`hind${side}Paw`, -0.1 * w, 0, 0);
  }
}

function golemRest(r: PoseRig, name: 'sleep' | 'sit', at: number): void {
  const t = r.time;
  const breath = Math.sin(t * 1.3);
  r.plantMode = 'mesh';
  r.plantPose = true;
  seated(r, 1);
  r.rigScale.y *= 1 + 0.012 * breath;
  if (name === 'sit') {
    r.rot('chest', 0.03 + 0.015 * breath, 0, 0.02 * Math.sin(t * 0.7));
    r.rot('head', -0.2 + 0.02 * breath, 0.14 * Math.sin(t * 0.55), 0.06 * Math.sin(t * 0.8));
    for (const s of [1, -1]) fist(r, s, 0.42, 0.08, 0.2);
    return;
  }
  r.rot('spine', 0.1, 0, 0.02);
  r.rot('chest', 0.16 + 0.02 * breath, 0, 0.03);
  r.rot('head', 0.42 + 0.03 * breath, 0.05, 0.1);
  for (const s of [1, -1]) fist(r, s, 0.5, -0.04, 0.35);
  r.eyeOpen = 1 - 0.96 * ss(0, 0.5, at);
}

// ---------------------------------------------------------------------------
// Foldwing
// ---------------------------------------------------------------------------

/** Paper does not flow: it is up, snaps down, and stays. */
const snap = (p: number): number => {
  const s = Math.sin(p);
  return Math.sign(s) * Math.pow(Math.abs(s), 0.55);
};

/** Shows one of the three foldings: 0 crane, 1 boat, 2 open sheet; `k` is how far the change has gone. */
function refold(r: PoseRig, to: 1 | 2, k: number): void {
  const old = 1 - ss(0.25, 0.55, k);
  const fresh = ss(0.45, 0.85, k);
  const pop = 1 + 0.16 * Math.sin(Math.PI * clamp01((k - 0.5) / 0.5));
  r.scaleBone('hips', Math.max(0.0005, old));
  r.scaleBone('boat', to === 1 ? Math.max(0.0005, fresh * pop) : 0.0005);
  r.scaleBone('sheet', to === 2 ? Math.max(0.0005, fresh * pop) : 0.0005);
}

function paperWings(r: PoseRig, lift: number, mid: number, tip: number, sweep = 0): void {
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    r.rot(`wing${side}1`, 0, s * sweep, s * lift);
    r.rot(`wing${side}2`, 0, 0, s * mid);
    r.rot(`wing${side}3`, 0, 0, s * tip);
  }
}

function ribbon(r: PoseRig, x: number, phase: number, amp: number): void {
  r.rot('ribbon1', x + amp * Math.sin(phase), 0, amp * 0.8 * Math.sin(phase * 0.8 + 0.4));
  r.rot('ribbon2', x * 0.6 + amp * 1.3 * Math.sin(phase - 0.9), 0, amp * Math.sin(phase * 0.8 - 0.4));
  r.rot('ribbon3', x * 0.4 + amp * 1.6 * Math.sin(phase - 1.8), 0, amp * 1.2 * Math.sin(phase * 0.8 - 1.2));
}

/** The idle beat, kept so that a held pose can take it out again. */
const beatOf = (r: PoseRig): number => snap(r.wingPhase) * (0.4 + 0.12 * r.speed);

function craneBase(r: PoseRig, dt: number): void {
  const t = r.time;
  const sp = r.speed;
  r.plantMode = 'none';
  r.wingPhase += dt * TAU * (0.85 + 0.9 * sp);
  const p = r.wingPhase;
  const beat = beatOf(r);
  r.scaleBone('boat', 0.0005);
  r.scaleBone('sheet', 0.0005);
  r.rigPos.y += 0.1 - 0.07 * Math.sin(p - 0.7) + 0.05 * sp;
  r.rigPos.x += 0.03 * Math.sin(t * 0.8);
  r.rigEuler.x += 0.2 * sp + 0.025 * Math.sin(p - 0.9);
  r.rigEuler.z += 0.03 * Math.sin(t * 0.8 + 0.6) - clamp(r.turn * 0.12, -0.36, 0.36) * sp;
  paperWings(r, beat, beat * 0.55, beat * 0.4, 0.12 * sp);
  r.rot('neck', 0.05 * Math.sin(p - 1.2) + 0.2 * sp, 0, 0);
  r.rot(
    'head',
    -0.12 - 0.36 * sp - 0.05 * Math.sin(p - 1.4),
    0.12 * snap(t * 0.55) + clamp(r.turn * 0.12, -0.3, 0.3),
    0.04 * Math.sin(t * 0.9)
  );
  r.rot('tail1', 0.06 * Math.sin(p - 1.6) - 0.1 * sp, 0, 0);
  ribbon(r, 0.55 * sp, t * 2.6 + p * 0.3, 0.13 + 0.06 * sp);
}

/** Holds the wings at an angle of their own, `w` of the way out of the idle beat. */
function holdWings(r: PoseRig, w: number, lift: number, mid: number, tip: number, sweep = 0): void {
  const b = beatOf(r) * w;
  paperWings(r, lift * w - b, mid * w - b * 0.55, tip * w - b * 0.4, sweep * w);
}

function craneAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  switch (name) {
    case 'attack1':
    case 'attack2': {
      const s = name === 'attack1' ? -1 : 1;
      const back = bump(u, 0, 0.22, 0.36);
      const hit = ss(0.26, 0.4, u) * (1 - ss(0.56, 1, u));
      const side = s > 0 ? 'L' : 'R';
      holdWings(r, Math.max(back, hit), 0.1, 0, 0);
      r.rot(`wing${side}1`, 0, s * (0.55 * back - 1.0 * hit), s * (0.75 * back - 0.5 * hit));
      r.rot(`wing${side}2`, 0, s * (0.2 * back - 0.4 * hit), s * (0.4 * back - 0.2 * hit));
      r.rigEuler.y += s * (0.45 * back - 0.7 * hit);
      r.rigEuler.z += s * (0.12 * back - 0.25 * hit);
      r.rigPos.z += 0.2 * hit;
      r.rot('head', 0, -s * (0.35 * back - 0.5 * hit), 0);
      return true;
    }
    case 'attack3': {
      // A stab with the beak.
      const back = bump(u, 0, 0.24, 0.38);
      const hit = ss(0.28, 0.4, u) * (1 - ss(0.56, 1, u));
      holdWings(r, Math.max(back, hit), 0.7 * back + 0.35 * hit, 0.3, 0.2, 0.3 * hit);
      r.rot('neck', -0.62 * back + 0.85 * hit, 0, 0);
      r.rot('head', 0.42 * back - 0.5 * hit, 0, 0);
      r.rigPos.z += -0.12 * back + 0.35 * hit;
      r.rigEuler.x += -0.14 * back + 0.2 * hit;
      return true;
    }
    case 'cast': {
      const open = bump(u, 0, 0.28, 0.44);
      const clap = ss(0.34, 0.46, u) * (1 - ss(0.72, 1, u));
      holdWings(
        r,
        Math.max(open, clap),
        1.0 * open - 0.55 * clap,
        0.4 * open - 0.3 * clap,
        0.3 * open - 0.25 * clap,
        -0.3 * open + 0.1 * clap
      );
      r.rigPos.y += 0.2 * open + 0.1 * clap;
      r.rigEuler.x += -0.42 * open + 0.06 * clap;
      r.rot('neck', -0.2 * open + 0.1 * clap, 0, 0);
      r.rot('head', -0.1 * open, 0, 0);
      ribbon(r, 0.4 * clap, t * 9, 0.14 * clap);
      return true;
    }
    case 'windup': {
      const w = ss(0, 0.4, u);
      const shake = Math.sin(t * 42) * ss(0.3, 0.6, u);
      holdWings(r, w, 0.95 + 0.02 * shake, 0.45, 0.35, 0.35);
      r.rigPos.y += 0.14 * w;
      r.rigEuler.x -= 0.2 * w;
      r.rot('neck', -0.38 * w, 0, 0);
      r.rot('head', 0.5 * w, 0, 0.02 * shake);
      return true;
    }
    case 'charge': {
      // A dart: wings swept back, neck out.
      const w = ss(0, 0.14, t);
      const f = Math.sin(t * 34) * 0.03;
      holdWings(r, w, -0.12 + f, 0.05 + f, 0.1, 0.95);
      r.rot('neck', 0.8 * w, 0, 0);
      r.rot('head', -0.72 * w, 0, 0);
      r.rot('tail1', -0.55 * w, 0, 0);
      r.rigEuler.x += 0.1 * w;
      r.rigEuler.z += 0.12 * Math.sin(t * 8) * w;
      ribbon(r, 1.0 * w, t * 20, 0.12 * w);
      return true;
    }
    case 'leap': {
      const gather = bump(u, 0, 0.14, 0.28);
      const fly = ss(0.16, 0.32, u) * (1 - ss(0.7, 0.9, u));
      holdWings(r, Math.max(gather, fly), 0.85 * gather + 0.1 * fly, 0.3 * gather, 0.2 * gather, 0.35 * fly);
      r.rigPos.y += -0.06 * gather + 0.42 * Math.sin(Math.PI * clamp01((u - 0.14) / 0.72));
      r.rigEuler.x += lerp(-0.4, 0.4, ss(0.2, 0.8, u)) * fly;
      r.rot('neck', 0.4 * fly, 0, 0);
      return true;
    }
    case 'dodge': {
      // Flat as a page: everything lies in one plane and slides away under the blow.
      const w = ss(0, 0.13, u) * (1 - ss(0.82, 1, u));
      holdWings(r, w, -0.2, 0.18, 0.05, 0.1);
      r.rot('neck', 1.0 * w, 0, 0);
      r.rot('head', -0.75 * w, 0, 0);
      r.rot('tail1', -0.65 * w, 0, 0);
      r.rigScale.y *= 1 - 0.93 * w;
      r.rigScale.x *= 1 + 0.08 * w;
      r.rigScale.z *= 1 + 0.08 * w;
      r.rigPos.y += 0.1 * w;
      r.rigEuler.y += TAU * ss(0.08, 0.9, u);
      return true;
    }
    case 'hurt': {
      const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.9, u);
      holdWings(r, hit, 0.6, -0.9, -0.6, -0.3);
      r.rigScale.z *= 1 - 0.14 * hit;
      r.rigPos.z -= 0.16 * hit;
      r.rigEuler.x -= 0.25 * hit;
      r.rot('neck', -0.35 * hit, 0.2 * hit, 0.15 * hit);
      r.rot('head', 0.35 * hit, 0.2 * hit, 0.25 * hit);
      r.eyeOpen = 1 - 0.7 * hit;
      return true;
    }
    case 'stun': {
      const w = ss(0, 0.3, t);
      const a = t * 3;
      holdWings(r, w, -0.52 + 0.04 * Math.sin(a), -0.35, -0.25, -0.1);
      r.rigPos.y += 0.1 * w;
      r.rigEuler.z += 0.12 * Math.sin(a) * w;
      r.rot('neck', (0.35 + 0.1 * Math.cos(a)) * w, 0, 0.3 * Math.sin(a) * w);
      r.rot('head', 0.4 * w, 0.2 * Math.cos(a) * w, 0.25 * Math.sin(a + 0.6) * w);
      r.eyeOpen = 1 - 0.6 * w;
      return true;
    }
    case 'happy': {
      const w = ss(0, 0.12, u) * (1 - ss(0.88, 1, u));
      const f = snap(u * TAU * 4) * 0.6;
      holdWings(r, w, 0.25 + f, 0.2 + f * 0.5, 0.1 + f * 0.4);
      r.rigEuler.y += TAU * ss(0.1, 0.86, u);
      r.rigPos.y += 0.26 * Math.sin(Math.PI * u) * w;
      r.rot('neck', -0.2 * w, 0, 0.2 * Math.sin(u * TAU * 2) * w);
      r.rot('head', -0.1 * w, 0, 0.2 * Math.sin(u * TAU * 2 + 0.6) * w);
      r.eyeOpen = 1 - 0.8 * w;
      return true;
    }
    case 'faint': {
      // Comes undone fold by fold and drifts down as a sheet.
      const w = ss(0, 0.3, u);
      holdWings(r, w, 0.1, 0.1, 0.05);
      r.rigScale.y *= 1 - 0.7 * bump(u, 0.05, 0.34, 0.6);
      refold(r, 2, clamp01((u - 0.08) / 0.55));
      const air = 1 - ss(0.4, 1, u);
      r.rigPos.y *= air;
      r.rigPos.y += 0.42 * air * ss(0.05, 0.3, u);
      r.rigEuler.z = 0.32 * Math.sin(u * 9) * air;
      r.rigEuler.x = 0.2 * Math.cos(u * 8) * air;
      r.eyeOpen = 1 - 0.96 * ss(0, 0.25, u);
      return true;
    }
  }
  return false;
}

function craneRest(r: PoseRig, name: 'sleep' | 'sit', at: number): void {
  const t = r.time;
  const breath = Math.sin(t * 1.3);
  r.plantMode = 'none';
  r.scaleBone('boat', 0.0005);
  r.scaleBone('sheet', 0.0005);
  if (name === 'sleep') {
    refold(r, 1, clamp01(at / 0.9));
    r.rigEuler.z += 0.045 * Math.sin(t * 1.1);
    r.rigEuler.x += 0.03 * Math.sin(t * 0.8 + 1);
    r.rigPos.y += 0.02 + 0.012 * breath;
    r.rigScale.y *= 1 + 0.02 * breath;
    r.eyeOpen = 0.04;
    return;
  }
  r.rigPos.y -= 0.465;
  paperWings(r, 0.55 + 0.04 * breath, 0.3, 0.2 + 0.04 * breath, 0.45);
  r.rot('neck', -0.06, 0, 0);
  r.rot('head', -0.06 + 0.03 * breath, 0.3 * snap(t * 0.5), 0.05 * Math.sin(t * 0.8));
  r.rot('tail1', 0.05 * breath, 0, 0);
  ribbon(r, 0.1, t * 1.8, 0.07);
}

// ---------------------------------------------------------------------------
// The Reader
// ---------------------------------------------------------------------------

const GOWN = ['gownF', 'gownFL', 'gownL', 'gownBL', 'gownB', 'gownBR', 'gownR', 'gownFR'] as const;

function robe(r: PoseRig, flare: number, sway: number, drag: number): void {
  const t = r.time;
  for (let k = 0; k < GOWN.length; k++) {
    const a = (k / GOWN.length) * TAU;
    const w = flare + sway * Math.sin(t * 1.05 + k * 1.9);
    r.rot(GOWN[k], -Math.cos(a) * w + drag, 0, Math.sin(a) * w);
  }
}

function sleeve(r: PoseRig, s: number, swing: number, out: number, bend: number, wrist = 0, turn = 0): void {
  const side = s > 0 ? 'L' : 'R';
  r.rot(`fore${side}Upper`, -swing, -s * turn, s * out);
  r.rot(`fore${side}Lower`, -bend, 0, 0);
  r.rot(`fore${side}Paw`, wrist, 0, 0);
}

function fingers(r: PoseRig, curl: number): void {
  r.rot('clawL', curl, 0, 0);
  r.rot('clawR', curl, 0, 0);
}

function beard(r: PoseRig, x: number, z: number): void {
  const t = r.time;
  r.rot('beard1', x * 0.4 + 0.02 * Math.sin(t * 0.9), 0, z * 0.4 + 0.025 * Math.sin(t * 0.7));
  r.rot('beard2', x * 0.6 + 0.045 * Math.sin(t * 0.9 - 0.9), 0, z * 0.6 + 0.05 * Math.sin(t * 0.7 - 0.8));
  r.rot('beard3', x * 0.6 + 0.08 * Math.sin(t * 0.9 - 1.8), 0, z * 0.6 + 0.09 * Math.sin(t * 0.7 - 1.6));
}

function hood(r: PoseRig, x: number, z: number): void {
  const t = r.time;
  r.rot('hood1', x + 0.025 * Math.sin(t * 0.8), 0, z + 0.03 * Math.sin(t * 0.6));
  r.rot('hood2', x * 0.6, 0, z + 0.13 * Math.sin(t * 1.1));
}

/** Closes the covers round the pages and lays the shut book down flat with its front up. */
function covers(r: PoseRig, shut: number): void {
  const a = 1.37 * ss(0, 0.75, shut);
  const roll = ss(0.3, 1, shut);
  r.rot('bookL', 0, 0, a);
  r.rot('bookR', 0, 0, -a);
  r.rot('leaf', 0, 0, a);
  // Shut away between the covers, the loose leaf would poke out behind.
  r.scaleBone('leaf', Math.max(0.001, 1 - ss(0.2, 0.6, shut)));
  r.bookSpread += PAGE_THICKNESS * ss(0, 0.75, shut);
  r.rot('book', 0.16 * roll, 0, -1.5 * roll);
  r.shift(-0.52 * roll, 0.12 * roll, 0);
}

function keeperBase(r: PoseRig, dt: number): void {
  const t = r.time;
  const sp = r.speed;
  r.plantMode = 'none';
  r.gaitPhase += dt * TAU * 0.5 * sp;
  const breath = Math.sin(t * 0.85);
  const step = Math.sin(r.gaitPhase);
  const nod = Math.sin(t * 0.43);
  const wake = r.awake;
  r.rigPos.y += 0.05 + 0.045 * Math.sin(t * 0.7) + 0.04 * sp * Math.abs(step);
  r.rigEuler.x += 0.09 * sp;
  r.rigEuler.z += 0.03 * sp * step - clamp(r.turn * 0.04, -0.12, 0.12) * sp;
  r.rigScale.y *= 1 + 0.012 * breath;
  r.rot('spine', 0.015 * breath, 0.04 * sp * step, 0);
  r.rot('chest', 0.025 * breath, 0.05 * sp * step, 0.012 * nod);
  // Asleep his head sinks slowly and rights itself.
  r.rot('neck', (0.05 + 0.05 * nod) * (1 - wake), 0, 0.02 * nod);
  r.rot(
    'head',
    -0.24 + (0.1 + 0.07 * nod) * (1 - wake) - 0.05 * wake + 0.02 * breath,
    0.06 * Math.sin(t * 0.31) * (0.4 + wake),
    0.05 * nod * (1 - wake)
  );
  beard(r, 0.18 * sp, 0.04 * sp * step);
  hood(r, -0.08 * sp, 0.03 * breath);
  robe(r, 0.01, 0.035 + 0.02 * sp, 0.18 * sp);
  sleeve(r, 1, 0.02 * breath, 0.02 * breath, 0.02 * breath);
  sleeve(r, -1, 0.02 * breath, 0.02 * breath, 0.02 * breath);
  fingers(r, 0.04 * Math.sin(t * 0.8));
  r.shift(0, 0.05 * Math.sin(t * 0.9 - 0.5) + 0.02 * breath, 0);
  r.rot('book', 0.03 * Math.sin(t * 0.7), 0, 0.02 * Math.sin(t * 0.55));
  covers(r, r.shut);
  if (r.shut > 0.01) {
    // Closed, it is half as wide: the hands come together round it.
    sleeve(r, 1, 0.05 * r.shut, -0.3 * r.shut, 0, 0, 0.3 * r.shut);
    sleeve(r, -1, 0.05 * r.shut, -0.3 * r.shut, 0, 0, 0.3 * r.shut);
  }
}

function keeperAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  switch (name) {
    case 'attack1': {
      // Lifts the whole book and drops it.
      const up = bump(u, 0, 0.28, 0.42);
      const slam = ss(0.31, 0.41, u) * (1 - ss(0.62, 1, u));
      for (const s of [1, -1]) sleeve(r, s, 1.25 * up - 0.42 * slam, 0.1 * up, 0.2 * up - 0.3 * slam);
      r.shift(0, 1.45 * up - 1.55 * slam, -0.25 * up + 0.35 * slam);
      r.rot('book', -0.5 * up + 0.22 * slam, 0, 0);
      r.rot('spine', -0.1 * up + 0.24 * slam, 0, 0);
      r.rot('chest', -0.1 * up + 0.24 * slam, 0, 0);
      r.rot('head', -0.04 * up - 0.22 * slam, 0, 0);
      r.rigPos.y += 0.15 * up - 0.15 * slam;
      beard(r, 0.3 * up - 0.4 * slam, 0);
      hood(r, 0.18 * up - 0.3 * slam, 0);
      robe(r, 0.1 * slam, 0, 0);
      return true;
    }
    case 'attack2': {
      // One hand draws back and sweeps the pages out of the book.
      const back = bump(u, 0, 0.24, 0.38);
      const hit = ss(0.28, 0.42, u) * (1 - ss(0.6, 1, u));
      sleeve(
        r,
        1,
        0.55 * back + 0.35 * hit,
        0.75 * back - 0.2 * hit,
        0.35 * back,
        -0.3 * back,
        -0.7 * back + 0.75 * hit
      );
      sleeve(r, -1, 0, 0.05 * hit, 0);
      r.rot('spine', 0.05 * hit, 0.2 * back - 0.24 * hit, 0);
      r.rot('chest', 0.06 * hit, 0.24 * back - 0.3 * hit, 0);
      r.rot('head', 0, -0.2 * back + 0.25 * hit, 0);
      r.rot('book', -0.35 * hit, 0.25 * back - 0.2 * hit, 0.22 * back - 0.12 * hit);
      r.shift(0, 0.2 * hit, 0.12 * hit);
      r.rot('leaf', 0, 0, 2.6 * ss(0.28, 0.5, u) * (1 - ss(0.9, 1, u)));
      fingers(r, -0.4 * back);
      hood(r, 0, 0.2 * back - 0.25 * hit);
      return true;
    }
    case 'attack3': {
      const up = bump(u, 0, 0.3, 0.43);
      const slam = ss(0.32, 0.43, u) * (1 - ss(0.62, 1, u));
      for (const s of [1, -1])
        sleeve(r, s, 1.65 * up - 0.5 * slam, 0.55 * up + 0.22 * slam, 0.3 * up - 0.45 * slam, 0.25 * slam);
      r.shift(0, -0.1 * up + 0.3 * slam, -0.12 * up - 0.1 * slam);
      r.rot('spine', -0.12 * up + 0.22 * slam, 0, 0);
      r.rot('chest', -0.14 * up + 0.22 * slam, 0, 0);
      r.rot('head', -0.1 * up - 0.2 * slam, 0, 0);
      r.rigPos.y += 0.25 * up - 0.2 * slam;
      fingers(r, -0.5 * up + 0.3 * slam);
      beard(r, 0.3 * up - 0.35 * slam, 0);
      hood(r, 0.22 * up - 0.3 * slam, 0);
      robe(r, 0.12 * slam, 0, 0);
      return true;
    }
    case 'cast': {
      // Holds the book high and reads along, nodding to the words.
      const w = ss(0, 0.3, u) * (1 - ss(0.82, 1, u));
      const nod = Math.sin(t * 6.5) * w;
      for (const s of [1, -1]) sleeve(r, s, 0.52 * w, 0.02 * w, 0.12 * w, -0.1 * w);
      r.shift(0, 0.62 * w, -0.06 * w);
      r.rot('book', 0.24 * w, 0, 0.02 * nod);
      r.rot('chest', -0.06 * w, 0, 0);
      r.rot('head', -0.05 * w + 0.09 * nod, 0, 0.03 * nod);
      r.rigPos.y += 0.16 * w;
      beard(r, 0.1 * w - 0.12 * nod, 0);
      hood(r, 0.12 * nod, 0);
      robe(r, 0.06 * w, 0.05 * w, 0);
      return true;
    }
    case 'windup': {
      // Licks a finger, then turns the page.
      const lick = bump(u, 0, 0.3, 0.56);
      const turn = ss(0.48, 0.92, u);
      sleeve(
        r,
        1,
        1.15 * lick + 0.2 * bump(u, 0.45, 0.7, 1),
        -0.25 * lick,
        1.05 * lick,
        0.35 * lick,
        0.55 * lick + 0.95 * bump(u, 0.45, 0.72, 1)
      );
      r.rot('head', 0.05 * lick + 0.1 * turn, 0.16 * lick - 0.1 * turn, 0.06 * lick);
      r.rot('chest', 0.03, 0.06 * lick, 0);
      r.rot('leaf', 0, 0, 2.72 * turn);
      fingers(r, 0.35 * lick);
      r.shift(0, 0.06 * turn, 0);
      r.rot('book', -0.06 * turn, 0, 0);
      return true;
    }
    case 'charge': {
      // Drifts forward over the page, robe and beard streaming.
      const w = ss(0, 0.35, t);
      r.rigEuler.x += 0.24 * w;
      r.rigPos.y += (0.16 + 0.05 * Math.sin(t * 3)) * w;
      r.rot('head', -0.24 * w, 0, 0);
      for (const s of [1, -1]) sleeve(r, s, -0.05 * w, 0.12 * w, 0);
      r.shift(0, 0.12 * w, 0.05 * w);
      beard(r, 0.55 * w, 0.05 * Math.sin(t * 4) * w);
      hood(r, -0.25 * w, 0);
      robe(r, 0.02, 0.05 * w, 0.42 * w);
      return true;
    }
    case 'leap': {
      const gather = bump(u, 0, 0.2, 0.36);
      const fly = ss(0.2, 0.42, u) * (1 - ss(0.66, 0.86, u));
      const land = bump(u, 0.72, 0.84, 1);
      r.rigPos.y += -0.25 * gather + 0.8 * fly - 0.2 * land;
      for (const s of [1, -1]) sleeve(r, s, 0.3 * fly, 0.4 * fly, 0);
      r.shift(0, 0.25 * fly, 0.05 * fly);
      r.rot('spine', 0.1 * gather + 0.12 * land, 0, 0);
      beard(r, -0.2 * fly + 0.2 * land, 0);
      hood(r, -0.2 * fly + 0.2 * land, 0);
      robe(r, -0.06 * fly + 0.18 * land, 0, 0.1 * fly);
      return true;
    }
    case 'dodge': {
      const w = Math.sin(Math.PI * clamp01(u));
      r.rigPos.x += 0.35 * w;
      r.rigEuler.z -= 0.14 * w;
      r.rigEuler.y += 0.3 * w;
      r.rot('head', 0, -0.2 * w, 0.1 * w);
      beard(r, 0, 0.3 * w);
      hood(r, 0, 0.3 * w);
      robe(r, 0.03 * w, 0, 0.12 * w);
      return true;
    }
    case 'hurt': {
      const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.9, u);
      r.rigPos.z -= 0.15 * hit;
      r.rigEuler.x -= 0.08 * hit;
      r.rot('chest', -0.08 * hit, 0.1 * hit, 0);
      r.rot('head', -0.12 * hit, -0.14 * hit, 0.12 * hit);
      for (const s of [1, -1]) sleeve(r, s, 0.18 * hit, 0.12 * hit, 0.1 * hit);
      r.shift(0, 0.2 * hit, -0.05 * hit);
      r.rot('book', -0.2 * hit, 0, 0.12 * hit);
      beard(r, 0.35 * hit, 0.2 * hit);
      hood(r, 0.25 * hit, 0.2 * hit);
      r.eyeOpen = 1 - 0.5 * hit;
      return true;
    }
    case 'stun': {
      // "Where was I?" The head jerks up, the book tips over, both hands feel for the line.
      const w = ss(0, 0.22, t);
      const jerk = bump(t, 0, 0.14, 0.7);
      const a = Math.sin(t * 3.4);
      const b = Math.sin(t * 3.4 + 1.8);
      r.rot('neck', -0.18 * jerk, 0, 0);
      r.rot('head', -0.3 * jerk + 0.08 * w, 0.3 * b * w, 0.05 * a * w);
      r.shift(0.1 * a * w, (-0.5 + 0.7 * jerk) * w, 0.1 * w);
      r.rot('book', 0.3 * w + 0.5 * jerk, 0.3 * w, (0.42 + 0.08 * a) * w + 0.5 * jerk);
      sleeve(r, 1, (0.1 + 0.22 * a) * w, (0.2 + 0.1 * b) * w, 0.15 * w, 0.3 * w, (0.25 + 0.3 * b) * w);
      sleeve(r, -1, (0.1 + 0.22 * b) * w, (0.2 + 0.1 * a) * w, 0.15 * w, 0.3 * w, (0.25 + 0.3 * a) * w);
      r.rot('spine', 0.14 * w, 0.06 * a * w, 0);
      r.rot('chest', 0.12 * w, 0.06 * a * w, 0);
      r.rot('leaf', 0, 0, (1.35 + 1.1 * Math.sin(t * 5)) * w);
      fingers(r, 0.4 * a * w);
      beard(r, 0.3 * jerk, 0.2 * b * w);
      hood(r, 0.3 * jerk, 0.15 * b * w);
      return true;
    }
    case 'happy': {
      // Shuts the book under one arm and stretches.
      const w = ss(0, 0.24, u) * (1 - ss(0.86, 1, u));
      const reach = ss(0.2, 0.46, u) * (1 - ss(0.8, 0.98, u));
      covers(r, w * (1 - r.shut));
      r.shift(0, -0.22 * w, -0.12 * w);
      const yawn = Math.sin(u * 15) * reach;
      sleeve(r, 1, 1.75 * reach, 0.65 * reach + 0.04 * yawn, 0.4 * reach, -0.3 * reach);
      sleeve(r, -1, 1.75 * reach, 0.65 * reach - 0.04 * yawn, 0.4 * reach, -0.3 * reach);
      r.rot('spine', -0.09 * reach, 0, 0.05 * yawn);
      r.rot('chest', -0.12 * reach, 0, 0.04 * yawn);
      r.rot('head', -0.12 * reach, 0, 0.08 * yawn);
      r.rigScale.y *= 1 + 0.05 * reach;
      r.rigPos.y += 0.12 * reach;
      fingers(r, -0.45 * reach);
      beard(r, 0.2 * reach, 0.1 * yawn);
      hood(r, 0.2 * reach, 0.1 * yawn);
      r.eyeOpen = 1 - 0.7 * reach;
      return true;
    }
    case 'faint': {
      const f = ss(0.06, 0.75, u);
      r.rigPos.y -= 0.85 * f;
      slump(r, f);
      r.eyeOpen = 1 - 0.96 * ss(0, 0.5, u);
      return true;
    }
  }
  return false;
}

/** Folded over the book, cheek almost on the page. */
function slump(r: PoseRig, w: number): void {
  r.rot('spine', 0.18 * w, 0, 0.02 * w);
  r.rot('chest', 0.26 * w, 0, 0.03 * w);
  r.rot('neck', 0.12 * w, 0, 0);
  r.rot('head', 0.1 * w, 0.1 * w, 0.16 * w);
  for (const s of [1, -1]) sleeve(r, s, 0.18 * w, 0.02 * w, 0.02 * w);
  r.shift(0, -0.42 * w, 0.42 * w);
  r.rot('book', 0.12 * w, 0, 0);
  beard(r, -0.42 * w, 0);
  hood(r, 0.3 * w, 0.12 * w);
  robe(r, 0.2 * w, 0, 0);
}

function keeperRest(r: PoseRig, name: 'sleep' | 'sit', at: number): void {
  const t = r.time;
  // Snoring: a long breath in, a quick one out.
  const phase = (t * 0.32) % 1;
  const breath = phase < 0.62 ? ss(0, 0.62, phase) : 1 - ss(0.62, 1, phase);
  const deep = name === 'sleep' ? 1.12 : 1;
  r.plantMode = 'none';
  r.rigPos.y -= 0.72 * deep;
  slump(r, deep);
  covers(r, r.shut);
  r.rot('chest', -0.07 * breath, 0, 0);
  r.rot('head', -0.1 * breath, 0, 0.03 * breath);
  r.rigScale.y *= 1 + 0.028 * breath;
  r.rigScale.x *= 1 + 0.012 * breath;
  hood(r, -0.14 * breath, 0.05 * breath);
  beard(r, 0.1 * breath, 0);
  robe(r, 0.02 * breath, 0.02, 0);
  r.eyeOpen = 1 - 0.96 * ss(0, 0.5, at);
}
