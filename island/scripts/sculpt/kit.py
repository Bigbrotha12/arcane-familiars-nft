"""Sculpting kit for the detailed creature models. Runs inside Blender (needs bpy, numpy and openvdb).

A creature is a list of parts (distance fields) with a colour tag and the bones that move it. The kit meshes the
blended field, thins the mesh, unwraps it, paints every texel by asking the sculpt for its colour, and writes the
format the game reads (see src/creatures/format.ts).
Axes are the game's: x to the creature's left, y up, z forward.
"""
import json
import mmap
import os
import time
import traceback

import bpy
import numpy as np
import openvdb as vdb

F = np.float32


def V(*p):
    return np.array(p, dtype=F)


def unit(v):
    v = np.asarray(v, dtype=F)
    return v / (np.linalg.norm(v) + 1e-9)


def shared(shape):
    return np.frombuffer(mmap.mmap(-1, int(np.prod(shape)) * 4), dtype=F).reshape(shape)


def share_out(jobs, work, hands=4):
    """Runs work(job) for every job over a few forked children, which write into shared() arrays."""
    kids = []
    for h in range(hands):
        pid = os.fork()
        if pid == 0:
            code = 1
            try:
                for job in jobs[h::hands]:
                    work(job)
                code = 0
            except Exception:
                traceback.print_exc()
            finally:
                os._exit(code)
        kids.append(pid)
    if any([os.waitpid(k, 0)[1] for k in kids]):
        raise RuntimeError('a worker failed')


def srgb(hexcode):
    return np.array([(hexcode >> 16 & 255) / 255, (hexcode >> 8 & 255) / 255, (hexcode & 255) / 255], dtype=F)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def spline(points, radii, n, straight=False):
    """Catmull-Rom through the points, with the radii eased along."""
    p = np.array(points, dtype=F)
    r = np.array(radii, dtype=F)
    if len(p) == 2:
        t = np.linspace(0, 1, n)[:, None]
        return p[0] * (1 - t) + p[1] * t, r[0] * (1 - t[:, 0]) + r[1] * t[:, 0]
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out, rad = [], []
    seg = len(p) - 1
    for u in np.linspace(0, seg, n):
        i = min(int(u), seg - 1)
        t = u - i
        a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
        s = t if straight else t * t * (3 - 2 * t)
        rad.append(r[i] * (1 - s) + r[i + 1] * s)
    return np.array(out, dtype=F), np.array(rad, dtype=F)


class Part:
    def __init__(self, tag='', bones=None, k=0.01, carve=False, bias=0.0):
        self.tag, self.bones, self.k, self.carve, self.bias = tag, bones, k, carve, bias


class Ell(Part):
    def __init__(self, c, r, rot=None, **kw):
        super().__init__(**kw)
        self.c, self.r = V(*c), V(*r)
        self.rot = np.eye(3, dtype=F) if rot is None else rot
        m = float(max(r))
        self.lo, self.hi = self.c - m, self.c + m

    def dist(self, p):
        q = (p - self.c) @ self.rot
        a = np.linalg.norm(q / self.r, axis=1)
        b = np.linalg.norm(q / (self.r * self.r), axis=1)
        return np.where(a < 1e-4, -self.r.min(), a * (a - 1) / np.maximum(b, 1e-6))


class Tube(Part):
    """A tapered tube along a curve. `flat` squeezes it along `normal`, for fur, ears and cloth."""

    def __init__(self, pts, radii, n=12, flat=1.0, normal=(0, 0, 1), straight=False, **kw):
        super().__init__(**kw)
        self.p, self.rad = spline(pts, radii, n, straight)
        self.flat, self.n = flat, unit(normal)
        m = self.rad.max()
        self.lo, self.hi = self.p.min(0) - m, self.p.max(0) + m
        self.q = self.squash(self.p)

    def squash(self, p):
        if self.flat == 1.0:
            return p
        return p + np.outer(p @ self.n, self.n) * (1 / self.flat - 1)

    def dist(self, p):
        x = self.squash(p)
        best = np.full(len(p), 1e3, dtype=F)
        for i in range(len(self.q) - 1):
            a, b, ra, rb = self.q[i], self.q[i + 1], self.rad[i], self.rad[i + 1]
            ab = b - a
            t = np.clip(((x - a) @ ab) / (ab @ ab + 1e-12), 0, 1)
            d = np.linalg.norm(x - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)
            np.minimum(best, d, out=best)
        if self.flat == 1.0:
            return best
        return best * (0.5 + 0.5 * self.flat)


class Ring(Part):
    """A loop of cloth: a tube of elliptic section around a tilted ellipse."""

    def __init__(self, c, rx, rz, section, tilt=0.0, wave=0.0, waves=5, phase=0.0, roll=0.0, **kw):
        super().__init__(**kw)
        self.c, self.rx, self.rz, self.sec = V(*c), rx, rz, section
        self.tilt, self.wave, self.waves, self.phase = tilt, wave, waves, phase
        m = max(rx, rz) + max(section) + abs(wave)
        self.lo, self.hi = self.c - m, self.c + m
        self.roll = roll

    def dist(self, p):
        q = p - self.c
        cs, sn = np.cos(self.tilt), np.sin(self.tilt)
        y = q[:, 1] * cs - q[:, 2] * sn
        z = q[:, 1] * sn + q[:, 2] * cs
        cr, sr = np.cos(self.roll), np.sin(self.roll)
        x = q[:, 0] * cr - y * sr
        y = q[:, 0] * sr + y * cr
        a = np.arctan2(x / self.rx, z / self.rz)
        r = np.hypot(x / self.rx, z / self.rz)
        mean = np.hypot(np.sin(a) * self.rx, np.cos(a) * self.rz)
        y = y - self.wave * np.sin(a * self.waves + self.phase)
        u, v = (r - 1) * mean / self.sec[0], y / self.sec[1]
        return (np.hypot(u, v) - 1) * min(self.sec)


class Cut(Part):
    """Another shape trimmed by planes (point, outward normal) and hollowed by `less`: armour, shells, lids."""

    def __init__(self, shape, planes=(), less=None, soft=0.012, **kw):
        super().__init__(**kw)
        self.shape, self.less, self.soft = shape, less, soft
        self.planes = [(V(*a), unit(n)) for a, n in planes]
        self.lo, self.hi = shape.lo, shape.hi

    def dist(self, p):
        d = self.shape.dist(p)
        rest = [(p - a) @ n for a, n in self.planes]
        if self.less is not None:
            rest.append(-self.less.dist(p))
        for e in rest:
            h = np.maximum(self.soft - np.abs(d - e), 0) / self.soft
            d = np.maximum(d, e) + h * h * self.soft * 0.25
        return d


class Sheet(Part):
    """A thin membrane: a flat outline (points in the plane of u and v from `at`), bowed by `bow` along its normal."""

    def __init__(self, at, u, v, outline, thick=0.006, bow=0.0, **kw):
        super().__init__(**kw)
        self.at, self.u, self.v = V(*at), unit(u), unit(v)
        self.n = unit(np.cross(self.u, self.v))
        self.o, self.thick, self.bow = np.array(outline, dtype=F), thick, bow
        self.size = np.abs(self.o).max()
        world = self.at + np.outer(self.o[:, 0], self.u) + np.outer(self.o[:, 1], self.v)
        pad = thick + abs(bow)
        self.lo, self.hi = world.min(0) - pad, world.max(0) + pad

    def dist(self, p):
        q = p - self.at
        x, y, z = q @ self.u, q @ self.v, q @ self.n
        z = z - self.bow * ((x * x + y * y) / self.size**2)
        best, inside = np.full(len(p), 1e3, dtype=F), np.zeros(len(p), dtype=bool)
        for (ax, ay), (bx, by) in zip(self.o, np.roll(self.o, -1, 0)):
            ex, ey, wx, wy = bx - ax, by - ay, x - ax, y - ay
            t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12), 0, 1)
            np.minimum(best, np.hypot(wx - ex * t, wy - ey * t), out=best)
            if ey != 0:
                inside ^= ((ay > y) != (by > y)) & (wx < ex * wy / ey)
        flat = np.where(inside, -best, best)
        a, b = flat, np.abs(z) - self.thick
        return np.where((a > 0) & (b > 0), np.hypot(a, b), np.maximum(a, b))


class Gem(Part):
    """A crystal from a to b: flat sides, and a point taking up the last `tip` of its length."""

    def __init__(self, a, b, r, sides=6, tip=0.35, turn=0.0, lean=0.0, **kw):
        super().__init__(**kw)
        a, b = V(*a), V(*b)
        axis = b - a
        size = np.linalg.norm(axis)
        axis /= size
        u = unit(np.cross(axis, (0.31, 0.2, 0.93)))
        v = np.cross(axis, u)
        top = b + (u * lean * r)
        self.planes = [(a, -axis)]
        for i in range(sides):
            t = turn + 2 * np.pi * i / sides
            d = u * np.cos(t) + v * np.sin(t)
            wide = r * (1 + 0.12 * np.sin(i * 2.4))
            self.planes.append((a + d * wide, unit(d - axis * 0.06)))
            self.planes.append((top, unit(d * size * tip + axis * wide)))
        self.lo, self.hi = np.minimum(a, b) - r * 1.2, np.maximum(a, b) + r * 1.2

    def dist(self, p):
        return np.max([(p - a) @ n for a, n in self.planes], axis=0)


def rot(axis, angle):
    x, y, z = unit(axis)
    c, s = np.cos(angle), np.sin(angle)
    C = 1 - c
    return np.array(
        [
            [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
            [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
            [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
        ],
        dtype=F,
    )


class Sculpt:
    def __init__(self, creature, rig_json):
        self.id = creature
        self.rig = json.load(open(rig_json))
        self.bone = {b['name']: i for i, b in enumerate(self.rig['bones'])}
        self.rest = np.array([b['rest'] for b in self.rig['bones']], dtype=F)
        self.parts = []

    def add(self, part):
        self.parts.append(part)
        return part

    def both(self, make):
        """Calls make(side, letter) for the left and the right."""
        for s, letter in ((1, 'L'), (-1, 'R')):
            make(s, letter)

    # ---- field -------------------------------------------------------------------------------------------------

    def field(self, p, reach=0.05):
        out = np.full(len(p), 1.0, dtype=F)
        for part in self.parts:
            pad = reach + part.k * 1.5
            near = np.all((p > part.lo - pad) & (p < part.hi + pad), axis=1)
            if not near.any():
                continue
            d = part.dist(p[near]).astype(F)
            cur = out[near]
            k = max(part.k, 1e-5)
            if part.carve:
                h = np.maximum(k - np.abs(cur + d), 0) / k
                out[near] = np.maximum(cur, -d) + h * h * k * 0.25
            else:
                h = np.maximum(k - np.abs(cur - d), 0) / k
                out[near] = np.minimum(cur, d) - h * h * k * 0.25
        return out

    def normal(self, p, e=0.003):
        n = np.zeros_like(p)
        for a in range(3):
            d = np.zeros(3, dtype=F)
            d[a] = e
            n[:, a] = self.field(p + d) - self.field(p - d)
        return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9)

    def to_surface(self, p, steps=4):
        p = np.asarray(p, dtype=F).reshape(-1, 3).copy()
        for _ in range(steps):
            p -= self.normal(p) * self.field(p, 0.2)[:, None]
        return p

    def nearest(self, p, reach=0.08):
        """Per tag: how far each point is from the closest part with that tag."""
        out = {}
        for part in self.parts:
            near = np.all((p > part.lo - reach) & (p < part.hi + reach), axis=1)
            d = np.full(len(p), 1.0, dtype=F)
            if near.any():
                raw = part.dist(p[near])
                d[near] = (np.abs(raw) if part.carve else raw) + part.bias
            out[part.tag] = np.minimum(out.get(part.tag, 1.0), d)
        return out

    # ---- mesh --------------------------------------------------------------------------------------------------

    def mesh(self, cell, triangles):
        t0 = time.time()
        lo = np.min([q.lo for q in self.parts if not q.carve], axis=0) - 4 * cell
        hi = np.max([q.hi for q in self.parts if not q.carve], axis=0) + 4 * cell
        dims = np.ceil((hi - lo) / cell).astype(int) + 1
        axes = [lo[a] + np.arange(dims[a], dtype=F) * cell for a in range(3)]
        vol = shared(dims)
        yz = np.stack(np.meshgrid(axes[1], axes[2], indexing='ij'), -1).reshape(-1, 2)

        def slab(i):
            p = np.empty((len(yz), 3), dtype=F)
            p[:, 0], p[:, 1:] = axes[0][i], yz
            vol[i] = self.field(p).reshape(dims[1], dims[2])

        share_out(range(dims[0]), slab)
        band = 4 * cell
        grid = vdb.FloatGrid(band)
        grid.copyFromArray(np.clip(vol, -band, band).astype(float))
        pts, quads = grid.convertToQuads(isovalue=0.0)
        pts = np.asarray(pts, dtype=F) * cell + lo
        me = bpy.data.meshes.new(self.id)
        me.from_pydata(pts.tolist(), [], np.asarray(quads).tolist())
        me.validate()
        ob = bpy.data.objects.new(self.id, me)
        bpy.context.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        m = ob.modifiers.new('tri', 'TRIANGULATE')
        bpy.ops.object.modifier_apply(modifier=m.name)
        m = ob.modifiers.new('thin', 'DECIMATE')
        m.ratio = min(1.0, triangles / len(ob.data.polygons))
        bpy.ops.object.modifier_apply(modifier=m.name)
        self.ob = ob
        co = np.empty(len(ob.data.vertices) * 3, dtype=F)
        ob.data.vertices.foreach_get('co', co)
        co = self.to_surface(co.reshape(-1, 3), 2)
        ob.data.vertices.foreach_set('co', co.ravel())
        ob.data.update()
        self.keep_largest()
        print(f'mesh {len(pts)} -> {len(ob.data.vertices)} verts, {len(ob.data.polygons)} tris, {time.time() - t0:.1f}s')

    def keep_largest(self):
        """Drops specks that thin tips leave behind."""
        me = self.ob.data
        n = len(me.vertices)
        edges = np.empty(len(me.edges) * 2, dtype=np.int32)
        me.edges.foreach_get('vertices', edges)
        edges = edges.reshape(-1, 2)
        lab = np.arange(n)
        while True:
            m = np.minimum(lab[edges[:, 0]], lab[edges[:, 1]])
            new = lab.copy()
            np.minimum.at(new, edges[:, 0], m)
            np.minimum.at(new, edges[:, 1], m)
            new = new[new]
            if (new == lab).all():
                break
            lab = new
        ids, counts = np.unique(lab, return_counts=True)
        small = set(ids[counts < 60].tolist())
        print('pieces', sorted(counts.tolist())[-8:], 'dropped', len(small))
        if not small:
            return
        import bmesh

        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in range(n) if lab[i] in small], context='VERTS')
        bm.to_mesh(me)
        bm.free()

    def unwrap(self, focus=None, margin=0.002):
        """`focus(centres)` picks the faces that get half as much texture again."""
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=margin * 1.25, area_weight=0.6, correct_aspect=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        me = self.ob.data
        c = np.empty(len(me.polygons) * 3, dtype=F)
        me.polygons.foreach_get('center', c)
        uvs = me.uv_layers.active.data
        uv = np.empty(len(uvs) * 2, dtype=F)
        uvs.foreach_get('uv', uv)
        uv = uv.reshape(-1, 3, 2)
        if focus is not None:
            uv[focus(c.reshape(-1, 3))] *= 1.5
        uvs.foreach_set('uv', uv.ravel())
        self.pack(margin)
        # An island can lie over itself where fur folds: give the upper layer islands of its own.
        for _ in range(4):
            folded = self.rasterise(1024)[2]
            print('folded', len(folded))
            if not folded:
                break
            uvs = me.uv_layers.active.data
            uvs.foreach_get('uv', uv.reshape(-1))
            uv[folded] += (3, 0)
            uvs.foreach_set('uv', uv.ravel())
            self.pack(margin)

    def pack(self, margin):
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(margin=margin, rotate=True, scale=True)
        bpy.ops.object.mode_set(mode='OBJECT')

    # ---- weights -----------------------------------------------------------------------------------------------

    def weights(self, p, smooth=6):
        """Each part moves with its own bones, shared by distance along the chain; then neighbours are averaged."""
        nb = len(self.rest)
        w = np.zeros((len(p), nb), dtype=F)
        for part in self.parts:
            if part.carve or not part.bones:
                continue
            reach = 0.1
            near = np.all((p > part.lo - reach) & (p < part.hi + reach), axis=1)
            if not near.any():
                continue
            q = p[near]
            d = np.maximum(part.dist(q), 0)
            pull = np.exp(-((d / 0.018) ** 2))
            idx = [self.bone[b] for b in part.bones]
            if len(idx) == 1:
                share = np.ones((len(q), 1), dtype=F)
            else:
                share = self.chain_share(q, idx)
            for j, b in enumerate(idx):
                w[near, b] += pull * share[:, j]
        bare = w.sum(1) < 1e-6
        if bare.any():
            d = np.linalg.norm(p[bare][:, None] - self.rest[None], axis=2)
            w[np.where(bare)[0], d.argmin(1)] = 1
        w /= w.sum(1, keepdims=True)
        me = self.ob.data
        edges = np.empty(len(me.edges) * 2, dtype=np.int32)
        me.edges.foreach_get('vertices', edges)
        a, b = edges.reshape(-1, 2).T
        deg = np.bincount(edges, minlength=len(p)).astype(F)[:, None]
        for _ in range(smooth):
            s = np.zeros_like(w)
            np.add.at(s, a, w[b])
            np.add.at(s, b, w[a])
            w = 0.5 * w + 0.5 * s / np.maximum(deg, 1)
        order = np.argsort(-w, axis=1)[:, :4]
        top = np.take_along_axis(w, order, 1)
        return order, top / top.sum(1, keepdims=True)

    def chain_share(self, q, idx):
        """Bones in a chain: full weight past a joint, a soft change around it."""
        rest = self.rest[idx]
        out = np.zeros((len(q), len(idx)), dtype=F)
        left = np.ones(len(q), dtype=F)
        for j in range(1, len(idx)):
            axis = unit((rest[min(j + 1, len(idx) - 1)] - rest[j - 1]))
            span = max(np.linalg.norm(rest[j] - rest[j - 1]) * 0.35, 0.03)
            past = smoothstep(-span, span, (q - rest[j]) @ axis)
            past = np.minimum(past, left) if j > 1 else past
            out[:, j - 1] = left - past
            left = past
        out[:, -1] = left
        return out

    # ---- texture -----------------------------------------------------------------------------------------------

    def rasterise(self, size, lift=0.0):
        me = self.ob.data
        nt = len(me.polygons)
        uv = np.empty(nt * 6, dtype=F)
        me.uv_layers.active.data.foreach_get('uv', uv)
        uv = uv.reshape(nt, 3, 2) * size - 0.5
        vi = np.empty(nt * 3, dtype=np.int32)
        me.loops.foreach_get('vertex_index', vi)
        vi = vi.reshape(nt, 3)
        co = np.empty(len(me.vertices) * 3, dtype=F)
        me.vertices.foreach_get('co', co)
        tri = co.reshape(-1, 3)[vi]
        pos = np.zeros((size, size, 3), dtype=F)
        got = np.zeros((size, size), dtype=bool)
        folded = []
        for t in range(nt):
            a, b, c = uv[t]
            x0, y0 = np.floor(uv[t].min(0)).astype(int) - 1
            x1, y1 = np.ceil(uv[t].max(0)).astype(int) + 2
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size), min(y1, size)
            den = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if abs(den) < 1e-9 or x1 <= x0 or y1 <= y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
            u = ((gx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (gy - a[1])) / den
            v = ((b[0] - a[0]) * (gy - a[1]) - (gx - a[0]) * (b[1] - a[1])) / den
            slack = 0.75 / max(np.sqrt(abs(den)), 1)
            m = (u >= -slack) & (v >= -slack) & (u + v <= 1 + slack)
            if not m.any():
                continue
            um, vm = u[m][:, None], v[m][:, None]
            q = tri[t, 0] * (1 - um - vm) + tri[t, 1] * um + tri[t, 2] * vm
            inside = ((u > 0) & (v > 0) & (u + v < 1))[m] & got[gy[m], gx[m]]
            if inside.any() and (np.linalg.norm(pos[gy[m], gx[m]][inside] - q[inside], axis=1) > 0.012 + lift).any():
                folded.append(t)
                continue
            if lift:
                q = q + unit(np.cross(tri[t, 1] - tri[t, 0], tri[t, 2] - tri[t, 0])) * lift
            pos[gy[m], gx[m]] = q
            got[gy[m], gx[m]] = True
        return pos, got, folded

    def occlusion(self, p, n):
        """How closed-in a point is, from the field itself."""
        shut = np.zeros(len(p), dtype=F)
        total = 0.0
        for h, w in ((0.02, 1.0), (0.045, 0.7), (0.09, 0.45)):
            shut += w * np.clip(h - self.field(p + n * h, 0.1), 0, h) / h
            total += w
        return shut / total

    def paint(self, size, colour, lift=0.0):
        t0 = time.time()
        pos, got, folded = self.rasterise(size, lift)
        if folded:
            print('still folded:', len(folded), 'faces')
        p = pos[got]
        rgba = shared((len(p), 4))
        step = 60000

        def patch(i):
            # A thinned mesh cuts corners: start outside it and paint what lies on the sculpt beneath.
            q = self.to_surface(p[i : i + step], 3 if lift else 2)
            rgba[i : i + step] = colour(q, self.normal(q))

        share_out(range(0, len(p), step), patch)
        img = np.zeros((size, size, 4), dtype=F)
        img[got] = np.clip(rgba, 0, 1)
        for _ in range(6):
            grow = np.zeros_like(img)
            n = np.zeros((size, size, 1), dtype=F)
            for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                m = np.roll(got, (dy, dx), (0, 1))
                grow += np.where(m[..., None], np.roll(img, (dy, dx), (0, 1)), 0)
                n += m[..., None]
            fresh = ~got & (n[..., 0] > 0)
            img[fresh] = (grow / np.maximum(n, 1))[fresh]
            got |= fresh
        print(f'paint {len(p)} texels, {time.time() - t0:.1f}s')
        return img

    # ---- output ------------------------------------------------------------------------------------------------

    def shell(self, cell, triangles, origin):
        """Unpainted, unskinned mesh around its own origin, for flames and the like."""
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.object.delete()
        self.mesh(cell, triangles)
        me = self.ob.data
        co = np.empty(len(me.vertices) * 3, dtype=F)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        vi = np.empty(len(me.polygons) * 3, dtype=np.int32)
        me.loops.foreach_get('vertex_index', vi)
        return co - np.array(origin, dtype=F), self.normal(co, 0.004), vi

    def export(self, folder, cell, triangles, size, colour, extra=None, flame=None, focus=None, game=None):
        """`game` = (folder, triangles, size, extra): writes the light version too, thinned from the same mesh.
        With `folder` None only that one is written."""
        fire = flame[0].shell(cell * 1.15, triangles // 5, flame[1]) if flame else None
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.object.delete()
        self.mesh(cell, triangles)
        if folder:
            self.write(folder, size, colour, extra, fire, flame, focus)
        if not game:
            return
        folder, triangles, size, extra = game
        self.thin(triangles)
        if flame:
            fire = self.thin_shell(*fire, 420)
        self.write(folder, size, colour, extra, fire, flame, focus, margin=0.004, lift=0.008)

    def thin(self, triangles):
        me = self.ob.data
        m = self.ob.modifiers.new('thin', 'DECIMATE')
        m.ratio = min(1.0, triangles / len(me.polygons))
        bpy.context.view_layer.objects.active = self.ob
        bpy.ops.object.modifier_apply(modifier=m.name)
        while self.ob.data.uv_layers:
            self.ob.data.uv_layers.remove(self.ob.data.uv_layers[0])
        self.ob.data.uv_layers.new()
        print('thinned to', len(self.ob.data.vertices), 'verts', len(self.ob.data.polygons), 'tris')

    def thin_shell(self, co, _nrm, vi, triangles):
        me = bpy.data.meshes.new('flame')
        me.from_pydata(co.tolist(), [], vi.reshape(-1, 3).tolist())
        ob = bpy.data.objects.new('flame', me)
        bpy.context.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        m = ob.modifiers.new('thin', 'DECIMATE')
        m.ratio = min(1.0, triangles / len(me.polygons))
        bpy.ops.object.modifier_apply(modifier=m.name)
        me = ob.data
        out = np.empty(len(me.vertices) * 3, dtype=F)
        me.vertices.foreach_get('co', out)
        nrm = np.empty(len(me.vertices) * 3, dtype=F)
        me.vertices.foreach_get('normal', nrm)
        idx = np.empty(len(me.polygons) * 3, dtype=np.int32)
        me.loops.foreach_get('vertex_index', idx)
        bpy.data.objects.remove(ob)
        self.ob.select_set(True)
        bpy.context.view_layer.objects.active = self.ob
        return out.reshape(-1, 3), nrm.reshape(-1, 3), idx

    def write(self, folder, size, colour, extra, fire, flame, focus, margin=0.002, lift=0.0):
        self.unwrap(focus, margin)
        me = self.ob.data
        nt = len(me.polygons)
        co = np.empty(len(me.vertices) * 3, dtype=F)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        nrm = self.normal(co, 0.0025)
        joints, weights = self.weights(co)
        vi = np.empty(nt * 3, dtype=np.int32)
        me.loops.foreach_get('vertex_index', vi)
        uv = np.empty(nt * 6, dtype=F)
        me.uv_layers.active.data.foreach_get('uv', uv)
        key = np.column_stack([vi, np.round(uv.reshape(-1, 2) * 65535).astype(np.int64)])
        uniq, index = np.unique(key, axis=0, return_inverse=True)
        index = index.reshape(-1)
        src = uniq[:, 0].astype(np.int64)
        w8 = np.round(weights * 255).astype(np.int32)
        w8[:, 0] += 255 - w8.sum(1)
        os.makedirs(folder, exist_ok=True)
        with open(f'{folder}/{self.id}.bin', 'wb') as f:
            f.write(co[src].astype('<f4').tobytes())
            f.write(np.round(nrm[src] * 32767).astype('<i2').tobytes())
            f.write(b'\0' * (-(len(src) * 6) % 4))
            f.write((uniq[:, 1:]).astype('<u2').tobytes())
            f.write(joints[src].astype(np.uint8).tobytes())
            f.write(w8[src].astype(np.uint8).tobytes())
            f.write(index.astype('<u4').tobytes())
            if fire:
                for part, kind in zip(fire, ('<f4', '<f4', '<u4')):
                    f.write(part.astype(kind).tobytes())
        meta = {'id': self.id, 'vertexCount': len(src), 'indexCount': len(index), **(extra or {})}
        if fire:
            meta['flame'] = {'at': list(flame[1]), 'vertexCount': len(fire[0]), 'indexCount': len(fire[2])}
        meta['bounds'] = {'min': co.min(0).tolist(), 'max': co.max(0).tolist()}
        json.dump(meta, open(f'{folder}/{self.id}.json', 'w'))
        img = self.paint(size, colour, lift)
        im = bpy.data.images.new('paint', size, size, alpha=True)
        im.alpha_mode = 'CHANNEL_PACKED'
        im.pixels.foreach_set(img.ravel())
        im.filepath_raw = f'{folder}/{self.id}.png'
        im.file_format = 'PNG'
        im.save()
        print('wrote', len(src), 'verts')
