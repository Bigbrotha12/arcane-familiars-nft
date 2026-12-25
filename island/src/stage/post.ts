import * as THREE from 'three';
import type { MoodParams } from './mood.ts';

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** One undefined pixel would spread through the bloom into a black box; comparisons with NaN are false. */
const FINITE = /* glsl */ `
float finite1(float x) { return x >= 0.0 && x <= 65504.0 ? x : 0.0; }
vec3 finite(vec3 c) { return vec3(finite1(c.r), finite1(c.g), finite1(c.b)); }
`;

const PREFILTER_FRAG = /* glsl */ `
${FINITE}
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;

vec3 tap(vec2 o) { return finite(texture2D(tScene, vUv + o * uTexel).rgb); }

void main() {
  vec3 c = (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
  gl_FragColor = vec4(c * contrib, 1.0);
}
`;

const DOWNSAMPLE_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;

vec3 S(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }

void main() {
  vec3 a = S(vec2(-2.0, -2.0));
  vec3 b = S(vec2( 0.0, -2.0));
  vec3 c = S(vec2( 2.0, -2.0));
  vec3 d = S(vec2(-2.0,  0.0));
  vec3 e = S(vec2( 0.0,  0.0));
  vec3 f = S(vec2( 2.0,  0.0));
  vec3 g = S(vec2(-2.0,  2.0));
  vec3 h = S(vec2( 0.0,  2.0));
  vec3 i = S(vec2( 2.0,  2.0));
  vec3 j = S(vec2(-1.0, -1.0));
  vec3 k = S(vec2( 1.0, -1.0));
  vec3 l = S(vec2(-1.0,  1.0));
  vec3 m = S(vec2( 1.0,  1.0));
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(col, 1.0);
}
`;

const UPSAMPLE_FRAG = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform vec2 uTexel;
uniform float uScatter;
varying vec2 vUv;

vec3 T(vec2 o) { return texture2D(tHigh, vUv + o * uTexel).rgb; }

void main() {
  vec3 high = T(vec2(0.0)) * 4.0;
  high += (T(vec2(-1.0, 0.0)) + T(vec2(1.0, 0.0)) + T(vec2(0.0, -1.0)) + T(vec2(0.0, 1.0))) * 2.0;
  high += T(vec2(-1.0, -1.0)) + T(vec2(1.0, -1.0)) + T(vec2(-1.0, 1.0)) + T(vec2(1.0, 1.0));
  high *= 1.0 / 16.0;
  vec3 low = texture2D(tLow, vUv).rgb;
  gl_FragColor = vec4(low + high * uScatter, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
${FINITE}
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform float uTime;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uBloom;
uniform float uVignette;
uniform float uGrain;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform vec3 uBloomTint;
varying vec2 vUv;

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 toSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec3 col = finite(texture2D(tScene, vUv).rgb);
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  col += bloom * uBloomTint * uBloom;

  col *= uExposure;
  col = aces(col);

  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float shadowW = 1.0 - smoothstep(0.0, 0.42, lum);
  float highW = smoothstep(0.32, 0.9, lum);
  col *= mix(vec3(1.0), uShadowTint, shadowW);
  col *= mix(vec3(1.0), uHighlightTint, highW);

  col = clamp(col, 0.0, 1.0);
  col = toSRGB(col);

  col = (col - 0.5) * uContrast + 0.5;
  col = clamp(col, 0.0, 1.0);
  lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // Keep more hue in bright display highlights instead of letting them wash to cream.
  float sat = uSaturation + 0.24 * smoothstep(0.62, 0.94, lum);
  col = clamp(mix(vec3(lum), col, sat), 0.0, 1.0);

  vec2 q = vUv - 0.5;
  float vig = dot(q, q);
  col *= 1.0 - uVignette * smoothstep(0.08, 0.68, vig);

  float n = hash(floor(vUv * uResolution) + fract(uTime) * vec2(173.1, 91.7));
  col += (n - 0.5) * uGrain * (1.0 - 0.35 * lum);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

interface PassTarget {
  readonly rt: THREE.WebGLRenderTarget;
}

export class PostChain {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly quality: 'high' | 'low';
  private readonly fsScene = new THREE.Scene();
  private readonly fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly fsMesh: THREE.Mesh;
  private readonly fsGeo: THREE.PlaneGeometry;
  private readonly prefilterMat: THREE.ShaderMaterial;
  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private down: PassTarget[] = [];
  private up: PassTarget[] = [];
  private width = 0;
  private height = 0;
  readonly levels: number;
  private readonly threshold = 1.5;
  private readonly knee = 0.25;
  private bloomStrengthBoost: number;

  constructor(renderer: THREE.WebGLRenderer, quality: 'high' | 'low') {
    this.renderer = renderer;
    this.quality = quality;
    this.levels = quality === 'high' ? 5 : 3;
    this.bloomStrengthBoost = quality === 'high' ? 1 : 0.85;

    this.fsGeo = new THREE.PlaneGeometry(2, 2);
    const matBase = { vertexShader: FS_VERT, depthTest: false, depthWrite: false };
    this.prefilterMat = new THREE.ShaderMaterial({
      ...matBase,
      fragmentShader: PREFILTER_FRAG,
      uniforms: {
        tScene: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uThreshold: { value: this.threshold },
        uKnee: { value: this.knee },
      },
    });
    this.downMat = new THREE.ShaderMaterial({
      ...matBase,
      fragmentShader: DOWNSAMPLE_FRAG,
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
    });
    this.upMat = new THREE.ShaderMaterial({
      ...matBase,
      fragmentShader: UPSAMPLE_FRAG,
      uniforms: {
        tLow: { value: null },
        tHigh: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uScatter: { value: 0.72 },
      },
    });
    this.compositeMat = new THREE.ShaderMaterial({
      ...matBase,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uExposure: { value: 1 },
        uContrast: { value: 1 },
        uSaturation: { value: 1 },
        uBloom: { value: 0.7 },
        uVignette: { value: 0.25 },
        uGrain: { value: 0.02 },
        uShadowTint: { value: new THREE.Vector3(1, 1, 1) },
        uHighlightTint: { value: new THREE.Vector3(1, 1, 1) },
        uBloomTint: { value: new THREE.Vector3(1, 1, 1) },
      },
    });
    this.fsMesh = new THREE.Mesh(this.fsGeo, this.compositeMat);
    this.fsMesh.frustumCulled = false;
    this.fsScene.add(this.fsMesh);
  }

  private makeRT(w: number, h: number, msaa: boolean, depth: boolean): THREE.WebGLRenderTarget {
    const rt = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: depth,
      stencilBuffer: false,
      generateMipmaps: false,
      samples: msaa && this.quality === 'high' ? 4 : 0,
    });
    rt.texture.colorSpace = THREE.NoColorSpace;
    return rt;
  }

  private disposeTargets(): void {
    this.sceneRT?.dispose();
    this.sceneRT = null;
    for (const t of this.down) t.rt.dispose();
    for (const t of this.up) t.rt.dispose();
    this.down = [];
    this.up = [];
  }

  resize(w: number, h: number): void {
    w = Math.max(2, Math.floor(w));
    h = Math.max(2, Math.floor(h));
    if (w === this.width && h === this.height && this.sceneRT) return;
    this.width = w;
    this.height = h;
    this.disposeTargets();
    this.sceneRT = this.makeRT(w, h, true, true);
    for (let i = 0; i < this.levels; i++) {
      const div = 2 << i;
      const bw = Math.max(2, Math.floor(w / div));
      const bh = Math.max(2, Math.floor(h / div));
      this.down.push({ rt: this.makeRT(bw, bh, false, false) });
      if (i < this.levels - 1) this.up.push({ rt: this.makeRT(bw, bh, false, false) });
    }
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.fsMesh.material = mat;
    this.renderer.setRenderTarget(target);
    // Phone GPUs otherwise load the old picture back in before drawing over it.
    this.renderer.clear(true, true, false);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    mood: MoodParams,
    time: number,
    clearColor: THREE.Color
  ): void {
    const r = this.renderer;
    if (!this.sceneRT) return;
    r.setRenderTarget(this.sceneRT);
    r.setClearColor(clearColor, 1);
    // Cleared inside render(), after the shadow map, so the scene stays one pass on phone GPUs.
    r.autoClear = true;
    r.render(scene, camera);
    r.autoClear = false;

    const pu = this.prefilterMat.uniforms;
    pu.tScene.value = this.sceneRT.texture;
    (pu.uTexel.value as THREE.Vector2).set(1 / this.width, 1 / this.height);
    this.pass(this.prefilterMat, this.down[0].rt);

    const du = this.downMat.uniforms;
    for (let i = 1; i < this.levels; i++) {
      const src = this.down[i - 1].rt;
      du.tSrc.value = src.texture;
      // One texel at the source resolution.
      (du.uTexel.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
      this.pass(this.downMat, this.down[i].rt);
    }

    const uu = this.upMat.uniforms;
    for (let i = this.levels - 2; i >= 0; i--) {
      const high = i === this.levels - 2 ? this.down[this.levels - 1].rt : this.up[i + 1].rt;
      const highW = high.width;
      const highH = high.height;
      uu.tLow.value = this.down[i].rt.texture;
      uu.tHigh.value = high.texture;
      (uu.uTexel.value as THREE.Vector2).set(1 / highW, 1 / highH);
      uu.uScatter.value = 0.72;
      this.pass(this.upMat, this.up[i].rt);
    }

    const cu = this.compositeMat.uniforms;
    cu.tScene.value = this.sceneRT.texture;
    cu.tBloom.value = this.up[0].rt.texture;
    (cu.uResolution.value as THREE.Vector2).set(this.width, this.height);
    cu.uTime.value = time;
    cu.uExposure.value = mood.exposure;
    cu.uContrast.value = mood.contrast;
    cu.uSaturation.value = mood.saturation;
    cu.uBloom.value = mood.bloom * this.bloomStrengthBoost;
    cu.uVignette.value = mood.vignette;
    cu.uGrain.value = mood.grain;
    (cu.uShadowTint.value as THREE.Vector3).set(mood.shadowTint[0], mood.shadowTint[1], mood.shadowTint[2]);
    (cu.uHighlightTint.value as THREE.Vector3).set(mood.highlightTint[0], mood.highlightTint[1], mood.highlightTint[2]);
    (cu.uBloomTint.value as THREE.Vector3).set(mood.bloomTint[0], mood.bloomTint[1], mood.bloomTint[2]);
    this.pass(this.compositeMat, null);
  }

  dispose(): void {
    this.disposeTargets();
    this.prefilterMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.compositeMat.dispose();
    this.fsGeo.dispose();
  }
}
