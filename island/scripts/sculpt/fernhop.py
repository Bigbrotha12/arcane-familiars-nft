"""Fernhop, after leafBunny_portrait.png: a blush-pink rabbit with leaf spots, a sprig between the ears and a leaf for a tail."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Studio, col, cover, line_field, mirror, mix, smoothstep, spline, spots, srgb  # noqa: E402

s = Studio('fernhop')
H = ['head']
toes = []

# ---- body: sitting up -------------------------------------------------------------------------------------------------
s.tube([(0, 0.27, -0.12), (0, 0.38, -0.07), (0, 0.54, 0.02), (0, 0.7, 0.065)], [0.19, 0.2, 0.17, 0.13], ['hips', 'spine', 'chest'])
s.ball((0, 0.28, -0.14), (0.2, 0.2, 0.185), ['hips'])
s.tube([(0, 0.66, 0.06), (0, 0.84, 0.08)], [0.125, 0.13], ['neck'], n=5)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.ball((0.09 * sx, 0.5, 0.12), (0.08, 0.12, 0.09), [f[0]])
    s.tube([(0.105 * sx, 0.48, 0.14), (0.125 * sx, 0.34, 0.2), (0.136 * sx, 0.2, 0.23), (0.14 * sx, 0.075, 0.24)], [0.075, 0.06, 0.05, 0.05], f, k=0.035)
    toes.extend(s.paw(0.14 * sx, 0.25, f[2], 0.062))
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.168 * sx, 0.27, -0.06), (0.095, 0.17, 0.17), [h[0]], k=0.035)
    s.tube([(0.2 * sx, 0.18, -0.02), (0.21 * sx, 0.09, -0.06)], [0.09, 0.06], [h[1]], k=0.04, n=8)
    s.tube([(0.21 * sx, 0.062, -0.07), (0.215 * sx, 0.06, 0.12)], [0.06, 0.062], [h[2]], k=0.03, n=8)
    toes.extend(s.paw(0.216 * sx, 0.14, h[2], 0.066))


s.both(limbs)
s.ball((0, 0.17, -0.31), (0.06, 0.055, 0.055), ['hips'], k=0.02)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 0.945, 0.065), (0.262, 0.235, 0.235), H)
s.ball((0, 0.86, 0.115), (0.245, 0.15, 0.19), H, k=0.07)
s.tube([(0, 1.02, 0.22), (0, 0.93, 0.27), (0, 0.885, 0.315)], [0.1, 0.075, 0.04], H, k=0.06)
s.ball((0, 0.85, 0.255), (0.115, 0.075, 0.075), H, k=0.05)
s.ball((0, 0.893, 0.342), (0.027, 0.019, 0.016), H, 'nose', 0.003)
s.tube([(0, 0.79, 0.16), (0, 0.785, 0.25)], [0.08, 0.05], ['jaw'], k=0.03, n=6)


def face(sx, side):
    s.ball((0.045 * sx, 0.848, 0.3), (0.052, 0.042, 0.04), H, k=0.014)
    n = (0.35 * sx, 0.1, 1)
    s.fur([(0.17 * sx, 0.9, 0.05), (0.255 * sx, 0.84, 0.02), (0.315 * sx, 0.79, -0.02)], 0.085, H, normal=n)
    s.fur([(0.15 * sx, 0.86, 0.09), (0.22 * sx, 0.795, 0.07), (0.27 * sx, 0.735, 0.04)], 0.075, H, normal=n)
    s.fur([(0.16 * sx, 0.95, -0.03), (0.25 * sx, 0.89, -0.08), (0.3 * sx, 0.85, -0.13)], 0.085, H, normal=n)
    s.ear(
        [(0.095 * sx, 1.1, 0.045), (0.155 * sx, 1.29, 0.04), (0.225 * sx, 1.5, 0.02), (0.285 * sx, 1.735, -0.01)],
        [0.068, 0.1, 0.1, 0.012],
        [(0.115 * sx, 1.17, 0.1), (0.163 * sx, 1.31, 0.096), (0.225 * sx, 1.495, 0.076), (0.27 * sx, 1.655, 0.03)],
        [0.036, 0.066, 0.068, 0.004],
        [f'ear{side}1', f'ear{side}2'],
        (0.12 * sx, 0.06, 1),
    )


s.both(face)

# ---- sprig ------------------------------------------------------------------------------------------------------------
for way, length, wide, normal in (
    ((-1, 0.18, 0.42), 0.2, 0.05, (0.2, 0.75, 0.6)),
    ((-0.42, 0.9, 0.3), 0.2, 0.05, (0.1, -0.2, 1)),
    ((0.35, 1, 0.12), 0.21, 0.047, (-0.1, -0.1, 1)),
    ((0.9, 0.42, 0.3), 0.15, 0.04, (-0.3, 0.4, 0.8)),
):
    s.leaf((0.0, 1.165, 0.125), way, length, wide, H, normal, tag='leaf', flat=0.26)

# ---- white ruff ---------------------------------------------------------------------------------------------------------
s.ball((0, 0.7, 0.1), (0.145, 0.085, 0.115), ['neck'], 'bib', 0.03)
s.bib(0.68, 0.27, 0.255, ['chest'], r=0.08, spread=0.155)

# ---- the tail leaf --------------------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4']
TAIL = [(0.02, 0.27, -0.26), (0.13, 0.42, -0.36), (0.28, 0.66, -0.42), (0.4, 0.92, -0.42), (0.5, 1.2, -0.38)]
FACE = np.array((0.12, -0.12, 1.0))
FACE /= np.linalg.norm(FACE)
WIDE = [0.02, 0.15, 0.17, 0.1, 0.002]
s.tube(TAIL, WIDE, T, 'leaf', 0.02, 48, flat=0.13, normal=FACE)
Q, QR = spline(TAIL, WIDE, 48)
for i in range(8, 45, 5):
    tan = Q[min(i + 1, 47)] - Q[i - 1]
    tan /= np.linalg.norm(tan)
    across = np.cross(FACE, tan)
    for side in (1, -1):
        a = Q[i] + across * side * QR[i] * 0.62
        way = across * side * 0.9 + tan * 0.75
        s.fur([a, a + way * QR[i] * 0.42, a + way * QR[i] * 0.86], max(QR[i] * 0.42, 0.02), [T[min(3, i * 4 // 48)]], 'leaf', 0.006, 0.18, FACE, 0.62)

# =======================================================================================================================
PINK, PINK_LO, PINK_HI = srgb(0xF2C6BC), srgb(0xC98A90), srgb(0xFFE3DA)
WHITE, WHITE_LO = srgb(0xF4F4FC), srgb(0xBDB4CC)
ROSE, ROSE_LO = srgb(0xF08C92), srgb(0xC95A6C)
LEAF, LEAF_LO, LEAF_HI = srgb(0x4C8E22), srgb(0x1F5A1C), srgb(0x9CBF3A)
MOSS, MOSS_LO = srgb(0x2F7A22), srgb(0x17491A)
INK = srgb(0x4A1E26)

TOES = s.strokes(toes)
MOUTH = s.strokes(
    [([(0, 0.882, 0.35), (0, 0.848, 0.345)], 0.0036)]
    + mirror([([(0, 0.848, 0.345), (0.03, 0.828, 0.34), (0.065, 0.834, 0.32), (0.088, 0.858, 0.295)], 0.0044)])
)
CHEEK = s.strokes(mirror([([(0.135, 0.838, 0.27), (0.17, 0.835, 0.24), (0.215, 0.85, 0.19)], 0.0225)]))
WHISKER = s.strokes(mirror([([(0.075 + 0.012 * i, 0.868 - 0.018 * i, 0.31), (0.086 + 0.012 * i, 0.868 - 0.018 * i, 0.3)], 0.004) for i in range(3)]), even=True)
BROW = s.strokes(mirror([([(0.075, 1.075, 0.28), (0.12, 1.1, 0.26), (0.17, 1.088, 0.225)], 0.0055)]))
dots = [((x, y, 0.3), r) for x, y, r in ((0.0, 1.105, 0.017), (0.036, 1.085, 0.014), (-0.036, 1.088, 0.014), (0.012, 1.058, 0.013), (-0.022, 1.048, 0.0105), (0.056, 1.118, 0.012), (-0.058, 1.122, 0.012), (0.004, 1.022, 0.009))]
for sx in (1, -1):
    for x, y, z, r in (
        (0.07, 0.66, -0.11, 0.024), (0.13, 0.63, -0.06, 0.026), (0.17, 0.6, 0.0, 0.017), (0.09, 0.57, -0.19, 0.026), (0.17, 0.53, -0.12, 0.029), (0.2, 0.5, -0.04, 0.019),
        (0.12, 0.47, -0.27, 0.025), (0.2, 0.43, -0.19, 0.026), (0.26, 0.37, -0.05, 0.028), (0.25, 0.3, -0.15, 0.021), (0.28, 0.26, -0.01, 0.018), (0.2, 0.33, -0.27, 0.018), (0.26, 0.41, 0.03, 0.014),
    ):
        dots.append(((x * sx, y, z), r))
DOTS = s.to_surface(np.array([d[0] for d in dots]), 8)
SIZES = np.array([d[1] for d in dots])


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.8, n[:, 1] * 0.8 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    white = mix(WHITE, WHITE_LO, lo * 0.6)
    out = mix(mix(PINK, PINK_HI, hi * 0.7), PINK_LO, lo * 0.6)
    # pale muzzle, belly, feet and rings around the eyes
    pale = np.exp(-(((ax - 0.0) / 0.105) ** 2 + ((y - 0.845) / 0.065) ** 2) ** 2) * smoothstep(0.18, 0.26, z)
    pale = np.maximum(pale, np.exp(-(((ax - 0.135) / 0.12) ** 2 + ((y - 0.965) / 0.125) ** 2) ** 3) * smoothstep(0.1, 0.18, z) * 0.75)
    pale = np.maximum(pale, smoothstep(0.1, 0.04, y) * 0.6)
    pale = np.maximum(pale, smoothstep(0.1, 0.05, ax) * smoothstep(0.55, 0.45, y) * (z > 0) * 0.8)
    out = mix(out, white, col(pale))
    blush = np.exp(-(((ax - 0.19) / 0.06) ** 2 + ((y - 0.86) / 0.05) ** 2)) * (z > 0.1)
    out = mix(out, ROSE, col(blush) * 0.3)
    inside = hollow() * cover(1.14 - y)
    out = mix(out, mix(ROSE, srgb(0xFFB9B4), col(smoothstep(1.2, 1.62, y))), inside)
    skin = (1 - region('leaf')) * (1 - region('bib', 0.025)) * (1 - inside)
    d = np.minimum(spots(p, DOTS, SIZES), line_field(p, CHEEK))
    out = mix(out, MOSS_LO, cover(d - 0.003) * skin)
    out = mix(out, mix(MOSS, srgb(0x4F9A34), hi * 0.6), cover(d) * skin)
    out = mix(out, white, region('bib', 0.025))
    # leaves
    t, _ = s.along(p, TAIL)
    k = np.clip((t * 47).astype(int), 1, 46)
    tan = Q[k + 1] - Q[k - 1]
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    side = ((p - Q[k]) * np.cross(FACE, tan)).sum(1)
    big = z < -0.24
    sprig = np.linalg.norm(p - np.array((0, 1.165, 0.125)), axis=1)
    blade = mix(LEAF_LO, LEAF, col(np.where(big, smoothstep(0.05, 0.45, t), smoothstep(0.03, 0.14, sprig))))
    blade = mix(blade, LEAF_HI, col(np.where(big, smoothstep(0.35, 1.0, t) * 0.75, smoothstep(0.1, 0.2, sprig) * 0.4)))
    blade = mix(blade, LEAF_LO, col((side < 0) & big) * 0.28)
    rib = np.minimum(np.abs(side) - 0.0062 * (1.15 - t), np.where(np.abs(side) < 0.14, np.abs(((t - np.abs(side) * 1.05) * 8.5) % 1 - 0.5) / 8.5 * 0.95 - 0.0022, 1))
    blade = mix(blade, srgb(0xDCE8A0), cover(np.where(big & (t < 0.97), rib, 1)) * 0.85)
    leafy = np.where(col(big & (near['fur'] > 0.03)), 1.0, region('leaf'))
    out = mix(out, blade, leafy)
    line = np.where((near['leaf'] < 0.012) & (y > 1.0) & ~big, np.abs(near['leaf'] - near['fur']) / 2 - 0.0022, 1)
    out = mix(out, MOSS_LO, cover(line) * 0.8)
    for lines, tone in ((MOUTH, INK), (WHISKER, srgb(0xB9707A)), (BROW, srgb(0xB0606C)), (TOES, srgb(0xA05A66))):
        out = mix(out, tone, cover(line_field(p, lines)) * (1 - leafy))
    out = mix(out, mix(srgb(0xF0606E), srgb(0xFFA0A4), hi), region('nose'))
    return s.finish(out, p, n, depth=0.38, tint=(0.8, 1.0, 0.92))


s.save(
    colour,
    {
        'eyes': s.eyes((0.138, 0.965, 0.32), (0.098, 0.112), 0.85),
        'look': {
            'aspect': 0.098 / 0.112,
            'inner': (-0.62, -0.08),
            'top': (0.02, 0.62),
            'outer': (0.66, 0.12),
            'bottom': (0.0, -0.66),
            'round': 0.85,
            'white': '#fff6f0',
            'iris': {'at': (0.0, -0.03), 'r': (0.54, 0.63), 'dark': '#2a0e0c', 'mid': '#8a3a20', 'light': '#eba070'},
            'pupil': {'r': (0.33, 0.4), 'color': '#160a0c'},
            'shine': (-0.16, 0.24, 0.17),
            'ink': '#2c1014',
            'lid': 0.15,
            'flick': (0.2, 0.12),
            'lashes': 2,
        },
    },
    focus=lambda c: (c[:, 1] > 0.76) & (c[:, 2] > 0.08) & (c[:, 1] < 1.2),
)
