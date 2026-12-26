import * as THREE from 'three';
import { FOLD_GRID } from './foldShape.ts';
import type { FoldMesh, Paper } from './foldShape.ts';
import { atlas, paint } from './forestArt.ts';

const INK = '#1b1634';

function cell(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, draw: () => void): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.clip();
  draw();
  ctx.restore();
}

/** Cells as [u0, v0, u1, v1] with v upwards. */
export const SERPENT_CELLS = {
  quill: [0, 0, 0.5, 1],
  fin: [0.5, 0.5, 1, 1],
  letters: [0.5, 0, 1, 0.5],
} as const;

const RUNES: number[][][] = [
  [
    [0.3, 0.1, 0.3, 0.9],
    [0.3, 0.12, 0.72, 0.34, 0.3, 0.52],
  ],
  [
    [0.5, 0.1, 0.5, 0.9],
    [0.5, 0.36, 0.78, 0.14],
    [0.5, 0.36, 0.22, 0.14],
  ],
  [[0.28, 0.9, 0.28, 0.12, 0.72, 0.42, 0.72, 0.9]],
  [
    [0.5, 0.08, 0.8, 0.4, 0.24, 0.9],
    [0.5, 0.08, 0.2, 0.4, 0.76, 0.9],
  ],
  [
    [0.3, 0.1, 0.3, 0.9],
    [0.3, 0.14, 0.72, 0.3],
    [0.3, 0.42, 0.72, 0.58],
  ],
  [[0.68, 0.1, 0.32, 0.42, 0.68, 0.6, 0.32, 0.9]],
  [
    [0.5, 0.12, 0.78, 0.5, 0.5, 0.88, 0.22, 0.5, 0.5, 0.12],
    [0.5, 0.36, 0.5, 0.64],
  ],
  [
    [0.3, 0.1, 0.3, 0.9],
    [0.72, 0.1, 0.72, 0.9],
    [0.3, 0.38, 0.72, 0.62],
  ],
];

function rune(ctx: CanvasRenderingContext2D, k: number, size: number, width: number): void {
  ctx.lineWidth = width;
  for (const line of RUNES[k % RUNES.length]) {
    ctx.beginPath();
    for (let i = 0; i < line.length; i += 2) {
      if (i === 0) ctx.moveTo(line[i] * size, line[i + 1] * size);
      else ctx.lineTo(line[i] * size, line[i + 1] * size);
    }
    ctx.stroke();
  }
}

export function createSerpentAtlas(): THREE.DataTexture {
  // The quill fills a 512 x 1024 cell with its foot at the bottom.
  const vane = (ctx: CanvasRenderingContext2D): void => {
    ctx.beginPath();
    ctx.moveTo(256, 900);
    ctx.bezierCurveTo(60, 860, 30, 560, 70, 400);
    ctx.lineTo(120, 420);
    ctx.lineTo(82, 330);
    ctx.bezierCurveTo(110, 190, 190, 80, 300, 18);
    ctx.bezierCurveTo(400, 130, 470, 300, 462, 450);
    ctx.lineTo(396, 470);
    ctx.lineTo(456, 520);
    ctx.bezierCurveTo(450, 690, 380, 850, 256, 900);
    ctx.closePath();
  };
  const colour = (ctx: CanvasRenderingContext2D): void => {
    vane(ctx);
    const g = ctx.createLinearGradient(0, 900, 60, 20);
    g.addColorStop(0, '#d9fff0');
    g.addColorStop(0.3, '#58d0bc');
    g.addColorStop(0.62, '#1f8f98');
    g.addColorStop(0.8, '#1c3a68');
    g.addColorStop(1, '#141a3c');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(10,30,60,0.22)';
    ctx.beginPath();
    ctx.moveTo(256, 1000);
    ctx.quadraticCurveTo(250, 500, 300, 0);
    ctx.lineTo(520, 0);
    ctx.lineTo(520, 1000);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,40,70,0.5)';
    ctx.lineWidth = 9;
    for (let i = 0; i < 13; i++) {
      const y = 860 - i * 62;
      const x = 256 + 0.00006 * (900 - y) ** 2;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + s * 90, y - 60, x + s * 200, y - 170);
        ctx.stroke();
      }
    }
    ctx.restore();
    vane(ctx);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 20;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(256, 1016);
    ctx.quadraticCurveTo(250, 560, 292, 120);
    ctx.lineWidth = 34;
    ctx.stroke();
    ctx.strokeStyle = '#fff3cf';
    ctx.lineWidth = 15;
    ctx.stroke();

    cell(ctx, 512, 0, 512, () => {
      // Ear fin: root at the left, three rays.
      const web = (): void => {
        ctx.beginPath();
        ctx.moveTo(14, 256);
        ctx.quadraticCurveTo(170, 90, 420, 30);
        ctx.quadraticCurveTo(370, 130, 420, 180);
        ctx.quadraticCurveTo(470, 220, 494, 262);
        ctx.quadraticCurveTo(420, 290, 400, 350);
        ctx.quadraticCurveTo(390, 420, 410, 480);
        ctx.quadraticCurveTo(170, 430, 14, 256);
        ctx.closePath();
      };
      web();
      const f = ctx.createLinearGradient(0, 0, 500, 0);
      f.addColorStop(0, '#176a76');
      f.addColorStop(0.55, '#37b3a8');
      f.addColorStop(1, '#a8f0dc');
      ctx.fillStyle = f;
      ctx.fill();
      ctx.strokeStyle = 'rgba(14,50,80,0.75)';
      ctx.lineWidth = 14;
      for (const [x, y] of [
        [410, 40],
        [480, 262],
        [400, 470],
      ]) {
        ctx.beginPath();
        ctx.moveTo(20, 256);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      web();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 20;
      ctx.stroke();
    });
    ctx.strokeStyle = '#e9dcff';
    for (let k = 0; k < 4; k++)
      cell(ctx, 512 + (k % 2) * 256, 512 + Math.floor(k / 2) * 256, 256, () => rune(ctx, k + 2, 256, 34));
  };
  return atlas(1024, colour, (ctx) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(512, 512, 512, 512);
  });
}

/** Eight runes in a 4 x 2 grid, each as a bright stroke in a hot groove. */
export const runeCell = (k: number): readonly [number, number, number, number] => {
  const x = (k % 4) / 4;
  const y = 1 - Math.floor(k / 4) / 4;
  return [x, y - 0.25, x + 0.25, y];
};

export function createRuneAtlas(): THREE.DataTexture {
  const draw =
    (light: boolean) =>
    (ctx: CanvasRenderingContext2D): void => {
      for (let k = 0; k < 8; k++) {
        cell(ctx, (k % 4) * 256, Math.floor(k / 4) * 256, 256, () => {
          ctx.strokeStyle = light ? '#ffffff' : '#7a2412';
          if (!light) rune(ctx, k, 256, 58);
          ctx.strokeStyle = light ? '#ffffff' : '#ff8a22';
          rune(ctx, k, 256, 40);
          if (!light) {
            ctx.strokeStyle = '#ffe27a';
            rune(ctx, k, 256, 17);
          }
        });
      }
    };
  return atlas(1024, draw(false), draw(true));
}

export function createRibbonAtlas(): THREE.DataTexture {
  return atlas(
    256,
    (ctx) => {
      const band = (): void => {
        ctx.beginPath();
        ctx.moveTo(62, 0);
        ctx.lineTo(194, 0);
        ctx.lineTo(200, 244);
        ctx.lineTo(128, 196);
        ctx.lineTo(56, 244);
        ctx.closePath();
      };
      band();
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, '#1fa5c8');
      g.addColorStop(1, '#5fe6f2');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.fillRect(78, 0, 12, 256);
      ctx.fillRect(166, 0, 12, 256);
      ctx.restore();
      band();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 15;
      ctx.stroke();
    },
    null
  );
}

/** Every facet drawn in its own cell: old paper with lines of writing, darker along the folds. */
export function createPaperSkin(mesh: FoldMesh): THREE.DataTexture {
  const size = 2048;
  const c = size / FOLD_GRID;
  const base: Record<Paper, string> = {
    page: '#f6e6c0',
    plain: '#fbf0d2',
    coral: '#ec5648',
    crown: '#e8473c',
    beak: '#453a52',
    lids: '#fbf0d2',
  };
  const seen = new Set<number>();
  const cells: { cell: number; paper: Paper; outlines: [number, number][][] }[] = [];
  for (const f of mesh.facets) {
    const known = cells.find((x) => x.cell === f.cell && x.paper === f.paper);
    if (known) known.outlines.push(f.uv);
    else if (!seen.has(f.cell)) {
      seen.add(f.cell);
      cells.push({ cell: f.cell, paper: f.paper, outlines: [f.uv] });
    }
  }
  const data = paint(size, (ctx) => {
    ctx.fillStyle = '#f6e6c0';
    ctx.fillRect(0, 0, size, size);
    for (const { cell: k, paper, outlines } of cells) {
      const x0 = (k % FOLD_GRID) * c;
      const y0 = Math.floor(k / FOLD_GRID) * c;
      cell(ctx, x0, y0, c, () => {
        const g = ctx.createLinearGradient(0, 0, c, c);
        g.addColorStop(0, base[paper]);
        g.addColorStop(
          1,
          paper === 'beak' ? '#342a42' : paper === 'coral' || paper === 'crown' ? '#d63f3a' : '#ecd5a4'
        );
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, c, c);
        if (paper === 'page') {
          // Faint words of uneven length.
          ctx.strokeStyle = 'rgba(96,70,84,0.5)';
          ctx.lineWidth = c * 0.021;
          for (let r = 0; r < 9; r++) {
            const y = c * (0.13 + r * 0.095);
            let x = c * (0.12 + ((k * 7 + r * 3) % 4) * 0.012);
            for (let w = 0; x < c * 0.86; w++) {
              const len = c * (0.05 + ((k * 5 + r * 11 + w * 7) % 9) * 0.016);
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(Math.min(x + len, c * 0.88), y);
              ctx.stroke();
              x += len + c * 0.055;
            }
          }
        }
        if (paper === 'crown') {
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fillRect(0, 0, c * 0.4, c);
        }
        if (paper === 'lids') {
          // A sleeping eye on each side of the bow.
          ctx.strokeStyle = '#2a2036';
          ctx.lineWidth = c * 0.026;
          ctx.beginPath();
          ctx.arc(c * 0.6, c * 0.27, c * 0.066, Math.PI * 1.08, Math.PI * 1.92, true);
          ctx.stroke();
          ctx.fillStyle = 'rgba(240,110,96,0.5)';
          ctx.beginPath();
          ctx.ellipse(c * 0.7, c * 0.24, c * 0.045, c * 0.028, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Folds: a soft shadow with a worn light line on it.
        for (const [w, col] of [
          [
            0.1,
            paper === 'page' || paper === 'plain' || paper === 'lids' ? 'rgba(178,120,84,0.28)' : 'rgba(90,14,40,0.28)',
          ],
          [0.036, paper === 'beak' ? 'rgba(20,14,34,0.8)' : 'rgba(120,64,62,0.62)'],
        ] as const) {
          ctx.strokeStyle = col;
          ctx.lineWidth = c * w;
          for (const uv of outlines) {
            ctx.beginPath();
            uv.forEach(([u, v], i) => {
              const px = u * size - x0;
              const py = v * size - y0;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.closePath();
            ctx.stroke();
          }
        }
      });
    }
  });
  const out = new Uint8Array(data.length);
  out.set(data);
  // In a painted skin alpha means glow; paper has none.
  for (let i = 3; i < out.length; i += 4) out[i] = 0;
  const tex = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
