"""Driftshell, after tideTurtle_portrait.png: a teal hatchling with great blue eyes under a carved brown shell."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Cut, Ell, Studio, cells, col, cover, line_field, mirror, mix, seam, smoothstep, srgb  # noqa: E402

s = Studio('driftshell')
H = ['head']
toes = []

# ---- body -------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.42, -0.42), (0, 0.44, -0.1), (0, 0.45, 0.14)], [0.23, 0.31, 0.21], ['hips', 'spine', 'chest'], k=0.05)
s.tube([(0, 0.54, 0.08), (0, 0.63, 0.23), (0, 0.74, 0.33)], [0.17, 0.15, 0.17], ['chest', 'neck'], k=0.05)
s.add(Cut(Ell((0, 0.42, -0.1), (0.37, 0.265, 0.45)), [((0, 0.42, 0), (0, 1, 0))], tag='belly', bones=['hips', 'spine', 'chest'], k=0.02))


def foot(x, z, way, bone, r):
    """A stout foot with three pale claws. `way` is the direction it points."""
    d = np.array((way[0], 0, way[1]), dtype=float)
    d /= np.linalg.norm(d)
    side = np.array((d[2], 0, -d[0]))
    c = np.array((x, r * 0.72, z))
    s.ball(c + d * r * 0.2, (r, r * 0.74, r), [bone], k=0.035)
    for a in (-1, 0, 1):
        q = c + side * a * r * 0.62 + d * r * (0.98 - 0.22 * abs(a))
        s.ball(q - (0, r * 0.14, 0), (r * 0.42, r * 0.5, r * 0.42), [bone], k=0.015)
        w = d + side * a * 0.35
        tip = q + w * r * 0.62
        s.tube([q + w * r * 0.12 - (0, r * 0.1, 0), q + w * r * 0.42 - (0, r * 0.14, 0), (tip[0], 0.014, tip[2])], [r * 0.25, r * 0.2, 0.003], [bone], 'claw', 0.004, 10, straight=True)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.22 * sx, 0.45, 0.13), (0.34 * sx, 0.35, 0.18), (0.42 * sx, 0.22, 0.22), (0.445 * sx, 0.11, 0.24)], [0.13, 0.12, 0.105, 0.1], f, k=0.04)
    foot(0.45 * sx, 0.25, (0.35 * sx, 1), f[2], 0.115)
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.tube([(0.2 * sx, 0.4, -0.28), (0.29 * sx, 0.26, -0.33), (0.33 * sx, 0.11, -0.31)], [0.14, 0.115, 0.095], h, k=0.04)
    foot(0.335 * sx, -0.29, (0.4 * sx, 1), h[2], 0.1)


s.both(limbs)
s.tube([(0, 0.4, -0.5), (0, 0.36, -0.66), (0, 0.38, -0.77)], [0.085, 0.045, 0.003], ['tail1', 'tail2'], k=0.03)

# ---- shell --------------------------------------------------------------------------------------------------------------
C = np.array((0, 0.52, -0.16), dtype=np.float32)
R = np.array((0.455, 0.47, 0.5), dtype=np.float32)
SCUTES = [(0, 0.62, 0.78), (0, 0.98, 0.2), (0, 0.9, -0.44), (0, 0.42, -0.9)]
for sx in (1, -1):
    SCUTES += [(0.6 * sx, 0.35, 0.72), (0.8 * sx, 0.58, 0.1), (0.72 * sx, 0.5, -0.48)]
SCUTES = np.array([np.array(q) / np.linalg.norm(q) for q in SCUTES], dtype=np.float32)
RIBS = 22


def scute(p):
    """Which plate of the dome, and how far in from its edge."""
    d = (p - C) / R
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-6
    which, far, edge = cells(d, SCUTES)
    return which, far, edge * 0.47


def rib(p):
    a = np.arctan2(p[:, 0] - C[0], p[:, 2] - C[2]) * RIBS / (2 * np.pi)
    return np.floor(a), (0.5 - np.abs(a % 1 - 0.5)) * 2 * np.pi / RIBS * 0.5


class Dome(Ell):
    """Plates that bulge a little and drop into grooves."""

    def dist(self, p):
        _, far, edge = scute(p)
        return super().dist(p) + 0.026 * (1 - smoothstep(0.0, 0.032, edge)) + 0.02 * smoothstep(0.1, 0.6, far)


class Skirt(Ell):
    def dist(self, p):
        return super().dist(p) + 0.02 * (1 - smoothstep(0.0, 0.03, rib(p)[1]))


B = ['spine']
s.add(Cut(Dome(C, R), [((0, 0.55, 0), (0, -1, 0))], tag='dome', bones=B, k=0.004))
s.add(Cut(Skirt(C - (0, 0.02, 0), (0.52, 0.27, 0.565)), [((0, 0.575, 0), (0, 1, 0)), ((0, 0.42, 0), (0, -1, 0.12))], soft=0.03, tag='skirt', bones=B, k=0.004))

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 0.86, 0.35), (0.275, 0.25, 0.245), H)
s.ball((0, 0.75, 0.4), (0.262, 0.155, 0.22), H, k=0.06)
s.tube([(0, 0.87, 0.5), (0, 0.79, 0.575), (0, 0.745, 0.595)], [0.1, 0.085, 0.065], H, k=0.07)
s.tube([(0, 0.665, 0.4), (0, 0.67, 0.52)], [0.11, 0.075], ['jaw'], k=0.035, n=6)


def face(sx, side):
    # heavy upper lids
    s.tube([(0.075 * sx, 0.985, 0.52), (0.165 * sx, 1.02, 0.48), (0.25 * sx, 0.955, 0.4)], [0.018, 0.026, 0.016], H, k=0.03, n=14)


s.both(face)

# =======================================================================================================================
TEAL, TEAL_LO, TEAL_HI = srgb(0x3CC6CC), srgb(0x147F9A), srgb(0x8FF0E6)
SPOT, SPOT_LO = srgb(0x16988F), srgb(0x0A5F6E)
BROWN, BROWN_LO, BROWN_HI = srgb(0x8E6247), srgb(0x523026), srgb(0xBC8C64)
CREAM, CREAM_LO, CREAM_HI = srgb(0xF1D6AC), srgb(0xB98A62), srgb(0xFFF2D6)
INK = srgb(0x0D2B3E)

MOUTH = s.strokes(
    mirror([([(0, 0.722, 0.66), (0.05, 0.718, 0.65), (0.11, 0.728, 0.6), (0.165, 0.757, 0.55), (0.185, 0.785, 0.52)], 0.0058)])
)
NOSE = s.strokes(mirror([([(0.026, 0.818, 0.65), (0.036, 0.808, 0.65)], 0.0065)]), even=True)
LIDS = s.strokes(mirror([([(0.095, 1.022, 0.53), (0.165, 1.043, 0.49), (0.235, 1.01, 0.42)], 0.0085)]))
rng = np.random.default_rng(7)


def scatter(at, spread, n):
    out = []
    while len(out) < n:
        q = rng.uniform(-1, 1, 3) * spread
        if all(np.linalg.norm(q - o) > 0.055 for o in out):
            out.append(q)
    return np.array(at) + np.array(out)


BLOTS = [(x, y, 0.55) for x, y in ((0.0, 0.985), (0.042, 1.035), (-0.042, 1.035), (0.0, 1.085), (0.075, 1.09), (-0.075, 1.09))]
BLOTS += [(x, 1.12, z) for x, z in ((0.05, 0.38), (-0.05, 0.38), (0.0, 0.3), (0.1, 0.31), (-0.1, 0.31), (0.15, 0.4), (-0.15, 0.4))]
SIZE = [0.026, 0.028, 0.028, 0.034, 0.03, 0.03] + [0.042] * 7
for sx in (1, -1):
    for (x, y, z), r in (
        ((0.44, 0.36, 0.22), 0.04), ((0.42, 0.33, 0.3), 0.035), ((0.5, 0.29, 0.24), 0.042), ((0.47, 0.25, 0.32), 0.036),
        ((0.53, 0.2, 0.22), 0.038), ((0.51, 0.17, 0.32), 0.03), ((0.4, 0.27, 0.35), 0.03), ((0.52, 0.29, 0.15), 0.036), ((0.54, 0.2, 0.14), 0.028),
        ((0.41, 0.27, -0.28), 0.04), ((0.42, 0.2, -0.22), 0.034), ((0.42, 0.2, -0.36), 0.036), ((0.37, 0.28, -0.2), 0.032), ((0.38, 0.13, -0.42), 0.028),
        ((0.29, 0.85, 0.3), 0.03), ((0.29, 0.79, 0.27), 0.035), ((0.28, 0.86, 0.22), 0.036), ((0.27, 0.75, 0.21), 0.028),
        ((0.06, 0.46, -0.62), 0.028),
    ):  # fmt: skip
        BLOTS.append((x * sx, y, z))
        SIZE.append(r)
BLOTS, SIZE = s.to_surface(np.array(BLOTS), 8), np.array(SIZE)
SHINE = s.strokes(mirror([([(0.36, 0.42, 0.25), (0.4, 0.39, 0.265)], 0.009)]))


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.05, 0.85, -n[:, 1]))
    out = mix(mix(TEAL, TEAL_HI, hi * 0.65), TEAL_LO, lo * 0.7)
    out = mix(out, TEAL_LO, col(smoothstep(0.2, 0.03, y)) * 0.4)
    # pale muzzle and throat
    pale = smoothstep(0.16, 0.05, np.hypot(x * 0.7, (y - 0.75) * 1.1)) * (z > 0.45)
    out = mix(out, srgb(0xA9F5EC), col(pale) * 0.6)
    which, far, edge = cells(p, BLOTS)
    d = np.maximum(far - SIZE[which], 0.006 - edge)
    d += 0.004 * np.sin(p @ (90, 70, 80))
    out = mix(out, SPOT_LO, cover(d - 0.004))
    out = mix(out, mix(SPOT, srgb(0x35B9A6), hi * 0.6), cover(d))
    out = mix(out, mix(CREAM, CREAM_LO, lo * 0.55), region('belly'))
    plates = np.abs((z * 7) % 1 - 0.5) / 7 - 0.004
    out = mix(out, CREAM_LO * 0.8, cover(np.where(near['belly'] < 0.01, plates, 1)) * region('belly') * 0.7)
    # the dome: every plate lit from its middle, with growth rings
    which, far, edge = scute(p)
    tone = np.array([0.9, 1.05, 0.95, 0.88, 1.0, 1.08, 0.92, 1.03, 0.94, 1.0])[which % 10]
    dome = mix(BROWN, BROWN_HI, col(smoothstep(0.45, 0.05, far)) * 0.55 + hi * 0.25) * col(tone)
    rings = np.abs((edge * 32) % 1 - 0.5) / 32
    dome = mix(dome, BROWN_LO, cover(np.where((edge > 0.03) & (edge < 0.125), rings - 0.0018, 1)) * 0.5)
    dome = mix(dome, BROWN_HI * 1.1, cover(np.abs(edge - 0.028) - 0.0035) * 0.75)
    dome = mix(dome, BROWN_LO * 0.55, cover(edge - 0.0085))
    out = mix(out, dome, region('dome'))
    # the skirt: cream slats, warmer towards the dome
    _, gap = rib(p)
    skirt = mix(mix(CREAM, CREAM_HI, hi * 0.8), CREAM_LO, np.maximum(lo * 0.7, col(smoothstep(0.49, 0.575, y)) * 0.55))
    skirt = mix(skirt, srgb(0x7C4E34), cover(gap - 0.0055))
    out = mix(out, skirt, region('skirt'))
    out = mix(out, mix(srgb(0xFFFAEE), srgb(0xC9BCA8), lo * 0.7), region('claw'))
    blush = np.exp(-(((ax - 0.215) / 0.045) ** 2 + ((y - 0.735) / 0.03) ** 2)) * (z > 0.35)
    out = mix(out, srgb(0xF59AA8), col(blush) * 0.4)
    skin = region('fur')
    for lines, tone in ((MOUTH, INK), (NOSE, INK), (LIDS, INK)):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    out = mix(out, srgb(0xE9FFFB), cover(line_field(p, SHINE)) * skin * 0.9)
    for tag, others, tone in (
        ('dome', ('skirt', 'fur'), srgb(0x3A1F18)),
        ('skirt', ('fur', 'belly'), srgb(0x5A3424)),
        ('claw', ('fur',), INK),
        ('belly', ('fur',), srgb(0x6B4A36)),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, 0.0026)) * 0.85)
    return s.finish(out, p, n, depth=0.42, tint=(1.0, 0.85, 0.75))


s.save(
    colour,
    {
        'eyes': s.eyes((0.16, 0.873, 0.57), (0.126, 0.14), 0.8),
        'look': {
            'aspect': 0.126 / 0.14,
            'inner': (-0.62, -0.1),
            'top': (0.02, 0.66),
            'outer': (0.68, 0.1),
            'bottom': (0.0, -0.7),
            'round': 0.88,
            'white': '#fbfeff',
            'iris': {'at': (-0.02, -0.03), 'r': (0.56, 0.67), 'dark': '#0b1c4c', 'mid': '#1b4c9c', 'light': '#67bdf2'},
            'pupil': {'r': (0.31, 0.42), 'color': '#060d22'},
            'shine': (-0.18, 0.26, 0.2),
            'ink': '#0b1d30',
            'lid': 0.15,
            'flick': (0.2, 0.12),
            'lashes': 2,
        },
    },
    cell=0.0055,
    focus=lambda c: (c[:, 1] > 0.67) & (c[:, 2] > 0.4),
)
