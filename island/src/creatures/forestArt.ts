import * as THREE from 'three';
import type { EyePalette } from './profiles.ts';

export type Draw = (ctx: CanvasRenderingContext2D) => void;

export const css = (hex: number): string => '#' + hex.toString(16).padStart(6, '0');

export function paint(size: number, draw: Draw): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  draw(ctx);
  return ctx.getImageData(0, 0, size, size).data;
}

const INK = [0x1b, 0x16, 0x34];

/** Colour from one drawing, light from a second: alpha 0 is cut away, 0.7 glows, 1 is lit. */
export function atlas(size: number, colour: Draw, light: Draw | null): THREE.DataTexture {
  const a = paint(size, colour);
  const b = light ? paint(size, light) : null;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const o = ((size - 1 - y) * size + x) * 4;
      const cover = a[i + 3] / 255;
      for (let k = 0; k < 3; k++) out[o + k] = a[i + k] * cover + INK[k] * (1 - cover);
      out[o + 3] = b ? a[i + 3] * (1 - (b[i + 3] / 255) * 0.3) : a[i + 3];
    }
  }
  const tex = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Cells of the plant atlas, as [u0, v0, u1, v1] with v upwards. */
export const PLANT_CELLS = {
  leaf: [0, 0.5, 0.5, 1],
  lobed: [0.5, 0.5, 1, 1],
  moonflower: [0, 0, 0.5, 0.5],
  blossom: [0.5, 0, 1, 0.5],
} as const;

function leafOutline(ctx: CanvasRenderingContext2D, notches: number): void {
  // Drawn in a 256 cell: stem at the bottom, tip at the top.
  ctx.beginPath();
  ctx.moveTo(128, 246);
  const side = (s: number, up: boolean): void => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= notches * 2; i++) {
      const t = i / (notches * 2);
      const width = 92 * Math.sin(Math.PI * Math.pow(t, 0.72)) ** 0.8 * (1 - 0.12 * t);
      const dent = i % 2 === 0 ? 0.78 : 1.06;
      pts.push([128 + s * Math.max(0, width) * (i === 0 || i === notches * 2 ? 0 : dent), 246 - t * 236]);
    }
    if (!up) pts.reverse();
    for (const [x, y] of pts) ctx.lineTo(x, y);
  };
  side(-1, true);
  side(1, false);
  ctx.closePath();
}

function drawLeaf(ctx: CanvasRenderingContext2D, notches: number): void {
  leafOutline(ctx, notches);
  const g = ctx.createLinearGradient(0, 246, 0, 10);
  g.addColorStop(0, '#8f8b8b');
  g.addColorStop(0.45, '#d8d4d2');
  g.addColorStop(1, '#ffffff');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(30,14,40,0.2)';
  ctx.fillRect(128, 0, 128, 256);
  ctx.strokeStyle = 'rgba(40,16,40,0.55)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(128, 246);
  ctx.lineTo(128, 34);
  ctx.stroke();
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const y = 200 - i * 42;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.quadraticCurveTo(128 + s * 30, y - 14, 128 + s * 66, y - 44);
      ctx.stroke();
    }
  }
  ctx.restore();
  leafOutline(ctx, notches);
  ctx.strokeStyle = css(0x1b1634);
  ctx.lineWidth = 13;
  ctx.stroke();
}

function drawFlower(ctx: CanvasRenderingContext2D, petals: number, body: string, inner: string, heart: string): void {
  ctx.translate(128, 128);
  for (const pass of [0, 1]) {
    for (let i = 0; i < petals; i++) {
      ctx.save();
      ctx.rotate((i / petals) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-62, -40, -56, -112, -8, -112);
      ctx.lineTo(0, -102);
      ctx.lineTo(8, -112);
      ctx.bezierCurveTo(56, -112, 62, -40, 0, 0);
      if (pass === 0) {
        ctx.strokeStyle = css(0x1b1634);
        ctx.lineWidth = 16;
        ctx.stroke();
      } else {
        const g = ctx.createRadialGradient(0, 0, 14, 0, 0, 112);
        g.addColorStop(0, inner);
        g.addColorStop(0.55, body);
        g.addColorStop(1, body);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(70,40,90,0.35)';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.fillStyle = heart;
  ctx.fill();
}

const cell = (ctx: CanvasRenderingContext2D, x: number, y: number, draw: () => void): void => {
  ctx.save();
  ctx.translate(x, y);
  draw();
  ctx.restore();
};

export function createPlantAtlas(): THREE.DataTexture {
  return atlas(
    512,
    (ctx) => {
      cell(ctx, 0, 0, () => drawLeaf(ctx, 2));
      cell(ctx, 256, 0, () => drawLeaf(ctx, 4));
      cell(ctx, 0, 256, () => drawFlower(ctx, 6, '#ffffff', '#dfe6ff', '#ffd46a'));
      cell(ctx, 256, 256, () => drawFlower(ctx, 5, '#ff9fbe', '#ffd6e2', '#ffd24a'));
    },
    null
  );
}

/** Cells of the moth's atlas, as [u0, v0, u1, v1] with v upwards; the body is on the left of each. */
export const MOTH_CELLS = {
  upper: [0, 0.5, 0.5, 1],
  lower: [0.5, 0.5, 1, 1],
  plume: [0, 0, 0.5, 0.5],
} as const;

function upperWing(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(22, 372);
  ctx.bezierCurveTo(90, 250, 220, 90, 372, 34);
  ctx.bezierCurveTo(430, 14, 486, 30, 490, 84);
  ctx.quadraticCurveTo(500, 128, 474, 168);
  ctx.quadraticCurveTo(492, 214, 456, 252);
  ctx.quadraticCurveTo(466, 302, 420, 330);
  ctx.quadraticCurveTo(418, 380, 364, 392);
  ctx.quadraticCurveTo(340, 430, 288, 420);
  ctx.bezierCurveTo(200, 432, 90, 430, 22, 372);
  ctx.closePath();
}

function lowerWing(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(24, 92);
  ctx.bezierCurveTo(140, 30, 300, 26, 420, 70);
  ctx.quadraticCurveTo(484, 100, 470, 162);
  ctx.quadraticCurveTo(492, 214, 450, 254);
  ctx.quadraticCurveTo(456, 308, 404, 330);
  ctx.quadraticCurveTo(392, 384, 334, 384);
  ctx.quadraticCurveTo(300, 426, 248, 402);
  ctx.quadraticCurveTo(200, 424, 168, 372);
  ctx.bezierCurveTo(110, 300, 50, 190, 24, 92);
  ctx.closePath();
}

function crescent(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0.32 * Math.PI, 1.68 * Math.PI);
  ctx.quadraticCurveTo(-r * 0.62, 0, r * Math.cos(0.32 * Math.PI), r * Math.sin(0.32 * Math.PI));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const q = i % 2 === 0 ? r : r * 0.34;
    ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  ctx.closePath();
  ctx.fill();
}

const UPPER_MARKS: Draw = (ctx) => {
  ctx.fillStyle = '#ffedb8';
  crescent(ctx, 318, 200, 70, 0.35);
  for (const [x, y, r] of [
    [408, 92, 22],
    [230, 300, 19],
    [420, 236, 15],
    [262, 158, 12],
    [352, 326, 14],
    [150, 336, 10],
  ] as const)
    sparkle(ctx, x, y, r);
};

const LOWER_MARKS: Draw = (ctx) => {
  ctx.fillStyle = '#ffedb8';
  crescent(ctx, 292, 190, 54, 0.6);
  for (const [x, y, r] of [
    [398, 142, 17],
    [380, 262, 15],
    [236, 306, 15],
    [170, 160, 12],
  ] as const)
    sparkle(ctx, x, y, r);
};

function drawWing(
  ctx: CanvasRenderingContext2D,
  shape: Draw,
  marks: Draw,
  veins: [number, number, number, number, number, number][],
  root: [number, number],
  near: number,
  far: number
): void {
  ctx.save();
  shape(ctx);
  ctx.clip();
  const g = ctx.createRadialGradient(root[0], root[1], 30, root[0], root[1], 520);
  g.addColorStop(0, css(near));
  g.addColorStop(1, css(far));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  // Pale scalloped edge, kept off the leading edge near the body.
  shape(ctx);
  ctx.strokeStyle = '#cbbdf2';
  ctx.lineWidth = 74;
  ctx.stroke();
  shape(ctx);
  ctx.strokeStyle = '#eee9ff';
  ctx.lineWidth = 40;
  ctx.stroke();
  const b = ctx.createRadialGradient(root[0], root[1], 150, root[0], root[1], 300);
  b.addColorStop(0, css(near));
  b.addColorStop(1, css(near) + '00');
  ctx.fillStyle = b;
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(16,18,66,0.65)';
  ctx.lineWidth = 7;
  for (const v of veins) {
    ctx.beginPath();
    ctx.moveTo(root[0], root[1]);
    ctx.bezierCurveTo(v[0], v[1], v[2], v[3], v[4], v[5]);
    ctx.stroke();
  }
  ctx.restore();
  marks(ctx);
  shape(ctx);
  ctx.strokeStyle = css(0x1b1634);
  ctx.lineWidth = 15;
  ctx.stroke();
}

function plume(ctx: CanvasRenderingContext2D): void {
  // A feather: stem at the left, tip at the right.
  ctx.beginPath();
  ctx.moveTo(14, 256);
  const teeth = 7;
  for (const s of [-1, 1]) {
    for (let i = 0; i <= teeth; i++) {
      const t = s < 0 ? i / teeth : 1 - i / teeth;
      const w = 118 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.9)), 0.75);
      const x = 70 + t * 410;
      if (s < 0) {
        ctx.lineTo(x, 256 - w);
        if (i < teeth) ctx.lineTo(x + 34, 256 - w * 0.66);
      } else {
        ctx.lineTo(x, 256 + w);
        if (i < teeth) ctx.lineTo(x - 22, 256 + w * 0.66);
      }
    }
    if (s < 0) ctx.lineTo(500, 256);
  }
  ctx.closePath();
}

export function createMothAtlas(): THREE.DataTexture {
  return atlas(
    1024,
    (ctx) => {
      cell(ctx, 0, 0, () =>
        drawWing(
          ctx,
          upperWing,
          UPPER_MARKS,
          [
            [120, 250, 260, 130, 440, 70],
            [150, 300, 300, 240, 470, 190],
            [150, 360, 280, 330, 430, 310],
            [130, 390, 220, 400, 330, 400],
          ],
          [22, 372],
          0x36449a,
          0x1a2364
        )
      );
      cell(ctx, 512, 0, () =>
        drawWing(
          ctx,
          lowerWing,
          LOWER_MARKS,
          [
            [140, 90, 300, 90, 450, 130],
            [120, 150, 260, 230, 420, 300],
            [80, 180, 160, 290, 270, 390],
          ],
          [24, 92],
          0x4c4098,
          0x281f6a
        )
      );
      cell(ctx, 0, 512, () => {
        plume(ctx);
        const g = ctx.createLinearGradient(0, 0, 512, 0);
        g.addColorStop(0, '#a99be0');
        g.addColorStop(0.35, '#e9dff2');
        g.addColorStop(1, '#fff6e2');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = 'rgba(120,96,160,0.55)';
        ctx.lineWidth = 9;
        for (let i = 0; i < 9; i++) {
          const x = 60 + i * 48;
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(x, 256);
            ctx.lineTo(x + 62, 256 + s * 110);
            ctx.stroke();
          }
        }
        ctx.lineWidth = 15;
        ctx.beginPath();
        ctx.moveTo(10, 256);
        ctx.lineTo(480, 256);
        ctx.stroke();
        ctx.restore();
        plume(ctx);
        ctx.strokeStyle = css(0x1b1634);
        ctx.lineWidth = 16;
        ctx.stroke();
      });
    },
    (ctx) => {
      cell(ctx, 0, 0, () => UPPER_MARKS(ctx));
      cell(ctx, 512, 0, () => LOWER_MARKS(ctx));
    }
  );
}

export type EyeLook = 'slit' | 'sparkle' | 'wolf' | 'ember' | 'coal' | 'bead';

/** Eye textures for the forest cast; same layout as the round eye: the dome shows the whole square. */
export function createForestEye(p: EyePalette, look: EyeLook): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const oval = (x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, turn = 0): void => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ctx.fillStyle = css(p.rim);
  ctx.fillRect(0, 0, 256, 256);
  oval(128, 134, 110, 114, css(p.sclera));
  const iris = ctx.createLinearGradient(0, 36, 0, 236);
  iris.addColorStop(0, css(p.irisDark));
  iris.addColorStop(0.5, css(p.irisMid));
  iris.addColorStop(1, css(p.irisLight));
  if (look === 'sparkle') {
    oval(128, 134, 104, 110, iris);
    oval(128, 116, 78, 80, css(p.pupil));
    ctx.globalAlpha = 0.85;
    oval(128, 196, 54, 24, css(p.irisLight));
    ctx.globalAlpha = 1;
  } else {
    oval(128, 136, 94, 104, iris);
    ctx.lineWidth = 12;
    ctx.strokeStyle = css(p.irisDark);
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    oval(128, 190, 56, 30, css(p.irisLight));
    ctx.globalAlpha = 1;
    if (look === 'coal') oval(128, 142, 48, 52, css(p.pupil));
    else if (look === 'bead') oval(128, 134, 104, 110, css(p.pupil));
    else if (look === 'slit') oval(128, 134, 23, 74, css(p.pupil));
    else if (look === 'wolf') oval(128, 130, 40, 46, css(p.pupil));
    else {
      ctx.globalAlpha = 0.8;
      oval(128, 138, 46, 58, css(p.irisLight));
      ctx.globalAlpha = 1;
    }
  }
  ctx.fillStyle = css(p.highlight);
  if (look === 'sparkle') {
    oval(90, 88, 32, 36, css(p.highlight), -0.3);
    ctx.fillStyle = css(p.highlight);
    sparkle(ctx, 172, 112, 25);
    sparkle(ctx, 146, 196, 15);
    oval(84, 160, 10, 11, css(p.highlight));
  } else if (look === 'bead') {
    oval(92, 88, 34, 38, css(p.highlight), -0.3);
    oval(168, 182, 14, 14, css(p.irisLight));
  } else if (look !== 'ember' && look !== 'coal') {
    oval(88, 88, 27, 32, css(p.highlight), -0.3);
    ctx.globalAlpha = 0.9;
    oval(170, 176, 13, 13, css(p.highlight));
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  ctx.ellipse(128, 134, 112, 116, 0, Math.PI * 1.0, Math.PI * 2.0);
  ctx.lineWidth = 26;
  ctx.strokeStyle = css(p.rim);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The Moonthief's mask, drawn on a square of MASK_SIZE: old birch bark with openings for the eyes. */
export function createMaskAtlas(): THREE.DataTexture {
  const unit = 512 / 1.2;
  const shape = (ctx: CanvasRenderingContext2D): void => {
    ctx.beginPath();
    ctx.moveTo(0, -0.555);
    ctx.bezierCurveTo(0.27, -0.555, 0.42, -0.36, 0.415, -0.12);
    ctx.bezierCurveTo(0.41, 0.14, 0.27, 0.34, 0.15, 0.49);
    ctx.bezierCurveTo(0.09, 0.565, -0.09, 0.565, -0.15, 0.49);
    ctx.bezierCurveTo(-0.27, 0.34, -0.41, 0.14, -0.415, -0.12);
    ctx.bezierCurveTo(-0.42, -0.36, -0.27, -0.555, 0, -0.555);
    ctx.closePath();
  };
  const almond = (ctx: CanvasRenderingContext2D, s: number, rx: number, ry: number): void => {
    ctx.save();
    ctx.translate(0.182 * s, 0.0);
    ctx.rotate(0.2 * s);
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.bezierCurveTo(-rx * 0.5, -ry * 1.35, rx * 0.5, -ry * 1.35, rx, 0);
    ctx.bezierCurveTo(rx * 0.5, ry * 1.25, -rx * 0.5, ry * 1.25, -rx, 0);
    ctx.closePath();
    ctx.restore();
  };
  return atlas(
    512,
    (ctx) => {
      ctx.translate(256, 256);
      ctx.scale(unit, unit);
      shape(ctx);
      const g = ctx.createLinearGradient(0, -0.55, 0, 0.55);
      g.addColorStop(0, '#d9c7a4');
      g.addColorStop(0.45, '#eadcbe');
      g.addColorStop(1, '#c4ab88');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.save();
      ctx.clip();
      // Darker towards the rim, like a bowl turned from one piece.
      const rim = ctx.createRadialGradient(0, -0.05, 0.2, 0, 0, 0.56);
      rim.addColorStop(0, 'rgba(120,84,62,0)');
      rim.addColorStop(1, 'rgba(110,70,60,0.55)');
      ctx.fillStyle = rim;
      ctx.fillRect(-0.6, -0.6, 1.2, 1.2);
      // Birch marks.
      ctx.strokeStyle = 'rgba(66,46,46,0.82)';
      for (const [x, y, w, t] of [
        [-0.27, -0.33, 0.075, 0.016],
        [-0.2, -0.4, 0.05, 0.01],
        [0.25, -0.36, 0.08, 0.015],
        [0.31, -0.29, 0.045, 0.01],
        [-0.34, -0.2, 0.04, 0.012],
        [0.29, 0.16, 0.055, 0.013],
        [-0.25, 0.2, 0.06, 0.014],
        [-0.2, 0.26, 0.035, 0.009],
        [0.17, 0.34, 0.05, 0.012],
        [-0.12, 0.45, 0.045, 0.011],
        [0.35, -0.12, 0.03, 0.01],
      ]) {
        ctx.lineWidth = t;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.quadraticCurveTo(x, y + 0.012, x + w, y - 0.004);
        ctx.stroke();
      }
      // Rust-red paint: a crescent on the brow and a long tear under each eye.
      const red = '#a8432c';
      ctx.fillStyle = red;
      ctx.beginPath();
      ctx.arc(0, -0.31, 0.092, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.arc(0, -0.352, 0.085, 0.8 * Math.PI, 0.2 * Math.PI, true);
      ctx.closePath();
      ctx.fill();
      for (const s of [1, -1]) {
        ctx.beginPath();
        ctx.moveTo(s * 0.148, 0.085);
        ctx.quadraticCurveTo(s * 0.21, 0.13, s * 0.185, 0.36);
        ctx.quadraticCurveTo(s * 0.158, 0.2, s * 0.148, 0.085);
        ctx.fill();
        // Shadow in the hollow around the eye, and the fold of the lid.
        almond(ctx, s, 0.158, 0.105);
        ctx.fillStyle = 'rgba(74,44,46,0.62)';
        ctx.fill();
        almond(ctx, s, 0.134, 0.08);
        ctx.fillStyle = '#23161f';
        ctx.fill();
        // Sides of the nose.
        ctx.strokeStyle = 'rgba(104,66,54,0.75)';
        ctx.lineWidth = 0.016;
        ctx.beginPath();
        ctx.moveTo(s * 0.05, -0.1);
        ctx.quadraticCurveTo(s * 0.036, 0.08, s * 0.068, 0.23);
        ctx.quadraticCurveTo(s * 0.05, 0.27, s * 0.014, 0.265);
        ctx.stroke();
      }
      // A calm mouth.
      ctx.strokeStyle = '#4c2c2c';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(-0.1, 0.372);
      ctx.quadraticCurveTo(-0.045, 0.392, 0, 0.38);
      ctx.quadraticCurveTo(0.045, 0.392, 0.1, 0.372);
      ctx.stroke();
      ctx.restore();
      shape(ctx);
      ctx.strokeStyle = css(0x1b1634);
      ctx.lineWidth = 0.028;
      ctx.stroke();
      ctx.globalCompositeOperation = 'destination-out';
      for (const s of [1, -1]) {
        almond(ctx, s, 0.118, 0.066);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    },
    null
  );
}
