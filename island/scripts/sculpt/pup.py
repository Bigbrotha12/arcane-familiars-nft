"""The body Cinder Kit and Comet Pup share."""

H = ['head']


def pup(s, dy=0.0, paw='paw'):
    """Torso, legs, skull and muzzle. dy lifts everything above the feet. Returns the ink lines between the toes."""
    toes = []

    def at(x, y, z):
        return (x, y + dy, z)

    s.tube([at(0, 0.485, -0.17), at(0, 0.5, -0.04), at(0, 0.555, 0.08), at(0, 0.65, 0.125)], [0.15, 0.147, 0.158, 0.14], ['hips', 'spine', 'chest'])
    s.ball(at(0, 0.53, 0.13), (0.14, 0.13, 0.115), ['chest'])
    s.tube([at(0, 0.64, 0.11), at(0, 0.85, 0.1)], [0.13, 0.13], ['neck'], n=5)

    def side(sx, letter):
        f = [f'fore{letter}Upper', f'fore{letter}Lower', f'fore{letter}Paw']
        s.ball(at(0.1 * sx, 0.5, 0.15), (0.08, 0.115, 0.09), [f[0]])
        s.tube([at(0.115 * sx, 0.48, 0.155), at(0.132 * sx, 0.33, 0.178), (0.142 * sx, 0.2, 0.183), (0.147 * sx, 0.085, 0.195)], [0.08, 0.061, 0.052, 0.058], f, k=0.04)
        toes.extend(s.paw(0.148 * sx, 0.208, f[2], 0.07, paw))
        h = [f'hind{letter}Upper', f'hind{letter}Lower', f'hind{letter}Paw']
        s.ball(at(0.118 * sx, 0.45, -0.125), (0.1, 0.145, 0.13), [h[0]])
        s.tube([at(0.14 * sx, 0.38, -0.1), at(0.16 * sx, 0.275, -0.07), (0.172 * sx, 0.18, -0.105), (0.178 * sx, 0.085, -0.065)], [0.097, 0.072, 0.052, 0.056], h, k=0.035)
        toes.extend(s.paw(0.18 * sx, -0.045, h[2], 0.07, paw))
        s.ball(at(0.075 * sx, 0.805, 0.215), (0.1, 0.055, 0.11), H)
        s.ball(at(0.165 * sx, 0.88, 0.21), (0.12, 0.09, 0.11), H)

    s.both(side)
    s.ball(at(0, 1.0, 0.07), (0.325, 0.265, 0.28), H)
    s.ball(at(0, 0.895, 0.125), (0.28, 0.16, 0.22), H, k=0.07)
    s.tube([at(0, 1.1, 0.24), at(0, 0.985, 0.3), at(0, 0.9, 0.4)], [0.12, 0.085, 0.05], H, k=0.07)
    s.tube([at(0, 0.862, 0.23), at(0, 0.852, 0.35), at(0, 0.86, 0.448)], [0.135, 0.09, 0.047], H, k=0.07)
    s.ball(at(0, 0.888, 0.482), (0.04, 0.028, 0.024), H, 'nose', 0.004)
    s.tube([at(0, 0.808, 0.2), at(0, 0.798, 0.315), at(0, 0.808, 0.395)], [0.11, 0.077, 0.042], ['jaw'], k=0.035)
    return toes


def smile(s, dy=0.0):
    return s.strokes(
        [
            ([(0, 0.865 + dy, 0.49), (0, 0.83 + dy, 0.465)], 0.005),
            ([(0, 0.83 + dy, 0.455), (0.045, 0.808 + dy, 0.415), (0.105, 0.822 + dy, 0.35), (0.155, 0.868 + dy, 0.3)], 0.0062),
            ([(0, 0.83 + dy, 0.455), (-0.045, 0.808 + dy, 0.415), (-0.095, 0.812 + dy, 0.35), (-0.13, 0.84 + dy, 0.31)], 0.0062),
        ]
    )
