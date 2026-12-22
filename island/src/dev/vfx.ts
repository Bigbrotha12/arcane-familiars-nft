import * as THREE from 'three';
import { createStage } from '../stage/index.ts';
import { createVfx, type VfxSystemFull } from '../vfx/index.ts';
import { GLSL_NOISE } from '../vfx/glsl.ts';
import { PAL } from '../vfx/colors.ts';
import type { Element, TelegraphShape, TelegraphView, VfxName, VfxOptions } from '../core/contracts.ts';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('stage') as HTMLCanvasElement;
const quality = params.get('quality') === 'low' ? 'low' : 'high';
const stage = createStage(canvas, quality);
const vfx: VfxSystemFull = createVfx();
stage.scene.add(vfx.root);
vfx.setGround(() => 0);

const burnt = params.get('ground') === 'burnt';
const uiHidden = params.get('ui') === '0';
const panel = document.getElementById('panel') as HTMLDivElement;
if (uiHidden) panel.classList.add('hidden');

const moodParam = params.get('mood');
if (moodParam === 'title' || moodParam === 'meadow' || moodParam === 'boss' || moodParam === 'victory') {
  stage.setMood(moodParam);
  for (let i = 0; i < 24; i++) stage.begin(0.1);
}

function col(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

let elapsed = 0;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
varying vec3 vDir;
${GLSL_NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.6, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(clamp(h * 1.45, 0.0, 1.0), 0.62));

  // Sun glow sits on the upper-left horizon.
  vec3 sunDir = normalize(vec3(-0.6, 0.16, -0.78));
  float sd = max(dot(d, sunDir), 0.0);
  float disc = smoothstep(0.9962, 0.998, sd);
  float halo = pow(sd, 26.0) * 0.85 + pow(sd, 4.0) * 0.2;
  col += vec3(1.0, 0.84, 0.58) * (disc * 4.0 + halo);

  // Cloud sea below the horizon, painted in hard toon steps.
  vec2 cuv = d.xz / (max(-d.y, 0.0) + 0.55);
  float n1 = fbm(cuv * 0.9 + vec2(uTime * 0.008, 0.0));
  float n2 = fbm(cuv * 2.2 + vec2(5.0, 9.0) - vec2(uTime * 0.012, 0.0));
  float billow = n1 * 0.72 + n2 * 0.28;
  float deepMix = smoothstep(-0.02, 0.55, -d.y);
  vec3 base = mix(uHorizon, mix(uCloudLit * 1.02, uCloudShade * 0.95, step(0.5, n2)), deepMix * 0.85);
  float lit = smoothstep(0.46, 0.5, billow);
  float mid = smoothstep(0.38, 0.42, billow);
  vec3 cloudCol = mix(uCloudShade, uCloudLit, lit);
  cloudCol = mix(uHorizon, cloudCol, mid);
  // crisp violet underside on lower parts of billows
  cloudCol = mix(cloudCol, uCloudShade * 0.92, step(0.56, n2) * (1.0 - lit) * 0.5);
  col = mix(col, cloudCol, smoothstep(-0.02, 0.12, -d.y) * 0.92);

  gl_FragColor = vec4(col, 1.0);
}
`;

const GROUND_VERT = /* glsl */ `
varying vec2 vXZ;
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GROUND_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uLit;
uniform vec3 uMid;
uniform vec3 uShade;
uniform vec3 uTip;
uniform vec3 uFlowerA;
uniform vec3 uFlowerB;
uniform vec3 uBurntA;
uniform vec3 uBurntB;
uniform vec3 uHorizon;
uniform float uBurnt;
varying vec2 vXZ;
varying vec3 vWorld;
${GLSL_NOISE}
void main() {
  vec2 p = vXZ;
  float n1 = fbm(p * 0.1 + 3.0);
  float n2 = fbm(p * 0.34 + 1.2);
  vec3 c = uLit;
  c = mix(c, uMid, step(0.52, n1 + (n2 - 0.5) * 0.12));
  c = mix(c, uShade, step(0.6, fbm(p * 0.21 + 8.0)));
  c = mix(c, uMid, step(0.56, n2) * 0.5);

  vec2 q = rot2(p, 0.55);
  vec2 cell = floor(q * 1.1);
  float h = hash12(cell);
  vec2 f = fract(q * 1.1) - 0.5;
  float dab = (1.0 - smoothstep(0.22, 0.3, length(f * vec2(1.0, 2.5)))) * step(0.78, h);
  c = mix(c, uTip, dab * 0.24);
  float dab2 = (1.0 - smoothstep(0.18, 0.26, length(f * vec2(2.2, 1.0)))) * step(0.84, hash12(cell + 31.0));
  c = mix(c, uShade, dab2 * 0.3);

  vec2 sc = p * 4.2;
  vec2 scell = floor(sc);
  float h2 = hash12(scell + 13.0);
  float fl = step(0.955, h2) * (1.0 - smoothstep(0.12, 0.2, length(fract(sc) - 0.5)));
  vec3 fc = mix(uFlowerA, uFlowerB, step(0.5, hash12(scell + 7.0)));
  c = mix(c, fc, fl * (1.0 - uBurnt));

  vec3 b = uBurntA;
  b = mix(b, uBurntB, smoothstep(0.45, 0.52, fbm(p * 0.55 + 2.0)));
  b = mix(b, uBurntA * 0.55, step(0.6, fbm(p * 1.3 + 6.0)) * 0.6);
  // glowing ember cracks
  float crack = (1.0 - smoothstep(0.02, 0.06, abs(fbm(p * 0.9 + 4.0) - 0.5))) * step(0.45, hash12(floor(p * 1.4)));
  b = mix(b, vec3(1.0, 0.36, 0.12) * 1.2, crack * 0.42);
  c = mix(c, b, uBurnt);

  float rim = smoothstep(12.6, 14.5, length(vXZ));
  c = mix(c, uShade * 0.8, rim * 0.55);
  gl_FragColor = vec4(c, 1.0);
}
`;

function buildBackdrop(isBurnt: boolean): THREE.Group {
  const group = new THREE.Group();
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uTop: { value: col(0x4f7be8) },
      uHorizon: { value: col(0xffd9b8) },
      uCloudLit: { value: col(0xfff3ea) },
      uCloudShade: { value: col(0xc9b6f2) },
    },
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 20), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  group.add(sky);

  const groundMat = new THREE.ShaderMaterial({
    vertexShader: GROUND_VERT,
    fragmentShader: GROUND_FRAG,
    uniforms: {
      uLit: { value: col(0x76c45e) },
      uMid: { value: col(0x68b254) },
      uShade: { value: col(0x2a7f60) },
      uTip: { value: col(0xc9df7a) },
      uFlowerA: { value: col(0xfff8f0) },
      uFlowerB: { value: col(0xf472b6) },
      uBurntA: { value: col(0x3b2b52) },
      uBurntB: { value: col(0x5a4e8c) },
      uHorizon: { value: col(0xffd9b8) },
      uBurnt: { value: isBurnt ? 1 : 0 },
    },
  });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(14.5, 96), groundMat);
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  const backdropState = { skyMat };
  group.userData.skyMat = backdropState.skyMat;
  return group;
}

const backdrop = buildBackdrop(burnt);
stage.scene.add(backdrop);
const target = new THREE.Vector3(0, 0.75, 0);
stage.follow(target, 1);
stage.snap();

const BURST_NAMES: VfxName[] = [
  'slash',
  'hit',
  'critHit',
  'dust',
  'dashTrail',
  'landing',
  'fireBurst',
  'waterBurst',
  'lightBurst',
  'windBurst',
  'earthBurst',
  'steam',
  'prism',
  'solarFlare',
  'heal',
  'tameHearts',
  'tameBurst',
  'purify',
  'swapIn',
  'petals',
  'levelUp',
  'summon',
];

const EXTRA_DEMOS = [
  'telegraph-circle',
  'telegraph-ring',
  'telegraph-line',
  'telegraph-cone',
  'telegraph-friendly',
  'projectile-fire',
  'projectile-water',
  'projectile-light',
  'projectile-wind',
  'projectile-earth',
  'beam',
  'damage',
];

let loopMode = true;

const BURST_OPTIONS: Partial<Record<VfxName, VfxOptions>> = {
  slash: { dir: 0.5, radius: 2.8, color: 0xffd15c },
  hit: { dir: 0.4 },
  critHit: { dir: 0.4 },
  dashTrail: { dir: 2.4, color: 0xffd15c },
  swapIn: { color: 0x3b9cf6 },
  lightBurst: { color: 0xffd15c },
  windBurst: { color: 0x2dd4bf },
};

const origin = new THREE.Vector3(0, 0, 0);

interface Demo {
  update(dt: number): void;
}

function makeTelegraph(name: string): Demo {
  let shape: TelegraphShape;
  let hostile = true;
  let color: number | undefined;
  if (name === 'telegraph-circle') {
    shape = { kind: 'circle', x: 0, z: 0, radius: 3.2 };
  } else if (name === 'telegraph-ring') {
    shape = { kind: 'ring', x: 0, z: 0, inner: 1.3, outer: 3.3 };
  } else if (name === 'telegraph-line') {
    shape = { kind: 'line', x: -3.4, z: 0, dir: Math.PI / 2, length: 6.4, width: 1.5 };
  } else if (name === 'telegraph-cone') {
    shape = { kind: 'cone', x: -3.4, z: 0.7, dir: Math.PI / 2 - 0.12, radius: 5.2, angle: 1.65 };
  } else {
    shape = { kind: 'circle', x: 0, z: 0, radius: 2.5 };
    hostile = false;
    color = 0x2dd4bf;
  }
  const view: TelegraphView = vfx.telegraph(shape, hostile, color);
  let t = 0;
  return {
    update: (dt: number) => {
      t += dt;
      if (t > 2.8) t = 0;
      view.setProgress(Math.min(1, t / 1.1));
    },
  };
}

function makeProjectile(el: Element): Demo {
  let t = 0;
  let destroyed = false;
  let proj = vfx.projectile(el, 0.3);
  const setAt = (u: number) => {
    const x = -4.6 + 9.2 * u;
    const y = 1.35 + Math.sin(u * Math.PI) * 0.5;
    const z = Math.sin(u * Math.PI * 2) * 0.8;
    proj.setPosition(x, y, z);
  };
  setAt(0);
  return {
    update: (dt: number) => {
      t += dt;
      if (t < 1.8) {
        setAt(t / 1.8);
      } else {
        if (!destroyed) {
          proj.destroy(true);
          destroyed = true;
        }
        if (loopMode && t > 3.0) {
          t = 0;
          destroyed = false;
          proj = vfx.projectile(el, 0.3);
          setAt(0);
        }
      }
    },
  };
}

function makeBeam(): Demo {
  let t = 0;
  let spawnedAt = -10;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const from = () => {
    a.set(Math.sin(t * 1.6) * 4.4, 1.4 + Math.sin(t * 2.6) * 0.55, Math.cos(t * 1.6) * 1.4);
    return a;
  };
  const to = () => {
    b.set(-Math.sin(t * 1.2) * 4.4, 1.6 + Math.cos(t * 2.1) * 0.65, Math.sin(t * 0.9) * 1.4);
    return b;
  };
  const spawn = () => {
    spawnedAt = t;
    vfx.beam(from, to, 0x2dd4bf, 1.5);
  };
  spawn();
  return {
    update: (dt: number) => {
      t += dt;
      if (t - spawnedAt > 1.75 && loopMode) spawn();
    },
  };
}

function makeDamage(): Demo {
  const spawn = () => {
    vfx.damageNumber(new THREE.Vector3(-4.4, 2.2, 0), '128', 'normal');
    vfx.damageNumber(new THREE.Vector3(-2.6, 3.0, 0), '342!', 'crit');
    vfx.damageNumber(new THREE.Vector3(0.4, -1.1, 0), 'STEAM BURST!', 'reaction');
    vfx.damageNumber(new THREE.Vector3(4.2, 2.0, 0), '64', 'hurt');
    vfx.damageNumber(new THREE.Vector3(-4.2, 0.6, 0.4), '+12', 'heal');
  };
  spawn();
  let t = 0;
  return {
    update: (dt: number) => {
      t += dt;
      if (loopMode && t > 2.6) {
        t = 0;
        spawn();
      }
    },
  };
}

function createDemo(name: string): Demo {
  if (name.startsWith('telegraph-')) return makeTelegraph(name);
  if (name.startsWith('projectile-')) {
    const el = name.slice('projectile-'.length) as Element;
    return makeProjectile(el === 'water' || el === 'light' || el === 'wind' || el === 'earth' ? el : 'fire');
  }
  if (name === 'beam') return makeBeam();
  if (name === 'damage') return makeDamage();
  const burstName = name as VfxName;
  const opts = BURST_OPTIONS[burstName];
  const spawnBurst = () => {
    vfx.burst(burstName, origin, opts);
  };
  spawnBurst();
  let t = 0;
  return {
    update: (dt: number) => {
      t += dt;
      if (loopMode && t > 2.6) {
        t = 0;
        spawnBurst();
      }
    },
  };
}

let currentName = '';
let currentDemo: Demo | null = null;

function renderFrozen(name: string, t: number): void {
  vfx.clear();
  loopMode = false;
  currentDemo = createDemo(name);
  let done = 0;
  const step = 1 / 120;
  while (done < t - 1e-6) {
    const s = Math.min(step, t - done);
    currentDemo.update(s);
    const scaled = stage.begin(s);
    elapsed += s;
    backdrop.userData.skyMat.uniforms.uTime.value = elapsed;
    vfx.update(scaled, stage.camera);
    done += s;
  }
  if (t <= 1e-6) {
    vfx.update(0, stage.camera);
  }
  currentDemo = null;
}

const status = document.getElementById('status') as HTMLSpanElement;
const grid = document.getElementById('grid') as HTMLDivElement;
const buttons = new Map<string, HTMLButtonElement>();

function labelFor(name: string): string {
  return name.replace(/([A-Z])/g, ' $1').replace(/-/g, ' ').toLowerCase().trim();
}

function setStatus(name: string): void {
  if (!status) return;
  const freeze = params.get('t');
  status.textContent = name ? `${name}${freeze !== null ? ' @ ' + freeze + 's' : ''}` : '';
}

function startDemo(name: string): void {
  currentName = name;
  for (const [n, b] of buttons) b.classList.toggle('active', n === name);
  setStatus(name);
  const freeze = params.get('t');
  if (freeze !== null) {
    const t = Math.max(0, Number(freeze) || 0);
    renderFrozen(name, t);
    return;
  }
  loopMode = true;
  vfx.clear();
  currentDemo = createDemo(name);
  elapsed = 0;
}

function makeGrid(): HTMLDivElement {
  const d = document.createElement('div');
  d.style.display = 'grid';
  d.style.gridTemplateColumns = '1fr 1fr';
  d.style.gap = '5px';
  d.style.marginBottom = '6px';
  grid.appendChild(d);
  return d;
}

function addGroup(title: string, names: string[]): void {
  const h = document.createElement('div');
  h.className = 'section';
  h.textContent = title;
  grid.appendChild(h);
  const g = makeGrid();
  for (const name of names) {
    const b = document.createElement('button');
    b.textContent = labelFor(name);
    b.dataset.name = name;
    b.addEventListener('click', () => startDemo(name));
    buttons.set(name, b);
    g.appendChild(b);
  }
}
addGroup('Bursts', BURST_NAMES);
addGroup('Telegraphs', EXTRA_DEMOS.filter((n) => n.startsWith('telegraph-')));
addGroup('Projectiles', EXTRA_DEMOS.filter((n) => n.startsWith('projectile-')));
addGroup('Other', EXTRA_DEMOS.filter((n) => n === 'beam' || n === 'damage'));
const initialName = params.get('name') ?? '';
if (initialName) startDemo(initialName);

(window as unknown as { __vfx: unknown }).__vfx = {
  stage,
  vfx,
  play: (name: string, t?: number) => {
    if (t !== undefined) {
      params.set('t', String(t));
      renderFrozen(name, t);
      currentName = name;
      setStatus(name);
    } else {
      params.delete('t');
      startDemo(name);
    }
  },
  pal: PAL,
};

// Initial paint (for the plain grid view).
vfx.update(0, stage.camera);
stage.render();

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const freeze = params.get('t');
  if (freeze !== null) {
    // Frozen: re-render the same instant so window resizes still look right.
    stage.begin(0);
    vfx.update(0, stage.camera);
    stage.render();
  } else {
    if (currentDemo) currentDemo.update(dt);
    elapsed += dt;
    backdrop.userData.skyMat.uniforms.uTime.value = elapsed;
    const scaled = stage.begin(dt);
    vfx.update(scaled, stage.camera);
    stage.render();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
