import type { CreatureId } from '../core/contracts.ts';
import type { Vec3 } from './sdf.ts';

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

export type CreatureStyle = 'quad' | 'drake' | 'hop' | 'float' | 'biped' | 'stag';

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
}

const HEX = (x: number, y: number, z: number): Vec3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

const BASE_PROFILES: Record<
  Exclude<CreatureId, 'driftshell' | 'geodig' | 'pingwing' | 'caveWarden'>,
  CreatureProfile
> = {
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
};

export const PROFILES: Record<CreatureId, CreatureProfile> = {
  ...BASE_PROFILES,
  driftshell: { ...BASE_PROFILES.honeyguard, id: 'driftshell' },
  geodig: { ...BASE_PROFILES.honeyguard, id: 'geodig' },
  pingwing: { ...BASE_PROFILES.zephyrPip, id: 'pingwing' },
  caveWarden: { ...BASE_PROFILES.meadowGuardian, id: 'caveWarden' },
};
