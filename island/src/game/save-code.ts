import type { Settings } from '../core/contracts.ts';
import { packSave, unpackSave, type SaveData } from './save.ts';

/** Letters and digits only: chat apps turn other characters into bold, italics or links. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = 62n;
const PREFIX = 'AF1';
const MAX_CODE = 20_000;
const MAX_JSON = 200_000;
const PLAIN = 0;
const DEFLATED = 1;

export const SAVE_HASH = '#save=';

/** FNV-1a: finds a letter that got lost or changed on the way. */
function checksum(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return h >>> 0;
}

function toText(bytes: Uint8Array): string {
  // The leading 1 keeps zeros at the front.
  let n = BigInt('0x1' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
  let out = '';
  for (; n > 0n; n /= BASE) out = DIGITS[Number(n % BASE)] + out;
  return out;
}

function toBytes(text: string): Uint8Array<ArrayBuffer> | null {
  let n = 0n;
  for (const c of text) n = n * BASE + BigInt(DIGITS.indexOf(c));
  const hex = n.toString(16);
  if (hex.length % 2 === 0 || hex[0] !== '1') return null;
  return Uint8Array.from({ length: (hex.length - 1) / 2 }, (_, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16));
}

/** Null when it grows beyond `limit`. Throws on broken data. */
async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  through: CompressionStream | DecompressionStream,
  limit: number
): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The whole progress as text that can be sent anywhere. */
export async function saveCode(data: SaveData): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(packSave(data)));
  const small =
    typeof CompressionStream === 'function' ? await pipe(json, new CompressionStream('deflate'), MAX_JSON) : null;
  const body = small ?? json;
  const bytes = new Uint8Array(5 + body.length);
  bytes[0] = small ? DEFLATED : PLAIN;
  new DataView(bytes.buffer).setUint32(1, checksum(body));
  bytes.set(body, 5);
  return PREFIX + toText(bytes);
}

/** Accepts the code, or the link with the code in it, with any line breaks added on the way. Null when it is not whole. */
export async function readSaveCode(text: string, settings: Settings): Promise<SaveData | null> {
  const hash = text.lastIndexOf(SAVE_HASH);
  const code = (hash >= 0 ? text.slice(hash + SAVE_HASH.length) : text).replace(/\s+/g, '');
  if (code.length > MAX_CODE || !/^AF1[0-9A-Za-z]+$/.test(code)) return null;
  try {
    const bytes = toBytes(code.slice(PREFIX.length));
    if (!bytes || bytes.length < 6) return null;
    const body = bytes.slice(5);
    if (new DataView(bytes.buffer).getUint32(1) !== checksum(body)) return null;
    const json = bytes[0] === DEFLATED ? await pipe(body, new DecompressionStream('deflate'), MAX_JSON) : body;
    return json && unpackSave(JSON.parse(new TextDecoder().decode(json)), settings);
  } catch {
    return null;
  }
}
