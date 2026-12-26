"""Duskpaw, after shadowCat.png in the colours of a late sunset: plum fur, a burning bib and socks, and a tail that glows."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import DRAFT, Studio, Tube, col, cover, line_field, mirror, mix, seam, smoothstep, spline, srgb  # noqa: E402

s = Studio('duskpaw')
H = ['head']
toes = []

# ---- body ---------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.5, -0.27), (0, 0.525, -0.1), (0, 0.54, 0.06), (0, 0.585, 0.15)], [0.142, 0.128, 0.142, 0.135], ['hips', 'spine', 'chest'])
s.ball((0, 0.53, 0.155), (0.13, 0.135, 0.115), ['chest'])
s.tube([(0, 0.6, 0.15), (0, 0.82, 0.18)], [0.12, 0.115], ['neck'], n=5)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.ball((0.09 * sx, 0.5, 0.175), (0.07, 0.115, 0.085), [f[0]])
    s.tube([(0.095 * sx, 0.48, 0.18), (0.1 * sx, 0.3, 0.205), (0.102 * sx, 0.18, 0.215), (0.104 * sx, 0.075, 0.225)], [0.074, 0.054, 0.047, 0.05], f, k=0.035)
    toes.extend(s.paw(0.104 * sx, 0.235, f[2], 0.06))
    s.fur([(0.1 * sx, 0.4, 0.17), (0.105 * sx, 0.355, 0.125), (0.108 * sx, 0.325, 0.085)], 0.04, [f[1]], normal=(1, 0, 0), k=0.02, waist=0.6)
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.105 * sx, 0.455, -0.255), (0.088, 0.148, 0.128), [h[0]])
    s.tube([(0.118 * sx, 0.39, -0.235), (0.126 * sx, 0.285, -0.225), (0.128 * sx, 0.195, -0.285), (0.128 * sx, 0.075, -0.24)], [0.088, 0.065, 0.045, 0.049], h, k=0.03)
    toes.extend(s.paw(0.128 * sx, -0.23, h[2], 0.06))
    s.fur([(0.125 * sx, 0.46, -0.29), (0.138 * sx, 0.385, -0.35), (0.14 * sx, 0.325, -0.4)], 0.075, [h[0]], normal=(1, 0, 0), k=0.026, waist=0.6)


s.both(limbs)
for x0, x1, y1, z1, r in ((0, 0.01, 0.665, -0.12, 0.085), (0.07, 0.12, 0.66, -0.04, 0.075), (-0.07, -0.12, 0.66, -0.04, 0.075), (0.02, 0.05, 0.755, -0.09, 0.07), (-0.03, -0.055, 0.75, -0.085, 0.07)):
    s.fur([(x0, y1 + 0.12, 0.06), ((x0 + x1) / 2, y1 + 0.055, z1 + 0.06), (x1, y1, z1)], r, ['neck', 'chest'][::-1], normal=(x0, 1, -0.8), k=0.026)

# ---- bib: a small sunset ---------------------------------------------------------------------------------------------------
for x0, x1, x2, y1, z1, r in (
    (0.05, 0.12, 0.15, 0.6, 0.23, 0.06),
    (0.045, 0.085, 0.112, 0.53, 0.285, 0.062),
    (0.03, 0.045, 0.06, 0.465, 0.31, 0.058),
    (0.05, 0.075, 0.098, 0.635, 0.3, 0.052),
    (0.02, 0.03, 0.042, 0.57, 0.335, 0.052),
):
    for sx in (1, -1):
        s.fur([(x0 * sx, 0.765, 0.2), (x1 * sx, (0.74 + y1) / 2, z1 - 0.004), (x2 * sx, y1 + 0.008 * sx, z1)], r, ['chest'], 'bib', 0.014, 0.62, waist=0.8, n=26)
s.fur([(0, 0.76, 0.21), (0, 0.59, 0.315), (0.004, 0.41, 0.32)], 0.062, ['chest'], 'bib', 0.014, 0.62, waist=0.8, n=26)
s.fur([(0, 0.76, 0.22), (0, 0.66, 0.335), (-0.004, 0.535, 0.348)], 0.056, ['chest'], 'bib', 0.014, 0.62, waist=0.8, n=26)
BIB = [q for q in s.parts if q.tag == 'bib']

# ---- tail --------------------------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5']
TAIL = [(0, 0.55, -0.34), (0.07, 0.53, -0.62), (0.2, 0.66, -0.83), (0.33, 0.92, -0.86), (0.385, 1.15, -0.75), (0.365, 1.25, -0.575), (0.315, 1.16, -0.45)]
s.tube(TAIL, [0.062, 0.05, 0.053, 0.06, 0.068, 0.07, 0.04], T, 'tail', 0.03, 72)
LINE, _ = spline(TAIL, [1] * 7, 61)
BRUSH = [*TAIL[:-1], (0.315, 1.165, -0.455), (0.285, 1.05, -0.4), (0.262, 1.0, -0.31)]


def tuft(at, way, off, r, length, bone):
    """A lock that leaves the tail at LINE[at]."""
    a, d, o = LINE[at], np.array(way, dtype=float), np.array(off, dtype=float)
    d, o = d / np.linalg.norm(d), o / np.linalg.norm(o)
    s.fur([a + o * 0.022, a + o * 0.05 + d * length * 0.5, a + o * 0.085 + d * length], r, [bone], 'tail', 0.02, 0.7, o, 0.7)


for at, off, r, length, bone in (
    (34, (1, 0, -0.5), 0.05, 0.13, 'tail4'),
    (38, (-0.4, 0, -1), 0.05, 0.13, 'tail4'),
    (43, (1, 0.6, -0.3), 0.054, 0.14, 'tail5'),
    (46, (-0.8, 0.8, -0.3), 0.054, 0.14, 'tail5'),
):
    tuft(at, LINE[min(at + 5, 60)] - LINE[at - 1], off, r, length, bone)
s.tube([LINE[50], LINE[55], LINE[60] + (-0.004, -0.01, 0.0), (0.285, 1.05, -0.4), (0.262, 1.0, -0.31)], [0.066, 0.078, 0.07, 0.036, 0.002], ['tail5'], 'tail', 0.03, 30, straight=True)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 0.985, 0.19), (0.308, 0.248, 0.25), H)
s.ball((0, 0.885, 0.245), (0.262, 0.145, 0.19), H, k=0.07)
s.tube([(0, 1.07, 0.375), (0, 0.97, 0.42), (0, 0.9, 0.435)], [0.085, 0.06, 0.042], H, k=0.06)
s.ball((0.04, 0.856, 0.425), (0.052, 0.042, 0.042), H, 'fur', 0.014)
s.ball((-0.04, 0.856, 0.425), (0.052, 0.042, 0.042), H, 'fur', 0.014)
s.tube([(0, 0.815, 0.28), (0, 0.808, 0.385)], [0.08, 0.044], ['jaw'], k=0.026, n=6)
s.ball((0, 0.893, 0.473), (0.029, 0.02, 0.017), H, 'nose', 0.003)


def face(sx, side):
    n = (0.3 * sx, 0.1, 1)
    for a, b, c, r in (
        ((0.2, 1.02, 0.16), (0.31, 0.995, 0.13), (0.415, 1.01, 0.08), 0.088),
        ((0.2, 0.945, 0.19), (0.315, 0.905, 0.165), (0.425, 0.885, 0.12), 0.092),
        ((0.18, 0.885, 0.21), (0.275, 0.815, 0.2), (0.355, 0.755, 0.165), 0.086),
        ((0.125, 0.845, 0.23), (0.185, 0.765, 0.235), (0.225, 0.695, 0.215), 0.072),
        ((0.2, 0.96, 0.06), (0.3, 0.9, 0.0), (0.365, 0.86, -0.055), 0.088),
        ((0.12, 0.9, -0.0), (0.16, 0.81, -0.05), (0.19, 0.735, -0.075), 0.085),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, H, normal=n, k=0.024)
    e = [f'ear{side}1', f'ear{side}2']
    out = np.array((0.2 * sx, 0.1, 1.0))
    s.tube([(0.175 * sx, 1.12, 0.16), (0.235 * sx, 1.265, 0.15), (0.3 * sx, 1.405, 0.13), (0.362 * sx, 1.525, 0.105), (0.415 * sx, 1.625, 0.08)], [0.125, 0.14, 0.108, 0.058, 0.003], e, k=0.025, flat=0.42, normal=out, straight=True)
    s.add(Tube([(0.185 * sx, 1.15, 0.232), (0.236 * sx, 1.27, 0.224), (0.297 * sx, 1.4, 0.195), (0.355 * sx, 1.51, 0.155), (0.385 * sx, 1.565, 0.13)], [0.085, 0.104, 0.074, 0.031, 0.002], n=24, flat=0.62, normal=out, straight=True, tag='ear', bones=None, k=0.008, carve=True))
    for a, b, c, r in (
        ((0.075, 1.13, 0.245), (0.125, 1.25, 0.262), (0.185, 1.375, 0.225), 0.042),
        ((0.095, 1.12, 0.262), (0.16, 1.215, 0.275), (0.232, 1.31, 0.245), 0.042),
        ((0.11, 1.105, 0.27), (0.185, 1.175, 0.28), (0.262, 1.245, 0.25), 0.04),
        ((0.285, 1.1, 0.2), (0.305, 1.18, 0.22), (0.292, 1.265, 0.22), 0.034),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, [e[0]], 'tuft', 0.014, 0.42, out, 0.72)


s.both(face)
for x0, x1, x2, y1, y2, z, r in ((-0.03, -0.065, -0.115, 1.285, 1.34, 0.2, 0.05), (0.0, 0.01, 0.045, 1.315, 1.425, 0.22, 0.058), (0.04, 0.085, 0.135, 1.275, 1.325, 0.19, 0.046)):
    s.fur([(x0, 1.18, z), (x1, y1, z + 0.015), (x2, y2, z - 0.005)], r, H, k=0.018, waist=0.68)

# =======================================================================================================================
FUR, FUR_LO, FUR_HI = srgb(0x6C4860), srgb(0x3F2841), srgb(0x9C7292)
CREAM, GOLD, SUN, ROSE = srgb(0xFFEBC6), srgb(0xFFCB5E), srgb(0xFF9136), srgb(0xE8506E)
INK = srgb(0x1C1026)

TOES = s.strokes(toes)
LIPS = s.strokes(
    [([(0, 0.88, 0.475), (0, 0.853, 0.46)], 0.0034)]
    + mirror([([(0, 0.853, 0.46), (0.03, 0.832, 0.45), (0.068, 0.836, 0.425), (0.092, 0.858, 0.395)], 0.005)])
)
BROW = s.strokes(mirror([([(0.075, 1.092, 0.4), (0.135, 1.13, 0.375), (0.205, 1.125, 0.32)], 0.0105)]))
FLAME = s.strokes(
    [([(0, 1.05, 0.42), (0.004, 1.115, 0.41), (0, 1.195, 0.35)], 0.021)]
    + mirror([([(0.026, 1.075, 0.41), (0.048, 1.12, 0.4), (0.056, 1.17, 0.36)], 0.0125)])
)
LOCKS = s.strokes(
    mirror(
        [
            ([(0.24, 1.0, 0.27), (0.285, 0.99, 0.22)], 0.0036),
            ([(0.235, 0.9, 0.31), (0.285, 0.885, 0.26)], 0.0036),
            ([(0.19, 0.46, -0.24), (0.195, 0.39, -0.22)], 0.0038),
        ]
    )
    + [([(0.0, 1.24, 0.27), (0.008, 1.32, 0.25)], 0.004)]
)
DOTS = s.to_surface(np.array([(sx * x, y, 0.45) for sx in (1, -1) for x, y in ((0.052, 0.868), (0.075, 0.876), (0.07, 0.856))]), 6)
FEET = [(sx * x, z) for sx in (1, -1) for x, z in ((0.104, 0.235), (0.128, -0.23))]


def paws(p):
    """The zigzag around each leg, and the distance to the pads under the foot."""
    zig, pad = np.zeros(len(p)), np.full(len(p), 1.0)
    for x, z in FEET:
        m = (np.sign(p[:, 0]) == np.sign(x)) & (np.abs(p[:, 2] - z) < 0.2) & (p[:, 1] < 0.4)
        q = p[m]
        u, v = q[:, 0] - x, q[:, 2] - z
        zig[m] = np.abs((np.arctan2(u, v + 0.01) * 4 / np.pi) % 2 - 1)
        d = (np.hypot(u / 0.031, (v - 0.008) / 0.026) - 1) * 0.026
        for a in (-1, 0, 1):
            d = np.minimum(d, np.hypot(u - a * 0.036, (v - 0.072 + 0.014 * a * a) * 0.85) - 0.0125)
        pad[m] = np.minimum(pad[m], d)
    return zig, pad


def sunset(t):
    """Cream, gold, orange, rose for t from 0 to 1."""
    out = mix(CREAM, GOLD, col(smoothstep(0.1, 0.4, t)))
    out = mix(out, SUN, col(smoothstep(0.4, 0.66, t)))
    return mix(out, ROSE, col(smoothstep(0.7, 0.95, t)))


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.15, 0.85, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(FUR, FUR_HI, hi * 0.62), FUR_LO, lo * 0.75)
    out = mix(out, FUR_LO, col(smoothstep(1.46, 1.6, y)) * 0.75)
    body = (y < 0.8) & (z < 0.2)
    out = mix(out, FUR_HI, col(body * smoothstep(0.6, 0.7, y)) * 0.35)
    # cheek locks run out into the evening
    ends = np.maximum(smoothstep(0.33, 0.42, ax), smoothstep(0.8, 0.7, y) * smoothstep(0.17, 0.225, ax)) * (y > 0.68) * (y < 1.06)
    out = mix(out, ROSE, col(ends) * 0.85)
    out = mix(out, SUN, col(smoothstep(0.395, 0.43, ax) * (y < 1.06) * (y > 0.68)) * 0.6)
    # muzzle and chin
    muzzle = np.hypot(ax / 0.108, (y - 0.845) / 0.06) - 1 - 0.09 * np.abs(np.sin(np.arctan2(ax, y - 0.845) * 5))
    muzzle = np.where((z > 0.3) & (y > 0.74), muzzle * 0.06, 1)
    light = mix(mix(CREAM, srgb(0xFFF8E8), hi * 0.6), srgb(0xE9A98F), lo * 0.6)
    out = mix(out, light, cover(muzzle, 0.004))
    blush = np.exp(-(((ax - 0.2) / 0.045) ** 2 + ((y - 0.862) / 0.027) ** 2)) * (z > 0.2)
    out = mix(out, ROSE, col(blush) * 0.3)
    # the bowls of the ears: a glow that rises out of them
    inside = hollow() * col(y > 1.12)
    t = np.clip((y - 1.16) / 0.36, 0, 1)
    bowl = mix(mix(GOLD, SUN, col(smoothstep(0.05, 0.4, t))), ROSE, col(smoothstep(0.4, 0.95, t)))
    out = mix(out, bowl, inside)
    out = mix(out, mix(CREAM, srgb(0xE7A98E), lo * 0.5 + col(smoothstep(1.22, 1.15, y)) * 0.3), region('tuft'))
    # brow and mark
    skin = region('fur')
    mark = line_field(p, FLAME)
    out = mix(out, mix(ROSE, GOLD, col(smoothstep(1.18, 1.06, y))), cover(mark) * skin)
    # socks
    zig, pad = paws(p)
    sock = y + 0.034 * zig
    out = mix(out, ROSE, cover(sock - 0.185, 0.003) * skin)
    out = mix(out, SUN, cover(sock - 0.128, 0.012) * skin)
    out = mix(out, GOLD, col(smoothstep(0.085, 0.03, y) * 0.6) * hi * skin)
    out = mix(out, srgb(0xC95A2C), lo * cover(sock - 0.128, 0.012) * 0.5)
    out = mix(out, srgb(0xB8405E), cover(pad) * col(n[:, 1] < -0.35) * col(y < 0.03))
    # bib
    _, along, off = s.strands(p, BIB)
    fan = np.clip((0.74 - y) / 0.36 + 0.3 * (ax / 0.16) ** 2, 0, 1)
    bib = sunset(np.clip(fan * 0.72 + 0.42 * along**2, 0, 1))
    bib = mix(bib, srgb(0xFFF6DC), cover(off - 0.0018) * col((along > 0.25) & (along < 0.85)) * 0.4)
    out = mix(out, mix(bib, srgb(0xC43A62), lo * 0.4), region('bib'))
    # tail
    t, ang = np.zeros(len(p)), np.zeros(len(p))
    back = z < -0.28
    if back.any():
        t[back], ang[back] = s.along(p[back], BRUSH)
    burn = t + 0.02 * np.abs((ang * 4 / np.pi) % 2 - 1)
    tail = mix(mix(FUR, FUR_HI, hi * 0.62), FUR_LO, lo * 0.75)
    tail = mix(tail, ROSE, col(smoothstep(0.49, 0.59, burn)))
    tail = mix(tail, SUN, col(smoothstep(0.62, 0.71, burn)))
    tail = mix(tail, GOLD, col(smoothstep(0.75, 0.85, burn)))
    tail = mix(tail, srgb(0xFFF2B8), col(smoothstep(0.86, 0.96, burn)) * 0.8)
    shine = region('tail', 0.03)
    out = mix(out, tail, shine)
    for lines, tone in ((LOCKS, FUR_LO), (TOES, srgb(0x8E3036)), (LIPS, INK)):
        out = mix(out, tone, cover(line_field(p, lines)) * (1 - region('bib')) * (1 - shine))
    out = mix(out, SUN, cover(line_field(p, BROW)) * skin)
    dots = np.min(np.linalg.norm(p[:, None] - DOTS[None], axis=2), 1) - 0.0045
    out = mix(out, srgb(0xB9705E), cover(dots))
    out = mix(out, mix(srgb(0xE2506A), srgb(0xFFA3A6), hi), region('nose'))
    for tag, others, tone, w in (('bib', ('fur',), FUR_LO, 0.0024), ('tuft', ('fur',), srgb(0x8E3850), 0.002), ('nose', ('fur',), INK, 0.0016)):
        out = mix(out, tone, cover(seam(near, tag, others, w)) * 0.75)
    glow = shine[:, 0] * smoothstep(0.58, 0.86, burn) * 0.75 + cover(mark)[:, 0] * 0.35 * skin[:, 0]
    return s.finish(out, p, n, glow, depth=0.45, tint=(0.85, 1.0, 0.7))


s.save(
    colour,
    {
        'eyes': s.eyes((0.146, 0.968, 0.4), (0.122, 0.128), 0.8),
        'look': {
            'aspect': 0.122 / 0.128,
            'inner': (-0.7, -0.2),
            'top': (0.0, 0.6),
            'outer': (0.72, 0.2),
            'bottom': (0.02, -0.68),
            'round': 0.72,
            'white': '#fff0c4',
            'iris': {'at': (0.0, -0.04), 'r': (0.62, 0.68), 'dark': '#b8490a', 'mid': '#ffab21', 'light': '#fff08a'},
            'pupil': {'r': (0.15, 0.5), 'color': '#1c0d14'},
            'shine': (-0.2, 0.26, 0.17),
            'ink': '#190d22',
            'lid': 0.15,
            'flick': (0.24, 0.18),
            'lashes': 2,
        },
    },
    cell=0.0055,
    size=1400 if DRAFT else 2048,
    focus=lambda c: (c[:, 1] > 0.78) & (c[:, 2] > 0.25) & (c[:, 1] < 1.2),
)
