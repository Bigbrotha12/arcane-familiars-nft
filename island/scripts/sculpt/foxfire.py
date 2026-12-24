"""Foxfire, after emberFox_portrait.png: charcoal fox, red scarf and amulet, lava cracks, burning tail."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import Ell, Ring, Sculpt, Tube, V, rot, smoothstep, srgb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
args = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []
DRAFT = 'draft' in args

s = Sculpt('foxfire', f'{ROOT}/public/creatures/foxfire.json')
add = s.add


def fur(pts, radii, bones, k=0.012, flat=0.6, normal=(0, 0, 1), tag='fur', n=20):
    """A lock of fur: straight sides running to a point."""
    a, _, c = radii
    return add(Tube(pts, [a, a * 0.56, c], n=n, flat=flat, normal=normal, straight=True, tag=tag, bones=bones, k=k))


# ---- torso ----------------------------------------------------------------------------------------------------------
BODY = ['hips', 'spine', 'chest', 'neck']
add(
    Tube(
        [(0, 0.585, -0.17), (0, 0.61, -0.04), (0, 0.665, 0.09), (0, 0.745, 0.15)],
        [0.145, 0.142, 0.158, 0.15],
        n=16,
        tag='fur',
        bones=BODY[:3],
        k=0.05,
    )
)
add(Ell((0, 0.62, 0.155), (0.135, 0.13, 0.115), tag='fur', bones=['chest'], k=0.05))
add(Tube([(0, 0.74, 0.12), (0, 0.95, 0.12)], [0.135, 0.13], n=5, tag='fur', bones=['neck'], k=0.05))

# ---- legs -----------------------------------------------------------------------------------------------------------


def leg(sx, side):
    fb = [f'fore{side}Upper', f'fore{side}Lower', f'fore{side}Paw']
    add(Ell((0.1 * sx, 0.6, 0.17), (0.075, 0.115, 0.09), tag='fur', bones=[fb[0]], k=0.05))
    add(
        Tube(
            [(0.115 * sx, 0.57, 0.18), (0.133 * sx, 0.38, 0.215), (0.143 * sx, 0.22, 0.225), (0.15 * sx, 0.085, 0.245)],
            [0.082, 0.064, 0.053, 0.056],
            n=14,
            tag='fur',
            bones=fb,
            k=0.045,
        )
    )
    fur([(0.125 * sx, 0.44, 0.175), (0.13 * sx, 0.385, 0.13), (0.135 * sx, 0.355, 0.085)], [0.045, 0.024, 0.002], [fb[1]], flat=0.7, normal=(1, 0, 0), k=0.02)
    paw(sx, 0.152, 0.262, fb[2])

    hb = [f'hind{side}Upper', f'hind{side}Lower', f'hind{side}Paw']
    add(Ell((0.112 * sx, 0.54, -0.13), (0.092, 0.145, 0.125), rot((1, 0, 0), 0.22), tag='fur', bones=[hb[0]], k=0.05))
    add(
        Tube(
            [(0.135 * sx, 0.46, -0.1), (0.155 * sx, 0.345, -0.065), (0.168 * sx, 0.225, -0.115), (0.175 * sx, 0.085, -0.06)],
            [0.1, 0.073, 0.053, 0.055],
            n=14,
            tag='fur',
            bones=hb,
            k=0.035,
        )
    )
    fur([(0.162 * sx, 0.275, -0.1), (0.166 * sx, 0.262, -0.155), (0.168 * sx, 0.275, -0.205)], [0.045, 0.024, 0.002], [hb[1]], flat=0.7, normal=(1, 0, 0), k=0.02)
    fur([(0.13 * sx, 0.49, -0.17), (0.145 * sx, 0.41, -0.215), (0.15 * sx, 0.365, -0.26)], [0.075, 0.032, 0.002], [hb[0]], flat=0.6, normal=(1, 0, 0), k=0.025)
    paw(sx, 0.177, -0.035, hb[2])


def paw(sx, x, z, bone):
    add(Ell((x * sx, 0.056, z + 0.012), (0.063, 0.052, 0.078), tag='sock', bones=[bone], k=0.03))
    for dx, dz, r in ((-0.037, 0.058, 0.026), (0.0, 0.074, 0.029), (0.037, 0.058, 0.026)):
        add(Ell(((x + dx) * sx, 0.036, z + dz), (r, 0.034, r * 1.25), tag='sock', bones=[bone], k=0.008))


s.both(leg)

# ---- head -----------------------------------------------------------------------------------------------------------
H = ['head']
add(Ell((0, 1.08, 0.075), (0.318, 0.262, 0.278), tag='fur', bones=H, k=0.05))
add(Ell((0, 0.975, 0.14), (0.262, 0.165, 0.215), tag='fur', bones=H, k=0.07))
# forehead wedge down to the snout
add(Tube([(0, 1.2, 0.235), (0, 1.085, 0.31), (0, 1.018, 0.41)], [0.11, 0.088, 0.055], n=24, tag='fur', bones=H, k=0.07))
add(Tube([(0, 0.972, 0.25), (0, 0.972, 0.375), (0, 0.98, 0.478)], [0.135, 0.094, 0.05], n=24, tag='fur', bones=H, k=0.07))
add(Ell((0, 1.006, 0.513), (0.037, 0.025, 0.022), tag='nose', bones=H, k=0.004))
add(Tube([(0, 0.918, 0.22), (0, 0.913, 0.345), (0, 0.926, 0.42)], [0.115, 0.082, 0.045], n=20, tag='fur', bones=['jaw'], k=0.035))


def face(sx, side):
    add(Ell((0.075 * sx, 0.915, 0.235), (0.1, 0.058, 0.115), tag='fur', bones=H, k=0.05))
    # cheekbones and the frown over the eyes
    add(Ell((0.155 * sx, 0.955, 0.235), (0.118, 0.085, 0.1), tag='fur', bones=H, k=0.05))
    line = s.to_surface(np.array([(0.052 * sx, 1.122, 0.36), (0.125 * sx, 1.168, 0.34), (0.2 * sx, 1.204, 0.29), (0.268 * sx, 1.212, 0.21)]), 6)
    add(Tube(line, [0.013, 0.0145, 0.01, 0.002], n=24, tag='brow', bones=H, k=0.008, straight=True))
    # jagged cheek fur
    n = (0.25 * sx, 0.1, 1)
    fur([(0.21 * sx, 1.03, 0.13), (0.35 * sx, 0.99, 0.095), (0.475 * sx, 0.975, 0.04)], [0.12, 0.06, 0.003], H, normal=n, k=0.028)
    fur([(0.2 * sx, 0.955, 0.15), (0.33 * sx, 0.89, 0.125), (0.435 * sx, 0.84, 0.075)], [0.115, 0.057, 0.003], H, normal=n, k=0.022)
    fur([(0.16 * sx, 0.91, 0.165), (0.25 * sx, 0.83, 0.155), (0.325 * sx, 0.755, 0.12)], [0.1, 0.047, 0.003], H, normal=n, k=0.02)
    fur([(0.2 * sx, 1.1, 0.03), (0.33 * sx, 1.075, -0.03), (0.42 * sx, 1.08, -0.1)], [0.115, 0.052, 0.003], H, normal=n, k=0.025)
    # ears
    e = [f'ear{side}1', f'ear{side}2']
    out = (0.18 * sx, 0.12, 1)
    path = [(0.165 * sx, 1.22, 0.075), (0.225 * sx, 1.42, 0.06), (0.285 * sx, 1.61, 0.035), (0.335 * sx, 1.815, 0.005)]
    add(Tube(path, [0.138, 0.126, 0.077, 0.003], n=18, flat=0.45, normal=out, tag='fur', bones=e, k=0.025))
    dig = [(0.172 * sx, 1.27, 0.143), (0.226 * sx, 1.42, 0.125), (0.279 * sx, 1.59, 0.085), (0.318 * sx, 1.735, 0.045)]
    add(Tube(dig, [0.092, 0.093, 0.052, 0.003], n=16, flat=0.62, normal=out, tag='ear', bones=None, k=0.008, carve=True))
    # hair standing at the foot of the ear
    for x0, x1, y1, r in ((0.1, 0.14, 1.5, 0.04), (0.145, 0.185, 1.44, 0.036), (0.25, 0.262, 1.43, 0.036), (0.205, 0.222, 1.39, 0.034)):
        fur([(x0 * sx, 1.24, 0.115), ((x0 * 0.4 + x1 * 0.6) * sx, (1.27 + y1) / 2, 0.158), (x1 * sx, y1, 0.13)], [r, r * 0.72, 0.002], [e[0]], normal=out, flat=0.5, k=0.012, tag='tuft')


s.both(face)
# forelock
for x0, y1, z1, x1, r in ((0.0, 1.47, 0.17, 0.025, 0.075), (0.06, 1.425, 0.18, 0.115, 0.06), (-0.055, 1.42, 0.18, -0.1, 0.06)):
    fur([(x0, 1.29, 0.13), ((x0 + x1) / 2, 1.375, 0.155), (x1, y1, z1)], [r, r * 0.7, 0.002], H, flat=0.7, k=0.02)

# nape
for x0, x1, y1, z1, r in ((0, 0.01, 0.87, -0.33, 0.11), (0.12, 0.17, 0.89, -0.27, 0.1), (-0.12, -0.17, 0.89, -0.27, 0.1), (0.05, 0.075, 1.02, -0.345, 0.09), (-0.06, -0.09, 1.0, -0.335, 0.09)):
    fur([(x0, y1 + 0.17, -0.13), ((x0 + x1) / 2, y1 + 0.075, z1 + 0.07), (x1, y1, z1)], [r, r * 0.6, 0.002], H, normal=(x0, 0.6, -1), flat=0.6, k=0.03)

# ---- chest fur below the scarf ---------------------------------------------------------------------------------------
for x0, x1, y1, z1, r in (
    (0.0, 0.0, 0.475, 0.32, 0.075),
    (0.055, 0.075, 0.535, 0.3, 0.056),
    (-0.055, -0.075, 0.535, 0.3, 0.056),
    (0.1, 0.142, 0.585, 0.262, 0.05),
    (-0.1, -0.142, 0.585, 0.262, 0.05),
):
    fur([(x0 * 0.8, 0.74, 0.185), ((x0 + x1) / 2, 0.635, z1 - 0.022), (x1, y1, z1)], [r * 1.35, r, 0.002], ['chest'], flat=0.7, k=0.03)

# ---- scarf ---------------------------------------------------------------------------------------------------------
SC = ['neck']
add(Ring((0, 0.85, 0.12), 0.185, 0.198, (0.056, 0.05), tilt=0.2, wave=0.007, waves=3, phase=0.6, roll=0.05, tag='scarf', bones=SC, k=0.005))
add(Ring((0, 0.808, 0.13), 0.19, 0.196, (0.056, 0.046), tilt=0.3, wave=0.008, waves=4, phase=2.1, roll=-0.07, tag='scarf', bones=SC, k=0.005))
add(Ring((0, 0.758, 0.142), 0.158, 0.172, (0.046, 0.036), tilt=0.36, wave=0.007, waves=3, phase=4.0, roll=0.06, tag='scarf', bones=SC, k=0.005))
# knot behind the left shoulder, two tails in the wind
KN = ['neck']
add(Ell((0.175, 0.842, -0.005), (0.055, 0.058, 0.05), tag='scarf', bones=KN, k=0.012))
add(
    Tube(
        [(0.18, 0.845, -0.02), (0.265, 0.875, -0.115), (0.35, 0.848, -0.2), (0.452, 0.905, -0.285), (0.58, 0.875, -0.36)],
        [0.032, 0.066, 0.076, 0.08, 0.002],
        n=22,
        flat=0.24,
        straight=True,
        normal=(0.72, -0.12, 0.68),
        tag='scarf',
        bones=KN,
        k=0.008,
    )
)
add(
    Tube(
        [(0.175, 0.825, -0.03), (0.225, 0.785, -0.135), (0.3, 0.725, -0.215), (0.365, 0.735, -0.31), (0.455, 0.665, -0.39)],
        [0.032, 0.058, 0.066, 0.066, 0.002],
        n=20,
        flat=0.24,
        straight=True,
        normal=(0.8, 0.2, 0.56),
        tag='scarf',
        bones=KN,
        k=0.008,
    )
)

# ---- amulet --------------------------------------------------------------------------------------------------------
AM = V(0, 0.682, float(s.to_surface(np.array([[0, 0.682, 0.34]]), 6)[0, 2]) + 0.016)
AMN = rot((1, 0, 0), 0.0)
add(Ell(AM + V(0, 0.066, -0.004), (0.017, 0.022, 0.012), tag='gold', bones=['chest'], k=0.003))
add(Ell(AM, (0.05, 0.057, 0.02), AMN, tag='gold', bones=['chest'], k=0.003))

# ---- tail ----------------------------------------------------------------------------------------------------------
T = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5']
TAIL = [(0, 0.63, -0.2), (0.1, 0.665, -0.4), (0.265, 0.79, -0.56), (0.425, 1.0, -0.575), (0.5, 1.22, -0.47), (0.505, 1.4, -0.42)]
TAILR = [0.062, 0.1, 0.152, 0.158, 0.112, 0.012]
add(Tube(TAIL, TAILR, n=60, tag='fur', bones=T, k=0.04))
P = np.array(TAIL)


def lock(i, off, dirn, r, length, up=(0, 1, 0)):
    """A pointed lock of fur lying along the tail, leaving it at the tip."""
    base = P[i] + np.array(off)
    d = np.array(dirn, dtype=float)
    d /= np.linalg.norm(d)
    u = np.array(up, dtype=float)
    pts = [base, base + d * length * 0.55 + u * length * 0.04, base + d * length + u * length * 0.2]
    fur(pts, [r * 1.25, r, 0.002], [T[min(i, 4)]], normal=np.array(off) + 1e-3, flat=0.6, k=0.03)


lock(1, (0.03, -0.055, -0.03), (0.4, -0.12, -0.75), 0.066, 0.23)
lock(1, (-0.06, 0.0, -0.05), (0.25, 0.2, -0.8), 0.06, 0.22)
lock(2, (0.05, -0.105, 0.0), (0.75, 0.15, -0.25), 0.085, 0.27)
lock(2, (-0.04, 0.0, -0.11), (0.35, 0.4, -0.75), 0.085, 0.27)
lock(2, (0.09, -0.03, -0.09), (0.7, 0.45, -0.45), 0.08, 0.29)
lock(3, (0.115, -0.04, 0.0), (0.55, 0.75, 0.05), 0.088, 0.29)
lock(3, (0.02, 0.0, -0.12), (0.2, 0.85, -0.35), 0.088, 0.29)
lock(3, (-0.115, 0.02, -0.02), (-0.35, 0.85, 0.1), 0.08, 0.27)
lock(3, (0.0, 0.02, 0.12), (0.05, 0.85, 0.5), 0.078, 0.26)
lock(4, (0.075, 0.0, 0.0), (0.45, 0.85, 0.05), 0.062, 0.21)
lock(4, (-0.07, 0.0, 0.0), (-0.4, 0.85, 0.05), 0.06, 0.2)
lock(4, (0.0, 0.0, -0.075), (0.05, 0.85, -0.4), 0.062, 0.21)
lock(4, (0.0, 0.0, 0.07), (0.05, 0.85, 0.4), 0.058, 0.2)

# =====================================================================================================================
# Paint
# =====================================================================================================================
FUR, FUR_LO, FUR_HI, INK = srgb(0x3C4266), srgb(0x2A2F4C), srgb(0x525B88), srgb(0x191B2D)
RED, RED_LO, RED_HI = srgb(0x9C3D4A), srgb(0x642637), srgb(0xBB5862)
EAR, EAR_LO = srgb(0x883546), srgb(0x522032)
SOCK, SOCK_LO = srgb(0x883747), srgb(0x5B2333)
GOLD, GOLD_LO, GOLD_HI = srgb(0xF2A928), srgb(0xB8650F), srgb(0xFFE07A)
LAVA, LAVA_HI = srgb(0xFF7A1C), srgb(0xFFC04A)
EDGE = 0.0012


def strokes(lines, steps=7):
    """Lines given roughly, laid on the skin."""
    out = []
    for pts, width in lines:
        p = np.array(pts, dtype=np.float32)
        dense = []
        for a, b in zip(p[:-1], p[1:]):
            for t in np.linspace(0, 1, steps, endpoint=False):
                dense.append(a + (b - a) * t)
        dense.append(p[-1])
        q = s.to_surface(np.array(dense), 5)
        n = len(q)
        t = np.linspace(0, 1, n)
        out.append((q, width * (0.18 + 0.82 * np.sin(np.pi * np.clip(t * 0.86 + 0.12, 0, 1)) ** 0.7)))
    return out


def line_field(p, lines):
    """Signed distance to the nearest stroke's edge, negative inside, over its width."""
    best = np.full(len(p), 1.0, dtype=np.float32)
    for q, w in lines:
        pad = 0.04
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


def mirror(lines):
    return lines + [([(-x, y, z) for x, y, z in pts], w) for pts, w in lines]


CRACKS = strokes(
    mirror(
        [
            # cheeks
            ([(0.2, 1.01, 0.33), (0.238, 0.992, 0.3), (0.262, 1.012, 0.27), (0.318, 0.99, 0.2)], 0.0085),
            ([(0.262, 1.012, 0.27), (0.272, 0.962, 0.25), (0.305, 0.94, 0.2)], 0.006),
            # shoulders and front legs
            ([(0.19, 0.69, 0.16), (0.175, 0.62, 0.21), (0.19, 0.565, 0.17), (0.175, 0.49, 0.2)], 0.0095),
            ([(0.175, 0.62, 0.21), (0.16, 0.6, 0.255), (0.13, 0.55, 0.27)], 0.007),
            ([(0.175, 0.44, 0.2), (0.172, 0.385, 0.235), (0.188, 0.33, 0.215), (0.178, 0.255, 0.235)], 0.0085),
            ([(0.172, 0.385, 0.235), (0.145, 0.36, 0.27), (0.14, 0.315, 0.268)], 0.006),
            ([(0.188, 0.33, 0.215), (0.185, 0.3, 0.185)], 0.005),
            # flanks
            ([(0.09, 0.785, -0.02), (0.13, 0.735, 0.0), (0.15, 0.7, -0.05), (0.155, 0.64, -0.03), (0.13, 0.565, 0.0)], 0.0095),
            ([(0.15, 0.7, -0.05), (0.15, 0.69, -0.11), (0.13, 0.7, -0.17)], 0.007),
            ([(0.155, 0.64, -0.03), (0.16, 0.62, 0.03), (0.15, 0.59, 0.07)], 0.0065),
            # hind legs
            ([(0.19, 0.62, -0.15), (0.2, 0.565, -0.12), (0.205, 0.51, -0.155), (0.195, 0.445, -0.12), (0.2, 0.4, -0.1)], 0.0095),
            ([(0.205, 0.51, -0.155), (0.195, 0.48, -0.21)], 0.0065),
            ([(0.2, 0.565, -0.12), (0.19, 0.53, -0.07)], 0.006),
            ([(0.21, 0.335, -0.065), (0.205, 0.285, -0.09), (0.212, 0.235, -0.105), (0.215, 0.18, -0.09)], 0.0075),
        ]
    )
)
HAIRS = strokes(
    mirror(
        [
            ([(0.2, 0.93, 0.27), (0.262, 0.905, 0.21)], 0.0045),
            ([(0.215, 0.885, 0.24), (0.262, 0.852, 0.195)], 0.004),
            ([(0.285, 1.075, 0.19), (0.335, 1.06, 0.13)], 0.0045),
            ([(0.05, 0.6, 0.3), (0.06, 0.555, 0.305)], 0.004),
            ([(0.03, 1.3, 0.2), (0.05, 1.34, 0.17)], 0.004),
        ]
    )
    + [
        ([(0.06, 0.74, -0.52), (0.13, 0.76, -0.6)], 0.006),
        ([(0.22, 0.7, -0.62), (0.32, 0.74, -0.64)], 0.006),
        ([(0.4, 0.9, -0.7), (0.47, 1.0, -0.71)], 0.006),
        ([(0.55, 0.98, -0.6), (0.585, 1.08, -0.55)], 0.006),
        ([(0.33, 1.02, -0.5), (0.36, 1.13, -0.46)], 0.006),
        ([(0.46, 1.1, -0.46), (0.48, 1.2, -0.38)], 0.005),
    ]
)
SMIRK = strokes(
    [
        ([(0, 0.98, 0.52), (0, 0.948, 0.49)], 0.0045),
        ([(0, 0.948, 0.48), (0.045, 0.927, 0.44), (0.1, 0.932, 0.37), (0.15, 0.968, 0.31)], 0.006),
        ([(0, 0.948, 0.48), (-0.045, 0.927, 0.44), (-0.09, 0.926, 0.37), (-0.125, 0.944, 0.33)], 0.006),
    ]
)
FOLDS = strokes(
    [
        ([(-0.12, 0.84, 0.25), (-0.04, 0.83, 0.3), (0.05, 0.842, 0.3)], 0.0045),
        ([(0.17, 0.83, 0.2), (0.11, 0.79, 0.28), (0.03, 0.775, 0.32)], 0.0045),
        ([(-0.19, 0.83, 0.13), (-0.15, 0.785, 0.24)], 0.0045),
        ([(0.21, 0.86, -0.05), (0.3, 0.872, -0.15), (0.38, 0.86, -0.22)], 0.0045),
        ([(0.21, 0.795, -0.1), (0.29, 0.742, -0.2)], 0.0045),
    ]
)
GLYPH = strokes(
    [
        ([(0.0, 0.727, 0.36), (0.014, 0.706, 0.36), (-0.004, 0.692, 0.36), (0.014, 0.676, 0.36), (0.0, 0.656, 0.36), (-0.014, 0.668, 0.36), (-0.013, 0.684, 0.36)], 0.0044),
        ([(-0.016, 0.708, 0.36), (-0.008, 0.698, 0.36)], 0.0036),
    ],
    4,
)


def cover(d, soft=EDGE):
    return (0.5 - np.clip(d / (2 * soft), -0.5, 0.5))[:, None]


def mix(a, b, t):
    return a + (b - a) * t


def zigzag(p, waves, depth):
    a = np.arctan2(p[:, 0], p[:, 2])
    return depth * np.abs((a * waves / np.pi) % 2 - 1)


LEGS = [(sx * x, z) for sx in (1, -1) for x, z in ((0.145, 0.225), (0.17, -0.1))]


def colour(p, n):
    near = s.nearest(p)
    names = ['fur', 'sock', 'nose', 'scarf', 'gold', 'tuft', 'brow']
    d = np.stack([near[t] for t in names])
    order = np.sort(d, axis=0)

    def region(t):
        i = names.index(t)
        others = np.min(np.delete(d, i, 0), 0)
        return cover((d[i] - others) / 2)

    # Where fur swells to meet the scarf, the nearest part is the scarf but the skin is still fur.
    d[names.index('scarf')] += np.where(near['scarf'] > 0.005, 1, 0)
    y = p[:, 1]
    # fur: two flat tones with a soft change, darker below and behind
    hi = smoothstep(0.15, 0.75, n[:, 1] * 0.8 + n[:, 2] * 0.35)[:, None]
    lo = smoothstep(0.1, 0.8, -n[:, 1])[:, None]
    base = mix(mix(FUR, FUR_HI, hi * 0.42), FUR_LO, lo * 0.75)
    # ear backs and tips go black
    base = mix(base, INK, smoothstep(1.52, 1.72, y)[:, None] * 0.85)
    # tail: charred towards the flame
    tail = smoothstep(-0.3, -0.42, p[:, 2])
    base = mix(base, INK, (tail * smoothstep(1.12, 1.36, y) * 0.8)[:, None])
    out = mix(base, INK, region('tuft') * 0.35)
    # the hollow of the ear: on its own wall and well inside the ear's outer skin
    inner = cover(np.maximum(near['ear'] - 0.006, near['fur'] + 0.004)) * cover(1.22 - y) * (1 - region('tuft'))
    # red stockings that fade up the leg
    leg_a = np.zeros(len(p), dtype=np.float32)
    for x, z in LEGS:
        m = (np.sign(p[:, 0]) == np.sign(x)) & (np.abs(p[:, 2] - z) < 0.17)
        a = np.arctan2(p[m, 0] - x, p[m, 2] - z)
        leg_a[m] = np.abs((a * 5 / np.pi + 0.3) % 2 - 1)
    sock = (smoothstep(0.285, 0.115, y - 0.03 * leg_a) ** 1.3)[:, None]
    red = mix(SOCK, SOCK_LO, smoothstep(0.05, 0.9, -n[:, 1])[:, None] * 0.8)
    red = mix(red, SOCK_LO, (smoothstep(0.045, 0.0, y - 0.0))[:, None] * 0.35)
    out = mix(out, red, sock)
    # inner ear
    depth = smoothstep(1.62, 1.3, y)[:, None]
    out = mix(out, mix(EAR, EAR_LO, depth * 0.75), inner)
    # scarf
    fold = smoothstep(0.35, -0.35, n[:, 1])[:, None]
    cloth = mix(mix(RED, RED_HI, smoothstep(0.35, 0.95, n[:, 1])[:, None] * 0.7), RED_LO, fold * 0.62)
    cloth = mix(cloth, RED_LO, cover(line_field(p, FOLDS)) * 0.9)
    out = mix(out, cloth, region('scarf'))
    # ink: hairs, smirk
    out = mix(out, INK, cover(line_field(p, HAIRS)) * 0.8 * (1 - region('scarf')))
    out = mix(out, INK * 0.8, cover(line_field(p, SMIRK)))
    # lava
    crack = line_field(p, CRACKS)
    bare = (1 - region('scarf')) * (1 - region('gold'))
    out = mix(out, srgb(0x7A2418), np.exp(-np.maximum(crack, 0) / 0.007)[:, None] * 0.55 * bare)
    hot = cover(crack) * bare
    out = mix(out, mix(LAVA, LAVA_HI, cover(crack + 0.0042, 0.002)), hot)
    # amulet
    g = np.hypot((p[:, 0] - AM[0]) / 0.05, (y - AM[1]) / 0.057)
    rim = cover((0.74 - g) * 0.05)
    gold = mix(mix(GOLD, GOLD_HI, smoothstep(0.2, 0.9, n[:, 1])[:, None]), GOLD_LO, smoothstep(0.1, 0.9, -n[:, 1])[:, None])
    disc = mix(srgb(0xFF9A2A), srgb(0xE2561A), smoothstep(0.2, 0.75, g)[:, None])
    gold = mix(disc, gold, rim)
    gold = mix(gold, GOLD_LO * 0.7, cover(np.abs(g - 0.74) * 0.05 - 0.0016))
    glyph = cover(line_field(p, GLYPH))
    gold = mix(gold, srgb(0xFFF0B0), glyph)
    is_gold = region('gold')
    out = mix(out, gold, is_gold)
    out = mix(out, INK * 0.7, region('nose'))
    out = mix(out, INK * 0.75, region('brow'))
    # ink where two materials meet
    seam = (order[1] - order[0]) / 2
    soft = np.minimum(np.minimum(near['scarf'], near['gold']), near['tuft'])
    line = cover(np.where((soft < 0.012) & (y > 0.3), seam - 0.0034, 1))
    out = mix(out, INK, line * 0.85)
    shut = s.occlusion(p, n)[:, None]
    glow = np.clip(hot[:, 0] + (is_gold * (1 - rim) * 0.6)[:, 0], 0, 1)
    out = out * (1 - 0.42 * smoothstep(0.12, 0.75, shut) * (1 - glow[:, None]))
    return np.column_stack([out, glow])


def eye_patch(sx, w=22, h=16):
    """A sheet of points lying on the face, under the eye drawing. Row by row, bottom to top."""
    c = s.to_surface(np.array([[0.158 * sx, 1.07, 0.35]]))[0]
    n = s.normal(c[None])[0] * np.array([0.8, 0.8, 1])
    n /= np.linalg.norm(n)
    right = np.cross((0, 1, 0), n)
    right /= np.linalg.norm(right)
    up = np.cross(n, right)
    grid = np.array(
        [c + right * u * 0.122 + up * v * 0.096 for v in np.linspace(-1, 1, h) for u in np.linspace(-1, 1, w)],
        dtype=np.float32,
    )
    # slide along the view of the face, not along the skin, so the drawing keeps its shape
    for _ in range(6):
        grid -= n.astype(np.float32) * (s.field(grid, 0.2) / np.maximum(s.normal(grid) @ n, 0.35))[:, None]
    grid += n.astype(np.float32) * 0.0035
    return {'centre': c.tolist(), 'w': w, 'h': h, 'points': np.round(grid, 5).ravel().tolist()}


# ---- tail flame ----------------------------------------------------------------------------------------------------
FIRE = (0.505, 1.33, -0.435)
flame = Sculpt('flame', f'{ROOT}/public/creatures/foxfire.json')


def tongue(pts, radii, k=0.05):
    flame.add(Tube([np.array(q) + FIRE for q in pts], radii, n=16, tag='fire', bones=None, k=k))


tongue([(0, -0.1, 0), (0.01, 0.04, 0), (0.05, 0.17, 0.0)], [0.075, 0.152, 0.15], 0.05)
tongue([(0.03, 0.1, 0), (0.07, 0.26, 0.0), (0.0, 0.43, 0.02), (0.075, 0.64, 0.0)], [0.14, 0.12, 0.07, 0.002])
tongue([(-0.04, 0.05, 0.02), (-0.15, 0.17, 0.04), (-0.13, 0.3, 0.04), (-0.215, 0.45, 0.03)], [0.1, 0.075, 0.047, 0.002], 0.035)
tongue([(0.08, 0.06, 0), (0.185, 0.19, 0.0), (0.165, 0.3, -0.01), (0.25, 0.47, 0.0)], [0.1, 0.073, 0.045, 0.002], 0.035)
tongue([(0.03, 0.06, 0.06), (0.04, 0.17, 0.15), (0.01, 0.27, 0.135), (0.05, 0.4, 0.2)], [0.1, 0.07, 0.042, 0.002], 0.035)
tongue([(0.0, 0.06, -0.06), (0.03, 0.18, -0.155), (0.06, 0.29, -0.135), (0.02, 0.43, -0.2)], [0.1, 0.07, 0.043, 0.002], 0.035)
tongue([(-0.06, -0.02, 0), (-0.15, 0.03, -0.03), (-0.165, 0.1, -0.05), (-0.215, 0.17, -0.06)], [0.085, 0.045, 0.026, 0.002], 0.03)
# licks running down over the tail
DOWN = V(-0.24, -0.86, -0.42)
for i in range(7):
    a = i * 2 * np.pi / 7 + 0.4
    side = V(np.cos(a), 0, np.sin(a))
    side = side - DOWN * (side @ DOWN)
    long = 0.2 + 0.07 * (i % 2)
    tongue([side * 0.07 + DOWN * -0.02, side * 0.135 + DOWN * (long * 0.45), side * 0.158 + DOWN * long], [0.085, 0.052, 0.002], 0.02)
# sparks that have just left the tip
tongue([(0.2, 0.56, 0.0), (0.225, 0.6, 0.0), (0.205, 0.665, 0.0)], [0.014, 0.022, 0.002], 0.002)
tongue([(-0.075, 0.5, 0.02), (-0.09, 0.545, 0.02), (-0.07, 0.615, 0.02)], [0.018, 0.024, 0.002], 0.002)

s.export(
    os.path.join(ROOT, '.cache/hi/out'),
    cell=0.0105 if DRAFT else 0.006,
    triangles=26000 if DRAFT else 52000,
    size=1024 if DRAFT else 2048,
    colour=colour,
    extra={'eyes': [eye_patch(1), eye_patch(-1)]},
    flame=(flame, FIRE),
    focus=lambda c: (c[:, 1] > 0.86) & (c[:, 2] > 0.1) & (c[:, 1] < 1.3),
)
