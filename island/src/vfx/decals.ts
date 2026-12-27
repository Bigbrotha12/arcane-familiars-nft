import * as THREE from 'three';
import type { TelegraphShape, TelegraphView } from '../core/contracts.ts';
import { GLSL_NOISE } from './glsl.ts';
import { PAL } from './colors.ts';

const DECAL_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const DECAL_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uCenter;
uniform float uDir;
uniform vec4 uDims;
uniform float uMode;
uniform float uKind;
uniform float uFriendly;
uniform vec3 uColor;
uniform vec3 uInk;
uniform float uProgress;
uniform float uTime;
uniform float uAlpha;
uniform float uVariant;
uniform vec4 uHall;
varying vec3 vWorld;
${GLSL_NOISE}
vec4 overLayer(vec4 dst, vec4 src) {
  float outA = src.a + dst.a * (1.0 - src.a);
  vec3 outC = (src.rgb * src.a + dst.rgb * dst.a * (1.0 - src.a)) / max(outA, 1e-4);
  return vec4(outC, outA);
}
void main() {
  vec2 rel = vWorld.xz - uCenter;
  float cs = cos(uDir);
  float sn = sin(uDir);
  vec2 l = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs);
  float aa = max(length(fwidth(rel)) * 0.8, 0.0015);
  vec4 res = vec4(0.0);

  if (uMode < 0.5) {
    float d = 1e3;
    float fillFront = 1e3;
    float progress = clamp(uProgress, 0.0, 1.0);
    if (uKind < 0.5) {
      float rr = length(rel);
      float R = uDims.x;
      d = rr - R;
      fillFront = rr - R * progress;
    } else if (uKind < 1.5) {
      float rr = length(rel);
      float outer = uDims.x;
      float inner = uDims.y;
      d = max(rr - outer, inner - rr);
      fillFront = rr - (inner + (outer - inner) * progress);
    } else if (uKind < 2.5) {
      float L = uDims.y;
      float W = uDims.w;
      d = max(max(-W * 0.5 - l.x, l.x - W * 0.5), max(-l.y, l.y - L));
      fillFront = l.y - L * progress;
    } else {
      float R = uDims.x;
      float halfAng = uDims.w * 0.5;
      float rr = length(l);
      float ang = atan(l.x, l.y);
      d = max(rr - R, (abs(ang) - halfAng) * rr);
      fillFront = rr - R * progress;
    }
    // Where a hall is set, a warning ends at its wall, and a very large one is quiet inside.
    float calm = 0.0;
    if (uHall.z > 0.0 && uFriendly < 0.5) {
      vec2 q = abs(vWorld.xz - uHall.xy);
      float wall = mix(length(q), max(max(q.x, q.y), (q.x + q.y) * 0.70710678), uHall.w) - uHall.z;
      d = max(d, wall);
      float small = uKind < 0.5 ? uDims.x : uKind < 1.5 ? uDims.x - uDims.y : uKind < 2.5 ? min(uDims.y, uDims.w) * 0.5 : uDims.x * 0.6;
      calm = smoothstep(4.4, 5.4, small);
    }
    float inside = cov(d, aa);
    float inkOuter = cov(d - 0.085, aa);
    // Friendly areas stay see-through: only an outline, no dark bed.
    res = overLayer(res, vec4(uInk, inkOuter * 0.88 * (1.0 - inside * max(uFriendly, calm))));
    res = overLayer(res, vec4(uInk * 0.85, inside * mix(0.36, 0.14, calm) * (1.0 - uFriendly)));
    float fillMask = inside * cov(fillFront, aa);
    float pat = 0.5 + 0.5 * sin((l.x + l.y) * 9.0 - uTime * 3.2);
    vec3 fillCol = mix(uColor * 0.9, uColor * 1.3, step(0.72, pat));
    res = overLayer(res, vec4(mix(fillCol, uColor, calm), fillMask * mix(0.6, 0.26, calm)));
    float edge = inside * cov(abs(fillFront) - mix(0.075, 0.15, calm), aa);
    res = overLayer(res, vec4(uColor * 1.2, inside * calm * 0.55 * smoothstep(-2.2, 0.0, fillFront) * step(fillFront, 0.0)));
    res = overLayer(res, vec4(mix(uColor, vec3(1.0), 0.82) * 1.9, edge * 0.95));

    float chev = 0.0;
    if (uKind > 1.5 && uKind < 2.5) {
      float stripe = fract((l.y + abs(l.x)) / 0.72 - uTime * 1.5);
      chev = (1.0 - smoothstep(0.06, 0.16, abs(stripe - 0.5))) * inside;
    } else if (uKind > 2.5) {
      float rr = length(l);
      float stripe = fract(rr / 0.62 - uTime * 1.5);
      chev = (1.0 - smoothstep(0.05, 0.15, abs(stripe - 0.5))) * inside * smoothstep(0.15, 0.6, rr);
    }
    res = overLayer(res, vec4(vec3(1.0, 0.97, 0.88) * 1.45, chev * mix(0.85, 0.0, calm)));

    float borderW = mix(0.105, 0.2, calm);
    float border = inside * (1.0 - cov(d + borderW, aa));
    float pulse = 0.88 + 0.22 * sin(uTime * 11.0 + uProgress * 7.0);
    res = overLayer(res, vec4(mix(uColor * 1.75, vec3(1.0), 0.15) * pulse, border));
    float hair = inside * cov(abs(d + borderW + 0.1) - 0.018, aa);
    res = overLayer(res, vec4(uColor * 1.35, hair * 0.8));
    res.a *= uAlpha;
  } else if (uMode < 1.5) {
    float rr = length(rel);
    float t = clamp(uProgress, 0.0, 1.0);
    float e = 1.0 - (1.0 - t) * (1.0 - t);
    float r = mix(uDims.y, uDims.x, e);
    float w = mix(uDims.z, uDims.z * 0.25, t);
    float band = abs(rr - r) - w;
    res = overLayer(res, vec4(uInk, cov(band - 0.055, aa) * 0.88));
    res = overLayer(res, vec4(uColor * 1.05, cov(band, aa)));
    res = overLayer(res, vec4(mix(uColor, vec3(1.0, 0.96, 0.86), 0.34) * 1.16, cov(band + w * 0.52, aa)));
    res.a *= uAlpha;
  } else if (uMode < 2.5) {
    float t = clamp(uProgress, 0.0, 1.0);
    float grow = 1.0 - pow(1.0 - t, 2.0);
    float R = uDims.x * mix(0.55, 1.0, grow);
    float rr = length(rel);
    float ang = atan(rel.y, rel.x);
    float rot = uTime * 0.35;
    float ringOuter = abs(rr - R) - 0.07;
    float ringInner = abs(rr - R * 0.62) - 0.04;
    res = overLayer(res, vec4(uInk, cov(ringOuter - 0.06, aa) * 0.82));
    res = overLayer(res, vec4(uColor * 1.6, cov(ringOuter, aa)));
    res = overLayer(res, vec4(uColor * 1.3, cov(ringInner, aa) * 0.9));
    res = overLayer(res, vec4(uColor * 0.8, cov(rr - R, aa) * 0.16));

    if (uVariant < 0.5) {
      float n = 10.0;
      float a = (ang + rot) / 6.28318 * n;
      float cellA = (fract(a) - 0.5) * 6.28318 / n * rr;
      float odd = step(0.5, fract(floor(a) * 0.5));
      vec2 pp = vec2(cellA, rr - R * 0.31);
      float plus = min(max(abs(pp.x) - 0.028, abs(pp.y) - 0.105), max(abs(pp.x) - 0.105, abs(pp.y) - 0.028));
      res = overLayer(res, vec4(mix(uColor, vec3(1.0), 0.4) * 1.7, cov(plus, aa) * odd));
      float a2 = (ang - rot * 1.5) / 6.28318 * 20.0;
      float tA = (fract(a2) - 0.5) * 6.28318 / 20.0 * rr;
      float tick = cov(abs(tA) - 0.026, aa) * cov(abs(rr - R * 0.9) - 0.07, aa);
      res = overLayer(res, vec4(uColor * 1.8, tick * 0.9));
    } else if (uVariant < 1.5) {
      float sector = 6.28318 / 8.0;
      float pa = ang + rot * 0.6;
      float ca = floor(pa / sector + 0.5) * sector;
      vec2 pr = rot2(rel, -ca);
      vec2 pp = vec2(pr.x - R * 0.5, pr.y);
      float petal = length(pp * vec2(1.0, 1.65)) - R * 0.23;
      res = overLayer(res, vec4(uInk, cov(petal - 0.05, aa) * 0.78));
      res = overLayer(res, vec4(mix(uColor, vec3(1.0), 0.28) * 1.35, cov(petal, aa) * 0.88));
      float core = cov(rr - R * 0.19, aa);
      res = overLayer(res, vec4(mix(uColor, vec3(1.0), 0.55) * 1.6, core * 0.85));
    } else if (uVariant < 2.5) {
      float starEdge = rr - R * (0.32 + 0.4 * abs(cos(ang * 2.5 + rot)));
      res = overLayer(res, vec4(uInk, cov(starEdge - 0.055, aa) * 0.85));
      res = overLayer(res, vec4(uColor * 1.45, cov(starEdge, aa) * 0.6));
      float a2 = (ang + rot * 2.0) / 6.28318 * 12.0;
      float tA = (fract(a2) - 0.5) * 6.28318 / 12.0 * rr;
      float ticks = cov(abs(tA) - 0.04, aa) * cov(abs(rr - R * 0.9) - 0.11, aa);
      res = overLayer(res, vec4(uColor * 1.8, ticks));
    } else {
      float sector = 6.28318 / 16.0;
      float aa2 = ang + rot * 1.4;
      float idx = floor(aa2 / sector);
      float pa = mod(aa2, sector) - sector * 0.5;
      float halfW = sector * 0.5 * 0.34 * rr;
      float maxLen = R * mix(0.62, 1.02, mod(idx, 2.0));
      float ray = cov(abs(pa) * rr - halfW, aa) * cov(rr - maxLen, aa) * cov(R * 0.24 - rr, aa);
      float rayInk = cov(abs(pa) * rr - halfW - 0.05, aa) * cov(rr - maxLen - 0.05, aa) * cov(R * 0.24 - rr - 0.05, aa);
      res = overLayer(res, vec4(uInk, rayInk * 0.6));
      res = overLayer(res, vec4(uColor * 1.75, ray * 0.9));
    }
    res.a *= uAlpha;
  } else if (uMode < 3.5) {
    // ground sun: layered disc under the target, slowly rotating tapered rays
    float t = clamp(uProgress, 0.0, 1.0);
    float grow = 1.0 - pow(1.0 - t, 2.0);
    float R = uDims.x * mix(0.72, 1.0, grow);
    float rr = length(rel);
    float ang = atan(rel.y, rel.x);
    float rot = uTime * 0.38 + uDir;
    float Dr = R * 0.34;
    float sector = 6.28318 / 16.0;
    float a2 = ang + rot;
    float idx = floor(a2 / sector);
    float pa = mod(a2, sector) - sector * 0.5;
    float alt = mod(idx, 2.0);
    float rayLen = R * mix(0.98, 0.72, alt);
    float q = clamp((rr - Dr * 0.9) / max(rayLen - Dr * 0.9, 0.001), 0.0, 1.0);
    float hw = sector * 0.5 * mix(0.44, 0.3, alt) * (1.0 - q * 0.9);
    float aaA = max(aa / max(rr, 0.05), 0.0015);
    float rayIn = cov(abs(pa) - hw, aaA) * cov(rr - rayLen, aa) * cov(Dr * 0.8 - rr, aa);
    float discIn = cov(rr - Dr, aa);
    vec3 outer = mix(uColor, vec3(0.9, 0.24, 0.03), 0.55);
    vec3 mid = uColor;
    vec3 bright = mix(uColor, vec3(1.0, 0.93, 0.68), 0.62);
    // ink outline
    float rayInk = cov(abs(pa) - hw - 0.045, aaA) * cov(rr - rayLen - 0.055, aa) * cov(Dr * 0.74 - rr, aa);
    res = overLayer(res, vec4(uInk, max(rayInk * 0.85, cov(rr - Dr - 0.06, aa) * 0.85)));
    // rays: outer -> mid -> bright root
    res = overLayer(res, vec4(outer, rayIn));
    res = overLayer(res, vec4(mid, rayIn * cov(rr - (Dr + (rayLen - Dr) * 0.62), aa)));
    res = overLayer(res, vec4(bright, rayIn * cov(rr - (Dr + (rayLen - Dr) * 0.28), aa)));
    // disc
    res = overLayer(res, vec4(outer, discIn));
    res = overLayer(res, vec4(mid, cov(rr - Dr * 0.82, aa)));
    res = overLayer(res, vec4(bright, cov(rr - Dr * 0.56, aa)));
    res = overLayer(res, vec4(mix(bright, vec3(1.0), 0.55), cov(rr - Dr * 0.3, aa)));
    res.a *= uAlpha;
  } else if (uMode < 4.5) {
    // ground motif for swaps / emblems: star, flame or splash
    float t = clamp(uProgress, 0.0, 1.0);
    float grow = 1.0 - pow(1.0 - t, 2.0);
    float R = uDims.x * mix(0.62, 1.0, grow);
    float rr = length(rel);
    float ang = atan(rel.y, rel.x);
    float rot = uDir + uTime * 0.35;
    vec3 outer = mix(uColor, uInk, 0.32);
    vec3 bright = mix(uColor, vec3(1.0), 0.45);
    if (uVariant < 0.5) {
      // four-point star emblem + thin orbit ring
      vec2 q = rot2(rel, rot) / R;
      vec2 a = abs(q);
      float star = pow(a.x + 0.001, 0.55) + pow(a.y + 0.001, 0.55) - 0.92;
      float aaQ = max(aa / R, 0.002);
      float starIn = cov(star, aaQ);
      float ring = abs(length(rel) / R - 0.92) - 0.035;
      res = overLayer(res, vec4(uInk, cov(star - 0.06, aaQ) * 0.85));
      res = overLayer(res, vec4(uColor, starIn * 0.34));
      res = overLayer(res, vec4(outer, starIn * cov(star + 0.14, aaQ) * 0.85));
      res = overLayer(res, vec4(bright, starIn * cov(star + 0.36, aaQ) * 0.92));
      res = overLayer(res, vec4(uInk, cov(ring - 0.03, aa) * 0.85));
      res = overLayer(res, vec4(bright, cov(ring, aa) * 0.95));
      float core = cov(length(rel) / R - 0.14, aa / R);
      res = overLayer(res, vec4(0.5 * (uColor + vec3(1.0)), core * 0.9));
    } else if (uVariant < 1.5) {
      // flame emblem + ring of outward tongues
      vec2 q = rot2(rel, rot) / R;
      float body = length(q * vec2(1.3, 1.0) - vec2(0.0, -0.06)) - 0.32;
      float tip = max(abs(q.x + 0.07 * sin(q.y * 5.0 + uTime * 4.0)) * 1.75 + (q.y - 0.02) * 1.0 - 0.42, -(q.y) - 0.18);
      float flame = min(body, tip);
      float aaQ = max(aa / R, 0.002);
      res = overLayer(res, vec4(uInk, cov(flame - 0.05, aaQ) * 0.85));
      res = overLayer(res, vec4(outer, cov(flame, aaQ) * 0.9));
      res = overLayer(res, vec4(bright, cov(flame + 0.18, aaQ) * 0.92));
      res = overLayer(res, vec4(0.6 * (uColor + vec3(1.0)), cov(flame + 0.34, aaQ)));
      float sector = 6.28318 / 8.0;
      float a3 = ang + rot;
      float cell = floor(a3 / sector + 0.5) * sector;
      vec2 pr = rot2(rel, -cell) / R;
      float rad = pr.x;
      float tan = pr.y;
      float tt = clamp((rad - 0.42) / 0.52, 0.0, 1.0);
      float w = 0.2 * pow(max(0.0, 1.0 - tt * 0.85), 0.75);
      float tongue = cov(abs(tan) - w, aaQ) * cov(rad - 0.96, aaQ) * cov(0.4 - rad, aaQ);
      res = overLayer(res, vec4(uInk, cov(abs(tan) - w - 0.035, aaQ) * cov(rad - 1.0, aaQ) * cov(0.36 - rad, aaQ) * 0.8));
      res = overLayer(res, vec4(outer, tongue * 0.9));
      res = overLayer(res, vec4(bright, tongue * cov(rad - 0.82, aaQ) * 0.9));
    } else {
      // splash emblem: ripples + droplets around
      float aaQ = max(aa / R, 0.002);
      float rq = rr / R;
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float wr = 0.32 + fi * 0.2 + 0.018 * sin(ang * 7.0 + uTime * 3.5 + fi * 1.7);
        float ripple = abs(rq - wr) - 0.035;
        res = overLayer(res, vec4(uInk, cov(ripple - 0.035, aaQ) * 0.72));
        res = overLayer(res, vec4(mix(uColor, bright, fi / 3.0), cov(ripple, aaQ) * 0.9));
      }
      float sector = 6.28318 / 8.0;
      float a3 = ang + rot * 0.6;
      float cell = floor(a3 / sector + 0.5) * sector;
      vec2 pr = rot2(rel, -cell) / R;
      float rad = pr.x;
      float tan = pr.y;
      vec2 dq = vec2((rad - 0.78) * 1.5, tan * 2.4);
      float drop = length(dq) - 0.085;
      vec2 dq2 = vec2((rad - 0.92) * 1.8, tan * 3.4);
      float dropS = min(drop, length(dq2) - 0.045);
      res = overLayer(res, vec4(uInk, cov(dropS - 0.035, aaQ) * 0.8));
      res = overLayer(res, vec4(outer, cov(dropS, aaQ) * 0.92));
      res = overLayer(res, vec4(bright, cov(dropS + 0.05, aaQ) * 0.9));
      float core = cov(rq - 0.13, aaQ);
      res = overLayer(res, vec4(0.55 * (uColor + vec3(1.0)), core * 0.9));
    }
    res.a *= uAlpha;
  } else {
    // the signature of a combo: fire whirl, whirlpool, aurora, magma cracks, crystal flower
    float t = clamp(uProgress, 0.0, 1.0);
    float grow = 1.0 - pow(1.0 - min(1.0, t * 2.4), 3.0);
    float R = uDims.x * mix(0.3, 1.0, grow);
    float rr = length(rel);
    float q = rr / R;
    float ang = atan(rel.y, rel.x);
    float aaQ = max(aa / R, 0.002);
    vec3 bright = mix(uColor, vec3(1.0, 0.98, 0.9), 0.55) * 1.2;
    vec3 deep = mix(uColor, uInk, 0.45);
    if (uVariant < 0.5) {
      // three burning arms, thinner towards the rim
      float a = ang + log(max(q, 0.05)) * 2.1 + uTime * 9.0;
      float arm = abs(mod(a, 2.0944) - 1.0472);
      float wob = 0.12 * sin(q * 14.0 - uTime * 16.0);
      float d = arm - mix(0.62, 0.12, q) - wob;
      float edge = cov(q - 1.0, aaQ) * cov(0.1 - q, aaQ);
      float aaA = max(aa / max(rr, 0.1), 0.004);
      res = overLayer(res, vec4(uInk, cov(d - 0.1, aaA) * edge * 0.7));
      res = overLayer(res, vec4(mix(uColor, vec3(0.9, 0.14, 0.04), 0.55), cov(d, aaA) * edge));
      res = overLayer(res, vec4(uColor * 1.25, cov(d + 0.16, aaA) * edge));
      res = overLayer(res, vec4(vec3(1.0, 0.9, 0.5) * 1.3, cov(d + 0.36, aaA) * edge));
    } else if (uVariant < 1.5) {
      // a whirlpool: foam lines winding into a dark eye
      float body = cov(q - 1.0 - 0.025 * sin(ang * 6.0 - uTime * 5.0), aaQ);
      res = overLayer(res, vec4(uInk, cov(q - 1.035 - 0.025 * sin(ang * 6.0 - uTime * 5.0), aaQ) * 0.6));
      res = overLayer(res, vec4(mix(deep, uColor, smoothstep(0.1, 0.95, q)), body * 0.82));
      float w = fract((ang + log(max(q, 0.04)) * 3.4 + uTime * 6.5) / 6.28318 * 4.0);
      float foam = smoothstep(0.0, 0.1, w) * (1.0 - smoothstep(0.16, 0.34, w));
      res = overLayer(res, vec4(vec3(0.86, 0.97, 1.0) * 1.1, foam * body * smoothstep(0.14, 0.3, q) * 0.92));
      float rim = cov(abs(q - 0.95) - 0.03, aaQ);
      res = overLayer(res, vec4(vec3(0.9, 0.98, 1.0) * 1.1, rim * 0.9));
      res = overLayer(res, vec4(uInk * 0.9, cov(q - 0.13, aaQ) * 0.85));
    } else if (uVariant < 2.5) {
      // curtains of light, waving
      float wave = 0.09 * sin(ang * 3.0 + uTime * 2.4) + 0.05 * sin(ang * 7.0 - uTime * 3.2);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float r0 = 0.42 + fi * 0.22 + wave * (1.0 + fi * 0.3);
        float band = abs(q - r0);
        float ray = 0.55 + 0.45 * sin(ang * (22.0 + fi * 6.0) + uTime * (3.0 - fi * 2.5));
        vec3 hue = i == 0 ? vec3(0.32, 1.0, 0.72) : (i == 1 ? vec3(0.3, 0.86, 1.0) : vec3(0.86, 0.55, 1.0));
        res = overLayer(res, vec4(hue * 0.9, (1.0 - smoothstep(0.0, 0.13, band)) * ray * 0.75));
        res = overLayer(res, vec4(mix(hue, vec3(1.0), 0.35), cov(band - 0.012, aaQ) * 0.9));
      }
    } else if (uVariant < 3.5) {
      // the ground splits, and what is below shines through
      float n = fbm(vWorld.xz * 1.6);
      float sector = 6.28318 / 7.0;
      float a = ang + (n - 0.5) * 1.5 * q + 0.35 * sin(q * 9.0 + floor(ang / sector) * 2.0);
      float d = abs(mod(a, sector) - sector * 0.5) * q - 0.1 * (1.0 - q * 0.85) * (1.0 - t * 0.6);
      float reach = cov(q - 1.0, aaQ);
      float pool = q - 0.26 - (n - 0.5) * 0.22;
      d = min(d, pool);
      res = overLayer(res, vec4(uInk * 0.8, cov(d - 0.05, aaQ) * reach * 0.88));
      res = overLayer(res, vec4(vec3(0.92, 0.2, 0.05), cov(d, aaQ) * reach));
      res = overLayer(res, vec4(vec3(1.0, 0.5, 0.1) * 1.1, cov(d + 0.028, aaQ) * reach));
      res = overLayer(res, vec4(vec3(1.0, 0.8, 0.34) * 1.1, cov(d + 0.11, aaQ) * reach));
    } else {
      // a flower of five crystals
      float sector = 6.28318 / 5.0;
      float a = mod(ang + 0.3, sector) - sector * 0.5;
      vec2 p = vec2(cos(a), abs(sin(a))) * q;
      float blade = max(p.y - 0.2 * min(p.x / 0.45, (1.0 - p.x) / 0.55), 0.06 - p.x);
      res = overLayer(res, vec4(uInk, cov(blade - 0.035, aaQ) * 0.85));
      res = overLayer(res, vec4(uColor * 0.86, cov(blade, aaQ)));
      res = overLayer(res, vec4(mix(uColor, vec3(1.0, 0.97, 0.85), 0.5), cov(blade, aaQ) * step(0.0, a) * 0.8));
      res = overLayer(res, vec4(vec3(1.0, 0.99, 0.92), cov(abs(p.y) - 0.008, aaQ) * cov(blade, aaQ) * 0.9));
      float ring = abs(q - 0.6) - 0.018;
      res = overLayer(res, vec4(vec3(0.42, 0.95, 0.68) * 1.2, cov(ring, aaQ) * (1.0 - cov(blade - 0.035, aaQ)) * 0.9));
    }
    res.a *= uAlpha;
  }

  if (res.a < 0.01) discard;
  gl_FragColor = res;
}
`;

const GRID = 21;
const MAX_DECALS = 16;
/** A hall with its Reader warns of more things at once. */
const HALL_DECALS = 28;

/** The walls that warnings end at. */
export interface HallShape {
  x: number;
  z: number;
  half: number;
  eight: boolean;
}

interface Decal {
  active: boolean;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  positions: Float32Array;
  mode: number; // 0 telegraph, 1 shockwave, 2 rune
  age: number;
  duration: number;
  variant: number;
  released: boolean;
  generation: number;
}

export interface TelegraphHandle extends TelegraphView {
  decal: Decal;
}

const tmpColor = new THREE.Color();

export class GroundDecals {
  private readonly pool: Decal[] = [];
  private groundFn: (x: number, z: number) => number = () => 0;
  private nextFree = 0;
  /** Middle, half the width, and 1 for eight walls or 0 for a round one; no width means no hall. */
  private readonly hall = { value: new THREE.Vector4() };

  private readonly root: THREE.Object3D;
  private readonly indexAttr: THREE.BufferAttribute;

  constructor(root: THREE.Object3D) {
    this.root = root;
    const indices: number[] = [];
    for (let row = 0; row < GRID - 1; row++) {
      for (let col = 0; col < GRID - 1; col++) {
        const a = row * GRID + col;
        const b = a + 1;
        const c = a + GRID;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    this.indexAttr = new THREE.Uint16BufferAttribute(indices, 1);
    this.grow(MAX_DECALS);
  }

  private grow(size: number): void {
    while (this.pool.length < size) {
      const geometry = new THREE.BufferGeometry();
      const positions = new Float32Array(GRID * GRID * 3);
      const posAttr = new THREE.BufferAttribute(positions, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', posAttr);
      geometry.setIndex(this.indexAttr);
      const material = new THREE.ShaderMaterial({
        vertexShader: DECAL_VERT,
        fragmentShader: DECAL_FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        uniforms: {
          uCenter: { value: new THREE.Vector2() },
          uDir: { value: 0 },
          uDims: { value: new THREE.Vector4() },
          uMode: { value: 0 },
          uKind: { value: 0 },
          uFriendly: { value: 0 },
          uColor: { value: new THREE.Vector3(1, 1, 1) },
          uInk: { value: new THREE.Vector3(PAL.ink[0], PAL.ink[1], PAL.ink[2]) },
          uProgress: { value: 0 },
          uTime: { value: 0 },
          uAlpha: { value: 1 },
          uVariant: { value: 0 },
          uHall: this.hall,
        },
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 1;
      this.root.add(mesh);
      this.pool.push({
        active: false,
        mesh,
        geometry,
        material,
        positions,
        mode: 0,
        age: 0,
        duration: 1,
        variant: 0,
        released: false,
        generation: 0,
      });
    }
  }

  setHall(hall: HallShape | null): void {
    if (hall) {
      this.grow(HALL_DECALS);
      this.hall.value.set(hall.x, hall.z, hall.half, hall.eight ? 1 : 0);
    } else this.hall.value.set(0, 0, 0, 0);
  }

  setGround(fn: (x: number, z: number) => number): void {
    this.groundFn = fn;
  }

  private acquire(): Decal {
    for (let n = 0; n < this.pool.length; n++) {
      const i = (this.nextFree + n) % this.pool.length;
      if (!this.pool[i].active) {
        this.nextFree = (i + 1) % this.pool.length;
        const d = this.pool[i];
        d.active = true;
        d.released = false;
        d.generation++;
        d.mesh.visible = true;
        return d;
      }
    }
    const d = this.pool[this.nextFree];
    this.nextFree = (this.nextFree + 1) % this.pool.length;
    d.active = true;
    d.released = false;
    d.generation++;
    d.mesh.visible = true;
    return d;
  }

  private fillGround(minX: number, maxX: number, minZ: number, maxZ: number, data: Decal): void {
    const pos = data.positions;
    const fn = this.groundFn;
    let k = 0;
    for (let row = 0; row < GRID; row++) {
      const vz = row / (GRID - 1);
      const z = minZ + (maxZ - minZ) * vz;
      for (let col = 0; col < GRID; col++) {
        const vx = col / (GRID - 1);
        const x = minX + (maxX - minX) * vx;
        pos[k++] = x;
        pos[k++] = fn(x, z) + 0.05;
        pos[k++] = z;
      }
    }
    data.geometry.attributes.position.needsUpdate = true;
    data.geometry.computeBoundingSphere();
  }

  telegraph(shape: TelegraphShape, hostile: boolean, color?: number): TelegraphHandle {
    const d = this.acquire();
    const mat = d.material;
    const u = mat.uniforms;
    d.mode = 0;
    d.age = 0;
    d.duration = 1;
    u.uMode.value = 0;
    u.uFriendly.value = hostile ? 0 : 1;
    u.uProgress.value = 0;
    u.uTime.value = 0;
    u.uAlpha.value = 1;
    u.uCenter.value.set(shape.x, shape.z);
    u.uDir.value = 'dir' in shape ? shape.dir : 0;

    tmpColor.setHex(color ?? (hostile ? 0xff3d77 : 0x2dd4bf));
    (u.uColor.value as THREE.Vector3).set(tmpColor.r, tmpColor.g, tmpColor.b);

    let minX = shape.x;
    let maxX = shape.x;
    let minZ = shape.z;
    let maxZ = shape.z;
    const grow = (x: number, z: number) => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    };
    const pad = 0.3;

    if (shape.kind === 'circle') {
      u.uKind.value = 0;
      u.uDims.value.set(shape.radius, 0, 0, 0);
      grow(shape.x - shape.radius, shape.z - shape.radius);
      grow(shape.x + shape.radius, shape.z + shape.radius);
    } else if (shape.kind === 'ring') {
      u.uKind.value = 1;
      u.uDims.value.set(shape.outer, shape.inner, 0, 0);
      grow(shape.x - shape.outer, shape.z - shape.outer);
      grow(shape.x + shape.outer, shape.z + shape.outer);
    } else if (shape.kind === 'line') {
      u.uKind.value = 2;
      u.uDims.value.set(0, shape.length, 0, Math.max(0.2, shape.width));
      const fx = Math.sin(shape.dir);
      const fz = Math.cos(shape.dir);
      const px = Math.cos(shape.dir);
      const pz = -Math.sin(shape.dir);
      const hw = shape.width * 0.5;
      for (const t of [0, shape.length]) {
        grow(shape.x + fx * t + px * hw, shape.z + fz * t + pz * hw);
        grow(shape.x + fx * t - px * hw, shape.z + fz * t - pz * hw);
      }
    } else {
      u.uKind.value = 3;
      u.uDims.value.set(shape.radius, 0, 0, shape.angle);
      const half = shape.angle * 0.5;
      grow(shape.x, shape.z);
      for (let i = 0; i <= 8; i++) {
        const a = shape.dir - half + (shape.angle * i) / 8;
        grow(shape.x + Math.sin(a) * shape.radius, shape.z + Math.cos(a) * shape.radius);
      }
    }

    this.fillGround(minX - pad, maxX + pad, minZ - pad, maxZ + pad, d);
    const gen = d.generation;
    const alive = () => d.active && d.generation === gen;

    return {
      decal: d,
      setProgress: (t: number) => {
        if (!alive()) return;
        u.uProgress.value = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
      },
      destroy: () => {
        if (!alive()) return;
        d.released = true;
        d.active = false;
        d.mesh.visible = false;
      },
    };
  }

  spawnShock(
    x: number,
    z: number,
    startR: number,
    maxR: number,
    width: number,
    color: number,
    duration: number
  ): Decal {
    const d = this.acquire();
    const u = d.material.uniforms;
    d.mode = 1;
    d.age = 0;
    d.duration = Math.max(0.05, duration);
    u.uMode.value = 1;
    u.uCenter.value.set(x, z);
    u.uDir.value = 0;
    u.uDims.value.set(maxR, startR, width, 0);
    u.uProgress.value = 0;
    tmpColor.setHex(color);
    (u.uColor.value as THREE.Vector3).set(tmpColor.r, tmpColor.g, tmpColor.b);
    u.uVariant.value = 0;
    const pad = 0.3;
    this.fillGround(x - maxR - pad, x + maxR + pad, z - maxR - pad, z + maxR + pad, d);
    return d;
  }

  spawnRune(x: number, z: number, radius: number, color: number, variant: number, duration: number): Decal {
    const d = this.acquire();
    const u = d.material.uniforms;
    d.mode = 2;
    d.age = 0;
    d.duration = Math.max(0.1, duration);
    d.variant = variant;
    u.uMode.value = 2;
    u.uCenter.value.set(x, z);
    u.uDir.value = 0;
    u.uDims.value.set(radius, 0, 0, 0);
    u.uProgress.value = 0;
    u.uAlpha.value = 0;
    tmpColor.setHex(color);
    (u.uColor.value as THREE.Vector3).set(tmpColor.r, tmpColor.g, tmpColor.b);
    u.uVariant.value = variant;
    const pad = 0.4;
    this.fillGround(x - radius - pad, x + radius + pad, z - radius - pad, z + radius + pad, d);
    return d;
  }

  spawnSun(x: number, z: number, radius: number, color: number, duration: number): Decal {
    const d = this.acquire();
    const u = d.material.uniforms;
    d.mode = 3;
    d.age = 0;
    d.duration = Math.max(0.15, duration);
    d.variant = 0;
    u.uMode.value = 3;
    u.uCenter.value.set(x, z);
    u.uDir.value = 0;
    u.uDims.value.set(radius, 0, 0, 0);
    u.uProgress.value = 0;
    u.uAlpha.value = 0;
    tmpColor.setHex(color);
    (u.uColor.value as THREE.Vector3).set(tmpColor.r, tmpColor.g, tmpColor.b);
    u.uVariant.value = 0;
    const pad = 0.35;
    this.fillGround(x - radius - pad, x + radius + pad, z - radius - pad, z + radius + pad, d);
    return d;
  }

  spawnMotif(x: number, z: number, radius: number, color: number, variant: number, duration: number, dir = 0): Decal {
    const d = this.acquire();
    const u = d.material.uniforms;
    d.mode = 4;
    d.age = 0;
    d.duration = Math.max(0.15, duration);
    d.variant = variant;
    u.uMode.value = 4;
    u.uCenter.value.set(x, z);
    u.uDir.value = dir;
    u.uDims.value.set(radius, 0, 0, 0);
    u.uProgress.value = 0;
    u.uAlpha.value = 0;
    tmpColor.setHex(color);
    (u.uColor.value as THREE.Vector3).set(tmpColor.r, tmpColor.g, tmpColor.b);
    u.uVariant.value = variant;
    const pad = 0.35;
    this.fillGround(x - radius - pad, x + radius + pad, z - radius - pad, z + radius + pad, d);
    return d;
  }

  /** 0 fire whirl, 1 whirlpool, 2 aurora, 3 magma cracks, 4 crystal flower. */
  spawnCombo(x: number, z: number, radius: number, color: number, variant: number, duration: number): Decal {
    const d = this.spawnMotif(x, z, radius, color, variant, duration);
    d.mode = 5;
    d.material.uniforms.uMode.value = 5;
    return d;
  }

  get activeCount(): number {
    let n = 0;
    for (const d of this.pool) if (d.active && !d.released) n++;
    return n;
  }

  update(dt: number, time: number): void {
    for (const d of this.pool) {
      if (!d.active) continue;
      const u = d.material.uniforms;
      u.uTime.value = time;
      if (d.mode === 0) continue;
      d.age += dt;
      const t = Math.min(1, d.age / d.duration);
      u.uProgress.value = t;
      if (d.mode === 1) {
        const fade = t < 0.82 ? 1 : 1 - (t - 0.82) / 0.18;
        u.uAlpha.value = Math.max(0, fade);
      } else {
        const fadeIn = Math.min(1, t / 0.12);
        const fadeOut = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
        u.uAlpha.value = Math.max(0, Math.min(fadeIn, fadeOut));
      }
      if (d.age >= d.duration) {
        d.active = false;
        d.mesh.visible = false;
      }
    }
  }

  clear(): void {
    for (const d of this.pool) {
      d.active = false;
      d.released = true;
      d.mesh.visible = false;
    }
  }

  dispose(): void {
    this.clear();
    for (const d of this.pool) {
      d.geometry.dispose();
      d.material.dispose();
    }
  }
}
