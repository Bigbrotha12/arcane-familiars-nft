"""Comet Pup, after whiteDog_portrait.png: white pup, golden mark and stars, star pendant, a comet for a tail."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pup import H, pup, smile  # noqa: E402
from studio import Ring, Studio, col, cover, line_field, mirror, mix, smoothstep, srgb, star_field  # noqa: E402

s = Studio('cometPup')
DY = 0.02
toes = pup(s, DY, 'fur')


def face(sx, side):
    n = (0.25 * sx, 0.1, 1)
    s.fur([(0.21 * sx, 1.02, 0.1), (0.335 * sx, 0.995, 0.065), (0.43 * sx, 1.02, 0.01)], 0.1, H, normal=n)
    s.fur([(0.2 * sx, 0.945, 0.125), (0.33 * sx, 0.9, 0.095), (0.44 * sx, 0.89, 0.035)], 0.1, H, normal=n)
    s.fur([(0.17 * sx, 0.875, 0.145), (0.275 * sx, 0.82, 0.13), (0.365 * sx, 0.785, 0.085)], 0.088, H, normal=n)
    s.fur([(0.18 * sx, 1.0, -0.02), (0.31 * sx, 0.965, -0.09), (0.385 * sx, 0.96, -0.155)], 0.11, H, normal=n)
    e = [f'ear{side}1', f'ear{side}2']
    out = (0.15 * sx, 0.1, 1)
    s.ear(
        [(0.175 * sx, 1.15, 0.05), (0.255 * sx, 1.34, 0.04), (0.325 * sx, 1.52, 0.02), (0.385 * sx, 1.715, -0.005)],
        [0.128, 0.146, 0.094, 0.003],
        [(0.195 * sx, 1.2, 0.125), (0.262 * sx, 1.345, 0.106), (0.322 * sx, 1.505, 0.068), (0.37 * sx, 1.645, 0.033)],
        [0.08, 0.104, 0.064, 0.003],
        e,
        out,
    )
    for a, b, c, r in (
        ((0.15, 1.22), (0.21, 1.34), (0.255, 1.44), 0.048),
        ((0.17, 1.19), (0.25, 1.28), (0.315, 1.35), 0.048),
        ((0.2, 1.16), (0.28, 1.215), (0.345, 1.26), 0.044),
    ):
        s.fur([(a[0] * sx, a[1], 0.115), (b[0] * sx, b[1], 0.125), (c[0] * sx, c[1], 0.105)], r, [e[0]], 'fur', 0.012, 0.5, out, 0.7)


s.both(face)
for x0, x1, y1, z1, r in ((0, 0, 0.8, -0.28, 0.11), (0.12, 0.16, 0.81, -0.23, 0.1), (-0.12, -0.16, 0.81, -0.23, 0.1)):
    s.fur([(x0, y1 + 0.17, -0.1), ((x0 + x1) / 2, y1 + 0.075, z1 + 0.06), (x1, y1, z1)], r, H, normal=(x0, 0.6, -1))

# ---- the quiff: silver, swept to one side -----------------------------------------------------------------------------
hair = dict(bones=H, tag='hair', k=0.02, flat=0.6)
s.tube([(0.0, 1.17, 0.26), (-0.055, 1.29, 0.27), (-0.045, 1.4, 0.24), (0.02, 1.475, 0.21), (0.12, 1.515, 0.19)], [0.075, 0.09, 0.075, 0.045, 0.002], H, 'hair', 0.02, 32, flat=0.6)
s.fur([(-0.05, 1.2, 0.24), (-0.13, 1.3, 0.22), (-0.13, 1.41, 0.19)], 0.065, waist=0.66, **hair)
s.fur([(0.05, 1.21, 0.23), (0.08, 1.31, 0.22), (0.15, 1.37, 0.19)], 0.062, waist=0.66, **hair)
s.fur([(0.0, 1.24, 0.13), (0.03, 1.36, 0.09), (0.09, 1.43, 0.04)], 0.08, waist=0.62, **hair)

# ---- chest ------------------------------------------------------------------------------------------------------------
for x0, x1, y0, y1, z1, r in (
    (0, 0, 0.62, 0.41, 0.285, 0.085),
    (0.05, 0.065, 0.62, 0.46, 0.28, 0.075),
    (-0.05, -0.065, 0.62, 0.46, 0.28, 0.075),
    (0.095, 0.135, 0.64, 0.52, 0.25, 0.07),
    (-0.095, -0.135, 0.64, 0.52, 0.25, 0.07),
):
    s.fur([(x0, y0 + 0.02, 0.2), ((x0 + x1) / 2, (y0 + y1) / 2, z1 - 0.005), (x1, y1, z1)], r, ['chest'], 'fur', 0.022, 0.62, waist=0.72)

# ---- scarf, with a point hanging in front, and the star ---------------------------------------------------------------
N = ['neck']
s.add(Ring((0, 0.765, 0.105), 0.168, 0.165, (0.036, 0.056), tilt=0.22, wave=0.005, waves=3, phase=0.4, tag='scarf', bones=N, k=0.006))
s.tube([(0, 0.76, 0.27), (0, 0.66, 0.292), (0, 0.55, 0.302)], [0.125, 0.075, 0.002], ['chest'], 'scarf', 0.014, 20, flat=0.3, normal=(0, 0.12, 1), straight=True)
STAR = np.array((0.0, 0.69, float(s.to_surface(np.array([[0, 0.69, 0.33]]), 6)[0, 2]) + 0.012))
for i in range(8):
    a = i * np.pi / 4
    r = (0.13, 0.078)[i % 2]
    way = np.array((np.sin(a), np.cos(a), 0))
    s.tube([STAR, STAR + way * r * 0.5, STAR + way * r], [0.027, 0.015, 0.001], ['chest'], 'star', 0.003, 12, flat=0.7, straight=True)

# ---- tail: a crescent of fur whose end burns blue -----------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5']
TAIL = [(0, 0.56, -0.18), (0.13, 0.63, -0.38), (0.31, 0.83, -0.48), (0.42, 1.08, -0.42), (0.42, 1.33, -0.28), (0.35, 1.5, -0.15)]
s.tube(TAIL, [0.06, 0.105, 0.155, 0.145, 0.085, 0.002], T, 'tail', k=0.04, n=60)
P = np.array(TAIL)


def lock(i, off, way, r, length, bend=0.2):
    a = P[i] + np.array(off)
    d = np.array(way, dtype=float)
    d /= np.linalg.norm(d)
    u = np.array((0, 1, 0))
    s.fur([a, a + d * length * 0.55 + u * length * 0.04, a + d * length + u * length * bend], r, [T[min(i, 4)]], 'tail', normal=np.array(off) + 1e-3, k=0.03, waist=0.8)


lock(1, (0.02, -0.06, -0.02), (0.6, -0.15, -0.6), 0.075, 0.24)
lock(2, (0.06, -0.09, 0.0), (0.85, 0.1, -0.2), 0.09, 0.27)
lock(2, (-0.02, -0.02, -0.1), (0.35, 0.3, -0.85), 0.09, 0.27)
lock(2, (0.08, 0.02, -0.07), (0.65, 0.6, -0.5), 0.085, 0.3)
lock(3, (0.09, -0.02, -0.02), (0.45, 0.85, -0.1), 0.08, 0.27)
lock(3, (0.0, 0.02, -0.09), (0.0, 0.9, -0.35), 0.08, 0.26)

# =====================================================================================================================
WHITE, WHITE_LO, WHITE_HI = srgb(0xDCE4FA), srgb(0x9CA0C8), srgb(0xF2F6FF)
SILVER, SILVER_LO = srgb(0xB9C3E2), srgb(0x868CB8)
EAR, EAR_LO = srgb(0xA49CB4), srgb(0x7B7394)
GOLD, GOLD_LO, GOLD_HI = srgb(0xE59A2C), srgb(0xA85C12), srgb(0xFFD98A)
TEAL, TEAL_LO, TEAL_HI = srgb(0x5CC4CC), srgb(0x2F8CA6), srgb(0xA6EEEA)
ICE, ICE_HI = srgb(0x5CD6F6), srgb(0xF0FFFF)
INK = srgb(0x23203C)

TOES = s.strokes(toes)
MOUTH = smile(s, DY)
BROW = s.strokes(mirror([([(0.085, 1.125, 0.36), (0.14, 1.152, 0.335), (0.2, 1.156, 0.29), (0.24, 1.132, 0.25)], 0.009)]))
MARK = s.strokes(
    [([(0, 1.052, 0.4), (0, 1.13, 0.37), (0, 1.17, 0.35)], 0.015)]
    + mirror(
        [
            ([(0.004, 1.085, 0.39), (0.03, 1.15, 0.36), (0.055, 1.215, 0.32), (0.062, 1.25, 0.3)], 0.0115),
            ([(0.018, 1.12, 0.38), (0.055, 1.155, 0.35), (0.105, 1.172, 0.33)], 0.0085),
        ]
    )
)
# gold leaves over the shoulders
LEAF = s.strokes(
    mirror(
        [
            ([(0.15, 0.75, 0.13), (0.185, 0.67, 0.15), (0.17, 0.58, 0.2), (0.135, 0.52, 0.25)], 0.021),
            ([(0.165, 0.73, 0.06), (0.195, 0.66, 0.07), (0.195, 0.58, 0.12)], 0.0115),
        ]
    )
)
STRANDS = s.strokes(
    [
        ([(0.0, 1.22, 0.35), (-0.04, 1.31, 0.34), (-0.015, 1.4, 0.3), (0.05, 1.46, 0.24)], 0.0055),
        ([(-0.07, 1.25, 0.31), (-0.095, 1.32, 0.29), (-0.09, 1.37, 0.27)], 0.005),
        ([(0.05, 1.24, 0.31), (0.065, 1.29, 0.3), (0.1, 1.34, 0.26)], 0.005),
    ]
)
HAIRS = s.strokes(
    mirror(
        [
            ([(0.29, 0.985, 0.16), (0.35, 0.975, 0.11)], 0.0045),
            ([(0.27, 0.885, 0.18), (0.33, 0.86, 0.15)], 0.0045),
            ([(0.2, 0.4, -0.02), (0.205, 0.46, -0.01), (0.19, 0.52, -0.02)], 0.005),
        ]
    )
    + [
        ([(0.33, 0.72, -0.52), (0.42, 0.8, -0.52), (0.47, 0.9, -0.5)], 0.006),
        ([(0.2, 0.8, -0.56), (0.28, 0.9, -0.58), (0.33, 1.0, -0.55)], 0.006),
    ]
)


def star(p, at, r, turn, points=5, waist=0.42):
    c = s.to_surface(np.array([at]), 6)[0]
    n = s.normal(c[None])[0]
    right = np.cross((0, 1, 0), n)
    right /= np.linalg.norm(right)
    return star_field(p, c, right, np.cross(n, right), r, waist, points, turn)


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    hi = col(smoothstep(0.1, 0.8, n[:, 1] * 0.8 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(WHITE, WHITE_HI, hi * 0.7), WHITE_LO, lo * 0.6)
    ink = np.zeros((len(p), 1))
    # tail: white into ice, glowing at the tip
    t, _ = s.along(p, TAIL)
    tail = region('tail', 0.03)[:, 0]
    burn = tail * smoothstep(0.6, 0.95, t)
    out = mix(out, ICE, col(burn))
    out = mix(out, ICE_HI, col(tail * smoothstep(0.88, 1.0, t)) * 0.7)
    out = mix(out, mix(EAR, EAR_LO, col(smoothstep(1.6, 1.3, y)) * 0.7), hollow() * cover(1.15 - y))
    silver = mix(mix(SILVER, WHITE_HI, hi * 0.55), SILVER_LO, col(smoothstep(1.26, 1.14, y)) * 0.55)
    out = mix(out, mix(silver, SILVER_LO, cover(line_field(p, STRANDS)) * 0.9), region('hair'))
    # gold: mark, shoulder leaves, stars on the flanks
    def gild(out, d, lit):
        out = mix(out, GOLD_LO, cover(d - 0.0028))
        return mix(out, mix(GOLD, GOLD_HI, lit), cover(d))

    cloth = np.maximum(region('scarf'), region('star'))
    bare = 1 - np.maximum(region('hair'), cloth)
    leaf = line_field(p, LEAF)
    keep = out
    out = gild(out, line_field(p, MARK), col(smoothstep(1.2, 1.06, y)) * 0.7)
    out = gild(out, leaf, cover(leaf + 0.008, 0.002) * 0.9)
    for sx in (1, -1):
        for at, r, turn in (((0.2 * sx, 0.605, -0.045), 0.088, 0.2), ((0.215 * sx, 0.47, -0.17), 0.062, -0.35), ((0.17 * sx, 0.64, -0.17), 0.034, 0.5)):
            d = star(p, at, r, turn * sx)
            out = gild(out, d, cover(d + r * 0.26, 0.003) * 0.9)
    out = mix(keep, out, bare)
    # scarf and star
    teal = mix(mix(TEAL, TEAL_HI, hi * 0.7), TEAL_LO, lo * 0.7)
    out = mix(out, teal, region('scarf'))
    core = np.exp(-(((p - STAR) / 0.045) ** 2).sum(1))
    gem = mix(srgb(0x8FE9FF), ICE_HI, col(np.clip(core * 1.3 + 0.25 * (n[:, 0] + n[:, 1] > 0.15), 0, 1)))
    out = mix(out, gem, region('star'))
    seam = np.minimum(near['scarf'], near['star'])
    line = np.where((seam < 0.01) & (z > -0.1), np.abs(near['scarf'] - np.minimum(near['fur'], near['star'])) / 2 - 0.0022, 1)
    line = np.where((near['star'] < 0.012), np.minimum(line, np.abs(near['star'] - np.minimum(near['fur'], near['scarf'])) / 2 - 0.0026), line)
    out = mix(out, srgb(0x22507A), cover(line) * 0.85)
    out = mix(out, WHITE_LO * 0.7, cover(line_field(p, HAIRS)) * 0.8 * bare)
    for lines, tone in ((MOUTH, INK), (BROW, srgb(0x5B5C86)), (TOES, srgb(0x4C4B74))):
        out = mix(out, tone, cover(line_field(p, lines)) * bare)
    out = mix(out, INK * 0.7, region('nose'))
    glow = np.maximum(burn ** 1.5 * 0.75, region('star')[:, 0] * (0.35 + 0.6 * np.clip(core, 0, 1)))
    return s.finish(out, p, n, glow, depth=0.36, tint=(1.0, 0.92, 0.7))


s.save(
    colour,
    {
        'eyes': s.eyes((0.158, 1.005, 0.4), (0.125, 0.128)),
        'look': {
            'aspect': 0.125 / 0.128,
            'inner': (-0.62, -0.18),
            'top': (0.05, 0.56),
            'outer': (0.68, 0.14),
            'bottom': (0.02, -0.64),
            'round': 0.6,
            'white': '#f7fbff',
            'iris': {'at': (0.02, -0.06), 'r': (0.48, 0.6), 'dark': '#0c2a3a', 'mid': '#12868c', 'light': '#7ff0de'},
            'pupil': {'r': (0.23, 0.31), 'color': '#0a1020'},
            'shine': (-0.15, 0.22, 0.15),
            'ink': '#1a1830',
            'lid': 0.19,
            'flick': (0.22, 0.08),
            'lashes': 2,
        },
    },
    focus=lambda c: (c[:, 1] > 0.6) & (c[:, 2] > 0.1) & (c[:, 1] < 1.25),
)
