"""Glinthare, after frostHare_portrait.png: a snow hare with ice-blue ears, a collar of ice feathers and flakes on its cheeks."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Gem, Ring, Studio, col, cover, line_field, mirror, mix, seam, smoothstep, srgb  # noqa: E402

s = Studio('glinthare')
H = ['head']
toes = []

# ---- body: sitting ----------------------------------------------------------------------------------------------------
s.tube([(0, 0.29, -0.2), (0, 0.4, -0.13), (0, 0.55, -0.02), (0, 0.7, 0.07)], [0.2, 0.21, 0.18, 0.14], ['hips', 'spine', 'chest'])
s.ball((0, 0.27, -0.2), (0.205, 0.2, 0.2), ['hips'])
s.tube([(0, 0.68, 0.07), (0, 0.88, 0.13)], [0.135, 0.14], ['neck'], n=5)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.ball((0.095 * sx, 0.52, 0.13), (0.085, 0.13, 0.1), [f[0]])
    s.tube([(0.11 * sx, 0.5, 0.16), (0.13 * sx, 0.35, 0.22), (0.138 * sx, 0.2, 0.255), (0.14 * sx, 0.08, 0.265)], [0.08, 0.066, 0.056, 0.056], f, k=0.035)
    toes.extend(s.paw(0.14 * sx, 0.275, f[2], 0.067))
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.175 * sx, 0.28, -0.13), (0.105, 0.18, 0.185), [h[0]], k=0.035)
    s.tube([(0.205 * sx, 0.19, -0.06), (0.215 * sx, 0.09, -0.08)], [0.095, 0.064], [h[1]], k=0.04, n=8)
    s.tube([(0.215 * sx, 0.064, -0.08), (0.22 * sx, 0.062, 0.12)], [0.062, 0.066], [h[2]], k=0.03, n=8)
    toes.extend(s.paw(0.221 * sx, 0.145, h[2], 0.07))
    for y, z, x1, y1, z1 in ((0.36, -0.17, 0.3, 0.25, -0.26), (0.29, -0.2, 0.275, 0.16, -0.3)):
        s.fur([(0.2 * sx, y, z + 0.03), ((0.21 + x1) / 2 * sx, (y + y1) / 2 + 0.01, (z + z1) / 2), (x1 * sx, y1, z1)], 0.06, [h[0]], normal=(1 * sx, 0.2, 0.2), k=0.03, waist=0.7)


s.both(limbs)

# ---- tail: a snowball of locks ------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3']
C = np.array((0.13, 0.56, -0.46))
s.tube([(0.01, 0.38, -0.32), (0.07, 0.46, -0.4), C], [0.1, 0.14, 0.175], T, k=0.05)
rng = np.random.default_rng(3)
for i in range(22):
    v = 1 - 2 * (i + 0.5) / 22
    a = i * 2.39996
    d = np.array((np.sqrt(1 - v * v) * np.cos(a), v, np.sqrt(1 - v * v) * np.sin(a)))
    if d @ (-0.1, -0.6, 0.8) > 0.55:
        continue
    way = d * 0.75 + (0.28, 0.85, -0.2)
    way /= np.linalg.norm(way)
    a0, long = C + d * 0.07, 0.24 + 0.05 * rng.uniform(-1, 1)
    s.fur([a0, a0 + (d * 0.6 + way * 0.4) * long * 0.55, a0 + way * long], 0.098, T[1:], normal=np.cross(way, (0.3, 0.2, 1)), k=0.034, flat=0.75, waist=0.7)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.0, 0.13), (0.27, 0.236, 0.236), H)
s.ball((0, 0.915, 0.18), (0.252, 0.15, 0.19), H, k=0.07)
s.tube([(0, 1.07, 0.285), (0, 0.98, 0.335), (0, 0.94, 0.38)], [0.1, 0.075, 0.04], H, k=0.06)
s.ball((0, 0.905, 0.32), (0.115, 0.075, 0.075), H, k=0.05)
s.ball((0, 0.948, 0.407), (0.026, 0.0185, 0.016), H, 'nose', 0.003)
s.tube([(0, 0.845, 0.22), (0, 0.84, 0.31)], [0.08, 0.05], ['jaw'], k=0.03, n=6)
CHIPS = []


def chip(a, way, length, r, bone):
    d = np.array(way, dtype=float)
    d /= np.linalg.norm(d)
    a = np.array(a, dtype=float)
    s.add(Gem(a - d * length * 0.5, a + d * length, r, sides=4, tip=0.6, tag='ice', bones=[bone], k=0.003))


def face(sx, side):
    s.ball((0.045 * sx, 0.903, 0.365), (0.052, 0.042, 0.04), H, k=0.014)
    n = (0.35 * sx, 0.1, 1)
    for a, b, c, r in (
        ((0.17, 0.99, 0.12), (0.265, 0.96, 0.09), (0.345, 0.965, 0.045), 0.08),
        ((0.17, 0.93, 0.13), (0.26, 0.875, 0.1), (0.335, 0.845, 0.05), 0.085),
        ((0.15, 0.89, 0.155), (0.22, 0.825, 0.135), (0.275, 0.775, 0.1), 0.075),
        ((0.17, 1.0, 0.03), (0.26, 0.955, -0.03), (0.315, 0.93, -0.09), 0.085),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, H, normal=n, k=0.026)
    e = [f'ear{side}1', f'ear{side}2']
    out = np.array((0.14 * sx, 0.04, 1.0))
    s.ear(
        [(0.1 * sx, 1.15, 0.1), (0.17 * sx, 1.32, 0.085), (0.25 * sx, 1.5, 0.06), (0.305 * sx, 1.63, 0.035), (0.345 * sx, 1.775, 0.0)],
        [0.075, 0.116, 0.112, 0.074, 0.003],
        [(0.118 * sx, 1.21, 0.155), (0.177 * sx, 1.335, 0.148), (0.25 * sx, 1.495, 0.122), (0.3 * sx, 1.615, 0.09), (0.33 * sx, 1.71, 0.05)],
        [0.04, 0.085, 0.08, 0.048, 0.002],
        e,
        out,
    )
    for a, b, c, r in (((0.07, 1.17), (0.115, 1.27), (0.15, 1.35), 0.038), ((0.1, 1.16), (0.17, 1.235), (0.22, 1.29), 0.036)):
        s.fur([(a[0] * sx, a[1], 0.155), (b[0] * sx, b[1], 0.165), (c[0] * sx, c[1], 0.15)], r, [e[0]], 'fur', 0.012, 0.5, out, 0.7)
    # ice caught on the rims of the ears
    chip((0.355 * sx, 1.55, 0.06), (0.5 * sx, 1, 0.25), 0.075, 0.027, e[1])
    chip((0.372 * sx, 1.49, 0.065), (1 * sx, 0.35, 0.3), 0.05, 0.019, e[1])
    chip((0.2 * sx, 1.57, 0.085), (-0.6 * sx, 0.9, 0.3), 0.055, 0.021, e[1])
    chip((0.255 * sx, 1.26, 0.13), (0.9 * sx, 0.1, 0.4), 0.048, 0.02, e[0])


s.both(face)
for x0, x1, x2, y1, y2, z, r in ((-0.02, -0.045, -0.045, 1.275, 1.35, 0.2, 0.048), (0.015, 0.02, 0.045, 1.285, 1.375, 0.19, 0.05), (0.045, 0.075, 0.12, 1.26, 1.32, 0.18, 0.042)):
    s.fur([(x0, 1.17, z), (x1, y1, z + 0.02), (x2, y2, z + 0.01)], r, H, k=0.018, waist=0.68)

# ---- the collar: two rows of ice feathers -----------------------------------------------------------------------------------
N = np.array((0.0, 0.775, 0.105))
s.add(Ring(N, 0.152, 0.152, (0.026, 0.024), tilt=0.14, tag='band', bones=['neck'], k=0.004))
for row, (count, long, wide, drop, out, tag) in enumerate(((17, 0.15, 0.036, 0.02, 0.012, 'ice'), (17, 0.105, 0.033, 0.0, 0.03, 'frost'))):
    for i in range(count):
        a = (i + 0.5 * row) * 2 * np.pi / count
        d = np.array((np.sin(a), 0, np.cos(a)))
        root = N + d * (0.15 + out) + (0, -drop - 0.022 * d[2], 0)
        way = d * 0.62 + (0, -1, 0)
        s.leaf(root, way, long * (1 + 0.12 * d[2]), wide, ['neck'], normal=d + (0, 0.6, 0), curl=d * 0.02, tag=tag, flat=0.32, k=0.004)

# =======================================================================================================================
WHITE, WHITE_LO, WHITE_HI = srgb(0xE8F2FE), srgb(0x9FBBE2), srgb(0xFBFEFF)
ICE, ICE_LO, ICE_HI = srgb(0x8CC9F4), srgb(0x4A84CC), srgb(0xE2F7FF)
INK = srgb(0x16203C)

TOES = s.strokes(toes)
LIPS = s.strokes(
    [([(0, 0.935, 0.41), (0, 0.908, 0.4)], 0.0036)]
    + mirror([([(0, 0.908, 0.4), (0.04, 0.89, 0.39), (0.085, 0.897, 0.355), (0.108, 0.922, 0.33)], 0.0047)])
)
BROW = s.strokes(mirror([([(0.085, 1.158, 0.32), (0.135, 1.18, 0.295), (0.195, 1.165, 0.25)], 0.0062)]))
LOCKS = s.strokes(
    mirror(
        [
            ([(0.215, 1.02, 0.24), (0.235, 0.99, 0.21)], 0.0036),
            ([(0.09, 0.44, 0.24), (0.1, 0.38, 0.25)], 0.0036),
            ([(0.27, 0.35, -0.08), (0.28, 0.29, -0.06)], 0.004),
        ]
    )
    + [([(0.0, 1.19, 0.27), (0.0, 1.26, 0.24), (0.01, 1.31, 0.22)], 0.004), ([(0.0, 0.6, 0.24), (0.0, 0.54, 0.23)], 0.004)]
)
FLAKES = []
for sx in (1, -1):
    for x, y, r in ((0.2, 0.905, 0.026), (0.225, 0.965, 0.0125), (0.155, 0.872, 0.011)):
        c = s.to_surface(np.array([[x * sx, y, 0.34]]), 8)
        FLAKES.append((c[0], s.normal(c)[0], r))


def flake_field(p):
    """Six-armed snowflakes lying on the cheeks."""
    best = np.full(len(p), 1.0)
    for c, n, r in FLAKES:
        near = np.linalg.norm(p - c, axis=1) < r * 1.6
        right = np.cross((0, 1, 0), n)
        right /= np.linalg.norm(right)
        q = p[near] - c
        u, v = q @ right, q @ np.cross(n, right)
        a = np.arctan2(u, v)
        a = np.abs((a / (np.pi / 3) + 0.5) % 1 - 0.5) * np.pi / 3
        R = np.hypot(u, v)
        x, y = R * np.cos(a), R * np.sin(a)
        w = r * 0.085
        arm = np.where(x > r, np.hypot(x - r, y), y) - w
        t = np.clip(((x - r * 0.5) * 0.5 + y * 0.866) / (r * 0.38), 0, 1) * r * 0.38
        twig = np.hypot(x - r * 0.5 - t * 0.5, y - t * 0.866) - w * 0.85
        best[near] = np.minimum(best[near], np.minimum(arm, twig))
    return best


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.8, n[:, 1] * 0.8 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(WHITE, WHITE_HI, hi * 0.7), WHITE_LO, lo * 0.6)
    # a breath of blue on tail tips, ear tips and feet
    cold = np.maximum(smoothstep(1.52, 1.78, y), smoothstep(0.13, 0.3, np.linalg.norm(p - C, axis=1)) * (z < -0.3) * 0.75)
    out = mix(out, srgb(0xB4DAF8), col(cold) * 0.7)
    inside = hollow() * col(y > 1.12)
    bowl = mix(srgb(0x3F9FE6), srgb(0x9CDCFA), col(smoothstep(1.2, 1.62, y)))
    out = mix(out, bowl, inside)
    face = z > 0.2
    blush = np.exp(-(((ax - 0.185) / 0.045) ** 2 + ((y - 0.915) / 0.032) ** 2)) * face
    out = mix(out, srgb(0xFFC0D0), col(blush) * 0.4)
    out = mix(out, srgb(0x3F9BE4), cover(flake_field(p)))
    # collar
    facet = 0.5 + 0.5 * np.sin(n @ (6.0, 5.0, 4.0))
    ice = mix(mix(ICE, ICE_HI, hi * 0.6 + col(facet**3) * 0.35), ICE_LO, lo * 0.5)
    deep = mix(mix(srgb(0x7F9FE6), srgb(0xC4D6FA), hi * 0.6 + col(facet**3) * 0.25), srgb(0x4A5FB4), lo * 0.6)
    shard = (y > 1.1)[:, None]
    out = mix(out, np.where(shard, mix(ice, ICE_HI, 0.35), deep), region('ice'))
    out = mix(out, ice, region('frost'))
    out = mix(out, mix(srgb(0x6E8FDC), srgb(0xBCD3FA), hi), region('band'))
    skin = region('fur')
    for lines, tone in ((LIPS, INK), (BROW, INK), (LOCKS, srgb(0x7E9CC6)), (TOES, srgb(0x5F7CA8))):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    out = mix(out, mix(srgb(0xF08AA0), srgb(0xFFC2CC), hi), region('nose'))
    for tag, others in (('ice', ('fur', 'frost')), ('frost', ('band', 'ice')), ('band', ('fur',))):
        out = mix(out, srgb(0x2E4F9A), cover(seam(near, tag, others, 0.0018)) * 0.8)
    glow = (region('ice') * shard + region('frost'))[:, 0] * 0.18 + cover(flake_field(p))[:, 0] * 0.2
    return s.finish(out, p, n, glow, depth=0.36, tint=(1.0, 0.85, 0.6))


s.save(
    colour,
    {
        'eyes': s.eyes((0.14, 1.012, 0.36), (0.096, 0.112), 0.82),
        'look': {
            'aspect': 0.096 / 0.112,
            'inner': (-0.62, -0.08),
            'top': (0.02, 0.68),
            'outer': (0.68, 0.1),
            'bottom': (0.0, -0.7),
            'round': 0.88,
            'white': '#fbfeff',
            'iris': {'at': (-0.02, -0.03), 'r': (0.57, 0.68), 'dark': '#0c2466', 'mid': '#2467c8', 'light': '#8fdcff'},
            'pupil': {'r': (0.29, 0.4), 'color': '#060d2a'},
            'shine': (-0.17, 0.26, 0.19),
            'ink': '#101a34',
            'lid': 0.14,
            'flick': (0.22, 0.14),
            'lashes': 2,
        },
    },
    cell=0.0055,
    focus=lambda c: (c[:, 1] > 0.82) & (c[:, 2] > 0.2) & (c[:, 1] < 1.22),
)
