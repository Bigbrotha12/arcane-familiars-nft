"""Foldwing: a crane folded from old pages, with the boat and the open sheet it turns into.

Paper wants flat faces and sharp folds, so nothing here is blended like the other creatures: every face is a thin panel with a
narrow worn crease round it, and the skin is painted panel by panel."""
import json
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import smoothstep, spline, srgb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
RIG = [b['name'] for b in json.load(open(f'{ROOT}/public/creatures/foldwing.json'))['bones']]
THICK = 0.0045
CREASE = 0.0075


def unit(v):
    v = np.asarray(v, dtype=float)
    return v / (np.linalg.norm(v) + 1e-12)


def key(*pts):
    return tuple(sorted(tuple(np.round(p, 3) + 0.0) for p in pts))


def coords(poly, q):
    """Weights of the corners of a convex polygon for points in it; straight along the edges."""
    n = len(poly)
    w = np.empty((len(q), n))

    def area(a, b, c):
        return (b[..., 0] - a[..., 0]) * (c[..., 1] - a[..., 1]) - (b[..., 1] - a[..., 1]) * (c[..., 0] - a[..., 0])

    far = [np.maximum(area(poly[i][None], poly[(i + 1) % n][None], q), 1e-9) for i in range(n)]
    for i in range(n):
        w[:, i] = area(poly[i - 1], poly[i], poly[(i + 1) % n])
        for j in range(n):
            if j not in (i, (i - 1) % n):
                w[:, i] *= far[j]
    return w / w.sum(1, keepdims=True)


class Panel:
    def __init__(self, corners, kind, n, text=None, size=1.0):
        self.p = np.array([c[0] for c in corners], dtype=float)
        self.bones = [c[1] for c in corners]
        self.kind, self.text, self.size = kind, text, size
        m = np.sum([np.cross(self.p[i] - self.p[0], self.p[i + 1] - self.p[0]) for i in range(1, len(self.p) - 1)], 0)
        if m @ n < 0:
            self.p, self.bones, m = self.p[::-1].copy(), self.bones[::-1], -m
        self.n = unit(m)
        edges = np.roll(self.p, -1, 0) - self.p
        self.x = unit(edges[np.linalg.norm(edges, axis=1).argmax()])
        self.x = unit(self.x - self.n * (self.x @ self.n))
        self.y = np.cross(self.n, self.x)
        self.mid = self.p.mean(0)
        self.flat = np.column_stack([(self.p - self.mid) @ self.x, (self.p - self.mid) @ self.y])
        self.lift = 0.0
        self.edge_n, self.corner_n, self.shared = None, None, None


PANELS, STRIPS, SEAMS = [], [], []


def join(panels, rim=None):
    """Works out the way out along shared folds, so the ink line around the paper does not tear open."""
    edges, corners = {}, {}
    for q in panels:
        for i in range(len(q.p)):
            edges.setdefault(key(q.p[i], q.p[(i + 1) % len(q.p)]), []).append(q)
            corners.setdefault(key(q.p[i]), []).append(q.n)
    for q in panels:
        k = len(q.p)
        q.shared, q.edge_n, q.corner_n = [], [], []
        for i in range(k):
            a, b = q.p[i], q.p[(i + 1) % k]
            who = edges[key(a, b)]
            q.shared.append(len(who) > 1)
            n = np.sum([w.n for w in who], 0)
            if len(who) == 1:
                n = q.n + unit(np.cross(b - a, q.n)) * 1.2
            q.edge_n.append(unit(n))
        for i in range(k):
            n = np.sum(corners[key(q.p[i])], 0)
            for j in (i - 1, i):
                if not q.shared[j]:
                    n = n + unit(np.cross(q.p[(j + 1) % k] - q.p[j], q.n)) * 1.2
            q.corner_n.append(unit(n))
    # one direction per corner, whichever panel asks
    same = {}
    for q in panels:
        for p, n in zip(q.p, q.corner_n):
            same.setdefault(key(p), []).append(n)
    for q in panels:
        q.corner_n = [unit(np.sum(same[key(p)], 0)) for p in q.p]
    PANELS.extend(panels)


def mirrored(corners):
    return [((-c[0][0], c[0][1], c[0][2]), c[1].replace('L1', 'R1').replace('L2', 'R2').replace('L3', 'R3')) for c in corners]


def solid(faces, size=1.0):
    """Faces of a closed fold, each with a point inside it; mirrored to the right."""
    out = []
    for corners, kind, inside in faces:
        for c in (corners, mirrored(corners)):
            mid = np.mean([q[0] for q in c], 0)
            if key(*[q[0] for q in c]) == key(*[q[0] for q in corners]) and c is not corners:
                continue
            q = Panel(c, kind, mid - np.array(inside), size=size)
            out.append(q)
    join(out)
    return out


def sheet(faces, top, under, up, text, size=1.0, bulge=0.006):
    """One sheet of paper with two sides, folded along the edges its panels share."""
    corners = {}
    for f in faces:
        n = Panel(f, top, up).n
        for c in f:
            corners.setdefault(key(c[0]), []).append(n)
    sides = []
    for s, kind in ((1, top), (-1, under)):
        side = []
        for i, f in enumerate(faces):
            moved = [(np.array(c[0]) + unit(np.sum(corners[key(c[0])], 0)) * THICK * s, c[1]) for c in f]
            q = Panel(moved, kind, np.array(up) * s, text if s > 0 else 'wave', size)
            q.lift = bulge * s * (1 if i % 2 else 0.6)
            side.append(q)
        join(side)
        sides.append(side)
    for a, b in zip(*sides):
        for i in range(len(a.p)):
            if a.shared[i]:
                continue
            j = next(j for j in range(len(b.p)) if np.linalg.norm((b.p[j] + b.p[(j + 1) % len(b.p)] - a.p[i] - a.p[(i + 1) % len(a.p)]) / 2) < 4 * THICK)
            SEAMS.append((a, i, b, j))


# ---- the crane ------------------------------------------------------------------------------------------------------------
def c(x, y, z, bone):
    return ((x, y, z), bone)


B, K, S = c(0, 0.93, 0.0, 'chest'), c(0, 0.47, 0.02, 'spine'), c(0.19, 0.72, 0.02, 'spine')
F, R = c(0, 0.7, 0.36, 'chest'), c(0, 0.68, -0.36, 'hips')
IN = (0, 0.7, 0)
solid([([F, S, B], 'plain', IN), ([S, R, B], 'plain', IN), ([K, S, F], 'page', IN), ([R, S, K], 'page', IN)])

nb, nf, ns = c(0, 0.88, 0.14, 'chest'), c(0, 0.62, 0.34, 'chest'), c(0.1, 0.73, 0.27, 'chest')
hb, hf, hs = c(0, 1.25, 0.32, 'head'), c(0, 1.13, 0.5, 'head'), c(0.075, 1.18, 0.42, 'head')
IN = (0, 0.95, 0.33)
solid([([hb, hs, ns, nb], 'page', IN), ([hs, hf, nf, ns], 'plain', IN), ([nb, ns, nf], 'plain', IN)])

top, back, side = c(0, 1.5, 0.44, 'head'), c(0, 1.27, 0.24, 'head'), c(0.175, 1.29, 0.48, 'head')
chin, bt, bs = c(0, 1.09, 0.5, 'head'), c(0, 1.36, 0.66, 'head'), c(0.075, 1.24, 0.69, 'head')
bb, tip = c(0, 1.15, 0.66, 'head'), c(0, 1.13, 1.1, 'head')
IN, FAR = (0, 1.28, 0.5), (0, 1.22, 0.78)
HEAD = solid(
    [
        ([back, top, side], 'crown', IN),
        ([top, bt, bs, side], 'plain', IN),
        ([back, side, chin], 'plain', IN),
        ([chin, side, bs, bb], 'plain', IN),
        ([bt, tip, bs], 'beak', FAR),
        ([bb, bs, tip], 'beak', FAR),
    ],
    1.25,
)

tt, tb, ts = c(0, 0.84, -0.1, 'hips'), c(0, 0.57, -0.12, 'hips'), c(0.1, 0.7, -0.12, 'hips')
mt, mb, ms = c(0, 1.05, -0.6, 'tail1'), c(0, 0.8, -0.66, 'tail1'), c(0.1, 0.93, -0.62, 'tail1')
te = c(0, 1.3, -1.0, 'tail2')
IN, FAR = (0, 0.8, -0.43), (0, 1.0, -0.72)
solid([([tt, mt, ms, ts], 'page', IN), ([ts, ms, mb, tb], 'coral', IN), ([mt, te, ms], 'page', FAR), ([ms, te, mb], 'coral', FAR), ([tt, ts, tb], 'coral', IN)])

for flip in (False, True):
    a = [c(0.05, 0.86, 0.26, 'chest'), c(0.05, 0.9, -0.02, 'chest'), c(0.05, 0.84, -0.3, 'chest')]
    b = [c(0.5, 0.98, 0.42, 'wingL1'), c(0.54, 1.08, 0.02, 'wingL1'), c(0.5, 0.96, -0.42, 'wingL1')]
    d = [c(0.94, 1.02, 0.36, 'wingL2'), c(0.92, 1.12, -0.04, 'wingL2'), c(0.8, 1.0, -0.46, 'wingL2')]
    t0, t1 = c(1.36, 1.1, 0.04, 'wingL3'), c(1.12, 1.04, -0.36, 'wingL3')
    faces = [[a[0], b[0], b[1], a[1]], [a[1], b[1], b[2], a[2]], [b[0], d[0], d[1], b[1]], [b[1], d[1], d[2], b[2]], [d[0], t0, d[1]], [d[1], t0, t1, d[2]]]
    # the flap that carries the wing, tucked into the back
    root = [c(0.018, 0.7, 0.2, 'chest'), c(0.018, 0.8, -0.02, 'chest'), c(0.018, 0.68, -0.22, 'chest')]
    flap = [[a[0], a[1], root[1], root[0]], [a[1], a[2], root[2], root[1]]]
    if flip:
        faces, flap = [mirrored(f) for f in faces], [mirrored(f) for f in flap]
    sheet(faces, 'page', 'coral', (0, 1, 0), 'wing')
    sheet(flap, 'plain', 'plain', (-1 if flip else 1, 0.4, 0), None, 0.7, 0.0)

# ---- the boat ---------------------------------------------------------------------------------------------------------------
bow, stern = c(0, 0.44, 0.74, 'boat'), c(0, 0.44, -0.74, 'boat')
kf, kb, mid, low = c(0, 0.0, 0.34, 'boat'), c(0, 0.0, -0.34, 'boat'), c(0.3, 0.3, 0, 'boat'), c(0.17, 0.0, 0, 'boat')
df, db, lw = c(0, 0.24, 0.3, 'boat'), c(0, 0.24, -0.3, 'boat'), c(-0.17, 0.0, 0, 'boat')
IN = (0, 0.2, 0)
BOAT = solid(
    [
        ([kf, low, mid, bow], 'lids', IN),
        ([low, kb, stern, mid], 'page', IN),
        ([kf, lw, kb, low], 'plain', IN),
        ([bow, mid, df], 'plain', (0, 0, 0.3)),
        ([mid, stern, db], 'plain', (0, 0, -0.3)),
        ([df, mid, db], 'coral', (0, 0, 0)),
    ],
    0.62,
)
sail = [c(0, 0.2, 0.36, 'boat'), c(0, 0.2, -0.36, 'boat'), c(0, 0.74, 0, 'boat')]
solid([([c(0.05, 0.2, 0.36, 'boat'), c(0.05, 0.2, -0.36, 'boat'), sail[2]], 'page', (0, 0.4, 0)), ([c(0.05, 0.2, 0.36, 'boat'), sail[2], c(-0.05, 0.2, 0.36, 'boat')], 'plain', (0, 0.3, 0)), ([c(0.05, 0.2, -0.36, 'boat'), sail[2], c(-0.05, 0.2, -0.36, 'boat')], 'plain', (0, 0.3, 0))], 0.62)


# ---- the open sheet, still showing how it was folded ------------------------------------------------------------------------------
def knot(i, j):
    bump = 0.075 if (i + j) % 2 == 0 else 0.02
    curl = 0.07 if max(abs(i - 1.5), abs(j - 1.5)) > 1.4 and (i + j) % 3 == 0 else 0
    return c((i / 3 - 0.5) * 1.24, bump + curl, (0.5 - j / 3) * 1.24 * 1.15, 'sheet')


faces = []
for i in range(3):
    for j in range(3):
        q = [knot(i, j), knot(i + 1, j), knot(i + 1, j + 1), knot(i, j + 1)]
        faces += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] if (i + j) % 2 else [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]
sheet(faces, 'page', 'coral', (0, 1, 0), 'wing', 0.62, 0.003)


# ---- the bookmark ribbon -----------------------------------------------------------------------------------------------------------
def ribbon(points, bones, wide, across):
    STRIPS.append((np.array(points, dtype=float), bones, wide, unit(across)))


def tail_bones(t):
    k = t * 2.6
    return {'ribbon1': max(0, 1 - abs(k - 0.2)) + 1e-4, 'ribbon2': max(0, 1 - abs(k - 1.2)) + 1e-4, 'ribbon3': max(0, k - 1.2) + 1e-4}


ribbon([(0, 1.27, -0.95), (0, 1.17, -1.03), (0.02, 0.98, -1.1), (0, 0.8, -1.12), (-0.03, 0.62, -1.18), (0, 0.46, -1.3)], tail_bones, 0.055, (1, 0, 0.35))
ribbon([(0, 0.725, -0.02), (0.05, 0.62, -0.24), (0.02, 0.5, -0.42), (0.1, 0.5, -0.66)], lambda t: {'boat': 1}, 0.042, (1, 0, 0.15))
ribbon([(0.05, 0.12, 0.5), (0.12, 0.13, 0.72), (0.02, 0.05, 0.92), (0.14, 0.04, 1.08)], lambda t: {'sheet': 1}, 0.042, (1, 0, 0.15))


# =======================================================================================================================
# Mesh
# =======================================================================================================================
def pack(boxes, size, gap):
    """Shelves of rectangles, as large as fits the square. Returns pixels per unit and the corners."""
    order = sorted(range(len(boxes)), key=lambda i: -boxes[i][1])

    def lay(scale):
        x, y, row, at = gap, gap, 0, {}
        for i in order:
            w, h = boxes[i][0] * scale + 2 * gap, boxes[i][1] * scale + 2 * gap
            if x + w > size - gap:
                x, y, row = gap, y + row, 0
            if x + w > size - gap or y + h > size - gap:
                return None
            at[i] = (x + gap, y + gap)
            x, row = x + w, max(row, h)
        return at

    lo, hi = 50.0, 4000.0
    for _ in range(40):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if lay(m) else (lo, m)
    return lo, lay(lo)


class Mesh:
    def __init__(self):
        self.p, self.n, self.uv, self.w, self.i = [], [], [], [], []

    def vertex(self, p, n, uv, w):
        self.p.append(p)
        self.n.append(unit(n))
        self.uv.append(uv)
        self.w.append(w)
        return len(self.p) - 1

    def quad(self, a, b, c, d):
        self.i += [a, b, c, a, c, d]


def build(size, fine):
    gap = 4 if fine else 3
    boxes = [np.ptp(q.flat, axis=0) * q.size for q in PANELS]
    lengths = [np.linalg.norm(np.diff(spline(q[0], [1] * len(q[0]), 60)[0], axis=0), axis=1).sum() for q in STRIPS]
    boxes += [np.array((L * 0.8, q[2] * 2 * 0.8)) for L, q in zip(lengths, STRIPS)]
    scale, at = pack(boxes, size, gap)
    mesh = Mesh()
    rims = {}
    for k, q in enumerate(PANELS):
        q.place = np.array(at[k]) - q.flat.min(0) * scale * q.size
        m = len(q.p)
        # no points between the corners: skinning would bend the straight folds into curves
        steps, inner = 1, np.array([1.0])
        ring, names = [], []
        for i in range(m):
            for t in np.arange(steps) / steps:
                ring.append(q.flat[i] * (1 - t) + q.flat[(i + 1) % m] * t)
                names.append((i, t))
        ring = np.array(ring)
        # the crease: a border of even width along every edge
        inset = []
        for i in range(m):
            e0, e1 = unit(q.flat[i] - q.flat[i - 1]), unit(q.flat[(i + 1) % m] - q.flat[i])
            n0, n1 = np.array((-e0[1], e0[0])), np.array((-e1[1], e1[0]))
            inset.append(q.flat[i] + (n0 + n1) / max(1 + n0 @ n1, 0.35) * CREASE)
        inset = np.array(inset)
        inside = np.array([inset[i] * (1 - t) + inset[(i + 1) % m] * t for i, t in names])

        def surface(xy):
            w = coords(q.flat, xy)
            room = np.prod(w, axis=1) * m**m
            return w, w @ q.p + q.n[None] * (q.lift * room)[:, None]

        def out(xy, h=0.004):
            dx = surface(xy + (h, 0))[1] - surface(xy - (h, 0))[1]
            dy = surface(xy + (0, h))[1] - surface(xy - (0, h))[1]
            n = np.cross(dx, dy)
            return n / np.linalg.norm(n, axis=1, keepdims=True)

        def uv(xy):
            return (xy * scale * q.size + q.place) / size

        def bones(w):
            sums = {}
            for v, b in zip(w, q.bones):
                sums[b] = sums.get(b, 0) + float(v)
            return sums

        rows = []
        w = coords(q.flat, ring)
        for r, (i, t) in enumerate(names):
            v = np.zeros(m)
            v[i], v[(i + 1) % m] = 1 - t, t
            rims_n = q.corner_n[i] if t == 0 else q.edge_n[i]
            rows.append(mesh.vertex(v @ q.p, rims_n, uv(ring[r : r + 1])[0], bones(v)))
        rims[id(q)] = (rows, steps)
        rows = [rows]
        core = inside.mean(0)
        for f in inner:
            xy = core + (inside - core) * f
            w, p = surface(xy)
            nn = out(xy) + 0.16 * np.array(q.corner_n)
            rows.append([mesh.vertex(p[r], nn[r], uv(xy)[r], bones(w[r])) for r in range(len(xy))])
        for a, b in zip(rows[:-1], rows[1:]):
            for r in range(len(a)):
                s = (r + 1) % len(a)
                mesh.quad(a[r], a[s], b[s], b[r])
        if fine or len(ring) > m:
            w, p = surface(core[None])
            hub = mesh.vertex(p[0], out(core[None])[0], uv(core[None])[0], bones(w[0]))
            last = rows[-1]
            for r in range(len(last)):
                mesh.i += [last[r], last[(r + 1) % len(last)], hub]
        else:
            last = rows[-1]
            for r in range(1, len(last) - 1):
                mesh.i += [last[0], last[r], last[r + 1]]
    # the cut edge of a sheet, between its two sides
    for a, i, b, j in SEAMS:
        (ra, sa), (rb, sb) = rims[id(a)], rims[id(b)]
        if sa != sb:
            raise RuntimeError('the two sides of a sheet differ')
        up = [ra[(i * sa + t) % len(ra)] for t in range(sa + 1)]
        down = [rb[(j * sb + sb - t) % len(rb)] for t in range(sb + 1)]
        for t in range(sa):
            mesh.quad(up[t + 1], up[t], down[t], down[t + 1])
    for k, (pts, bones, wide, across) in enumerate(STRIPS):
        rows = 22 if fine else 9
        line, _ = spline(pts, [1] * len(pts), rows + 1)
        way = np.gradient(line, axis=0)
        last = None
        o = np.array(at[len(PANELS) + k])
        dims = boxes[len(PANELS) + k] * scale
        for r in range(rows + 1):
            t = r / rows
            d = unit(way[r])
            x = unit(across - d * (across @ d))
            n = np.cross(x, d)
            row = []
            for u, face in ((-1, 0), (0, 1), (1, 0), (0, -1)):
                p = line[r] + x * u * wide + n * face * 0.006
                if r == rows and u == 0:
                    p = p - d * wide * 0.85
                row.append(mesh.vertex(p, n * face + x * u + (d * 0.8 if r == rows else 0), (o + dims * (t - (0.85 * wide / lengths[k] if r == rows and u == 0 else 0), 0.5 + u * 0.5)) / size, bones(t)))
            if last:
                for a in range(4):
                    b = (a + 1) % 4
                    mesh.quad(last[a], last[b], row[b], row[a])
            else:
                mesh.quad(*row[::-1])
            last = row
        mesh.quad(*last)
    return mesh, scale, at, boxes, lengths


# =======================================================================================================================
# Paint
# =======================================================================================================================
LETTERS = {
    'a': [(0.7, 0.85), (0.35, 1), (0.05, 0.45), (0.3, 0.02), (0.68, 0.8), (0.72, 0.1), (0.95, 0.12)],
    'b': [(0.3, 1.4), (0.25, 2.1), (0.1, 1.2), (0.1, 0.1), (0.5, 0.1), (0.55, 0.8), (0.9, 0.85)],
    'c': [(0.55, 0.8), (0.35, 1), (0.05, 0.5), (0.3, 0), (0.65, 0.2)],
    'd': [(0.7, 0.85), (0.35, 1), (0.05, 0.45), (0.3, 0.02), (0.72, 0.9), (0.85, 2.1), (0.78, 0.2), (1.0, 0.1)],
    'e': [(0.45, 0.6), (0.35, 1), (0.05, 0.5), (0.3, 0), (0.65, 0.2)],
    'f': [(0.35, 1.3), (0.4, 2.1), (0.2, 1.4), (0.1, -0.9), (0.3, -0.5), (0.35, 0.3), (0.65, 0.4)],
    'g': [(0.7, 0.85), (0.35, 1), (0.05, 0.5), (0.35, 0.1), (0.7, 0.85), (0.6, -0.8), (0.2, -0.9), (0.45, -0.2), (0.95, 0.2)],
    'h': [(0.3, 1.5), (0.25, 2.1), (0.1, 1.2), (0.05, 0), (0.3, 0.8), (0.55, 0.95), (0.6, 0.1), (0.85, 0.1)],
    'i': [(0.15, 0.95), (0.15, 0.15), (0.45, 0.1)],
    'l': [(0.35, 1.5), (0.25, 2.2), (0.08, 1.2), (0.15, 0.1), (0.45, 0.12)],
    'm': [(0.08, 0.95), (0.08, 0), (0.3, 0.95), (0.45, 0.85), (0.45, 0), (0.7, 0.95), (0.88, 0.85), (0.88, 0.1), (1.15, 0.1)],
    'n': [(0.08, 0.95), (0.08, 0), (0.35, 0.95), (0.55, 0.85), (0.55, 0.1), (0.85, 0.1)],
    'o': [(0.4, 1), (0.05, 0.5), (0.35, 0), (0.65, 0.5), (0.42, 1), (0.85, 0.85)],
    'p': [(0.15, 0.95), (0.05, -1), (0.12, 0.6), (0.45, 1), (0.65, 0.5), (0.3, 0.02), (0.85, 0.15)],
    'r': [(0.08, 0.95), (0.2, 1.05), (0.42, 0.85), (0.38, 0.1), (0.65, 0.1)],
    's': [(0.35, 1.05), (0.45, 0.4), (0.2, 0), (0.05, 0.15), (0.6, 0.12)],
    't': [(0.25, 1.7), (0.12, 0.2), (0.45, 0.1)],
    'u': [(0.08, 0.95), (0.1, 0.1), (0.5, 0.2), (0.6, 0.95), (0.6, 0.1), (0.9, 0.1)],
    'v': [(0.08, 0.95), (0.3, 0), (0.6, 0.95), (0.85, 0.85)],
    'Q': [(0.9, 0.9), (0.45, 1.1), (0.05, 0.5), (0.45, 0), (0.95, 0.5), (0.7, 1.0), (0.55, 0.3), (1.2, -0.15)],
    'S': [(0.8, 0.95), (0.45, 1.1), (0.2, 0.8), (0.7, 0.4), (0.5, 0), (0.05, 0.15), (0.2, 0.35)],
    'A': [(0.0, 0.15), (0.2, 0), (0.6, 1.1), (0.75, 0.05), (0.6, 0.45), (0.2, 0.4), (1.0, 0.35)],
    'B': [(0.3, 1.0), (0.2, 0), (0.25, 1.1), (0.75, 0.95), (0.35, 0.55), (0.85, 0.3), (0.4, -0.02), (0.05, 0.15)],
    'V': [(0.0, 0.9), (0.2, 1.1), (0.4, 0), (0.85, 1.1), (1.0, 0.95)],
    'M': [(0.0, 0.1), (0.15, 0), (0.3, 1.1), (0.5, 0.1), (0.85, 1.1), (0.9, 0), (1.1, 0.1)],
}
WORDS = 'luna umbra et in silva nostra aves dormiunt folia legentes per noctem sine fine liber apertus est vento feruntur hodie semper memoria antiqua'.replace('q', 'g').split()


def script(size, world, pitch, seed):
    """A page of slanted handwriting as coverage 0..1; it repeats."""
    rng = np.random.default_rng(seed)
    img = np.zeros((size, size), dtype=np.float32)
    red = np.zeros_like(img)
    unit_px = size / world
    r = 4
    oy, ox = np.mgrid[-r : r + 1, -r : r + 1]

    def pen(dest, word, x, base, high, press):
        pts = [(0.0, 0.05)]
        shift = 0.12
        for ch in word:
            pts += [(px + shift, py) for px, py in LETTERS[ch]]
            shift += max(p[0] for p in LETTERS[ch]) + 0.1
        pts = np.array(pts) * (1, rng.uniform(0.9, 1.1)) + rng.normal(0, 0.03, (len(pts), 2))
        way, _ = spline(pts, [1] * len(pts), 9 * len(pts))
        px = x + (way[:, 0] + way[:, 1] * 0.32) * high
        py = base + way[:, 1] * high
        w = np.where(np.gradient(py) < 0, 1.3, 0.72) * press * unit_px * 0.0018
        for a, b, e in zip(px * unit_px, py * unit_px, w):
            ia, ib = int(a), int(b)
            spot = np.clip(e + 0.5 - np.hypot(ox + ia - a, oy + ib - b), 0, 1)
            iy, ix = (oy + ib) % size, (ox + ia) % size
            dest[iy, ix] = np.maximum(dest[iy, ix], spot)
        return x + shift * high

    lines = int(round(world / pitch))
    for k in range(lines):
        base, x = (k + 0.3) * pitch, rng.uniform(0.0, 0.05)
        first = k % 7 == 6
        while x < world - 0.03:
            big = first
            if first:
                x = pen(red, 'QSABVM'[rng.integers(6)], x, base, pitch * 0.62, 1.7) + pitch * 0.12
            else:
                x = pen(img, WORDS[rng.integers(len(WORDS))], x, base, pitch * 0.3, 1.0)
            first = False
            x += pitch * rng.uniform(0.35, 0.6)
    return img, red


PAGE_WORLD = 1.2
WRITING, INITIALS = script(1536, PAGE_WORLD, 0.05, 5)


def sample(img, u, v):
    s = img.shape[0]
    x, y = u / PAGE_WORLD * s, v / PAGE_WORLD * s
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    a, b, c_, d = (img[(y0 + i) % s, (x0 + j) % s] for i, j in ((0, 0), (0, 1), (1, 0), (1, 1)))
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c_ * (1 - fx) + d * fx) * fy


WAVES = np.random.default_rng(3).normal(size=(7, 2))


def noise(u, v, size):
    return np.sum([np.sin((u * w[0] + v * w[1]) / size + i * 2.3) for i, w in enumerate(WAVES)], 0) / 3.2


def mix(a, b, t):
    return a + (b - a) * np.asarray(t)[..., None]


def line(d, w, px):
    """Coverage of a line of half width `w`, never thinner than the texture can show."""
    return np.clip((w - np.abs(d)) / px + 0.5, 0, 1)


BASE = {
    'page': (0xF7E8C4, 0xE7CD9A),
    'plain': (0xFBF1D6, 0xEBD6AA),
    'lids': (0xFBF1D6, 0xEBD6AA),
    'coral': (0xE2403A, 0xB4262F),
    'crown': (0xF0503E, 0xCB2F34),
    'beak': (0x51445F, 0x2C2338),
}
INK = srgb(0x5A3B4A)


def paint_panel(q, xy, px, seed):
    """Colours for points of a panel's plane; `px` is one texel there."""
    x, y = xy[..., 0], xy[..., 1]
    m = len(q.flat)
    away = []
    for i in range(m):
        a, b = q.flat[i], q.flat[(i + 1) % m]
        e = unit(b - a)
        away.append((x - a[0]) * -e[1] + (y - a[1]) * e[0])
    away = np.array(away)
    room = np.clip(away.min(0), 0, 1)
    world = q.mid + x[..., None] * q.x + y[..., None] * q.y
    light, dark = (srgb(h) for h in BASE[q.kind])
    paper = q.kind in ('page', 'plain', 'lids')
    u, v = (world[..., 0] + 7, -world[..., 2] + 7) if q.text == 'wing' else (x + seed * 0.37 + 5, y + seed * 0.23 + 5)

    # old paper: clouded, a little darker and browner towards the folds, with fibres
    cloud = noise(u, v, 0.09) * 0.5 + 0.5
    out = mix(np.broadcast_to(light, (*x.shape, 3)), dark, np.clip(0.12 + 0.3 * cloud, 0, 1) * 0.55 + 0.4 * smoothstep(0.06, 0.0, room))
    out = out * (0.93 if seed % 2 else 1.02)  # every second facet a little darker
    fibre = noise(u * 0.4 + v, v * 4 + u, 0.008) * noise(u, v, 0.021)
    out = out * (1 + 0.035 * np.clip(fibre, -1, 1))[..., None]
    if paper:
        spot = noise(u, v, 0.03) * noise(u + 3, v, 0.047)
        out = mix(out, srgb(0xC99A5C), smoothstep(0.72, 1.0, spot) * 0.35)
    if q.kind == 'page':
        rim = np.min([d if not s else np.full_like(d, 1.0) for d, s in zip(away, q.shared)], 0)
        clear = smoothstep(0.012, 0.03, rim) * (smoothstep(0.011, 0.026, room) if q.text else smoothstep(0.012, 0.022, room))
        fade = 0.62 + 0.2 * cloud
        out = mix(out, INK, sample(WRITING, u, v) * clear * fade)
        out = mix(out, srgb(0xC63C36), sample(INITIALS, u, v) * clear * 0.85)
        ruled = np.abs((v / 0.05) % 1 - 0.24) * 0.05
        out = mix(out, srgb(0xB98A62), line(ruled, 0.0006, px) * clear * 0.25)
    elif q.kind == 'coral':
        # printed waves, as on fancy endpapers
        s = 0.062
        best = np.full(x.shape, 9.0)
        row = np.floor(v / (s * 0.5))
        done = np.zeros(x.shape, dtype=bool)
        for k in (0, -1, -2):
            r = row + k
            cu = (u / (2 * s) - 0.5 * (r % 2)) % 1 - 0.5
            d = np.hypot(cu * 2 * s, v - r * s * 0.5) / s
            hit = (d < 1) & ~done
            best[hit] = d[hit]
            done |= hit
        rings = np.min([np.abs(best - f) for f in (0.96, 0.68, 0.4)], 0) * s
        out = mix(out, srgb(0xFFA488), line(rings, 0.0022, px) * smoothstep(0.008, 0.02, room) * 0.5)
    elif q.kind == 'beak':
        out = mix(out, srgb(0x8A7898), smoothstep(0.0, 0.05, room) * (0.5 + 0.5 * np.sin(x * 60)) * 0.12)
    # folds: brown in the bend, worn pale on its crest; cut edges are only a little dirty
    tone = srgb(0x9C5630) if paper else srgb(0x7E1430) if q.kind != 'beak' else srgb(0x160F20)
    pale = srgb(0xFFFBEC) if paper else srgb(0xFFB49C) if q.kind != 'beak' else srgb(0xA08CB0)
    for d, shared in zip(away, q.shared):
        wob = d + 0.0016 * noise(u, v, 0.02)
        if shared:
            out = mix(out, tone, smoothstep(0.034, 0.004, wob) * (0.62 if paper else 0.75))
            worn = smoothstep(0.0062, 0.0026, wob) * np.clip(0.75 + 0.5 * noise(u, v, 0.03), 0, 1)
            out = mix(out, pale, worn * (0.4 if paper else 0.22))
        else:
            out = mix(out, tone, smoothstep(0.013, 0.001, wob) * 0.5)
    if q.kind == 'lids':
        # a sleeping eye on each side of the bow
        i = [k for k, p in enumerate(q.p) if p[2] > 0.7][0]
        j = [k for k, p in enumerate(q.p) if abs(p[0]) > 0.25][0]
        at = q.flat[i] * 0.4 + q.flat[j] * 0.34 + q.flat[(np.arange(m) != i) & (np.arange(m) != j)].mean(0) * 0.26
        up = np.array((np.dot((0, 1, 0), q.x), np.dot((0, 1, 0), q.y)))
        up = unit(up)
        rt = np.array((up[1], -up[0]))
        a, b = (x - at[0]) * rt[0] + (y - at[1]) * rt[1], (x - at[0]) * up[0] + (y - at[1]) * up[1]
        arc = np.where(b < 0.012, np.abs(np.hypot(a, b * 1.2) - 0.05), 1)
        out = mix(out, srgb(0x2A2036), line(arc, 0.0062, px))
        for t in (-0.75, 0, 0.75):
            e = np.array((np.sin(t), -np.cos(t)))
            along = a * e[0] + b * 1.2 * e[1]
            off = np.abs(a * -e[1] + b * 1.2 * e[0])
            out = mix(out, srgb(0x2A2036), line(off, 0.0045, px) * ((along > 0.05) & (along < 0.072)))
        fore = np.sign((q.flat[i] - at) @ rt)
        out = mix(out, srgb(0xF4836E), np.exp(-(((a - fore * 0.095) / 0.03) ** 2 + ((b + 0.03) / 0.019) ** 2)) * 0.75)
    if q.kind == 'plain' and q in HEAD:
        # a faint blush under the eye
        d = np.hypot((np.abs(world[..., 0]) - 0.112) / 0.03, (world[..., 1] - 1.226) / 0.02, (world[..., 2] - 0.56) / 0.04)
        out = mix(out, srgb(0xF48C78), np.exp(-(d**2)) * 0.75)
    return np.clip(out, 0, 1)


def paint(size, scale, at, boxes, lengths):
    img = np.zeros((size, size, 4), dtype=np.float32)
    img[..., :3] = srgb(0xEBD6AA)
    pad = 3
    for k, q in enumerate(PANELS):
        x0, y0 = (np.array(at[k]) - pad).astype(int)
        x1, y1 = np.ceil(np.array(at[k]) + boxes[k] * scale + pad).astype(int)
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        s = scale * q.size
        xy = (np.stack([gx, gy], -1) - q.place) / s
        img[y0:y1, x0:x1, :3] = paint_panel(q, xy, 1 / s, k)
    for k in range(len(STRIPS)):
        i = len(PANELS) + k
        x0, y0 = (np.array(at[i]) - pad).astype(int)
        w, h = boxes[i] * scale
        gx, gy = np.meshgrid(np.arange(x0, int(x0 + w + 2 * pad)), np.arange(y0, int(y0 + h + 2 * pad)))
        t, u = np.clip((gx - at[i][0]) / w, 0, 1), np.clip((gy - at[i][1]) / h, 0, 1) * 2 - 1
        out = mix(np.broadcast_to(srgb(0x1793B8), (*t.shape, 3)), srgb(0x62E4EE), t)
        weave = np.sin(t * lengths[k] * 900) * np.sin(u * 60)
        out = out * (1 + 0.03 * weave[..., None])
        out = mix(out, srgb(0xD8FBF6), smoothstep(0.1, 0.05, np.abs(np.abs(u) - 0.62)) * 0.75)
        out = mix(out, srgb(0x0E5478), smoothstep(0.84, 1.0, np.abs(u)) * 0.7)
        img[y0 : y0 + t.shape[0], x0 : x0 + t.shape[1], :3] = out
    return img


# ---- eyes: beads on the sides of the head ------------------------------------------------------------------------------------------
def eye(sx, w, h):
    q = next(q for q in HEAD if q.kind == 'plain' and np.any(q.p[:, 1] > 1.49) and q.p[:, 0].sum() * sx > 0)
    at = np.array((0.112 * sx, 1.318, 0.55)) - q.mid
    at = np.array((at @ q.x, at @ q.y))
    up = np.array((0, 1, 0)) - q.n * q.n[1]
    up = unit(up)
    right = np.cross(up, q.n)
    X = np.array((right @ q.x, right @ q.y))
    Y = np.array((up @ q.x, up @ q.y))
    grid = np.array([at + X * u * EYE[0] + Y * v * EYE[1] for v in np.linspace(-1, 1, h) for u in np.linspace(-1, 1, w)])
    p = coords(q.flat, grid) @ q.p + q.n * 0.004
    mid = coords(q.flat, at[None]) @ q.p
    return {'centre': mid[0].tolist(), 'w': w, 'h': h, 'points': np.round(p, 5).ravel().tolist()}


EYE = (0.054, 0.062)
LOOK = {
    'aspect': EYE[0] / EYE[1],
    'inner': (-0.78, 0.0),
    'top': (0.0, 0.8),
    'outer': (0.78, 0.0),
    'bottom': (0.0, -0.8),
    'round': 1.0,
    'white': '#17111f',
    'iris': {'at': (0.0, 0.0), 'r': (0.74, 0.76), 'dark': '#17111f', 'mid': '#1f1829', 'light': '#5e4f78'},
    'pupil': {'r': (0.42, 0.44), 'color': '#120c1a'},
    'shine': (-0.22, 0.3, 0.24),
    'ink': '#17111f',
    'lid': 0.06,
    'flick': (0.0, 0.0),
    'lashes': 0,
}


def write(folder, size, fine):
    os.makedirs(folder, exist_ok=True)
    mesh, scale, at, boxes, lengths = build(size, fine)
    n = len(mesh.p)
    joints, weights = np.zeros((n, 4), dtype=np.uint8), np.zeros((n, 4), dtype=np.int32)
    for i, w in enumerate(mesh.w):
        top4 = sorted(((v, b) for b, v in w.items() if v > 0), reverse=True)[:4]
        total = sum(v for v, _ in top4)
        for j, (v, b) in enumerate(top4):
            joints[i, j], weights[i, j] = RIG.index(b), round(v / total * 255)
        weights[i, 0] += 255 - weights[i].sum()
    p = np.array(mesh.p)
    with open(f'{folder}/foldwing.bin', 'wb') as f:
        f.write(p.astype('<f4').tobytes())
        f.write(np.round(np.array(mesh.n) * 32767).astype('<i2').tobytes())
        f.write(b'\0' * (-(n * 6) % 4))
        f.write(np.round(np.clip(np.array(mesh.uv), 0, 1) * 65535).astype('<u2').tobytes())
        f.write(joints.tobytes())
        f.write(weights.astype(np.uint8).tobytes())
        f.write(np.array(mesh.i, dtype='<u4').tobytes())
    grid = (22, 16) if fine else (9, 7)
    meta = {'id': 'foldwing', 'vertexCount': n, 'indexCount': len(mesh.i), 'eyes': [eye(1, *grid), eye(-1, *grid)], 'look': LOOK}
    meta['bounds'] = {'min': p.min(0).tolist(), 'max': p.max(0).tolist()}
    json.dump(meta, open(f'{folder}/foldwing.json', 'w'))
    img = paint(size, scale, at, boxes, lengths)
    im = bpy.data.images.new('paint', size, size, alpha=True)
    im.alpha_mode = 'CHANNEL_PACKED'
    im.pixels.foreach_set(img.ravel())
    im.filepath_raw = f'{folder}/foldwing.png'
    im.file_format = 'PNG'
    im.save()
    print('wrote', n, 'verts', len(mesh.i) // 3, 'tris', round(scale), 'texels per unit')


OUT = os.path.join(ROOT, '.cache/hi/out')
if 'game' not in sys.argv:
    write(OUT, 2048, True)
if 'draft' not in sys.argv:
    write(OUT + '/game', 1024, False)
