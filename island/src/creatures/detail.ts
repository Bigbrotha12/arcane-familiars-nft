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
  flame?: { at: Vec3; vertexCount: number; indexCount: number };
}

export interface DetailedModel {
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

export async function loadDetail(id: CreatureId, url: (file: string) => string): Promise<DetailedModel> {
  const get = async (ext: string): Promise<Response> => {
    const res = await fetch(url(`detailed/${id}.${ext}`));
    if (!res.ok) throw new Error(`Failed to load the detailed ${id}`);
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
  skin.anisotropy = 8;
  skin.needsUpdate = true;
  return { meta, skin, ...decodeDetail(buf, meta) };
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

/** Narrow eyes under a heavy lid. Units: the sheet is 2 wide and about 1.6 high, x runs outwards. */
export function drawEyes(palette: EyePalette): THREE.CanvasTexture {
  const size = 512;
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
