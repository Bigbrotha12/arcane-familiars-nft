"""Basaltusk, after magmaHound_portrait.png: a thickset hound with an underbite, wearing cracked stone lit by lava."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import ROOT, Cut, Ell, Sculpt, Studio, Tube, V, col, cover, line_field, mirror, mix, seam, smoothstep, srgb  # noqa: E402

s = Studio('basaltusk')
H = ['head']
toes = []

# ---- body -------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.7, -0.24), (0, 0.73, -0.04), (0, 0.77, 0.17)], [0.235, 0.255, 0.265], ['hips', 'spine', 'chest'], k=0.06)
s.ball((0, 0.72, 0.28), (0.205, 0.215, 0.16), ['chest'], k=0.06)
s.tube([(0, 0.86, 0.17), (0, 1.03, 0.22)], [0.225, 0.215], ['neck'], k=0.06, n=6)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.ball((0.2 * sx, 0.7, 0.24), (0.13, 0.2, 0.155), [f[0]], k=0.05)
    s.tube([(0.22 * sx, 0.64, 0.25), (0.235 * sx, 0.42, 0.28), (0.24 * sx, 0.24, 0.29), (0.24 * sx, 0.11, 0.3)], [0.125, 0.1, 0.092, 0.1], f, k=0.04)
    toes.extend(s.paw(0.24 * sx, 0.325, f[2], 0.108, long=1.2, toes=4))
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.2 * sx, 0.62, -0.2), (0.145, 0.215, 0.18), [h[0]], k=0.05)
    s.tube([(0.235 * sx, 0.52, -0.16), (0.255 * sx, 0.36, -0.16), (0.26 * sx, 0.22, -0.13), (0.26 * sx, 0.1, -0.07)], [0.13, 0.098, 0.085, 0.092], h, k=0.04)
    toes.extend(s.paw(0.26 * sx, -0.03, h[2], 0.1, long=1.2, toes=4))


s.both(limbs)
TIP = (0.075, 1.17, -0.43)
s.tube([(0, 0.76, -0.4), (0.015, 0.88, -0.49), (0.05, 1.02, -0.5), TIP], [0.06, 0.05, 0.043, 0.036], ['tail1', 'tail2', 'tail3'], k=0.04)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.18, 0.18), (0.265, 0.22, 0.225), H, k=0.05)
s.ball((0, 1.06, 0.24), (0.262, 0.155, 0.2), H, k=0.06)
s.tube([(0, 1.17, 0.34), (0, 1.11, 0.45)], [0.115, 0.1], H, k=0.04, n=6)
for x in (0.075, -0.075):  # heavy lips
    s.ball((x, 1.045, 0.47), (0.095, 0.078, 0.095), H, 'jowl', 0.03)
    s.ball((x * 1.7, 0.99, 0.44), (0.055, 0.075, 0.08), H, 'jowl', 0.03)
s.ball((0, 1.09, 0.48), (0.085, 0.055, 0.075), H, 'jowl', 0.03)
s.ball((0, 1.132, 0.553), (0.066, 0.043, 0.036), H, 'nose', 0.005)
s.tube([(0, 0.945, 0.3), (0, 0.95, 0.46)], [0.13, 0.1], ['jaw'], k=0.025, n=6)


def face(sx, side):
    # brows pulled down over the eyes
    s.tube([(0.045 * sx, 1.232, 0.4), (0.13 * sx, 1.278, 0.39), (0.225 * sx, 1.292, 0.3)], [0.028, 0.038, 0.024], H, k=0.022, n=14)
    s.tube([(0.1 * sx, 0.96, 0.5), (0.107 * sx, 1.005, 0.553), (0.112 * sx, 1.068, 0.568)], [0.024, 0.021, 0.003], ['jaw'], 'tusk', 0.004, 12, straight=True)
    e = [f'ear{side}1', f'ear{side}2']
    n = (0.75 * sx, 0.5, 0.45)
    s.tube(
        [(0.2 * sx, 1.325, 0.13), (0.29 * sx, 1.36, 0.15), (0.355 * sx, 1.305, 0.195), (0.375 * sx, 1.215, 0.235), (0.355 * sx, 1.12, 0.265)],
        [0.07, 0.088, 0.094, 0.062, 0.004],
        e,
        'flap',
        0.018,
        30,
        flat=0.4,
        normal=n,
    )


s.both(face)

# ---- stone ------------------------------------------------------------------------------------------------------------
rng = np.random.default_rng(11)
WAVES = rng.normal(size=(5, 3)) * (13, 13, 13)


class Rock(Ell):
    """An ellipsoid hammered into uneven faces."""

    def dist(self, p):
        bumps = np.sum([np.sin(p @ w + i * 1.7) for i, w in enumerate(WAVES)], 0) / 5
        return super().dist(p) + 0.013 * bumps


def slab(c, r, planes, bones, tag='rock', soft=0.022):
    s.add(Cut(Rock(c, r), planes, soft=soft, tag=tag, bones=bones, k=0.003))


# helmet, notched for the ears
slab((0, 1.19, 0.16), (0.292, 0.268, 0.268), [((0, 1.325, 0.36), (0, -1, 0.42)), ((0.195, 1.33, 0), (1, -0.35, 0)), ((-0.195, 1.33, 0), (-1, -0.35, 0)), ((0, 1.2, -0.02), (0, -1, -0.12))], H)


def armour(sx, side):
    # a plate over each shoulder, lapping the one on the haunches
    slab((0.09 * sx, 0.78, 0.09), (0.275, 0.29, 0.255), [((0.3 * sx, 0.6, 0.1), (0.25 * sx, -1, 0.1)), ((0, 0.8, 0.275), (0.25 * sx, -0.25, 1)), ((0, 0.8, -0.1), (0, 0, -1))], ['chest'])
    slab((0.06 * sx, 0.75, -0.2), (0.265, 0.262, 0.262), [((0.3 * sx, 0.655, -0.2), (0.15 * sx, -1, -0.15)), ((0, 0.8, -0.085), (0, 0, 1))], ['hips'])
    for bones, top, low, r in (
        ([f'fore{side}Lower'], (0.237 * sx, 0.415, 0.283), (0.24 * sx, 0.215, 0.294), 0.127),
        ([f'hind{side}Lower'], (0.255 * sx, 0.375, -0.16), (0.26 * sx, 0.215, -0.128), 0.12),
    ):
        a, b = np.array(top), np.array(low)
        d = (b - a) / np.linalg.norm(b - a)
        s.add(Cut(Tube([a, b], [r, r * 0.94], n=4), [(a, V(0, 1, -0.45)), (b, d), (a - (0, 0, 0.055), V(0, 0, -1))], soft=0.02, tag='rock', bones=bones, k=0.003))
        for t in (0.22, 0.78):
            m = a + (b - a) * t
            s.add(Cut(Tube([m - d * 0.1, m + d * 0.1], [r * 0.9, r * 0.9], n=3), [(m - d * 0.02, -d), (m + d * 0.02, d)], tag='strap', bones=bones, k=0.003))


s.both(armour)

# =======================================================================================================================
FUR, FUR_LO, FUR_HI = srgb(0x8F5230), srgb(0x522A1A), srgb(0xBC7C46)
DARK, DARK_LO = srgb(0x63392A), srgb(0x3A1F1A)
ROCK, ROCK_LO, ROCK_HI = srgb(0x62646F), srgb(0x33343F), srgb(0x969AA6)
LAVA, HOT, HALO = srgb(0xFFD816), srgb(0xFFF7A8), srgb(0xF5660A)
INK = srgb(0x1E1012)

TOES = s.strokes(toes)
MOUTH = s.strokes(
    [([(0, 1.1, 0.56), (0, 1.03, 0.575)], 0.0052)]
    + mirror([([(0, 1.028, 0.575), (0.045, 0.99, 0.565), (0.1, 0.96, 0.53), (0.155, 0.925, 0.48), (0.19, 0.925, 0.42)], 0.0068)])
)
FOLD = s.strokes(
    mirror(
        [
            ([(0.02, 1.215, 0.42), (0.028, 1.25, 0.41)], 0.0045),
            ([(0.065, 1.155, 0.46), (0.115, 1.115, 0.45)], 0.0042),
            ([(0.21, 1.11, 0.34), (0.235, 1.06, 0.31)], 0.0045),
            ([(0.09, 0.66, 0.42), (0.12, 0.6, 0.41)], 0.0045),
            ([(0.31, 0.6, -0.08), (0.325, 0.55, -0.06)], 0.0042),
        ]
    )
    + [([(0.0, 0.8, 0.44), (0.0, 0.72, 0.45), (0.0, 0.65, 0.44)], 0.0045)]
)


def crack(pts, w=0.0085):
    """A jagged run of lava."""
    out = [np.array(pts[0], dtype=float)]
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = np.array(a), np.array(b)
        for t in (0.33, 0.66, 1.0):
            jag = rng.normal(size=3) * 0.016 * (t < 1)
            out.append(a + (b - a) * t + jag)
    return ([tuple(q) for q in out], w)


CRACKS = s.strokes(
    [
        crack([(-0.17, 1.41, 0.24), (-0.07, 1.4, 0.34), (0.0, 1.372, 0.4), (0.07, 1.4, 0.34), (0.17, 1.41, 0.24)], 0.0125),
        crack([(0.0, 1.38, 0.38), (0.01, 1.46, 0.24), (-0.03, 1.46, 0.1)]),
        crack([(0.01, 1.46, 0.22), (0.1, 1.44, 0.16)], 0.0065),
        crack([(-0.02, 1.46, 0.12), (-0.09, 1.41, 0.04)], 0.0065),
    ]
    + [
        line
        for sx in (1, -1)
        for line in (
            crack([(0.12 * sx, 1.02, 0.25), (0.26 * sx, 0.95, 0.25), (0.34 * sx, 0.82, 0.22), (0.35 * sx, 0.68, 0.18)], 0.0115),
            crack([(0.34 * sx, 0.84, 0.2), (0.36 * sx, 0.82, 0.08), (0.34 * sx, 0.72, -0.03)]),
            crack([(0.36 * sx, 0.82, 0.09), (0.3 * sx, 0.96, 0.03)], 0.0065),
            crack([(0.12 * sx, 0.98, -0.13), (0.25 * sx, 0.92, -0.16), (0.31 * sx, 0.8, -0.16), (0.31 * sx, 0.7, -0.12)], 0.0105),
            crack([(0.3 * sx, 0.83, -0.17), (0.27 * sx, 0.82, -0.32), (0.18 * sx, 0.74, -0.42)]),
            crack([(0.27 * sx, 0.82, -0.31), (0.17 * sx, 0.93, -0.33)], 0.0065),
            crack([(0.3 * sx, 0.4, 0.36), (0.26 * sx, 0.34, 0.41), (0.29 * sx, 0.24, 0.4)], 0.006),
            crack([(0.33 * sx, 0.35, -0.06), (0.31 * sx, 0.27, -0.03)], 0.006),
        )
    ],
    4,
    even=True,
)
CHIPS = s.strokes(
    mirror(
        [
            ([(0.1, 1.42, 0.28), (0.125, 1.43, 0.24), (0.12, 1.44, 0.2)], 0.004),
            ([(0.28, 0.88, 0.25), (0.3, 0.83, 0.25)], 0.004),
            ([(0.27, 0.98, 0.1), (0.3, 0.93, 0.13), (0.29, 0.9, 0.15)], 0.004),
            ([(0.36, 0.72, 0.1), (0.36, 0.67, 0.08)], 0.004),
            ([(0.27, 0.88, -0.24), (0.29, 0.84, -0.26)], 0.004),
            ([(0.21, 0.36, 0.41), (0.22, 0.31, 0.41)], 0.0035),
        ]
    )
)


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(FUR, FUR_HI, hi * 0.55), FUR_LO, lo * 0.7)
    # tan chest and brow spots, dark feet
    chest = np.hypot(x / 0.15, (y - 0.7) / 0.2) + 0.05 * np.abs((np.arctan2(x, y - 0.7) * 6) % 2 - 1)
    out = mix(out, srgb(0xCB8A50), cover((chest - 1) * 0.12) * col((z > 0.2) * (n[:, 2] > 0) * smoothstep(0.92, 0.8, y)) * 0.8)
    out = mix(out, DARK, col(smoothstep(0.2, 0.09, y)) * 0.45)
    ears = region('flap', 0.02)
    out = mix(out, mix(mix(srgb(0x8A4A28), FUR_HI, hi * 0.4), DARK_LO, col(smoothstep(1.3, 1.06, y)) * 0.55), ears)
    out = mix(out, mix(mix(DARK, srgb(0x8C5A42), hi * 0.6), DARK_LO, lo * 0.6), region('jowl', 0.02))
    out = mix(out, mix(srgb(0x241A20), srgb(0x6A5A66), hi**2), region('nose'))
    out = mix(out, mix(srgb(0xFFF8E6), srgb(0xD2B48E), col(smoothstep(1.03, 0.97, y))), region('tusk'))
    out = mix(out, mix(srgb(0x4A2E26), srgb(0x2A1816), lo), region('strap'))
    # stone: planes of light, worn edges, and lava down in the cracks
    stone = region('rock')
    face = np.clip(n @ (0.2, 0.85, 0.45), -1, 1)
    rock = mix(ROCK_LO, ROCK, col(smoothstep(-0.6, 0.35, face)))
    rock = mix(rock, ROCK_HI, col(smoothstep(0.35, 0.95, face)) * 0.65)
    rock = rock * (1 + 0.06 * col(np.sin(p @ (31, 17, 23) + 2 * np.sin(p @ (-13, 29, 11))) * np.sin(p @ (9, -27, 33))))
    d = line_field(p, CRACKS)
    rock = mix(rock, HALO, col(np.exp(-np.maximum(d, 0) / 0.016)) * 0.6)
    rock = mix(rock, srgb(0x2A1512), cover(d - 0.004) * 0.9)
    rock = mix(rock, mix(LAVA, HOT, cover(d + 0.0055)), cover(d))
    rock = mix(rock, ROCK_LO * 0.7, cover(line_field(p, CHIPS)) * cover(0.01 - d))
    out = mix(out, rock, stone)
    skin = region('fur')
    soft = np.maximum(skin, region('jowl', 0.02))
    for lines, tone, where in ((MOUTH, INK, soft), (FOLD, FUR_LO * 0.7, soft), (TOES, INK, skin)):
        out = mix(out, tone, cover(line_field(p, lines)) * where)
    freckle = np.hypot(np.abs(ax - 0.095) - 0.017, np.abs(y - 1.05) - 0.012) - 0.0052
    out = mix(out, INK, cover(np.where(z > 0.4, freckle, 1)) * 0.7 * (1 - region('tusk')))
    for tag, others in (('rock', ('fur', 'strap', 'flap')), ('strap', ('fur',)), ('tusk', ('fur', 'jowl')), ('nose', ('jowl',)), ('flap', ('fur',))):
        out = mix(out, INK, cover(seam(near, tag, others, 0.0028)) * 0.85)
    glow = stone[:, 0] * (cover(d)[:, 0] * 0.95 + 0.3 * np.exp(-np.maximum(d, 0) / 0.012))
    return s.finish(out, p, n, glow, depth=0.42, tint=(0.8, 1.0, 1.1))


# ---- tail flame -------------------------------------------------------------------------------------------------------
flame = Sculpt('flame', f'{ROOT}/public/creatures/basaltusk.json')


def tongue(pts, radii, k=0.02):
    flame.add(Tube([np.array(q) + TIP for q in pts], radii, n=14, tag='fire', bones=None, k=k))


tongue([(0, -0.05, 0), (0.0, 0.02, 0), (0.01, 0.09, 0)], [0.042, 0.072, 0.068])
tongue([(0.01, 0.06, 0), (0.028, 0.14, 0), (0.0, 0.21, 0.01), (0.035, 0.31, 0)], [0.066, 0.054, 0.032, 0.002])
tongue([(-0.02, 0.03, 0.01), (-0.07, 0.09, 0.015), (-0.06, 0.15, 0.015), (-0.1, 0.225, 0.01)], [0.046, 0.034, 0.021, 0.002])
tongue([(0.03, 0.03, 0), (0.08, 0.1, 0), (0.075, 0.155, 0), (0.11, 0.235, 0)], [0.046, 0.033, 0.02, 0.002])
tongue([(0.0, 0.03, 0.03), (0.01, 0.09, 0.07), (0, 0.14, 0.065), (0.02, 0.2, 0.09)], [0.046, 0.032, 0.02, 0.002])
tongue([(0.0, 0.03, -0.03), (0.02, 0.09, -0.07), (0.02, 0.15, -0.065), (0, 0.215, -0.09)], [0.046, 0.032, 0.02, 0.002])

s.save(
    colour,
    {
        'eyes': s.eyes((0.128, 1.192, 0.43), (0.09, 0.08), 0.8),
        'look': {
            'aspect': 0.09 / 0.08,
            'inner': (-0.7, -0.22),
            'top': (0.12, 0.42),
            'outer': (0.72, 0.36),
            'bottom': (0.02, -0.62),
            'round': 0.7,
            'white': '#fffbe6',
            'iris': {'at': (0.0, 0.0), 'r': (0.45, 0.52), 'dark': '#6e7a08', 'mid': '#c9d414', 'light': '#f6ff7a'},
            'pupil': {'r': (0.17, 0.21), 'color': '#141004'},
            'shine': (-0.15, 0.16, 0.12),
            'ink': '#1a0d0c',
            'lid': 0.2,
            'flick': (0.08, 0.08),
        },
    },
    cell=0.0058,
    flame=(flame, TIP),
    focus=lambda c: (c[:, 1] > 0.93) & (c[:, 2] > 0.25),
)
