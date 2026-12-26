"""Briarfang, after thornWolf.png: a young grey-brown wolf who wears living briars, with moss on its shoulders and blossoms in its tail."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import DRAFT, Ell, Studio, Tube, cells, col, cover, line_field, mirror, mix, seam, smoothstep, spline, srgb  # noqa: E402

s = Studio('briarfang')
H = ['head']
toes = []

# ---- body ---------------------------------------------------------------------------------------------------------------
s.tube([(0, 0.675, -0.34), (0, 0.7, -0.14), (0, 0.715, 0.05), (0, 0.75, 0.17)], [0.182, 0.168, 0.196, 0.2], ['hips', 'spine', 'chest'])
s.ball((0, 0.7, 0.2), (0.2, 0.2, 0.17), ['chest'])
s.tube([(0, 0.82, 0.21), (0, 1.05, 0.33)], [0.182, 0.17], ['neck'], n=5)


def limbs(sx, side):
    f = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    s.ball((0.135 * sx, 0.64, 0.215), (0.1, 0.15, 0.12), [f[0]])
    s.tube([(0.145 * sx, 0.6, 0.215), (0.15 * sx, 0.4, 0.23), (0.152 * sx, 0.24, 0.235), (0.154 * sx, 0.1, 0.255)], [0.106, 0.079, 0.068, 0.072], f, k=0.04)
    toes.extend(s.paw(0.155 * sx, 0.27, f[2], 0.084))
    s.fur([(0.15 * sx, 0.52, 0.17), (0.155 * sx, 0.45, 0.11), (0.158 * sx, 0.405, 0.06)], 0.062, [f[1]], normal=(1, 0, 0), k=0.024, waist=0.62)
    h = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    s.ball((0.145 * sx, 0.61, -0.335), (0.118, 0.19, 0.165), [h[0]])
    s.tube([(0.155 * sx, 0.52, -0.31), (0.164 * sx, 0.4, -0.315), (0.166 * sx, 0.28, -0.4), (0.166 * sx, 0.1, -0.34)], [0.12, 0.092, 0.065, 0.07], h, k=0.035)
    toes.extend(s.paw(0.167 * sx, -0.325, h[2], 0.082))
    s.fur([(0.16 * sx, 0.6, -0.41), (0.175 * sx, 0.5, -0.49), (0.178 * sx, 0.42, -0.55)], 0.088, [h[0]], normal=(1, 0, 0), k=0.03, waist=0.62)
    s.fur([(0.15 * sx, 0.7, -0.42), (0.16 * sx, 0.63, -0.51), (0.155 * sx, 0.57, -0.58)], 0.078, [h[0]], normal=(1, 0, 0), k=0.03, waist=0.62)


s.both(limbs)
# mane behind the collar
for a, long, r, tone in ((-1.35, 0.2, 0.088, 0), (-0.85, 0.22, 0.092, 1), (-0.4, 0.23, 0.09, 0), (0.05, 0.25, 0.096, 1), (0.48, 0.23, 0.09, 0), (0.92, 0.22, 0.092, 1), (1.38, 0.2, 0.088, 0)):
    d = np.array((np.sin(a), np.cos(a), 0))
    c = np.array((0, 0.98, 0.25))
    s.fur([c + d * 0.1 + (0, 0.06, 0.06), c + d * 0.19 + (0, 0.02, -long * 0.42), c + d * 0.25 + (0, 0.015, -long)], r, ['neck'], normal=d + (0, 0, 0.3), k=0.028, waist=0.66)

# ---- bib ----------------------------------------------------------------------------------------------------------------
for x0, x1, x2, y1, z1, r in (
    (0.06, 0.15, 0.19, 0.66, 0.34, 0.08),
    (0.055, 0.11, 0.145, 0.575, 0.375, 0.08),
    (0.035, 0.06, 0.078, 0.5, 0.395, 0.074),
    (0.06, 0.095, 0.122, 0.735, 0.39, 0.068),
    (0.025, 0.036, 0.05, 0.65, 0.415, 0.066),
):
    for sx in (1, -1):
        s.fur([(x0 * sx, 0.93, 0.31), (x1 * sx, (0.86 + y1) / 2, z1 - 0.004), (x2 * sx, y1 + 0.01 * sx, z1)], r, ['chest'], 'bib', 0.018, 0.62, waist=0.8, n=26)
s.fur([(0, 0.92, 0.32), (0, 0.68, 0.4), (0.004, 0.45, 0.405)], 0.08, ['chest'], 'bib', 0.018, 0.62, waist=0.8, n=26)
BIB = [q for q in s.parts if q.tag == 'bib']

# ---- tail: a thick brush --------------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5']
TAIL = [(0, 0.75, -0.44), (0.04, 0.84, -0.7), (0.1, 1.04, -0.89), (0.16, 1.28, -0.955), (0.2, 1.47, -0.9), (0.22, 1.64, -0.8), (0.21, 1.8, -0.66)]
s.tube(TAIL, [0.092, 0.135, 0.168, 0.16, 0.125, 0.075, 0.002], T, 'fur', 0.045, 70, straight=True)
LINE, _ = spline(TAIL, [1] * 7, 61)
rng = np.random.default_rng(11)
for i in range(23):
    at = 7 + int(i * 1.82)
    a = i * 2.39996 + 0.5
    d = LINE[at + 2] - LINE[at - 2]
    d /= np.linalg.norm(d)
    u = np.cross(d, (1, 0, 0.1))
    u /= np.linalg.norm(u)
    o = u * np.cos(a) + np.cross(d, u) * np.sin(a)
    r = float(np.interp(at, [7, 14, 21, 30, 40, 50], [0.115, 0.14, 0.165, 0.16, 0.125, 0.085]))
    long = float(np.interp(at, [30, 46], [0.21, 0.33])) + 0.03 * rng.uniform(-1, 1)
    q = LINE[at] + o * r * 0.68
    s.fur([q, q + o * float(np.interp(at, [30, 44], [0.075, 0.028])) + d * long * 0.5, q + o * float(np.interp(at, [30, 44], [0.135, 0.035])) + d * long], float(np.interp(at, [34, 46], [0.086, 0.074])), [T[min(4, at // 10)]], 'fur', 0.024, 0.66, o, 0.68)

# ---- head -------------------------------------------------------------------------------------------------------------
s.ball((0, 1.18, 0.355), (0.272, 0.228, 0.24), H)
s.ball((0, 1.085, 0.4), (0.225, 0.135, 0.18), H, k=0.07)
s.tube([(0, 1.27, 0.5), (0, 1.17, 0.56), (0, 1.1, 0.665)], [0.1, 0.076, 0.052], H, k=0.07)
s.tube([(0, 1.055, 0.5), (0, 1.05, 0.62), (0, 1.058, 0.705)], [0.125, 0.09, 0.056], H, k=0.06)
s.ball((0, 1.092, 0.742), (0.044, 0.031, 0.028), H, 'nose', 0.004)
s.tube([(0, 0.99, 0.46), (0, 0.982, 0.58), (0, 0.992, 0.655)], [0.1, 0.07, 0.042], ['jaw'], k=0.032)


def face(sx, side):
    s.ball((0.045 * sx, 1.036, 0.665), (0.052, 0.042, 0.058), H, k=0.02)
    s.ball((0.14 * sx, 1.075, 0.49), (0.1, 0.075, 0.09), H, k=0.05)
    s.tube([(0.066 * sx, 1.02, 0.682), (0.069 * sx, 0.988, 0.69), (0.07 * sx, 0.958, 0.687)], [0.016, 0.0125, 0.003], H, 'fang', 0.003, 10, straight=True)
    n = (0.3 * sx, 0.1, 1)
    for a, b, c, r in (
        ((0.18, 1.19, 0.34), (0.285, 1.16, 0.3), (0.385, 1.15, 0.235), 0.096),
        ((0.18, 1.115, 0.37), (0.285, 1.06, 0.34), (0.38, 1.02, 0.28), 0.098),
        ((0.15, 1.05, 0.4), (0.235, 0.97, 0.385), (0.3, 0.9, 0.34), 0.092),
        ((0.18, 1.14, 0.25), (0.27, 1.08, 0.18), (0.335, 1.04, 0.115), 0.095),
    ):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, H, normal=n, k=0.026)
    e = [f'ear{side}1', f'ear{side}2']
    out = np.array((0.16 * sx, 0.1, 1.0))
    s.tube([(0.14 * sx, 1.27, 0.315), (0.18 * sx, 1.4, 0.3), (0.222 * sx, 1.515, 0.28), (0.256 * sx, 1.605, 0.262), (0.29 * sx, 1.695, 0.24)], [0.108, 0.115, 0.084, 0.046, 0.003], e, k=0.028, flat=0.46, normal=out, straight=True)
    s.add(Tube([(0.148 * sx, 1.3, 0.385), (0.181 * sx, 1.405, 0.373), (0.22 * sx, 1.51, 0.342), (0.252 * sx, 1.59, 0.31), (0.268 * sx, 1.63, 0.29)], [0.07, 0.081, 0.055, 0.024, 0.002], n=24, flat=0.62, normal=out, straight=True, tag='ear', bones=None, k=0.008, carve=True))
    for a, b, c, r in (((0.06, 1.275, 0.41), (0.1, 1.38, 0.43), (0.152, 1.495, 0.385), 0.046), ((0.08, 1.26, 0.425), (0.135, 1.34, 0.44), (0.198, 1.425, 0.4), 0.045), ((0.21, 1.25, 0.36), (0.235, 1.33, 0.385), (0.226, 1.41, 0.375), 0.038)):
        s.fur([(q[0] * sx, q[1], q[2]) for q in (a, b, c)], r, [e[0]], 'tuft', 0.013, 0.42, out, 0.72)


s.both(face)
for x0, x1, x2, y1, y2, z, r in ((-0.03, -0.055, -0.09, 1.42, 1.475, 0.34, 0.052), (0.0, 0.01, 0.045, 1.44, 1.545, 0.36, 0.06), (0.035, 0.075, 0.115, 1.415, 1.46, 0.33, 0.048)):
    s.fur([(x0, 1.33, z), (x1, y1, z + 0.01), (x2, y2, z - 0.025)], r, H, k=0.02, waist=0.68)

# ---- moss -----------------------------------------------------------------------------------------------------------------
WAVES = np.random.default_rng(4).normal(size=(6, 3)) * 17


class Moss(Ell):
    def dist(self, p):
        lumps = np.sum([np.sin(p @ w + i * 2.1) for i, w in enumerate(WAVES)], 0) / 6
        fine = np.sum([np.sin(p @ w * 2.7 + i) for i, w in enumerate(WAVES)], 0) / 6
        return super().dist(p) + 0.02 * lumps + 0.0065 * fine


for c, r, bone in (((0, 0.885, 0.0), (0.135, 0.075, 0.17), 'chest'), ((0.125, 0.835, 0.06), (0.095, 0.1, 0.12), 'chest'), ((-0.125, 0.835, 0.06), (0.095, 0.1, 0.12), 'chest'), ((0.03, 0.855, -0.16), (0.1, 0.055, 0.11), 'spine')):
    s.add(Moss(c, r, tag='moss', bones=[bone], k=0.022))

# ---- briars ---------------------------------------------------------------------------------------------------------------
# Laid on the finished body, so nothing hangs in the air.
VINES, LEAVES, HEARTS = [], [], []


def lay(points, lift, reach=8):
    """Points on the skin under the given ones, smoothed, raised by `lift`, and the way out at each."""
    q = s.to_surface(np.array(points), reach)
    for _ in range(2):
        q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
    n = s.normal(q, 0.02)
    return q + n * lift, n


def vine(points, r, bones, tag='vine', end=0.25):
    VINES.append(s.tube(points, [r * end, *[r] * (len(points) - 2), r * end], bones, tag, 0.004, len(points) * 2))


def thorn(at, out, long, bones):
    out = out / np.linalg.norm(out)
    s.tube([at, at + out * long * 0.5, at + out * long], [long * 0.3, long * 0.17, 0.002], bones, 'thorn', 0.005, 8, straight=True)


def leaf(at, way, long, wide, bones, out, curl=0.12):
    LEAVES.append(s.leaf(at, way, long, wide, bones, out, curl=-np.array(out) * long * curl, tag='leaf', flat=0.2, k=0.003))


def blossom(at, out, size, bones):
    out = out / np.linalg.norm(out)
    u = np.cross((0, 1, 0.05), out)
    u /= np.linalg.norm(u)
    v = np.cross(out, u)
    at = at + out * size * 0.3
    for i in range(5):
        a = i * 2 * np.pi / 5
        d = u * np.sin(a) + v * np.cos(a)
        s.tube([at, at + d * size * 0.62 + out * size * 0.14, at + d * size + out * size * 0.24], [size * 0.2, size * 0.44, size * 0.27], bones, 'petal', 0.003, 8, flat=0.42, normal=out - d * 0.25)
    s.ball(at + out * size * 0.2, size * 0.25, bones, 'heart', 0.003)
    HEARTS.append((at, size))


CN = ['chest', 'neck']
C, E1, E2 = np.array((0, 0.87, 0.255)), np.array((1.0, 0, 0)), np.array((0, -0.503, 0.864))
UP = np.cross(E2, E1)
A = np.linspace(0, 2 * np.pi, 49)
loop, out = lay([C + E1 * np.sin(a) * 0.3 + E2 * np.cos(a) * 0.29 for a in A], 0.014)
loop[-1], out[-1] = loop[0], out[0]
collar = []
for strand in (0, 1):
    w = A * 6 + strand * np.pi
    collar.append(loop + out * (0.012 + 0.019 * np.cos(w))[:, None] + UP * (0.03 * np.sin(w))[:, None])
lies = []
for i in range(18):
    j = int((i + 0.3 * (i % 3)) / 18 * 48)
    lies.append((loop[j] + out[j] * 0.02, out[j], np.gradient(loop, axis=0)[j], i))
flowers = [(loop[int(a % (2 * np.pi) / (2 * np.pi) * 48)], out[int(a % (2 * np.pi) / (2 * np.pi) * 48)]) for a in (-0.72, 0.06, 0.78, 1.75, -1.8, 2.75, -2.85)]
legs = []


def coil(axis, turns, start, sx, n):
    line, _ = spline(axis, [1] * len(axis), n)
    d = np.gradient(line, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    x = np.cross(d, (1.0, 0.02, 0.0))
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    y = np.cross(d, x)
    a = start + sx * np.linspace(0, turns * 2 * np.pi, n)
    return line + (x * np.cos(a)[:, None] + y * np.sin(a)[:, None]) * 0.11


for sx, side in ((1, 'L'), (-1, 'R')):
    f = [f'fore{side}Upper', f'fore{side}Lower']
    h = [f'hind{side}Lower']
    p, o = lay(coil([(0.149 * sx, 0.46, 0.225), (0.152 * sx, 0.3, 0.233), (0.154 * sx, 0.165, 0.245)], 1.9, 0.7 * sx, sx, 30), 0.01)
    legs.append((p, o, f, 0.0165, 0.1))
    p, o = lay(coil([(0.165 * sx, 0.36, -0.345), (0.166 * sx, 0.27, -0.395), (0.166 * sx, 0.155, -0.355)], 1.45, 1.9 * sx, sx, 24), 0.01)
    legs.append((p, o, h, 0.0165, 0.1))
wound = []
for a, b in zip(np.linspace(9, 46, 64), np.linspace(0.4, 0.4 + 2.9 * 2 * np.pi, 64)):
    a = int(round(a))
    x = np.cross(LINE[a + 1] - LINE[a - 1], (1.0, 0.05, 0))
    wound.append(LINE[a] + (x / np.linalg.norm(x) * np.cos(b) + np.array((1.0, 0, 0)) * np.sin(b)) * 0.2)
p, o = lay(wound, 0.013, 10)
legs.append((p, o, T, 0.021, 0.14))

for q in collar:
    vine(q, 0.024, CN, 'vine' if q is collar[0] else 'vine2', 1)
for at, o, along, i in lies:
    along = along / np.linalg.norm(along)
    # Spread out flat like a wreath: sideways and down in front, where the blossoms sit, and outwards in spikes at the sides.
    front = float(smoothstep(0.25, 0.8, o[2]))
    turn = 1 if i % 2 else -1
    flat = along * turn * (1.0 if i % 4 < 2 else 0.6) + o * 0.22 + np.array((0, -0.2 if i % 4 < 2 else -0.85, 0))
    spike = o * 1.0 + np.array((0, 0.42 * turn, 0)) + along * (0.4 if i % 4 < 2 else -0.4)
    leaf(at + o * 0.012, flat * front + spike * (1 - front), 0.185 + 0.035 * ((i * 7) % 3) / 2, 0.056, CN, o * front + np.array((0, 0.75, 0.6)) * (1 - front), 0.16)
    if i % 3 == 1:
        thorn(at, o + UP * 0.35, 0.095, CN)
for at, o in flowers:
    blossom(at + o * 0.058 + UP * 0.012, o + UP * 0.2, 0.064, CN)
for p, o, bones, r, size in legs:
    vine(p, r, bones)
    way = np.gradient(p, axis=0)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    step = 5 if len(p) < 60 else 6
    for k, i in enumerate(range(3, len(p) - 2, step)):
        if k % 2:
            thorn(p[i], o[i] + way[i] * 0.35, r * 3.8, bones)
        else:
            side = np.cross(o[i], way[i]) * (1 if k % 4 else -1)
            leaf(p[i] + o[i] * r * 0.4, o[i] * 0.45 + way[i] * 0.55 + side * 0.75, size * 1.2, size * 0.36, bones, o[i], 0.2)
for (p, o, bones, r, size), i, wide in ((legs[0], 9, 0.044), (legs[2], 9, 0.044), (legs[4], 14, 0.056), (legs[4], 34, 0.056), (legs[4], 53, 0.052)):
    blossom(p[i] + o[i] * 0.012, o[i], wide, bones)
# sprigs in the moss
for x, z, way in ((0.075, 0.03, (0.5, 1, -0.1)), (0.075, 0.03, (-0.25, 1, 0.35)), (-0.1, 0.0, (-0.6, 1, 0)), (-0.1, 0.0, (0.2, 1, -0.4)), (0.02, -0.17, (0.35, 1, -0.4)), (0.02, -0.17, (-0.4, 1, -0.2))):
    q = s.to_surface(np.array([(x, 0.95, z)]), 6)[0]
    leaf(q, way, 0.115, 0.032, ['chest' if z > -0.1 else 'spine'], (-way[0], 0.6, 0.8))

# =======================================================================================================================
FUR, FUR_LO, FUR_HI = srgb(0x846B59), srgb(0x523E3B), srgb(0xAA8E74)
DARK = srgb(0x453636)
CREAM, CREAM_LO, CREAM_HI = srgb(0xFBEBCB), srgb(0xD3A98C), srgb(0xFFF9EA)
VINE, VINE_LO, VINE_HI = srgb(0x4B9A3A), srgb(0x25592F), srgb(0x8FD056)
LEAF = [srgb(0x62C244), srgb(0x48AE3C), srgb(0x8ED650)]
MOSS, MOSS_LO, MOSS_HI = srgb(0x7FA93F), srgb(0x40602C), srgb(0xC0DA62)
INK = srgb(0x201519)

TOES = s.strokes(toes)
LIPS = s.strokes(
    [
        ([(0, 1.066, 0.748), (0, 1.008, 0.72)], 0.005),
        ([(0, 1.008, 0.715), (0.03, 0.998, 0.7), (0.07, 1.012, 0.67), (0.11, 1.036, 0.605), (0.14, 1.066, 0.555)], 0.0066),
        ([(0, 1.008, 0.715), (-0.03, 0.998, 0.7), (-0.07, 1.01, 0.67), (-0.105, 1.028, 0.61), (-0.13, 1.05, 0.565)], 0.0066),
    ]
)
BROW = s.strokes(mirror([([(0.058, 1.245, 0.555), (0.115, 1.29, 0.53), (0.195, 1.297, 0.46)], 0.0165)]))
FROWN = s.strokes(mirror([([(0.05, 1.226, 0.565), (0.11, 1.262, 0.545), (0.2, 1.268, 0.47)], 0.006)]))
LOCKS = s.strokes(
    mirror(
        [
            ([(0.225, 1.16, 0.45), (0.27, 1.145, 0.4)], 0.0042),
            ([(0.225, 1.105, 0.46), (0.268, 1.075, 0.41)], 0.0042),
            ([(0.265, 0.62, -0.3), (0.27, 0.53, -0.3)], 0.0045),
            ([(0.255, 0.59, -0.41), (0.255, 0.51, -0.42)], 0.0042),
            ([(0.235, 0.66, 0.24), (0.24, 0.58, 0.235)], 0.0042),
        ]
    )
    + [([(0.0, 1.38, 0.4), (0.008, 1.46, 0.37)], 0.0045)]
)
DOTS = s.to_surface(np.array([(sx * x, y, 0.72) for sx in (1, -1) for x, y in ((0.062, 1.045), (0.085, 1.056), (0.083, 1.032))]), 6)
FEET = [(sx * x, z) for sx in (1, -1) for x, z in ((0.155, 0.27), (0.167, -0.325))]
u, v = rng.uniform(-0.24, 0.24, 620), rng.uniform(-0.28, 0.2, 620)
CLUMPS = s.to_surface(np.column_stack([u, 0.96 - 3.4 * u * u, v]), 8)


def paws(p):
    """The zigzag around each leg, and the distance to the pads under the foot."""
    zig, pad = np.zeros(len(p)), np.full(len(p), 1.0)
    for x, z in FEET:
        m = (np.sign(p[:, 0]) == np.sign(x)) & (np.abs(p[:, 2] - z) < 0.25) & (p[:, 1] < 0.4)
        q = p[m]
        u, v = q[:, 0] - x, q[:, 2] - z
        zig[m] = np.abs((np.arctan2(u, v + 0.01) * 4 / np.pi) % 2 - 1)
        d = (np.hypot(u / 0.043, (v - 0.01) / 0.036) - 1) * 0.036
        for a in (-1, 0, 1):
            d = np.minimum(d, np.hypot(u - a * 0.05, (v - 0.1 + 0.019 * a * a) * 0.85) - 0.0175)
        pad[m] = np.minimum(pad[m], d)
    return zig, pad


def colour(p, n):
    near, region, hollow = s.tags(p)
    x, y, z = p.T
    ax = np.abs(x)
    hi = col(smoothstep(0.15, 0.85, n[:, 1] * 0.85 + n[:, 2] * 0.3))
    lo = col(smoothstep(0.0, 0.85, -n[:, 1]))
    skin = region('fur')
    out = mix(mix(FUR, FUR_HI, hi * 0.6), FUR_LO, lo * 0.7)
    cream = mix(mix(CREAM, CREAM_HI, hi * 0.7), CREAM_LO, lo * 0.65)
    # saddle and tail go dark
    back = z < -0.42
    t, ang = np.zeros(len(p)), np.zeros(len(p))
    if back.any():
        t[back], ang[back] = s.along(p[back], TAIL)
    t = np.where((y > 0.62) & back, t, 0)
    burn = t + 0.035 * np.abs((ang * 5 / np.pi) % 2 - 1)
    dusk = np.maximum(smoothstep(0.5, 0.62, burn), 0.7 * smoothstep(0.74, 0.85, y) * (z < 0.2) * (y < 1.05) * (t < 0.05))
    dusk = np.maximum(dusk, smoothstep(1.5, 1.66, y) * (z > 0))
    dusk = np.maximum(dusk, 0.7 * np.exp(-((ax / 0.06) ** 2)) * smoothstep(1.24, 1.36, y) * (z > 0.2))
    out = mix(out, mix(mix(DARK, srgb(0x75605A), hi * 0.6), srgb(0x2A2024), lo * 0.6), col(dusk))
    # belly
    zig, pad = paws(p)
    belly = smoothstep(0.6, 0.54, y) * (np.abs(z) < 0.3) * (ax < 0.1) * (n[:, 1] < 0.1)
    out = mix(out, cream, col(belly) * 0.8)
    throat = (y > 0.76) * (y < 1.02) * smoothstep(0.17, 0.12, ax) * (n[:, 2] > 0) * (z > 0.2)
    out = mix(out, cream, col(throat))
    # face: cream from the nose along the cheeks
    f = y - (1.075 + 0.02 * np.sin(ax * 26) + 0.32 * np.maximum(ax - 0.17, 0))
    f = np.where((z > 0.18) & (y > 0.86) & (n[:, 2] > -0.35), f, 1)
    snout = smoothstep(0.11, 0.07, ax) * smoothstep(0.52, 0.6, z)
    f = mix(f, np.maximum(f, y - 1.062), snout)
    out = mix(out, cream, cover(f, 0.004))
    out = mix(out, srgb(0xE98C7C), col(np.exp(-(((ax - 0.195) / 0.04) ** 2 + ((y - 1.07) / 0.026) ** 2)) * (z > 0.3)) * 0.3)
    for lines, tone in ((BROW, CREAM), (FROWN, INK)):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    # ears
    inside = hollow() * col(y > 1.24)
    bowl = mix(srgb(0xB26A58), srgb(0xF0C29A), col(smoothstep(1.3, 1.52, y)))
    out = mix(out, bowl, inside)
    out = mix(out, mix(cream, CREAM_LO, col(smoothstep(1.32, 1.27, y)) * 0.3), region('tuft'))
    # paws
    sock = y + 0.04 * zig
    out = mix(out, cream, cover(sock - 0.115, 0.004) * skin)
    out = mix(out, srgb(0x4A3438), cover(pad) * col(n[:, 1] < -0.35) * col(y < 0.04))
    # bib
    _, along, off = s.strands(p, BIB)
    bib = mix(cream, CREAM_LO, cover(off - 0.0022) * col((along > 0.3) & (along < 0.85)) * 0.55)
    out = mix(out, bib, region('bib'))
    for lines, tone in ((LOCKS, FUR_LO * 0.8), (TOES, srgb(0x7A5850)), (LIPS, INK)):
        out = mix(out, tone, cover(line_field(p, lines)) * skin)
    out = mix(out, srgb(0xB08672), cover(np.min(np.linalg.norm(p[:, None] - DOTS[None], axis=2), 1) - 0.0055) * skin)
    shine = col(np.exp(-(((x + 0.013) / 0.013) ** 2 + ((y - 1.107) / 0.007) ** 2)))
    out = mix(out, mix(mix(srgb(0x2A1D24), srgb(0x5C4650), hi * 0.6), srgb(0xE6D8DE), shine * 0.8), region('nose'))
    out = mix(out, mix(srgb(0xFFFDF2), srgb(0xE4D2C2), lo), region('fang'))
    # moss: little cushions
    green = region('moss')
    if green.any():
        i = np.where(green[:, 0] > 0)[0]
        which, d1, edge = cells(p[i], CLUMPS)
        pick = col((which * 7 % 10) / 10)
        m = mix(mix(MOSS, MOSS_HI, pick * 0.35 + hi[i] * 0.4), MOSS_LO, lo[i] * 0.6)
        m = mix(m, MOSS_LO, col(smoothstep(0.006, 0.0, edge)) * 0.75)
        m = mix(m, MOSS_HI, col(smoothstep(0.012, 0.0, d1)) * 0.75)
        m = mix(m, srgb(0xFFF6D8), col((which % 23 == 0) & (d1 < 0.0085)))
        out[i] = mix(out[i], m, green[i])
    # briars
    stem = mix(mix(VINE, VINE_HI, hi * 0.55), VINE_LO, lo * 0.65)
    out = mix(out, stem, region('vine'))
    out = mix(out, mix(mix(srgb(0x35803A), VINE, hi * 0.6), VINE_LO, lo * 0.7), region('vine2'))
    which, along, off = s.strands(p, LEAVES)
    tone = np.array(LEAF)[np.maximum(which, 0) % 3]
    blade = mix(mix(tone, srgb(0xC4EC74), hi * 0.35 + col(smoothstep(0.55, 1.0, along)) * 0.25), VINE_LO, lo * 0.45 + col(smoothstep(0.35, 0.0, along)) * 0.4)
    rib = np.abs(((along * 0.15 - off * 0.75) / 0.022) % 1 - 0.5) * 0.022 - 0.0011
    blade = mix(blade, VINE_LO, cover(rib) * col((off > 0.002) & (along < 0.92)) * 0.35)
    blade = mix(blade, srgb(0xDDF59A), cover(off - 0.0019) * col(along < 0.93) * 0.75)
    out = mix(out, blade, region('leaf'))
    out = mix(out, mix(srgb(0xD9A05C), srgb(0xFFE3AC), hi), region('thorn'))
    petal = region('petal')
    if petal.any():
        size = np.min([np.linalg.norm(p - a, axis=1) / r for a, r in HEARTS], 0)
        pink = mix(srgb(0xF0608E), srgb(0xFFB3CB), col(smoothstep(0.2, 0.85, size)))
        pink = mix(mix(pink, srgb(0xFFE0EA), hi * 0.4), srgb(0xC8487C), lo * 0.4)
        out = mix(out, pink, petal)
    out = mix(out, mix(srgb(0xF2A628), srgb(0xFFE57E), hi), region('heart'))
    for tag, others, tone, w in (
        ('bib', ('fur',), FUR_LO, 0.0026),
        ('tuft', ('fur',), FUR_LO, 0.0022),
        ('moss', ('fur',), MOSS_LO * 0.7, 0.0028),
        ('vine', ('fur', 'bib', 'moss', 'vine2'), VINE_LO * 0.55, 0.0024),
        ('vine2', ('fur', 'bib', 'moss'), VINE_LO * 0.55, 0.0024),
        ('leaf', ('fur', 'bib', 'moss', 'vine', 'vine2'), VINE_LO * 0.55, 0.0024),
        ('petal', ('fur', 'bib', 'moss', 'vine', 'vine2', 'leaf'), srgb(0x7C2850), 0.0022),
        ('heart', ('petal',), srgb(0xA8481E), 0.0016),
        ('thorn', ('vine', 'vine2', 'fur'), srgb(0x5C3A1E), 0.0014),
        ('fang', ('fur',), INK, 0.0018),
    ):
        out = mix(out, tone, cover(seam(near, tag, others, w)) * (0.8 * (1 - col(throat)) if tag == 'bib' else 0.8))
    return s.finish(out, p, n, region('petal')[:, 0] * 0.12, depth=0.44, tint=(0.95, 1.0, 0.9))


s.save(
    colour,
    {
        'eyes': s.eyes((0.128, 1.158, 0.56), (0.108, 0.1), 0.8),
        'look': {
            'aspect': 0.108 / 0.1,
            'inner': (-0.72, -0.16),
            'top': (0.02, 0.44),
            'outer': (0.72, 0.22),
            'bottom': (0.02, -0.6),
            'round': 0.7,
            'white': '#fffaea',
            'iris': {'at': (0.0, -0.04), 'r': (0.5, 0.58), 'dark': '#7a3a08', 'mid': '#ee9a1c', 'light': '#ffe27a'},
            'pupil': {'r': (0.22, 0.27), 'color': '#1a0f0c'},
            'shine': (-0.16, 0.2, 0.15),
            'ink': '#1c1218',
            'lid': 0.18,
            'flick': (0.22, 0.14),
            'lashes': 0,
        },
    },
    cell=0.006,
    size=1400 if DRAFT else 2048,
    triangles=50000,
    light=3500,
    focus=lambda c: (c[:, 1] > 0.95) & (c[:, 2] > 0.4) & (c[:, 1] < 1.34),
)
