import * as THREE from 'three';
import { createRibbonAtlas, createRuneAtlas, createSerpentAtlas, runeCell, SERPENT_CELLS } from './archiveArt.ts';
import { createLidMaterial, createPageMaterial, createWispMaterial } from './archiveMaterial.ts';
import { BOOK, bookPoint, coilPoint, READER_EYE, READER_STAR } from './archiveShape.ts';
import type { CreatureAsset } from './format.ts';
import { CardBuilder } from './forestExtras.ts';
import type { Cell, Skin } from './forestExtras.ts';
import { createCardMaterial, createHaloMaterial, createMistMaterial } from './forestMaterial.ts';
import type { ExtraDef } from './resources.ts';
import type { Vec3 } from './sdf.ts';

const V = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
const WHITE = new THREE.Color(1, 1, 1);
const LETTER = new THREE.Color(0.8, 0.68, 1.15);
const BRASS = new THREE.Color(0xe8b04a);
const BRASS_DARK = new THREE.Color(0x9a6a2c);

/** A strip of card along a line; `v` runs along it, `half` is its half width at 0..1. */
function strip(
  b: CardBuilder,
  line: THREE.Vector3[],
  across: (i: number) => THREE.Vector3,
  half: (t: number) => number,
  cell: Cell,
  skinAt: (t: number) => Skin,
  o: { ridge?: number; sideways?: boolean; glow?: number } = {}
): void {
  let last: number[] = [];
  const n = line.length - 1;
  const d = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    d.copy(line[Math.min(n, i + 1)])
      .sub(line[Math.max(0, i - 1)])
      .normalize();
    const x = across(i).clone().addScaledVector(d, -across(i).dot(d)).normalize();
    const normal = new THREE.Vector3().crossVectors(x, d).normalize();
    const row: number[] = [];
    for (const k of [-1, 0, 1]) {
      const p = line[i]
        .clone()
        .addScaledVector(x, k * half(t))
        .addScaledVector(normal, k === 0 ? (o.ridge ?? 0) : 0);
      const c = 0.5 + k * 0.5;
      const [u, v] = o.sideways ? [t, c] : [c, t];
      row.push(
        b.vertex(
          p,
          normal
            .clone()
            .addScaledVector(x, k * 0.3)
            .normalize(),
          cell[0] + (cell[2] - cell[0]) * u,
          cell[1] + (cell[3] - cell[1]) * v,
          WHITE,
          skinAt(t),
          p,
          o.glow ?? 0
        )
      );
    }
    if (last.length)
      for (let k = 0; k < 2; k++) {
        b.tri(last[k], last[k + 1], row[k + 1]);
        b.tri(last[k], row[k + 1], row[k]);
      }
    last = row;
  }
}

/** A flat square card, upright along `up`, facing `n`. */
function plate(
  b: CardBuilder,
  at: THREE.Vector3,
  n: THREE.Vector3,
  up: THREE.Vector3,
  size: number,
  cell: Cell,
  skin: Skin,
  color = WHITE
): void {
  const nn = n.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, nn).normalize();
  const y = new THREE.Vector3().crossVectors(nn, x);
  const ids = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) =>
    b.vertex(
      at
        .clone()
        .addScaledVector(x, i * size)
        .addScaledVector(y, j * size),
      nn,
      cell[0] + (cell[2] - cell[0]) * (0.5 + i * 0.5),
      cell[1] + (cell[3] - cell[1]) * (0.5 + j * 0.5),
      color,
      skin
    )
  );
  b.tri(ids[0], ids[1], ids[2]);
  b.tri(ids[0], ids[2], ids[3]);
}

/** A square card bent round an upright column; `turn` is where on the column it faces. */
function wrapped(
  b: CardBuilder,
  y: number,
  z: number,
  radius: number,
  turn: number,
  half: number,
  cell: Cell,
  skin: Skin,
  color: THREE.Color
): void {
  const rows = [-1, 1].map((v) =>
    [-1, -0.33, 0.33, 1].map((u) => {
      const a = turn + (u * half) / radius;
      const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const p = new THREE.Vector3(0, y + v * half, z).addScaledVector(n, radius);
      const s = 0.5 + u * 0.5;
      const t = 0.5 + v * 0.5;
      return b.vertex(p, n, cell[0] + (cell[2] - cell[0]) * s, cell[1] + (cell[3] - cell[1]) * t, color, skin);
    })
  );
  for (let i = 0; i < 3; i++) {
    b.tri(rows[0][i], rows[0][i + 1], rows[1][i + 1]);
    b.tri(rows[0][i], rows[1][i + 1], rows[1][i]);
  }
}

function ringLine(at: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, r: number, n = 18): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(
      at
        .clone()
        .addScaledVector(x, Math.cos(a) * r)
        .addScaledVector(y, Math.sin(a) * r)
    );
  }
  return out;
}

/** Round reading glasses: two rings, a bridge and bows that run back along the head. */
function glasses(
  b: CardBuilder,
  at: THREE.Vector3,
  dx: number,
  r: number,
  wire: number,
  lean: number,
  back: THREE.Vector3
): void {
  const skin: Skin = [['head', 1]];
  const y = new THREE.Vector3(0, Math.cos(lean), Math.sin(lean));
  for (const s of [1, -1]) {
    const x = new THREE.Vector3(Math.cos(0.22), 0, -s * Math.sin(0.22));
    const c = at.clone().add(new THREE.Vector3(s * dx, 0, 0));
    b.tube(
      ringLine(c, x, y, r),
      () => wire,
      BRASS,
      () => skin
    );
    const e = c.clone().addScaledVector(x, s * r);
    b.tube(
      [e, new THREE.Vector3(s * back.x, back.y, back.z)],
      () => wire * 0.8,
      BRASS,
      () => skin
    );
  }
  const inner = dx - r;
  b.tube(
    [
      at.clone().add(new THREE.Vector3(-inner, 0, 0)),
      at.clone().add(new THREE.Vector3(0, r * 0.32, 0.012)),
      at.clone().add(new THREE.Vector3(inner, 0, 0)),
    ],
    () => wire,
    BRASS,
    () => skin
  );
}

function serpentExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  // The quill sweeps up and back from the crown of the head.
  const line: THREE.Vector3[] = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    line.push(new THREE.Vector3(0.05 * t + 0.17 * t * t, 1.23 + 0.8 * t - 0.2 * t * t, 0.03 - 0.12 * t - 0.42 * t * t));
  }
  const quill = (t: number): Skin => {
    const k = THREE.MathUtils.smoothstep(t, 0.25, 0.75);
    return [
      ['quill1', 1 - k + 1e-4],
      ['quill2', k + 1e-4],
    ];
  };
  // Turned a little to one side, so it is broad from the front and from the side.
  strip(
    b,
    line,
    () => new THREE.Vector3(0.86, 0, 0.5),
    (t) => 0.2 + 0.03 * Math.sin(Math.PI * t),
    SERPENT_CELLS.quill,
    quill,
    {
      ridge: 0.035,
    }
  );
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const root = new THREE.Vector3(0.22 * s, 1.1, 0.115);
    const tip = new THREE.Vector3(0.56 * s, 1.18, -0.02);
    strip(
      b,
      [root, root.clone().lerp(tip, 0.34), root.clone().lerp(tip, 0.67), tip],
      () => new THREE.Vector3(-0.2 * s, 1, 0.05).multiplyScalar(1),
      () => 0.185,
      SERPENT_CELLS.fin,
      (t) => [
        [`ear${side}1`, 1 - t * 0.8],
        [`ear${side}2`, t * 0.8 + 1e-4],
      ],
      { sideways: true, ridge: 0.012 * s }
    );
  }
  // Letters down both sides of the neck.
  const u = (SERPENT_CELLS.letters[2] - SERPENT_CELLS.letters[0]) / 2;
  const v = (SERPENT_CELLS.letters[3] - SERPENT_CELLS.letters[1]) / 2;
  const letter = (k: number): Cell => {
    const x = SERPENT_CELLS.letters[0] + (k % 2) * u;
    const y = SERPENT_CELLS.letters[1] + (k < 2 ? v : 0);
    return [x, y, x + u, y + v];
  };
  for (const s of [1, -1]) {
    (
      [
        [0.83, 0.15, 0.128, 'neck'],
        [0.69, 0.145, 0.133, 'chest'],
        [0.55, 0.18, 0.142, 'chest'],
        [0.42, 0.24, 0.158, 'spine'],
      ] as const
    ).forEach(([y, z, r, bone], i) => {
      wrapped(b, y, z, r + 0.015, s * 1.13, 0.062, letter((i + (s > 0 ? 0 : 2)) % 4), [[bone, 1]], LETTER);
    });
  }
  const nose = asset.anchors.nose.pos;
  glasses(
    b,
    new THREE.Vector3(0, 1.005, nose[2] - 0.005),
    0.096,
    0.076,
    0.0115,
    -0.16,
    new THREE.Vector3(0.285, 1.08, 0.16)
  );
  // Fins along the back, small towards the tail.
  for (const i of [1, 3, 5, 7, 9]) {
    const p = V(coilPoint(i));
    const q = V(coilPoint(i + 1));
    const d = q.clone().sub(p).setY(0).normalize();
    const h = 0.12 - i * 0.007;
    p.y += p.y * 0.86;
    const cell: Cell = SERPENT_CELLS.fin;
    strip(
      b,
      [
        p,
        p.clone().add(new THREE.Vector3(d.x * h * 0.5, h * 0.55, d.z * h * 0.5)),
        p.clone().add(new THREE.Vector3(d.x * h, h, d.z * h)),
      ],
      () => d,
      () => h * 0.62,
      cell,
      () => [[`coil${i + 1}`, 1]],
      {
        sideways: true,
      }
    );
  }
  return [{ kind: 'skinned', role: 'static', geo: b.build(), mat: createCardMaterial({ map: createSerpentAtlas() }) }];
}

function golemExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  const up = new THREE.Vector3(0, 1, 0);
  const put = (k: number, x: number, y: number, z: number, n: Vec3, size: number, bone: string): void =>
    plate(b, new THREE.Vector3(x, y, z), V(n), up, size, runeCell(k), [[bone, 1]]);
  for (let i = 0; i < 4; i++) put([0, 3, 5, 2][i], -0.243 + i * 0.162, 0.775, 0.292, [0, 0, 1], 0.092, 'chest');
  put(6, 0, 0.775, -0.272, [0, 0, -1], 0.115, 'chest');
  put(1, -0.17, 0.775, -0.272, [0, 0, -1], 0.08, 'chest');
  put(4, 0.17, 0.775, -0.272, [0, 0, -1], 0.08, 'chest');
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    put(s > 0 ? 1 : 7, 0.565 * s, 0.445, 0.268, [0.08 * s, 0.0, 1], 0.1, `fore${side}Paw`);
    put(s > 0 ? 6 : 3, 0.722 * s, 0.455, 0.07, [s, 0.06, 0], 0.1, `fore${side}Paw`);
    put(s > 0 ? 2 : 4, 0.565 * s, 0.288, 0.07, [0.02, -1, 0.02], 0.1, `fore${side}Paw`);
    // Seen from above, the only runes the high camera shows on the arms.
    plate(
      b,
      new THREE.Vector3(0.43 * s, 1.009, 0),
      new THREE.Vector3(0.34 * s, 1, 0),
      new THREE.Vector3(0, 0, -1),
      0.09,
      runeCell(s > 0 ? 5 : 0),
      [[`slab${side}`, 1]]
    );
  }
  const wisp = new THREE.PlaneGeometry(0.5, 1, 1, 1);
  wisp.translate(0, 0.5, 0);
  return [
    { kind: 'skinned', role: 'static', geo: b.build(), mat: createCardMaterial({ map: createRuneAtlas() }) },
    {
      kind: 'boneMesh',
      role: 'mist',
      bone: 'head',
      bindPos: [0.12, 1.49, -0.09],
      geo: wisp,
      mat: createWispMaterial(),
      baseScale: 0.42,
    },
  ];
}

function craneExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  // The bookmark: a ribbon from the tip of the tail.
  const pts: Vec3[] = [
    [0, 1.24, -0.92],
    [0, 1.16, -1.02],
    [0.02, 0.98, -1.1],
    [0.0, 0.8, -1.12],
    [-0.03, 0.62, -1.18],
    [0.0, 0.46, -1.3],
  ];
  const line = new THREE.CatmullRomCurve3(pts.map(V)).getPoints(12);
  strip(
    b,
    line,
    () => new THREE.Vector3(1, 0, 0.35),
    () => 0.1,
    [0, 1, 1, 0],
    (t) => {
      const k = t * 2.6;
      return [
        ['ribbon1', Math.max(0, 1 - Math.abs(k - 0.2)) + 1e-4],
        ['ribbon2', Math.max(0, 1 - Math.abs(k - 1.2)) + 1e-4],
        ['ribbon3', Math.max(0, k - 1.2) + 1e-4],
      ];
    }
  );
  // The same ribbon lies in the boat and on the open sheet.
  for (const [bone, list] of [
    [
      'boat',
      [
        [0, 0.72, -0.02],
        [0.05, 0.62, -0.24],
        [0.02, 0.5, -0.42],
        [0.1, 0.5, -0.66],
      ],
    ],
    [
      'sheet',
      [
        [0.05, 0.12, 0.5],
        [0.12, 0.13, 0.72],
        [0.02, 0.05, 0.92],
        [0.14, 0.04, 1.08],
      ],
    ],
  ] as [string, Vec3[]][])
    strip(
      b,
      new THREE.CatmullRomCurve3(list.map(V)).getPoints(7),
      () => new THREE.Vector3(1, 0, 0.15),
      () => 0.075,
      [0, 1, 1, 0],
      () => [[bone, 1]]
    );
  return [{ kind: 'skinned', role: 'static', geo: b.build(), mat: createCardMaterial({ map: createRibbonAtlas() }) }];
}

function pageGeometry(asset: CreatureAsset): THREE.BufferGeometry {
  const b = new CardBuilder(asset);
  const nu = 8;
  // Two resting pages and one loose leaf that turns.
  for (const [side, bone, lift, from] of [
    [1, 'bookL', 0.112, 0],
    [-1, 'bookR', 0.112, 0],
    [1, 'leaf', 0.135, 0],
  ] as const) {
    const rows: number[][] = [];
    for (let j = 0; j <= 1; j++) {
      const row: number[] = [];
      for (let i = 0; i <= nu; i++) {
        const t = from + i / nu;
        // Pages swell near the spine.
        const swell =
          lift + 0.028 * Math.sin(Math.PI * Math.min(1, t * 1.5)) * (1 - t * 0.6) - 0.1 * (1 - Math.min(1, t * 6));
        const p = V(bookPoint(side, t * 0.95, (j * 2 - 1) * 0.95, swell));
        // From his side the page on his right hand is read last.
        const u = side > 0 ? 1 - t : 1 + t;
        row.push(
          b.vertex(
            p,
            new THREE.Vector3(0, 1, 0),
            Math.min(1.9999, Math.max(0, u - (side > 0 ? 1e-4 : -1e-4))),
            j,
            WHITE,
            [[bone, 1]]
          )
        );
      }
      rows.push(row);
    }
    for (let i = 0; i < nu; i++) {
      b.tri(rows[0][i], rows[0][i + 1], rows[1][i + 1]);
      b.tri(rows[0][i], rows[1][i + 1], rows[1][i]);
    }
  }
  return b.build();
}

function lidGeometry(asset: CreatureAsset): THREE.BufferGeometry {
  const b = new CardBuilder(asset);
  const n = 8;
  const { x, y, z, rx, ry } = READER_EYE;
  for (const s of [1, -1]) {
    const ids: number[][] = [];
    for (let j = 0; j <= n; j++) {
      const row: number[] = [];
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * 2 - 1;
        const v = (j / n) * 2 - 1;
        const dome = 0.075 * Math.sqrt(Math.max(0, 1 - Math.min(1, u * u + v * v)));
        const turn = u * rx * s;
        const p = new THREE.Vector3(s * x + u * rx, y + v * ry - 0.012 * turn, z + dome - 0.32 * turn);
        // Mirrored, so that both eyes slope outwards the same way.
        row.push(
          b.vertex(p, new THREE.Vector3(u * 0.4, v * 0.3, 1).normalize(), 0.5 + (u * s) / 2, 0.5 + v / 2, WHITE, [
            ['head', 1],
          ])
        );
      }
      ids.push(row);
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        b.tri(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1]);
        b.tri(ids[j][i], ids[j + 1][i + 1], ids[j + 1][i]);
      }
  }
  return b.build();
}

function keeperExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  const { x, y, z } = READER_EYE;
  glasses(
    b,
    new THREE.Vector3(0, y - 0.15, z + 0.13),
    x - 0.02,
    0.115,
    0.02,
    -0.25,
    new THREE.Vector3(0.44, y - 0.02, 0.5)
  );

  // Chain from the belt to the book.
  const from = new THREE.Vector3(0, 1.8, 0.72);
  const to = V(bookPoint(1, 0, -1.02, -0.05));
  for (let i = 0; i < 5; i++) {
    const t = (i + 0.5) / 5;
    const p = from.clone().lerp(to, t);
    p.y -= 0.16 * Math.sin(Math.PI * t);
    const along = new THREE.Vector3(0, -0.8 * Math.cos(Math.PI * t), 1).normalize();
    const out = i % 2 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, along.z, -along.y);
    b.tube(
      ringLine(p, along, out, 0.06, 8),
      () => 0.019,
      i % 2 ? BRASS : BRASS_DARK,
      () => [
        ['spine', 1 - t + 1e-3],
        ['book', t + 1e-3],
      ]
    );
  }

  // Embroidery: runes down the front band and round the hem.
  const up = new THREE.Vector3(0, 1, 0);
  const gold = new THREE.Color(1, 0.86, 0.55);
  for (let i = 0; i < 3; i++) {
    const h = 1.42 - i * 0.36;
    plate(
      b,
      new THREE.Vector3(0, h, 0.84 + i * 0.13),
      new THREE.Vector3(0, 0.3, 1),
      up,
      0.13,
      runeCell(i + 4),
      [['gownF', 1]],
      gold
    );
  }

  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.46 : 1;
    if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const solid = new THREE.ExtrudeGeometry(star, {
    depth: 0.24,
    bevelEnabled: true,
    bevelSize: 0.12,
    bevelThickness: 0.12,
    bevelSegments: 1,
  });
  solid.translate(0, 0, -0.12);
  const place = new THREE.Matrix4().compose(
    V(READER_STAR),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0.15, 0.2)),
    new THREE.Vector3(0.16, 0.16, 0.16)
  );
  const ink = new THREE.Color(0x1b1634);
  for (const [grow, color] of [
    [1, BRASS],
    [1.18, ink],
  ] as const) {
    const g = solid
      .clone()
      .applyMatrix4(new THREE.Matrix4().makeScale(grow, grow, grow))
      .applyMatrix4(place);
    const p = g.attributes.position;
    const nn = g.attributes.normal;
    const at = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i + 2 < p.count; i += 3) {
      const ids = [0, 1, 2].map((k) => {
        at.fromBufferAttribute(p, i + k);
        // The dark copy lies behind the brass one and shows as its outline.
        if (color === ink) at.addScaledVector(new THREE.Vector3(0.1, 0.6, 0.8), -0.06);
        n.fromBufferAttribute(nn, i + k);
        return b.vertex(at.clone(), n.clone(), -1, 0, color, [['hood2', 1]]);
      });
      b.tri(ids[0], ids[1], ids[2]);
    }
    g.dispose();
  }
  solid.dispose();

  const mist = new THREE.CylinderGeometry(0.9, 1.75, 1.1, 28, 6, true);
  mist.translate(0, 0.5, -0.05);
  return [
    { kind: 'skinned', role: 'static', geo: b.build(), mat: createCardMaterial({ map: createRuneAtlas() }) },
    { kind: 'skinned', role: 'static', geo: pageGeometry(asset), mat: createPageMaterial() },
    { kind: 'skinned', role: 'static', geo: lidGeometry(asset), mat: createLidMaterial() },
    {
      kind: 'boneMesh',
      role: 'bookGlow',
      bone: 'book',
      bindPos: [BOOK.center[0], BOOK.center[1] + 0.35, BOOK.center[2]],
      geo: new THREE.PlaneGeometry(2, 2),
      mat: createHaloMaterial(0x9ff5e4, 0.3, false),
      baseScale: 1.35,
    },
    {
      kind: 'boneMesh',
      role: 'mist',
      bone: 'root',
      bindPos: [0, 0, 0],
      geo: mist,
      mat: createMistMaterial(0x86c8d8, 0x0c0c2a),
    },
  ];
}

/** Quill, runes, ribbon, pages: everything on the archive's creatures that is not sculpted or folded. */
export function buildArchiveExtras(asset: CreatureAsset): ExtraDef[] {
  switch (asset.id) {
    case 'quillcoil':
      return serpentExtras(asset);
    case 'glyphstone':
      return golemExtras(asset);
    case 'foldwing':
      return craneExtras(asset);
    case 'reader':
      return keeperExtras(asset);
    default:
      return [];
  }
}
