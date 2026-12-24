"""Honeyguard, after honeyBear_portrait.png: a stout bear with honeycomb plates on its arms and an amber drop on its chest."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Cut, Ell, Ring, Studio, Tube, V, cells, col, comb, cover, line_field, mirror, mix, rot, seam, smoothstep, srgb  # noqa: E402,F401

s = Studio('honeyguard')
H = ['head']
toes = []

# ---- body -------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.62, -0.02), (0, 0.92, 0.0), (0, 1.22, 0.0), (0, 1.5, 0.01)], [0.36, 0.385, 0.33, 0.25], ['hips', 'spine', 'chest', 'neck'], k=0.08)
s.ball((0, 0.84, 0.09), (0.35, 0.38, 0.33), ['hips', 'spine'], k=0.08)


def claw(a, b, r, bone):
    s.tube([a, (np.array(a) + b) / 2 + (0, r * 0.25, r * 0.15), b], [r, r * 0.8, 0.003], [bone], 'claw', 0.004, 8, straight=True)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.3 * sx, 1.38, 0.0), (0.47 * sx, 1.27, 0.03), (0.565 * sx, 1.05, 0.08), (0.56 * sx, 0.85, 0.15)], [0.15, 0.155, 0.14, 0.135], f, k=0.05)
    s.ball((0.555 * sx, 0.8, 0.17), (0.135, 0.125, 0.13), [f[2]], k=0.04)
    for a in (-1.5, -0.5, 0.5, 1.5):
        x, z = (0.55 + a * 0.012) * sx, 0.2 + a * 0.052
        s.ball((x, 0.71, z), (0.05, 0.055, 0.038), [f[2]], k=0.012)
        claw((x, 0.68, z + 0.012), (x - 0.004 * sx, 0.6, z + 0.022), 0.022, f[2])
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.tube([(0.2 * sx, 0.6, 0.02), (0.235 * sx, 0.38, 0.03), (0.25 * sx, 0.17, 0.05)], [0.235, 0.185, 0.155], h, k=0.05)
    s.ball((0.255 * sx, 0.12, 0.1), (0.16, 0.118, 0.2), [h[2]], k=0.04)
    for a in (-1.5, -0.5, 0.5, 1.5):
        x, z = (0.257 + a * 0.071) * sx, 0.285 - a * a * 0.017
        s.ball((x, 0.08, z), (0.046, 0.075, 0.058), [h[2]], k=0.012)
        claw((x, 0.075, z + 0.045), (x, 0.018, z + 0.115), 0.025, h[2])
    # fur breaking the line of thigh and flank
    for y, d in ((0.52, 0.0), (0.42, 0.06)):
        s.fur([(0.37 * sx, y + 0.1, d), (0.425 * sx, y + 0.02, d - 0.01), (0.45 * sx, y - 0.06, d - 0.02)], 0.06, [h[0]], normal=(1 * sx, 0.3, 0), k=0.03)


s.both(limbs)

# ---- armour -------------------------------------------------------------------------------------------------------------


def armour(sx, side):
    up, low = [f'fore{side}Upper'], [f'fore{side}Lower']
    turn = rot((0, 0, 1), 0.22 * sx)
    c = V(0.465 * sx, 1.335, 0.03)
    down = turn @ V(0.25 * sx, -1, 0)
    for grow, top, tag in ((0, 0.075, 'plate'), (0.02, 0.11, 'rim')):
        r = (0.215 + grow, 0.2 + grow, 0.235 + grow)
        planes = [(c + down * top, down)]
        if tag == 'rim':
            planes.append((c + down * 0.055, -down))
        s.add(Cut(Ell(c, r, turn), planes, tag=tag, bones=up, k=0.003))
    a, b = np.array((0.572 * sx, 1.1, 0.065)), np.array((0.572 * sx, 0.9, 0.135))
    d = (b - a) / np.linalg.norm(b - a)
    s.add(Cut(Tube([a, b], [0.183, 0.172], n=4), [(a, -d), (b, d)], tag='plate', bones=low, k=0.003))
    for e, out, r in ((a, -d, 0.2), (b, d, 0.19)):
        s.add(Cut(Tube([e - d * 0.1, e + d * 0.1], [r, r], n=3), [(e + out * 0.022, out), (e - out * 0.022, -out)], tag='rim', bones=low, k=0.003))
    m = np.array((0.545 * sx, 1.155, 0.05))
    s.add(Cut(Tube([m - d * 0.1, m + d * 0.1], [0.163, 0.163], n=3), [(m - d * 0.05, -d), (m + d * 0.06, d)], tag='strap', bones=low, k=0.003))


s.both(armour)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.9, 0.03), (0.4, 0.345, 0.34), H)
s.ball((0, 1.78, 0.07), (0.41, 0.235, 0.3), H, k=0.09)
s.ball((0, 1.775, 0.33), (0.165, 0.125, 0.13), H, 'muzzle', k=0.045)
s.tube([(0, 1.93, 0.3), (0, 1.85, 0.38)], [0.1, 0.075], H, k=0.06, n=6)
s.ball((0, 1.845, 0.452), (0.062, 0.043, 0.035), H, 'nose', 0.004)
s.tube([(0, 1.66, 0.17), (0, 1.66, 0.3)], [0.12, 0.075], ['jaw'], k=0.04, n=6)


def face(sx, side):
    n = (0.4 * sx, 0.1, 1)
    e = [f'ear{side}1', f'ear{side}2']
    out = (0.15 * sx, 0.02, 1)
    s.tube([(0.24 * sx, 2.1, 0.0), (0.3 * sx, 2.185, 0.0), (0.315 * sx, 2.215, 0.0)], [0.12, 0.14, 0.14], e, k=0.04, flat=0.62, normal=out)
    s.add(Tube([(0.285 * sx, 2.165, 0.075), (0.315 * sx, 2.215, 0.075)], [0.085, 0.092], n=5, flat=0.62, normal=out, tag='ear', bones=None, k=0.012, carve=True))
    for y0, x1, y1, z, r in ((1.84, 0.49, 1.76, 0.0, 0.1), (1.76, 0.455, 1.655, 0.04, 0.1), (1.7, 0.38, 1.575, 0.08, 0.09)):
        s.fur([(0.27 * sx, y0, z + 0.05), ((0.27 + x1) / 2 * sx + 0.03 * sx, (y0 + y1) / 2 + 0.01, z + 0.03), (x1 * sx, y1, z)], r, H, normal=n, k=0.04, waist=0.7)


s.both(face)
for x0, x1, y1, r in ((-0.03, -0.075, 2.315, 0.055), (0.015, 0.02, 2.36, 0.06), (0.05, 0.11, 2.315, 0.05)):
    s.fur([(x0, 2.18, 0.1), ((x0 + x1) / 2, 2.27, 0.115), (x1, y1, 0.09)], r, H, k=0.025, waist=0.7)
for x0, x1, y, r in ((0.0, 0.0, 1.43, 0.09), (0.1, 0.13, 1.45, 0.08), (-0.1, -0.13, 1.45, 0.08)):
    s.fur([(x0, y + 0.13, 0.17), ((x0 + x1) / 2, y + 0.05, 0.27), (x1, y - 0.04, 0.3)], r, ['chest'], k=0.03, waist=0.72)

# ---- amber drop ---------------------------------------------------------------------------------------------------------
Z = s.front(0, 1.3)
s.tube([(0, 1.285, Z + 0.01), (0, 1.325, Z + 0.012), (0, 1.4, Z - 0.004)], [0.052, 0.044, 0.003], ['chest'], 'amber', 0.003, 12, flat=0.7, normal=(0, 0.2, 1), straight=True)

# ---- tail ---------------------------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4']
s.tube([(0, 0.78, -0.3), (0, 0.84, -0.42), (0, 0.93, -0.5)], [0.11, 0.115, 0.08], T, k=0.05)
for x, y, z, r in ((0, 1.1, -0.56, 0.085), (0.13, 1.02, -0.55, 0.075), (-0.13, 1.02, -0.55, 0.075), (0.1, 0.86, -0.6, 0.07), (-0.1, 0.86, -0.6, 0.07), (0, 0.95, -0.66, 0.075)):
    a = np.array((x * 0.35, 0.86, -0.44))
    b = np.array((x, y, z))
    s.fur([a, a + (b - a) * 0.55, b], r, T[1:], normal=(1, 0.2, 0.3), k=0.025, waist=0.76)

# =======================================================================================================================
FUR, FUR_LO, FUR_HI = srgb(0xB8662C), srgb(0x7A3A1C), srgb(0xDB9050)
CREAM, CREAM_LO, CREAM_HI = srgb(0xFBDFAC), srgb(0xD79F68), srgb(0xFFF0CB)
GOLD, GOLD_LO, GOLD_HI = srgb(0xF3A01A), srgb(0xB05A0A), srgb(0xFFDC5A)
INK = srgb(0x35160F)

TOES = s.strokes(
    mirror(
        [([(0.257 + a * 0.071, 0.125, 0.33), (0.257 + a * 0.071, 0.07, 0.335)], 0.0055) for a in (-1, 0, 1)]
        + [([(0.6, 0.77, 0.2 + a * 0.052), (0.59, 0.7, 0.2 + a * 0.052)], 0.005) for a in (-1, 0, 1)]
    )
)
MOUTH = s.strokes(
    [([(0, 1.81, 0.48), (0, 1.752, 0.47)], 0.006)]
    + mirror([([(0, 1.752, 0.47), (0.04, 1.722, 0.46), (0.09, 1.725, 0.43), (0.135, 1.765, 0.38)], 0.0075)])
)
BROW = s.strokes(mirror([([(0.09, 2.09, 0.32), (0.145, 2.118, 0.3), (0.215, 2.1, 0.26)], 0.021)]))
LOCKS = s.strokes(
    mirror(
        [
            ([(0.33, 1.95, 0.18), (0.36, 1.9, 0.14), (0.4, 1.87, 0.09)], 0.0055),
            ([(0.32, 1.72, 0.22), (0.36, 1.68, 0.17)], 0.005),
            ([(0.36, 0.62, 0.2), (0.39, 0.55, 0.17)], 0.0055),
            ([(0.33, 1.06, 0.18), (0.36, 1.0, 0.15)], 0.0055),
            ([(0.31, 0.3, 0.17), (0.345, 0.25, 0.14)], 0.005),
        ]
    )
    + [([(0.0, 2.22, 0.14), (0.01, 2.29, 0.12)], 0.005)]
)
SHINE = s.strokes([([(-0.018, 1.345, Z + 0.05), (-0.024, 1.3, Z + 0.05)], 0.009), ([(-0.03, 1.875, 0.47), (0.0, 1.878, 0.48)], 0.008)])


I = np.arange(64)
BALL = np.column_stack([np.sqrt(1 - (1 - (2 * I + 1) / 64) ** 2) * np.cos(I * 2.39996), 1 - (2 * I + 1) / 64, np.sqrt(1 - (1 - (2 * I + 1) / 64) ** 2) * np.sin(I * 2.39996)])


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.25, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.35))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(FUR, FUR_HI, hi * 0.6), FUR_LO, lo * 0.7)
    out = mix(out, FUR_LO, col(smoothstep(0.2, 0.05, y)) * 0.35)
    # belly, its edge broken into fur
    a = np.arctan2(x, y - 0.87)
    ragged = 1 + 0.02 * np.abs((a * 9 / np.pi) % 2 - 1)
    belly = (np.hypot(x / 0.255, (y - 0.87) / 0.29) - ragged) * 0.27
    belly = np.where((n[:, 2] > 0.05) & (z > 0), belly, 1)
    cream = mix(mix(CREAM, CREAM_HI, hi * 0.8), CREAM_LO, lo * 0.65)
    out = mix(out, FUR_LO, cover(np.abs(belly) - 0.004) * 0.75)
    out = mix(out, cream, cover(belly))
    chop = (np.hypot(x / 0.186, (y - 1.768) / 0.134) - 1) * 0.15
    out = mix(out, cream, cover(np.where((z > 0.24) & (n[:, 2] > -0.2), chop, 1)))
    # inside the ears
    inner = hollow() * col(y > 2.05)
    out = mix(out, mix(srgb(0xF0B071), FUR_LO, col(smoothstep(2.24, 2.1, y)) * 0.6), inner)
    # honeycomb plates: amber cells between bright walls
    upper = y > 1.19
    d = np.column_stack([ax - 0.465, y - 1.335, z - 0.03]) / (0.215, 0.2, 0.235)
    _, _, edge = cells(d / np.linalg.norm(d, axis=1, keepdims=True), BALL)
    wall = np.where(upper, edge * 0.215 / 0.105, comb(np.arctan2(z - 0.1, ax - 0.572) * 0.18, y, 0.105))
    cell = mix(srgb(0xF6A21C), srgb(0xD9750D), col(smoothstep(0.1, 0.42, wall)))
    cell = mix(cell, GOLD_HI, hi * 0.55)
    cell = mix(cell, srgb(0x9C4C08), lo * 0.5)
    cell = mix(cell, srgb(0xFFD658), cover((wall - 0.085) * 0.1))
    cell = mix(cell, srgb(0x8C4206), cover((np.abs(wall - 0.115) - 0.022) * 0.1) * 0.8)
    out = mix(out, cell, region('plate'))
    out = mix(out, mix(mix(GOLD, GOLD_HI, hi * 0.9), GOLD_LO, lo * 0.8), region('rim'))
    out = mix(out, mix(srgb(0x54372F), srgb(0x2E1A1A), lo), region('strap'))
    out = mix(out, mix(srgb(0xFFF1D0), srgb(0xD9AE7C), lo * 0.8), region('claw'))
    amber = mix(srgb(0xF58A12), srgb(0xC2470A), col(smoothstep(1.32, 1.24, y)))
    amber = mix(amber, srgb(0xFFC23C), col(smoothstep(0.03, -0.04, x + (1.33 - y) * 0.4)) * 0.6)
    out = mix(out, amber, region('amber'))
    out = mix(out, mix(srgb(0x3B2320), srgb(0x6E4A40), hi), region('nose'))
    face = (z > 0.1) & (y > 1.6)
    blush = np.exp(-(((ax - 0.27) / 0.06) ** 2 + ((y - 1.82) / 0.04) ** 2)) * face
    out = mix(out, srgb(0xF08A5A), col(blush) * 0.45)
    skin = 1 - np.max(np.stack([region(t) for t in ('plate', 'rim', 'strap', 'claw', 'amber')]), 0)
    for lines, tone in ((TOES, INK), (MOUTH, INK), (BROW, INK), (LOCKS, FUR_LO * 0.85)):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    for tag, others in (('plate', ('fur', 'rim', 'strap')), ('rim', ('fur', 'plate', 'strap')), ('claw', ('fur',)), ('amber', ('fur',))):
        out = mix(out, srgb(0x5A2508), cover(seam(near, tag, others, 0.003)) * 0.85)
    out = mix(out, srgb(0xFFF6DC), cover(line_field(p, SHINE)) * 0.9)
    glow = region('amber')[:, 0] * 0.35
    return s.finish(out, p, n, glow, depth=0.42, tint=(0.8, 1.0, 1.1))


s.save(
    colour,
    {
        'eyes': s.eyes((0.175, 1.93, 0.34), (0.115, 0.13), 0.8),
        'look': {
            'aspect': 0.115 / 0.13,
            'inner': (-0.62, -0.06),
            'top': (0.0, 0.7),
            'outer': (0.66, 0.06),
            'bottom': (0.0, -0.7),
            'round': 0.95,
            'white': '#fffaf0',
            'iris': {'at': (-0.02, -0.01), 'r': (0.56, 0.66), 'dark': '#27100c', 'mid': '#6b2f12', 'light': '#d98a34'},
            'pupil': {'r': (0.36, 0.46), 'color': '#120606'},
            'shine': (-0.18, 0.26, 0.2),
            'ink': '#241009',
            'lid': 0.11,
            'flick': (0.14, 0.08),
        },
    },
    cell=0.0085,
    focus=lambda c: (c[:, 1] > 1.62) & (c[:, 2] > 0.1),
)
