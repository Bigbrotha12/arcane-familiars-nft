"""Mammoss, after the game's own design: a woolly mammoth calf under a blanket of moss, with snowdrops on its head."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Cut, Ell, Studio, Tube, col, cover, line_field, mirror, mix, seam, smoothstep, spots, srgb  # noqa: E402

s = Studio('mammoss')
H = ['head']
rng = np.random.default_rng(21)
LOCKS, TONES = [], []


def lock(pts, r, bones, tone, k=0.03, flat=0.62, waist=0.86, tag='fur', normal=None):
    """A heavy lock of wool, full to the middle and drawn to a point."""
    p = [np.array(q, dtype=float) for q in pts]
    if normal is None:
        m = p[len(p) // 2]
        normal = (m[0], 0.15, m[2] + 0.06)
    part = Tube(p, [r * 0.8, r, r * waist * 0.62, 0.003][-len(p) :] if len(p) == 4 else [r, r * waist, 0.003], n=18, flat=flat, normal=normal, tag=tag, bones=bones, k=k)
    s.add(part)
    LOCKS.append(part)
    TONES.append(tone)


# ---- body -------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.94, -0.32), (0, 0.98, -0.04), (0, 1.02, 0.2)], [0.53, 0.575, 0.53], ['hips', 'spine', 'chest'], k=0.1)
s.ball((0, 0.7, -0.04), (0.5, 0.3, 0.5), ['hips', 'spine', 'chest'], k=0.08)


def limbs(sx, side):
    for z, bones in ((0.28, [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']), (-0.4, [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw'])):
        s.tube([(0.33 * sx, 0.66, z), (0.34 * sx, 0.4, z), (0.345 * sx, 0.24, z + 0.01), (0.345 * sx, 0.19, z + 0.02)], [0.22, 0.19, 0.182, 0.185], bones, 'leg', k=0.05)
        s.ball((0.345 * sx, 0.075, z + 0.03), (0.215, 0.08, 0.225), [bones[2]], 'leg', 0.03)
        for a in (-0.72, 0.0, 0.72):
            d = np.array((np.sin(a), 0, np.cos(a)))
            s.ball(np.array((0.345 * sx, 0.062, z + 0.03)) + d * 0.18, (0.058, 0.05, 0.05), [bones[2]], 'nail', 0.004)
        for i in range(7):  # feathering round the ankle
            a = i * 2 * np.pi / 7 + 0.3
            d = np.array((np.sin(a), 0, np.cos(a)))
            c = np.array((0.343 * sx, 0, z))
            lock([c + d * 0.13 + (0, 0.42, 0), c + d * 0.19 + (0, 0.29, 0), c + d * 0.215 + (0, 0.15, 0)], 0.085, [bones[1]], 0.25 + 0.25 * (i % 2), normal=d)


s.both(limbs)

# the coat: three skirts of locks, each lapping the one below
C = np.array((0.0, 0.0, -0.06))
for y0, r0, y1, r1, y2, r2, count, size, shift in (
    (0.86, 0.45, 0.62, 0.585, 0.33, 0.6, 19, 0.115, 0.0),
    (1.04, 0.47, 0.82, 0.61, 0.53, 0.655, 18, 0.12, 0.5),
    (1.26, 0.42, 1.04, 0.595, 0.76, 0.66, 17, 0.115, 0.2),
):
    for i in range(count):
        a = (i + shift) * 2 * np.pi / count
        d = np.array((np.sin(a), 0, np.cos(a) * (1.38 if np.cos(a) < 0 else 1.2)))
        if y0 > 1.2 and np.cos(a) > 0.35:
            continue
        bone = 'chest' if np.cos(a) > 0.35 else 'spine' if np.cos(a) > -0.35 else 'hips'
        low = y2 + rng.uniform(-0.05, 0.05)
        sway = np.array((np.cos(a), 0, -np.sin(a))) * rng.uniform(-0.05, 0.05)
        lock([C + d * r0 + (0, y0, 0), C + d * r1 + (0, y1, 0), C + d * r2 + sway + (0, low, 0)], size * rng.uniform(0.92, 1.1), [bone], rng.uniform(0, 1), normal=d + (0, 0.12, 0))

# ---- moss: a lumpy blanket with a ragged hem ----------------------------------------------------------------------------
WAVES = rng.normal(size=(6, 3)) * 11


class Moss(Ell):
    def dist(self, p):
        lumps = np.sum([np.sin(p @ w + i * 2.1) for i, w in enumerate(WAVES)], 0) / 6
        return super().dist(p) + 0.034 * lumps


s.add(Cut(Moss((0, 1.0, -0.22), (0.64, 0.635, 0.6)), [((0, 1.2, 0), (0, -1, 0)), ((0, 1.3, 0.06), (0, 0.25, 1))], soft=0.07, tag='moss', bones=['hips', 'spine'], k=0.02))
for i in range(17):
    a = np.radians(78 + i * 204 / 16)
    d = np.array((np.sin(a), 0, np.cos(a)))
    c = np.array((0, 0, -0.2))
    drop = [0.3, 0.17, 0.24, 0.13][i % 4] + rng.uniform(-0.02, 0.02)
    lock([c + d * 0.5 + (0, 1.33, 0), c + d * 0.605 + (0, 1.2, 0), c + d * 0.65 + (0, 1.2 - drop, 0)], 0.085 + 0.02 * (i % 2), ['spine' if np.cos(a) > -0.4 else 'hips'], rng.uniform(0, 1), 0.02, 0.6, 0.95, 'moss', d + (0, 0.25, 0))

# ---- tail ---------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.95, -0.72), (0, 0.86, -0.86), (0, 0.72, -0.91)], [0.085, 0.06, 0.05], ['tail1', 'tail2', 'tail3'], k=0.04)
for x, z, r in ((0, -0.95, 0.06), (0.05, -0.91, 0.05), (-0.05, -0.91, 0.05)):
    lock([(x * 0.3, 0.76, -0.9), (x, 0.65, z - 0.01), (x * 0.8, 0.5, z + 0.02)], r, ['tail3'], 0.2, normal=(x, 0, -1))

# ---- head -------------------------------------------------------------------------------------------------------------------
s.ball((0, 1.12, 0.42), (0.545, 0.5, 0.475), H, k=0.08)
s.ball((0, 1.42, 0.33), (0.44, 0.32, 0.4), H, k=0.1)
s.ball((0, 1.01, 0.76), (0.285, 0.235, 0.21), H, k=0.09)
s.tube([(0, 0.86, 0.72), (0, 0.835, 0.87)], [0.15, 0.1], ['jaw'], k=0.04, n=6)
TRUNK = [(0, 1.06, 0.82), (0, 0.95, 1.0), (0, 0.8, 1.115), (0, 0.76, 1.235), (0, 0.87, 1.325), (0, 1.02, 1.3)]


FOLDS = 13


class Trunk(Tube):
    """Rings of soft folds."""

    def dist(self, p):
        t, _ = s.along(p, TRUNK, 48)
        return super().dist(p) + 0.008 * (0.5 + 0.5 * np.cos(t * 2 * np.pi * FOLDS)) ** 3 * smoothstep(0.12, 0.3, t)


s.add(Trunk(TRUNK, [0.2, 0.168, 0.135, 0.115, 0.1, 0.084], n=36, tag='fur', bones=['trunk1', 'trunk2', 'trunk3', 'trunk4'], k=0.05))
TRUNKS = s.parts[-1]
s.add(Tube([(0, 1.06, 1.293), (0, 1.15, 1.27)], [0.05, 0.06], n=4, tag='bore', bones=None, k=0.012, carve=True))
s.tube([(0, 1.06, 1.375), (0, 1.115, 1.368)], [0.032, 0.02], ['trunk4'], k=0.025, n=5)


def face(sx, side):
    s.ball((0.37 * sx, 0.99, 0.6), (0.2, 0.17, 0.19), H, k=0.07)
    s.tube([(0.19 * sx, 0.93, 0.84), (0.265 * sx, 0.835, 0.97), (0.335 * sx, 0.81, 1.09), (0.37 * sx, 0.87, 1.21), (0.36 * sx, 0.985, 1.28)], [0.066, 0.06, 0.05, 0.035, 0.004], H, 'tusk', 0.008, 30, straight=True)
    e = [f'ear{side}1', f'ear{side}2']
    out = np.array((0.35 * sx, 0.05, 1.0))
    s.tube([(0.47 * sx, 1.37, 0.4), (0.62 * sx, 1.41, 0.41), (0.735 * sx, 1.3, 0.4), (0.755 * sx, 1.16, 0.39)], [0.1, 0.16, 0.165, 0.1], e, k=0.04, flat=0.42, normal=out)
    s.add(Tube([(0.62 * sx, 1.37, 0.52), (0.71 * sx, 1.29, 0.505), (0.73 * sx, 1.2, 0.485)], [0.095, 0.115, 0.07], n=12, flat=0.5, normal=out, tag='ear', bones=None, k=0.014, carve=True))
    for a, b, c, r in (
        ((0.72, 1.41), (0.82, 1.41), (0.895, 1.375), 0.066),
        ((0.78, 1.3), (0.865, 1.25), (0.91, 1.17), 0.066),
        ((0.78, 1.18), (0.83, 1.09), (0.84, 0.99), 0.062),
        ((0.7, 1.11), (0.72, 1.02), (0.7, 0.94), 0.056),
    ):
        lock([(a[0] * sx, a[1], 0.395), (b[0] * sx, b[1], 0.39), (c[0] * sx, c[1], 0.365)], r, e, rng.uniform(0.2, 0.9), 0.018, 0.55, 0.85, normal=out)
    # beard and cheek wool framing the face
    for a, b, c, r, bone in (
        ((0.47, 1.12, 0.6), (0.575, 0.93, 0.62), (0.585, 0.68, 0.58), 0.115, 'head'),
        ((0.4, 0.98, 0.7), (0.485, 0.8, 0.74), (0.475, 0.54, 0.71), 0.105, 'head'),
        ((0.29, 0.88, 0.78), (0.345, 0.72, 0.83), (0.325, 0.49, 0.8), 0.092, 'head'),
        ((0.13, 0.83, 0.82), (0.16, 0.68, 0.865), (0.14, 0.47, 0.82), 0.085, 'jaw'),
    ):
        lock([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, [bone], rng.uniform(0.3, 1), 0.03, normal=(0.5 * sx, 0.1, 1))
    # wool swept back from the temples
    for a, b, c, r in (((0.33, 1.55, 0.4), (0.45, 1.64, 0.3), (0.6, 1.72, 0.14), 0.085), ((0.42, 1.44, 0.48), (0.52, 1.51, 0.4), (0.66, 1.57, 0.25), 0.07)):
        lock([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, H, 0.7, 0.03, normal=(0.7 * sx, 0.7, 0.3))


s.both(face)
lock([(0, 0.82, 0.84), (0, 0.66, 0.895), (0, 0.44, 0.85)], 0.085, ['jaw'], 0.6, normal=(0, 0.1, 1))
# topknot, parted over the brow
for a, b, c, r, tone in (
    ((0.02, 1.66, 0.34), (0.05, 1.79, 0.5), (-0.02, 1.86, 0.72), 0.088, 1.0),
    ((0.1, 1.66, 0.35), (0.19, 1.77, 0.48), (0.24, 1.82, 0.68), 0.08, 0.5),
    ((-0.09, 1.66, 0.35), (-0.16, 1.78, 0.48), (-0.27, 1.83, 0.67), 0.082, 0.75),
    ((-0.12, 1.67, 0.28), (-0.27, 1.82, 0.33), (-0.46, 1.86, 0.4), 0.088, 0.35),
    ((0.14, 1.67, 0.28), (0.28, 1.81, 0.33), (0.45, 1.84, 0.38), 0.088, 0.85),
    ((0.15, 1.66, 0.17), (0.31, 1.79, 0.14), (0.49, 1.86, 0.06), 0.085, 0.3),
    ((-0.15, 1.66, 0.17), (-0.32, 1.79, 0.14), (-0.5, 1.87, 0.07), 0.085, 0.65),
    ((0.08, 1.66, 0.12), (0.14, 1.79, -0.02), (0.2, 1.86, -0.2), 0.085, 0.9),
    ((-0.08, 1.66, 0.12), (-0.13, 1.79, -0.02), (-0.18, 1.87, -0.21), 0.085, 0.45),
):
    lock([a, b, c], r, H, tone, 0.022, 0.72, 0.85, normal=(a[0] + 0.01, 1, 0.3))
s.add(Moss((0.02, 1.77, 0.21), (0.2, 0.1, 0.18), tag='moss', bones=H, k=0.012))

# ---- snowdrops ------------------------------------------------------------------------------------------------------------
BELLS = []


def snowdrop(root, bend, bell, size):
    root, bend, bell = (np.array(q, dtype=float) for q in (root, bend, bell))
    s.tube([root, root + (bend - root) * 0.55 + (0, 0.02, 0), bend, bell + (0, size * 0.55, 0)], [0.017, 0.015, 0.013, 0.011], H, 'stem', 0.004, 22)
    s.ball(bell + (0, size * 0.42, 0), (size * 0.24, size * 0.26, size * 0.24), H, 'stem', 0.006)
    s.ball(bell, (size * 0.25, size * 0.42, size * 0.25), H, 'inner', 0.004)
    for i in range(3):
        a = i * 2 * np.pi / 3 + 0.5
        d = np.array((np.sin(a), 0, np.cos(a)))
        s.leaf(bell + d * size * 0.13 + (0, size * 0.33, 0), d * 0.42 + (0, -1, 0), size * 1.05, size * 0.33, H, d + (0, 0.3, 0), curl=d * size * 0.2, tag='petal', flat=0.34, k=0.004)
    BELLS.append(bell)


snowdrop((0.03, 1.84, 0.2), (-0.03, 2.03, 0.24), (-0.115, 1.95, 0.29), 0.105)
snowdrop((0.07, 1.84, 0.2), (0.155, 1.985, 0.21), (0.235, 1.9, 0.26), 0.095)
for root, way, length in (((0.0, 1.83, 0.17), (-0.35, 1, -0.15), 0.17), ((0.08, 1.83, 0.16), (0.3, 1, -0.3), 0.16), ((0.04, 1.84, 0.24), (0.1, 1, 0.5), 0.12)):
    s.leaf(root, way, length, 0.024, H, (way[2], 0.1, 1), curl=np.array(way) * 0.02, tag='stem', flat=0.3)

# =======================================================================================================================
WOOL = [srgb(0x83502F), srgb(0xA06A40), srgb(0xC49262)]
WOOL_LO, TIP, SKIN, SKIN_LO = srgb(0x5C3522), srgb(0x4A2A1E), srgb(0xB07C52), srgb(0x6E422B)
MOSS, MOSS_LO, MOSS_HI = srgb(0x86A83C), srgb(0x46642A), srgb(0xC8DE62)
IVORY = srgb(0xFFF4DA)
INK = srgb(0x2A1510)
BROWS = s.strokes(mirror([([(0.17, 1.4, 0.82), (0.27, 1.44, 0.78), (0.38, 1.41, 0.72)], 0.0125)]))
SMILE = s.strokes(mirror([([(0.13, 0.86, 0.93), (0.21, 0.83, 0.88), (0.27, 0.85, 0.84), (0.315, 0.9, 0.81)], 0.008)]))
AT = []
while len(AT) < 34:  # tiny flowers scattered in the moss
    a, u = rng.uniform(np.radians(70), np.radians(290)), rng.uniform(0.25, 0.95)
    q = np.array((np.sin(a) * 0.62 * u, 1.62 - 0.36 * u * u, -0.2 + np.cos(a) * 0.55 * u))
    if all(np.linalg.norm(q - o) > 0.13 for o in AT):
        AT.append(q)
AT = s.to_surface(np.array(AT), 8)
SIZES = rng.uniform(0.012, 0.02, len(AT))
a, v = rng.uniform(np.radians(60), np.radians(300), 640), rng.uniform(1.08, 1.63, 640)
u = np.sqrt(np.maximum(1 - ((v - 1.0) / 0.635) ** 2, 0))
CLUMPS = s.to_surface(np.column_stack([np.sin(a) * 0.64 * u, v, -0.22 + np.cos(a) * 0.6 * u]), 8)
CLUMP = rng.uniform(0.014, 0.034, len(CLUMPS))


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    which, along, off = s.strands(p, LOCKS)
    tone = np.where(which >= 0, np.array(TONES)[which], 0.5)
    wool = mix(WOOL[0], WOOL[2], col(tone))
    # bare face and trunk: smooth, lighter, warm
    gap = s.tuft(p)
    woolly = smoothstep(0.03, 0.006, gap) * (which >= 0)
    plain = mix(SKIN, srgb(0xD2A274), hi * 0.6)
    under = col(smoothstep(0.35, 0.05, z) * (y < 1.45))
    out = mix(mix(plain, WOOL[0], under), wool, col(woolly))
    lit = col(woolly)
    # two or three drawn hairs on every lock
    hair = np.minimum(np.abs(off - 0.03 - 0.012 * along) - 0.0035 * smoothstep(0.98, 0.7, along), off - 0.003)
    hair = np.where((along > 0.42) & (along < 0.95), hair, 1)
    out = mix(out, WOOL_LO, cover(hair) * lit * 0.34)
    out = mix(out, srgb(0xE0B47C), hi * 0.3)
    out = mix(out, WOOL_LO, lo * 0.6)
    out = mix(out, TIP, lit * col(smoothstep(0.62, 1.0, along)) * 0.75 * col(y < 1.5))
    out = mix(out, srgb(0xEBC48E), lit * col(smoothstep(0.55, 1.0, along)) * 0.6 * col(y >= 1.5))
    out = mix(out, mix(mix(srgb(0x7A4C30), srgb(0x9C6841), hi), TIP, lo * 0.6), region('leg', 0.02) * (1 - lit))
    # trunk folds
    t, _ = s.along(p, TRUNK, 48)
    fold = np.abs((t * FOLDS + 0.5) % 1 - 0.5) / FOLDS * 0.75 - 0.0035
    on = col((TRUNKS.dist(p) < 0.02) * smoothstep(0.12, 0.3, t))
    out = mix(out, SKIN_LO, cover(fold) * on * 0.7)
    out = mix(out, INK, cover(near['bore'] - 0.005) * col((z > 1.2) & (y > 0.95)) * 0.85)
    inner = hollow() * col(ax > 0.5)
    out = mix(out, mix(srgb(0xF0B79A), srgb(0xC07A62), col(smoothstep(0.76, 0.6, ax))), inner)
    # moss
    moss = mix(mix(MOSS, MOSS_HI, hi * 0.45), MOSS_LO, lo * 0.7)
    for shift, tone, much in ((0.012, MOSS_LO, 0.55), (0.0, srgb(0x9CC04A), 0.8), (-0.009, srgb(0xD0E676), 0.6)):
        moss = mix(moss, tone, cover(spots(p + (0, shift, 0), CLUMPS, CLUMP * (1 if shift >= 0 else 0.6)), 0.004) * much)
    drip = col((which >= 0) * smoothstep(0.35, 1.0, along) * (y < 1.3))
    moss = mix(moss, srgb(0xB4D24E), drip * 0.55)
    g = region('moss', 0.02)
    out = mix(out, moss, g)
    d = spots(p, AT, SIZES)
    out = mix(out, srgb(0xFFFDF2), cover(d) * g)
    out = mix(out, srgb(0xFFD24A), cover(spots(p, AT, SIZES * 0.42)) * g)
    out = mix(out, mix(mix(srgb(0x6E9A3A), srgb(0xB4D86A), hi), srgb(0x3F6428), lo * 0.6), region('stem'))
    petal = mix(mix(srgb(0xF6FAFF), srgb(0xFFFFFF), hi), srgb(0xBFD0EE), lo * 0.5)
    out = mix(out, petal, region('petal'))
    out = mix(out, mix(srgb(0xE8F6DC), srgb(0x7FB24A), col(smoothstep(0.0, -0.03, np.min([y - b[1] for b in BELLS], 0)))), region('inner'))
    tusk = mix(mix(IVORY, srgb(0xFFFFFF), hi), srgb(0xD9B98C), np.maximum(lo * 0.7, col(smoothstep(0.98, 0.9, z)) * 0.6))
    out = mix(out, tusk, region('tusk'))
    out = mix(out, mix(srgb(0xF6E2BE), srgb(0xBE9A72), lo * 0.7), region('nail'))
    blush = np.exp(-(((ax - 0.395) / 0.075) ** 2 + ((y - 1.0) / 0.05) ** 2)) * (z > 0.6)
    out = mix(out, srgb(0xF5938A), col(blush) * 0.6)
    skin = region('fur')
    for lines in (BROWS, SMILE):
        out = mix(out, INK, cover(line_field(p, lines)) * skin * 0.9)
    for tag, others, tone in (
        ('tusk', ('fur',), INK),
        ('nail', ('leg',), INK),
        ('moss', ('fur',), srgb(0x2E3F1A)),
        ('petal', ('inner', 'stem', 'moss'), srgb(0x6C86B8)),
        ('stem', ('moss', 'petal'), srgb(0x2F4A1E)),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, 0.0032 if tag in ('tusk', 'moss') else 0.0024)) * 0.75)
    glow = region('petal')[:, 0] * 0.12
    return s.finish(out, p, n, glow, depth=0.45, tint=(0.85, 1.0, 1.05))


def tuft(p):
    """How far each point is from any lock."""
    best = np.full(len(p), 1.0, dtype=np.float32)
    for part in LOCKS:
        near = np.all((p > part.lo - 0.06) & (p < part.hi + 0.06), axis=1)
        if near.any():
            best[near] = np.minimum(best[near], part.dist(p[near]))
    return best


s.tuft = tuft

s.save(
    colour,
    {
        'eyes': s.eyes((0.275, 1.17, 0.85), (0.14, 0.155), 0.85),
        'look': {
            'aspect': 0.14 / 0.155,
            'inner': (-0.62, -0.06),
            'top': (0.0, 0.7),
            'outer': (0.66, 0.06),
            'bottom': (0.0, -0.7),
            'round': 0.96,
            'white': '#fff8ea',
            'iris': {'at': (-0.02, -0.01), 'r': (0.6, 0.7), 'dark': '#22100a', 'mid': '#5e2f16', 'light': '#c98a4c'},
            'pupil': {'r': (0.38, 0.48), 'color': '#110605'},
            'shine': (-0.18, 0.28, 0.2),
            'ink': '#22110b',
            'lid': 0.13,
            'flick': (0.18, 0.1),
            'lashes': 2,
        },
    },
    cell=0.0082,
    triangles=60000,
    focus=lambda c: (c[:, 1] > 0.82) & (c[:, 2] > 0.6),
)
