"""Ripple Drake, after aquaSprite_portrait.png: a glossy blue water dragon with a crest of white leaves."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Studio, col, cover, line_field, mirror, mix, smoothstep, spline, spots, srgb  # noqa: E402

s = Studio('rippleDrake')
H = ['head']

# ---- body -------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.31, -0.07), (0, 0.4, -0.05), (0, 0.55, -0.005), (0, 0.7, 0.05)], [0.2, 0.215, 0.185, 0.14], ['hips', 'spine', 'chest'])
s.ball((0, 0.385, 0.055), (0.175, 0.185, 0.15), ['spine'])
s.tube([(0, 0.64, 0.035), (0, 0.88, 0.08)], [0.145, 0.15], ['neck'], n=5)


def foot(x, z, bone, r):
    s.ball((x, r * 0.86, z + 0.005), (r, r * 0.84, r * 1.2), [bone], k=0.03)
    for a in (-1, 0, 1):
        cx, cz = x + a * r * 0.58, z + r * (1.06 - 0.2 * a * a)
        s.ball((cx, r * 0.55, cz), (r * 0.42, r * 0.5, r * 0.5), [bone], k=0.012)
        s.fur([(cx, r * 0.66, cz + r * 0.2), (cx + a * 0.004, r * 0.52, cz + r * 0.62), (cx + a * 0.008, r * 0.16, cz + r * 0.86)], r * 0.36, [bone], 'claw', 0.003, 1.0, waist=0.78)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.13 * sx, 0.64, 0.085), (0.185 * sx, 0.575, 0.12), (0.2 * sx, 0.55, 0.175), (0.18 * sx, 0.548, 0.25)], [0.058, 0.05, 0.043, 0.04], f, k=0.02)
    s.ball((0.178 * sx, 0.545, 0.262), (0.044, 0.038, 0.042), [f[2]], k=0.014)
    for a in (-1, 0, 1):
        x, z = (0.176 + a * 0.024) * sx, 0.29 - 0.006 * a * a
        s.fur([(x, 0.555, z), (x, 0.546, z + 0.026), (x, 0.524, z + 0.04)], 0.0135, [f[2]], 'claw', 0.003, 1.0, waist=0.78)
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.15 * sx, 0.315, -0.015), (0.125, 0.17, 0.165), [h[0]])
    s.tube([(0.175 * sx, 0.27, 0.03), (0.2 * sx, 0.19, 0.035), (0.205 * sx, 0.085, 0.01)], [0.115, 0.092, 0.08], h, k=0.035)
    foot(0.207 * sx, 0.045, h[2], 0.098)


s.both(limbs)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.015, 0.06), (0.305, 0.285, 0.29), H)
s.ball((0, 0.9, 0.12), (0.27, 0.16, 0.22), H, k=0.07)
s.ball((0, 0.868, 0.27), (0.205, 0.095, 0.17), H, k=0.07)
s.ball((0, 0.88, 0.38), (0.155, 0.075, 0.095), H, k=0.07)
s.tube([(0, 0.808, 0.14), (0, 0.806, 0.28), (0, 0.818, 0.385)], [0.14, 0.12, 0.085], ['jaw'], k=0.025, flat=0.52, normal=(0, 1, 0))


def face(sx, side):
    s.ball((0.058 * sx, 0.93, 0.43), (0.036, 0.026, 0.034), H, k=0.02)
    s.ball((0.18 * sx, 0.885, 0.215), (0.1, 0.075, 0.105), H, k=0.05)
    s.tube([(0.08 * sx, 1.2, 0.27), (0.17 * sx, 1.225, 0.235), (0.26 * sx, 1.165, 0.16)], [0.02, 0.038, 0.012], H, k=0.04)


s.both(face)


def leaf(*a, tag='crest', **kw):
    s.leaf(*a, tag=tag, **kw)


# crest over the skull, then down the neck and back
for deg, length, wide in ((66, 0.21, 0.05), (88, 0.29, 0.066), (112, 0.31, 0.07), (136, 0.28, 0.066), (160, 0.23, 0.056), (184, 0.18, 0.046)):
    a = np.radians(deg)
    b = np.radians(deg + 16)
    leaf((0, 1.015 + 0.265 * np.sin(a), 0.06 + 0.27 * np.cos(a)), (0, np.sin(b), np.cos(b)), length, wide, H, curl=(0, 0.0, -0.035))
for y, z, way, length, wide, bone in (
    (0.735, -0.075, (0, 0.5, -0.85), 0.15, 0.042, 'neck'),
    (0.62, -0.15, (0, 0.45, -0.9), 0.145, 0.042, 'chest'),
    (0.5, -0.215, (0, 0.5, -0.87), 0.135, 0.04, 'spine'),
    (0.39, -0.265, (0, 0.7, -0.7), 0.12, 0.037, 'hips'),
):
    leaf((0, y, z), way, length, wide, [bone], curl=(0, 0.0, -0.02))


def fin(sx, side):
    e = [f'ear{side}1', f'ear{side}2']
    n = (-0.35 * sx, 0.25, 1)
    leaf((0.265 * sx, 1.045, -0.02), (0.75 * sx, 0.75, -0.35), 0.25, 0.05, e, n)
    leaf((0.27 * sx, 0.98, -0.02), (0.95 * sx, 0.18, -0.4), 0.23, 0.048, e, n)
    leaf((0.25 * sx, 0.915, -0.02), (0.85 * sx, -0.35, -0.4), 0.18, 0.04, e, n)


s.both(fin)

# ---- tail: a wave that rolls up ---------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5']
TAIL = [(0, 0.3, -0.14), (0.1, 0.225, -0.33), (0.3, 0.245, -0.45), (0.5, 0.43, -0.49), (0.55, 0.7, -0.47), (0.43, 0.88, -0.46), (0.28, 0.83, -0.44), (0.26, 0.69, -0.43), (0.36, 0.645, -0.42), (0.395, 0.725, -0.42)]
s.tube(TAIL, [0.17, 0.15, 0.128, 0.11, 0.09, 0.07, 0.054, 0.042, 0.028, 0.008], T, k=0.045, n=72)
Q, QR = spline(TAIL, [0.17, 0.15, 0.128, 0.11, 0.09, 0.07, 0.054, 0.042, 0.028, 0.008], 72)
CURL = np.array((0.33, 0.71, -0.44))
for i, length, wide in ((9, 0.11, 0.034), (15, 0.12, 0.037), (21, 0.125, 0.038), (27, 0.125, 0.038), (33, 0.12, 0.036), (39, 0.11, 0.032), (45, 0.09, 0.026)):
    tan = Q[i + 1] - Q[i - 1]
    tan /= np.linalg.norm(tan)
    way = Q[i] - CURL if i > 18 else np.array((0.0, 1.0, 0.0))
    if i <= 18:
        way = np.array((-0.1, 0.9, -0.25))
    way = way - tan * (way @ tan)
    way /= np.linalg.norm(way)
    leaf(Q[i] + way * QR[i] * 0.94, way + tan * 0.35, length, wide, [T[min(4, i * 5 // 72)]], np.cross(tan, way))

# =======================================================================================================================
BLUE, BLUE_LO, BLUE_HI = srgb(0x0FA6EC), srgb(0x135FB6), srgb(0x55D4FC)
WHITE, WHITE_LO = srgb(0xEAF2FF), srgb(0xA6B4DC)
NAVY = srgb(0x12305E)

MOUTH = s.strokes(
    [([(0, 0.852, 0.46), (0.08, 0.843, 0.43), (0.15, 0.85, 0.355), (0.21, 0.885, 0.27), (0.232, 0.915, 0.235)], 0.0065)]
    + [([(0, 0.852, 0.46), (-0.08, 0.843, 0.43), (-0.15, 0.85, 0.355), (-0.21, 0.88, 0.27), (-0.228, 0.9, 0.24)], 0.0065)]
)
NOSTRIL = s.strokes(mirror([([(0.05, 0.938, 0.462), (0.062, 0.926, 0.467)], 0.0125)]), even=True)
LID = s.strokes(mirror([([(0.1, 1.19, 0.3), (0.16, 1.222, 0.27), (0.23, 1.205, 0.21), (0.275, 1.145, 0.16)], 0.02)]))
CHEEK = s.strokes(mirror([([(0.145, 0.862, 0.33), (0.195, 0.9, 0.28), (0.245, 0.945, 0.2)], 0.017)]))
SHINE = s.strokes(
    mirror(
        [
            ([(0.02, 0.962, 0.4), (0.06, 0.962, 0.4)], 0.012),
            ([(0.24, 0.4, 0.05), (0.26, 0.36, 0.07)], 0.017),
            ([(0.265, 0.315, 0.08), (0.265, 0.305, 0.08)], 0.009),
            ([(0.17, 0.655, 0.11), (0.195, 0.61, 0.13)], 0.009),
        ]
    )
    + [([(0.5, 0.36, -0.4), (0.57, 0.46, -0.41), (0.6, 0.57, -0.42)], 0.011)],
    even=False,
)
rng = np.random.default_rng(4)
dots = []
for row in range(8):  # bubbles over the brow, small towards the nose
    ang = np.radians(20 + row * 12)
    count = [2, 3, 4, 5, 6, 5, 4, 3][row]
    for i in range(count):
        x = (i - (count - 1) / 2) * (0.042 + 0.0075 * row) + rng.uniform(-0.007, 0.007)
        size = (0.0105 + 0.0035 * row) * rng.uniform(0.8, 1.15)
        dots.append(((x, 1.0 + 0.3 * np.sin(ang), 0.06 + 0.31 * np.cos(ang)), size))
for i in range(12, 44, 3):  # and along the tail
    for a, size in ((0.35, 0.013), (-0.25, 0.009)):
        dots.append((Q[i] + np.array((0.05, 0.3 * a, 0.12)) * 1.0, size * (1 - i / 90)))
        dots.append((Q[i] + np.array((0.0, 0.3 * a, -0.12)) * 1.0, size * (1 - i / 90)))
for sx in (1, -1):
    for y, z, size in ((0.68, -0.03, 0.013), (0.61, -0.07, 0.011), (0.53, -0.11, 0.014), (0.45, -0.17, 0.011), (0.37, -0.2, 0.013)):
        dots.append(((0.2 * sx, y, z), size))
DOTS = s.to_surface(np.array([d[0] for d in dots]), 8)
SIZES = np.array([d[1] for d in dots])
RINGS = s.to_surface(np.array([(0.31 * sx, y, z) for sx in (1, -1) for y, z in ((1.09, -0.02), (1.15, -0.09), (1.03, -0.13), (1.2, 0.02))]), 8)


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.35, 0.85, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.7, -n[:, 1]))
    white = mix(WHITE, WHITE_LO, lo * 0.6)
    out = mix(mix(BLUE, BLUE_HI, hi * 0.6), BLUE_LO, lo * 0.75)
    t, ang = s.along(p, TAIL)
    tail = (z < -0.25) & (y < 0.42) | (z < -0.36) & (x > 0.12)
    # belly: a white bib from chin to hips, and the inside of the curling tail
    wide = np.interp(y, [0.1, 0.13, 0.18, 0.25, 0.35, 0.5, 0.65, 0.82], [0.0, 0.05, 0.095, 0.127, 0.143, 0.13, 0.1, 0.13])
    front = np.where(y < 0.2, np.maximum(n[:, 2], -n[:, 1]) - 0.3, n[:, 2] - 0.05)
    belly = np.minimum((wide - ax), front * 0.15) * ~tail * (y < 0.835)
    under = cover(-np.where(tail | (y > 0.835), -1, belly) * 0.8, 0.0018)
    inward = ((CURL - p) * n).sum(1) / (np.linalg.norm(CURL - p, axis=1) + 1e-6)
    turned = smoothstep(0.2, 0.42, t)
    inner = (inward - 0.42) * turned + (-n[:, 1] - 0.45) * (1 - turned) - (1 - smoothstep(0.02, 0.09, t))
    under = np.maximum(under, cover(-np.where(tail, inner * 0.08, -1), 0.0018))
    out = mix(out, white, under)
    plates = np.abs(((y + 0.35 * ax * (y > 0.2) - 0.02) / 0.066) % 1 - 0.5) * 0.066
    bands = np.abs((t * 30) % 1 - 0.5) / 30 * 2.2
    ink = np.where(tail, bands, np.where(y > 0.2, plates, 1)) - 0.0022
    out = mix(out, WHITE_LO * 0.85, cover(ink) * under * 0.8)
    skin = 1 - np.maximum(under, np.maximum(region('crest'), region('claw')))
    out = mix(out, WHITE, cover(spots(p, DOTS, SIZES)) * skin)
    ring = np.abs(spots(p, RINGS, [0.02, 0.013, 0.016, 0.011] * 2)) - 0.0028
    out = mix(out, BLUE_LO, cover(ring) * skin * 0.9)
    out = mix(out, WHITE, cover(line_field(p, CHEEK)) * skin)
    out = mix(out, WHITE, cover(line_field(p, LID)) * skin)
    out = mix(out, WHITE, cover(line_field(p, SHINE)) * skin * 0.92)
    out = mix(out, NAVY, cover(line_field(p, MOUTH)))
    out = mix(out, NAVY, cover(line_field(p, NOSTRIL)))
    # leaves: icy at the root, a pale rib down the middle
    root = np.clip((0.05 - near['fur']) / 0.05, 0, 1)
    leafy = mix(srgb(0xF2F8FF), srgb(0x9AD3F0), col(root) * 0.85)
    leafy = mix(leafy, srgb(0xC2D8F2), lo * 0.5)
    crest = region('crest')
    out = mix(out, leafy, crest)
    out = mix(out, mix(WHITE, WHITE_LO, lo * 0.5), region('claw'))
    for tag in ('crest', 'claw'):
        line = np.where(near[tag] < 0.012, np.abs(near[tag] - near['fur']) / 2 - 0.0022, 1)
        out = mix(out, NAVY, cover(line) * 0.8)
    return s.finish(out, p, n, depth=0.4, tint=(1.0, 0.85, 0.6))


s.save(
    colour,
    {
        'eyes': s.eyes((0.168, 1.055, 0.4), (0.122, 0.135), 0.8),
        'look': {
            'aspect': 0.122 / 0.135,
            'inner': (-0.62, -0.1),
            'top': (0.03, 0.66),
            'outer': (0.68, 0.1),
            'bottom': (0.0, -0.7),
            'round': 0.85,
            'white': '#fbfdff',
            'iris': {'at': (-0.02, -0.03), 'r': (0.55, 0.66), 'dark': '#101a3c', 'mid': '#f29a1c', 'light': '#7ff0c4'},
            'pupil': {'r': (0.31, 0.4), 'color': '#0d1738'},
            'shine': (-0.16, 0.24, 0.17),
            'ink': '#0f1c3e',
            'lid': 0.14,
            'flick': (0.18, 0.1),
            'lashes': 2,
        },
    },
    focus=lambda c: (c[:, 1] > 0.78) & (c[:, 2] > 0.08) & (c[:, 1] < 1.32),
)
