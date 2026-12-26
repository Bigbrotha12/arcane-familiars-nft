import type * as THREE from 'three';
import type { AnimName } from '../core/contracts.ts';
import type { CreatureStyle } from './profiles.ts';

/** The part of the animator that poses may write to. Rotations add up; the animator blends between actions. */
export interface PoseRig {
  readonly height: number;
  readonly tailBones: number[];
  time: number;
  speed: number;
  turn: number;
  blight: number;
  gaze: number;
  /** The Reader: eyes open and book closed, 0..1. */
  awake: number;
  shut: number;
  gaitPhase: number;
  wingPhase: number;
  eyeOpen: number;
  plantMode: 'soles' | 'mesh' | 'none';
  plantPose: boolean;
  plantLift: number;
  rigPos: THREE.Vector3;
  rigEuler: THREE.Vector3;
  rigScale: THREE.Vector3;
  rot(name: string, rx: number, ry: number, rz: number): void;
  rotIdx(i: number, rx: number, ry: number, rz: number): void;
  scaleBone(name: string, s: number): void;
  /** Moves the Reader's book away from its place. */
  bookSpread: number;
  shift(x: number, y: number, z: number): void;
}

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

export const hasForestBody = (style: CreatureStyle): boolean => style === 'moth' || style === 'lord';

/** Standing and moving for the bodies without a walk cycle. */
export function forestBase(r: PoseRig, style: CreatureStyle, dt: number): void {
  if (style === 'moth') mothBase(r, dt);
  else lordBase(r, dt);
}

/** Lets the cat slink and the wolf stride on top of the shared four-legged gait. */
export function forestGait(r: PoseRig, style: CreatureStyle): void {
  if (style === 'cat') {
    const low = 0.24 + 0.2 * r.speed;
    crouch(r, low * r.speed, low * 0.85 * r.speed);
    r.rot('neck', 0.12 * r.speed, 0, 0);
    r.rot('head', -0.1 * r.speed, 0, 0);
    r.rot('hips', 0, 0, 0.09 * r.speed * Math.sin(r.gaitPhase));
  } else {
    r.rot('neck', 0.1 * r.speed, 0, 0);
    r.rot('head', -0.04 * r.speed, 0, 0);
  }
}

/** Returns false where the shared pose already suits the creature. */
export function forestAction(r: PoseRig, style: CreatureStyle, name: AnimName, u: number, t: number): boolean {
  if (style === 'cat') return catAction(r, name, u, t);
  if (style === 'wolf') return wolfAction(r, name, u, t);
  if (style === 'moth') return mothAction(r, name, u, t);
  if (style === 'lord') return lordAction(r, name, u, t);
  return false;
}

export function forestRest(r: PoseRig, style: CreatureStyle, name: 'sleep' | 'sit', t: number): void {
  if (style === 'moth') mothRest(r, name, t);
  else lordRest(r, name, t);
}

/** Bends the legs of a four-legged body so that it sinks without moving its paws. */
function crouch(r: PoseRig, fore: number, hind: number): void {
  for (const side of ['L', 'R']) {
    r.rot(`fore${side}Upper`, fore, 0, 0);
    r.rot(`fore${side}Lower`, -2 * fore, 0, 0);
    r.rot(`fore${side}Paw`, fore, 0, 0);
    r.rot(`hind${side}Upper`, -hind, 0, 0);
    r.rot(`hind${side}Lower`, 2 * hind, 0, 0);
    r.rot(`hind${side}Paw`, -hind, 0, 0);
  }
}

function tail(r: PoseRig, x: number, y: number, wave = 0, phase = 0): void {
  for (let k = 0; k < r.tailBones.length; k++) r.rotIdx(r.tailBones[k], x, y + wave * Math.sin(phase - k * 0.7), 0);
}

function ears(r: PoseRig, x: number, z: number): void {
  r.rot('earL1', x, 0, z);
  r.rot('earL2', x * 0.7, 0, z * 0.6);
  r.rot('earR1', x, 0, -z);
  r.rot('earR2', x * 0.7, 0, -z * 0.6);
}

// ---------------------------------------------------------------------------
// Duskpaw
// ---------------------------------------------------------------------------

function catAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  if (name === 'windup') {
    // Chest on the ground, rump in the air and wiggling.
    const w = ss(0, 0.32, u);
    const wiggle = Math.sin(t * 15) * ss(0.25, 0.5, u);
    const tip = 0.36 * w;
    crouch(r, 1.08 * w, 0.04 * w);
    r.rigEuler.x += tip;
    for (const leg of ['foreL', 'foreR', 'hindL', 'hindR']) r.rot(`${leg}Upper`, -tip, 0, 0);
    r.rigPos.z -= 0.08 * w;
    r.rot('hips', 0, 0.16 * wiggle, 0.13 * wiggle);
    r.rot('spine', 0.08 * w, -0.12 * wiggle, -0.09 * wiggle);
    r.rot('neck', -0.12 * w, 0, 0);
    r.rot('head', -0.18 * w, -0.02 * wiggle, 0);
    ears(r, -0.12 * w, -0.1 * w);
    tail(r, -0.02 * w, 0, 0.2 * w, t * 9);
    return true;
  }
  if (name === 'leap') {
    // A long pounce: gather, stretch out flat, land on the forepaws.
    const gather = bump(u, 0, 0.13, 0.26);
    const fly = ss(0.14, 0.32, u) * (1 - ss(0.66, 0.84, u));
    const land = bump(u, 0.7, 0.84, 1);
    const arc = Math.sin(Math.PI * clamp01((u - 0.14) / 0.68));
    crouch(r, 0.8 * gather + 0.7 * land, 0.7 * gather + 0.4 * land);
    if (fly > 0.02 || arc > 0.02) r.plantMode = 'none';
    r.rigPos.y += 0.42 * arc;
    r.rigEuler.x += lerp(-0.42, 0.42, ss(0.22, 0.76, u)) * fly;
    r.rigScale.z *= 1 + 0.16 * fly - 0.06 * land;
    r.rigScale.y *= 1 - 0.07 * fly - 0.05 * land;
    for (const side of ['L', 'R']) {
      r.rot(`fore${side}Upper`, -1.32 * fly, 0, 0);
      r.rot(`fore${side}Lower`, 0.12 * fly, 0, 0);
      r.rot(`fore${side}Paw`, 0.5 * fly, 0, 0);
      r.rot(`hind${side}Upper`, 1.15 * fly, 0, 0);
      r.rot(`hind${side}Lower`, 0.1 * fly, 0, 0);
      r.rot(`hind${side}Paw`, 0.8 * fly, 0, 0);
    }
    r.rot('neck', 0.1 * fly, 0, 0);
    r.rot('head', -0.12 * fly, 0, 0);
    ears(r, -0.42 * fly, 0);
    tail(r, 0.2 * fly, 0, 0.05 * fly, t * 9);
    return true;
  }
  if (name === 'charge') {
    gallop(r, t, 3.1, 0.5, 0.78);
    ears(r, -0.35, 0);
    tail(r, 0.14, 0, 0.08, t * 12);
    return true;
  }
  return false;
}

/** Fore and hind pairs reach and gather in turn. */
function gallop(r: PoseRig, t: number, freq: number, low: number, reach: number): void {
  const phi = t * TAU * freq;
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  crouch(r, low, low * 0.9);
  for (const side of ['L', 'R']) {
    const d = side === 'L' ? 0.35 : 0;
    const f = Math.sin(phi + d);
    const h = Math.sin(phi + d + 2.7);
    r.rot(`fore${side}Upper`, -reach * f - 0.1, 0, 0);
    r.rot(`fore${side}Lower`, 0.8 * Math.max(0, Math.cos(phi + d)), 0, 0);
    r.rot(`hind${side}Upper`, -reach * h, 0, 0);
    r.rot(`hind${side}Lower`, 0.5 * Math.max(0, Math.cos(phi + d + 2.7)), 0, 0);
  }
  r.rigPos.y += 0.07 * Math.max(0, s) * (r.height / 1.5);
  r.plantLift = r.rigPos.y;
  r.rigEuler.x += 0.05 + 0.1 * c;
  r.rigScale.z *= 1 + 0.06 * s;
  r.rot('spine', -0.08 * c, 0, 0);
  r.rot('neck', 0.26, 0, 0);
  r.rot('head', 0.04 - 0.08 * c, 0, 0);
}

// ---------------------------------------------------------------------------
// Briarfang
// ---------------------------------------------------------------------------

function wolfAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  if (name === 'attack1' || name === 'attack2' || name === 'attack3') {
    const big = name === 'attack3' ? 1.25 : 1;
    const side = name === 'attack2' ? -1 : 1;
    const back = bump(u, 0, 0.2, 0.34);
    const bite = ss(0.24, 0.38, u) * (1 - ss(0.72, 1, u));
    const open = bump(u, 0.08, 0.28, 0.4);
    const shake = Math.sin((u - 0.4) * TAU * 5) * ss(0.38, 0.46, u) * (1 - ss(0.72, 0.9, u));
    crouch(r, 0.45 * back + 0.5 * bite, 0.6 * back + 0.05 * bite);
    r.rigPos.z += (-0.12 * back + 0.3 * bite) * big;
    r.rigEuler.x += -0.06 * back + 0.14 * bite * big;
    r.rigEuler.y += side * (-0.16 * back + 0.14 * bite);
    r.rot('chest', 0, side * 0.1 * back + 0.12 * shake, 0);
    r.rot('neck', -0.25 * back + 0.24 * bite, 0.25 * shake, side * 0.1 * back);
    r.rot('head', -0.25 * back + 0.12 * bite, 0.42 * shake * big, side * (0.32 * back - 0.2 * bite) + 0.25 * shake);
    r.rot('jaw', 0.62 * open, 0, 0);
    ears(r, -0.3 * bite, 0);
    tail(r, -0.05 * bite, -0.12 * shake);
    r.eyeOpen = 1 - 0.3 * bite;
    return true;
  }
  if (name === 'cast') {
    const w = ss(0.02, 0.26, u) * (1 - ss(0.84, 1, u));
    const cry = ss(0.22, 0.34, u) * (1 - ss(0.76, 0.9, u));
    crouch(r, -0.06 * w, 0.5 * w);
    r.rigEuler.x -= 0.16 * w;
    r.rot('chest', -0.1 * w, 0, 0);
    r.rot('neck', -0.42 * w, 0, 0);
    r.rot('head', -0.62 * w + 0.03 * Math.sin(t * 34) * cry, 0, 0.05 * Math.sin(t * 7) * cry);
    r.rot('jaw', 0.42 * cry, 0, 0);
    r.rigScale.y *= 1 + 0.03 * cry;
    ears(r, -0.5 * w, 0.12 * w);
    tail(r, 0.12 * w, 0);
    r.eyeOpen = 1 - 0.92 * w;
    return true;
  }
  if (name === 'charge') {
    gallop(r, t, 2.7, 0.52, 0.72);
    r.rot('neck', 0.12, 0, 0);
    ears(r, -0.45, 0);
    tail(r, 0.2, 0, 0.07, t * 10);
    r.eyeOpen = 0.8;
    return true;
  }
  if (name === 'windup') {
    const w = ss(0, 0.35, u);
    crouch(r, 0.72 * w, 0.5 * w);
    r.rigPos.z -= 0.14 * w;
    r.rigEuler.x += 0.06 * w;
    r.rigPos.x += 0.008 * Math.sin(t * 40) * w;
    r.rot('neck', 0.22 * w, 0, 0);
    r.rot('head', -0.04 * w, 0, 0);
    r.rot('jaw', 0.12 * w, 0, 0);
    ears(r, -0.35 * w, 0);
    tail(r, 0.08 * w, 0, 0.05 * w, t * 6);
    r.eyeOpen = 1 - 0.25 * w;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Lunadust
// ---------------------------------------------------------------------------

/** lift raises both wing pairs, sweep folds them back (or forward when negative). */
function wings(r: PoseRig, lift: number, tip: number, sweep: number, low: number, lowSweep = sweep): void {
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'L' : 'R';
    const s = i === 0 ? 1 : -1;
    r.rot(`wing${side}1`, 0, s * sweep, s * lift);
    r.rot(`wing${side}2`, 0, s * sweep * 0.45, s * tip);
    r.rot(`wing${side}3`, 0, s * sweep * 0.35, s * tip * 1.1);
    r.rot(`low${side}1`, 0, s * lowSweep, s * low);
    r.rot(`low${side}2`, 0, s * lowSweep * 0.4, s * low * 0.7);
  }
}

function antennae(r: PoseRig, x: number, z: number): void {
  r.rot('earL1', x, 0, -z);
  r.rot('earR1', x, 0, z);
  r.rot('earL2', x * 1.2, 0, -z * 1.2);
  r.rot('earR2', x * 1.2, 0, z * 1.2);
}

function mothBase(r: PoseRig, dt: number): void {
  const t = r.time;
  const sp = r.speed;
  r.plantMode = 'none';
  r.wingPhase += dt * TAU * (0.72 + 0.95 * sp);
  const p = r.wingPhase;
  const beat = Math.sin(p);
  const amp = 0.32 + 0.1 * sp;
  // The body sinks as the wings rise.
  r.rigPos.y += 0.24 - 0.055 * Math.sin(p - 0.5) + 0.05 * sp;
  r.rigPos.x += 0.03 * Math.sin(t * 0.9);
  r.rigEuler.x += 0.2 * sp + 0.03 * Math.sin(p - 0.8);
  r.rigEuler.z += 0.035 * Math.sin(t * 0.9 + 0.6) - clamp(r.turn * 0.09, -0.3, 0.3) * sp;
  wings(r, amp * beat, 0.2 * Math.sin(p - 0.75), 0.1 + 0.22 * sp + 0.06 * Math.sin(p - 1.2), 0.24 * Math.sin(p - 0.45));
  r.rot('chest', 0.03 * Math.sin(p - 0.6), 0, 0);
  r.rot('head', -0.24 - 0.12 * sp + 0.03 * Math.sin(p - 1), 0.07 * Math.sin(t * 0.6), 0.05 * Math.sin(t * 0.8));
  antennae(r, 0.05 * Math.sin(p - 1.3) - 0.2 * sp, 0.05 * Math.sin(t * 1.4));
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const d = Math.sin(t * 1.8 + (s > 0 ? 0 : 1.4));
    r.rot(`fore${side}Upper`, -0.12 + 0.05 * d, 0, s * 0.05);
    r.rot(`hind${side}Upper`, 0.16 + 0.35 * sp + 0.09 * d, 0, s * 0.05);
    r.rot(`hind${side}Paw`, 0.4, 0, 0);
  }
}

function mothAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  switch (name) {
    case 'cast': {
      const w = ss(0, 0.26, u) * (1 - ss(0.82, 1, u));
      const shake = Math.sin(t * 52) * ss(0.24, 0.34, u) * (1 - ss(0.72, 0.84, u));
      calmWings(r, w);
      wings(r, 0.18 * w + 0.09 * shake, 0.1 * w + 0.07 * shake, -0.16 * w, 0.02 * w + 0.09 * shake);
      r.rigPos.y += 0.14 * w;
      r.rigEuler.x -= 0.14 * w;
      r.rigScale.x *= 1 + 0.05 * w;
      r.rot('head', -0.12 * w, 0, 0.03 * shake);
      armsUp(r, w, 1.2, 0.7);
      antennae(r, -0.12 * w, -0.2 * w);
      return true;
    }
    case 'attack1':
    case 'attack2': {
      // One wing claps forward like a big soft fan.
      const s = name === 'attack1' ? -1 : 1;
      const side = s > 0 ? 'L' : 'R';
      const back = bump(u, 0, 0.22, 0.36);
      const hit = ss(0.26, 0.42, u) * (1 - ss(0.58, 1, u));
      const sweep = 0.75 * back - 1.15 * hit;
      r.rot(`wing${side}1`, 0, s * sweep, s * (0.3 * back - 0.1 * hit));
      r.rot(`wing${side}2`, 0, s * sweep * 0.45, 0);
      r.rot(`wing${side}3`, 0, s * sweep * 0.4, 0);
      r.rot(`low${side}1`, 0, s * sweep * 0.7, 0);
      r.rigEuler.y += s * (0.4 * back - 0.6 * hit);
      r.rigEuler.x += 0.18 * hit;
      r.rigPos.z += 0.18 * hit;
      r.rot('head', 0, -s * (0.25 * back - 0.4 * hit), 0);
      return true;
    }
    case 'attack3': {
      const back = bump(u, 0, 0.24, 0.38);
      const hit = ss(0.28, 0.44, u) * (1 - ss(0.62, 1, u));
      calmWings(r, Math.max(back, hit));
      wings(r, 0.35 * back - 0.05 * hit, 0.12 * back, 0.7 * back - 0.95 * hit, 0.2 * back, 0.6 * back - 0.75 * hit);
      r.rigEuler.x += -0.2 * back + 0.28 * hit;
      r.rigPos.z += -0.1 * back + 0.24 * hit;
      r.rigPos.y += 0.1 * back;
      return true;
    }
    case 'windup': {
      const w = ss(0, 0.4, u);
      const tremble = Math.sin(t * 40) * w;
      calmWings(r, w);
      wings(r, 0.52 * w + 0.025 * tremble, 0.22 * w, 0.32 * w, 0.62 * w + 0.02 * tremble);
      r.rigPos.y += 0.16 * w;
      r.rigScale.y *= 1 - 0.07 * w;
      r.rigScale.x *= 1 + 0.05 * w;
      r.rot('head', 0.1 * w, 0, 0);
      armsUp(r, w, 0.5, -0.25);
      return true;
    }
    case 'charge': {
      const w = ss(0, 0.14, t);
      const flutter = Math.sin(t * 30);
      calmWings(r, w);
      wings(r, (-0.62 + 0.05 * flutter) * w, (-0.1 + 0.04 * flutter) * w, 0.6 * w, -0.3 * w, 0.4 * w);
      r.rigEuler.x += 0.72 * w;
      r.rigPos.y += 0.12 * w;
      r.rot('head', -0.45 * w, 0, 0);
      antennae(r, -0.4 * w, 0);
      legsBack(r, w);
      return true;
    }
    case 'leap': {
      const gather = bump(u, 0, 0.14, 0.28);
      const fly = ss(0.16, 0.34, u) * (1 - ss(0.68, 0.88, u));
      calmWings(r, Math.max(gather, fly));
      wings(r, 0.7 * gather - 0.55 * fly, 0.2 * gather - 0.12 * fly, 0.42 * fly, 0.5 * gather - 0.2 * fly);
      r.rigPos.y += -0.08 * gather + 0.4 * Math.sin(Math.PI * clamp01((u - 0.15) / 0.72));
      r.rigEuler.x += 0.5 * fly;
      r.rot('head', -0.3 * fly, 0, 0);
      legsBack(r, fly);
      return true;
    }
    case 'dodge': {
      const w = ss(0, 0.12, u) * (1 - ss(0.86, 1, u));
      calmWings(r, w);
      wings(r, -0.25 * w, -0.1 * w, 0.72 * w, -0.1 * w, 0.6 * w);
      r.rigEuler.y += TAU * ss(0.04, 0.94, u);
      r.rigEuler.x += 0.2 * w;
      r.rigPos.y += 0.12 * w;
      return true;
    }
    case 'hurt': {
      const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.9, u);
      wings(r, 0.35 * hit, -0.4 * hit, -0.45 * hit, 0.3 * hit);
      r.rigPos.z -= 0.16 * hit;
      r.rigEuler.x -= 0.22 * hit;
      r.rigScale.y *= 1 - 0.08 * hit;
      r.rot('head', 0.15 * hit, 0.1 * hit, 0.14 * hit);
      antennae(r, -0.4 * hit, 0.2 * hit);
      r.eyeOpen = 1 - 0.75 * hit;
      return true;
    }
    case 'stun': {
      settle(r, 1);
      calmWings(r, 1);
      wings(r, -0.42 + 0.03 * Math.sin(t * 2), -0.24, 0.3, -0.12, 0.25);
      r.rigEuler.z += 0.07 * Math.sin(t * 3.2);
      r.rot('head', 0.22 + 0.12 * Math.sin(t * 3.2), 0.2 * Math.cos(t * 3.2), 0.18 * Math.sin(t * 3.2 + 0.6));
      antennae(r, 0.3, 0.35 + 0.1 * Math.sin(t * 5));
      r.eyeOpen = 0.36 + 0.06 * Math.sin(t * 4);
      return true;
    }
    case 'happy': {
      const w = ss(0, 0.14, u) * (1 - ss(0.86, 1, u));
      const flap = Math.sin(t * 17);
      calmWings(r, w);
      wings(r, 0.36 * flap * w, 0.16 * flap * w, 0.02 * w, 0.26 * flap * w);
      r.rigEuler.y += TAU * ss(0.12, 0.8, u);
      r.rigPos.y += w * (0.2 + 0.09 * Math.sin(u * TAU * 2));
      r.rot('head', -0.08 * w, 0, 0.16 * w * Math.sin(u * TAU * 2));
      armsUp(r, w, 1.7, 0.5);
      r.eyeOpen = 1 - 0.8 * w;
      return true;
    }
    case 'faint': {
      // Sinks like a leaf and lies under its own wings.
      const fall = ss(0.05, 0.6, u);
      settle(r, fall);
      calmWings(r, fall);
      if (fall > 0.98) r.plantMode = 'mesh';
      wings(r, -0.42 * fall, -0.12 * fall, -0.2 * fall, -0.12 * fall, -0.12 * fall);
      r.rigEuler.z += 0.22 * Math.sin(u * 11) * (1 - fall);
      r.rigEuler.x += 1.34 * fall;
      r.rigPos.y += 0.12 * fall;
      r.rot('head', -0.8 * fall, 0.25 * fall, 0.25 * fall);
      antennae(r, 0.3 * fall, 0.4 * fall);
      legsBack(r, fall);
      r.eyeOpen = 1 - 0.96 * ss(0, 0.4, u);
      return true;
    }
  }
  return false;
}

/** Takes the idle wingbeat back out so that a pose holds its own shape. */
function calmWings(r: PoseRig, w: number): void {
  const p = r.wingPhase;
  const amp = 0.32 + 0.1 * r.speed;
  wings(
    r,
    -amp * Math.sin(p) * w,
    -0.2 * Math.sin(p - 0.75) * w,
    -(0.1 + 0.22 * r.speed + 0.06 * Math.sin(p - 1.2)) * w,
    -0.24 * Math.sin(p - 0.45) * w
  );
}

function armsUp(r: PoseRig, w: number, up: number, out: number): void {
  r.rot('foreLUpper', -up * w, 0, out * w);
  r.rot('foreRUpper', -up * w, 0, -out * w);
}

function legsBack(r: PoseRig, w: number): void {
  for (const side of ['L', 'R']) {
    r.rot(`hind${side}Upper`, 0.8 * w, 0, 0);
    r.rot(`fore${side}Upper`, 0.4 * w, 0, 0);
  }
}

/** Brings the hovering body down onto the ground. */
function settle(r: PoseRig, w: number): void {
  r.rigPos.y *= 1 - w;
  r.rot('hindLUpper', -0.9 * w, 0, 0.1 * w);
  r.rot('hindRUpper', -0.9 * w, 0, -0.1 * w);
  if (w > 0.98) r.plantMode = 'mesh';
}

function mothRest(r: PoseRig, name: 'sleep' | 'sit', at: number): void {
  const t = r.time;
  const breath = Math.sin(t * 1.4);
  r.plantMode = 'mesh';
  r.plantPose = true;
  r.rigScale.y *= 1 + 0.018 * breath;
  r.rot('hindLUpper', -0.9, 0, 0.12);
  r.rot('hindRUpper', -0.9, 0, -0.12);
  if (name === 'sit') {
    const fan = 0.5 + 0.5 * Math.sin(t * 1.1);
    wings(r, -0.12 + 0.14 * fan, 0.02, 0.42 - 0.22 * fan, 0.08 * fan, 0.35 - 0.15 * fan);
    r.rot('head', -0.24 + 0.03 * breath, 0.12 * Math.sin(t * 0.6), 0.07 * Math.sin(t * 0.8));
    r.rot('foreLUpper', -0.1, 0, 0);
    r.rot('foreRUpper', -0.1, 0, 0);
    antennae(r, 0.04 * breath, 0.04 * Math.sin(t * 1.5));
    return;
  }
  // Both wings close in front like a blanket, the left one under the right one.
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'L' : 'R';
    const s = i === 0 ? 1 : -1;
    const over = i === 0 ? 0 : 0.07;
    r.rot(`wing${side}1`, 0.4, s * (-1.2 + over), s * (-0.6 + 0.015 * breath));
    r.rot(`wing${side}2`, 0, s * -1.2, 0);
    r.rot(`wing${side}3`, 0, s * -0.6, 0);
    r.rot(`low${side}1`, 0, s * -1.2, s * 0.2);
    r.rot(`low${side}2`, 0, s * -0.8, 0);
  }
  r.rot('chest', 0.05, 0, 0);
  r.rot('neck', 0.08, 0, 0);
  r.rot('head', 0.04 + 0.025 * breath, 0.08, 0.14);
  antennae(r, 0.22, 0.32);
  r.eyeOpen = 1 - 0.96 * ss(0, 0.5, at);
}

// ---------------------------------------------------------------------------
// The Moonthief
// ---------------------------------------------------------------------------

const GOWN = ['gownF', 'gownFL', 'gownL', 'gownBL', 'gownB', 'gownBR', 'gownR', 'gownFR'] as const;

function gown(r: PoseRig, flare: number, sway: number, drag: number): void {
  const t = r.time;
  for (let k = 0; k < GOWN.length; k++) {
    const a = (k / GOWN.length) * TAU;
    const x = Math.sin(a);
    const z = Math.cos(a);
    const w = flare + sway * Math.sin(t * 1.15 + k * 1.9);
    r.rot(GOWN[k], -z * w + drag, 0, x * w);
  }
}

function mantle(r: PoseRig, lift: number, phase: number): void {
  r.rot('mantleL', 0, 0, lift + 0.035 * Math.sin(phase));
  r.rot('mantleR', 0, 0, -lift - 0.035 * Math.sin(phase + 0.7));
  r.rot('mantleF', -lift * 0.35 + 0.02 * Math.sin(phase + 1.5), 0, 0);
  r.rot('mantleB', lift * 0.6 + 0.03 * Math.sin(phase + 2.4), 0, 0);
}

/** One arm: swing brings it forward and up, out away from the body, bend closes the elbow. */
function arm(r: PoseRig, s: number, swing: number, out: number, sweep: number, bend: number, wrist = 0): void {
  const side = s > 0 ? 'L' : 'R';
  r.rot(`fore${side}Upper`, -swing, -s * sweep, s * out);
  r.rot(`fore${side}Lower`, -bend, 0, 0);
  r.rot(`fore${side}Paw`, wrist, 0, 0);
}

function claws(r: PoseRig, open: number): void {
  r.rot('clawL', -open, 0, 0);
  r.rot('clawR', -open, 0, 0);
}

function lordBase(r: PoseRig, dt: number): void {
  const t = r.time;
  const sp = r.speed;
  r.plantMode = 'none';
  r.gaitPhase += dt * TAU * 0.62 * sp;
  const breath = Math.sin(t * 1.05);
  const sway = Math.sin(t * 0.52);
  const step = Math.sin(r.gaitPhase);
  const bl = r.blight * (1 - r.gaze);
  r.rigPos.y += 0.04 + 0.03 * Math.sin(t * 0.8) + 0.05 * sp * Math.abs(step);
  r.rigPos.x += 0.05 * sway;
  r.rigEuler.x += 0.13 * sp;
  r.rigEuler.z += 0.05 * sp * step - clamp(r.turn * 0.05, -0.16, 0.16) * sp;
  r.rigScale.y *= 1 + 0.012 * breath;
  r.rot('spine', 0.02 * breath + 0.05 * bl, 0.05 * sp * step, 0.025 * sway);
  r.rot('chest', 0.025 * breath + 0.05 * bl - 0.1 * r.gaze, 0.12 * sp * step, 0);
  r.rot('neck', 0.02 * breath + 0.05 * bl - 0.1 * r.gaze, -0.06 * sp * step, -0.02 * sway);
  r.rot(
    'head',
    -0.22 + 0.08 * bl - 0.14 * r.gaze - 0.08 * sp + 0.015 * breath,
    0.07 * Math.sin(t * 0.37) - 0.08 * sp * step,
    -0.035 * sway
  );
  mantle(r, 0.02 + 0.05 * breath + 0.06 * r.gaze, t * 1.05);
  gown(r, 0.02, 0.05 + 0.03 * sp, 0.24 * sp);
  arm(r, 1, 0.05 * breath + 0.42 * sp * step, 0.03 * sway + 0.05 * sp, 0, 0.1 + 0.2 * sp * Math.max(0, step));
  arm(r, -1, 0.05 * breath - 0.42 * sp * step, -0.03 * sway + 0.05 * sp, 0, 0.1 + 0.2 * sp * Math.max(0, -step));
  claws(r, 0.05 * Math.sin(t * 0.9));
}

function lordAction(r: PoseRig, name: AnimName, u: number, t: number): boolean {
  switch (name) {
    case 'attack1':
    case 'attack2': {
      const s = name === 'attack1' ? -1 : 1;
      const back = bump(u, 0, 0.26, 0.42);
      const hit = ss(0.28, 0.44, u);
      const hold = 1 - ss(0.56, 1, u);
      const strike = hit * hold;
      // Out and high behind, then across the whole front.
      arm(
        r,
        s,
        0.75 * back + 0.95 * strike,
        0.95 * back + 0.25 * strike,
        -0.7 * back + 0.85 * strike,
        0.35 * back,
        0.2 * back
      );
      arm(r, -s, -0.2 * strike, 0.2 * (back + strike), -0.2 * strike, 0.1);
      r.rot('spine', 0.1 * strike, s * (0.2 * back - 0.28 * strike), 0);
      r.rot('chest', 0.08 * strike, s * (0.3 * back - 0.36 * strike), s * 0.1 * back);
      r.rot('head', 0, -s * (0.36 * back - 0.4 * strike), 0);
      r.rigPos.z += 0.35 * strike;
      r.rigEuler.z += s * (0.05 * back - 0.06 * strike);
      mantle(r, 0.12 * back + 0.08 * strike, t * 5);
      claws(r, 0.5 * back + 0.25 * strike);
      gown(r, 0.05 * strike, 0, 0);
      return true;
    }
    case 'attack3': {
      const up = bump(u, 0, 0.3, 0.44);
      const slam = ss(0.32, 0.45, u) * (1 - ss(0.62, 1, u));
      for (const s of [1, -1])
        arm(r, s, 2.1 * up + 0.72 * slam, 0.2 * up - 0.1 * slam, 0.1 * up + 0.2 * slam, 0.25 * up - 0.15 * slam);
      r.rot('spine', -0.14 * up + 0.3 * slam, 0, 0);
      r.rot('chest', -0.14 * up + 0.24 * slam, 0, 0);
      r.rot('neck', -0.05 * up, 0, 0);
      r.rot('head', -0.05 * up - 0.28 * slam, 0, 0);
      r.rigPos.y += 0.28 * up - 0.22 * slam;
      r.rigPos.z += 0.4 * slam;
      r.rigScale.y *= 1 + 0.04 * up - 0.05 * slam;
      mantle(r, 0.3 * up - 0.06 * slam, t * 5);
      claws(r, 0.6 * up);
      gown(r, 0.14 * slam, 0, 0);
      return true;
    }
    case 'cast': {
      const w = ss(0, 0.32, u) * (1 - ss(0.8, 1, u));
      const hum = Math.sin(t * 9) * w;
      for (const s of [1, -1]) arm(r, s, 1.55 * w, 0.72 * w + 0.03 * hum, -0.1 * w, 0.42 * w, -0.35 * w);
      r.rot('spine', -0.08 * w, 0, 0);
      r.rot('chest', -0.12 * w, 0, 0);
      r.rot('head', -0.2 * w, 0, 0.02 * hum);
      r.rigPos.y += 0.3 * w;
      mantle(r, 0.26 * w, t * 6);
      claws(r, 0.55 * w);
      gown(r, 0.1 * w, 0.06 * w, 0);
      return true;
    }
    case 'windup': {
      const w = ss(0, 0.42, u);
      const shake = Math.sin(t * 34) * ss(0.4, 0.7, u);
      arm(r, -1, 0.95 * w, 1.15 * w + 0.015 * shake, -0.95 * w, 0.5 * w, 0.2 * w);
      arm(r, 1, 0.5 * w, 0.05 * w, 0.25 * w, 0.3 * w);
      r.rot('spine', 0.05 * w, -0.24 * w, 0);
      r.rot('chest', 0.08 * w, -0.36 * w, -0.12 * w);
      r.rot('head', 0.05 * w, 0.5 * w, 0.05 * w);
      r.rigPos.z -= 0.25 * w;
      r.rigEuler.z -= 0.05 * w;
      mantle(r, 0.12 * w, t * 4);
      claws(r, 0.6 * w);
      return true;
    }
    case 'charge': {
      // Dives until only the horns and the moon still show.
      const down = ss(0, 0.42, t);
      const gulp = bump(t, 0, 0.12, 0.42);
      for (const s of [1, -1]) arm(r, s, 0.9 * gulp - 0.5 * down, 0.7 * gulp - 0.3 * down, 0, 0.1);
      r.rigPos.y += 0.12 * gulp - 3.2 * down + 0.05 * Math.sin(t * 7) * down;
      r.rigEuler.z += 0.05 * Math.sin(t * 5.2) * down;
      r.rot('head', 0.06 * down, 0.05 * Math.sin(t * 5.2) * down, 0);
      mantle(r, 0.35 * gulp - 0.2 * down, t * 6);
      return true;
    }
    case 'leap': {
      const gather = bump(u, 0, 0.2, 0.36);
      const fly = ss(0.2, 0.42, u) * (1 - ss(0.66, 0.86, u));
      const land = bump(u, 0.72, 0.84, 1);
      for (const s of [1, -1]) arm(r, s, 1.3 * fly - 0.3 * gather, 0.75 * fly + 0.1 * land, -0.15 * fly, 0.2 * fly);
      r.rigPos.y += -0.35 * gather + 0.85 * fly - 0.25 * land;
      r.rigEuler.x += 0.12 * gather + 0.2 * fly;
      r.rot('spine', 0.12 * gather + 0.12 * land, 0, 0);
      r.rot('head', -0.15 * fly, 0, 0);
      mantle(r, 0.5 * fly - 0.08 * land, t * 7);
      gown(r, 0.16 * land - 0.06 * fly, 0, 0.25 * fly);
      return true;
    }
    case 'dodge': {
      const w = Math.sin(Math.PI * clamp01(u));
      r.rigPos.x += 0.35 * w;
      r.rigPos.y -= 0.25 * w;
      r.rigEuler.z -= 0.16 * w;
      r.rot('chest', 0.12 * w, 0.4 * w, 0);
      r.rot('head', 0, -0.35 * w, 0.08 * w);
      for (const s of [1, -1]) arm(r, s, 0.35 * w, 0.4 * w, 0, 0.2 * w);
      mantle(r, 0.22 * w, t * 6);
      gown(r, 0, 0, 0.2 * w);
      return true;
    }
    case 'hurt': {
      const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.9, u);
      r.rigPos.z -= 0.2 * hit;
      r.rigEuler.x -= 0.1 * hit;
      r.rot('chest', -0.12 * hit, 0.14 * hit, 0);
      r.rot('head', -0.12 * hit, -0.22 * hit, 0.14 * hit);
      for (const s of [1, -1]) arm(r, s, 0.45 * hit, 0.4 * hit, 0, 0.3 * hit);
      mantle(r, 0.24 * hit, t * 9);
      r.eyeOpen = 1 - 0.55 * hit;
      return true;
    }
    case 'stun': {
      // Bent forward, both hands search the air where the moon was.
      const w = ss(0, 0.4, t);
      const g = Math.sin(t * 2.6);
      const g2 = Math.sin(t * 2.6 + 1.7);
      arm(r, 1, (2.5 + 0.1 * g) * w, -0.12 * w, (0.42 + 0.12 * g2) * w, (0.42 + 0.14 * g2) * w, 0.35 * w);
      arm(r, -1, (2.5 + 0.1 * g2) * w, -0.12 * w, (0.42 + 0.12 * g) * w, (0.42 + 0.14 * g) * w, 0.35 * w);
      r.rot('spine', 0.22 * w, 0, 0.03 * g);
      r.rot('chest', 0.2 * w, 0, 0.03 * g);
      r.rot('neck', 0.14 * w, 0, 0);
      r.rot('head', 0.1 * w, 0.1 * g * w, 0.07 * g2 * w);
      r.rigPos.y -= 0.34 * w;
      r.rigEuler.z += 0.025 * g * w;
      mantle(r, -0.06 * w, t * 2);
      claws(r, (0.2 + 0.2 * g) * w);
      gown(r, 0.12 * w, 0, 0);
      r.eyeOpen = 1 - 0.45 * w;
      return true;
    }
    case 'happy': {
      const w = ss(0, 0.18, u) * (1 - ss(0.84, 1, u));
      const wave = Math.sin(u * TAU * 1.5);
      for (const s of [1, -1]) arm(r, s, 0.95 * w, (0.55 + 0.14 * wave * s) * w, 0, 0.5 * w, -0.3 * w);
      r.rot('spine', -0.05 * w, 0, 0.06 * wave * w);
      r.rot('chest', -0.08 * w, 0, 0.05 * wave * w);
      r.rot('head', -0.1 * w, 0, 0.14 * wave * w);
      r.rigPos.y += 0.12 * w * (1 + 0.6 * Math.sin(u * TAU * 3));
      mantle(r, 0.22 * w + 0.08 * wave * w, t * 5);
      gown(r, 0.08 * w, 0.05 * w, 0);
      claws(r, 0.4 * w);
      r.eyeOpen = 1 - 0.5 * w;
      return true;
    }
    case 'faint': {
      // Sinks into its own cloak until the mane lies on the ground.
      const fall = ss(0.08, 0.75, u);
      r.rigPos.y -= 1.12 * fall;
      r.rot('spine', 0.3 * fall, 0, 0.06 * fall);
      r.rot('chest', 0.28 * fall, 0, 0.06 * fall);
      r.rot('neck', 0.2 * fall, 0.1 * fall, 0);
      r.rot('head', 0.24 * fall, 0.12 * fall, 0.16 * fall);
      for (const s of [1, -1]) arm(r, s, 1.0 * fall, 0.55 * fall, 0.1 * fall, 0.35 * fall, 0.2 * fall);
      mantle(r, -0.05 * fall, t);
      gown(r, 0.3 * fall, 0, 0);
      r.eyeOpen = 1 - 0.95 * ss(0, 0.6, u);
      return true;
    }
  }
  return false;
}

function lordRest(r: PoseRig, name: 'sleep' | 'sit', at: number): void {
  const t = r.time;
  const breath = Math.sin(t * 0.95);
  const asleep = name === 'sleep' ? 1 : 0;
  r.plantMode = 'none';
  r.rigPos.y -= 0.95 + 0.1 * asleep - 0.02 * breath;
  r.rigScale.y *= 1 + 0.012 * breath;
  r.rot('spine', 0.26 + 0.06 * asleep, 0, 0);
  r.rot('chest', 0.26 + 0.015 * breath, 0, 0);
  r.rot('neck', 0.2, 0, 0);
  r.rot('head', 0.22 + 0.1 * asleep + 0.015 * breath, 0, 0.08 * asleep);
  for (const s of [1, -1]) arm(r, s, 1.05, 0.12, 0.3, 0.25, 0.15);
  mantle(r, -0.02 + 0.03 * breath, t * 0.95);
  gown(r, 0.3, 0.02, 0);
  r.eyeOpen = asleep ? 1 - 0.96 * ss(0, 0.6, at) : 0.72;
}
