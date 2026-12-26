import type { CreatureProfile, EyePalette } from './profiles.ts';

export type ArchiveId = 'quillcoil' | 'glyphstone' | 'foldwing' | 'reader';

const AMBER: EyePalette = {
  sclera: 0xfff3cf,
  irisDark: 0xc26a10,
  irisMid: 0xf6a623,
  irisLight: 0xffe07a,
  pupil: 0x14202c,
  rim: 0x10202c,
  highlight: 0xffffff,
};

/** For a body without the feature; the anchor still has to lie on it. */
const none = (y: number): CreatureProfile['face'] => ({
  nose: { x: 0, y, r: [0, 0, 0], color: 0, lift: 0 },
  mouth: { points: [[0, y]], radius: 0, color: 0, lift: 0 },
  brows: { points: [[0, y]], radius: 0, color: 0, lift: 0 },
});

export const ARCHIVE_PROFILES: Record<ArchiveId, CreatureProfile> = {
  quillcoil: {
    id: 'quillcoil',
    height: 1.55,
    radius: 0.6,
    style: 'serpent',
    eyes: {
      x: 0.142,
      y: 1.085,
      rx: 0.092,
      ry: 0.105,
      depth: 0.05,
      forwardBlend: 0.5,
      yawOut: 0.12,
      pitch: 0,
      look: 'wolf',
      glow: 0.05,
      colors: AMBER,
    },
    face: {
      nose: { x: 0, y: 1.0, r: [0, 0, 0], color: 0, lift: 0 },
      mouth: {
        points: [
          [-0.135, 0.915],
          [-0.075, 0.885],
          [0, 0.878],
          [0.075, 0.885],
          [0.135, 0.915],
        ],
        radius: 0.0085,
        color: 0x0c2a34,
        lift: 0.003,
      },
      brows: {
        points: [
          [0.085, 1.232],
          [0.145, 1.245],
          [0.205, 1.215],
        ],
        radius: 0.014,
        color: 0x0f4650,
        lift: 0.006,
      },
    },
    muzzle: [0, 0.93, 0.62],
    mouthInterior: { center: [0, 0.875, 0.38], radii: [0.08, 0.03, 0.08], color: 0xc2485e },
    smearColor: 0x9fe8ff,
  },

  glyphstone: {
    id: 'glyphstone',
    height: 1.5,
    radius: 0.62,
    style: 'golem',
    eyes: {
      x: 0.145,
      y: 1.13,
      rx: 0.078,
      ry: 0.082,
      depth: 0.035,
      forwardBlend: 0.9,
      yawOut: 0,
      pitch: 0,
      look: 'coal',
      glow: 0.22,
      colors: {
        sclera: 0x4a1c14,
        irisDark: 0xe85a10,
        irisMid: 0xffa21e,
        irisLight: 0xffcf3a,
        pupil: 0xffe45c,
        rim: 0x3a1814,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 1.05, r: [0, 0, 0], color: 0, lift: 0 },
      mouth: {
        points: [
          [-0.085, 0.995],
          [-0.045, 0.968],
          [0, 0.96],
          [0.045, 0.968],
          [0.085, 0.995],
        ],
        radius: 0.012,
        color: 0x3a1814,
        lift: 0.002,
      },
      brows: { points: [[0.14, 1.25]], radius: 0, color: 0, lift: 0 },
    },
    muzzle: [0, 0.98, 0.5],
    blightEye: [0.62, 0.1, 0.66],
    smearColor: 0xffb25a,
  },

  foldwing: {
    id: 'foldwing',
    height: 1.5,
    radius: 0.6,
    style: 'crane',
    eyes: {
      x: 0.13,
      y: 1.325,
      rx: 0.05,
      ry: 0.062,
      depth: 0.03,
      forwardBlend: 0,
      yawOut: 0,
      pitch: 0,
      look: 'bead',
      colors: {
        sclera: 0x1a1524,
        irisDark: 0x1a1524,
        irisMid: 0x1a1524,
        irisLight: 0x4a4260,
        pupil: 0x1a1524,
        rim: 0x1a1524,
        highlight: 0xffffff,
      },
    },
    face: none(1.2),
    muzzle: [0, 1.15, 1.12],
    smearColor: 0xfff2d8,
  },

  reader: {
    id: 'reader',
    height: 5,
    radius: 1.7,
    style: 'keeper',
    eyes: {
      x: 0.18,
      y: 3.56,
      rx: 0.001,
      ry: 0.001,
      depth: 0.001,
      forwardBlend: 1,
      yawOut: 0,
      pitch: 0,
      colors: AMBER,
    },
    face: none(3.4),
    muzzle: [0, 3.2, 1],
    smearColor: 0xd8fff4,
  },
};
