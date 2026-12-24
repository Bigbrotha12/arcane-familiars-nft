"""Kettletoad, after the game's own design: a round teal toad that is also a copper kettle, with a lid, a spout and a handle."""
import copy
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Cut, Ell, Ring, Studio, cells, col, cover, line_field, mirror, mix, seam, smoothstep, spots, srgb  # noqa: E402

s = Studio('kettletoad')
H = ['head']

# ---- body: round as a kettle ----------------------------------------------------------------------------------------------
s.ball((0, 0.5, -0.03), (0.475, 0.42, 0.445), ['hips', 'spine'], k=0.08)
s.tube([(0, 0.56, 0.0), (0, 0.74, 0.07), (0, 0.88, 0.14)], [0.44, 0.365, 0.33], ['spine', 'chest', 'neck'], k=0.08)

# the copper belly: a plate that follows the skin, in a rolled rim
AT, R = np.array((0, 0.385)), np.array((0.305, 0.232))
SKIN = copy.copy(s)
SKIN.parts = list(s.parts)


class Plate(Ell):
    def dist(self, p):
        side = (np.hypot((p[:, 0] - AT[0]) / R[0], (p[:, 1] - AT[1]) / R[1]) - 1) * R.min()
        return np.maximum(np.maximum(SKIN.field(p, 0.2) - 0.03 * smoothstep(0.02, -0.1, side) - 0.004, side), -p[:, 2])


def around(count, grow=1.0):
    out = []
    for a in np.arange(count) * 2 * np.pi / count:
        x, y = AT[0] + R[0] * grow * np.sin(a), AT[1] + R[1] * grow * np.cos(a)
        out.append((x, y, SKIN.front(x, y)))
    return out


s.add(Plate((0, 0.4, 0.2), (0.4, 0.4, 0.4), tag='copper', bones=['spine'], k=0.002))
hoop = around(24)
s.tube([*hoop, hoop[0]], [0.024] * 25, ['spine'], 'rim', 0.004, 73)


def web(at, way, bone, size):
    """A flat foot: three long toes with round tips and skin between them."""
    d = np.array((way[0], 0, way[1]), dtype=float)
    d /= np.linalg.norm(d)
    side = np.array((d[2], 0, -d[0]))
    c = np.array((at[0], 0.05, at[1]))
    s.ball(c - d * size * 0.25, (size * 0.72, 0.055, size * 0.72), [bone], 'foot', 0.03)
    tips = []
    for a in (-0.62, 0.0, 0.62):
        w = d * np.cos(a) + side * np.sin(a)
        tip = c + w * size * (1.22 if a == 0 else 1.08)
        tips.append(tip)
        s.tube([c, c + w * size * 0.6 + (0, 0.012, 0), tip - (0, 0.012, 0)], [0.048, 0.036, 0.032], [bone], 'foot', 0.012, 10)
        s.ball(tip - (0, 0.012, 0), (0.043, 0.036, 0.043), [bone], 'foot', 0.012)
    for a, b in ((tips[0], tips[1]), (tips[1], tips[2])):
        mid = (a + b) / 2
        s.tube([c, c + (mid - c) * 0.5, c + (mid - c) * 0.84], [0.05, 0.075, 0.06], [bone], 'foot', 0.016, 8, flat=0.28, normal=(0, 1, 0))


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.33 * sx, 0.58, 0.1), (0.42 * sx, 0.42, 0.16), (0.42 * sx, 0.24, 0.24), (0.425 * sx, 0.1, 0.27)], [0.115, 0.095, 0.075, 0.066], f, k=0.045)
    web((0.435 * sx, 0.31), (0.22 * sx, 1), f[2], 0.125)
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.36 * sx, 0.33, -0.12), (0.155, 0.2, 0.215), [h[0]], k=0.045)
    s.tube([(0.44 * sx, 0.25, -0.02), (0.47 * sx, 0.14, -0.08), (0.465 * sx, 0.075, -0.02)], [0.1, 0.075, 0.06], [h[1], h[2]], k=0.035)
    web((0.475 * sx, 0.05), (0.42 * sx, 1), h[2], 0.14)


s.both(limbs)
s.tube([(0, 0.4, -0.38), (0, 0.35, -0.47), (0, 0.35, -0.545)], [0.075, 0.045, 0.012], ['tail1', 'tail2'], k=0.04)

# ---- head -------------------------------------------------------------------------------------------------------------------
s.ball((0, 0.92, 0.17), (0.375, 0.27, 0.305), H, k=0.07)
s.ball((0, 0.835, 0.25), (0.385, 0.16, 0.27), H, k=0.06)
s.tube([(0, 0.742, 0.2), (0, 0.742, 0.33)], [0.2, 0.17], ['jaw'], k=0.035, n=6, flat=0.55, normal=(0, 1, 0))
for sx in (1, -1):
    s.ball((0.205 * sx, 1.075, 0.255), (0.14, 0.145, 0.135), H, k=0.045)

# lid and knob
TILT = (0, 1, 0.1)
s.add(Cut(Ell((0, 1.14, 0.03), (0.275, 0.135, 0.265)), [((0, 1.165, 0.03), (0, -1, -0.1))], tag='copper', bones=H, k=0.004))
s.add(Ring((0, 1.168, 0.03), 0.274, 0.264, (0.026, 0.021), tilt=-0.1, tag='rim', bones=H, k=0.004))
s.tube([(0, 1.255, 0.04), (0, 1.32, 0.046)], [0.05, 0.034], H, 'rim', 0.02, 6)
s.ball((0, 1.372, 0.05), (0.068, 0.063, 0.068), H, 'knob', 0.006)

# spout, on the toad's left, with a rolled lip
SPOUT = [(0.27, 0.78, 0.24), (0.42, 0.8, 0.35), (0.5, 0.92, 0.4), (0.535, 1.07, 0.43)]
s.tube(SPOUT, [0.115, 0.088, 0.062, 0.05], H, k=0.035, n=26)
END, WAY = np.array((0.54, 1.085, 0.433)), np.array((0.22, 0.95, 0.2))
WAY /= np.linalg.norm(WAY)
s.tube([END - WAY * 0.008, END + WAY * 0.008], [0.062, 0.064], H, 'rim', 0.004, 4)
s.tube([END - WAY * 0.03, END + WAY * 0.1], [0.036, 0.042], None, 'bore', 0.004, 4)
s.parts[-1].carve = True

# handle down the back
s.tube([(0, 0.98, -0.2), (0, 1.03, -0.39), (0, 0.9, -0.555), (0, 0.7, -0.57), (0, 0.6, -0.44)], [0.034, 0.03, 0.036, 0.03, 0.034], ['chest', 'spine'], 'handle', 0.006, 40)
for y, z in ((0.985, -0.22), (0.605, -0.455)):
    s.ball((0, y, z), (0.062, 0.05, 0.05), ['chest'], 'rim', 0.008)
# rivets
for x, y, _ in around(14, 0.85):
    if y < 0.6:
        s.ball((x, y, s.front(x, y)), 0.0135, ['spine'], 'knob', 0.002)

# =======================================================================================================================
TEAL, TEAL_LO, TEAL_HI = srgb(0x2FA38A), srgb(0x11605F), srgb(0x74DDB4)
MINT, MINT_LO, MINT_HI = srgb(0x90E3C4), srgb(0x3E9F90), srgb(0xD2FBE6)
COPPER, COPPER_LO, COPPER_HI = srgb(0xCF7A38), srgb(0x7C3A1A), srgb(0xFFC588)
GOLD, GOLD_LO, GOLD_HI = srgb(0xEDAE3C), srgb(0xA5641A), srgb(0xFFE9A0)
INK = srgb(0x0B2A2C)

SMILE = s.strokes(
    [([(-0.285, 0.868, 0.4), (-0.22, 0.81, 0.45), (-0.11, 0.775, 0.5), (0, 0.768, 0.52), (0.11, 0.775, 0.5), (0.22, 0.81, 0.45), (0.285, 0.868, 0.4)], 0.0085)]
    + mirror([([(0.265, 0.885, 0.4), (0.295, 0.875, 0.38), (0.31, 0.85, 0.36)], 0.0055)])
)
NOSE = s.strokes(mirror([([(0.035, 0.925, 0.5), (0.043, 0.915, 0.5)], 0.0075)]), even=True)
LIDS = s.strokes(mirror([([(0.115, 1.195, 0.33), (0.19, 1.23, 0.32), (0.285, 1.2, 0.27)], 0.0075)]))
rng = np.random.default_rng(12)
W = []
for sx in (1, -1):
    for x, y, z, r in (
        (0.42, 0.7, -0.05, 0.05), (0.46, 0.6, -0.1, 0.036), (0.4, 0.8, -0.03, 0.034), (0.44, 0.62, 0.03, 0.026), (0.36, 0.86, -0.12, 0.042),
        (0.3, 0.7, -0.36, 0.05), (0.22, 0.86, -0.26, 0.036), (0.2, 0.62, -0.42, 0.034), (0.38, 0.55, -0.28, 0.032), (0.12, 0.76, -0.34, 0.026),
        (0.5, 0.4, -0.12, 0.034), (0.49, 0.34, -0.2, 0.026), (0.48, 0.42, -0.2, 0.022), (0.46, 0.45, 0.17, 0.028), (0.48, 0.38, 0.19, 0.02),
    ):  # fmt: skip
        W.append((x * sx, y + rng.uniform(-0.015, 0.015), z + rng.uniform(-0.015, 0.015), r))
W += [(-0.05, 1.05, 0.42, 0.026), (0.03, 1.075, 0.42, 0.034), (0.0, 1.015, 0.44, 0.018), (-0.075, 1.1, 0.38, 0.02), (0.46, 0.86, 0.42, 0.02), (0.44, 0.8, 0.44, 0.026)]
WARTS, SIZES = s.to_surface(np.array([w[:3] for w in W]), 8), np.array([w[3] for w in W])
GLINT = s.strokes(
    [
        ([(-0.14, 0.575, 0.45), (-0.19, 0.53, 0.45), (-0.215, 0.45, 0.45)], 0.018),
        ([(-0.216, 0.385, 0.45), (-0.213, 0.37, 0.45)], 0.013),
        ([(0.13, 1.255, 0.12), (0.18, 1.235, 0.1)], 0.013),
        ([(-0.03, 1.395, 0.105), (-0.035, 1.38, 0.105)], 0.011),
        ([(0.455, 0.95, 0.42), (0.485, 1.02, 0.44)], 0.009),
    ]
    + mirror([([(0.16, 1.2, 0.3), (0.19, 1.2, 0.3)], 0.009)])
)


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(TEAL, TEAL_HI, hi * 0.6), TEAL_LO, lo * 0.7)
    # pale lower lip and throat
    lip = np.interp(ax, [0, 0.11, 0.22, 0.285], [0.768, 0.775, 0.81, 0.868])
    pale = smoothstep(0.004, -0.004, y - lip) * smoothstep(0.62, 0.72, y) * (z > 0.15) * smoothstep(0.36, 0.28, ax)
    out = mix(out, mix(MINT, MINT_LO, lo * 0.6), col(pale) * 0.75)
    which, far, edge = cells(p, WARTS)
    d = far - SIZES[which] + 0.003 * np.sin(p @ (80, 60, 70))
    out = mix(out, TEAL_LO, cover(d - 0.0045) * 0.7)
    out = mix(out, mix(srgb(0x1C8576), srgb(0x4FC39B), hi), cover(d))
    out = mix(out, MINT, cover(np.linalg.norm(p - WARTS[which] - (0, 0.012, 0.008), axis=1) - SIZES[which] * 0.36) * 0.55)
    foot = mix(mix(MINT, MINT_HI, hi * 0.7), MINT_LO, lo * 0.7 + col(smoothstep(0.1, 0.16, y)) * 0.3)
    out = mix(out, foot, region('foot', 0.02))
    # beaten copper: small facets, a dark underside and one long gleam
    dents = np.sin(p @ (52, 23, 11)) * np.sin(p @ (-19, 55, 17)) * np.sin(p @ (13, -21, 49))
    sheen = np.clip(n @ (-0.35, 0.6, 0.65), -1, 1)
    copper = mix(COPPER_LO, COPPER, col(smoothstep(-0.3, 0.55, sheen + 0.12 * dents)))
    copper = mix(copper, COPPER_HI, col(smoothstep(0.6, 1.0, sheen + 0.1 * dents)) * 0.65)
    lines = np.abs(np.abs(y - 0.4) - 0.1) - 0.0036
    copper = mix(copper, COPPER_LO * 0.7, cover(np.where(y < 0.9, lines, 1)) * 0.8)
    copper = mix(copper, COPPER_HI, cover(np.where(y < 0.9, np.abs(np.abs(y - 0.3935) - 0.1) - 0.0022, 1)) * 0.5)
    out = mix(out, copper, region('copper'))
    rim = mix(mix(srgb(0xE39A4E), srgb(0xFFDDA6), hi), COPPER_LO, lo * 0.75)
    out = mix(out, rim, region('rim', 0.004))
    out = mix(out, mix(mix(GOLD, GOLD_HI, hi * 0.8), GOLD_LO, lo * 0.8), region('knob'))
    wood = mix(mix(srgb(0x7A4A32), srgb(0xA9714A), hi), srgb(0x45261E), lo * 0.7)
    wood = mix(wood, srgb(0x55301F), cover(np.abs((np.arctan2(y - 0.82, z + 0.4) * 9 / np.pi) % 1 - 0.5) * 0.1 - 0.006) * 0.7)
    out = mix(out, wood, region('handle'))
    bore = cover(near['bore'] - 0.004) * cover(np.linalg.norm(p - END, axis=1) - 0.07)
    out = mix(out, mix(srgb(0x3A1C14), COPPER_LO, col(smoothstep(-0.02, 0.012, (p - END) @ WAY)) * 0.5), bore)
    blush = np.exp(-(((ax - 0.285) / 0.055) ** 2 + ((y - 0.925) / 0.036) ** 2)) * (z > 0.2)
    skin = region('fur')
    out = mix(out, srgb(0xFF9C92), col(blush) * 0.6 * skin)
    for strokes, tone in ((SMILE, INK), (NOSE, INK), (LIDS, INK)):
        out = mix(out, tone, cover(line_field(p, strokes)) * skin)
    for tag, others, tone in (
        ('copper', ('fur', 'rim', 'knob'), srgb(0x4A1D0E)),
        ('rim', ('fur', 'copper', 'handle'), srgb(0x4A1D0E)),
        ('knob', ('rim', 'copper'), srgb(0x5A3208)),
        ('foot', ('fur',), srgb(0x0F4F50)),
        ('handle', ('fur',), INK),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, 0.0014 if tag == 'knob' else 0.0026)) * (0.45 if tag == 'foot' else 0.8))
    out = mix(out, srgb(0xFFF6E2), cover(line_field(p, GLINT)) * 0.85)
    return s.finish(out, p, n, depth=0.42, tint=(1.0, 0.9, 0.8))


s.save(
    colour,
    {
        'eyes': s.eyes((0.2, 1.075, 0.375), (0.108, 0.114), 0.75),
        'look': {
            'aspect': 0.108 / 0.114,
            'inner': (-0.68, -0.02),
            'top': (0.0, 0.62),
            'outer': (0.7, 0.04),
            'bottom': (0.0, -0.7),
            'round': 0.95,
            'white': '#fffbea',
            'iris': {'at': (0.0, -0.02), 'r': (0.58, 0.62), 'dark': '#9a4a04', 'mid': '#f5a314', 'light': '#ffe76e'},
            'pupil': {'r': (0.36, 0.27), 'color': '#160d08'},
            'shine': (-0.18, 0.23, 0.18),
            'ink': '#0a2426',
            'lid': 0.18,
            'flick': (0.1, 0.06),
        },
    },
    cell=0.0055,
    focus=lambda c: (c[:, 1] > 0.72) & (c[:, 2] > 0.25),
)
