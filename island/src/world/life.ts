import * as THREE from 'three';
import { ISLET_DEFS } from './layout.ts';
import { BLIGHT_UNIFORMS, WORLD_UNIFORMS, bloomFunctions, bloomUniformDecl, glslNoise } from './toon.ts';
import { mulberry32 } from './noise.ts';

export interface LifeView {
  root: THREE.Group;
}

function quadBase(): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(1, 1, 1, 1);
}

export function createLife(quality: 'high' | 'low'): LifeView {
  const root = new THREE.Group();
  root.name = 'life';
  const rnd = mulberry32(8821);

  // --- butterflies on lush islets ---
  const butterflyCount = quality === 'high' ? 30 : 16;
  const bBase: number[] = [];
  const bSeed: number[] = [];
  const bSize: number[] = [];
  const bHue: number[] = [];
  const bIslet: number[] = [];
  for (let i = 0; i < butterflyCount; i++) {
    const isl = i % ISLET_DEFS.length;
    const d = ISLET_DEFS[isl]!;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * d.radius * 0.78;
    bBase.push(d.x + Math.cos(a) * rr, 0, d.z + Math.sin(a) * rr);
    bSeed.push(rnd(), rnd(), rnd());
    bSize.push(0.22 + rnd() * 0.13);
    bHue.push(rnd());
    bIslet.push(isl);
  }
  const bGeo = new THREE.InstancedBufferGeometry();
  const qb = quadBase();
  bGeo.index = qb.index;
  bGeo.setAttribute('position', qb.attributes.position!);
  bGeo.setAttribute('uv', qb.attributes.uv!);
  bGeo.setAttribute('aBase', new THREE.InstancedBufferAttribute(new Float32Array(bBase), 3));
  bGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(bSeed), 3));
  bGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(bSize), 1));
  bGeo.setAttribute('aHue', new THREE.InstancedBufferAttribute(new Float32Array(bHue), 1));
  bGeo.setAttribute('aIslet', new THREE.InstancedBufferAttribute(new Float32Array(bIslet), 1));
  qb.dispose();
  bGeo.instanceCount = butterflyCount;
  bGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -60), 400);
  const bMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: WORLD_UNIFORMS.uTime,
      uCenter: WORLD_UNIFORMS.uCenter,
      uIsletRadius: WORLD_UNIFORMS.uIsletRadius,
      uBloom: WORLD_UNIFORMS.uBloom,
      ...BLIGHT_UNIFORMS,
    },
    vertexShader: /* glsl */ `
      ${bloomUniformDecl}
      attribute vec3 aBase;
      attribute vec3 aSeed;
      attribute float aSize;
      attribute float aHue;
      attribute float aIslet;
      varying vec2 vLocal;
      varying float vHue;
      varying float vFlap;
      varying float vVis;
      ${bloomFunctions}
      void main() {
        float lb = localBloomAt(aBase.xz, int(aIslet));
        vVis = smoothstep(0.42, 0.82, lb);
        vec3 c = aBase;
        float t = uTime;
        c.x += sin(t * (0.55 + aSeed.x * 0.5) + aSeed.y * 6.2831) * 1.8 + sin(t * 2.1 + aSeed.z * 9.0) * 0.32;
        c.y = 0.55 + sin(t * (1.1 + aSeed.y * 0.7) + aSeed.z * 6.2831) * 0.42 + sin(t * 2.7 + aSeed.x * 11.0) * 0.1;
        c.z += cos(t * (0.5 + aSeed.y * 0.5) + aSeed.x * 6.2831) * 1.8 + cos(t * 1.9 + aSeed.z * 7.0) * 0.32;
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float flap = 0.25 + 0.75 * abs(sin(t * (11.0 + aSeed.x * 5.0) + aSeed.y * 6.2831));
        vFlap = flap;
        float sc = aSize * vVis;
        vec3 wp = c + camRight * (position.x * sc * 1.25 * flap) + camUp * (position.y * sc);
        vLocal = uv * 2.0 - 1.0;
        vHue = aHue;
        if (vVis <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vLocal;
      varying float vHue;
      varying float vFlap;
      varying float vVis;
      void main() {
        vec2 p = vLocal;
        // two wing lobes plus a slim body
        float wingL = 1.0 - smoothstep(0.62, 0.88, length(vec2((p.x + 0.34) / 0.52, (p.y - 0.02) / 0.86)));
        float wingR = 1.0 - smoothstep(0.62, 0.88, length(vec2((p.x - 0.34) / 0.52, (p.y - 0.02) / 0.86)));
        float body = 1.0 - smoothstep(0.45, 0.7, length(vec2(p.x * 5.2, p.y)));
        float shape = max(max(wingL, wingR), body);
        if (shape < 0.35) discard;
        vec3 cA = vec3(0.96, 0.45, 0.72);
        vec3 cB = vec3(1.0, 0.76, 0.25);
        vec3 cC = vec3(0.58, 0.93, 0.88);
        vec3 cD = vec3(1.0, 0.94, 0.82);
        vec3 c = mix(cA, cB, smoothstep(0.0, 0.35, vHue));
        c = mix(c, cC, smoothstep(0.35, 0.65, vHue) * (1.0 - smoothstep(0.65, 1.0, vHue)));
        c = mix(c, cD, smoothstep(0.72, 0.92, vHue));
        c = mix(c * 0.72, c, smoothstep(0.35, 0.75, shape));
        c = mix(c, vec3(0.16, 0.12, 0.28), body * 0.8);
        gl_FragColor = vec4(c, max(0.0, shape) * vVis);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const butterflies = new THREE.Mesh(bGeo, bMat);
  butterflies.frustumCulled = false;
  butterflies.renderOrder = 4;
  root.add(butterflies);

  // --- drifting petals on lush islets ---
  const petalCount = quality === 'high' ? 110 : 56;
  const pBase: number[] = [];
  const pSeed: number[] = [];
  const pSize: number[] = [];
  const pIslet: number[] = [];
  for (let i = 0; i < petalCount; i++) {
    const isl = i % ISLET_DEFS.length;
    const d = ISLET_DEFS[isl]!;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * d.radius * 0.85;
    pBase.push(d.x + Math.cos(a) * rr, 0.3, d.z + Math.sin(a) * rr);
    pSeed.push(rnd(), rnd(), rnd());
    pSize.push(0.11 + rnd() * 0.09);
    pIslet.push(isl);
  }
  const pGeo = new THREE.InstancedBufferGeometry();
  const qp = quadBase();
  pGeo.index = qp.index;
  pGeo.setAttribute('position', qp.attributes.position!);
  pGeo.setAttribute('uv', qp.attributes.uv!);
  pGeo.setAttribute('aBase', new THREE.InstancedBufferAttribute(new Float32Array(pBase), 3));
  pGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(pSeed), 3));
  pGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(pSize), 1));
  pGeo.setAttribute('aIslet', new THREE.InstancedBufferAttribute(new Float32Array(pIslet), 1));
  qp.dispose();
  pGeo.instanceCount = petalCount;
  pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -60), 400);
  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: WORLD_UNIFORMS.uTime,
      uCenter: WORLD_UNIFORMS.uCenter,
      uIsletRadius: WORLD_UNIFORMS.uIsletRadius,
      uBloom: WORLD_UNIFORMS.uBloom,
      ...BLIGHT_UNIFORMS,
    },
    vertexShader: /* glsl */ `
      ${bloomUniformDecl}
      attribute vec3 aBase;
      attribute vec3 aSeed;
      attribute float aSize;
      attribute float aIslet;
      varying vec2 vLocal;
      varying float vHue;
      varying float vVis;
      ${bloomFunctions}
      void main() {
        float lb = localBloomAt(aBase.xz, int(aIslet));
        vVis = smoothstep(0.35, 0.75, lb);
        vec3 c = aBase;
        float t = uTime;
        float cyc = fract(aSeed.x + t * (0.045 + aSeed.y * 0.025));
        c.x += sin(t * 0.35 + aSeed.z * 6.2831) * 2.0 + cyc * 2.2 - 1.1;
        c.z += cos(t * 0.28 + aSeed.y * 6.2831) * 1.7 + cyc * 1.4 - 0.7;
        c.y = 0.25 + cyc * 2.4;
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float spin = t * (1.2 + aSeed.z * 1.5) + aSeed.x * 6.28;
        vec2 q = position.xy * aSize * vVis;
        vec2 rq = vec2(q.x * cos(spin) - q.y * sin(spin), q.x * sin(spin) + q.y * cos(spin));
        float flutter = 0.45 + 0.55 * abs(cos(t * 3.0 + aSeed.z * 9.0));
        vec3 wp = c + camRight * (rq.x * flutter) + camUp * rq.y;
        vLocal = uv * 2.0 - 1.0;
        vHue = aSeed.z;
        if (vVis <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vLocal;
      varying float vHue;
      varying float vVis;
      void main() {
        vec2 p = vLocal;
        // rounded petal with a small notch
        float d = length(vec2(p.x * 1.35, p.y * 0.85));
        float notch = 1.0 - smoothstep(0.16, 0.3, length(vec2(p.x, p.y + 0.72)));
        float shape = (1.0 - smoothstep(0.66, 0.9, d)) * (1.0 - notch * 0.7);
        if (shape < 0.35) discard;
        vec3 c = mix(vec3(1.0, 0.85, 0.9), vec3(0.96, 0.45, 0.72), smoothstep(0.1, 0.55, vHue));
        c = mix(c, vec3(0.92, 0.93, 1.0), smoothstep(0.62, 0.9, vHue));
        c = mix(c * 0.82, c, smoothstep(0.35, 0.8, shape));
        gl_FragColor = vec4(c, shape * vVis * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const petals = new THREE.Mesh(pGeo, pMat);
  petals.frustumCulled = false;
  petals.renderOrder = 4;
  root.add(petals);

  // --- fireflies on blighted islets ---
  const flyPerIslet = quality === 'high' ? 18 : 10;
  const flyCount = flyPerIslet * ISLET_DEFS.length;
  const fPos = new Float32Array(flyCount * 3);
  const fSeed = new Float32Array(flyCount * 3);
  const fIslet = new Float32Array(flyCount);
  let fi = 0;
  for (let i = 0; i < ISLET_DEFS.length; i++) {
    const d = ISLET_DEFS[i]!;
    for (let k = 0; k < flyPerIslet; k++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * d.radius * 0.86;
      fPos[fi * 3] = d.x + Math.cos(a) * rr;
      fPos[fi * 3 + 1] = 0.35;
      fPos[fi * 3 + 2] = d.z + Math.sin(a) * rr;
      fSeed[fi * 3] = rnd();
      fSeed[fi * 3 + 1] = rnd();
      fSeed[fi * 3 + 2] = rnd();
      fIslet[fi] = i;
      fi++;
    }
  }
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  fGeo.setAttribute('aSeed', new THREE.BufferAttribute(fSeed, 3));
  fGeo.setAttribute('aIslet', new THREE.BufferAttribute(fIslet, 1));
  const fMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: WORLD_UNIFORMS.uTime,
      uCenter: WORLD_UNIFORMS.uCenter,
      uIsletRadius: WORLD_UNIFORMS.uIsletRadius,
      uBloom: WORLD_UNIFORMS.uBloom,
      ...BLIGHT_UNIFORMS,
      uFlyA: { value: new THREE.Color(0xfff08a) },
      uFlyB: { value: new THREE.Color(0xffb7e6) },
    },
    vertexShader: /* glsl */ `
      ${bloomUniformDecl}
      attribute vec3 aSeed;
      attribute float aIslet;
      varying float vAlpha;
      varying float vHue;
      ${bloomFunctions}
      void main() {
        float lb = localBloomAt(position.xz, int(aIslet));
        float blight = 1.0 - smoothstep(0.25, 0.7, lb);
        float t = uTime;
        vec3 p = position;
        p.x += sin(t * (0.5 + aSeed.x * 0.4) + aSeed.y * 6.2831) * 1.3;
        p.z += cos(t * (0.45 + aSeed.y * 0.4) + aSeed.x * 6.2831) * 1.3;
        p.y += 0.35 + abs(sin(t * (0.45 + aSeed.z * 0.35) + aSeed.z * 6.2831)) * 1.5 + sin(t * 2.4 + aSeed.y * 12.0) * 0.12;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float blink = pow(max(0.0, sin(t * (1.2 + aSeed.x * 1.4) + aSeed.y * 19.0)), 4.0);
        vAlpha = blight * (0.25 + 0.75 * blink);
        vHue = aSeed.z;
        gl_PointSize = (2.8 + aSeed.x * 3.4) * (58.0 / max(1.0, -mv.z)) * (0.7 + 0.5 * blink);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFlyA;
      uniform vec3 uFlyB;
      varying float vAlpha;
      varying float vHue;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = length(q);
        float core = 1.0 - smoothstep(0.06, 0.22, d);
        float halo = 1.0 - smoothstep(0.12, 0.5, d);
        float a = (halo * 0.55 + core * 0.7) * vAlpha;
        if (a < 0.01) discard;
        vec3 c = mix(uFlyA, uFlyB, vHue * 0.65);
        gl_FragColor = vec4(c * (0.8 + core * 0.3), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const flies = new THREE.Points(fGeo, fMat);
  flies.frustumCulled = false;
  flies.renderOrder = 6;
  root.add(flies);

  void glslNoise;
  return { root };
}
