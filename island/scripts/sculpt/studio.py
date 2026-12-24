"""What the creatures share: fur, limbs, brush strokes and eye sheets, on top of kit.Sculpt."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import Cut, Ell, Gem, Ring, Sculpt, Sheet, Tube, V, rot, smoothstep, spline, srgb  # noqa: E402,F401

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
DRAFT = 'draft' in sys.argv
GAME = 'game' in sys.argv  # only the light version
EDGE = 0.0012


def cover(d, soft=EDGE):
    return (0.5 - np.clip(d / (2 * soft), -0.5, 0.5))[:, None]


def col(x):
    return np.asarray(x)[:, None]


def mix(a, b, t):
    return a + (b - a) * t


def mirror(lines):
    return lines + [([(-x, y, z) for x, y, z in pts], w) for pts, w in lines]


def line_field(p, lines):
    """Signed distance to the nearest stroke's edge, negative inside."""
    best = np.full(len(p), 1.0, dtype=np.float32)
    for q, w in lines:
        pad = 0.04 + w.max()
        near = np.all((p > q.min(0) - pad) & (p < q.max(0) + pad), axis=1)
        if not near.any():
            continue
        x = p[near]
        d = np.full(len(x), 1.0, dtype=np.float32)
        for a, b, wa, wb in zip(q[:-1], q[1:], w[:-1], w[1:]):
            ab = b - a
            t = np.clip(((x - a) @ ab) / (ab @ ab + 1e-12), 0, 1)
            np.minimum(d, np.linalg.norm(x - a - t[:, None] * ab, axis=1) - (wa + (wb - wa) * t), out=d)
        best[near] = np.minimum(best[near], d)
    return best


def spots(p, at, sizes):
    """Signed distance to the nearest of many round dots."""
    best = np.full(len(p), 1.0, dtype=np.float32)
    for c, r in zip(at, sizes):
        near = np.abs(p - c).max(1) < r + 0.02
        best[near] = np.minimum(best[near], np.linalg.norm(p[near] - c, axis=1) - r)
    return best


def star_field(p, at, right, up, r, waist=0.42, points=5, turn=0.0):
    """Signed distance, near enough, to a flat star facing the skin at `at`."""
    d = p - np.array(at)
    u, v = d @ np.array(right), d @ np.array(up)
    a = np.arctan2(u, v) + turn
    step = np.pi / points
    ang = np.abs((a / step + 1) % 2 - 1) * step  # 0 at a point, step at a notch
    # the edge runs from the point (angle 0, r) to the notch (angle step, r * waist)
    px, py = np.hypot(u, v) * np.cos(ang), np.hypot(u, v) * np.sin(ang)
    qx, qy = r * waist * np.cos(step), r * waist * np.sin(step)
    ex, ey = qx - r, qy
    n = np.hypot(ex, ey)
    side = ((px - r) * ey - py * ex) / n
    far = np.linalg.norm(d, axis=1) - r * 1.6
    return np.maximum(side, far)


def cells(p, at):
    """For each point: the nearest of `at`, how far it is, and the distance to the border with the next one."""
    at = np.asarray(at, dtype=np.float32)
    first, d1, d2 = np.empty(len(p), dtype=int), np.empty(len(p), dtype=np.float32), np.empty(len(p), dtype=np.float32)
    for i in range(0, len(p), 40000):
        d = np.linalg.norm(p[i : i + 40000, None] - at[None], axis=2)
        two = np.argpartition(d, 1, axis=1)[:, :2]
        pair = np.take_along_axis(d, two, 1)
        swap = pair[:, 0] > pair[:, 1]
        first[i : i + 40000] = np.where(swap, two[:, 1], two[:, 0])
        d1[i : i + 40000], d2[i : i + 40000] = pair.min(1), pair.max(1)
    return first, d1, (d2 - d1) / 2


def comb(u, v, size):
    """Distance to the walls of a honeycomb laid over (u, v), as a share of a cell."""
    x, y = u / size, v / size
    a = np.stack([(x + 0.5) % 1 - 0.5, (y + 0.8660254) % 1.7320508 - 0.8660254])
    b = np.stack([x % 1 - 0.5, y % 1.7320508 - 0.8660254])
    near = np.where((a**2).sum(0) < (b**2).sum(0), a, b)
    q = np.abs(near)
    return 0.5 - np.maximum(q[0] * 0.5 + q[1] * 0.8660254, q[0])


def seam(near, tag, others, w):
    """Signed distance to the ink where one material meets others."""
    o = np.min(np.stack([near[t] for t in others]), 0)
    return np.where(near[tag] < 4 * w + 0.006, np.abs(near[tag] - o) / 2 - w, 1)


class Studio(Sculpt):
    def __init__(self, creature):
        super().__init__(creature, f'{ROOT}/public/creatures/{creature}.json')

    # ---- shapes ------------------------------------------------------------------------------------------------

    def ball(self, c, r, bones, tag='fur', k=0.05, turn=None):
        return self.add(Ell(c, r if np.ndim(r) else (r, r, r), turn, tag=tag, bones=bones, k=k))

    def tube(self, pts, radii, bones, tag='fur', k=0.05, n=24, **kw):
        return self.add(Tube(pts, radii, n=n, tag=tag, bones=bones, k=k, **kw))

    def fur(self, pts, r, bones, tag='fur', k=0.028, flat=0.6, normal=(0, 0, 1), waist=0.56, n=20):
        """A lock: straight sides running to a point."""
        return self.tube(pts, [r, r * waist, 0.002], bones, tag, k, n, flat=flat, normal=normal, straight=True)

    def leaf(self, a, way, length, wide, bones, normal=(1, 0, 0), curl=(0, 0, 0), tag='leaf', flat=0.3, k=0.005):
        """A pointed blade, broadest below the middle."""
        a, d, c = np.array(a, dtype=float), np.array(way, dtype=float), np.array(curl, dtype=float)
        d /= np.linalg.norm(d)
        pts = [a - d * 0.04, a + d * length * 0.42, a + d * length * 0.78 + c * 0.3, a + d * length + c]
        return self.tube(pts, [wide * 0.55, wide, wide * 0.42, 0.002], bones, tag, k, 26, flat=flat, normal=normal)

    def bib(self, y, drop, z, bones, tag='bib', r=0.075, spread=0.135, n=7, k=0.022):
        """Overlapping locks across the chest, longest in the middle."""
        for i in np.linspace(-1, 1, n):
            low = y - drop * (1 - 0.62 * i * i)
            x0, x1, z1 = i * spread * 0.68, i * spread * 1.1, z - 0.09 * i * i
            self.fur([(x0, y + 0.02, z - 0.08 - 0.03 * abs(i)), ((x0 + x1) / 2, (y + low) / 2, z1 - 0.005), (x1, low, z1)], r, bones, tag, k, 0.62, waist=0.72)

    def paw(self, x, z, bone, r=0.063, tag='fur', long=1.25, toes=3):
        """Three or four toes on a pad. Returns the ink lines between them."""
        self.ball((x, r * 0.88, z + 0.012), (r, r * 0.84, r * long), [bone], tag, 0.03)
        spread = np.linspace(-1, 1, toes)
        for a in spread:
            q = r * (0.46 if abs(a) < 0.5 else 0.41)
            self.ball((x + a * r * 0.6, r * 0.57, z + r * (1.17 - 0.24 * a * a)), (q, r * 0.54, q * 1.25), [bone], tag, 0.007)
        gaps = (spread[1:] + spread[:-1]) / 2
        return [
            ([(x + a * r * 0.62, r * 0.95, z + r * 1.32), (x + a * r * 0.62, r * 0.55, z + r * 1.62), (x + a * r * 0.62, r * 0.12, z + r * 1.5)], 0.0045)
            for a in gaps
        ]

    def ear(self, path, radii, dig, dug, bones, out, flat=0.45, hollow=0.62):
        self.tube(path, radii, bones, k=0.025, flat=flat, normal=out)
        self.add(Tube(dig, dug, n=20, flat=hollow, normal=out, tag='ear', bones=None, k=0.008, carve=True))

    def front(self, x, y, far=0.9, near=-0.1):
        """The z of the skin at (x, y), seen from the front."""
        z = np.linspace(far, near, 2001, dtype=np.float32)
        f = self.field(np.stack([np.full_like(z, x), np.full_like(z, y), z], 1))
        return float(z[np.argmax(f < 0)])

    # ---- paint -------------------------------------------------------------------------------------------------

    def strokes(self, lines, steps=7, even=False):
        """Lines given roughly, laid on the skin, thin at both ends unless even."""
        out = []
        for pts, width in lines:
            p = np.array(pts, dtype=np.float32)
            dense = [a + (b - a) * t for a, b in zip(p[:-1], p[1:]) for t in np.linspace(0, 1, steps, endpoint=False)]
            q = self.to_surface(np.array([*dense, p[-1]]), 5)
            t = np.linspace(0, 1, len(q))
            swell = np.ones(len(q)) if even else 0.18 + 0.82 * np.sin(np.pi * np.clip(t * 0.86 + 0.12, 0, 1)) ** 0.7
            out.append((q, width * swell))
        return out

    def tags(self, p):
        """nearest() with helpers: region(tag) is where that material shows."""
        near = self.nearest(p)
        names = [t for t in near if t != 'ear']
        d = np.stack([near[t] for t in names])

        def region(tag, slip=0.012):
            i = names.index(tag)
            if len(names) == 1:
                return np.ones((len(p), 1))
            # Where fur swells to meet another part, the skin there is still fur.
            own = d[i] + (0 if tag == names[0] else np.where(d[i] > slip, 1, 0))
            others = np.min(np.stack([d[j] + np.where((d[j] > slip) & (j != 0), 1, 0) for j in range(len(names)) if j != i]), 0)
            return cover((own - others) / 2)

        def hollow(tag=None):
            """The inside of the ears."""
            return cover(np.maximum(near['ear'] - 0.006, near[tag or names[0]] + 0.004))

        return near, region, hollow

    def along(self, p, pts, n=60):
        """How far along a curve each point lies (0..1), and its angle around it."""
        q, _ = spline(pts, [1] * len(pts), n)
        t = np.empty(len(p), dtype=np.float32)
        ang = np.empty(len(p), dtype=np.float32)
        tan = np.gradient(q, axis=0)
        tan /= np.linalg.norm(tan, axis=1, keepdims=True)
        side = np.cross(tan, (0, 1, 0.01))
        side /= np.linalg.norm(side, axis=1, keepdims=True)
        up = np.cross(side, tan)
        for i in range(0, len(p), 20000):
            x = p[i : i + 20000]
            near = np.argmin(((x[:, None] - q[None]) ** 2).sum(-1), 1)
            off = x - q[near]
            t[i : i + 20000] = (near + np.clip((off * tan[near]).sum(1) * n / np.linalg.norm(np.diff(q, axis=0), axis=1).sum(), -0.5, 0.5)) / (n - 1)
            ang[i : i + 20000] = np.arctan2((off * up[near]).sum(1), (off * side[near]).sum(1))
        return t, ang

    def strands(self, p, tubes):
        """For locks and feathers: which one is outermost, how far along it (0..1), and how far off its middle."""
        best = np.full(len(p), 1.0, dtype=np.float32)
        which = np.full(len(p), -1)
        along, off = np.zeros(len(p), dtype=np.float32), np.ones(len(p), dtype=np.float32)
        for k, part in enumerate(tubes):
            near = np.where(np.all((p > part.lo - 0.02) & (p < part.hi + 0.02), axis=1))[0]
            near = near[part.dist(p[near]) < best[near]] if len(near) else near
            if not len(near):
                continue
            q, line = p[near], part.p
            i = np.argmin(((q[:, None] - line[None, ::2]) ** 2).sum(-1), 1) * 2
            tan = line[np.minimum(i + 1, len(line) - 1)] - line[np.maximum(i - 1, 0)]
            tan /= np.linalg.norm(tan, axis=1, keepdims=True) + 1e-9
            step = q - line[i]
            size = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
            best[near], which[near] = part.dist(q), k
            off[near] = np.abs((step * np.cross(tan, part.n)).sum(1))
            along[near] = np.clip(i / (len(line) - 1) + (step * tan).sum(1) / size, 0, 1)
        return which, along, off

    def finish(self, out, p, n, glow=None, depth=0.42, tint=(1, 1, 1)):
        """Soft shadow in the folds, and the glow in alpha."""
        glow = np.zeros(len(p)) if glow is None else np.clip(np.asarray(glow).reshape(-1), 0, 1)
        shut = smoothstep(0.12, 0.75, self.occlusion(p, n)) * (1 - glow)
        out = out * (1 - depth * col(shut) * np.array(tint))
        return np.column_stack([out, glow])

    # ---- eyes --------------------------------------------------------------------------------------------------

    def eye(self, at, size, turn=0.8, w=22, h=16):
        """A sheet of points lying on the face, under the eye drawing. Row by row, bottom to top."""
        c = self.to_surface(np.array([at]))[0]
        n = self.normal(c[None])[0] * np.array([turn, turn, 1])
        n /= np.linalg.norm(n)
        right = np.cross((0, 1, 0), n)
        right /= np.linalg.norm(right)
        up = np.cross(n, right)
        grid = np.array(
            [c + right * u * size[0] + up * v * size[1] for v in np.linspace(-1, 1, h) for u in np.linspace(-1, 1, w)],
            dtype=np.float32,
        )
        n = n.astype(np.float32)
        # slide along the view of the face, not along the skin, so the drawing keeps its shape
        for _ in range(8):
            grid -= n * (self.field(grid, 0.2) / np.maximum(self.normal(grid) @ n, 0.35))[:, None]
        grid += n * 0.0035
        return {'centre': c.tolist(), 'w': w, 'h': h, 'points': np.round(grid, 5).ravel().tolist()}

    def eyes(self, at, size, turn=0.8):
        self.eye_spec = at, size, turn
        return [self.eye((sx * at[0], at[1], at[2]), size, turn) for sx in (1, -1)]

    def save(self, colour, extra, cell=0.006, triangles=52000, size=2048, light=4000, **kw):
        at, wide, turn = self.eye_spec
        sheets = [self.eye((sx * at[0], at[1], at[2]), wide, turn, 9, 7) for sx in (1, -1)]
        out = os.path.join(ROOT, '.cache/hi/out')
        self.export(
            None if GAME else out,
            cell=cell * 1.75 if DRAFT else cell,
            triangles=triangles // 2 if DRAFT else triangles,
            size=size // 2 if DRAFT else size,
            colour=colour,
            extra=extra,
            game=None if DRAFT else (out + '/game', light, 1024, {**extra, 'eyes': sheets}),
            **kw,
        )
