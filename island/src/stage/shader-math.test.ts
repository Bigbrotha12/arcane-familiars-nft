import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function firstArg(text: string, from: number): string {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === ')' && depth === 0) return text.slice(from, i);
    if (c === ',' && depth === 0) return text.slice(from, i).trim();
    if (c === '(') depth++;
    else if (c === ')') depth--;
  }
  return '';
}

describe('shader math', () => {
  // GLSL leaves pow(x, y) undefined for x < 0. Some GPUs return NaN there, which the bloom grows into a black box.
  it('never raises a value that can be negative to a power', () => {
    const risky: string[] = [];
    for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const text = readFileSync(join(SRC, file), 'utf8');
      for (const m of text.matchAll(/(?<![\w.])pow\(/g)) {
        const arg = firstArg(text, m.index + m[0].length);
        if (/^(max|abs|clamp)\(/.test(arg)) continue;
        const facing = /^1\.0 - (abs|max)\(/.test(arg);
        const signed = arg.startsWith('(') || (/ [-*] /.test(arg) && !/^1\.0 - |^0\.5 \+ 0\.5 |^\w+ \* \w+$/.test(arg));
        if (facing || signed) risky.push(`${file}: pow(${arg}`);
      }
    }
    expect(risky).toEqual([]);
  });
});

describe('dissolving props', () => {
  it('cut their pixels only at the end of the toon shaders', () => {
    for (const file of ['world/toon.ts', 'world/caves/toon.ts', 'world/ember/toon.ts', 'world/frost/toon.ts']) {
      const text = readFileSync(join(SRC, file), 'utf8');
      expect(text, file).toContain('fade ? LATE_CUT_GLSL');
      expect(text.replace('if (cutAway) discard;', ''), file).not.toContain('discard;');
    }
  });
});
