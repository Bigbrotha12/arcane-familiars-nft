"""Quillcoil: a small sea serpent with a feather quill on its head, reading glasses and letters down its neck."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import DRAFT, Sheet, Studio, col, cover, line_field, mirror, mix, seam, smoothstep, spline, srgb  # noqa: E402

# ---- the coil, as in src/creatures/archiveShape.ts: an open arc that its bones wind up -----------------------------------------
COUNT, STEP = 12, 0.235


def thick(t):
    return 0.142 * (1 - t * 0.93) ** 0.7 + 0.012


JOINTS = [np.array((0, 0, 0.3))]
for k in range(COUNT):
    a = 1.2 - k * 0.27
    JOINTS.append(JOINTS[-1] + np.array((np.sin(a), 0, -np.cos(a))) * STEP)
JOINTS = np.array(JOINTS)
JOINTS[:, 1] = [thick(i / COUNT) + 0.004 for i in range(COUNT + 1)]
FINE = 6
LINE, GIRTH = spline(JOINTS, [thick(i / COUNT) for i in range(COUNT + 1)], COUNT * FINE + 1, True)
WAY = np.gradient(LINE, axis=0)
WAY /= np.linalg.norm(WAY, axis=1, keepdims=True)
COILS = [f'coil{i + 1}' for i in range(COUNT)]


class Serpent(Studio):
    def chain_share(self, q, idx):
        """A curled chain has no planes to split it by: go by the way along the body instead."""
        if idx[0] != self.bone['coil1']:
            return super().chain_share(q, idx)
        at = along_coil(q)[0]
        joint = np.clip(np.round(at), 1, COUNT - 1).astype(int)
        past = smoothstep(-0.46, 0.46, at - joint)
        out = np.zeros((len(q), COUNT), dtype=np.float32)
        rows = np.arange(len(q))
        out[rows, joint - 1] = 1 - past
        out[rows, joint] = past
        return out


def along_coil(p):
    """Way along the body in pieces (0..12), and the angle round it: 0 on the back, half a turn on the belly."""
    at, ang = np.empty(len(p), dtype=np.float32), np.empty(len(p), dtype=np.float32)
    for i in range(0, len(p), 20000):
        x = p[i : i + 20000]
        near = np.argmin(((x[:, None] - LINE[None]) ** 2).sum(-1), 1)
        off = x - LINE[near]
        w = WAY[near]
        at[i : i + 20000] = np.clip(near / FINE + (off * w).sum(1) / STEP, 0, COUNT)
        side = np.cross(w, (0, 1, 0))
        ang[i : i + 20000] = np.arctan2((off * side).sum(1), off[:, 1])
    return at, ang


s = Serpent('quillcoil')
H = ['head']

# ---- body ---------------------------------------------------------------------------------------------------------------
for i in range(0, COUNT, 3):
    j = slice(i * FINE, (i + 3) * FINE + 1)
    s.tube(LINE[j], GIRTH[j], COILS, 'fur', 0.05 if i == 0 else 1e-4, 3 * FINE + 1, straight=True)
NECK = [(0, 0.15, 0.285), (0, 0.3, 0.262), (0, 0.45, 0.215), (0, 0.6, 0.15), (0, 0.75, 0.132), (0, 0.92, 0.14)]
s.tube(NECK, [0.15, 0.149, 0.143, 0.134, 0.126, 0.124], ['hips', 'spine', 'chest', 'neck'], k=0.05, n=30)


def fan(at, out_way, up_way, long, tall, bone, rays, thin, tag='fin', bow=0.0):
    """A webbed fin: `rays` as (angle, length) from the root, the web hanging in curves between their tips."""
    u, v = np.array(out_way, dtype=float), np.array(up_way, dtype=float)
    u /= np.linalg.norm(u)
    v -= u * (u @ v)
    v /= np.linalg.norm(v)
    tips = np.array([(np.cos(a) * r * long, np.sin(a) * r * tall) for a, r in rays])
    edge = [np.array((-0.02, 0.018))]
    for a, b in zip(tips[:-1], tips[1:]):
        for t in np.linspace(0, 1, 7, endpoint=False):
            m = (a + b) / 2 * 0.8
            edge.append((1 - t) ** 2 * a + 2 * (1 - t) * t * m + t * t * b)
    edge += [tips[-1], np.array((-0.02, -0.018))]
    s.add(Sheet(at, u, v, np.array(edge), thin, bow, tag=tag, bones=bone, k=0.004))
    a = np.array(at, dtype=float)
    n = np.cross(u, v)
    for x, y in tips:
        d = u * x + v * y
        lift = n * bow * (x * x + y * y) / max(np.abs(np.array(edge)).max() ** 2, 1e-6)
        s.tube([a - d * 0.05, a + d * 0.55 + lift * 0.3, a + d * 1.02 + lift], [thin * 3.2, thin * 2.2, thin * 0.9], bone, 'ray', 0.006, 12, straight=True)


# fins along the back, small towards the tail
for i in (1, 3, 5, 7, 9):
    f = i * FINE + 3
    h = 0.15 - i * 0.008
    top = LINE[f] + (0, GIRTH[f] - 0.012, 0)
    fan(top, WAY[f] * 0.75 + (0, 0.72, 0), (0, 1, 0) - WAY[f] * 0.9, h, h, [COILS[i]], [(0.62, 0.92), (0.08, 1.0), (-0.55, 0.85)], 0.0062)
# a forked fin at the tip of the tail
end, w = LINE[-1], WAY[-1]
across = np.cross(w, (0, 1, 0))
fan(end - w * 0.05, w, across, 0.25, 0.25, [COILS[-1]], [(0.78, 1.0), (0.3, 0.72), (-0.3, 0.72), (-0.78, 1.0)], 0.0085)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.09, 0.15), (0.285, 0.235, 0.255), H)
s.ball((0, 0.968, 0.31), (0.203, 0.11, 0.21), H, k=0.07)
s.ball((0, 0.895, 0.288), (0.168, 0.058, 0.19), ['jaw'], k=0.03)
for x in (1, -1):
    s.ball((0.17 * x, 0.985, 0.2), (0.115, 0.1, 0.135), H, k=0.05)
    s.ball((0.058 * x, 1.022, 0.485), (0.03, 0.02, 0.028), H, k=0.026)
EYES = {}
AT, WIDE = (0.146, 1.112, 0.38), (0.1, 0.12)
for x in (1, -1):  # before the glasses are there, or the sheets would bend round them
    for size in ((22, 16), (9, 7)):
        EYES[x, size] = s.eye((x * AT[0], AT[1], AT[2]), WIDE, 0.8, *size)
s.eye = lambda at, size, turn, w=22, h=16: EYES[1 if at[0] > 0 else -1, (w, h)]


def sides(sx, side):
    s.tube([(0.115 * sx, 1.26, 0.09), (0.155 * sx, 1.36, 0.05), (0.165 * sx, 1.425, -0.01), (0.15 * sx, 1.468, -0.075)], [0.05, 0.041, 0.028, 0.008], H, 'horn', 0.014, 20)
    root = (0.225 * sx, 1.09, 0.11)
    e = [f'ear{side}1', f'ear{side}2']
    fan(root, (0.34 * sx, 0.08, -0.135), (-0.1 * sx, 1, 0.05), 0.38, 0.38, e, [(0.72, 0.98), (0.27, 0.93), (-0.14, 0.93), (-0.58, 0.9)], 0.0062, bow=-0.03 * sx)
    # small scales standing up behind the cheek
    for y, z, r in ((1.0, 0.03, 0.05), (0.95, 0.09, 0.045)):
        s.fur([(0.2 * sx, y, z + 0.04), (0.27 * sx, y - 0.012, z), (0.315 * sx, y - 0.035, z - 0.05)], r, H, 'fur', 0.02, 0.5, (0.3 * sx, 0.5, 1), waist=0.7)


s.both(sides)

# ---- quill: a feather with a vane on each side of its shaft -----------------------------------------------------------------------
Q = np.array([(0.05 * t + 0.17 * t * t, 1.25 + 0.8 * t - 0.2 * t * t, 0.03 - 0.12 * t - 0.42 * t * t) for t in np.linspace(0, 1, 41)])
QW = np.gradient(Q, axis=0)
QW /= np.linalg.norm(QW, axis=1, keepdims=True)
QX = np.array((0.86, 0, 0.5)) - QW * (QW @ (0.86, 0, 0.5))[:, None]
QX /= np.linalg.norm(QX, axis=1, keepdims=True)
QN = np.cross(QX, QW)
QLONG = np.linalg.norm(np.diff(Q, axis=0), axis=1).sum()


def curve(*steps):
    out = []
    for q in steps:
        for t in np.linspace(0, 1, 8, endpoint=False):
            pts = [np.array(v, dtype=float) for v in q]
            while len(pts) > 1:
                pts = [a + (b - a) * t for a, b in zip(pts[:-1], pts[1:])]
            out.append(pts[0])
    return np.array(out)


# drawn as in the light model on 512 x 1024, foot at the bottom
VANE = curve(
    ((256, 890), (90, 850), (40, 640), (62, 500)),
    ((62, 500), (110, 520)),
    ((110, 520), (56, 440)),
    ((56, 440), (62, 400), (74, 350)),
    ((74, 350), (118, 366)),
    ((118, 366), (84, 300)),
    ((84, 300), (120, 180), (200, 80), (304, 14)),
    ((304, 14), (400, 130), (466, 280), (464, 420)),
    ((464, 420), (404, 452)),
    ((404, 452), (460, 492)),
    ((460, 492), (450, 680), (380, 850), (256, 890)),
)


def shaft(v):
    return 256 + 40 * np.clip((900 - v) / 880, 0, 1.1) ** 2


class Vane(Sheet):
    def __init__(self, **kw):
        flat = np.column_stack([(VANE[:, 0] - 256) / 256 * 0.215, (1024 - VANE[:, 1]) / 1024 * QLONG])
        super().__init__((0, 0, 0), (1, 0, 0), (0, 1, 0), flat, 0.0068, **kw)
        self.lo, self.hi = (Q.min(0) - 0.22).astype(np.float32), (Q.max(0) + 0.22).astype(np.float32)

    def draw(self, p):
        """Across, along and off the feather, which is creased along its shaft."""
        x, y, z = (np.empty(len(p), dtype=np.float32) for _ in range(3))
        for i in range(0, len(p), 40000):
            q = p[i : i + 40000]
            near = np.argmin(((q[:, None] - Q[None]) ** 2).sum(-1), 1)
            off = q - Q[near]
            x[i : i + 40000] = (off * QX[near]).sum(1)
            y[i : i + 40000] = near / 40 * QLONG + (off * QW[near]).sum(1)
            z[i : i + 40000] = (off * QN[near]).sum(1)
        mid = (shaft(1024 - y / QLONG * 1024) - 256) / 256 * 0.215
        barb = np.sin((y - np.abs(x - mid) * 0.9) * 2 * np.pi / 0.042) * 0.0014 * smoothstep(0.02, 0.045, np.abs(x - mid))
        return x, y, z + np.abs(x - mid) * 0.22 - 0.002, barb

    def dist(self, p):
        x, y, z, barb = self.draw(p)
        return super().dist(np.column_stack([x, y, z])) - barb


QUILL = ['quill1', 'quill2']
VANES = s.add(Vane(tag='vane', bones=QUILL, k=0.003))
ys = np.linspace(1010, 60, 25)
at = (1024 - ys) / 1024 * 40
STEM = [np.array([np.interp(a, np.arange(41), Q[:, c]) for c in range(3)]) + np.array([np.interp(a, np.arange(41), QX[:, c]) for c in range(3)]) * (shaft(y) - 256) / 256 * 0.215 for a, y in zip(at, ys)]
s.tube(STEM, list(np.linspace(0.0205, 0.0105, 25)), QUILL, 'stem', 0.004, 49)
s.ball((0, 1.3, 0.025), (0.05, 0.045, 0.05), H, k=0.03)

# ---- glasses --------------------------------------------------------------------------------------------------------------
GY = 1.004
GZ = s.front(0, GY + 0.03) + 0.012
for x in (1, -1):
    c = np.array((0.094 * x, GY, GZ - 0.004))
    u, v = np.array((np.cos(0.22), 0, -x * np.sin(0.22))), np.array((0, np.cos(0.16), -np.sin(0.16)))
    ring = [c + (u * np.cos(a) + v * np.sin(a)) * 0.069 for a in np.linspace(0, 2 * np.pi, 25)]
    s.tube(ring, [0.0112] * 25, H, 'brass', 0.003, 49)
    e = c + u * x * 0.069
    s.tube([e, (0.262 * x, 1.03, 0.33), (0.287 * x, 1.045, 0.19)], [0.0105, 0.0095, 0.0095], H, 'brass', 0.004, 16)
s.tube([(-0.024, GY + 0.008, GZ - 0.004), (0, GY + 0.034, GZ + 0.002), (0.024, GY + 0.008, GZ - 0.004)], [0.0115] * 3, H, 'brass', 0.004, 12)

# =======================================================================================================================
TEAL, DEEP, LIGHT = srgb(0x1F918C), srgb(0x125A6C), srgb(0x5CCDB8)
BELLY, BELLY_LO = srgb(0xD8F2D2), srgb(0x77BBAA)
BRASS, BRASS_LO, BRASS_HI = srgb(0xE9AE42), srgb(0x9A5F22), srgb(0xFFE79A)
INK = srgb(0x10283E)

LIPS = s.strokes([([(-0.158, 0.945, 0.41), (-0.13, 0.915, 0.44), (-0.07, 0.892, 0.47), (0, 0.886, 0.48), (0.07, 0.892, 0.47), (0.13, 0.915, 0.44), (0.158, 0.945, 0.41)], 0.0066)], even=True)
BROW = s.strokes(mirror([([(0.075, 1.236, 0.36), (0.14, 1.264, 0.33), (0.218, 1.232, 0.27)], 0.0155)]))
NOSTRIL = s.strokes(mirror([([(0.046, 1.03, 0.51), (0.06, 1.034, 0.51), (0.07, 1.024, 0.5)], 0.0052)]))
RUNES = [
    [(0.28, 0.9, 0.28, 0.12, 0.72, 0.42, 0.72, 0.9)],
    [(0.5, 0.08, 0.8, 0.4, 0.24, 0.9), (0.5, 0.08, 0.2, 0.4, 0.76, 0.9)],
    [(0.3, 0.1, 0.3, 0.9), (0.3, 0.14, 0.72, 0.3), (0.3, 0.42, 0.72, 0.58)],
    [(0.68, 0.1, 0.32, 0.42, 0.68, 0.6, 0.32, 0.9)],
]
LETTERS = [
    (sx, y, z, r, RUNES[(i + (0 if sx > 0 else 2)) % 4])
    for sx in (1, -1)
    for i, (y, z, r) in enumerate(((0.8, 0.135, 0.126), (0.665, 0.14, 0.131), (0.53, 0.182, 0.139), (0.395, 0.235, 0.145)))
]


def scales(u, v, around):
    """Rows of round scales, each lying over the next: distance to the edge of the one on top (0 at its edge), and its number."""
    edge, name, open_ = np.ones(len(u), dtype=np.float32), np.zeros(len(u)), np.ones(len(u), dtype=bool)
    row = np.floor(u / 0.5)
    for back in (-2, -1, 0, 1):
        k = row + back
        shift = 0.5 * (k % 2)
        j = np.round(v - shift)
        d = np.hypot((u - k * 0.5) * 0.92, v - shift - j)
        hit = open_ & (d < 0.66) & (u >= k * 0.5 - 0.02)
        edge[hit] = 0.66 - d[hit]
        name[hit] = np.sin(k[hit] * 12.9 + (j[hit] % around) * 78.2) * 0.5 + 0.5
        open_ &= ~hit
    return edge, name


SPAN = np.concatenate([[0], np.cumsum(STEP / FINE / ((GIRTH[1:] + GIRTH[:-1]) / 2))])


def colour(p, n):
    near, region, _ = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.1, 0.95, n[:, 1] * 0.8 + n[:, 2] * 0.35))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    out = mix(mix(TEAL, LIGHT, hi * 0.34), DEEP, lo * 0.65)
    glow = np.zeros(len(p))
    skin = region('fur')
    head = smoothstep(0.86, 0.93, y)

    # the coil
    at, ang = along_coil(p)
    up_t, up_a = s.along(p, NECK, 60)
    neck_d = np.hypot(x, z - np.interp(y, [q[1] for q in NECK], [q[2] for q in NECK]))
    neck = ((neck_d < 0.165) & (y > 0.27)) | (y > 0.33) | ((z > 0.3) & (y > 0.05) & (ax < 0.115))
    low = ~neck & (y < 0.4)
    around = 14
    u = np.where(low, np.interp(at, np.arange(len(SPAN)) / FINE, SPAN) * around / (2 * np.pi), y * 15.5)
    front = np.arctan2(x, z - np.interp(y, [q[1] for q in NECK], [q[2] for q in NECK]))
    v = np.where(low, ang, front + np.pi) * around / (2 * np.pi)
    edge, name = scales(np.where(low, u, -u), v, around)
    body = col((1 - head) * 1.0) * skin
    out = mix(out, mix(DEEP, LIGHT, col(name)), body * 0.2)
    out = mix(out, LIGHT, body * col(smoothstep(0.3, 0.6, edge)) * (0.16 + 0.2 * hi))
    out = mix(out, DEEP * 0.72, body * col(smoothstep(0.085, 0.015, edge)) * 0.62)
    # a darker band down the back
    back = np.where(low, np.abs(ang) / 0.62, np.abs(np.abs(front) - np.pi) / 0.6)
    out = mix(out, DEEP * 0.85, body * col(smoothstep(1.05, 0.5, back)) * 0.62)
    # belly: broad plates
    side = np.where(low, (np.pi - np.abs(ang)) / 0.74, np.abs(front) / 0.7)
    plate = np.where(low, at * 3.2, y / 0.092)
    f = plate % 1
    pale = mix(mix(BELLY, srgb(0xF6FCE6), hi * 0.6), BELLY_LO, col(smoothstep(0.62, 0.98, side)) * 0.6 + lo * 0.22)
    pale = mix(pale, BELLY_LO, col(smoothstep(0.62, 0.98, f)) * 0.6)
    pale = mix(pale, srgb(0x4E9A92), col(smoothstep(0.93, 0.98, f) + smoothstep(0.05, 0.0, f)) * 0.7)
    out = mix(out, pale, cover((side - 1 + 0.05 * np.abs(np.sin(np.pi * plate))) * 0.11) * body)

    # head: pale below, lighter rings round the eyes, freckles of scale on the crown and the cheeks
    chin = np.maximum(np.hypot(x / 0.27, (z - 0.3) / 0.33) - 1, (y - 0.918 + 0.07 * smoothstep(0.32, 0.08, z)) / 0.2) * 0.2
    out = mix(out, mix(BELLY, srgb(0xFAFFEC), hi), cover(np.where((y > 0.8) & (z > 0.1), chin, 1)) * skin * col(head > 0.02))
    # the dark band runs on from the neck over the back of the head to the brow
    crown = np.maximum(ax / (0.075 + 0.05 * smoothstep(0.9, 1.3, y)), (z - 0.02) / 0.22)
    out = mix(out, DEEP * 0.9, col(smoothstep(1.15, 0.6, crown) * smoothstep(0.86, 0.9, y)) * skin * 0.6)
    hu, hv = (y - 1.0) * 17, np.arctan2(x, z - 0.1) * 4.4
    e2, _ = scales(-hu, hv + 40, 28)
    rough = np.maximum(smoothstep(0.02, -0.1, z), smoothstep(1.24, 1.3, y) * 0.6) * head
    out = mix(out, DEEP * 0.8, col(rough * smoothstep(0.09, 0.02, e2)) * skin * 0.55)
    out = mix(out, LIGHT, col(rough * smoothstep(0.3, 0.6, e2)) * skin * 0.22)
    for q, r, k in (((0.19, 1.262, 0.2), 0.022, 0.75), ((0.232, 1.21, 0.17), 0.015, 0.7), ((0.243, 1.165, 0.2), 0.01, 0.6)):
        d = np.sqrt((ax - q[0]) ** 2 + (y - q[1]) ** 2 + (z - q[2]) ** 2) - r
        out = mix(out, srgb(0xA6EED6), cover(d, 0.003) * skin * k)
    blush = np.exp(-(((ax - 0.222) / 0.044) ** 2 + ((y - 0.992) / 0.031) ** 2)) * (z > 0.15)
    out = mix(out, srgb(0xF58E86), col(blush) * skin * 0.75)
    # a small open smile
    smile = np.maximum(np.hypot(x / 0.075, (y - 0.889) / 0.03) - 1, 0) * 0.03
    out = mix(out, mix(srgb(0x8E2A44), srgb(0xF28A8E), col(smoothstep(0.884, 0.87, y))), cover(np.where((y < 0.89) & (z > 0.3), smile, 1)) * skin)
    for lines, tone in ((LIPS, INK), (BROW, srgb(0x0D3E4C)), (NOSTRIL, srgb(0x0C3A46))):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)

    # letters, faintly lit
    for sx, cy, cz, r, lines in LETTERS:
        a = np.arctan2(x, z - cz)
        cu, cv = (a - sx * 1.13) * r / 0.124 + 0.5, 0.5 - (y - cy) / 0.124
        box = (np.abs(cu - 0.5) < 0.6) & (np.abs(cv - 0.5) < 0.6) & (neck_d < 0.19)
        if not box.any():
            continue
        d = np.ones(box.sum(), dtype=np.float32)
        for line in lines:
            pts = np.array(line).reshape(-1, 2)
            for a0, b0 in zip(pts[:-1], pts[1:]):
                ab = b0 - a0
                t = np.clip(((cu[box] - a0[0]) * ab[0] + (cv[box] - a0[1]) * ab[1]) / (ab @ ab), 0, 1)
                d = np.minimum(d, np.hypot(cu[box] - a0[0] - ab[0] * t, cv[box] - a0[1] - ab[1] * t))
        d *= 0.124
        rim, on = np.zeros(len(p)), np.zeros(len(p))
        rim[box], on[box] = cover(d - 0.0135, 0.003)[:, 0], cover(d - 0.0078)[:, 0]
        out = mix(out, srgb(0x123F5C), col(rim) * skin * 0.75)
        out = mix(out, srgb(0xE6DCFF), col(on) * skin)
        glow = np.maximum(glow, on * skin[:, 0] * 0.5)

    # fins: dark at the root, pale and thin at the rim
    fin = region('fin', 0.02)
    reach = np.where(y > 0.85, (ax - 0.23) / 0.34, 0.5)
    tail = np.linalg.norm(p - LINE[-1], axis=1)
    hump = np.clip((y - np.interp(at, np.arange(len(LINE)) / FINE, LINE[:, 1] + GIRTH)) / 0.11, 0, 1)
    reach = np.where(y > 0.85, reach, np.where(tail < 0.25, tail / 0.22, hump))
    web = mix(srgb(0x146E7C), srgb(0x37B4A8), col(smoothstep(0.05, 0.6, reach)))
    web = mix(web, srgb(0xB8F6DE), col(smoothstep(0.5, 1.05, reach)))
    out = mix(out, web, fin)
    out = mix(out, mix(srgb(0x15596A), srgb(0x2F9C98), col(reach) * 0.8), region('ray', 0.02))
    # horns: ink, with worn rings
    ring = np.abs(((y * 0.9 - z * 0.45) / 0.03) % 1 - 0.5)
    horn = mix(mix(srgb(0x1C3A54), srgb(0x5E86A0), hi * 0.7), srgb(0x0E1E33), col(smoothstep(0.14, 0.03, ring)) * 0.6)
    out = mix(out, mix(horn, srgb(0xA8CCD2), col(smoothstep(1.43, 1.47, y)) * 0.5), region('horn', 0.02))
    # quill: foam at the foot, dipped in ink at the tip
    if (near['vane'] < 0.03).any():
        qx, qy, _, _ = VANES.draw(p)
        t = np.clip(qy / QLONG, 0, 1)
        ramp = np.array([srgb(c) for c in (0xD0FBE6, 0x4CC8B2, 0x17828C, 0x163264, 0x0E1236)])
        vane = np.column_stack([np.interp(t, (0.1, 0.32, 0.56, 0.74, 0.9), ramp[:, c]) for c in range(3)])
        mid = (shaft(1024 - t * 1024) - 256) / 256 * 0.215
        off = np.abs(qx - mid)
        barb = np.abs(((qy - off * 0.9) / 0.042) % 1 - 0.5)
        vane = mix(vane, vane * 0.55, col(smoothstep(0.13, 0.03, barb)) * 0.6)
        vane = mix(vane, vane * 0.5 + 0.5, col(smoothstep(0.3, 0.48, barb)) * 0.22)
        vane = mix(vane, vane * 0.72, col((qx > mid) * smoothstep(0.0, 0.03, off)) * 0.45)
        out = mix(out, vane, region('vane', 0.02))
        out = mix(out, mix(srgb(0xFFF6D8), srgb(0xC9B38E), lo * 0.7), region('stem', 0.02))
    metal = mix(mix(BRASS, BRASS_HI, col(smoothstep(0.35, 0.95, n @ (0.2, 0.8, 0.5)))), BRASS_LO, col(smoothstep(0.1, 0.9, -(n @ (0.1, 0.9, 0.3)))) * 0.8)
    out = mix(out, metal, region('brass', 0.012))
    for tag, others, tone, w in (('horn', ('fur',), DEEP * 0.45, 0.0024), ('ray', ('fur',), DEEP * 0.5, 0.002), ('stem', ('vane',), srgb(0x17364E), 0.0016)):
        out = mix(out, tone, cover(seam(near, tag, others, w)) * 0.7)
    return s.finish(out, p, n, glow, depth=0.4, tint=(1.0, 0.75, 0.55))


s.save(
    colour,
    {
        'eyes': s.eyes(AT, WIDE, 0.8),
        'look': {
            'aspect': WIDE[0] / WIDE[1],
            'inner': (-0.64, -0.02),
            'top': (0.0, 0.7),
            'outer': (0.68, 0.08),
            'bottom': (0.0, -0.72),
            'round': 0.95,
            'white': '#fff6dc',
            'iris': {'at': (-0.04, -0.03), 'r': (0.6, 0.7), 'dark': '#a34c08', 'mid': '#f29a1c', 'light': '#ffe27a'},
            'pupil': {'r': (0.31, 0.42), 'color': '#101a28'},
            'shine': (-0.18, 0.28, 0.21),
            'ink': '#0f2233',
            'lid': 0.13,
            'flick': (0.2, 0.12),
            'lashes': 0,
        },
    },
    cell=0.0055,
    size=1400 if DRAFT else 2048,
    triangles=54000,
    focus=lambda c: (c[:, 1] > 0.84) & (c[:, 2] > 0.12) & (c[:, 1] < 1.3),
)
