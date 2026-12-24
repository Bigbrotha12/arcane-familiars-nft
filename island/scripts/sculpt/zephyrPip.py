"""Zephyr Pip, after sparkMouse_portrait.png: a white mouse with great blue ears, small wings, a heart gem and a grin."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Ring, Studio, col, cover, line_field, mirror, mix, smoothstep, srgb  # noqa: E402

s = Studio('zephyrPip')
H = ['head']
toes = []

# ---- body: upright ----------------------------------------------------------------------------------------------------
s.tube([(0, 0.29, -0.01), (0, 0.4, 0.0), (0, 0.54, 0.005), (0, 0.64, 0.01)], [0.14, 0.142, 0.112, 0.09], ['hips', 'spine', 'chest', 'neck'], k=0.04)
s.ball((0, 0.33, 0.04), (0.115, 0.115, 0.105), ['hips'], k=0.04)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.085 * sx, 0.555, 0.02), (0.165 * sx, 0.525, 0.05), (0.225 * sx, 0.475, 0.1), (0.245 * sx, 0.435, 0.145)], [0.052, 0.047, 0.041, 0.043], f, k=0.028)
    for a in (-1, 0, 1):
        s.ball(((0.247 + a * 0.02) * sx, 0.413 + 0.004 * a * a, 0.165), (0.0165, 0.024, 0.018), [f[2]], k=0.006)
    toes.extend(([((0.247 + a * 0.02) * sx, 0.425, 0.19), ((0.247 + a * 0.02) * sx, 0.4, 0.185)], 0.003) for a in (-0.5, 0.5))
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.095 * sx, 0.28, 0.02), (0.082, 0.1, 0.09), [h[0]], k=0.035)
    s.tube([(0.112 * sx, 0.23, 0.025), (0.13 * sx, 0.14, 0.035), (0.142 * sx, 0.06, 0.045)], [0.07, 0.048, 0.044], h, k=0.03)
    s.tube([(0.145 * sx, 0.042, 0.03), (0.152 * sx, 0.042, 0.1)], [0.042, 0.044], [h[2]], k=0.02, n=6)
    toes.extend(s.paw(0.153 * sx, 0.105, h[2], 0.05))


s.both(limbs)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 0.835, 0.015), (0.222, 0.195, 0.195), H)
s.ball((0, 0.76, 0.055), (0.2, 0.115, 0.15), H, k=0.05)
s.tube([(0, 0.88, 0.15), (0, 0.81, 0.19), (0, 0.775, 0.225)], [0.07, 0.05, 0.026], H, k=0.045)
s.ball((0, 0.748, 0.17), (0.09, 0.05, 0.058), H, k=0.04)
s.ball((0, 0.783, 0.247), (0.022, 0.0165, 0.0145), H, 'nose', 0.003)
s.tube([(0, 0.7, 0.1), (0, 0.697, 0.175)], [0.06, 0.036], ['jaw'], k=0.022, n=6)


def face(sx, side):
    n = (0.3 * sx, 0.1, 1)
    s.fur([(0.15 * sx, 0.8, 0.05), (0.225 * sx, 0.765, 0.03), (0.285 * sx, 0.765, 0.0)], 0.068, H, normal=n, k=0.02)
    s.fur([(0.135 * sx, 0.755, 0.075), (0.205 * sx, 0.715, 0.06), (0.262 * sx, 0.69, 0.03)], 0.066, H, normal=n, k=0.02)
    s.fur([(0.11 * sx, 0.72, 0.09), (0.16 * sx, 0.67, 0.08), (0.2 * sx, 0.635, 0.06)], 0.055, H, normal=n, k=0.02)
    e = [f'ear{side}1', f'ear{side}2']
    out = (0.18 * sx, -0.05, 1)
    s.ear(
        [(0.14 * sx, 0.905, 0.0), (0.255 * sx, 0.99, 0.0), (0.365 * sx, 1.1, -0.005), (0.45 * sx, 1.225, -0.02), (0.52 * sx, 1.375, -0.045)],
        [0.08, 0.165, 0.17, 0.115, 0.004],
        [(0.18 * sx, 0.925, 0.05), (0.27 * sx, 0.998, 0.052), (0.37 * sx, 1.1, 0.046), (0.45 * sx, 1.215, 0.026), (0.505 * sx, 1.325, -0.002)],
        [0.05, 0.138, 0.143, 0.09, 0.002],
        e,
        out,
        0.24,
        0.32,
    )
    for a, b, c, r in (
        ((0.15, 0.95), (0.215, 1.02), (0.265, 1.085), 0.036),
        ((0.165, 0.915), (0.24, 0.96), (0.31, 0.995), 0.038),
        ((0.165, 0.875), (0.235, 0.895), (0.3, 0.9), 0.034),
    ):
        s.fur([(a[0] * sx, a[1], 0.055), (b[0] * sx, b[1], 0.066), (c[0] * sx, c[1], 0.056)], r, H, 'fur', 0.01, 0.5, out, 0.7)


s.both(face)
# windblown hair
for x0, x1, x2, y1, y2, z, r in ((-0.03, -0.055, -0.03, 1.09, 1.165, 0.07, 0.042), (0.01, 0.015, 0.075, 1.12, 1.215, 0.06, 0.05), (0.045, 0.075, 0.14, 1.09, 1.15, 0.05, 0.04), (-0.065, -0.1, -0.1, 1.06, 1.115, 0.05, 0.036)):
    s.fur([(x0, 1.0, z), (x1, y1, z + 0.01), (x2, y2, z - 0.01)], r, H, k=0.014, waist=0.66)

# ---- neckerchief and heart --------------------------------------------------------------------------------------------
s.add(Ring((0, 0.638, 0.015), 0.112, 0.112, (0.024, 0.03), tilt=0.2, wave=0.003, waves=3, tag='scarf', bones=['neck'], k=0.004))
s.tube([(0, 0.625, 0.115), (0, 0.565, 0.132), (0, 0.49, 0.138)], [0.1, 0.062, 0.002], ['chest'], 'scarf', 0.008, 20, flat=0.22, normal=(0, 0.15, 1), straight=True)
GEM = np.array((0.0, 0.572, s.front(0, 0.572) + 0.004))
for sx in (1, -1):
    s.tube([GEM + (0.017 * sx, 0.014, 0), GEM + (0.009 * sx, -0.012, 0), GEM + (0.0, -0.04, 0)], [0.026, 0.021, 0.004], ['chest'], 'gem', 0.003, 10, flat=0.8, normal=(0, 0.1, 1), straight=True)

# ---- wings ------------------------------------------------------------------------------------------------------------


def wing(sx, side):
    a = np.array((0.05 * sx, 0.565, -0.095))
    for tip, wide, bend in (((0.5, 0.63, -0.17), 0.062, 0.07), ((0.42, 0.43, -0.16), 0.085, 0.045), ((0.265, 0.335, -0.14), 0.085, 0.02)):
        b = np.array((tip[0] * sx, tip[1], tip[2]))
        up = np.array((0, bend, 0))
        s.tube([a, a + (b - a) * 0.4 + up, a + (b - a) * 0.75 + up * 0.8, b], [0.03, wide, wide * 0.6, 0.002], ['chest'], 'wing', 0.01, 24, straight=True, flat=0.13, normal=(-0.2 * sx, 0, 1))


s.both(wing)

# ---- tail -------------------------------------------------------------------------------------------------------------
TAIL = [(0, 0.3, -0.1), (0.13, 0.25, -0.18), (0.32, 0.27, -0.2), (0.5, 0.39, -0.16), (0.585, 0.56, -0.1), (0.54, 0.7, -0.07)]
s.tube(TAIL, [0.036, 0.034, 0.032, 0.031, 0.029, 0.018], ['tail1', 'tail2', 'tail3', 'tail4'], 'tail', 0.02, 50)

# =======================================================================================================================
WHITE, WHITE_LO, WHITE_HI = srgb(0xE9EDFB), srgb(0xAFA9C6), srgb(0xFAFCFF)
SAND, SAND_LO = srgb(0xCDB7B4), srgb(0x9C848E)
BLUE, BLUE_LO, BLUE_HI = srgb(0x12B4EA), srgb(0x0E62B8), srgb(0x5CEAFA)
AMBER, AMBER_LO, AMBER_HI = srgb(0xEE9E30), srgb(0xB45F14), srgb(0xFFCB66)
YELLOW, YELLOW_LO = srgb(0xFFC928), srgb(0xD98A12)
INK = srgb(0x33202C)

TOES = s.strokes(toes)
LIPS = s.strokes(
    [([(0, 0.77, 0.25), (0, 0.748, 0.235)], 0.0032)]
    + mirror([([(0, 0.748, 0.23), (0.03, 0.735, 0.222), (0.062, 0.742, 0.2), (0.08, 0.763, 0.185)], 0.0042)])
)
BROW = s.strokes(mirror([([(0.062, 0.945, 0.19), (0.1, 0.97, 0.17), (0.145, 0.958, 0.14)], 0.0062)]))
HAIR = s.strokes([([(0.0, 1.0, 0.12), (0.01, 1.05, 0.115), (0.03, 1.1, 0.1)], 0.0036), ([(-0.04, 0.99, 0.13), (-0.055, 1.03, 0.12)], 0.0032)])
VEINS = s.strokes(
    mirror(
        [
            ([(0.08, 0.6, -0.08), (0.24, 0.66, -0.1), (0.47, 0.625, -0.14)], 0.0045),
            ([(0.09, 0.57, -0.08), (0.24, 0.53, -0.1), (0.39, 0.44, -0.13)], 0.0045),
            ([(0.09, 0.54, -0.08), (0.18, 0.44, -0.1), (0.25, 0.355, -0.12)], 0.0045),
        ]
    ),
    9,
)


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.8, n[:, 1] * 0.8 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(WHITE, WHITE_HI, hi * 0.7), WHITE_LO, lo * 0.55)
    # sandy flanks around a white front
    side = smoothstep(0.075, 0.115, ax + 0.03 * np.abs((y * 24) % 2 - 1)) * smoothstep(0.62, 0.55, y) * smoothstep(0.2, 0.28, y) * smoothstep(0.2, 0.13, ax)
    out = mix(out, mix(SAND, SAND_LO, lo * 0.6), col(np.maximum(side, smoothstep(0.02, -0.06, z) * smoothstep(0.62, 0.52, y))) * 0.85)
    # ears: blue bowls with an amber heart
    ear = (y > 0.86) * (ax > 0.15)
    inside = hollow() * col(ear)
    away = np.hypot(ax - 0.18, y - 0.9)
    bowl = mix(BLUE, BLUE_HI, col(smoothstep(0.2, 0.5, away)))
    bowl = mix(bowl, BLUE_LO, col(smoothstep(0.19, 0.12, away) + 0.35 * smoothstep(0.35, 0.6, y - ax * 0.9)) * 0.45)
    patch = np.hypot((ax - 0.265 + (y - 1.0) * 0.25) / 0.075, (y - 0.995) / 0.1) - 1
    amber = mix(AMBER, AMBER_LO, col(smoothstep(0.99, 1.09, y)) * 0.75)
    bowl = mix(bowl, amber, cover(patch * 0.08))
    out = mix(out, bowl, inside)
    out = mix(out, mix(BLUE, BLUE_LO, lo * 0.6), col(smoothstep(0.24, 0.5, away)) * col(ear) * (1 - inside))
    # wings
    wing = mix(BLUE_LO, BLUE, col(smoothstep(0.08, 0.3, ax)))
    wing = mix(wing, BLUE_HI, col(smoothstep(0.54, 0.68, y) * smoothstep(0.1, 0.3, ax)))
    wing = mix(wing, BLUE_LO * 0.8, cover(line_field(p, VEINS)) * 0.7)
    out = mix(out, wing, region('wing'))
    # tail in two ambers
    t, _ = s.along(p, TAIL)
    band = cover((np.abs((t * 7) % 1 - 0.5) - 0.2) * 0.06)
    out = mix(out, mix(mix(AMBER, AMBER_HI, hi * 0.6), AMBER_LO, np.maximum(lo * 0.7, band * 0.55 * (t < 0.45)[:, None])), region('tail'))
    # neckerchief and gem
    out = mix(out, mix(YELLOW, YELLOW_LO, np.maximum(lo * 0.8, col(smoothstep(0.6, 0.63, y)) * 0.35)), region('scarf'))
    q = (p - GEM) / 0.05
    heart = np.minimum(np.hypot(q[:, 0] - 0.2, q[:, 1] - 0.16), np.hypot(q[:, 0] + 0.2, q[:, 1] - 0.16)) - 0.24
    heart = np.minimum(heart, np.maximum(np.abs(q[:, 0]) * 0.75 + (-q[:, 1] - 0.05) * 0.62 - 0.27, q[:, 1] - 0.12))
    gem = mix(srgb(0x19C6F2), srgb(0x0B7FD0), col(smoothstep(0.2, -0.6, q[:, 1])))
    gem = mix(gem, srgb(0xF2FFFF), cover(heart * 0.05))
    out = mix(out, gem, region('gem'))
    face = z > 0.08
    # warm ring around the eyes
    ring = np.hypot((ax - 0.113) / 0.098, (y - 0.853) / 0.11) - 1
    out = mix(out, AMBER, cover(ring * 0.09) * col(face * smoothstep(0.8, 0.86, y)))
    blush = np.exp(-(((ax - 0.15) / 0.04) ** 2 + ((y - 0.76) / 0.03) ** 2)) * face
    out = mix(out, srgb(0xFFB3B0), col(blush) * 0.4)
    # the grin: open, with a tongue
    lip = np.interp(ax, [0, 0.03, 0.062], [0.745, 0.733, 0.74])
    gape = np.maximum(np.hypot(x / 0.045, (y - 0.735) / 0.046) - 1, (y - lip) / 0.04) * 0.04
    gape = np.where(z > 0.1, gape, 1)
    tongue = np.hypot(x / 0.032, (y - 0.695) / 0.022) - 1
    out = mix(out, INK, cover(gape - 0.0035))
    out = mix(out, mix(srgb(0x8E2433), srgb(0xF5808A), cover(tongue * 0.025)), cover(gape))
    skin = 1 - np.maximum(region('scarf'), np.maximum(region('gem'), region('wing')))
    for lines, tone in ((LIPS, INK), (BROW, INK), (HAIR, srgb(0x77718F)), (TOES, srgb(0x7E5C68))):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    out = mix(out, mix(srgb(0xF08A90), srgb(0xFFC0BE), hi), region('nose'))
    for tag, tone in (('scarf', srgb(0x9A5A10)), ('gem', srgb(0x0A3F86))):
        others = np.min(np.stack([near[t] for t in ('fur', 'scarf', 'gem') if t != tag]), 0)
        out = mix(out, tone, cover(np.where((near[tag] < 0.01) & (y < 0.7), np.abs(near[tag] - others) / 2 - 0.0018, 1)) * 0.85)
    glow = region('gem')[:, 0] * (0.3 + 0.5 * cover(heart * 0.05)[:, 0])
    return s.finish(out, p, n, glow, depth=0.36, tint=(0.95, 0.95, 0.8))


s.save(
    colour,
    {
        'eyes': s.eyes((0.113, 0.848, 0.22), (0.09, 0.102), 0.85),
        'look': {
            'aspect': 0.09 / 0.102,
            'inner': (-0.64, -0.08),
            'top': (0.02, 0.66),
            'outer': (0.68, 0.1),
            'bottom': (0.0, -0.68),
            'round': 0.85,
            'white': '#fbfeff',
            'iris': {'at': (-0.02, -0.03), 'r': (0.55, 0.66), 'dark': '#0c3d5c', 'mid': '#1590b4', 'light': '#6ff0ee'},
            'pupil': {'r': (0.3, 0.4), 'color': '#081420'},
            'shine': (-0.17, 0.25, 0.18),
            'ink': '#20141e',
            'lid': 0.13,
            'flick': (0.2, 0.14),
            'lashes': 2,
        },
    },
    cell=0.0048,
    focus=lambda c: (c[:, 1] > 0.67) & (c[:, 2] > 0.06) & (c[:, 1] < 1.0),
)
