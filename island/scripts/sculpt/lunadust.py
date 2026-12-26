"""Lunadust, after moonMoth.png: a plump cream moth in a double ruff, with the night sky on its wings and feathers for antennae."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import DRAFT, Studio, col, cover, line_field, mirror, mix, seam, smoothstep, spline, srgb  # noqa: E402
from kit import Part  # noqa: E402

s = Studio('lunadust')
H = ['head']

# ---- body ---------------------------------------------------------------------------------------------------------------
s.ball((0, 0.325, 0), (0.262, 0.25, 0.235), ['hips'], k=0.06)
s.ball((0, 0.47, 0), (0.215, 0.18, 0.19), ['spine', 'chest'], k=0.07)
s.tube([(0, 0.29, -0.15), (0, 0.26, -0.27), (0, 0.235, -0.335)], [0.135, 0.095, 0.04], ['tail1'], k=0.05, n=12)
for x, y, z, r in ((0.0, 0.2, -0.39, 0.06), (0.06, 0.215, -0.36, 0.055), (-0.06, 0.215, -0.36, 0.055)):
    s.fur([(x * 0.6, 0.27, -0.26), (x, 0.24, -0.33), (x * 1.3, y, z)], r, ['tail1'], normal=(x, 1, -0.4), k=0.022, waist=0.7)

def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.tube([(0.185 * sx, 0.485, 0.09), (0.232 * sx, 0.4, 0.175), (0.2 * sx, 0.355, 0.25)], [0.06, 0.052, 0.045], f, k=0.026, n=16)
    s.ball((0.193 * sx, 0.352, 0.258), (0.049, 0.046, 0.046), [f[2]], 'mitt', 0.02)
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.tube([(0.11 * sx, 0.19, 0.03), (0.12 * sx, 0.085, 0.055)], [0.085, 0.06], h[:2], k=0.035, n=6)
    toes.extend(s.paw(0.122 * sx, 0.07, h[2], 0.057, 'mitt'))


toes = []
s.both(limbs)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 0.895, 0.03), (0.312, 0.262, 0.262), H)
s.ball((0, 0.8, 0.08), (0.29, 0.16, 0.225), H, k=0.07)
s.ball((0, 0.797, 0.275), (0.075, 0.05, 0.05), H, k=0.05)
s.ball((0, 0.735, 0.225), (0.055, 0.025, 0.035), ['jaw'], k=0.03)
s.ball((0, 0.818, 0.325), (0.019, 0.0135, 0.012), H, 'nose', 0.003)


def face(sx, side):
    n = (0.35 * sx, 0.1, 1)
    for a, b, c, r in (
        ((0.2, 0.89, 0.05), (0.305, 0.86, 0.04), (0.39, 0.845, 0.01), 0.085),
        ((0.2, 0.82, 0.07), (0.3, 0.775, 0.065), (0.375, 0.735, 0.04), 0.085),
        ((0.17, 0.77, 0.1), (0.25, 0.71, 0.11), (0.305, 0.655, 0.095), 0.078),
        ((0.2, 0.86, -0.05), (0.29, 0.81, -0.09), (0.345, 0.765, -0.13), 0.085),
        ((0.12, 0.8, -0.13), (0.17, 0.725, -0.18), (0.2, 0.655, -0.21), 0.085),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, H, normal=n, k=0.026, waist=0.68)


s.both(face)
s.fur([(0, 0.82, -0.16), (0, 0.73, -0.21), (0.005, 0.65, -0.24)], 0.085, H, normal=(0, 0.2, -1), k=0.026, waist=0.7)
for x0, x1, x2, y1, y2, z, r in ((-0.03, -0.065, -0.115, 1.185, 1.235, 0.13, 0.046), (0.0, 0.008, 0.04, 1.205, 1.295, 0.15, 0.052), (0.035, 0.08, 0.13, 1.18, 1.22, 0.125, 0.042), (0.0, -0.015, -0.04, 1.2, 1.26, 0.07, 0.045)):
    s.fur([(x0, 1.09, z - 0.015), (x1, y1, z + 0.015), (x2, y2, z - 0.005)], r, H, k=0.02, waist=0.7)

# ---- the ruff: three rows of soft locks ---------------------------------------------------------------------------------------
for row, (count, y, long, wide, r0, spread, tag) in enumerate(((17, 0.585, 0.2, 0.06, 0.15, 0.15, 'under'), (15, 0.645, 0.185, 0.064, 0.15, 0.165, 'ruff'), (13, 0.7, 0.14, 0.064, 0.13, 0.17, 'ruff'))):
    for i in range(count):
        a = (i + 0.5 * (row % 2)) * 2 * np.pi / count + 0.0
        d = np.array((np.sin(a), 0, np.cos(a) * 0.95))
        o = np.array((0, 0, 0.012))
        wag = 1 + 0.1 * np.sin(i * 2.7 + row)
        # Tucked in at the sides and behind, where the lower wings sweep past in the attacks.
        reach = spread * (1 - 0.42 * float(smoothstep(0.1, -0.35, d[2])))
        s.tube(
            [o + d * r0 + (0, y, 0), o + d * (r0 + reach * 0.62) + (0, y - 0.018, 0), o + d * (r0 + reach) + (0, y - long * 0.6 * wag, 0), o + d * (r0 + reach * 0.94) + (0, y - long * wag, 0)],
            [wide * 0.8, wide, wide * 0.82, 0.006],
            ['chest'], tag, 0.005, 20, flat=0.6, normal=d + (0, 0.55, 0),
        )
LOCKS = [q for q in s.parts if q.tag in ('ruff', 'under')]

# ---- wings -----------------------------------------------------------------------------------------------------------------
# Each is drawn flat on a plane of 512 units, x outwards and y down, as in the light model, and then set on the body.


def bezier(path, n=7):
    """A closed outline from a start and cubic (3 points) or quadratic (2 points) steps."""
    out, cur = [], np.array(path[0], dtype=float)
    for step in path[1:]:
        q = [cur, *[np.array(v, dtype=float) for v in step]]
        for t in np.linspace(0, 1, n, endpoint=False):
            pts = q
            while len(pts) > 1:
                pts = [a + (b - a) * t for a, b in zip(pts[:-1], pts[1:])]
            out.append(pts[0])
        cur = q[-1]
    return np.array(out)


UP = bezier(
    [(22, 372), ((90, 250), (220, 90), (372, 34)), ((430, 14), (486, 30), (490, 84)), ((500, 128), (474, 168)), ((492, 214), (456, 252)), ((466, 302), (420, 330)), ((418, 380), (364, 392)), ((340, 430), (288, 420)), ((200, 432), (90, 430), (22, 372))]
)
LOW = bezier(
    [(24, 92), ((140, 30), (300, 26), (420, 70)), ((484, 100), (470, 162)), ((492, 214), (450, 254)), ((456, 308), (404, 330)), ((392, 384), (334, 384)), ((300, 426), (248, 402)), ((200, 424), (168, 372)), ((110, 300), (50, 190), (24, 92))]
)


def outline_distance(o, u, v):
    """Signed distance in the drawing, negative inside."""
    best, inside = np.full(len(u), 1e3, dtype=np.float32), np.zeros(len(u), dtype=bool)
    for (ax, ay), (bx, by) in zip(o, np.roll(o, -1, 0)):
        ex, ey, wx, wy = bx - ax, by - ay, u - ax, v - ay
        t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12), 0, 1)
        np.minimum(best, np.hypot(wx - ex * t, wy - ey * t), out=best)
        if ey != 0:
            inside ^= ((ay > v) != (by > v)) & (wx < ex * wy / ey)
    return np.where(inside, -best, best)


class Wing(Part):
    """A cambered membrane with raised veins, thickest at its root."""

    def __init__(self, sx, shape, root, at, scale, sweep, tilt, veins, thick, **kw):
        super().__init__(**kw)
        self.sx, self.o, self.root, self.at = sx, shape, np.array(root, dtype=float), np.array(at, dtype=float)
        self.scale, self.sweep, self.tilt, self.thick = scale, sweep, tilt, thick
        self.veins = []
        for c in veins:
            q = [self.root, *[np.array(v, dtype=float) for v in c]]
            line = [(1 - t) ** 3 * q[0] + 3 * (1 - t) ** 2 * t * q[1] + 3 * (1 - t) * t * t * q[2] + t**3 * q[3] for t in np.linspace(0, 1, 13)]
            self.veins.append(np.array(line))
        w = self.place(self.o)
        self.lo, self.hi = (w.min(0) - 0.03).astype(np.float32), (w.max(0) + 0.03).astype(np.float32)
        self.slope = np.sqrt(1 + sweep * sweep + tilt * tilt)

    def camber(self, x):
        return 0.07 * np.sin(np.pi * np.clip(x / 1.1, 0, 1))

    def place(self, uv):
        x, y = (uv[:, 0] - self.root[0]) * self.scale, (self.root[1] - uv[:, 1]) * self.scale
        return np.column_stack([self.sx * (self.at[0] + x), self.at[1] + y, self.at[2] - self.sweep * x - self.tilt * y + self.camber(x)])

    def draw(self, p):
        """Drawing coordinates, and the depth off the sheet."""
        x, y = p[:, 0] * self.sx - self.at[0], p[:, 1] - self.at[1]
        off = (p[:, 2] - (self.at[2] - self.sweep * x - self.tilt * y + self.camber(x))) / self.slope
        return self.root[0] + x / self.scale, self.root[1] - y / self.scale, off

    def vein(self, u, v):
        best = np.full(len(u), 1e3, dtype=np.float32)
        for line in self.veins:
            for i, (a, b) in enumerate(zip(line[:-1], line[1:])):
                e = b - a
                t = np.clip(((u - a[0]) * e[0] + (v - a[1]) * e[1]) / (e @ e + 1e-9), 0, 1)
                np.minimum(best, np.hypot(u - a[0] - e[0] * t, v - a[1] - e[1] * t) + 0.55 * i, out=best)
        return best

    def dist(self, p):
        u, v, off = self.draw(p)
        out = np.abs(off) - self.thick
        near = out < 0.045  # further off the sheet only the sign matters
        if near.any():
            out[near] = self.close(u[near], v[near], off[near])
        return out

    def close(self, u, v, off):
        flat = outline_distance(self.o, u, v) * self.scale
        r = np.hypot(u - self.root[0], v - self.root[1]) * self.scale
        ridge = 0.0035 * np.exp(-((self.vein(u, v) * self.scale / 0.009) ** 2))
        thick = self.thick + 0.016 * np.exp(-r / 0.11) + ridge
        a, b = flat + thick, np.abs(off) - thick
        return np.where((a > 0) & (b > -thick), np.hypot(a, b + thick) - thick, np.maximum(a - thick, b))


VEINS_UP = [((120, 250), (260, 130), (440, 70)), ((150, 300), (300, 240), (470, 190)), ((150, 360), (280, 330), (430, 310)), ((130, 390), (220, 400), (330, 400))]
VEINS_LOW = [((140, 90), (300, 90), (450, 130)), ((120, 150), (260, 230), (420, 300)), ((80, 180), (160, 290), (270, 390))]
WINGS = {}


def wing(sx, side):
    WINGS[sx, 'up'] = s.add(Wing(sx, UP, (22, 372), (0.1, 0.68, -0.18), 0.00232, 0.2, 0.34, VEINS_UP, 0.0062, tag='up', bones=[f'wing{side}{i}' for i in (1, 2, 3)], k=0.006))
    WINGS[sx, 'low'] = s.add(Wing(sx, LOW, (24, 92), (0.09, 0.6, -0.21), 0.00182, 0.26, 0.2, VEINS_LOW, 0.0062, tag='low', bones=[f'low{side}{i}' for i in (1, 2)], k=0.006))
    # fluff where the wings leave the back
    s.tube([(0.06 * sx, 0.67, -0.13), (0.13 * sx, 0.69, -0.19)], [0.06, 0.035], ['chest'], k=0.02, n=6)
    s.tube([(0.05 * sx, 0.6, -0.15), (0.12 * sx, 0.58, -0.215)], [0.055, 0.03], ['chest'], k=0.02, n=6)


s.both(wing)

# ---- antennae: two feathers --------------------------------------------------------------------------------------------------
STEM = []


def feather(sx, side):
    e = [f'ear{side}1', f'ear{side}2']
    pts = [np.array((sx * (0.115 + 0.3 * t + 0.1 * t * t), 1.085 + 0.62 * t - 0.16 * t * t, 0.1 - 0.06 * t)) for t in np.linspace(0, 1, 7)]
    s.ball((0.115 * sx, 1.09, 0.1), (0.04, 0.04, 0.04), H, k=0.025)
    line, _ = spline(pts, [1] * 7, 41)
    face = np.array((sx * 0.12, 0.28, 0.95))
    face /= np.linalg.norm(face)
    s.tube(pts, [0.021, 0.017, 0.015, 0.013, 0.011, 0.009, 0.006], e, 'stem', 0.008, 30)
    for i, t in enumerate(np.linspace(0.13, 0.97, 11)):
        a = line[int(t * 40)]
        d = line[min(int(t * 40) + 1, 40)] - line[int(t * 40) - 1]
        d /= np.linalg.norm(d)
        x = np.cross(face, d)
        wide = 0.115 * np.sin(np.pi * min(1, 0.12 + t * 0.86)) ** 0.7
        for k in (-1, 1):
            way = x * k * 0.85 + d * 0.62
            tip = a + way * wide * 1.15 - face * 0.012
            s.tube([a, a + way * wide * 0.62 + face * 0.008, tip], [0.017, 0.027, 0.004], [e[0] if t < 0.33 else e[1]] if abs(t - 0.4) > 0.15 else e, 'plume', 0.009, 12, flat=0.42, normal=face)
    s.tube([line[37], line[40], line[40] + (line[40] - line[37]) * 1.1], [0.012, 0.024, 0.003], [e[1]], 'plume', 0.008, 10, flat=0.45, normal=face)


s.both(feather)

# =======================================================================================================================
FUR, FUR_LO, FUR_HI = srgb(0xF9E3C0), srgb(0xCDA3A6), srgb(0xFFF6E2)
RUFF, RUFF_LO = srgb(0xFFF6E4), srgb(0xC9A9C4)
SKY, SKY_LO, SKY_HI = srgb(0x2C3A92), srgb(0x131A50), srgb(0x5563C6)
DUSK, DUSK_LO, DUSK_HI = srgb(0x4A3A9C), srgb(0x211858), srgb(0x7664CC)
HEM, HEM_HI = srgb(0xB9A6F0), srgb(0xF0EAFF)
MOON = srgb(0xFFF0B4)
INK = srgb(0x2A1C40)

TOES = s.strokes(toes)
LIPS = s.strokes([([(0, 0.803, 0.335), (0, 0.787, 0.33)], 0.0028)] + mirror([([(0, 0.787, 0.33), (0.022, 0.772, 0.325), (0.05, 0.777, 0.31), (0.066, 0.794, 0.3)], 0.0044)]))
BROW = s.strokes(mirror([([(0.095, 1.038, 0.27), (0.14, 1.056, 0.25), (0.188, 1.045, 0.22)], 0.0062)]))
HAIR = s.strokes(
    mirror([([(0.235, 0.895, 0.19), (0.27, 0.885, 0.15)], 0.0034), ([(0.2, 0.3, 0.13), (0.195, 0.24, 0.14)], 0.0034), ([(0.235, 0.35, 0.05), (0.235, 0.29, 0.05)], 0.0034)])
    + [([(x - 0.02, y + 0.012, 0.24), (x, y - 0.006, 0.24), (x + 0.02, y + 0.012, 0.24)], 0.003) for x, y in ((0, 0.33), (-0.06, 0.3), (0.06, 0.3), (0, 0.265), (-0.055, 0.235), (0.055, 0.235), (0, 0.2))]
    + [([(0.0, 1.14, 0.19), (0.004, 1.205, 0.18)], 0.0036)]
)
MARKS = {
    'up': ((318, 200, 70, 0.35), ((408, 92, 23), (230, 300, 20), (420, 236, 16), (262, 158, 13), (352, 326, 15), (150, 336, 11), (372, 140, 7), (196, 236, 8), (300, 316, 7))),
    'low': ((292, 190, 54, 0.6), ((398, 142, 18), (380, 262, 16), (236, 306, 16), (170, 160, 13), (318, 306, 8), (208, 232, 8))),
}


def night(kind, u, v):
    """The moon and the stars painted on a wing: signed distance in drawing units."""
    (mx, my, r, turn), stars = MARKS[kind]
    c, q = np.cos(-turn), np.sin(-turn)
    a, b = (u - mx) * c - (v - my) * q, (u - mx) * q + (v - my) * c
    best = np.maximum(np.hypot(a, b) - r, r * 0.88 - np.hypot(a - r * 0.52, b))
    for x, y, w in stars:
        a, b = np.abs(u - x), np.abs(v - y)
        # four points with hollow sides
        best = np.minimum(best, ((np.sqrt(a / w) + np.sqrt(b / w)) ** 2 * w - w) * 0.45)
    return best


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.85, n[:, 1] * 0.8 + n[:, 2] * 0.35))
    lo = col(smoothstep(-0.05, 0.85, -n[:, 1]))
    out = mix(mix(FUR, FUR_HI, hi * 0.75), FUR_LO, lo * 0.55)
    out = mix(out, FUR_LO, col(smoothstep(0.0, -0.25, z) * (y < 0.5)) * 0.25)
    skin = region('fur')
    blush = np.exp(-(((ax - 0.205) / 0.045) ** 2 + ((y - 0.8) / 0.03) ** 2)) * (z > 0.12)
    out = mix(out, srgb(0xFF8E90), col(blush) * 0.55)
    # breast: a paler patch of scales
    out = mix(out, FUR_HI, col(np.exp(-((ax / 0.13) ** 2) - ((y - 0.28) / 0.12) ** 2) * (z > 0.1)) * 0.6)
    # ruff
    _, along, off = s.strands(p, LOCKS)
    lock = mix(mix(RUFF, srgb(0xFFFFFF), hi * 0.7), RUFF_LO, col(smoothstep(0.55, 0.1, along)) * 0.75 + lo * 0.35)
    lock = mix(lock, RUFF_LO, cover(off - 0.0016) * col((along > 0.35) & (along < 0.85)) * 0.55)
    out = mix(out, lock, region('ruff', 0.02))
    out = mix(out, mix(lock, srgb(0xD0AED0), 0.55), region('under', 0.02))
    out = mix(out, mix(mix(srgb(0xF6C9B4), srgb(0xFFE8D6), hi), srgb(0xC98F9A), lo * 0.6), region('mitt', 0.02))
    # antennae: lilac at the foot, cream at the tip
    rise = col(smoothstep(1.1, 1.42, y))
    plume = mix(mix(srgb(0xB4A2E6), srgb(0xF3E6F4), rise), srgb(0xFFF8E4), rise * hi)
    out = mix(out, plume, region('plume', 0.03))
    out = mix(out, mix(srgb(0x7E68C0), srgb(0xC9B5DE), rise), region('stem', 0.03))
    glow = np.zeros(len(p))
    front = n[:, 2] > 0
    for kind, base, base_lo, base_hi in (('low', DUSK, DUSK_LO, DUSK_HI), ('up', SKY, SKY_LO, SKY_HI)):
        on = region(kind, 0.02)
        if not on.any():
            continue
        side = np.where(x > 0, 1, -1)
        for sx in (1, -1):
            i = np.where((side == sx) & (on[:, 0] > 0))[0]
            if not len(i):
                continue
            w = WINGS[sx, kind]
            u, v, _ = w.draw(p[i])
            rim = -outline_distance(w.o, u, v)
            r = np.hypot(u - w.root[0], v - w.root[1])
            skyc = mix(mix(base_lo, base, col(smoothstep(500, 230, r))), base_hi, col(smoothstep(210, 20, r)) * 0.55)
            vein = w.vein(u, v)
            skyc = mix(skyc, base_hi, col(np.exp(-((vein / 15) ** 2))) * 0.32)
            skyc = mix(skyc, base_lo * 0.55, cover(vein - 2.6, 0.9) * 0.9)
            # scalloped hem, two tones, left off near the body
            far = smoothstep(130, 260, r)
            hem = cover(rim - 38 * far, 2.0)
            skyc = mix(skyc, base_lo * 0.6, cover(rim - 43 * far, 3.5) * col(far) * 0.6)
            skyc = mix(skyc, HEM, hem * col(far))
            skyc = mix(skyc, HEM_HI, cover(rim - 20 * far, 2.5) * col(far))
            star = night(kind, u, v)
            lit = cover(star, 1.2)
            skyc = mix(skyc, base_hi, col(np.exp(-np.maximum(star, 0) / 9)) * 0.38 * (1 - hem * col(far)))
            skyc = mix(skyc, mix(MOON, srgb(0xFFFFFF), 0.25), lit)
            out[i] = mix(out[i], skyc, on[i])
            glow[i] = np.maximum(glow[i], (lit * on[i])[:, 0] * np.where(front[i], 0.85, 0.6))
    for lines, tone in ((LIPS, INK), (BROW, srgb(0x9C7A8C)), (HAIR, srgb(0xC49CA6)), (TOES, srgb(0xA2687C))):
        out = mix(out, tone, cover(line_field(p, lines)) * np.maximum(skin, region('mitt', 0.02)))
    out = mix(out, mix(srgb(0xEE8088), srgb(0xFFC0B8), hi), region('nose'))
    for tag, others, tone, w in (
        ('ruff', ('fur', 'under'), srgb(0x8A6A94), 0.0026),
        ('under', ('fur',), srgb(0x8A6A94), 0.0026),
        ('up', ('low',), SKY_LO * 0.6, 0.0022),
        ('low', ('up',), DUSK_LO * 0.6, 0.0022),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, w)) * 0.7)
    return s.finish(out, p, n, glow, depth=0.36, tint=(0.8, 1.0, 0.6))


s.save(
    colour,
    {
        'eyes': s.eyes((0.142, 0.885, 0.26), (0.122, 0.146), 0.8),
        'look': {
            'aspect': 0.122 / 0.146,
            'inner': (-0.64, -0.04),
            'top': (0.0, 0.7),
            'outer': (0.68, 0.06),
            'bottom': (0.0, -0.72),
            'round': 0.95,
            'white': '#f5ecff',
            'iris': {'at': (0.0, -0.03), 'r': (0.63, 0.72), 'dark': '#22124a', 'mid': '#5a34a8', 'light': '#c79cff'},
            'pupil': {'r': (0.36, 0.46), 'color': '#120726'},
            'shine': (-0.18, 0.28, 0.22),
            'ink': '#1b1033',
            'lid': 0.13,
            'flick': (0.2, 0.12),
            'lashes': 2,
        },
    },
    cell=0.0055,
    size=1400 if DRAFT else 2048,
    triangles=56000,
    focus=lambda c: (c[:, 1] > 0.7) & (c[:, 2] > 0.12) & (c[:, 1] < 1.08),
)
