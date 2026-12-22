import * as THREE from 'three';
import { GLSL_NOISE } from './glsl.ts';
import { PAL } from './colors.ts';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uSweep;
uniform float uErode;
uniform float uAlpha;
uniform vec3 uColorHot;
uniform vec3 uColorMain;
uniform vec3 uInk;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
  vec2 uv = vUv;
  float shown = 1.0 - smoothstep(uSweep - 0.045, uSweep, uv.x);
  if (shown < 0.01) discard;

  float edge = min(uv.y, 1.0 - uv.y);
  float streak = fbm(vec2(uv.x * 8.0 + 3.0, uv.y * 2.4));
  float streak2 = vnoise(vec2(uv.x * 26.0 - uSweep * 5.0, uv.y * 3.2 + 1.7));
  float wob = (vnoise(vec2(uv.x * 17.0, uv.y * 5.0)) - 0.5) * 0.055;

  float mainMask = smoothstep(0.075, 0.14, edge + wob);
  vec3 baseCol = pow(max(uColorMain, vec3(0.0)), vec3(1.3));
  vec3 body = baseCol * 0.98;
  vec3 bodyDark = mix(baseCol, uInk, 0.36) * 0.95;
  vec3 bodyLight = mix(baseCol, uColorHot, 0.22) * 1.0;

  vec3 col = uInk;
  col = mix(col, mix(bodyDark, body, smoothstep(0.22, 0.55, uv.y)), mainMask);
  col = mix(col, bodyLight, smoothstep(0.5, 0.82, streak + uv.y * 0.25) * mainMask * 0.4);

  float corePos = 0.46 + 0.08 * sin(uv.x * 21.0) + (streak - 0.5) * 0.22;
  float core = 1.0 - smoothstep(0.045, 0.12, abs(uv.y - corePos));
  col = mix(col, mix(baseCol, uColorHot, 0.4) * 1.04, core * mainMask * 0.55);

  float bright = smoothstep(0.64, 0.76, streak2) * smoothstep(0.06, 0.16, edge);
  col = mix(col, mix(baseCol, uColorHot, 0.38) * 1.08, bright * 0.65);

  // White leading edge: outer contour of the arc and the sweeping head.
  float rimW = smoothstep(0.8, 0.975, uv.y + wob * 0.65) * mainMask;
  col = mix(col, uColorHot * 1.85, rimW * 0.95);
  float head = 1.0 - smoothstep(0.0, 0.065, abs(uv.x - uSweep + 0.028));
  col = mix(col, uColorHot * 2.0, head * 0.95);

  float n = fbm(vec2(uv.x * 9.0, uv.y * 2.4) + vec2(2.0, 5.0));
  float cut = uErode * 1.3 - 0.12;
  float keep = smoothstep(cut - 0.03, cut + 0.03, n + streak * 0.18);

  float alpha = shown * keep * uAlpha;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
}
`;
interface SlashItem {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  life: number;
  sweepTime: number;
  radius: number;
}

const MAX = 4;
const tmpColor = new THREE.Color();

function buildCrescentGeometry(): THREE.BufferGeometry {
  const ARC = 2.897; // 166 degrees
  const NU = 34;
  const NV = 7;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let iu = 0; iu <= NU; iu++) {
    const u = iu / NU;
    const angle = (u - 0.5) * ARC;
    const thick = 0.44 * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.82);
    const inner = 1.0 - thick;
    for (let iv = 0; iv <= NV; iv++) {
      const v = iv / NV;
      const r = inner + (1.0 - inner) * v;
      positions.push(Math.sin(angle) * r, 0, Math.cos(angle) * r);
      uvs.push(u, v);
    }
  }
  for (let iu = 0; iu < NU; iu++) {
    for (let iv = 0; iv < NV; iv++) {
      const a = iu * (NV + 1) + iv;
      const b = a + 1;
      const c = a + (NV + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class SlashPool {
  private readonly items: SlashItem[] = [];
  private cursor = 0;
  private readonly geometry: THREE.BufferGeometry;

  constructor(root: THREE.Object3D) {
    this.geometry = buildCrescentGeometry();
    for (let i = 0; i < MAX; i++) {
      const material = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uSweep: { value: 0 },
          uErode: { value: 0 },
          uAlpha: { value: 1 },
          uColorHot: { value: new THREE.Vector3(1, 1, 1) },
          uColorMain: { value: new THREE.Vector3(PAL.goldLight[0], PAL.goldLight[1], PAL.goldLight[2]) },
          uInk: { value: new THREE.Vector3(PAL.ink[0], PAL.ink[1], PAL.ink[2]) },
        },
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      root.add(mesh);
      this.items.push({ active: false, mesh, material, age: 0, life: 0.36, sweepTime: 0.12, radius: 2.1 });
    }
  }

  spawn(
    x: number,
    y: number,
    z: number,
    dir: number,
    radius: number,
    colorHex: number | undefined,
    duration?: number
  ): void {
    let item = this.items[this.cursor];
    for (let n = 0; n < MAX; n++) {
      const c = this.items[(this.cursor + n) % MAX];
      if (!c.active) {
        item = c;
        this.cursor = (this.cursor + n + 1) % MAX;
        break;
      }
    }
    if (item.active) this.cursor = (this.cursor + 1) % MAX;
    item.active = true;
    item.age = 0;
    item.life = Math.max(0.2, duration ?? 0.46);
    item.sweepTime = Math.min(0.12, item.life * 0.35);
    item.radius = Math.max(0.5, radius);
    const c = item.material.uniforms.uColorMain.value as THREE.Vector3;
    tmpColor.setHex(colorHex ?? 0xffd15c);
    c.set(tmpColor.r, tmpColor.g, tmpColor.b);
    item.mesh.position.set(x, y, z);
    item.mesh.rotation.set(0, dir, 0);
    item.mesh.scale.setScalar(item.radius * 0.98);
    item.mesh.visible = true;
    item.material.uniforms.uSweep.value = 0;
    item.material.uniforms.uErode.value = 0;
    item.material.uniforms.uAlpha.value = 1;
  }

  update(dt: number): void {
    for (const it of this.items) {
      if (!it.active) continue;
      it.age += dt;
      if (it.age >= it.life) {
        it.active = false;
        it.mesh.visible = false;
        continue;
      }
      const t = it.age / it.life;
      const sweep = Math.min(1, it.age / it.sweepTime);
      it.material.uniforms.uSweep.value = 1 - Math.pow(1 - sweep, 1.6);
      const after = Math.max(0, it.age - it.sweepTime);
      const erodeSpan = Math.max(0.05, it.life - it.sweepTime);
      const erode = Math.min(1.15, (after / erodeSpan) * 1.15);
      it.material.uniforms.uErode.value = erode;
      const fade = t > 0.86 ? Math.max(0, 1 - (t - 0.86) / 0.14) : 1;
      it.material.uniforms.uAlpha.value = fade;
      const scale = it.radius * (0.94 + 0.18 * Math.min(1, t * 2.2));
      it.mesh.scale.setScalar(scale);
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const it of this.items) if (it.active) n++;
    return n;
  }

  clear(): void {
    for (const it of this.items) {
      it.active = false;
      it.mesh.visible = false;
    }
  }

  dispose(): void {
    this.clear();
    for (const it of this.items) it.material.dispose();
    this.geometry.dispose();
  }
}
