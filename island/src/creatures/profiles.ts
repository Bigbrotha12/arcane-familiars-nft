import type { CreatureId } from '../core/contracts.ts';
import type { Quat, Vec3 } from './sdf.ts';
import { qFromAxis, qMul } from './sdf.ts';

export interface EyePalette {
  sclera: number;
  irisDark: number;
  irisMid: number;
  irisLight: number;
  pupil: number;
  rim: number;
  highlight: number;
  lid?: number;
}

export interface EyeSpec {
  x: number;
  y: number;
  rx: number;
  ry: number;
  depth: number;
  forwardBlend: number;
  yawOut: number;
  pitch: number;
  heavyLid?: boolean;
  glow?: number;
  colors: EyePalette;
}

export interface FaceSpec {
  nose: { x: number; y: number; r: Vec3; color: number; lift: number };
  mouth: { points: [number, number][]; radius: number; color: number; lift: number };
  brows: { points: [number, number][]; radius: number; color: number; lift: number };
}

export type CreatureStyle =
  'quad' | 'drake' | 'hop' | 'float' | 'biped' | 'stag' | 'turtle' | 'mole' | 'bat' | 'warden';

export interface HoneycombArmor {
  bone: string;
  center: Vec3;
  radii: Vec3;
  cells: Vec3[];
  cellRadius: number;
  color: number;
}

export interface ThornSpec {
  pos: Vec3;
  dir: Vec3;
  size: number;
  bone: string;
}

export interface BlossomSpec {
  pos: Vec3;
  normal: Vec3;
  size: number;
  bone: string;
}

export interface VineSpec {
  bone: string;
  points: Vec3[];
  radius: number;
}

export interface MouthInterior {
  center: Vec3;
  radii: Vec3;
  color: number;
}

export interface ArmorPlateSpec {
  bone: string;
  pos: Vec3;
  dir: Vec3;
  radius: number;
  thickness: number;
  color: number;
  sides?: number;
  stretch?: number;
  twist?: number;
}

export interface CrystalSpec {
  bone: string;
  pos: Vec3;
  dir: Vec3;
  length: number;
  radius: number;
  color: number;
  sides?: number;
}

export interface SonarRingSpec {
  bone: string;
  center: Vec3;
  normal: Vec3;
  rot?: Quat;
  rx: number;
  ry: number;
  rings: { r: number; w: number; color: number }[];
}

export interface CreatureProfile {
  id: CreatureId;
  height: number;
  radius: number;
  style: CreatureStyle;
  eyes: EyeSpec;
  face: FaceSpec;
  muzzle: Vec3;
  mouthInterior?: MouthInterior;
  tailFlame?: { anchor: Vec3; scale: number };
  crescent?: { anchor: Vec3; scale: number };
  chestStar?: { anchor: Vec3; scale: number; color: number };
  starMarks?: { pos: Vec3; normal: Vec3; size: number; bone: string }[];
  runes?: { pos: Vec3; size: number; bone?: string }[];
  honeycomb?: HoneycombArmor[];
  collarMesh?: {
    center: Vec3;
    radius: number;
    tube: number;
    color: number;
    gemColor: number;
    gemPos: Vec3;
    gemScale: number;
  };
  thorns?: ThornSpec[];
  blossoms?: BlossomSpec[];
  vines?: VineSpec[];
  blightCracks?: boolean;
  blightPose?: boolean;
  blightEye?: Vec3;
  smearColor?: number;
  /** Skinned plate tiles (shell hexes, crystal armour). */
  armorPlates?: ArmorPlateSpec[];
  /** Skinned pointed crystals (crystal armour for the Warden). */
  armorCrystals?: CrystalSpec[];
  /** Crystal armour dims with setPlates. */
  armorDim?: boolean;
  /** Softly glowing crystal ridge (Geodig). */
  crystals?: CrystalSpec[];
  /** Glowing concentric rings inside the ears (Pingwing). */
  sonarRings?: SonarRingSpec[];
}

const HEX = (x: number, y: number, z: number): Vec3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

function qEA(x: number, y: number, z: number): Quat {
  return qMul(qMul(qFromAxis('z', z), qFromAxis('y', y)), qFromAxis('x', x));
}

function rotVecP(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

const BASE_PROFILES: Record<CreatureId, CreatureProfile> = {
  cinderKit: {
    id: 'cinderKit',
    height: 1.5,
    radius: 0.62,
    style: 'quad',
    eyes: {
      x: 0.156,
      y: 0.982,
      rx: 0.103,
      ry: 0.123,
      depth: 0.056,
      forwardBlend: 0.5,
      yawOut: 0.05,
      pitch: 0.02,
      colors: {
        sclera: 0xfff6e8,
        irisDark: 0x9a3412,
        irisMid: 0xf08a16,
        irisLight: 0xffd23f,
        pupil: 0x1e1b4b,
        rim: 0x32161f,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.845, r: [0.046, 0.034, 0.035], color: 0x2a1824, lift: 0.014 },
      mouth: {
        points: [
          [-0.08, 0.792],
          [-0.045, 0.77],
          [0, 0.762],
          [0.045, 0.77],
          [0.08, 0.792],
        ],
        radius: 0.009,
        color: 0x3a1a24,
        lift: 0.011,
      },
      brows: {
        points: [
          [0.082, 1.128],
          [0.14, 1.15],
          [0.2, 1.14],
        ],
        radius: 0.012,
        color: 0x6b2d12,
        lift: 0.012,
      },
    },
    muzzle: [0, 0.835, 0.52],
    mouthInterior: { center: [0, 0.787, 0.44], radii: [0.082, 0.05, 0.05], color: 0x8f2f52 },
    tailFlame: { anchor: [0.36, 1.345, -0.26], scale: 0.46 },
    smearColor: 0xffcf6a,
  },

  cometPup: {
    id: 'cometPup',
    height: 1.55,
    radius: 0.64,
    style: 'quad',
    eyes: {
      x: 0.156,
      y: 1.002,
      rx: 0.103,
      ry: 0.123,
      depth: 0.056,
      forwardBlend: 0.5,
      yawOut: 0.05,
      pitch: 0.02,
      colors: {
        sclera: 0xffffff,
        irisDark: 0x0b5d6b,
        irisMid: 0x18b6b4,
        irisLight: 0x9af3e4,
        pupil: 0x16213e,
        rim: 0x272444,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.86, r: [0.044, 0.033, 0.034], color: 0x2a2440, lift: 0.014 },
      mouth: {
        points: [
          [-0.078, 0.806],
          [-0.044, 0.785],
          [0, 0.778],
          [0.044, 0.785],
          [0.078, 0.806],
        ],
        radius: 0.0085,
        color: 0x353252,
        lift: 0.011,
      },
      brows: {
        points: [
          [0.078, 1.152],
          [0.135, 1.17],
          [0.195, 1.16],
        ],
        radius: 0.01,
        color: 0x8fa3c4,
        lift: 0.012,
      },
    },
    muzzle: [0, 0.85, 0.53],
    mouthInterior: { center: [0, 0.8, 0.43], radii: [0.085, 0.05, 0.05], color: 0x8f2f52 },
    crescent: { anchor: [0.44, 1.42, -0.06], scale: 0.95 },
    chestStar: { anchor: [0, 0.67, 0.375], scale: 0.15, color: 0x4fd2ff },
    starMarks: [
      { pos: [0, 1.13, 0.385], normal: [0, 0.45, 0.9], size: 0.11, bone: 'head' },
      { pos: [0.42, 1.004, -0.319], normal: [0.512, 0.272, 0.81], size: 0.185, bone: 'tail3' },
      { pos: [0.483, 1.2, -0.249], normal: [0.52, 0.22, 0.83], size: 0.16, bone: 'tail4' },
      { pos: [0.247, 0.772, -0.268], normal: [0.486, 0.276, 0.832], size: 0.14, bone: 'tail2' },
      { pos: [0.0, 0.717, -0.221], normal: [0, 0.88, -0.47], size: 0.16, bone: 'hips' },
      { pos: [0.25, 0.68, -0.02], normal: [1, 0.12, 0.0], size: 0.11, bone: 'spine' },
      { pos: [0.24, 0.53, -0.13], normal: [1, 0.1, -0.1], size: 0.085, bone: 'hips' },
      { pos: [-0.25, 0.68, -0.02], normal: [-1, 0.12, 0.0], size: 0.11, bone: 'spine' },
      { pos: [-0.24, 0.53, -0.13], normal: [-1, 0.1, -0.1], size: 0.085, bone: 'hips' },
    ],
    smearColor: 0xe8f6ff,
  },

  rippleDrake: {
    id: 'rippleDrake',
    height: 1.5,
    radius: 0.66,
    style: 'drake',
    eyes: {
      x: 0.166,
      y: 0.988,
      rx: 0.115,
      ry: 0.134,
      depth: 0.056,
      forwardBlend: 0.45,
      yawOut: 0.09,
      pitch: 0.02,
      colors: {
        sclera: 0xfff8e8,
        irisDark: 0xb45309,
        irisMid: 0xf59e0b,
        irisLight: 0xfde047,
        pupil: 0x132238,
        rim: 0x16324f,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.862, r: [0.032, 0.022, 0.024], color: 0x1b6fb5, lift: 0.01 },
      mouth: {
        points: [
          [-0.105, 0.81],
          [-0.06, 0.786],
          [0, 0.776],
          [0.06, 0.786],
          [0.105, 0.81],
        ],
        radius: 0.009,
        color: 0x145a94,
        lift: 0.011,
      },
      brows: {
        points: [
          [0.085, 1.146],
          [0.15, 1.166],
          [0.22, 1.148],
        ],
        radius: 0.011,
        color: 0x1f7fbf,
        lift: 0.012,
      },
    },
    muzzle: [0, 0.85, 0.56],
    mouthInterior: { center: [0, 0.798, 0.47], radii: [0.105, 0.055, 0.05], color: 0x8f2f52 },
    smearColor: 0xa8ecff,
  },

  fernhop: {
    id: 'fernhop',
    height: 1.3,
    radius: 0.55,
    style: 'hop',
    eyes: {
      x: 0.134,
      y: 0.946,
      rx: 0.088,
      ry: 0.106,
      depth: 0.051,
      forwardBlend: 0.5,
      yawOut: 0.05,
      pitch: 0.02,
      colors: {
        sclera: 0xfff4e8,
        irisDark: 0x4a2412,
        irisMid: 0x9a5524,
        irisLight: 0xe8a556,
        pupil: 0x1e1410,
        rim: 0x3a1e14,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.82, r: [0.034, 0.026, 0.028], color: 0xf4728c, lift: 0.01 },
      mouth: {
        points: [
          [-0.07, 0.795],
          [-0.04, 0.778],
          [0, 0.77],
          [0.04, 0.778],
          [0.07, 0.795],
        ],
        radius: 0.0065,
        color: 0x5a3a3a,
        lift: 0.009,
      },
      brows: {
        points: [
          [0.068, 1.076],
          [0.115, 1.091],
          [0.165, 1.081],
        ],
        radius: 0.0075,
        color: 0xb98a6a,
        lift: 0.01,
      },
    },
    muzzle: [0, 0.82, 0.44],
    mouthInterior: { center: [0, 0.77, 0.36], radii: [0.06, 0.04, 0.04], color: 0x8f2f52 },
    smearColor: 0xfff0c8,
  },

  zephyrPip: {
    id: 'zephyrPip',
    height: 1.0,
    radius: 0.42,
    style: 'float',
    eyes: {
      x: 0.109,
      y: 0.816,
      rx: 0.086,
      ry: 0.103,
      depth: 0.051,
      forwardBlend: 0.55,
      yawOut: 0.05,
      pitch: 0.02,
      colors: {
        sclera: 0xffffff,
        irisDark: 0x0a5f7a,
        irisMid: 0x1eb8d4,
        irisLight: 0x8ff2ff,
        pupil: 0x10203a,
        rim: 0x1e2a4a,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.712, r: [0.028, 0.022, 0.024], color: 0xf28ba0, lift: 0.01 },
      mouth: {
        points: [
          [-0.045, 0.675],
          [-0.022, 0.658],
          [0, 0.653],
          [0.022, 0.658],
          [0.045, 0.675],
        ],
        radius: 0.0055,
        color: 0x6a4a5e,
        lift: 0.008,
      },
      brows: {
        points: [
          [0.055, 0.932],
          [0.095, 0.944],
          [0.135, 0.934],
        ],
        radius: 0.006,
        color: 0x8a9bb8,
        lift: 0.01,
      },
    },
    muzzle: [0, 0.71, 0.31],
    mouthInterior: { center: [0, 0.68, 0.23], radii: [0.05, 0.032, 0.035], color: 0x8f2f52 },
    collarMesh: {
      center: [0, 0.6, 0.03],
      radius: 0.19,
      tube: 0.042,
      color: 0x1565c0,
      gemColor: 0x63f0ff,
      gemPos: [0, 0.593, 0.245],
      gemScale: 0.062,
    },
    smearColor: 0xd6f6ff,
  },

  honeyguard: {
    id: 'honeyguard',
    height: 2.4,
    radius: 0.9,
    style: 'biped',
    eyes: {
      x: 0.15,
      y: 1.942,
      rx: 0.084,
      ry: 0.097,
      depth: 0.052,
      forwardBlend: 0.55,
      yawOut: 0.05,
      pitch: 0.0,
      colors: {
        sclera: 0xfff4e0,
        irisDark: 0x3b1a08,
        irisMid: 0x7a3e12,
        irisLight: 0xc7822e,
        pupil: 0x1a0e08,
        rim: 0x2a1710,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 1.78, r: [0.07, 0.05, 0.045], color: 0x3b2118, lift: 0.016 },
      mouth: {
        points: [
          [-0.11, 1.7],
          [-0.06, 1.672],
          [0, 1.662],
          [0.06, 1.672],
          [0.11, 1.7],
        ],
        radius: 0.014,
        color: 0x3b2118,
        lift: 0.012,
      },
      brows: {
        points: [
          [0.085, 2.052],
          [0.15, 2.077],
          [0.21, 2.062],
        ],
        radius: 0.016,
        color: 0x3b2118,
        lift: 0.014,
      },
    },
    muzzle: [0, 1.78, 0.58],
    mouthInterior: { center: [0, 1.685, 0.4], radii: [0.105, 0.06, 0.055], color: 0x8f2f52 },
    honeycomb: [
      {
        bone: 'foreLUpper',
        center: [0.47, 1.46, 0.02],
        radii: [0.27, 0.23, 0.26],
        cells: [
          HEX(0.85, 0.1, 0.5),
          HEX(0.55, 0.55, 0.6),
          HEX(0.92, 0.45, 0.0),
          HEX(0.25, 0.1, 0.95),
          HEX(0.6, -0.25, 0.75),
          HEX(0.3, 0.85, 0.35),
        ],
        cellRadius: 0.07,
        color: 0xc9790a,
      },
      {
        bone: 'foreRUpper',
        center: [-0.47, 1.46, 0.02],
        radii: [0.27, 0.23, 0.26],
        cells: [
          HEX(-0.85, 0.1, 0.5),
          HEX(-0.55, 0.55, 0.6),
          HEX(-0.92, 0.45, 0.0),
          HEX(-0.25, 0.1, 0.95),
          HEX(-0.6, -0.25, 0.75),
          HEX(-0.3, 0.85, 0.35),
        ],
        cellRadius: 0.07,
        color: 0xc9790a,
      },
      {
        bone: 'foreLLower',
        center: [0.58, 1.06, 0.07],
        radii: [0.185, 0.22, 0.19],
        cells: [HEX(0.9, 0.1, 0.4), HEX(0.6, 0.45, 0.75), HEX(0.3, -0.2, 0.95)],
        cellRadius: 0.056,
        color: 0xc9790a,
      },
      {
        bone: 'foreRLower',
        center: [-0.58, 1.06, 0.07],
        radii: [0.185, 0.22, 0.19],
        cells: [HEX(-0.9, 0.1, 0.4), HEX(-0.6, 0.45, 0.75), HEX(-0.3, -0.2, 0.95)],
        cellRadius: 0.056,
        color: 0xc9790a,
      },
    ],
    smearColor: 0xffd27a,
  },

  meadowGuardian: {
    id: 'meadowGuardian',
    height: 4.6,
    radius: 1.4,
    style: 'stag',
    eyes: {
      x: 0.24,
      y: 4.215,
      rx: 0.1,
      ry: 0.112,
      depth: 0.052,
      forwardBlend: 0.45,
      yawOut: 0.16,
      pitch: 0.0,
      heavyLid: true,
      glow: 0.36,
      colors: {
        sclera: 0xd6fff5,
        irisDark: 0x0a6b6b,
        irisMid: 0x18c7b8,
        irisLight: 0xa6fff2,
        pupil: 0x0a2a30,
        rim: 0x263a32,
        highlight: 0xffffff,
        lid: 0x46331f,
      },
    },
    face: {
      nose: { x: 0, y: 3.94, r: [0.068, 0.048, 0.045], color: 0x2a2020, lift: 0.014 },
      mouth: {
        points: [
          [-0.14, 3.86],
          [-0.07, 3.835],
          [0, 3.83],
          [0.07, 3.835],
          [0.14, 3.86],
        ],
        radius: 0.012,
        color: 0x4a3030,
        lift: 0.012,
      },
      brows: {
        points: [
          [0.09, 4.325],
          [0.145, 4.36],
          [0.205, 4.345],
        ],
        radius: 0.015,
        color: 0x6b4a2a,
        lift: 0.014,
      },
    },
    muzzle: [0, 3.88, 2.56],
    mouthInterior: { center: [0, 3.84, 2.34], radii: [0.12, 0.065, 0.08], color: 0x8f2f52 },
    runes: [
      { pos: [0, 4.27, 2.04], size: 0.14, bone: 'head' },
      { pos: [0.47, 4.7, 1.49], size: 0.12, bone: 'antlerL' },
      { pos: [0.96, 5.15, 1.33], size: 0.11, bone: 'antlerL' },
      { pos: [1.46, 5.83, 1.16], size: 0.11, bone: 'antlerL' },
      { pos: [1.83, 6.41, 1.03], size: 0.1, bone: 'antlerL' },
      { pos: [-0.47, 4.7, 1.49], size: 0.12, bone: 'antlerR' },
      { pos: [-0.96, 5.15, 1.33], size: 0.11, bone: 'antlerR' },
      { pos: [-1.46, 5.83, 1.16], size: 0.11, bone: 'antlerR' },
      { pos: [-1.83, 6.41, 1.03], size: 0.1, bone: 'antlerR' },
      { pos: [0, 3.02, 1.72], size: 0.13, bone: 'chest' },
    ],
    thorns: (() => {
      const list: ThornSpec[] = [];
      for (const s of [1, -1]) {
        const bone = s > 0 ? 'antlerL' : 'antlerR';
        const tips: [number, number, number, number][] = [
          [0.22 * s, 5.1, 1.88, 0.24],
          [0.64 * s, 5.5, 1.8, 0.23],
          [1.16 * s, 5.82, 1.68, 0.22],
          [1.24 * s, 6.22, 1.58, 0.22],
          [1.58 * s, 6.52, 1.46, 0.2],
          [1.6 * s, 5.54, 0.86, 0.2],
          [2.0 * s, 6.78, 0.95, 0.23],
        ];
        for (const [x, y, z, size] of tips) {
          const len = Math.hypot(x, 1.6, z - 1.2) || 1;
          list.push({
            pos: [x, y, z],
            dir: [(x / len) * 1.2, 0.75 + (y - 5) * 0.1, (z - 1.2) / len + 0.15],
            size,
            bone,
          });
        }
      }
      return list;
    })(),
    blossoms: (() => {
      const list: BlossomSpec[] = [];
      for (const s of [1, -1]) {
        const bone = s > 0 ? 'antlerL' : 'antlerR';
        const clusters: [number, number, number, number][] = [
          [0.29 * s, 4.88, 1.69, 0.2],
          [0.68 * s, 5.22, 1.59, 0.21],
          [1.09 * s, 5.55, 1.48, 0.2],
          [1.28 * s, 5.95, 1.38, 0.19],
          [1.56 * s, 6.27, 1.27, 0.18],
          [1.4 * s, 5.54, 1.04, 0.17],
          [0.44 * s, 4.84, 1.66, 0.15],
        ];
        for (const [x, y, z, size] of clusters) {
          list.push({ pos: [x, y, z], normal: [0.3 * s, 0.5, 0.85], size, bone });
        }
      }
      const saddle: [number, number, number, number][] = [
        [0.16, 3.53, 0.18, 0.18],
        [-0.15, 3.51, -0.1, 0.17],
        [0.08, 3.45, -0.48, 0.18],
        [-0.18, 3.44, 0.12, 0.16],
        [0.0, 3.37, -0.78, 0.17],
        [0.3, 3.44, -0.2, 0.15],
        [-0.28, 3.42, -0.42, 0.15],
        [0.02, 3.52, 0.05, 0.14],
      ];
      for (const [x, y, z, size] of saddle) {
        list.push({ pos: [x, y, z], normal: [0.05 * x, 1, 0.18], size, bone: 'spine' });
      }
      return list;
    })(),
    vines: (() => {
      const list: VineSpec[] = [];
      for (const s of [1, -1]) {
        const bone = s > 0 ? 'antlerL' : 'antlerR';
        list.push({
          bone,
          radius: 0.032,
          points: [
            [0.74 * s, 4.98, 1.44],
            [0.79 * s, 4.68, 1.49],
            [0.73 * s, 4.38, 1.53],
            [0.78 * s, 4.16, 1.51],
          ],
        });
        list.push({
          bone,
          radius: 0.03,
          points: [
            [1.05 * s, 5.3, 1.3],
            [1.12 * s, 4.98, 1.35],
            [1.07 * s, 4.66, 1.39],
            [1.13 * s, 4.4, 1.42],
          ],
        });
        list.push({
          bone,
          radius: 0.028,
          points: [
            [1.42 * s, 5.82, 1.15],
            [1.5 * s, 5.5, 1.19],
            [1.46 * s, 5.18, 1.23],
            [1.5 * s, 4.94, 1.24],
          ],
        });
        list.push({
          bone,
          radius: 0.027,
          points: [
            [1.72 * s, 6.2, 1.03],
            [1.8 * s, 5.92, 1.07],
            [1.77 * s, 5.62, 1.1],
            [1.8 * s, 5.4, 1.12],
          ],
        });
      }
      list.push({
        bone: 'spine',
        radius: 0.03,
        points: [
          [0.54, 3.22, 0.02],
          [0.6, 2.96, 0.06],
          [0.57, 2.7, 0.08],
        ],
      });
      list.push({
        bone: 'spine',
        radius: 0.03,
        points: [
          [-0.53, 3.24, -0.34],
          [-0.6, 2.98, -0.36],
          [-0.56, 2.72, -0.36],
        ],
      });
      return list;
    })(),
    blightCracks: true,
    blightPose: true,
    blightEye: [0.95, 0.04, 0.58],
    smearColor: 0x9ff5ff,
  },

  driftshell: {
    id: 'driftshell',
    height: 1.15,
    radius: 0.56,
    style: 'turtle',
    eyes: {
      x: 0.165,
      y: 0.79,
      rx: 0.098,
      ry: 0.112,
      depth: 0.05,
      forwardBlend: 0.5,
      yawOut: 0.14,
      pitch: 0.02,
      colors: {
        sclera: 0xfff8ee,
        irisDark: 0x0b2f6b,
        irisMid: 0x1c63c8,
        irisLight: 0x66c8ff,
        pupil: 0x0a1230,
        rim: 0x1b2348,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.735, r: [0.026, 0.018, 0.022], color: 0x1f7f8f, lift: 0.008 },
      mouth: {
        points: [
          [-0.105, 0.685],
          [-0.055, 0.662],
          [0, 0.655],
          [0.055, 0.662],
          [0.105, 0.685],
        ],
        radius: 0.0085,
        color: 0x1b5f6d,
        lift: 0.01,
      },
      brows: {
        points: [
          [0.09, 0.905],
          [0.16, 0.925],
          [0.23, 0.905],
        ],
        radius: 0.009,
        color: 0x2aa6b0,
        lift: 0.01,
      },
    },
    muzzle: [0, 0.69, 0.6],
    mouthInterior: { center: [0, 0.662, 0.47], radii: [0.09, 0.045, 0.05], color: 0x7a2440 },
    armorPlates: [
      {
        bone: 'spine',
        pos: [0.008, 1.128, -0.16],
        dir: [0.015, 1, 0],
        radius: 0.12,
        thickness: 0.035,
        color: 0x9a6238,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.24, 1.071, -0.124],
        dir: [0.445, 0.894, 0.054],
        radius: 0.14,
        thickness: 0.035,
        color: 0xa86f42,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.24, 1.071, -0.197],
        dir: [-0.442, 0.891, -0.107],
        radius: 0.14,
        thickness: 0.035,
        color: 0x8e5a34,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.087, 1.066, -0.382],
        dir: [-0.16, 0.924, -0.347],
        radius: 0.14,
        thickness: 0.035,
        color: 0xa06a3e,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.148, 1.065, -0.346],
        dir: [0.274, 0.908, -0.318],
        radius: 0.14,
        thickness: 0.035,
        color: 0x9a6238,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.38, 0.949, -0.023],
        dir: [0.761, 0.635, 0.13],
        radius: 0.13,
        thickness: 0.035,
        color: 0xa86f42,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.386, 0.948, -0.05],
        dir: [-0.768, 0.629, 0.123],
        radius: 0.13,
        thickness: 0.035,
        color: 0xa06a3e,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.37, 0.943, -0.295],
        dir: [-0.725, 0.636, -0.264],
        radius: 0.13,
        thickness: 0.035,
        color: 0x9a6238,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.229, 0.955, -0.5],
        dir: [-0.432, 0.716, -0.549],
        radius: 0.13,
        thickness: 0.035,
        color: 0xa86f42,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.015, 0.956, -0.574],
        dir: [0.026, 0.687, -0.726],
        radius: 0.13,
        thickness: 0.035,
        color: 0x8a5732,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.253, 0.954, -0.482],
        dir: [0.481, 0.718, -0.504],
        radius: 0.13,
        thickness: 0.035,
        color: 0xb17a4a,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.379, 0.944, -0.269],
        dir: [0.739, 0.625, -0.252],
        radius: 0.13,
        thickness: 0.035,
        color: 0x8e5a34,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.475, 0.754, -0.064],
        dir: [0.98, 0.143, 0.141],
        radius: 0.118,
        thickness: 0.035,
        color: 0xa06a3e,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [0.404, 0.76, 0.195],
        dir: [0.875, 0.159, 0.458],
        radius: 0.118,
        thickness: 0.035,
        color: 0x9a6238,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [-0.376, 0.764, 0.258],
        dir: [-0.938, 0.191, 0.289],
        radius: 0.118,
        thickness: 0.035,
        color: 0xb17a4a,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.466, 0.755, -0.005],
        dir: [-0.978, 0.146, 0.151],
        radius: 0.118,
        thickness: 0.035,
        color: 0x8e5a34,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.471, 0.754, -0.256],
        dir: [-0.966, 0.152, -0.209],
        radius: 0.118,
        thickness: 0.035,
        color: 0xa06a3e,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.386, 0.758, -0.5],
        dir: [-0.796, 0.225, -0.561],
        radius: 0.118,
        thickness: 0.035,
        color: 0x9a6238,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.163, 0.757, -0.649],
        dir: [-0.274, 0.185, -0.944],
        radius: 0.118,
        thickness: 0.035,
        color: 0xa86f42,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.101, 0.757, -0.663],
        dir: [0.166, 0.18, -0.97],
        radius: 0.118,
        thickness: 0.035,
        color: 0x8a5732,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.344, 0.759, -0.549],
        dir: [0.673, 0.218, -0.707],
        radius: 0.118,
        thickness: 0.035,
        color: 0xb17a4a,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.458, 0.754, -0.313],
        dir: [0.961, 0.173, -0.217],
        radius: 0.118,
        thickness: 0.035,
        color: 0x8e5a34,
        sides: 6,
      },
    ],
    smearColor: 0xbff4ff,
  },

  geodig: {
    id: 'geodig',
    height: 1.86,
    radius: 0.68,
    style: 'mole',
    eyes: {
      x: 0.155,
      y: 1.42,
      rx: 0.094,
      ry: 0.104,
      depth: 0.052,
      forwardBlend: 0.52,
      yawOut: 0.06,
      pitch: 0.02,
      colors: {
        sclera: 0xf4fbff,
        irisDark: 0x141b3a,
        irisMid: 0x2f4d9e,
        irisLight: 0x6fc9ff,
        pupil: 0x080d20,
        rim: 0x1a1f3d,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 1.31, r: [0.014, 0.013, 0.012], color: 0xffd0de, lift: 0.006 },
      mouth: {
        points: [
          [-0.085, 1.235],
          [-0.042, 1.214],
          [0, 1.208],
          [0.042, 1.214],
          [0.085, 1.235],
        ],
        radius: 0.0085,
        color: 0x24344c,
        lift: 0.01,
      },
      brows: {
        points: [
          [0.065, 1.5],
          [0.135, 1.55],
          [0.205, 1.59],
        ],
        radius: 0.017,
        color: 0x2c3a52,
        lift: 0.013,
      },
    },
    muzzle: [0, 1.29, 0.47],
    mouthInterior: { center: [0, 1.235, 0.34], radii: [0.075, 0.04, 0.05], color: 0x7a2440 },
    crystals: [
      { bone: 'head', pos: [0, 1.6, -0.12], dir: [0, 0.95, -0.3], length: 0.44, radius: 0.085, color: 0x18b8a8 },
      {
        bone: 'head',
        pos: [0.19, 1.56, -0.02],
        dir: [0.45, 0.88, -0.15],
        length: 0.32,
        radius: 0.065,
        color: 0x7352e8,
      },
      {
        bone: 'head',
        pos: [-0.19, 1.56, -0.02],
        dir: [-0.45, 0.88, -0.15],
        length: 0.3,
        radius: 0.06,
        color: 0x3b82e8,
      },
      { bone: 'chest', pos: [0.36, 1.38, -0.1], dir: [0.72, 0.66, -0.22], length: 0.62, radius: 0.09, color: 0x3b82e8 },
      {
        bone: 'chest',
        pos: [-0.36, 1.38, -0.1],
        dir: [-0.72, 0.66, -0.22],
        length: 0.58,
        radius: 0.085,
        color: 0x18b8a8,
      },
      { bone: 'chest', pos: [0.22, 1.42, -0.26], dir: [0.35, 0.9, -0.25], length: 0.52, radius: 0.08, color: 0x7352e8 },
      {
        bone: 'chest',
        pos: [-0.24, 1.34, -0.28],
        dir: [-0.4, 0.86, -0.3],
        length: 0.48,
        radius: 0.078,
        color: 0x3b82e8,
      },
      { bone: 'spine', pos: [0.38, 1.06, -0.2], dir: [0.7, 0.6, -0.4], length: 0.5, radius: 0.075, color: 0x18b8a8 },
      {
        bone: 'spine',
        pos: [-0.38, 1.0, -0.22],
        dir: [-0.7, 0.58, -0.42],
        length: 0.46,
        radius: 0.07,
        color: 0x7352e8,
      },
      { bone: 'spine', pos: [0.02, 1.1, -0.38], dir: [0.05, 0.82, -0.56], length: 0.4, radius: 0.07, color: 0x3b82e8 },
      { bone: 'hips', pos: [0.3, 0.76, -0.26], dir: [0.62, 0.5, -0.6], length: 0.38, radius: 0.065, color: 0x18b8a8 },
      { bone: 'hips', pos: [-0.3, 0.7, -0.28], dir: [-0.6, 0.46, -0.65], length: 0.34, radius: 0.06, color: 0x7352e8 },
      { bone: 'tail2', pos: [0, 0.44, -0.48], dir: [0, 0.4, -0.92], length: 0.26, radius: 0.055, color: 0x3b82e8 },
      { bone: 'spine', pos: [0.42, 1.0, 0.04], dir: [0.85, 0.25, 0.45], length: 0.14, radius: 0.038, color: 0x18b8a8 },
      { bone: 'hips', pos: [-0.37, 0.64, 0.06], dir: [-0.8, 0.2, 0.55], length: 0.12, radius: 0.032, color: 0x3b82e8 },
    ],
    smearColor: 0xd6fff8,
  },

  pingwing: {
    id: 'pingwing',
    height: 1.36,
    radius: 0.5,
    style: 'bat',
    eyes: {
      x: 0.135,
      y: 0.86,
      rx: 0.088,
      ry: 0.1,
      depth: 0.05,
      forwardBlend: 0.55,
      yawOut: 0.06,
      pitch: 0.02,
      colors: {
        sclera: 0xfff8e0,
        irisDark: 0x7a3e00,
        irisMid: 0xf59e0b,
        irisLight: 0xffe066,
        pupil: 0x1a1020,
        rim: 0x261d2b,
        highlight: 0xffffff,
      },
    },
    face: {
      nose: { x: 0, y: 0.797, r: [0.026, 0.02, 0.022], color: 0xf2789a, lift: 0.012 },
      mouth: {
        points: [
          [-0.075, 0.748],
          [-0.04, 0.718],
          [0, 0.708],
          [0.04, 0.718],
          [0.075, 0.748],
        ],
        radius: 0.007,
        color: 0x1a1730,
        lift: 0.01,
      },
      brows: {
        points: [
          [0.075, 0.985],
          [0.135, 0.995],
          [0.195, 0.985],
        ],
        radius: 0.008,
        color: 0x1c2547,
        lift: 0.01,
      },
    },
    muzzle: [0, 0.75, 0.3],
    mouthInterior: { center: [0, 0.728, 0.185], radii: [0.065, 0.04, 0.04], color: 0x8f2f52 },
    sonarRings: ([1, -1] as const).map((sg) => {
      const rot = qEA(-0.05, 0.28 * sg, -0.3 * sg);
      const normal = rotVecP(rot, [0, 0, 1]);
      const base: Vec3 = [0.245 * sg, 1.01, 0];
      const off = 0.062 + 0.008;
      const center: Vec3 = [base[0] + normal[0] * off, base[1] + normal[1] * off, base[2] + normal[2] * off];
      return {
        bone: sg > 0 ? 'earL1' : 'earR1',
        center,
        normal,
        rot,
        rx: 0.097,
        ry: 0.17,
        rings: [
          { r: 0.3, w: 0.13, color: 0x9ffff2 },
          { r: 0.58, w: 0.125, color: 0x5ff2e4 },
          { r: 0.85, w: 0.11, color: 0x3ad8d0 },
        ],
      };
    }),
    smearColor: 0xd6f6ff,
  },

  caveWarden: {
    id: 'caveWarden',
    height: 4.2,
    radius: 2.1,
    style: 'warden',
    eyes: {
      x: 0.3,
      y: 2.84,
      rx: 0.095,
      ry: 0.082,
      depth: 0.05,
      forwardBlend: 0.42,
      yawOut: 0.2,
      pitch: 0.0,
      heavyLid: true,
      glow: 0.34,
      colors: {
        sclera: 0xd8f6ff,
        irisDark: 0x0b5f8a,
        irisMid: 0x22b8dc,
        irisLight: 0xb2f8ff,
        pupil: 0x081a2e,
        rim: 0x203a4c,
        highlight: 0xffffff,
        lid: 0x8fa4bd,
      },
    },
    face: {
      nose: { x: 0, y: 2.61, r: [0.055, 0.04, 0.04], color: 0x2a3552, lift: 0.014 },
      mouth: {
        points: [
          [-0.17, 2.5],
          [-0.09, 2.46],
          [0, 2.45],
          [0.09, 2.46],
          [0.17, 2.5],
        ],
        radius: 0.016,
        color: 0x3c4b66,
        lift: 0.014,
      },
      brows: {
        points: [
          [0.14, 3.03],
          [0.24, 3.07],
          [0.34, 3.04],
        ],
        radius: 0.022,
        color: 0x7d8da8,
        lift: 0.016,
      },
    },
    muzzle: [0, 2.58, 2.42],
    mouthInterior: { center: [0, 2.56, 1.98], radii: [0.2, 0.105, 0.24], color: 0x6a2a4c },
    armorDim: true,
    armorPlates: [
      {
        bone: 'spine',
        pos: [0.238, 3.261, -0.089],
        dir: [0.202, 0.964, -0.175],
        radius: 0.31,
        thickness: 0.12,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.129, 3.33, 0.12],
        dir: [-0.111, 0.957, -0.27],
        radius: 0.31,
        thickness: 0.12,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.118, 3.252, -0.282],
        dir: [-0.095, 0.985, -0.145],
        radius: 0.31,
        thickness: 0.12,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.598, 3.16, 0.117],
        dir: [0.536, 0.816, -0.218],
        radius: 0.32,
        thickness: 0.12,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [0.136, 3.358, 0.672],
        dir: [0.117, 0.97, 0.215],
        radius: 0.32,
        thickness: 0.12,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [-0.54, 3.249, 0.347],
        dir: [-0.478, 0.872, -0.103],
        radius: 0.32,
        thickness: 0.12,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.563, 3.117, -0.285],
        dir: [-0.475, 0.867, -0.153],
        radius: 0.32,
        thickness: 0.12,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.107, 3.147, -0.672],
        dir: [-0.097, 0.975, -0.199],
        radius: 0.32,
        thickness: 0.12,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.459, 3.119, -0.465],
        dir: [0.386, 0.865, -0.32],
        radius: 0.32,
        thickness: 0.12,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.869, 2.891, 0.083],
        dir: [0.814, 0.574, -0.091],
        radius: 0.3,
        thickness: 0.12,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [0.713, 3.055, 0.791],
        dir: [0.651, 0.672, 0.352],
        radius: 0.3,
        thickness: 0.12,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [-0.038, 3.252, 1.283],
        dir: [-0.058, 0.97, -0.234],
        radius: 0.3,
        thickness: 0.12,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [-0.746, 3.044, 0.741],
        dir: [-0.685, 0.663, 0.302],
        radius: 0.3,
        thickness: 0.12,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.867, 2.886, 0.041],
        dir: [-0.808, 0.585, -0.063],
        radius: 0.3,
        thickness: 0.12,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.746, 2.888, -0.534],
        dir: [-0.678, 0.646, -0.352],
        radius: 0.3,
        thickness: 0.12,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.34, 3.018, -1.064],
        dir: [-0.316, 0.876, -0.364],
        radius: 0.3,
        thickness: 0.12,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.387, 3.012, -1.035],
        dir: [0.362, 0.872, -0.329],
        radius: 0.3,
        thickness: 0.12,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [0.767, 2.887, -0.498],
        dir: [0.684, 0.629, -0.371],
        radius: 0.3,
        thickness: 0.12,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [1.016, 2.604, -0.078],
        dir: [0.955, 0.292, 0.044],
        radius: 0.27,
        thickness: 0.12,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [1.038, 2.661, 0.559],
        dir: [0.96, 0.276, 0.053],
        radius: 0.27,
        thickness: 0.12,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'chest',
        pos: [-0.88, 2.692, 0.922],
        dir: [-0.75, 0.302, 0.589],
        radius: 0.27,
        thickness: 0.12,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-1.003, 2.607, 0.198],
        dir: [-0.976, 0.213, -0.038],
        radius: 0.27,
        thickness: 0.12,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'spine',
        pos: [-0.982, 2.606, -0.368],
        dir: [-0.921, 0.294, -0.256],
        radius: 0.27,
        thickness: 0.12,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.813, 2.675, -0.988],
        dir: [-0.792, 0.532, -0.299],
        radius: 0.27,
        thickness: 0.12,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [-0.201, 2.72, -1.457],
        dir: [-0.183, 0.499, -0.847],
        radius: 0.27,
        thickness: 0.12,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.567, 2.706, -1.296],
        dir: [0.538, 0.506, -0.674],
        radius: 0.27,
        thickness: 0.12,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'hips',
        pos: [0.891, 2.636, -0.626],
        dir: [0.734, 0.676, 0.063],
        radius: 0.27,
        thickness: 0.12,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'head',
        pos: [0, 3.3, 1.494],
        dir: [0, 0.982, -0.189],
        radius: 0.25,
        thickness: 0.1,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'head',
        pos: [0.462, 3.48, 1.666],
        dir: [-0.514, 0.679, 0.524],
        radius: 0.22,
        thickness: 0.1,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'head',
        pos: [-0.462, 3.48, 1.666],
        dir: [0.514, 0.679, 0.524],
        radius: 0.22,
        thickness: 0.1,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'head',
        pos: [0.556, 2.902, 1.815],
        dir: [0.818, 0.439, 0.371],
        radius: 0.22,
        thickness: 0.1,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'head',
        pos: [-0.556, 2.902, 1.815],
        dir: [-0.818, 0.439, 0.371],
        radius: 0.22,
        thickness: 0.1,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'neck',
        pos: [0, 3.233, 1.151],
        dir: [0, 1, 0.03],
        radius: 0.27,
        thickness: 0.1,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'neck',
        pos: [0.442, 3.067, 1.16],
        dir: [0.635, 0.755, 0.161],
        radius: 0.24,
        thickness: 0.1,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'neck',
        pos: [-0.442, 3.067, 1.16],
        dir: [-0.635, 0.755, 0.161],
        radius: 0.24,
        thickness: 0.1,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'foreLUpper',
        pos: [1.141, 2.053, 0.618],
        dir: [0.99, 0.06, 0.124],
        radius: 0.28,
        thickness: 0.1,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'foreLUpper',
        pos: [0.93, 2.052, 0.914],
        dir: [0.445, 0.037, 0.895],
        radius: 0.25,
        thickness: 0.1,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'foreRUpper',
        pos: [-1.141, 2.053, 0.618],
        dir: [-0.99, 0.06, 0.124],
        radius: 0.28,
        thickness: 0.1,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'foreRUpper',
        pos: [-0.93, 2.052, 0.914],
        dir: [-0.445, 0.037, 0.895],
        radius: 0.25,
        thickness: 0.1,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'hindLUpper',
        pos: [1.21, 2.016, -0.818],
        dir: [1, 0.001, -0.005],
        radius: 0.28,
        thickness: 0.1,
        color: 0x8fd8ff,
        sides: 6,
      },
      {
        bone: 'hindLUpper',
        pos: [1.02, 2.056, -1.171],
        dir: [0.554, 0.123, -0.824],
        radius: 0.24,
        thickness: 0.1,
        color: 0x2f9cf0,
        sides: 6,
      },
      {
        bone: 'hindRUpper',
        pos: [-1.21, 2.016, -0.818],
        dir: [-1, 0.001, -0.005],
        radius: 0.28,
        thickness: 0.1,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'tail5',
        pos: [0, 1.742, -3.502],
        dir: [0, 0.287, -0.958],
        radius: 0.22,
        thickness: 0.1,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'tail5',
        pos: [0, 2.055, -3.183],
        dir: [0, 0.953, -0.302],
        radius: 0.21,
        thickness: 0.1,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'tail5',
        pos: [0.438, 1.746, -3.219],
        dir: [0.869, 0.296, -0.395],
        radius: 0.2,
        thickness: 0.1,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'tail5',
        pos: [-0.438, 1.746, -3.219],
        dir: [-0.869, 0.296, -0.395],
        radius: 0.2,
        thickness: 0.1,
        color: 0x1f6fd8,
        sides: 6,
      },
      {
        bone: 'tail5',
        pos: [0, 1.268, -3.342],
        dir: [0, -0.791, -0.612],
        radius: 0.18,
        thickness: 0.1,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'tail4',
        pos: [0, 2.099, -2.581],
        dir: [0, 0.997, 0.076],
        radius: 0.2,
        thickness: 0.1,
        color: 0x4fb0f8,
        sides: 6,
      },
      {
        bone: 'tail4',
        pos: [0.393, 1.854, -2.62],
        dir: [0.923, 0.384, 0],
        radius: 0.18,
        thickness: 0.1,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'tail4',
        pos: [-0.393, 1.854, -2.62],
        dir: [-0.923, 0.384, 0],
        radius: 0.18,
        thickness: 0.1,
        color: 0x63beff,
        sides: 6,
      },
      {
        bone: 'tail3',
        pos: [0, 2.159, -2.21],
        dir: [0, 0.998, -0.069],
        radius: 0.17,
        thickness: 0.1,
        color: 0x2f8ae8,
        sides: 6,
      },
      {
        bone: 'hindRUpper',
        pos: [-1.02, 2.056, -1.171],
        dir: [-0.554, 0.123, -0.824],
        radius: 0.24,
        thickness: 0.1,
        color: 0x2f8ae8,
        sides: 6,
      },
    ],
    armorCrystals: [
      { bone: 'head', pos: [0, 3.12, 1.68], dir: [0, 0.86, 0.5], length: 0.66, radius: 0.16, color: 0x4fb8ff },
      { bone: 'head', pos: [0.18, 3.08, 1.64], dir: [0.3, 0.86, 0.4], length: 0.36, radius: 0.085, color: 0x2f8ae8 },
      { bone: 'head', pos: [-0.18, 3.08, 1.64], dir: [-0.3, 0.86, 0.4], length: 0.36, radius: 0.085, color: 0x2f8ae8 },
      { bone: 'chest', pos: [0, 3.32, 0.62], dir: [0, 1, 0.1], length: 0.44, radius: 0.115, color: 0x2f8ae8 },
      { bone: 'spine', pos: [0, 3.26, 0.06], dir: [0, 1, -0.05], length: 0.4, radius: 0.105, color: 0x4fb8ff },
      { bone: 'hips', pos: [0, 3.08, -0.56], dir: [0, 0.95, -0.3], length: 0.36, radius: 0.095, color: 0x2f8ae8 },
      { bone: 'hips', pos: [0, 2.96, -0.94], dir: [0, 0.85, -0.5], length: 0.3, radius: 0.085, color: 0x4fb8ff },
      { bone: 'tail5', pos: [0, 1.66, -3.05], dir: [0, 0.12, -1], length: 0.86, radius: 0.26, color: 0x4fb8ff },
      { bone: 'tail5', pos: [0, 1.9, -2.96], dir: [0, 0.8, -0.55], length: 0.56, radius: 0.17, color: 0x2f8ae8 },
      { bone: 'tail5', pos: [0, 1.36, -2.98], dir: [0, -0.75, -0.65], length: 0.48, radius: 0.15, color: 0x2f8ae8 },
      { bone: 'tail5', pos: [0.28, 1.72, -2.96], dir: [0.7, 0.35, -0.6], length: 0.56, radius: 0.17, color: 0x246fd8 },
      {
        bone: 'tail5',
        pos: [-0.28, 1.72, -2.96],
        dir: [-0.7, 0.35, -0.6],
        length: 0.56,
        radius: 0.17,
        color: 0x246fd8,
      },
      { bone: 'tail4', pos: [0.24, 1.84, -2.66], dir: [0.6, 0.55, -0.58], length: 0.42, radius: 0.13, color: 0x86d4ff },
      {
        bone: 'tail4',
        pos: [-0.24, 1.84, -2.66],
        dir: [-0.6, 0.55, -0.58],
        length: 0.42,
        radius: 0.13,
        color: 0x86d4ff,
      },
      { bone: 'tail4', pos: [0, 2.02, -2.6], dir: [0, 0.8, -0.6], length: 0.42, radius: 0.12, color: 0x4fb0f8 },
      { bone: 'tail3', pos: [0, 2.04, -2.18], dir: [0, 0.72, -0.7], length: 0.32, radius: 0.1, color: 0x2f8ae8 },
    ],
    thorns: (() => {
      const list: ThornSpec[] = [];
      const spots: [number, number, number, number, string][] = [
        [0.62, 3.22, 0.7, 0.5, 'chest'],
        [-0.62, 3.22, 0.7, 0.5, 'chest'],
        [0.78, 3.05, 0.2, 0.46, 'spine'],
        [-0.78, 3.05, 0.2, 0.46, 'spine'],
        [0.72, 3.0, -0.45, 0.44, 'spine'],
        [-0.72, 3.0, -0.45, 0.44, 'spine'],
        [0.6, 2.86, -0.86, 0.42, 'hips'],
        [-0.6, 2.86, -0.86, 0.42, 'hips'],
        [0.55, 4.0, 1.16, 0.4, 'head'],
        [-0.55, 4.0, 1.16, 0.4, 'head'],
        [0, 1.95, -3.25, 0.46, 'tail5'],
      ];
      for (const [x, y, z, size, bone] of spots) {
        const len = Math.hypot(x, 0.8, z - 1.3) || 1;
        list.push({ pos: [x, y, z], dir: [(x / len) * 1.1, 0.75, (z - 1.3) / len], size, bone });
      }
      return list;
    })(),
    blightCracks: true,
    blightPose: true,
    blightEye: [0.95, 0.04, 0.58],
    smearColor: 0xb8ecff,
  },
};

export const PROFILES: Record<CreatureId, CreatureProfile> = BASE_PROFILES;
