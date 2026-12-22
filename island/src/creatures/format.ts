import type { CreatureId } from '../core/contracts.ts';
import type { Vec3 } from './sdf.ts';

export interface Anchor {
  pos: Vec3;
  normal: Vec3;
}

export interface CreatureAsset {
  id: CreatureId;
  height: number;
  radius: number;
  vertexCount: number;
  indexCount: number;
  indexType: 'u16' | 'u32';
  triangleCount: number;
  bones: { name: string; parent: number; rest: Vec3 }[];
  bounds: { min: Vec3; max: Vec3 };
  anchors: {
    eyes: Anchor[];
    nose: Anchor;
    mouth: Anchor[];
    brows: Anchor[];
  };
  muzzle: Vec3;
}

/** Fixed binary layout: pos f32x3, nrm f32x3, col u8x4, joints u8x4, weights u8x4, indices. */
export function byteLength(vertexCount: number, indexCount: number, indexType: 'u16' | 'u32'): number {
  const ib = indexType === 'u16' ? 2 : 4;
  return vertexCount * (12 + 12 + 4 + 4 + 4) + indexCount * ib;
}

export interface DecodedMesh {
  positions: Float32Array;
  normals: Float32Array;
  colors: Uint8Array;
  joints: Uint8Array;
  weights: Uint8Array;
  indices: Uint16Array | Uint32Array;
}

export function decodeMesh(buf: ArrayBuffer, asset: CreatureAsset): DecodedMesh {
  const v = asset.vertexCount;
  let off = 0;
  const positions = new Float32Array(buf, off, v * 3);
  off += v * 12;
  const normals = new Float32Array(buf, off, v * 3);
  off += v * 12;
  const colors = new Uint8Array(buf, off, v * 4);
  off += v * 4;
  const joints = new Uint8Array(buf, off, v * 4);
  off += v * 4;
  const weights = new Uint8Array(buf, off, v * 4);
  off += v * 4;
  let indices: Uint16Array | Uint32Array;
  if (asset.indexType === 'u16') {
    indices = new Uint16Array(buf, off, asset.indexCount);
  } else {
    // Buffer views for Uint32 need 4-byte alignment; vertex section is a multiple of 4 bytes so it holds.
    indices = new Uint32Array(buf, off, asset.indexCount);
  }
  return { positions, normals, colors, joints, weights, indices };
}
