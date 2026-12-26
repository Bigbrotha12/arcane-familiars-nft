import type { Element } from '../core/contracts.ts';
import { elementInfo } from './data.ts';

/** The spell each word casts when it is the last one on a page. */
export const SPELL_NAMES: Record<Element, string> = {
  fire: 'Emberfall',
  water: 'Undertow',
  wind: 'Page Storm',
  light: 'Illumination',
  earth: 'Deep Root',
};

/** Pen strokes in writing order. Every element has its own outline, so a word reads without its colour. */
export const GLYPH_STROKES: Record<Element, readonly string[]> = {
  fire: ['M20 35C10 34 7 25 13 17C14 21 17 22 18 20C20 15 18 10 21 5C23 12 32 17 32 25C32 31 27 35 20 35', 'M20 30V25'],
  water: ['M5 12q5-6 10 0t10 0t10 0', 'M5 21q5-6 10 0t10 0t10 0', 'M5 30q5-6 10 0t10 0t10 0'],
  wind: ['M35 30H18C8 30 6 16 16 11C26 7 33 16 27 22C22 26 16 21 20 17'],
  light: [
    'M20 13a7 7 0 1 1-.1 0',
    'M20 3v5M20 32v5M3 20h5M32 20h5',
    'M8 8l3.4 3.4M28.6 28.6L32 32M32 8l-3.4 3.4M11.4 28.6L8 32',
  ],
  earth: ['M20 36V17', 'M20 24C10 25 5 18 6 9C15 9 21 14 20 24', 'M20 19C20 11 26 6 34 6C35 14 29 20 20 19'],
};

/** `pen`: the strokes are drawn one after the other instead of just being there. */
export function glyphMarkup(el: Element, pen = false, cls = ''): string {
  const info = elementInfo(el);
  const strokes = GLYPH_STROKES[el];
  const layer = (name: string): string =>
    `<g class="${name}">${strokes
      .map((d, i) => `<path d="${d}" pathLength="1" style="--i:${i};--n:${strokes.length}"/>`)
      .join('')}</g>`;
  return `<svg class="af-glyph ${pen ? 'is-pen ' : ''}${cls}" viewBox="0 0 40 40" aria-hidden="true" focusable="false" data-el="${el}" style="--g:${info.color};--g-dark:${info.dark};--g-light:${info.light}">${layer('glyph-ink')}${layer('glyph-fill')}</svg>`;
}
