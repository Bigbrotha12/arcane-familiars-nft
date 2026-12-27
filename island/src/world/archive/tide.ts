import * as THREE from 'three';
import type { ArchiveIsletDef } from './layout.ts';
import { ARCHIVE_ISLET_DEFS, ARCHIVE_SOLIDS } from './layout.ts';
import { hallGeometry } from './floor.ts';
import { archiveNoiseGLSL, archiveStateGLSL, glslHex, stateUniforms } from './uniforms.ts';

/** How deep the water stands at full tide. */
export const TIDE_DEPTH = 0.24;

export interface TideView {
  root: THREE.Group;
  /** Shows the water of a hall at a level from 0 to 1. */
  show(islet: number, level: number): void;
}

/** Clear shallow water over a hall: the mosaic stays readable below it. */
function createSheet(def: ArchiveIsletDef, quality: 'high' | 'low'): THREE.Mesh {
  const spots = ARCHIVE_SOLIDS.filter((c) => c.islet === def.index)
    .slice(0, 14)
    .map((c) => new THREE.Vector3(c.x, c.z, c.r));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    defines: { HALL: def.index, SPOT_COUNT: spots.length },
    uniforms: { ...stateUniforms(), uSpots: { value: spots } },
    vertexShader: /* glsl */ `
      attribute vec2 aRim;
      varying vec2 vRim;
      varying vec3 vWPos;
      void main() {
        vRim = aRim;
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vRim;
      varying vec3 vWPos;
      uniform vec3 uSpots[SPOT_COUNT];
      uniform vec4 uPushers[12];
      uniform int uPusherCount;
      ${archiveNoiseGLSL}
      ${archiveStateGLSL}
      void main() {
        vec2 p = vWPos.xz;
        float level = uTide[HALL];
        float heal = archiveBloom(p, HALL);
        // it comes in from the walls and closes over the middle last
        float dist = distance(p, uCenter[HALL]);
        float reach = uIsletRadius[HALL] * 1.2 * (1.0 - smoothstep(0.0, 0.55, level)) - 1.0;
        float wash = (forestFbm(p * 0.5 + uTime * 0.05) - 0.5) * 3.4 + 0.25 * sin(uTime * 1.4 + p.x * 0.5);
        float front = dist - reach + wash;
        float cover = smoothstep(0.0, 0.7, front);
        if (cover < 0.004) discard;

        float shore = vRim.x;
        for (int k = 0; k < SPOT_COUNT; k++) shore = min(shore, distance(p, uSpots[k].xy) - uSpots[k].z);
        float swell = forestNoise(p * 0.7 + vec2(uTime * 0.25, -uTime * 0.17)) - forestNoise(p * 0.9 - vec2(uTime * 0.21, 4.0));
        vec3 c = mix(${glslHex(0x3f7f94)}, ${glslHex(0x37a3b4)}, heal);
        c = mix(c, ${glslHex(0x7fd0cc)}, smoothstep(0.1, 0.5, swell) * 0.4);
        float a = 0.36 + 0.06 * swell;

        float web = caustics(p * 0.95 + swell * 0.25, uTime * 1.25);
        c = mix(c, ${glslHex(0xd8f6ee)}, web * (0.24 + 0.16 * heal));
        a += web * 0.1;

        // foam where it laps against marble, and at its running edge
        float lace = forestNoise(p * 3.1 + uTime * 0.2) * 0.6 + forestNoise(p * 7.0 - uTime * 0.15) * 0.4;
        float foam = 1.0 - smoothstep(0.02, 0.32 + 0.12 * sin(uTime * 1.1 + p.x), shore + (lace - 0.5) * 0.5);
        foam *= smoothstep(-0.4, -0.12, shore);
        float run = (1.0 - smoothstep(0.1, 0.9, front + (lace - 0.5) * 0.7)) * smoothstep(0.0, 0.12, front);
        // rings run out from whoever wades
        float rings = 0.0;
        for (int k = 0; k < 12; k++) {
          if (k >= uPusherCount) break;
          float d = distance(p, uPushers[k].xy) - uPushers[k].z;
          float fadeOut = 1.0 - smoothstep(0.1, 1.9, d);
          rings = max(rings, smoothstep(0.9, 1.0, sin(d * 9.0 - uTime * 6.0 + float(k))) * fadeOut * step(-0.1, d) * 0.55);
          rings = max(rings, (1.0 - smoothstep(0.0, 0.07, abs(d - 0.05))) * 0.7);
        }
        float white = clamp(max(max(foam * 0.85, run), rings * 0.5), 0.0, 1.0);
        c = mix(c, ${glslHex(0xeefaf4)}, white);
        a = mix(a, 0.85, white);
        c = mix(c, c * vec3(1.15, 1.02, 0.85), uDawn * 0.6);
        c *= mix(0.86, 1.0, heal);
        c *= mix(vec3(1.0), vec3(0.45, 0.55, 0.75), uNight);
        gl_FragColor = vec4(c, a * cover * smoothstep(0.0, 0.2, level));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.customProgramCacheKey = () => `archive_tide_${def.index}`;
  const mesh = new THREE.Mesh(hallGeometry(def, quality === 'high' ? 96 : 64, 4, 0.02), mat);
  mesh.position.set(def.x, 0.03, def.z);
  mesh.name = `archive_tide_${def.index}`;
  mesh.visible = false;
  // Under everything that is drawn on the floor: a warning is as strong in the water as without it.
  mesh.renderOrder = 0.5;
  return mesh;
}

export function createTides(quality: 'high' | 'low'): TideView {
  const root = new THREE.Group();
  root.name = 'archive_tides';
  const sheets = ARCHIVE_ISLET_DEFS.map((d) => createSheet(d, quality));
  root.add(...sheets);
  return {
    root,
    show(islet, level): void {
      const s = sheets[islet]!;
      s.visible = level > 0.002;
      s.position.y = 0.03 + level * (TIDE_DEPTH - 0.03);
    },
  };
}
