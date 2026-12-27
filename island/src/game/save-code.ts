import type { Settings } from '../core/contracts.ts';
import { packBytes, unpackBytes } from './save-pack.ts';
import { packSave, unpackSave, type SaveData } from './save.ts';

/** Letters and digits only: chat apps turn other characters into bold, italics or links. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = 62n;
/** The first codes held packed JSON. */
const OLD_PREFIX = 'AF1';
const PREFIX = 'AF2';
const MAX_CODE = 20_000;
const MAX_JSON = 200_000;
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

/** Unpacks what the first codes held. Null when it is larger than any save; throws on broken data. */
async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const text = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + text.decode();
    out += text.decode(value, { stream: true });
    if (out.length > MAX_JSON) {
      await reader.cancel();
      return null;
    }
  }
}

/** The whole progress as text that can be sent anywhere. */
export function saveCode(data: SaveData): string {
  const body = packBytes(packSave(data));
  const bytes = new Uint8Array(4 + body.length);
  new DataView(bytes.buffer).setUint32(0, checksum(body));
  bytes.set(body, 4);
  return PREFIX + toText(bytes);
}

/** Accepts the code, or the link with the code in it, with any line breaks added on the way. Null when it is not whole. */
export async function readSaveCode(text: string, settings: Settings): Promise<SaveData | null> {
  const hash = text.lastIndexOf(SAVE_HASH);
  const code = (hash >= 0 ? text.slice(hash + SAVE_HASH.length) : text).replace(/\s+/g, '');
  const old = code.startsWith(OLD_PREFIX);
  if (code.length > MAX_CODE || !/^AF[12][0-9A-Za-z]+$/.test(code)) return null;
  try {
    const bytes = toBytes(code.slice(PREFIX.length));
    // The first codes begin with a byte that tells how they were packed.
    const start = old ? 1 : 0;
    if (!bytes || bytes.length < start + 5) return null;
    const body = bytes.slice(start + 4);
    if (new DataView(bytes.buffer).getUint32(start) !== checksum(body)) return null;
    if (!old) return unpackSave(unpackBytes(body), settings);
    const json = bytes[0] === DEFLATED ? await inflate(body) : new TextDecoder().decode(body);
    return json ? unpackSave(JSON.parse(json), settings) : null;
  } catch {
    return null;
  }
}
