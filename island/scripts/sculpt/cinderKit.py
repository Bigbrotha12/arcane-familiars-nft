"""Cinder Kit, after yellowFighter_portrait.png: orange kit, golden swoosh, white bib and cheeks, brown stockings."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pup import H, pup, smile  # noqa: E402
from studio import Studio, col, cover, line_field, mirror, mix, smoothstep, srgb  # noqa: E402

s = Studio('cinderKit')
toes = pup(s)


def face(sx, side):
    n = (0.25 * sx, 0.1, 1)
    s.fur([(0.21 * sx, 0.99, 0.1), (0.345 * sx, 0.975, 0.065), (0.465 * sx, 1.015, 0.01)], 0.105, H, normal=n)
    s.fur([(0.2 * sx, 0.915, 0.125), (0.335 * sx, 0.875, 0.095), (0.46 * sx, 0.88, 0.035)], 0.105, H, normal=n)
    s.fur([(0.17 * sx, 0.85, 0.145), (0.275 * sx, 0.8, 0.13), (0.37 * sx, 0.775, 0.085)], 0.09, H, normal=n)
    s.fur([(0.18 * sx, 0.98, -0.02), (0.31 * sx, 0.95, -0.09), (0.39 * sx, 0.955, -0.155)], 0.11, H, normal=n)
    e = [f'ear{side}1', f'ear{side}2']
    out = (0.12 * sx, 0.1, 1)
    s.ear(
        [(0.17 * sx, 1.13, 0.05), (0.265 * sx, 1.32, 0.04), (0.355 * sx, 1.5, 0.02), (0.435 * sx, 1.7, -0.005)],
        [0.13, 0.158, 0.108, 0.003],
        [(0.19 * sx, 1.17, 0.125), (0.27 * sx, 1.325, 0.108), (0.35 * sx, 1.49, 0.07), (0.418 * sx, 1.63, 0.035)],
        [0.085, 0.117, 0.076, 0.003],
        e,
        out,
    )
    # white hair crossing the ear from its inner edge
    for a, b, c, r in (
        ((0.15, 1.2), (0.21, 1.33), (0.262, 1.43), 0.05),
        ((0.17, 1.17), (0.25, 1.265), (0.325, 1.34), 0.05),
        ((0.2, 1.14), (0.28, 1.2), (0.355, 1.245), 0.046),
    ):
        s.fur([(a[0] * sx, a[1], 0.115), (b[0] * sx, b[1], 0.125), (c[0] * sx, c[1], 0.105)], r, [e[0]], 'tuft', 0.012, 0.5, out, 0.7)


s.both(face)
for x0, x1, y1, z1, r in ((0, 0, 0.79, -0.28, 0.11), (0.12, 0.16, 0.8, -0.23, 0.1), (-0.12, -0.16, 0.8, -0.23, 0.1)):
    s.fur([(x0, y1 + 0.17, -0.1), ((x0 + x1) / 2, y1 + 0.075, z1 + 0.06), (x1, y1, z1)], r, H, normal=(x0, 0.6, -1))

# ---- the swoosh -----------------------------------------------------------------------------------------------------
hair = dict(bones=H, tag='hair', k=0.022, flat=0.62)
s.fur([(0.0, 1.15, 0.24), (0.0, 1.17, 0.33), (0.005, 1.075, 0.372)], 0.07, waist=0.62, **hair)
s.fur([(0.045, 1.19, 0.24), (0.06, 1.18, 0.315), (0.085, 1.155, 0.33)], 0.055, waist=0.6, **hair)
s.fur([(-0.05, 1.19, 0.24), (-0.065, 1.19, 0.31), (-0.095, 1.16, 0.325)], 0.055, waist=0.6, **hair)
s.tube([(-0.005, 1.17, 0.24), (-0.045, 1.32, 0.25), (-0.025, 1.45, 0.22), (0.05, 1.55, 0.19), (0.17, 1.62, 0.17)], [0.1, 0.105, 0.085, 0.052, 0.002], H, 'hair', 0.022, 34, flat=0.62)
s.fur([(-0.07, 1.2, 0.22), (-0.15, 1.34, 0.2), (-0.13, 1.475, 0.17)], 0.075, waist=0.66, **hair)
s.fur([(0.07, 1.2, 0.21), (0.125, 1.32, 0.2), (0.205, 1.4, 0.17)], 0.07, waist=0.66, **hair)
s.fur([(0.0, 1.22, 0.12), (0.03, 1.36, 0.07), (0.1, 1.45, 0.02)], 0.09, waist=0.62, **hair)

# ---- bib ------------------------------------------------------------------------------------------------------------
for x0, x1, y0, y1, z1, r in (
    (0, 0, 0.66, 0.4, 0.285, 0.085),
    (0.05, 0.065, 0.66, 0.45, 0.28, 0.075),
    (-0.05, -0.065, 0.66, 0.45, 0.28, 0.075),
    (0.095, 0.135, 0.68, 0.51, 0.25, 0.07),
    (-0.095, -0.135, 0.68, 0.51, 0.25, 0.07),
    (0.12, 0.19, 0.72, 0.59, 0.2, 0.065),
    (-0.12, -0.19, 0.72, 0.59, 0.2, 0.065),
):
    s.fur([(x0, y0 + 0.02, 0.2), ((x0 + x1) / 2, (y0 + y1) / 2, z1 - 0.005), (x1, y1, z1)], r, ['chest'], 'bib', 0.022, 0.62, waist=0.72)
s.ball((0, 0.68, 0.16), (0.135, 0.1, 0.115), ['neck'], 'bib', 0.03)

# ---- tail -----------------------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5']
TAIL = [(0, 0.53, -0.18), (0.1, 0.6, -0.39), (0.25, 0.79, -0.5), (0.365, 1.02, -0.46), (0.415, 1.26, -0.36), (0.33, 1.6, -0.2)]
s.tube(TAIL, [0.06, 0.105, 0.17, 0.185, 0.135, 0.003], T, k=0.04, n=60)
P = np.array(TAIL)


def lock(i, off, way, r, length, bend=0.2):
    a = P[i] + np.array(off)
    d = np.array(way, dtype=float)
    d /= np.linalg.norm(d)
    u = np.array((0, 1, 0))
    s.fur([a, a + d * length * 0.55 + u * length * 0.04, a + d * length + u * length * bend], r, [T[min(i, 4)]], normal=np.array(off) + 1e-3, k=0.03, waist=0.8)


lock(2, (0.06, -0.11, 0.0), (0.8, 0.2, -0.2), 0.1, 0.27)
lock(2, (-0.02, -0.02, -0.12), (0.35, 0.35, -0.8), 0.1, 0.27)
lock(3, (0.13, -0.05, 0.0), (0.55, 0.8, 0.1), 0.105, 0.3)
lock(3, (0.02, 0.0, -0.14), (0.15, 0.85, -0.35), 0.105, 0.3)
lock(3, (-0.13, 0.0, 0.0), (-0.35, 0.9, 0.15), 0.1, 0.28)
lock(3, (0.0, 0.0, 0.13), (0.0, 0.85, 0.5), 0.095, 0.27)
lock(4, (0.08, 0.0, -0.02), (0.45, 0.85, 0.0), 0.075, 0.2)

# =====================================================================================================================
ORANGE, ORANGE_LO, ORANGE_HI = srgb(0xE27620), srgb(0xB04A14), srgb(0xF59A45)
WHITE, WHITE_LO = srgb(0xE6ECFF), srgb(0xB0AACF)
BROWN, BROWN_LO = srgb(0x45262C), srgb(0x2C1822)
GOLD, GOLD_LO, GOLD_HI = srgb(0xF6CF55), srgb(0xE08A24), srgb(0xFFF0A8)
INK = srgb(0x2A1520)
EMBER = srgb(0x9A3413)

TOES = s.strokes(toes)
MOUTH = smile(s)
BROW = s.strokes(mirror([([(0.09, 1.102, 0.36), (0.14, 1.135, 0.33), (0.2, 1.15, 0.29), (0.248, 1.132, 0.24)], 0.0115)]))
STRANDS = s.strokes(
    [
        ([(0.0, 1.21, 0.34), (-0.03, 1.32, 0.32), (-0.005, 1.43, 0.28), (0.05, 1.52, 0.23)], 0.0065),
        ([(-0.06, 1.24, 0.31), (-0.09, 1.34, 0.28), (-0.08, 1.4, 0.26)], 0.0055),
        ([(0.05, 1.22, 0.32), (0.05, 1.3, 0.3), (0.075, 1.36, 0.26)], 0.0055),
    ]
)
HAIRS = s.strokes(
    mirror(
        [
            ([(0.29, 0.955, 0.16), (0.35, 0.95, 0.11)], 0.005),
            ([(0.27, 0.86, 0.18), (0.33, 0.838, 0.15)], 0.0045),
            ([(0.15, 0.5, 0.24), (0.16, 0.44, 0.24)], 0.0045),
            ([(0.2, 0.4, -0.02), (0.205, 0.46, -0.01), (0.19, 0.52, -0.02)], 0.005),
        ]
    )
)
# flame marks on the hips
MARKS = s.strokes(
    mirror(
        [
            ([(0.2, 0.36, -0.09), (0.215, 0.43, -0.1), (0.21, 0.51, -0.13)], 0.021),
            ([(0.2, 0.4, -0.17), (0.205, 0.47, -0.19), (0.18, 0.55, -0.2)], 0.015),
            ([(0.21, 0.4, -0.035), (0.21, 0.45, -0.045), (0.2, 0.5, -0.07)], 0.011),
        ]
    )
)
LEGS = [(sx * x, z) for sx in (1, -1) for x, z in ((0.145, 0.19), (0.17, -0.09))]


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.8, n[:, 1] * 0.8 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.05, 0.85, -n[:, 1]))
    white = mix(WHITE, WHITE_LO, lo * 0.55)
    out = mix(mix(ORANGE, ORANGE_HI, hi * 0.6), ORANGE_LO, lo * 0.75)
    head = smoothstep(0.72, 0.78, y) * (z > -0.32) * (near['fur'] < 0.05)
    # white muzzle and cheeks under a line that dips at the nose
    edge = np.interp(ax, [0, 0.03, 0.075, 0.15, 0.24, 0.34, 0.46], [0.83, 0.862, 0.9, 0.873, 0.862, 0.885, 0.885])
    edge = edge + 0.012 * np.abs((ax * 22) % 2 - 1) * smoothstep(0.16, 0.24, ax)
    back = np.interp(z, [-0.05, 0.05], [0, 1])
    out = mix(out, white, cover((y - edge) * 0.8) * col(head * back * (ax < 0.5)) * (1 - region('hair')))
    out = mix(out, white, col(smoothstep(0.1, 0.16, z) * smoothstep(0.16, 0.11, ax) * (y > 0.6) * (y < 0.86)))
    # tail: embers below, orange, gold with a jagged edge, white tip
    t, _ = s.along(p, TAIL)
    tail = col(smoothstep(-0.22, -0.3, z) * (near['fur'] < 0.03) * ((x > 0.08) | (y < 0.7)))
    turn = np.arctan2(x - 0.38, z + 0.38)
    jag = np.abs((turn * 4 / np.pi) % 2 - 1)
    fire = mix(out, EMBER, col(smoothstep(0.42, 0.12, t) * smoothstep(0.5, -0.6, n[:, 1])) * 0.55)
    fire = mix(fire, mix(GOLD, GOLD_LO, lo * 0.7), cover((1.08 + 0.13 * jag - y) * 0.6, 0.0016))
    fire = mix(fire, white, cover((1.3 + 0.13 * np.abs((turn * 3 / np.pi + 0.4) % 2 - 1) - y) * 0.6, 0.0016))
    out = mix(out, fire, tail)
    # stockings with a jagged top, white paws
    ang = np.zeros(len(p))
    for lx, lz in LEGS:
        m = (np.sign(x) == np.sign(lx)) & (np.abs(z - lz) < 0.15)
        ang[m] = np.abs((np.arctan2(x[m] - lx, z[m] - lz) * 5 / np.pi + 0.3) % 2 - 1)
    out = mix(out, mix(BROWN, BROWN_LO, lo * 0.6), cover((y - 0.215 - 0.065 * ang) * 0.6))
    out = mix(out, white, cover((y - 0.098 - 0.016 * ang) * 0.8))
    out = mix(out, GOLD_HI, cover(line_field(p, MARKS)) * (1 - tail))
    # ears
    out = mix(out, BROWN, col(smoothstep(1.56, 1.6, y - 0.12 * n[:, 2])) * 0.0)
    out = mix(out, mix(BROWN, srgb(0x6B3532), col(smoothstep(1.3, 1.6, y)) * 0.6), hollow() * cover(1.12 - y) * (1 - region('tuft')))
    out = mix(out, white, region('tuft'))
    out = mix(out, white, region('bib', 0.025))
    gold = mix(mix(GOLD, GOLD_HI, hi * 0.6), GOLD_LO, col(smoothstep(1.24, 1.08, y)) * 0.6)
    gold = mix(gold, GOLD_LO, lo * 0.6)
    gold = mix(gold, GOLD_LO * 0.9, cover(line_field(p, STRANDS)) * 0.85)
    out = mix(out, gold, region('hair'))
    out = mix(out, ORANGE_LO * 0.6, cover(line_field(p, HAIRS)) * 0.75 * (1 - region('bib')))
    out = mix(out, INK, cover(line_field(p, MOUTH)))
    out = mix(out, INK, cover(line_field(p, BROW)) * (1 - region('hair')))
    out = mix(out, INK, cover(line_field(p, TOES)) * 0.85)
    out = mix(out, INK * 0.6, region('nose'))
    seam = np.minimum(near['hair'], near['tuft'])
    line = np.where((seam < 0.01) & (y > 1.0), np.abs(seam - near['fur']) / 2 - 0.0022, 1)
    out = mix(out, EMBER * 0.6, cover(line) * 0.8)
    return s.finish(out, p, n, depth=0.4, tint=(0.85, 1.0, 0.9))


s.save(
    colour,
    {
        'eyes': s.eyes((0.158, 0.985, 0.4), (0.125, 0.135)),
        'look': {
            'aspect': 0.125 / 0.135,
            'inner': (-0.62, -0.2),
            'top': (0.06, 0.6),
            'outer': (0.66, 0.2),
            'bottom': (0.0, -0.66),
            'round': 0.6,
            'white': '#fff8ef',
            'iris': {'at': (0.0, -0.05), 'r': (0.47, 0.62), 'dark': '#7a1f0c', 'mid': '#f07a12', 'light': '#ffe04a'},
            'pupil': {'r': (0.19, 0.31), 'color': '#3a0d10'},
            'shine': (-0.15, 0.24, 0.155),
            'ink': '#1d1018',
            'lid': 0.2,
            'flick': (0.2, 0.12),
            'lashes': 2,
        },
    },
    focus=lambda c: (c[:, 1] > 0.74) & (c[:, 2] > 0.1) & (c[:, 1] < 1.2),
)
