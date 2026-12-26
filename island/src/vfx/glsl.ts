export const GLSL_NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = m * p + 7.3;
    a *= 0.5;
  }
  return v;
}
float cov(float d, float aa) {
  return 1.0 - smoothstep(-aa, aa, d);
}
vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float vnoise1(float p) {
  float i = floor(p);
  float f = fract(p);
  float u = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), u);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
`;

export const GLSL_SHAPE_LIB = /* glsl */ `
float dot2v(vec2 v) { return dot(v, v); }
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2v(p - vec2(0.25, 0.75))) - 0.35355;
  return sqrt(min(dot2v(p - vec2(0.0, 1.0)), dot2v(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}

const vec3 INK = vec3(0.014, 0.011, 0.065);
const vec3 HOT_WHITE = vec3(2.35, 2.22, 1.98);
float sdSeg2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

// Returns colour + alpha for one toon effect shape. p is in [-1, 1].
// ca = hottest / highlight, cb = main colour, cc = shade / outer colour.
vec4 shadeShape(int shape, vec2 p, float t, float seed, float erode, vec4 ex, vec3 ca, vec3 cb, vec3 cc) {
  float R = length(p);
  float ang = atan(p.y, p.x);
  float wob = (vnoise(p * 2.3 + seed * 13.7) - 0.5) * 0.085;
  float d = 1.0;
  float inkW = 0.085;
  float softness = 1.0;
  vec3 col = INK;

  if (shape == 0) { // toon puff
    d = length(p) - 0.56;
    d = min(d, length(p - vec2(-0.34, -0.14)) - 0.44);
    d = min(d, length(p - vec2(0.37, -0.10)) - 0.41);
    d = min(d, length(p - vec2(0.02, 0.34)) - 0.47);
    d = min(d, length(p - vec2(-0.06, -0.33)) - 0.41);
    d += wob * 0.8 + 0.02 * sin(ang * 5.0 + seed * 9.0);
    float aa = max(fwidth(d) * 0.8, 0.004);
    float lit = dot(p / max(R, 0.001), vec2(-0.55, 0.82)) + 0.42 * (vnoise(p * 2.6 + seed * 7.0) - 0.5);
    vec3 base = lit > 0.2 ? ca : (lit > -0.25 ? cb : cc);
    col = mix(INK, base, cov(d, aa));
    float m = cov(d, aa);
    float hl = length((p - vec2(-0.27, 0.30)) * vec2(1.0, 1.25)) - 0.13;
    col = mix(col, min(ca * 1.15, vec3(6.0)), cov(hl, aa) * m);
    col = mix(col, ca, cov(length(p - vec2(0.18, 0.42)) - 0.06, aa) * m);
    inkW = 0.10;
  } else if (shape == 1) { // 4-point star spark
    vec2 a = abs(p);
    d = (pow(a.x + 0.002, 0.5) + pow(a.y + 0.002, 0.5) - 1.0) * 0.45;
    d += wob * 0.25;
    float aa = max(fwidth(d) * 0.8, 0.004);
    col = mix(INK, cb, cov(d, aa));
    col = mix(col, ca, cov(d + 0.14, aa));
    col = mix(col, HOT_WHITE, cov(R - 0.20, aa));
    inkW = 0.065;
  } else if (shape == 2) { // droplet
    float dc = length(p - vec2(0.0, -0.22)) - 0.56;
    vec2 q = p - vec2(0.0, 0.55);
    float dt = max(abs(q.x) * 1.5 + q.y - 0.46, -q.y - 0.8);
    d = min(dc, dt) + wob * 0.5;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float lit = dot(p, vec2(0.62, -0.78));
    vec3 base = mix(cb, cc, smoothstep(0.08, 0.15, lit));
    col = mix(INK, base, m);
    float hl = length((p - vec2(-0.2, 0.02)) * vec2(1.1, 1.5)) - 0.15;
    col = mix(col, ca, cov(hl, aa) * m);
    inkW = 0.085;
  } else if (shape == 3) { // crystal shard
    d = abs(p.x) * 2.05 + abs(p.y) * 0.82 - 0.92 + wob * 0.3;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cb, m);
    col = mix(col, cc, m * smoothstep(-0.02, 0.04, p.x));
    float glint = abs(p.x * 0.8 - p.y * 0.55 + 0.16) - 0.085;
    col = mix(col, ca, cov(glint, aa) * m);
    col = mix(col, ca, cov(abs(p.x) - 0.045, aa) * m);
    inkW = 0.075;
  } else if (shape == 4) { // flame tongue
    vec2 q = p;
    q.x += 0.16 * sin(q.y * 3.1 + seed * 9.0 + t * 7.0) * (0.35 + 0.65 * (q.y * 0.5 + 0.5));
    float dc = length(q - vec2(0.0, -0.22)) - 0.60;
    vec2 qt = q - vec2(0.0, 0.5);
    float dt = max(abs(qt.x) * 1.45 + qt.y * 0.95 - 0.5, -qt.y - 0.8);
    d = min(dc, dt) + wob * 0.35;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cc, m);
    col = mix(col, cb, cov(d + 0.18, aa));
    col = mix(col, ca, cov(d + 0.32, aa));
    col = mix(col, HOT_WHITE, cov(d + 0.46, aa));
    inkW = 0.075;
  } else if (shape == 5) { // crescent / wind arc
    float co = length(p) - 0.84;
    float ci = length(p - vec2(0.34, 0.02)) - 0.68;
    d = max(co, -ci) + wob * 0.4;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cb, m);
    col = mix(col, ca, cov(d + 0.085, aa));
    float st = smoothstep(0.62, 0.68, vnoise(vec2(ang * 3.2 + t * 8.0, R * 7.0 + seed * 5.0)));
    col = mix(col, HOT_WHITE, st * m * 0.85);
    inkW = 0.075;
  } else if (shape == 6) { // billboard ring (thickness & rainbow via ex)
    float rr = length(p);
    float th = ex.x > 0.001 ? ex.x : 1.0;
    float band = abs(rr - 0.79);
    d = band - 0.062 * th;
    float aa = max(fwidth(rr) * 0.8, 0.004);
    if (ex.y > 0.5) {
      float u = atan(p.y, p.x) / 6.28318 + 0.5;
      vec3 rc = hsv2rgb(vec3(fract(u + t * 0.4), 0.85, 1.0));
      col = mix(INK, rc * 1.0, cov(band - 0.062 * th, aa));
      col = mix(col, rc * 1.16, cov(band - 0.026 * th, aa));
      float seg = step(0.14, fract(u * 14.0 + 0.18));
      d = mix(1.0, d, seg);
    } else {
      col = mix(INK, cb, cov(band - 0.062 * th, aa));
      col = mix(col, ca, cov(band - 0.026 * th, aa));
    }
    inkW = 0.03 * th;
  } else if (shape == 7) { // leaf
    float d1 = length(p - vec2(-0.25, 0.0)) - 0.68;
    float d2 = length(p - vec2(0.25, 0.0)) - 0.68;
    d = max(d1, d2) + wob * 0.3;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cb, m);
    col = mix(col, cc, m * smoothstep(-0.02, 0.04, p.x));
    col = mix(col, ca, cov(abs(p.x) - 0.04, aa) * m * (1.0 - smoothstep(0.5, 0.68, abs(p.y))));
    inkW = 0.07;
  } else if (shape == 8) { // petal
    float dc = length(p - vec2(0.0, -0.20)) - 0.56;
    vec2 q = p - vec2(0.0, 0.55);
    float dt = max(abs(q.x) * 1.5 + q.y - 0.42, -q.y - 0.8);
    d = min(dc, dt);
    float notch = length(p - vec2(0.0, 1.0)) - 0.26;
    d = max(d, -notch) + wob * 0.4;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float lit = dot(p, vec2(-0.55, 0.8));
    vec3 base = mix(cc, cb, smoothstep(-0.15, 0.05, lit));
    col = mix(INK, base, m);
    float hl = length((p - vec2(-0.16, 0.12)) * vec2(1.2, 1.4)) - 0.13;
    col = mix(col, ca, cov(hl, aa) * m);
    inkW = 0.08;
  } else if (shape == 9) { // streak ray (long axis X)
    d = abs(p.x) * 0.94 + abs(p.y) * 3.3 - 0.93 + wob * 0.15;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cb, m);
    col = mix(col, ca, cov(d + 0.12, aa));
    col = mix(col, HOT_WHITE, cov(abs(p.y) - 0.11, aa) * m);
    inkW = 0.055;
  } else if (shape == 10) { // heart
    vec2 q = vec2(p.x * 1.15, (0.82 - p.y) / 1.55);
    d = sdHeart(q) + wob * 0.35;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float lit = dot(p, vec2(-0.5, 0.85));
    vec3 base = mix(cc, cb, smoothstep(-0.35, -0.05, lit));
    col = mix(INK, base, m);
    float hl = length((p - vec2(-0.24, 0.30)) * vec2(1.1, 1.3)) - 0.12;
    col = mix(col, ca, cov(hl, aa) * m);
    inkW = 0.085;
  } else if (shape == 11) { // rock
    float rr = 0.62 + 0.10 * sin(ang * 3.0 + seed * 7.0) + 0.055 * sin(ang * 5.0 + seed * 3.0);
    d = R - rr + wob * 0.4;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float lit = dot(p / max(R, 0.001), vec2(-0.5, 0.85));
    vec3 base = mix(cc, cb, smoothstep(-0.1, 0.08, lit));
    base = mix(base, ca, smoothstep(0.45, 0.6, lit));
    col = mix(INK, base, m);
    inkW = 0.09;
  } else if (shape == 12) { // sun disc
    float rr = length(p);
    d = rr - 0.86;
    float aa = max(fwidth(rr) * 0.8, 0.004);
    col = mix(INK, cb, cov(rr - 0.86, aa));
    col = mix(col, cb * 1.25, cov(rr - 0.70, aa));
    col = mix(col, ca, cov(rr - 0.52, aa));
    col = mix(col, HOT_WHITE, cov(rr - 0.30, aa));
    inkW = 0.10;
  } else if (shape == 13) { // plus sign
    vec2 a = abs(p);
    d = min(max(a.x - 0.2, a.y - 0.78), max(a.x - 0.78, a.y - 0.2)) - 0.06;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cb, m);
    col = mix(col, ca, cov(d + 0.12, aa));
    inkW = 0.08;
  } else if (shape == 14) { // rounded flame tongue
    vec2 q = p;
    q.x += 0.12 * sin(q.y * 3.1 + seed * 9.0 + t * 7.0) * (0.35 + 0.65 * (q.y * 0.5 + 0.5));
    float body = length(q * vec2(1.08, 0.92) - vec2(0.0, -0.12)) - 0.50;
    float tip = length((q - vec2(0.0, 0.30)) * vec2(1.0, 0.78)) - 0.33;
    d = min(body, tip) + wob * 0.35;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cc, m);
    col = mix(col, cb, cov(d + 0.16, aa));
    col = mix(col, ca, cov(d + 0.30, aa));
    col = mix(col, HOT_WHITE * 0.86, cov(d + 0.43, aa) * 0.9);
    inkW = 0.05;
  } else if (shape == 15) { // soft rounded three-tone puff (no ink outline)
    d = length(p) - 0.54;
    d = min(d, length(p - vec2(-0.27, -0.04)) - 0.46);
    d = min(d, length(p - vec2(0.29, 0.02)) - 0.44);
    d = min(d, length(p - vec2(0.01, 0.26)) - 0.44);
    d += wob * 0.55 + 0.022 * sin(ang * 4.0 + seed * 7.0 + t * 3.0);
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float lit = dot(p / max(R, 0.001), vec2(-0.52, 0.82)) + 0.55 * (vnoise(p * 1.7 + vec2(seed * 5.0, t * 0.9)) - 0.5) + 0.3 * (vnoise(p * 3.0 + seed * 2.0) - 0.5);
    vec3 base = lit > 0.2 ? ca : (lit > -0.12 ? cb : cc);
    col = base;
    float hl = length((p - vec2(-0.2, 0.24)) * vec2(1.0, 1.3)) - 0.12;
    col = mix(col, ca, cov(hl, aa) * 0.9);
    float roll = length((p - vec2(0.18, -0.24)) * vec2(1.15, 1.0)) - 0.22;
    col = mix(col, cc, cov(roll + 0.06, aa) * 0.55);
    inkW = 0.0;
    softness = 3.6;
  } else if (shape == 16) { // six-armed snowflake star
    float sec = 1.0471976;
    float a2 = mod(ang + sec * 0.5, sec) - sec * 0.5;
    vec2 q = vec2(R * cos(a2), abs(R * sin(a2)));
    float dArm = sdSeg2(q, vec2(0.0, 0.0), vec2(0.86, 0.0)) - 0.075;
    float dB1 = sdSeg2(q, vec2(0.34, 0.0), vec2(0.56, 0.25)) - 0.055;
    float dB2 = sdSeg2(q, vec2(0.58, 0.0), vec2(0.76, 0.18)) - 0.05;
    float dTip = length(q - vec2(0.86, 0.0)) - 0.105;
    d = min(min(dArm, min(dB1, dB2)), dTip) - 0.03 * (1.0 - clamp(R, 0.0, 1.0));
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(cc, cb, m);
    col = mix(col, ca, cov(d + 0.035, aa));
    col = mix(col, HOT_WHITE * 0.82, cov(length(q) - 0.14, aa));
    inkW = 0.0;
    softness = 1.0;
  } else if (shape == 17) { // faceted ice chunk
    float rr = 0.64 + 0.10 * sin(ang * 3.0 + seed * 7.0) + 0.055 * sin(ang * 5.0 + seed * 3.0);
    d = R - rr + wob * 0.45 * 0.6;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float split = p.x * 0.68 + p.y * 0.55 + 0.14 * sin(seed * 11.0) + 0.05 * sin(seed * 4.0 + 1.3);
    float facet = smoothstep(-0.035, 0.035, split);
    col = mix(INK, mix(ca, cb, facet), m);
    col = mix(col, cc, m * (1.0 - facet) * 0.62);
    col = mix(col, ca, cov(d + 0.085, aa) * (1.0 - facet) * 0.7);
    inkW = 0.085;
  } else if (shape == 18) { // moth, seen from above, beating its wings
    float beat = 0.32 + 0.68 * abs(cos(t * 17.0 + seed * 19.0));
    vec2 q = vec2(abs(p.x) / beat, p.y);
    float fore = length((rot2(q - vec2(0.42, 0.2), -0.55)) * vec2(1.0, 1.75)) - 0.47;
    float hind = length((q - vec2(0.3, -0.34)) * vec2(1.15, 1.0)) - 0.3;
    float body = length(vec2(p.x, max(abs(p.y) - 0.3, 0.0))) - 0.09;
    d = min(min(fore, hind) * beat, body);
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    float wing = min(fore, hind);
    col = mix(INK, cb, m);
    col = mix(col, cc, m * smoothstep(-0.34, -0.12, wing) * (1.0 - smoothstep(-0.12, -0.02, wing)));
    col = mix(col, ca, m * cov(length((q - vec2(0.5, 0.24)) * vec2(1.0, 1.2)) - 0.13, 0.03));
    col = mix(col, INK, cov(body, aa));
    inkW = 0.03;
  } else if (shape == 19) { // thorny briar: rooted at the lower edge, shoots up and curls over
    float grow = min(1.0, t * 7.0);
    grow = grow * (2.0 - grow);
    float side = fract(seed * 7.31) > 0.5 ? 1.0 : -1.0;
    float y01 = (p.y + 1.0) * 0.5 / max(grow, 0.02);
    float mid = side * (0.42 * sin(y01 * 2.7 + seed * 2.0) - 0.42 * sin(seed * 2.0)) * 0.8;
    float w = 0.17 * (1.0 - y01 * 0.93);
    float stem = (abs(p.x - mid) - w) * 0.8;
    float cell = floor(y01 * 5.0);
    float at = (fract(y01 * 5.0) - 0.35) * 0.4 * max(grow, 0.02);
    float barbSide = mod(cell, 2.0) < 0.5 ? 1.0 : -1.0;
    float out1 = (p.x - mid) * barbSide;
    float barb = max(max(abs(at - out1 * 0.35) + out1 * 0.42 - 0.13, -out1), y01 - 0.9);
    d = max(min(stem, barb), max(y01 - 1.0, -p.y - 0.99) * 0.6);
    float aa = max(fwidth(d) * 0.8, 0.004);
    float m = cov(d, aa);
    col = mix(INK, cb, m);
    col = mix(col, cc, m * smoothstep(-0.02, 0.05, (p.x - mid) * side));
    col = mix(col, ca, m * cov(barb + 0.02, aa) * step(0.12, out1));
    inkW = 0.045;
  } else if (shape == 20) { // three claws raked through the air along x
    float lead = -1.15 + 2.6 * min(1.0, t * 3.4);
    float tail = -1.3 + 2.5 * smoothstep(0.28, 1.0, t);
    d = 9.0;
    for (int k = -1; k <= 1; k++) {
      float fk = float(k);
      float len = 0.94 - 0.13 * abs(fk);
      float u = clamp(p.x / len, -1.0, 1.0);
      float bow = fk * 0.44 + 0.2 * (1.0 - u * u) - 0.1;
      float wide = 0.2 * (1.0 - u * u) * (0.5 + 0.5 * u) + 0.003;
      d = min(d, max(abs(p.y - bow) - wide, abs(p.x) - len));
    }
    d = max(d, max(p.x - lead, tail - p.x));
    float aa = max(fwidth(d) * 0.8, 0.004);
    col = mix(cc, cb, cov(d + 0.012, aa));
    col = mix(col, ca, cov(d + 0.045, aa));
    inkW = 0.028;
  } else if (shape == 21) { // page of a book, turning over as it flies
    float turn = cos(t * 13.0 + seed * 6.28318);
    float thin = 0.24 + 0.76 * abs(turn);
    vec2 q = vec2(p.x / thin, p.y + 0.16 * (p.x / thin) * (p.x / thin) * turn);
    d = max(abs(q.x) - 0.62, abs(q.y) - 0.76) * thin;
    float aa = max(fwidth(d) * 0.8, 0.004);
    float rows = q.y * 5.5;
    float text = step(abs(q.x), 0.44) * step(abs(q.y), 0.62) * (1.0 - smoothstep(0.16, 0.28, abs(fract(rows) - 0.5)));
    float m = cov(d, aa);
    vec3 side = turn > 0.0 ? ca : cb;
    col = mix(INK, mix(side, cc, text * 0.6), m);
    inkW = 0.035;
  } else { // fallback orb
    d = length(p) - 0.6;
    float aa = max(fwidth(d) * 0.8, 0.004);
    col = mix(INK, cb, cov(d, aa));
    col = mix(col, ca, cov(d + 0.16, aa));
  }

  float aaOut = max(fwidth(d) * 0.8, 0.004) * softness;
  float alpha = cov(d - inkW, aaOut);
  if (erode > 0.001) {
    float en = fbm(p * 2.4 + vec2(seed * 5.3, seed * 2.7));
    float cut = erode * 1.25 - 0.12;
    float keep = smoothstep(cut - 0.025, cut + 0.025, en);
    alpha *= keep;
  }
  return vec4(col, alpha);
}
`;
