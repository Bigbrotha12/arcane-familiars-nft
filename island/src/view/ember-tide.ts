import * as THREE from 'three';
import type { Game } from '../game/sim.ts';
import type { LavaTideView } from '../game/second/tide-rule.ts';
import type { PoolView } from '../game/ember/shared.ts';
import { EMBER_ISLET_DEFS, EMBER_STONES, TIDE_REACH, TIDE_SHORE } from '../world/ember/layout.ts';
import { emberNoiseGLSL, glslHex } from '../world/ember/uniforms.ts';
import { NOISE_TEXTURE_UNIFORM } from '../world/noiseTexture.ts';
import { smoothstep } from './common.ts';

const LAVA_Y = 0.082;

const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uIslet;
uniform float uPhase;
uniform float uLevel;
uniform float uWarn;
uniform float uReach;
uniform float uShore;
uniform vec4 uPools[3];
uniform float uGlass[3];
uniform vec3 uStones[2];
varying vec2 vP;
${emberNoiseGLSL}
void main() {
  vec2 l = vP - uIslet.xy;
  float a = atan(l.y, l.x);
  // the shoreline of boundaryRadius() in the layout
  float rim = uIslet.z * (1.0 + 0.05 * sin(3.0 * a + uPhase * 1.3) + 0.03 * sin(5.0 * a - uPhase * 0.9 + 1.1)
    + 0.017 * sin(8.0 * a + uPhase * 2.1 + 0.7) + 0.01 * sin(11.0 * a - uPhase * 1.7));
  float shore = rim - length(l);
  if (shore < 0.0) discard;

  float level = max(uLevel, uWarn);
  float cover = level * uShore - shore;
  for (int k = 0; k < 3; k++) {
    vec4 q = uPools[k];
    if (q.w > 0.02) cover = max(cover, level * uReach * q.w - (distance(vP, q.xy) - q.z));
  }
  float dry = 99.0;
  for (int k = 0; k < 2; k++) dry = min(dry, distance(vP, uStones[k].xy) - uStones[k].z);
  for (int k = 0; k < 3; k++) if (uGlass[k] > 0.5) dry = min(dry, distance(vP, uPools[k].xy) - uPools[k].z);
  float slow = emberFbm(vP * 0.22 + vec2(uTime * 0.035, -uTime * 0.05));
  cover += (slow - 0.5) * 0.9;
  float inside = min(cover, dry + 0.12);
  if (inside < -0.35) discard;

  float flow = emberFbm(vP * 0.36 + vec2(slow * 2.2 - uTime * 0.06, slow * 1.4 + uTime * 0.045));

  if (uWarn > 0.0) {
    // the ground glows through where the lava is going to be
    float veins = 1.0 - smoothstep(0.02, 0.13, abs(flow - 0.5));
    float beat = 0.62 + 0.38 * sin(uTime * 7.0);
    float line = 1.0 - smoothstep(0.0, 0.34, abs(dry - 0.22));
    float glow = veins * 0.6 * smoothstep(0.0, 1.2, inside) + 0.13 + line * 0.55;
    vec3 c = mix(${glslHex(0xff5a1c)}, ${glslHex(0xffc257)}, veins * 0.7 + line * 0.5);
    gl_FragColor = vec4(c, glow * beat * smoothstep(-0.1, 0.35, cover) * uWarn);
  } else {
    float hot = emberNoise(vP * 1.15 + vec2(flow * 3.0 + uTime * 0.09, slow * 4.0 - uTime * 0.12));
    // kept dark and slow, so that familiars and warnings stand out on it
    vec3 c = mix(${glslHex(0x5e1412)}, ${glslHex(0xa82c14)}, smoothstep(0.32, 0.6, flow));
    float vein = 1.0 - smoothstep(0.0, 0.055, abs(flow - 0.52));
    c = mix(c, ${glslHex(0xf0761f)}, vein * (0.45 + 0.4 * hot));
    c = mix(c, ${glslHex(0xffc86a)}, vein * vein * smoothstep(0.5, 0.85, hot) * 0.7);
    // dark skin drifting on it
    float skin = smoothstep(0.5, 0.58, emberFbm(vP * 0.5 + vec2(3.0 - uTime * 0.05, 7.0 + uTime * 0.03)));
    c = mix(c, ${glslHex(0x331018)}, skin * 0.8 * (1.0 - vein * 0.6));
    // bright lip at the moving front and round everything that stays dry
    float lip = exp(-max(inside, 0.0) * 3.4);
    c += ${glslHex(0xffc45a)} * lip * 0.7;
    float alpha = smoothstep(-0.3, 0.05, inside);
    gl_FragColor = vec4(c, alpha * 0.97);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface TideRuleLike {
  tide?: LavaTideView;
  pools?: readonly PoolView[];
}

export interface EmberTideSheet {
  mesh: THREE.Mesh;
  sync(game: Game, rule: TideRuleLike | null, time: number): void;
  hide(): void;
}

/** The lava over the floor of one island. Its outline follows TideRule.floodedAt. */
export function createEmberTide(): EmberTideSheet {
  const u = {
    uNoiseTex: NOISE_TEXTURE_UNIFORM,
    uTime: { value: 0 },
    uIslet: { value: new THREE.Vector3() },
    uPhase: { value: 0 },
    uLevel: { value: 0 },
    uWarn: { value: 0 },
    uReach: { value: 0 },
    uShore: { value: 0 },
    uPools: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
    uGlass: { value: [0, 0, 0] },
    uStones: { value: [0, 1].map(() => new THREE.Vector3()) },
  };
  const geo = new THREE.CircleGeometry(1.12, 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ember_tide';
  mesh.renderOrder = -3;
  mesh.visible = false;
  return {
    mesh,
    hide(): void {
      mesh.visible = false;
    },
    sync(_game, rule, time): void {
      const tide = rule?.tide;
      const def = tide ? EMBER_ISLET_DEFS[tide.islet] : undefined;
      mesh.visible = !!def && !!tide && tide.state !== 'low';
      if (!mesh.visible || !def || !tide) return;
      mesh.position.set(def.x, LAVA_Y, def.z);
      mesh.scale.set(def.radius, 1, def.radius);
      u.uTime.value = time;
      u.uIslet.value.set(def.x, def.z, def.radius);
      u.uPhase.value = def.phase;
      u.uLevel.value = tide.level;
      u.uWarn.value = tide.state === 'warn' ? smoothstep(0, 0.35, tide.t / tide.dur) : 0;
      u.uReach.value = TIDE_REACH[tide.islet]!;
      u.uShore.value = TIDE_SHORE * def.radius;
      let k = 0;
      rule?.pools?.forEach((p, i) => {
        if (p.islet !== tide.islet || k > 2) return;
        u.uPools.value[k]!.set(p.x, p.z, p.r, tide.feed[i] ?? 0);
        u.uGlass.value[k] = p.state === 'glass' ? 1 : 0;
        k++;
      });
      for (; k < 3; k++) {
        u.uPools.value[k]!.set(0, 0, 0, 0);
        u.uGlass.value[k] = 0;
      }
      u.uStones.value.forEach((v, i) => {
        const s = EMBER_STONES[tide.islet]![i]!;
        v.set(s.x, s.z, s.r);
      });
    },
  };
}
