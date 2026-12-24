"""Hushowl, after glacierOwl_portrait.png: a drowsy navy owl, snow-breasted, with ice feathers on its shoulders and crystals in its brows."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Gem, Studio, col, cover, line_field, mirror, mix, seam, smoothstep, srgb  # noqa: E402

s = Studio('hushowl')
H = ['head']

# ---- body: an egg -------------------------------------------------------------------------------------------------------
s.tube([(0, 0.34, -0.02), (0, 0.48, 0.0), (0, 0.62, 0.0), (0, 0.76, 0.01)], [0.235, 0.285, 0.275, 0.235], ['hips', 'spine', 'chest', 'neck'], k=0.06)
s.ball((0, 0.45, 0.05), (0.27, 0.27, 0.25), ['spine'], k=0.06)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.125 * sx, 0.3, 0.1), (0.13 * sx, 0.17, 0.12), (0.132 * sx, 0.08, 0.13)], [0.115, 0.085, 0.066], f, 'down', k=0.03)
    for i, a in enumerate((-0.55, 0.0, 0.55)):  # feathered toes, then a talon each
        d = np.array((np.sin(a), 0, np.cos(a)))
        q = np.array((0.133 * sx, 0.045, 0.14))
        s.tube([q, q + d * 0.085 + (0, 0.008, 0)], [0.046, 0.04], [f[2]], 'down', 0.012, 6)
        s.tube([q + d * 0.115 + (0, 0.004, 0), q + d * 0.145, q + d * 0.178 - (0, 0.034, 0)], [0.022, 0.017, 0.003], [f[2]], 'talon', 0.004, 10, straight=True)
    for a in (-1.0, 0.0, 1.0):  # trousers
        s.fur([(0.125 * sx + a * 0.06, 0.25, 0.14 - 0.03 * a * a), (0.13 * sx + a * 0.075, 0.17, 0.185 - 0.04 * a * a), (0.13 * sx + a * 0.07, 0.1, 0.195 - 0.05 * a * a)], 0.062, [f[1]], 'down', k=0.016, waist=0.75)


s.both(limbs)
for x, y, z, r in ((0.0, 0.17, -0.5, 0.062), (0.075, 0.19, -0.47, 0.056), (-0.075, 0.19, -0.47, 0.056), (0.14, 0.23, -0.42, 0.05), (-0.14, 0.23, -0.42, 0.05)):
    a, b = np.array((x * 0.45, 0.38, -0.17)), np.array((x, y, z))
    s.tube([a, a + (b - a) * 0.45, a + (b - a) * 0.8, b], [r * 0.7, r, r * 0.85, 0.003], ['tail1', 'tail2', 'tail3'], 'wing', 0.008, 20, flat=0.32, normal=(0.15 * np.sign(x), 1, 0.6))

# ---- wings: folded, three rows of feathers -----------------------------------------------------------------------------------


def wing(sx, side):
    w = [f'wing{side}1', f'wing{side}2']
    face = np.array((sx, 0.22, 0.25))
    s.tube([(0.24 * sx, 0.74, 0.02), (0.325 * sx, 0.62, 0.0), (0.355 * sx, 0.47, -0.06), (0.32 * sx, 0.35, -0.12)], [0.11, 0.135, 0.12, 0.07], w, 'wing', 0.03, 24, flat=0.5, normal=face)
    # flight feathers, longest at the back
    for i, t in enumerate(np.linspace(0, 1, 7)):
        a = np.array(((0.335 - 0.02 * t) * sx, 0.5 + 0.02 * t, 0.06 - 0.2 * t))
        way = np.array((-0.05 * sx, -1, -0.32 - 0.42 * t))
        way /= np.linalg.norm(way)
        s.leaf(a + face * 0.045, way, 0.27 + 0.13 * t, 0.052, [w[1]], face, curl=(-0.03 * sx, 0, 0), tag='wing', flat=0.3, k=0.004)
    for row, (y, long, count, out) in enumerate(((0.6, 0.2, 6, 0.088), (0.71, 0.19, 5, 0.098))):
        for t in np.linspace(0, 1, count):
            a = np.array(((0.325 - 0.035 * row - 0.02 * t) * sx, y, 0.085 - 0.2 * t))
            way = np.array((0.06 * sx, -1, -0.22 - 0.3 * t))
            s.leaf(a + face * out, way, long, 0.05, [w[0]], face, curl=(-0.02 * sx, 0, 0), tag='cover', flat=0.32, k=0.004)
    # a mantle of ice over the shoulder
    c = np.array((0.27 * sx, 0.775, 0.0))
    for i, (a, up, long) in enumerate(((1.15, -0.95, 0.17), (0.65, -0.75, 0.2), (0.15, -0.6, 0.215), (-0.4, -0.6, 0.21), (-0.95, -0.75, 0.19), (0.9, -0.05, 0.16), (0.35, 0.08, 0.185), (-0.25, 0.05, 0.18), (-0.8, -0.1, 0.165))):
        d = np.array((np.cos(a) * sx, up, np.sin(a)))
        lift = 0.05 if i > 4 else 0.02
        s.leaf(c + (0.05 * np.cos(a) * sx, lift, 0.075 * np.sin(a)), d, long, 0.05, [w[0]], (np.cos(a) * sx * 0.6, 1, np.sin(a) * 0.6), curl=(0, -0.015, 0), tag='ice', flat=0.34, k=0.004)


s.both(wing)

# ---- head -------------------------------------------------------------------------------------------------------------------
s.ball((0, 0.965, 0.03), (0.335, 0.255, 0.265), H, k=0.05)
s.ball((0, 0.87, 0.05), (0.325, 0.165, 0.245), H, k=0.06)
s.ball((0.12, 0.92, 0.17), (0.145, 0.145, 0.105), H, k=0.05)
s.ball((-0.12, 0.92, 0.17), (0.145, 0.145, 0.105), H, k=0.05)
Z = s.front(0, 0.89)
s.tube([(0, 0.915, Z - 0.02), (0, 0.875, Z + 0.035), (0, 0.825, Z + 0.042), (0, 0.79, Z + 0.02)], [0.038, 0.042, 0.026, 0.004], H, 'beak', 0.006, 16)
s.tube([(0, 0.84, Z - 0.03), (0, 0.808, Z + 0.012)], [0.03, 0.013], ['jaw'], 'beak', 0.004, 6)


def face(sx, side):
    e = [f'ear{side}1', f'ear{side}2']
    n = (-0.12 * sx, 0.25, 1)
    # the great brows, sweeping up from the beak
    s.tube([(0.03 * sx, 1.0, 0.265), (0.12 * sx, 1.095, 0.245), (0.22 * sx, 1.17, 0.17), (0.31 * sx, 1.25, 0.09), (0.395 * sx, 1.385, 0.02)], [0.03, 0.055, 0.075, 0.066, 0.003], [H[0], e[0], e[1]], 'brow', 0.02, 34, flat=0.55, normal=n)
    s.fur([(0.2 * sx, 1.13, 0.13), (0.3 * sx, 1.175, 0.07), (0.41 * sx, 1.24, 0.02)], 0.07, [e[0]], 'brow', 0.018, 0.55, n, 0.75)
    s.fur([(0.17 * sx, 1.15, 0.12), (0.22 * sx, 1.25, 0.07), (0.275 * sx, 1.36, 0.03)], 0.06, [e[0]], 'brow', 0.018, 0.55, n, 0.75)
    for y0, z0, x1, y1, z1, wide in (
        ((0.075, 1.04), 0.285, 0.2, 1.135, 0.245, 0.034),
        ((0.12, 1.1), 0.285, 0.265, 1.225, 0.185, 0.038),
        ((0.17, 1.125), 0.25, 0.33, 1.24, 0.135, 0.04),
        ((0.21, 1.185), 0.215, 0.335, 1.345, 0.08, 0.04),
        ((0.25, 1.19), 0.18, 0.385, 1.295, 0.07, 0.04),
    ):
        a, b = np.array((y0[0] * sx, y0[1], z0)), np.array((x1 * sx, y1, z1))
        s.leaf(a, b - a, np.linalg.norm(b - a), wide, [e[0]], (0.25 * sx, 0.2, 1), tag='brow', flat=0.4, k=0.006)
    a = np.array((0.17 * sx, 1.17, 0.045))
    d = np.array((0.22 * sx, 1.0, -0.05))
    d /= np.linalg.norm(d)
    s.add(Gem(a - d * 0.05, a + d * 0.21, 0.058, sides=6, tip=0.42, turn=0.4, tag='gem', bones=H, k=0.003))
    b, d = a + (0.075 * sx, -0.01, -0.05), np.array((0.62 * sx, 0.9, -0.2))
    d /= np.linalg.norm(d)
    s.add(Gem(b - d * 0.04, b + d * 0.14, 0.038, sides=5, tip=0.42, tag='gem', bones=H, k=0.003))
    m = (0.6 * sx, 0.1, 1)
    for p0, p1, p2, r in (
        ((0.24, 0.94, 0.08), (0.325, 0.89, 0.05), (0.385, 0.84, 0.01), 0.08),
        ((0.22, 0.87, 0.1), (0.3, 0.81, 0.08), (0.345, 0.75, 0.04), 0.078),
        ((0.25, 0.95, -0.03), (0.325, 0.88, -0.08), (0.36, 0.8, -0.11), 0.08),
        ((0.16, 0.83, 0.15), (0.215, 0.765, 0.15), (0.25, 0.7, 0.12), 0.07),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (p0, p1, p2)], r, H, normal=m, k=0.022, waist=0.72)


s.both(face)

# =======================================================================================================================
NAVY, NAVY_LO, NAVY_HI = srgb(0x2F4A74), srgb(0x18264A), srgb(0x5F88B8)
SNOW, SNOW_LO, SNOW_HI = srgb(0xEFF5FD), srgb(0xA9BDE0), srgb(0xFFFFFF)
ICE, ICE_LO, ICE_HI = srgb(0x9FE3EE), srgb(0x4FA3C4), srgb(0xE6FFFC)
INK = srgb(0x0C142A)

rng = np.random.default_rng(5)
MARKS = []
for row in range(6):
    y = 0.6 - row * 0.062
    count = [4, 5, 6, 5, 4, 3][row]
    for i in range(count):
        x = (i - (count - 1) / 2) * 0.064
        MARKS.append(((x - 0.013, y + 0.012, 0.36), (x, y - 0.016, 0.36), (x + 0.013, y + 0.012, 0.36)))
MARKS = s.strokes([(list(m), 0.0085) for m in MARKS], 4, even=True)
LIDS = s.strokes(mirror([([(0.055, 0.985, 0.3), (0.12, 1.018, 0.3), (0.195, 1.0, 0.26)], 0.006)]))
FEATHERS = [q for q in s.parts if q.tag in ('wing', 'cover', 'ice', 'brow') and q.flat < 0.45]


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(NAVY, NAVY_HI, hi * 0.5), NAVY_LO, lo * 0.65)
    # overlapping rows of small feathers over the back
    v = y / 0.062
    row = np.floor(v)
    u = np.arctan2(x, z) * 0.28 / 0.075 + 0.5 * (row % 2)
    lap = np.hypot((u % 1 - 0.5) * 0.075, (v - row - 0.95) * 0.062) - 0.044
    lap2 = np.hypot(((u + 0.5) % 1 - 0.5) * 0.075, (v - row + 0.05) * 0.062) - 0.044
    edge = np.where(lap2 < 0, lap2, lap)
    plume = col(smoothstep(0.1, -0.12, z) * (y > 0.2) * (y < 1.12))
    out = mix(out, NAVY_HI, col(smoothstep(-0.018, -0.002, edge) * (edge < 0)) * plume * 0.4)
    out = mix(out, NAVY_LO * 0.8, cover(np.abs(edge) - 0.0016) * plume * 0.7)
    snow = mix(mix(SNOW, SNOW_HI, hi), SNOW_LO, lo * 0.65)
    # breast: snow with a feathered hem and small chevrons
    a = np.arctan2(x, y - 0.42)
    hem = 1 + 0.045 * np.abs(np.sin(a * 11))
    breast = (np.hypot(x / 0.215, (y - 0.43) / 0.275) - hem) * 0.24
    breast = np.where((z > 0.05) & (n[:, 2] > -0.1), breast, 1)
    out = mix(out, INK, cover(np.abs(breast) - 0.0035) * 0.6)
    out = mix(out, snow, cover(breast))
    out = mix(out, mix(srgb(0x6E8CC0), NAVY, col(smoothstep(0.35, 0.6, y))), cover(line_field(p, MARKS)) * cover(breast + 0.012))
    out = mix(out, snow, region('down', 0.02))
    # the face: two moons, with a dark peak running down to the beak
    moons = np.minimum(np.hypot((ax - 0.125) / 1.02, y - 0.905), np.hypot(ax * 0.8, y - 0.83) + 0.045) - 0.163
    peak = 0.012 + np.maximum(y - 0.93, 0) * 0.34 - ax
    face = np.maximum(moons, peak * (y > 0.9) - (y <= 0.9))
    face = np.where((z > 0.1) & (y > 0.7), face, 1)
    out = mix(out, NAVY_LO, cover(face - 0.007) * 0.8)
    disc = mix(snow, srgb(0xBFD0EC), col(smoothstep(0.1, 0.165, np.hypot(ax - 0.125, y - 0.905))) * 0.4)
    out = mix(out, disc, cover(face))
    _, along, shaft = s.strands(p, FEATHERS)
    brow = mix(mix(NAVY, NAVY_HI, hi * 0.75), NAVY_LO, col(smoothstep(1.2, 1.36, y)) * 0.6)
    brow = mix(brow, srgb(0x86AEDA), cover(shaft - 0.0022) * col(along > 0) * 0.55)
    out = mix(out, brow, region('brow', 0.02))
    # feathers
    tone = mix(NAVY, NAVY_LO, col(smoothstep(0.75, 0.1, along)) * 0.55)
    tone = mix(tone, NAVY_HI, col(smoothstep(0.55, 1.0, along)) * 0.45 + hi * 0.2)
    tone = mix(tone, srgb(0x86AEDA), cover(shaft - 0.0022) * 0.75)
    out = mix(out, tone, np.maximum(region('wing', 0.02), region('cover', 0.02)))
    ice = mix(mix(ICE, ICE_HI, hi * 0.55), ICE_LO, col(smoothstep(0.7, 0.05, along)) * 0.55 + lo * 0.35)
    ice = mix(ice, srgb(0xFFFFFF), cover(shaft - 0.0028) * 0.85)
    out = mix(out, ice, region('ice'))
    facet = 0.5 + 0.5 * np.sin(n @ (5.0, 4.0, 6.0) + 0.7)
    gem = mix(srgb(0x35B7CF), srgb(0x8DF3EC), col(np.clip(0.3 + 0.7 * facet, 0, 1)))
    gem = mix(gem, srgb(0xF0FFFF), col(facet**4 * 0.6 + 0.35 * smoothstep(1.28, 1.4, y)))
    out = mix(out, gem, region('gem'))
    beak = mix(srgb(0x4C566E), srgb(0x9DA9C0), hi)
    out = mix(out, mix(beak, srgb(0x232A40), lo * 0.6), region('beak'))
    out = mix(out, mix(srgb(0x4A5470), srgb(0x1C2338), lo), region('talon'))
    blush = np.exp(-(((ax - 0.2) / 0.04) ** 2 + ((y - 0.825) / 0.028) ** 2)) * (z > 0.15)
    out = mix(out, srgb(0xFFB4C4), col(blush) * 0.35)
    out = mix(out, INK, cover(line_field(p, LIDS)) * cover(face + 0.004))
    for tag, others, tone, w in (
        ('beak', ('fur',), INK, 0.0024),
        ('talon', ('down',), INK, 0.002),
        ('gem', ('fur', 'brow'), srgb(0x123C5C), 0.0026),
        ('brow', ('fur',), NAVY_LO * 0.7, 0.0022),
        ('ice', ('fur', 'wing', 'cover'), srgb(0x1C4A72), 0.0024),
        ('cover', ('wing', 'fur'), NAVY_LO * 0.7, 0.0022),
        ('wing', ('fur',), NAVY_LO * 0.7, 0.0022),
        ('down', ('fur',), srgb(0x4C5F8C), 0.0024),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, w)) * 0.8)
    glow = region('gem')[:, 0] * 0.4 + region('ice')[:, 0] * 0.1
    return s.finish(out, p, n, glow, depth=0.45, tint=(1.0, 0.9, 0.7))


s.save(
    colour,
    {
        'eyes': s.eyes((0.128, 0.93, 0.28), (0.092, 0.092), 0.8),
        'look': {
            'aspect': 1,
            'inner': (-0.66, 0.02),
            'top': (0.06, 0.4),
            'outer': (0.72, 0.24),
            'bottom': (0.0, -0.66),
            'round': 0.86,
            'white': '#fffef4',
            'iris': {'at': (0.0, -0.04), 'r': (0.54, 0.56), 'dark': '#8a4c06', 'mid': '#f0ab18', 'light': '#ffe768'},
            'pupil': {'r': (0.27, 0.29), 'color': '#0d0a10'},
            'shine': (-0.15, 0.14, 0.14),
            'ink': '#0b1228',
            'lid': 0.24,
            'flick': (0.22, 0.12),
            'lashes': 2,
        },
    },
    cell=0.0052,
    focus=lambda c: (c[:, 1] > 0.75) & (c[:, 2] > 0.13) & (c[:, 1] < 1.1),
)
