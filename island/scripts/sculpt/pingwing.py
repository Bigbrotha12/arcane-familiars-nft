"""Pingwing, after echoBat_portrait.png: a navy bat pup with glowing rings in its ears, a cream ruff and one small fang."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Sheet, Studio, col, cover, line_field, mirror, mix, seam, smoothstep, spline, srgb  # noqa: E402

s = Studio('pingwing')
H = ['head']
toes = []

# ---- body: a round ball of fur ------------------------------------------------------------------------------------------
s.tube([(0, 0.32, -0.01), (0, 0.46, 0.0), (0, 0.6, 0.01), (0, 0.72, 0.02)], [0.17, 0.195, 0.175, 0.14], ['hips', 'spine', 'chest', 'neck'], k=0.05)


def limbs(sx, side):
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.105 * sx, 0.3, 0.03), (0.095, 0.115, 0.11), [h[0]], k=0.04)
    s.tube([(0.12 * sx, 0.25, 0.035), (0.135 * sx, 0.14, 0.045), (0.145 * sx, 0.07, 0.055)], [0.075, 0.052, 0.046], h, k=0.03)
    toes.extend(s.paw(0.15 * sx, 0.085, h[2], 0.054, long=1.2))
    for y, x1, y1 in ((0.52, 0.255, 0.43), (0.42, 0.25, 0.32), (0.34, 0.215, 0.235)):
        s.fur([(0.12 * sx, y + 0.02, 0.0), ((0.13 + x1) / 2 * sx + 0.01 * sx, (y + y1) / 2 + 0.01, 0.0), (x1 * sx, y1, -0.01)], 0.07, ['hips' if y < 0.45 else 'spine'], normal=(0.4 * sx, 0.1, 1), k=0.03, waist=0.7)


s.both(limbs)
for x, y, z, r in ((0.04, 0.44, -0.34, 0.05), (0.12, 0.42, -0.33, 0.05), (-0.04, 0.4, -0.33, 0.045), (0.08, 0.33, -0.36, 0.05)):
    s.fur([(0.0, 0.36, -0.13), ((x + 0.02) / 2, (0.38 + y) / 2, -0.24), (x, y, z)], r, ['tail1', 'tail2'], normal=(0.3, 1, 0.2), k=0.025, waist=0.85)

# ---- cream ruff -----------------------------------------------------------------------------------------------------------
s.ball((0, 0.6, 0.09), (0.165, 0.1, 0.125), ['chest'], 'bib', 0.03)
s.bib(0.62, 0.22, 0.225, ['chest'], r=0.078, spread=0.125, n=6)
s.bib(0.52, 0.17, 0.215, ['spine'], r=0.068, spread=0.095, n=5)

# ---- wings ------------------------------------------------------------------------------------------------------------------


def wing(sx, side):
    w = [f'wing{side}1', f'wing{side}2']
    at = np.array((0.13 * sx, 0.66, -0.05))
    u = np.array((sx, 0, -0.3)) / np.hypot(1, 0.3)
    v = np.array((0, 1.0, 0))
    wrist = (0.3, 0.2)
    ends = [(0.66, -0.01), (0.54, -0.17), (0.38, -0.24), (0.2, -0.235)]
    outline = [(0.0, 0.03), wrist]
    way = [np.array(e) for e in (*ends, (0.02, -0.17))]
    outline.append(tuple(way[0]))
    for a, b in zip(way[:-1], way[1:]):  # the hem hangs in arcs between the fingers
        mid = (a + b) / 2 + (np.array(wrist) - (a + b) / 2) * 0.24
        for t in np.linspace(0, 1, 9)[1:]:
            outline.append(tuple((1 - t) ** 2 * a + 2 * t * (1 - t) * mid + t * t * b))
    s.add(Sheet(at, u, v, outline, 0.0055, 0.0, tag='web', bones=w, k=0.006))

    def on(q, lift=0.0):
        return at + u * q[0] + v * q[1] + (0, 0, lift)

    s.tube([on((-0.03, 0.0)), on((0.15, 0.09)), on(wrist)], [0.045, 0.034, 0.027], w, k=0.015)
    s.tube([on(wrist), on((0.33, 0.25)), on((0.325, 0.31))], [0.022, 0.014, 0.002], [w[1]], k=0.008, n=12)
    for e in ends:
        mid = (np.array(wrist) + e) / 2 + np.array((0.045, 0.045)) * (0.12 if e[0] > 0.6 else 1 if e[0] > 0.3 else 0.4)
        s.tube([on(wrist), on(mid), on(np.array(e) * 1.02)], [0.02, 0.014, 0.003], [w[1]], k=0.006, n=20)


s.both(wing)

# ---- head -------------------------------------------------------------------------------------------------------------------
s.ball((0, 0.92, 0.035), (0.25, 0.212, 0.212), H)
s.ball((0, 0.84, 0.07), (0.235, 0.135, 0.17), H, k=0.05)
s.tube([(0, 0.95, 0.19), (0, 0.88, 0.235), (0, 0.85, 0.262)], [0.08, 0.055, 0.03], H, k=0.05)
s.ball((0, 0.82, 0.205), (0.1, 0.055, 0.06), H, k=0.045)
s.ball((0, 0.858, 0.287), (0.025, 0.019, 0.016), H, 'nose', 0.003)
s.tube([(0, 0.77, 0.12), (0, 0.765, 0.205)], [0.068, 0.042], ['jaw'], k=0.025, n=6)
RINGS = []


def face(sx, side):
    n = (0.35 * sx, 0.1, 1)
    for a, b, c, r in (
        ((0.15, 0.89, 0.06), (0.235, 0.86, 0.035), (0.31, 0.875, 0.0), 0.075),
        ((0.14, 0.84, 0.085), (0.225, 0.8, 0.06), (0.295, 0.785, 0.02), 0.075),
        ((0.12, 0.8, 0.1), (0.18, 0.745, 0.085), (0.23, 0.705, 0.05), 0.065),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, H, normal=n, k=0.022)
    e = [f'ear{side}1', f'ear{side}2']
    out = np.array((0.2 * sx, 0.0, 1.0))
    s.ear(
        [(0.13 * sx, 1.0, 0.01), (0.215 * sx, 1.11, 0.005), (0.3 * sx, 1.23, -0.005), (0.365 * sx, 1.33, -0.015), (0.43 * sx, 1.47, -0.035)],
        [0.09, 0.148, 0.135, 0.085, 0.003],
        [(0.16 * sx, 1.03, 0.065), (0.225 * sx, 1.12, 0.062), (0.3 * sx, 1.225, 0.048), (0.36 * sx, 1.32, 0.026), (0.41 * sx, 1.415, -0.002)],
        [0.055, 0.12, 0.108, 0.062, 0.002],
        e,
        out,
        0.27,
        0.34,
    )
    RINGS.append((0.245 * sx, 1.145))
    for a, b, c, r in (((0.11, 1.03), (0.15, 1.1), (0.175, 1.165), 0.036), ((0.14, 1.0), (0.2, 1.04), (0.25, 1.065), 0.036)):
        s.fur([(a[0] * sx, a[1], 0.07), (b[0] * sx, b[1], 0.078), (c[0] * sx, c[1], 0.07)], r, H, 'fur', 0.012, 0.5, out, 0.7)


s.both(face)
for x0, x1, x2, y1, y2, z, r in ((-0.02, -0.04, -0.01, 1.16, 1.24, 0.12, 0.048), (0.02, 0.035, 0.085, 1.165, 1.225, 0.11, 0.046), (-0.05, -0.085, -0.085, 1.13, 1.185, 0.11, 0.042), (0.0, 0.01, 0.05, 1.17, 1.22, 0.05, 0.05)):
    s.fur([(x0, 1.06, z), (x1, y1, z + 0.015), (x2, y2, z)], r, H, k=0.016, waist=0.68)

# =======================================================================================================================
NAVY, NAVY_LO, NAVY_HI = srgb(0x2F4668), srgb(0x182641), srgb(0x5B7DA6)
CREAM, CREAM_LO, CREAM_HI = srgb(0xFBEBC4), srgb(0xD3AD86), srgb(0xFFF8E2)
WEB, WEB_LO, WEB_HI = srgb(0x9FC0E4), srgb(0x5E82B8), srgb(0xCDE4F8)
TEAL, INK = srgb(0x3FF0D6), srgb(0x0B1224)

TOES = s.strokes(toes)
LIPS = s.strokes(
    [([(0, 0.843, 0.295), (0, 0.82, 0.28)], 0.0036)]
    + mirror([([(0, 0.82, 0.275), (0.035, 0.806, 0.265), (0.075, 0.814, 0.24), (0.095, 0.838, 0.22)], 0.0048)])
)
BROW = s.strokes(mirror([([(0.075, 1.022, 0.22), (0.12, 1.048, 0.2), (0.175, 1.035, 0.16)], 0.0072)]))
LOCKS = s.strokes(
    mirror([([(0.17, 0.96, 0.16), (0.195, 0.935, 0.14)], 0.0036), ([(0.155, 0.76, 0.13), (0.18, 0.74, 0.1)], 0.0036), ([(0.13, 0.36, 0.12), (0.15, 0.33, 0.11)], 0.0036)])
    + [([(0.0, 1.08, 0.17), (-0.005, 1.14, 0.155), (0.0, 1.19, 0.14)], 0.004), ([(0.04, 1.08, 0.16), (0.055, 1.13, 0.145)], 0.0036)]
)
RUFF = s.strokes([([(x, y, 0.25), (x * 1.15, y - 0.045, 0.25)], 0.0042) for x, y in ((0.0, 0.57), (0.07, 0.6), (-0.075, 0.6), (0.035, 0.5), (-0.04, 0.5), (0.12, 0.56), (-0.12, 0.56))])


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(NAVY, NAVY_HI, hi * 0.55), NAVY_LO, lo * 0.7)
    # ears: dark bowls holding rings of sound
    inside = hollow() * col((y > 0.95) & (ax > 0.1))
    bowl = mix(srgb(0x24507A), srgb(0x14233F), col(smoothstep(1.12, 1.4, y)))
    out = mix(out, bowl, inside)
    r = np.hypot(ax - RINGS[0][0], (y - RINGS[0][1]) * 0.95)
    ring = np.min(np.stack([np.abs(r - a) - w for a, w in ((0.024, 0.0075), (0.054, 0.0075), (0.086, 0.0068))]), 0)
    aura = np.exp(-np.maximum(ring, 0) / 0.012) * (r < 0.13)
    lit = cover(ring) * inside
    out = mix(out, TEAL, col(aura) * inside * 0.45)
    out = mix(out, mix(TEAL, srgb(0xE4FFFA), cover(ring + 0.0045)), lit)
    # wings
    web = mix(mix(WEB, WEB_HI, col(smoothstep(0.3, 0.75, ax)) * 0.7), WEB_LO, col(smoothstep(0.3, 0.14, ax) + 0.4 * smoothstep(0.62, 0.85, y)))
    out = mix(out, web, region('web', 0.006))
    # ruff
    out = mix(out, mix(mix(CREAM, CREAM_HI, hi), CREAM_LO, lo * 0.6), region('bib', 0.025))
    face = z > 0.1
    # paler cheeks and muzzle, still blue
    pale = np.exp(-((x / 0.09) ** 2 + ((y - 0.83) / 0.05) ** 2)) * face
    out = mix(out, srgb(0x6C8DB4), col(pale) * 0.5)
    blush = np.exp(-(((ax - 0.175) / 0.04) ** 2 + ((y - 0.83) / 0.028) ** 2)) * face
    out = mix(out, srgb(0xE58AB0), col(blush) * 0.4)
    # the open mouth, a tongue and one fang
    lip = np.interp(ax, [0, 0.035, 0.075], [0.817, 0.805, 0.812])
    gape = np.maximum(np.hypot(x / 0.056, (y - 0.807) / 0.056) - 1, (y - lip) / 0.045) * 0.045
    gape = np.where(z > 0.12, gape, 1)
    tongue = np.hypot(x / 0.038, (y - 0.756) / 0.026) - 1
    skin = region('fur')
    out = mix(out, INK, cover(gape - 0.004) * skin)
    out = mix(out, mix(srgb(0x7E1D38), srgb(0xF2788C), cover(tongue * 0.03)), cover(gape) * skin)
    fang = np.maximum(np.abs(x - 0.031) + (0.812 - y) * 0.36 - 0.012, y - 0.812)
    out = mix(out, srgb(0xFFFFFF), cover(np.where(z > 0.12, fang, 1)) * cover(gape - 0.001))
    for lines, tone in ((LIPS, INK), (BROW, INK), (LOCKS, NAVY_LO * 0.6), (TOES, INK)):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    out = mix(out, CREAM_LO * 0.85, cover(line_field(p, RUFF)) * region('bib', 0.025) * 0.8)
    out = mix(out, mix(srgb(0xF07F98), srgb(0xFFBCC6), hi), region('nose'))
    out = mix(out, srgb(0x4A3A44), cover(seam(near, 'bib', ('fur',), 0.0022)) * 0.6)
    glow = lit[:, 0] * 0.9 + (aura * inside[:, 0]) * 0.2
    return s.finish(out, p, n, glow, depth=0.4, tint=(1.0, 0.95, 0.75))


s.save(
    colour,
    {
        'eyes': s.eyes((0.122, 0.925, 0.235), (0.094, 0.104), 0.82),
        'look': {
            'aspect': 0.094 / 0.104,
            'inner': (-0.64, -0.08),
            'top': (0.02, 0.66),
            'outer': (0.68, 0.12),
            'bottom': (0.0, -0.68),
            'round': 0.86,
            'white': '#fffdf6',
            'iris': {'at': (-0.02, -0.02), 'r': (0.56, 0.67), 'dark': '#7a3606', 'mid': '#ee9a12', 'light': '#ffe06a'},
            'pupil': {'r': (0.27, 0.37), 'color': '#140a06'},
            'shine': (-0.17, 0.25, 0.18),
            'ink': '#080d1c',
            'lid': 0.14,
            'flick': (0.2, 0.14),
            'lashes': 2,
        },
    },
    cell=0.005,
    focus=lambda c: (c[:, 1] > 0.73) & (c[:, 2] > 0.08) & (c[:, 1] < 1.08),
)
