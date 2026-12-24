"""Geodig, after crystalMole_portrait.png: a round slate-blue mole, scowling over a star nose, with crystals down its back."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import Gem, Studio, Tube, col, cover, line_field, mirror, mix, seam, smoothstep, srgb, star_field  # noqa: E402

s = Studio('geodig')
H = ['head']

# ---- body: one great pear ---------------------------------------------------------------------------------------------
s.tube([(0, 0.52, -0.04), (0, 0.78, -0.03), (0, 1.08, -0.01), (0, 1.28, 0.03)], [0.4, 0.44, 0.38, 0.32], ['hips', 'spine', 'chest', 'neck'], k=0.08)
s.ball((0, 0.6, 0.04), (0.43, 0.41, 0.39), ['hips', 'spine'], k=0.08)


def hand(at, fingers, bone, r, reach):
    """A pink paw with long tapering fingers. `fingers` gives where each one points."""
    s.ball(at, (r, r * 0.8, r * 0.9), [bone], 'skin', 0.02)
    for off, way in fingers:
        a = np.array(at) + off
        d = np.array(way, dtype=float)
        d /= np.linalg.norm(d)
        s.tube([a, a + d * reach * 0.55 + (0, 0.012, 0), a + d * reach], [r * 0.4, r * 0.38, r * 0.16], [bone], 'skin', 0.012, 14)
        s.tube([a + d * reach * 0.86, a + d * reach * 1.1 - (0, 0.006, 0), a + d * reach * 1.36 - (0, 0.018, 0)], [r * 0.24, r * 0.17, 0.003], [bone], 'claw', 0.004, 8, straight=True)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.31 * sx, 1.08, 0.08), (0.42 * sx, 0.96, 0.16), (0.44 * sx, 0.82, 0.25), (0.42 * sx, 0.74, 0.32)], [0.13, 0.115, 0.092, 0.08], f, k=0.045)
    hand(
        (0.415 * sx, 0.715, 0.345),
        [((a * 0.034, -0.02, 0.025 - 0.01 * a * a), (a * 0.2 - 0.1 * sx, -1, 0.42)) for a in (-1.5, -0.5, 0.5, 1.5)],
        f[2],
        0.075,
        0.105,
    )
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.25 * sx, 0.36, 0.08), (0.19, 0.22, 0.23), [h[0], h[1]], k=0.05)
    s.ball((0.27 * sx, 0.085, 0.16), (0.115, 0.08, 0.14), [h[2]], 'skin', 0.02)
    for a in (-1.5, -0.5, 0.5, 1.5):
        q = np.array(((0.27 + a * 0.055) * sx, 0.055, 0.27 - 0.014 * a * a))
        s.tube([q - (0, -0.01, 0.06), q + (0, 0.004, 0.045)], [0.04, 0.032], [h[2]], 'skin', 0.012, 5)
        s.tube([q + (0, 0, 0.055), q + (0.004 * a, -0.008, 0.095), q + (0.008 * a, -0.036, 0.135)], [0.024, 0.017, 0.003], [h[2]], 'claw', 0.004, 8, straight=True)


s.both(limbs)
TAIL = [(0, 0.42, -0.32), (0.04, 0.27, -0.52), (0.12, 0.27, -0.68), (0.18, 0.42, -0.75), (0.17, 0.53, -0.735)]
s.tube(TAIL, [0.15, 0.1, 0.07, 0.046, 0.008], ['tail1', 'tail2', 'tail3'], k=0.06, n=30)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.44, 0.07), (0.345, 0.29, 0.29), H, k=0.07)
s.ball((0, 1.33, 0.1), (0.365, 0.21, 0.28), H, k=0.07)
s.tube([(0, 1.45, 0.28), (0, 1.385, 0.37), (0, 1.365, 0.41)], [0.13, 0.095, 0.065], H, k=0.07)
s.ball((0, 1.31, 0.31), (0.15, 0.085, 0.09), H, k=0.05)
s.tube([(0, 1.25, 0.2), (0, 1.245, 0.3)], [0.12, 0.075], ['jaw'], k=0.04, n=6)
NOSE = np.array((0.0, 1.385, s.front(0, 1.385) + 0.004))
for i in range(5):
    a = i * 2 * np.pi / 5
    s.tube([NOSE, NOSE + (0.062 * np.sin(a), 0.062 * np.cos(a), 0.004)], [0.034, 0.017], H, 'nose', 0.012, 6, flat=0.8)


def face(sx, side):
    n = (0.4 * sx, 0.1, 1)
    e = [f'ear{side}1', f'ear{side}2']
    out = (0.3 * sx, 0.02, 1)
    s.tube([(0.23 * sx, 1.62, 0.04), (0.305 * sx, 1.7, 0.03), (0.325 * sx, 1.725, 0.03)], [0.085, 0.112, 0.11], e, k=0.03, flat=0.55, normal=out)
    s.add(Tube([(0.3 * sx, 1.69, 0.095), (0.325 * sx, 1.725, 0.095)], [0.07, 0.076], n=5, flat=0.6, normal=out, tag='ear', k=0.01, carve=True))
    for y0, x1, y1, z, r in ((1.38, 0.43, 1.3, 0.06, 0.08), (1.3, 0.4, 1.2, 0.09, 0.08)):
        s.fur([(0.27 * sx, y0, z + 0.05), ((0.27 + x1) / 2 * sx, (y0 + y1) / 2 + 0.015, z + 0.03), (x1 * sx, y1, z)], r, H, normal=n, k=0.04, waist=0.7)


s.both(face)
for x0, x1, y1, r in ((-0.025, -0.06, 1.8, 0.04), (0.015, 0.03, 1.82, 0.04)):
    s.fur([(x0, 1.69, 0.18), ((x0 + x1) / 2, 1.755, 0.19), (x1, y1, 0.18)], r, H, k=0.02, waist=0.7)

# ---- crystals -----------------------------------------------------------------------------------------------------------
CUTS = [srgb(0x2FD9B0), srgb(0x8F7BEA), srgb(0x5BB6F2)]
GEMS = []


def crystal(at, way, length, r, tone, bone, turn=0.0):
    a = np.array(at, dtype=float)
    d = np.array(way, dtype=float)
    d /= np.linalg.norm(d)
    GEMS.append((a, a + d * length, tone))
    s.add(Gem(a - d * 0.06, a + d * length, r, tip=0.3, turn=turn, tag='gem', bones=[bone], k=0.003))


for at, way, length, r, tone, bone in (
    ((0.0, 1.66, -0.02), (0.0, 1, -0.12), 0.24, 0.07, 0, 'head'),
    ((-0.1, 1.63, -0.05), (-0.32, 1, -0.3), 0.17, 0.052, 2, 'head'),
    ((0.095, 1.62, -0.07), (0.3, 1, -0.4), 0.19, 0.055, 1, 'head'),
    ((0.0, 1.52, -0.2), (0.0, 0.8, -0.75), 0.25, 0.075, 2, 'head'),
    ((0.0, 1.27, -0.3), (0.05, 0.55, -1), 0.26, 0.085, 0, 'chest'),
    ((-0.14, 1.3, -0.24), (-0.4, 0.7, -0.8), 0.19, 0.058, 1, 'chest'),
    ((0.15, 1.24, -0.26), (0.45, 0.6, -0.9), 0.21, 0.06, 1, 'chest'),
    ((0.0, 1.03, -0.38), (-0.05, 0.36, -1), 0.25, 0.082, 1, 'spine'),
    ((-0.17, 1.05, -0.33), (-0.5, 0.45, -0.9), 0.2, 0.062, 2, 'spine'),
    ((0.18, 0.99, -0.35), (0.5, 0.35, -0.95), 0.2, 0.062, 0, 'spine'),
    ((0.0, 0.8, -0.43), (0.05, 0.2, -1), 0.2, 0.07, 0, 'hips'),
    ((-0.15, 0.8, -0.4), (-0.4, 0.2, -1), 0.15, 0.05, 1, 'hips'),
    ((0.16, 0.76, -0.39), (0.45, 0.15, -1), 0.15, 0.05, 2, 'hips'),
    ((0.0, 0.62, -0.42), (0.0, 0.05, -1), 0.13, 0.046, 1, 'hips'),
):
    crystal(at, way, length * (1.12 if bone == 'head' else 1.4), r, tone, bone, len(GEMS) * 0.7)
# little ones breaking through the fur
for sx in (1, -1):
    side = 'L' if sx > 0 else 'R'
    for x, y, z, r, tone, bone in ((0.47, 1.0, 0.14, 0.034, 0, f'fore{side}Upper'), (0.4, 1.02, -0.17, 0.034, 1, 'chest'), (0.43, 0.84, -0.12, 0.028, 1, 'spine'), (0.36, 1.14, -0.13, 0.026, 0, 'chest')):
        q = s.to_surface(np.array([[x * sx, y, z]]), 8)
        w = s.normal(q)[0]
        crystal(q[0] - w * 0.02, w, 0.05, r, tone, bone)
A, B, TONE = np.array([g[0] for g in GEMS]), np.array([g[1] for g in GEMS]), np.array([g[2] for g in GEMS])

# =======================================================================================================================
FUR, FUR_LO, FUR_HI = srgb(0x4E6480), srgb(0x2B3A56), srgb(0x7F9AB4)
SKIN, SKIN_LO, SKIN_HI = srgb(0xF6BBA8), srgb(0xC77A74), srgb(0xFFDDCC)
INK = srgb(0x141B2C)

MOUTH = s.strokes([([(-0.12, 1.315, 0.36), (-0.06, 1.29, 0.4), (0.01, 1.288, 0.41), (0.08, 1.305, 0.39), (0.135, 1.345, 0.35), (0.15, 1.375, 0.33)], 0.0068)])
BROW = s.strokes(mirror([([(0.065, 1.52, 0.37), (0.125, 1.568, 0.35), (0.235, 1.612, 0.28)], 0.0165)]))
FOLD = s.strokes(
    mirror(
        [
            ([(0.37, 0.62, 0.21), (0.33, 0.52, 0.28), (0.26, 0.47, 0.34)], 0.005),
            ([(0.3, 1.5, 0.2), (0.33, 1.46, 0.17)], 0.0045),
            ([(0.31, 1.25, 0.24), (0.34, 1.21, 0.2)], 0.0045),
            ([(0.17, 0.83, 0.42), (0.2, 0.79, 0.41)], 0.0045),
            ([(0.4, 0.7, 0.13), (0.42, 0.65, 0.12)], 0.0045),
        ]
    )
    + [([(-0.03, 1.12, 0.36), (0.0, 1.09, 0.37), (0.04, 1.125, 0.36)], 0.0045)]
)
SHINE = s.strokes([([(0.13, 1.68, 0.24), (0.19, 1.645, 0.23)], 0.011)])


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.2, 0.9, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(FUR, FUR_HI, hi * 0.6), FUR_LO, lo * 0.7)
    # a lighter belly
    belly = np.hypot(x / 0.3, (y - 0.72) / 0.36)
    out = mix(out, srgb(0x7288A2), col(smoothstep(1.05, 0.7, belly) * (z > 0.1)) * 0.55)
    inner = hollow() * col(y > 1.6)
    out = mix(out, mix(SKIN, SKIN_LO, col(smoothstep(1.74, 1.66, y)) * 0.7), inner)
    rim = np.maximum(np.hypot(ax - 0.318, y - 1.718) - 0.13, 0.62 - (ax * 0.4 + y * 0.35))
    out = mix(out, mix(SKIN, SKIN_HI, hi), cover(np.where(n[:, 2] > 0.1, rim, 1)) * (1 - inner))
    out = mix(out, mix(mix(SKIN, SKIN_HI, hi * 0.7), SKIN_LO, lo * 0.7), region('skin'))
    out = mix(out, mix(srgb(0xFFF4E8), srgb(0xC9A79C), lo * 0.7), region('claw'))
    # crystals: each flat side its own tone, a pale tip, bright edges where the sides meet
    ab = B - A
    t = np.clip(np.einsum('nij,ij->ni', p[:, None] - A[None], ab) / (ab**2).sum(1), 0, 1)
    far = np.linalg.norm(p[:, None] - A[None] - t[..., None] * ab[None], axis=2)
    which = far.argmin(1)
    up = t[np.arange(len(p)), which]
    base = np.array(CUTS)[TONE[which]]
    facet = 0.5 + 0.5 * np.sin(n @ (5.0, 7.0, 4.0) + which)
    light = np.clip(0.25 + 0.75 * (n @ (0.35, 0.8, 0.45)), 0, 1)
    gem = mix(base * 0.5, base, col(np.clip(0.35 + 0.9 * light, 0, 1)))
    gem = mix(gem, base * 0.35 + 0.65, col(facet**3 * 0.55 + 0.35 * smoothstep(0.55, 1.0, up)))
    gem = mix(gem, base * 0.42, col(smoothstep(0.35, 0.0, up)) * 0.55)
    out = mix(out, gem, region('gem'))
    nose = mix(srgb(0xF0788C), srgb(0xFFB3B8), hi)
    nose = mix(nose, srgb(0xFFD9DA), cover(star_field(p, NOSE + (0, 0.004, 0.03), (1, 0, 0), (0, 1, 0), 0.03)) * 0.6)
    out = mix(out, nose, region('nose'))
    blush = np.exp(-(((ax - 0.25) / 0.05) ** 2 + ((y - 1.36) / 0.035) ** 2)) * (z > 0.1)
    out = mix(out, srgb(0xE58AA0), col(blush) * 0.35)
    skin = region('fur')
    for lines, tone in ((MOUTH, INK), (BROW, INK), (FOLD, FUR_LO * 0.7)):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    out = mix(out, srgb(0xB9CDE0), cover(line_field(p, SHINE)) * skin * 0.8)
    for tag, others, tone in (
        ('gem', ('fur',), srgb(0x16263E)),
        ('nose', ('fur',), srgb(0x8A2C44)),
        ('claw', ('skin',), srgb(0x8A4A48)),
        ('skin', ('fur',), srgb(0x3A2A3C)),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, 0.0018 if tag == 'claw' else 0.003)) * 0.85)
    glow = region('gem')[:, 0] * (0.12 + 0.3 * smoothstep(0.4, 1.0, up))
    return s.finish(out, p, n, glow, depth=0.42, tint=(1.0, 0.95, 0.75))


s.save(
    colour,
    {
        'eyes': s.eyes((0.148, 1.445, 0.36), (0.104, 0.106), 0.8),
        'look': {
            'aspect': 0.104 / 0.106,
            'inner': (-0.62, 0.02),
            'top': (0.1, 0.52),
            'outer': (0.68, 0.36),
            'bottom': (0.0, -0.68),
            'round': 0.8,
            'white': '#ffffff',
            'iris': {'at': (-0.04, -0.02), 'r': (0.5, 0.58), 'dark': '#0c0a14', 'mid': '#2c1c34', 'light': '#8a5f9c'},
            'pupil': {'r': (0.34, 0.42), 'color': '#07060c'},
            'shine': (-0.17, 0.2, 0.2),
            'ink': '#0d1220',
            'lid': 0.17,
            'flick': (0.12, 0.12),
        },
    },
    cell=0.0068,
    focus=lambda c: (c[:, 1] > 1.2) & (c[:, 2] > 0.15),
)
