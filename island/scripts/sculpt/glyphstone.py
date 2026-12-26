"""Glyphstone: a golem stacked from kiln-fired clay tablets, soot-dark at the edges, with glazed runes pressed into it."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import Part  # noqa: E402
from studio import DRAFT, Studio, Tube, col, cover, line_field, mirror, mix, rot, smoothstep, srgb  # noqa: E402

RUNES = [
    [(0.3, 0.1, 0.3, 0.9), (0.3, 0.12, 0.72, 0.34, 0.3, 0.52)],
    [(0.5, 0.1, 0.5, 0.9), (0.5, 0.36, 0.78, 0.14), (0.5, 0.36, 0.22, 0.14)],
    [(0.28, 0.9, 0.28, 0.12, 0.72, 0.42, 0.72, 0.9)],
    [(0.5, 0.08, 0.8, 0.4, 0.24, 0.9), (0.5, 0.08, 0.2, 0.4, 0.76, 0.9)],
    [(0.3, 0.1, 0.3, 0.9), (0.3, 0.14, 0.72, 0.3), (0.3, 0.42, 0.72, 0.58)],
    [(0.68, 0.1, 0.32, 0.42, 0.68, 0.6, 0.32, 0.9)],
    [(0.5, 0.12, 0.78, 0.5, 0.5, 0.88, 0.22, 0.5, 0.5, 0.12), (0.5, 0.36, 0.5, 0.64)],
    [(0.3, 0.1, 0.3, 0.9), (0.72, 0.1, 0.72, 0.9), (0.3, 0.38, 0.72, 0.62)],
]
WAVES = np.random.default_rng(7).normal(size=(5, 3))


def lumps(q, size):
    """A quiet, even noise of about one."""
    return np.sum([np.sin(q @ w / size + i * 1.9) for i, w in enumerate(WAVES)], 0) / 2.6


class Golem(Studio):
    def weights(self, p, smooth=1):
        """Stone does not bend: hardly any sharing between the tablets."""
        return super().weights(p, smooth)


s = Golem('glyphstone')
rng = np.random.default_rng(23)


class Rune:
    """A sign pressed into a flat face; `size` is half its cell."""

    def __init__(self, k, at, n, size, up=(0, 1, 0), deep=0.0085):
        self.deep = deep
        self.at, self.size = np.array(at, dtype=float), size
        self.n = np.array(n, dtype=float) / np.linalg.norm(n)
        self.u = np.cross(up, self.n)
        self.u /= np.linalg.norm(self.u)
        self.v = np.cross(self.n, self.u)
        self.lines = [(np.array(line).reshape(-1, 2) - 0.5) * (2 * size, -2 * size) for line in RUNES[k]]

    def dist(self, p):
        """Distance to the middle of the stroke, seen straight on; 1 away from the face."""
        q = p - self.at
        x, y, z = q @ self.u, q @ self.v, q @ self.n
        out = np.ones(len(p), dtype=np.float32)
        near = (np.abs(z) < 0.045) & (np.abs(x) < self.size) & (np.abs(y) < self.size)
        if near.any():
            x, y = x[near], y[near]
            d = np.ones(len(x), dtype=np.float32)
            for line in self.lines:
                for a, b in zip(line[:-1], line[1:]):
                    e = b - a
                    t = np.clip(((x - a[0]) * e[0] + (y - a[1]) * e[1]) / (e @ e), 0, 1)
                    np.minimum(d, np.hypot(x - a[0] - e[0] * t, y - a[1] - e[1] * t), out=d)
            out[near] = d
        return out


STROKE = 0.0125
SLABS, CHIPS = [], []


class Slab(Part):
    """A tablet shaped by hand: soft corners, faces not quite even, some edges chipped, runes pressed in."""

    def __init__(self, c, half, bevel, bone, tone, turn=None, runes=(), chips=3):
        super().__init__(tag='clay', bones=[bone], k=0.004)
        self.c, self.h, self.b = np.array(c, dtype=np.float32), np.array(half, dtype=np.float32), bevel
        self.rot = np.eye(3, dtype=np.float32) if turn is None else np.array(turn, dtype=np.float32)
        self.tone, self.runes, self.seed = tone, runes, len(SLABS) * 1.7
        m = np.abs(self.rot) @ (self.h + 0.012)
        self.lo, self.hi = self.c - m, self.c + m
        self.chips = []
        for _ in range(chips):
            # on an edge: two of the three sides at their limit
            q = self.h * rng.choice((-1, 1), 3)
            free = rng.integers(3)
            q[free] *= rng.uniform(-0.8, 0.8)
            r = rng.uniform(0.03, 0.052) * min(1, self.h.min() / 0.08)
            self.chips.append((q * (1 + 0.012 / self.h), r))
        SLABS.append(self)

    def local(self, p):
        return (p - self.c) @ self.rot

    def broken(self, x, chip):
        """Distance to the hollow a chip left: a few flat breaks, not a bowl."""
        c, r = chip
        w = (x - c) + 0.005 * np.stack([lumps(x + i, 0.016) for i in range(3)], 1)
        turn = rot((np.sin(r * 900), 1, np.cos(r * 1700)), r * 260)
        a = np.abs(w @ turn)
        return np.maximum(a.max(1) * 1.1, a.sum(1) * 0.68) - r

    def dist(self, p):
        q = self.local(p)
        a = np.abs(q) - (self.h - self.b)
        d = np.linalg.norm(np.maximum(a, 0), axis=1) + np.minimum(a.max(1), 0) - self.b
        near = np.abs(d) < 0.05
        x = q[near]
        e = d[near] + 0.0032 * lumps(x + self.seed, 0.075) + 0.0011 * lumps(x - self.seed, 0.017)
        for chip in self.chips:
            cut = -self.broken(x, chip)
            h = np.maximum(0.006 - np.abs(e - cut), 0) / 0.006
            e = np.maximum(e, cut) + h * h * 0.0015
        for rune in self.runes:
            e = e + rune.deep * smoothstep(STROKE + 0.004, STROKE * 0.45, rune.dist(p[near]))
        d[near] = e
        return d


TERRA, ORANGE, BRICK, SAND = srgb(0xD9763C), srgb(0xEE9448), srgb(0xBC5530), srgb(0xF2B36E)
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)

# ---- trunk ----------------------------------------------------------------------------------------------------------------
s.ball((0, 0.62, 0), (0.235, 0.38, 0.165), ['spine'], 'soot', 0.004)
s.ball((0, 0.92, 0.02), (0.2, 0.08, 0.16), ['neck'], 'soot', 0.004)
s.add(Slab((0, 0.38, 0), (0.265, 0.083, 0.2), 0.04, 'hips', BRICK))
s.add(Slab((0, 0.555, 0.01), (0.32, 0.075, 0.235), 0.036, 'spine', ORANGE, rot(Y, 0.03) @ rot(Z, 0.02), chips=4))
CHEST = [Rune(k, (-0.243 + i * 0.162, 0.775, 0.275), Z, 0.088) for i, k in enumerate((0, 3, 5, 2))]
CHEST += [Rune(6, (0, 0.775, -0.255), (0, 0, -1), 0.105), Rune(1, (-0.18, 0.775, -0.255), (0, 0, -1), 0.078), Rune(4, (0.18, 0.775, -0.255), (0, 0, -1), 0.078)]
s.add(Slab((0, 0.77, 0.01), (0.38, 0.125, 0.265), 0.042, 'chest', TERRA, rot(Y, -0.02) @ rot(Z, -0.012), CHEST, chips=5))

# ---- head -----------------------------------------------------------------------------------------------------------------
HEAD = s.add(Slab((0, 1.115, 0.06), (0.33, 0.2, 0.285), 0.07, 'head', ORANGE, chips=0))
HEAD.chips = [(np.array(c), r) for c, r in (((0.332, 0.19, 0.1), 0.045), ((-0.335, -0.17, 0.12), 0.045), ((-0.2, 0.2, -0.29), 0.05), ((0.335, -0.12, -0.285), 0.055))]
s.add(Slab((0.0, 1.335, 0.03), (0.275, 0.058, 0.235), 0.036, 'head', TERRA, rot(X, 0.02) @ rot(Y, 0.05) @ rot(Z, 0.03), chips=4))
s.eyes((0.145, 1.13, 0.345), (0.084, 0.09), 1.0)
EYES = {(x, size): s.eye((x * 0.145, 1.13, 0.345), (0.084, 0.09), 1.0, *size) for x in (1, -1) for size in ((22, 16), (9, 7))}
s.eye = lambda at, size, turn, w=22, h=16: EYES[1 if at[0] > 0 else -1, (w, h)]
for x in (1, -1):
    # a rolled rim of clay round each eye, heavier above like a brow
    a = np.linspace(0, 2 * np.pi, 29)
    s.tube([(x * 0.145 + 0.094 * np.sin(b), 1.13 + 0.1 * np.cos(b), 0.343) for b in a], 0.0125 + 0.0055 * np.maximum(np.cos(a), 0) ** 2, ['head'], 'rim', 0.012, 41)
# chimney
CH = np.array((0.12, 0, -0.09))
s.tube([CH + (0, 1.37, 0), CH + (0, 1.45, 0), CH + (0, 1.49, 0)], [0.09, 0.076, 0.078], ['head'], 'pipe', 0.012, 12)
s.tube([CH + (0.072 * np.sin(b), 1.497, 0.072 * np.cos(b)) for b in np.linspace(0, 2 * np.pi, 21)], [0.0265] * 21, ['head'], 'mouth', 0.008, 33)
s.add(Tube([CH + (0, 1.45, 0), CH + (0, 1.6, 0)], [0.052, 0.055], n=4, tag='flue', bones=None, k=0.008, carve=True))


# ---- limbs ----------------------------------------------------------------------------------------------------------------
def limbs(sx, side):
    left = sx > 0
    f, h = f'fore{side}', f'hind{side}'
    s.ball((0.37 * sx, 0.87, 0.0), (0.09, 0.07, 0.1), [f'slab{side}'], 'soot', 0.004)
    tilt = rot(Z, -0.34 * sx)
    top = np.array((0.4 * sx, 0.93, 0)) + tilt @ (0, 0.07, 0)
    s.add(Slab((0.4 * sx, 0.93, 0.0), (0.145, 0.068, 0.19), 0.034, f'slab{side}', SAND, tilt, [Rune(5 if left else 0, top, tilt @ (0, 1, 0), 0.088, (0, 0, -1), 0.0025)]))
    s.tube([(0.42 * sx, 0.84, 0.01), (0.47 * sx, 0.72, 0.02), (0.525 * sx, 0.58, 0.035)], [0.088, 0.082, 0.082], [f + 'Upper'], 'soot', 0.004)
    s.add(Slab((0.485 * sx, 0.74, 0.02), (0.1, 0.083, 0.115), 0.036, f + 'Upper', BRICK, rot(Z, 0.3 * sx), chips=2))
    runes = [
        Rune(1 if left else 7, (0.555 * sx, 0.445, 0.255), (0.08 * sx, 0, 1), 0.095),
        Rune(6 if left else 3, (0.705 * sx, 0.455, 0.075), (sx, 0.06, 0), 0.095),
        Rune(2 if left else 4, (0.555 * sx, 0.296, 0.075), (0.02, -1, 0.02), 0.095, (0, 0, 1)),
    ]
    s.add(Slab((0.55 * sx, 0.445, 0.08), (0.155, 0.15, 0.175), 0.05, f + 'Paw', TERRA, rot(X, 0.05) @ rot(Y, 0.08 * sx) @ rot(Z, 0.06 * sx), runes, chips=3))
    s.add(Slab((0.4 * sx, 0.45, 0.17), (0.055, 0.075, 0.065), 0.034, f + 'Paw', ORANGE, rot(Y, 0.3 * sx), chips=1))
    s.tube([(0.165 * sx, 0.38, 0), (0.17 * sx, 0.14, 0)], [0.095, 0.09], [h + 'Upper'], 'soot', 0.004, 5)
    s.add(Slab((0.17 * sx, 0.24, 0.0), (0.115, 0.054, 0.125), 0.03, h + 'Lower', ORANGE, rot(Y, 0.05 * sx), chips=2))
    s.add(Slab((0.175 * sx, 0.091, 0.035), (0.135, 0.085, 0.175), 0.042, h + 'Paw', TERRA, chips=3))


s.both(limbs)
ALL_RUNES = [r for q in SLABS for r in q.runes]

# =======================================================================================================================
SOOT, CHAR = srgb(0x341A1A), srgb(0x5C2A20)
SMILE = s.strokes([([(0.098 * t, 0.957 + 0.043 * t * t, 0.345) for t in np.linspace(-1, 1, 15)], 0.0125)], even=True)
CRACKS = s.strokes(
    [
        ([(0.31, 1.29, 0.33), (0.25, 1.245, 0.345), (0.262, 1.21, 0.345), (0.225, 1.17, 0.345)], 0.0036),
        ([(0.25, 1.245, 0.345), (0.215, 1.25, 0.345)], 0.0026),
        ([(-0.33, 1.02, 0.27), (-0.332, 1.06, 0.2), (-0.332, 1.05, 0.14), (-0.332, 1.1, 0.08)], 0.0036),
        ([(-0.37, 0.88, 0.22), (-0.345, 0.85, 0.27), (-0.335, 0.8, 0.275), (-0.35, 0.74, 0.275)], 0.0034),
        ([(0.21, 0.62, 0.24), (0.17, 0.585, 0.245), (0.185, 0.55, 0.245), (0.15, 0.5, 0.24)], 0.0034),
        ([(0.1, 1.27, -0.225), (0.05, 1.19, -0.225), (0.07, 1.13, -0.225), (0.02, 1.04, -0.225), (0.03, 0.96, -0.225)], 0.0044),
        ([(0.05, 1.19, -0.225), (-0.02, 1.17, -0.225), (-0.05, 1.14, -0.225)], 0.003),
        ([(-0.15, 0.44, 0.2), (-0.12, 0.4, 0.2), (-0.14, 0.35, 0.2)], 0.0034),
        ([(0.2, 0.17, 0.2), (0.17, 0.12, 0.21), (0.18, 0.06, 0.21)], 0.0034),
        ([(-0.6, 0.58, 0.24), (-0.63, 0.53, 0.25), (-0.61, 0.5, 0.25)], 0.0034),
    ],
    even=False,
)


def wedges(q, face, width):
    """Rows of small signs pressed into a tablet's front with a reed, all of them different."""
    u, v = q[:, 0], q[:, 1]
    a, b = (u / 0.043) % 1 - 0.5, v / 0.043
    i, j = np.floor(u / 0.043), np.floor(b + 0.5)
    b = b - j
    turn = np.sin(i * 17.3 + j * 5.1)
    x, y = np.where(turn > 0.1, a, b), np.where(turn > 0.1, b, a)
    d = np.maximum(np.abs(x) - 0.26 * np.clip(0.55 - y * 1.5, 0, 1), np.abs(y) - 0.42)
    keep = (np.abs(u) < width) & (np.abs(j) <= 1) & (np.sin(i * 9.7) > -0.8) & face
    return np.where(keep, d * 0.043, 1)


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.95, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    glow = np.zeros(len(p))
    d = np.stack([np.linalg.norm(np.maximum(np.abs(q.local(p)) - q.h, 0), axis=1) for q in SLABS])
    which = d.argmin(0)
    tone, edge, grain = np.empty((len(p), 3)), np.empty(len(p)), np.empty(len(p))
    sign = np.ones(len(p))
    for i, q in enumerate(SLABS):
        on = which == i
        if not on.any():
            continue
        w = q.local(p[on])
        gap = np.sort(np.abs(w) - q.h, axis=1)
        edge[on] = gap[:, 1]  # how near the closest edge between two faces
        tone[on] = q.tone
        grain[on] = lumps(w * (1, 3.2, 1) + q.seed, 0.03) * 0.5 + lumps(w + q.seed, 0.012) * 0.3
        if i in (0, 1):
            sign[on] = wedges(w, w[:, 2] > q.h[2] - 0.02, q.h[0] - 0.06)
    # fired clay: bright in the middle of a face, scorched towards its edges, streaked by the hand that smoothed it
    wob = 0.012 * lumps(p, 0.05)
    out = tone * (1 + 0.07 * col(grain))
    out = mix(out, np.minimum(tone * 1.12 + 0.05, 1), hi * 0.35 + col(smoothstep(-0.05, -0.12, edge + wob)) * 0.22)
    out = mix(out, tone * srgb(0xC2604A), col(smoothstep(-0.062, -0.022, edge + wob)) * 0.6)
    out = mix(out, CHAR, col(smoothstep(-0.036, -0.004, edge + wob * 0.8)) * 0.82)
    out = mix(out, out * srgb(0xB07868), lo * 0.35)
    speck = lumps(p, 0.0036) * lumps(p + 3, 0.0085)
    out = mix(out, CHAR, col(smoothstep(1.05, 1.35, speck)) * 0.35)
    out = mix(out, srgb(0xFFD9A0), col(smoothstep(1.1, 1.4, -speck)) * 0.22)
    out = mix(out, CHAR, cover(sign) * 0.7)
    # chips show the paler clay inside
    chip = np.ones(len(p))
    for i, q in enumerate(SLABS):
        on = which == i
        if on.any():
            w = q.local(p[on])
            chip[on] = np.min([q.broken(w, k) for k in q.chips], 0)
    inside = cover(chip - 0.0035, 0.004)
    raw = mix(srgb(0xF0A06A), srgb(0xFFCB98), hi) * (1 + 0.08 * col(lumps(p, 0.012)))
    out = mix(out, CHAR * 0.8, cover(np.abs(chip - 0.0075) - 0.0022, 0.003) * 0.55)
    out = mix(out, raw, inside * 0.88)
    clay = region('clay', 0.02)

    # face
    blush = np.exp(-(((ax - 0.245) / 0.045) ** 2 + ((y - 1.02) / 0.028) ** 2)) * (z > 0.3)
    out = mix(out, srgb(0xF2603C), col(blush) * 0.8)
    out = mix(out, mix(srgb(0xD77A40), srgb(0xFFBE7C), hi) * (1 - 0.3 * lo), region('rim', 0.02))
    out = mix(out, SOOT * 0.8, cover(line_field(p, SMILE)))
    out = mix(out, CHAR * 0.7, cover(line_field(p, CRACKS)) * clay * 0.9)

    # chimney, black at the mouth and warm inside
    pipe = mix(BRICK * (1 + 0.05 * col(lumps(p, 0.03))), CHAR, col(smoothstep(1.43, 1.485, y)) * 0.85)
    out = mix(out, mix(pipe, srgb(0xE89060), hi * 0.2), region('pipe', 0.02))
    out = mix(out, mix(srgb(0x33191A), srgb(0x7A4A40), hi * 0.6), region('mouth', 0.02))
    flue = (np.hypot(x - CH[0], z - CH[2]) < 0.056) & (y > 1.4)
    deep = smoothstep(1.5, 1.455, y) * flue
    out = mix(out, mix(srgb(0x180B0D), srgb(0xFF7A22), col(deep)), col(flue))
    glow = np.maximum(glow, deep * 0.7)

    # the dark core, smouldering where the tablets part
    core = region('soot', 0.02)
    vein = np.abs(lumps(p, 0.045))
    ember = smoothstep(0.16, 0.02, vein)
    out = mix(out, mix(SOOT * (1 + 0.15 * col(lumps(p, 0.02))), srgb(0xF0621A), col(ember) * 0.85), core)
    glow = np.maximum(glow, core[:, 0] * ember * 0.55)

    # runes: a scorched groove, orange glaze, a hot line down the middle
    rune = np.min([r.dist(p) for r in ALL_RUNES], 0)
    out = mix(out, srgb(0x6E2214), cover(rune - STROKE * 1.55, 0.003) * 0.9)
    out = mix(out, srgb(0xFF8C1E), cover(rune - STROKE * 0.98, 0.002))
    out = mix(out, srgb(0xFFE88C), col(smoothstep(STROKE * 0.8, STROKE * 0.2, rune)))
    glow = np.maximum(glow, smoothstep(STROKE * 1.1, STROKE * 0.6, rune) * 0.62)
    return s.finish(out, p, n, glow, depth=0.55, tint=(0.8, 1.0, 1.0))


s.save(
    colour,
    {
        'eyes': [EYES[1, (22, 16)], EYES[-1, (22, 16)]],
        'look': {
            'aspect': 0.084 / 0.09,
            'inner': (-0.8, 0.0),
            'top': (0.0, 0.84),
            'outer': (0.8, 0.0),
            'bottom': (0.0, -0.84),
            'round': 1.0,
            'white': '#3a1512',
            'iris': {'at': (0.0, 0.0), 'r': (0.7, 0.74), 'dark': '#e2560e', 'mid': '#ff9a1c', 'light': '#ffd447'},
            'pupil': {'r': (0.36, 0.4), 'color': '#fff0a0'},
            'shine': (-0.26, 0.32, 0.13),
            'ink': '#2a1012',
            'lid': 0.05,
            'flick': (0.0, 0.0),
            'lashes': 0,
        },
    },
    cell=0.0055,
    size=1400 if DRAFT else 2048,
    triangles=52000,
    focus=lambda c: (c[:, 1] > 0.93) & (c[:, 2] > 0.3),
)
