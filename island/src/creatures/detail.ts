import * as THREE from 'three';
import type { CreatureId } from '../core/contracts.ts';
import type { CreatureAsset } from './format.ts';
import type { EyePalette } from './material.ts';
import type { Vec3 } from './sdf.ts';

/** Written by scripts/sculpt/kit.py beside the mesh and the painted skin. */
export interface DetailMeta {
  id: CreatureId;
  vertexCount: number;
  indexCount: number;
  /** Left eye, then right: a sheet of points on the face, row by row from the bottom. */
  eyes: { centre: Vec3; w: number; h: number; points: number[] }[];
  look?: EyeLook;
  flame?: { at: Vec3; vertexCount: number; indexCount: number };
}

/** How the eyes are drawn. One unit is half the sheet's width, x runs outwards, y up. */
export interface EyeLook {
  /** The sheet's width over its height. */
  aspect: number;
  /** Corners and extremes of the opening. */
  inner: [number, number];
  top: [number, number];
  outer: [number, number];
  bottom: [number, number];
  /** 0: pointed corners, 1: round. */
  round: number;
  white: string;
  iris: { at: [number, number]; r: [number, number]; dark: string; mid: string; light: string };
  pupil: { r: [number, number]; color: string };
  /** The big highlight's place from the iris centre, and its size. */
  shine: [number, number, number];
  ink: string;
  /** Thickness of the upper lid line. */
  lid: number;
  /** How far the lid line sweeps past the outer corner. */
  flick: [number, number];
  lashes?: number;
}

export interface DetailedModel {
  /** The thinned version the game plays with, as opposed to the one for close-ups. */
  light: boolean;
  meta: DetailMeta;
  geometry: THREE.BufferGeometry;
  skin: THREE.Texture;
  flame?: THREE.BufferGeometry;
}

export function decodeDetail(buf: ArrayBuffer, meta: DetailMeta): Pick<DetailedModel, 'geometry' | 'flame'> {
  const v = meta.vertexCount;
  let off = 0;
  const take = (bytes: number): number => {
    const at = off;
    off += Math.ceil(bytes / 4) * 4;
    return at;
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, take(v * 12), v * 3), 3));
  const nrm = Float32Array.from(new Int16Array(buf, take(v * 6), v * 3), (n) => n / 32767);
  geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const uv = Float32Array.from(new Uint16Array(buf, take(v * 4), v * 2), (n, i) => (i % 2 ? 1 - n / 65535 : n / 65535));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const joints = Uint16Array.from(new Uint8Array(buf, take(v * 4), v * 4));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
  const weights = Float32Array.from(new Uint8Array(buf, take(v * 4), v * 4), (n) => n / 255);
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, take(meta.indexCount * 4), meta.indexCount), 1));
  if (!meta.flame) return { geometry };

  const { vertexCount: fv, indexCount: fi } = meta.flame;
  const flame = new THREE.BufferGeometry();
  flame.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, take(fv * 12), fv * 3), 3));
  flame.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(buf, take(fv * 12), fv * 3), 3));
  flame.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, take(fi * 4), fi), 1));
  return { geometry, flame };
}

export async function loadDetail(id: CreatureId, url: (file: string) => string, light = false): Promise<DetailedModel> {
  const folder = light ? 'game' : 'detailed';
  const get = async (ext: string): Promise<Response> => {
    const res = await fetch(url(`${folder}/${id}.${ext}`));
    if (!res.ok) throw new Error(`Failed to load the ${folder} model of ${id}`);
    return res;
  };
  const [meta, buf, image] = await Promise.all([
    get('json').then((r) => r.json() as Promise<DetailMeta>),
    get('bin').then((r) => r.arrayBuffer()),
    // The glow lives in alpha, so the colour must not be multiplied by it.
    get('webp')
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
  ]);
  const skin = new THREE.Texture(image);
  skin.flipY = false;
  skin.colorSpace = THREE.SRGBColorSpace;
  skin.anisotropy = light ? 4 : 8;
  skin.needsUpdate = true;
  return { light, meta, skin, ...decodeDetail(buf, meta) };
}

/** The sheets the eyes are drawn on. The texture holds the left eye in its left half. */
export function buildDrawnEyes(meta: DetailMeta, asset: CreatureAsset): THREE.BufferGeometry {
  const head = asset.bones.findIndex((b) => b.name === 'head');
  const pos: number[] = [];
  const uv: number[] = [];
  const centre: number[] = [];
  const index: number[] = [];
  meta.eyes.forEach((eye, side) => {
    const first = pos.length / 3;
    pos.push(...eye.points);
    for (let r = 0; r < eye.h; r++) {
      for (let c = 0; c < eye.w; c++) {
        uv.push((side + c / (eye.w - 1)) / 2, r / (eye.h - 1));
        centre.push(...eye.centre);
        if (r === eye.h - 1 || c === eye.w - 1) continue;
        const a = first + r * eye.w + c;
        index.push(a, a + 1, a + eye.w, a + 1, a + eye.w + 1, a + eye.w);
      }
    }
  });
  const n = pos.length / 3;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aEye', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  geo.setAttribute('aEyeC', new THREE.Float32BufferAttribute(centre, 3));
  const joints = new Uint16Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    joints[i * 4] = head;
    weights[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geo.setIndex(index);
  return geo;
}

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/** Eyes as the look describes them, both on one sheet with the left eye in the left half. */
export function drawLook(look: EyeLook, size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const { inner, top, outer, bottom, round, iris, pupil, shine, lid, flick } = look;
  // A quarter of the opening, from a corner to an extreme.
  const quarter = (from: number[], to: number[], fromCorner: boolean): number[] => {
    const [corner, extreme] = fromCorner ? [from, to] : [to, from];
    const dx = extreme[0] - corner[0];
    const dy = extreme[1] - corner[1];
    const a = [corner[0] + dx * 0.3 * (1 - round), corner[1] + dy * (0.55 * round + 0.45 * (1 - round))];
    const b = [extreme[0] - dx * 0.55, extreme[1]];
    return fromCorner ? [...a, ...b, ...to] : [...b, ...a, ...to];
  };
  type Six = [number, number, number, number, number, number];
  const lift = (six: number[], y: number, yEnd = y): Six =>
    [six[0], six[1] + y, six[2], six[3] + y, six[4], six[5] + yEnd] as Six;

  for (const side of [0, 1]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(side * size, 0, size, size);
    ctx.clip();
    ctx.translate((side + 0.5) * size, size / 2);
    const flip = side ? -1 : 1;
    ctx.scale((size / 2) * flip, (size / 2) * -look.aspect);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    ctx.fillStyle = look.ink;
    for (let i = 0; i < (look.lashes ?? 0); i++) {
      const y = outer[1] + (top[1] - outer[1]) * (0.12 + 0.3 * i);
      const x = outer[0] - (outer[0] - top[0]) * (0.02 + 0.11 * i * (1 + i * 0.4));
      ctx.beginPath();
      ctx.moveTo(x - 0.2, y + 0.14);
      ctx.lineTo(x + 0.19 - i * 0.03, y + 0.1 + i * 0.07);
      ctx.lineTo(x - 0.2, y - 0.08);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(inner[0], inner[1]);
    ctx.bezierCurveTo(...(quarter(inner, top, true) as Six));
    ctx.bezierCurveTo(...(quarter(top, outer, false) as Six));
    ctx.bezierCurveTo(...(quarter(outer, bottom, true) as Six));
    ctx.bezierCurveTo(...(quarter(bottom, inner, false) as Six));
    ctx.closePath();
    ctx.strokeStyle = look.ink;
    ctx.lineWidth = 0.075;
    ctx.stroke();
    ctx.fillStyle = look.white;
    ctx.fill();
    ctx.save();
    ctx.clip();

    const [ix, iy] = iris.at;
    const [rx, ry] = iris.r;
    const oval = (x: number, y: number, a: number, b: number, fill: string | CanvasGradient): void => {
      ctx.beginPath();
      ctx.ellipse(x, y, a, b, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const grad = ctx.createLinearGradient(0, iy + ry, 0, iy - ry);
    grad.addColorStop(0.08, iris.dark);
    grad.addColorStop(0.5, iris.mid);
    grad.addColorStop(0.92, iris.light);
    oval(ix, iy, rx, ry, iris.dark);
    oval(ix, iy - ry * 0.02, rx * 0.9, ry * 0.92, grad);
    oval(ix, iy + ry * 0.06, pupil.r[0], pupil.r[1], pupil.color);
    // light pooling low in the iris
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(ix, iy - ry * 0.12, rx * 0.66, ry * 0.68, 0, Math.PI * 1.15, Math.PI * 1.85);
    ctx.lineWidth = rx * 0.16;
    ctx.strokeStyle = iris.light;
    ctx.stroke();
    ctx.restore();
    // the lid's shadow
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.moveTo(inner[0], inner[1]);
    ctx.bezierCurveTo(...lift(quarter(inner, top, true), -0.06));
    ctx.bezierCurveTo(...lift(quarter(top, outer, false), -0.06, 0));
    ctx.lineTo(1, 1.5);
    ctx.lineTo(-1, 1.5);
    ctx.fillStyle = look.ink;
    ctx.fill();
    ctx.restore();
    // Highlights fall on the same side of both eyes.
    const [sx, sy, sr] = shine;
    oval(ix + sx * flip, iy + sy, sr, sr * 1.12, '#ffffff');
    oval(ix - sx * flip * 0.95, iy - sy * 1.05, sr * 0.42, sr * 0.42, '#ffffff');
    ctx.restore();

    // upper lid: thin at the inner corner, sweeping past the outer one
    const tip: [number, number] = [outer[0] + flick[0], outer[1] + flick[1]];
    ctx.beginPath();
    ctx.moveTo(inner[0] - 0.03, inner[1] - 0.02);
    ctx.bezierCurveTo(...(quarter(inner, top, true) as Six));
    ctx.bezierCurveTo(...(quarter(top, outer, false) as Six));
    ctx.lineTo(tip[0], tip[1]);
    const back = quarter(top, outer, false);
    ctx.bezierCurveTo(back[2], back[3] + lid * 1.1, back[0], back[1] + lid, top[0], top[1] + lid);
    const first = quarter(inner, top, true);
    ctx.bezierCurveTo(
      first[2],
      first[3] + lid * 0.95,
      first[0] - lid * 0.35,
      first[1] + lid * 0.4,
      inner[0] - 0.03,
      inner[1] - 0.02
    );
    ctx.closePath();
    ctx.fillStyle = look.ink;
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Narrow eyes under a heavy lid. Units: the sheet is 2 wide and about 1.6 high, x runs outwards. */
export function drawEyes(palette: EyePalette, size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  for (const side of [0, 1]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(side * size, 0, size, size);
    ctx.clip();
    ctx.translate((side + 0.5) * size, size / 2);
    ctx.scale((size / 2) * (side ? -1 : 1), (size / 2) * -1.27);
    ctx.rotate(0.1);

    const almond = (): void => {
      ctx.beginPath();
      ctx.moveTo(-0.74, -0.2);
      ctx.bezierCurveTo(-0.45, 0.16, 0.25, 0.44, 0.76, 0.3);
      ctx.bezierCurveTo(0.72, -0.12, 0.35, -0.44, -0.1, -0.42);
      ctx.bezierCurveTo(-0.4, -0.41, -0.6, -0.32, -0.74, -0.2);
      ctx.closePath();
    };
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = css(palette.rim);
    ctx.lineWidth = 0.09;
    almond();
    ctx.stroke();
    ctx.fillStyle = '#fbf3e6';
    ctx.fill();
    ctx.save();
    ctx.clip();
    const iris = ctx.createLinearGradient(0, 0.35, 0, -0.42);
    iris.addColorStop(0, css(palette.irisDark));
    iris.addColorStop(0.45, css(palette.irisMid));
    iris.addColorStop(1, css(palette.irisLight));
    ctx.beginPath();
    ctx.ellipse(0.02, -0.02, 0.4, 0.44, 0, 0, Math.PI * 2);
    ctx.fillStyle = iris;
    ctx.fill();
    ctx.lineWidth = 0.045;
    ctx.strokeStyle = css(palette.irisDark);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0.02, 0.0, 0.165, 0.22, 0, 0, Math.PI * 2);
    ctx.fillStyle = css(palette.pupil);
    ctx.fill();
    ctx.fillStyle = css(palette.highlight);
    ctx.beginPath();
    ctx.ellipse(0.06 + (side ? 0.13 : -0.13), 0.09, 0.085, 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0.06 + (side ? -0.16 : 0.16), -0.22, 0.04, 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // the lid: a tapering stroke that sweeps past the outer corner
    ctx.beginPath();
    ctx.moveTo(-0.84, -0.3);
    ctx.bezierCurveTo(-0.5, 0.12, 0.2, 0.36, 0.74, 0.27);
    ctx.lineTo(0.95, 0.5);
    ctx.bezierCurveTo(0.35, 0.68, -0.4, 0.4, -0.84, -0.3);
    ctx.closePath();
    ctx.fillStyle = css(palette.rim);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
