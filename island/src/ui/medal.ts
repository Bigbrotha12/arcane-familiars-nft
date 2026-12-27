import type { BadgeDef } from '../game/badges.ts';
import { icon, isIconName } from './icons.ts';

const INK = '#1E1B4B';
const FACES = {
  1: { rim: '#F2A66B', face: '#FFE3C4', mark: '#8A3B12' },
  2: { rim: '#A9BBE8', face: '#F1F5FF', mark: '#33468F' },
  3: { rim: '#FBBF24', face: '#FFF3BF', mark: '#8A4B00' },
  off: { rim: '#D8D3E6', face: '#F1EEF7', mark: '#8E89AE' },
} as const;

/** A scalloped edge around the middle of a 64 x 64 box. */
const EDGE = (() => {
  const teeth = 14;
  const at = (r: number, turn: number): string => {
    const a = turn * Math.PI * 2 - Math.PI / 2;
    return `${(32 + Math.cos(a) * r).toFixed(1)} ${(32 + Math.sin(a) * r).toFixed(1)}`;
  };
  let d = `M${at(26.6, 0)}`;
  for (let i = 0; i < teeth; i++) d += `Q${at(32.6, (i + 0.5) / teeth)} ${at(26.6, (i + 1) / teeth)}`;
  return `${d}Z`;
})();

/** Complete enough to also be loaded as a picture of its own. */
export function medalMarkup(badge: Pick<BadgeDef, 'icon' | 'rank'>, earned = true): string {
  const c = FACES[earned ? badge.rank : 'off'];
  const mark = icon(isIconName(badge.icon) ? badge.icon : 'star').replace(
    '<svg ',
    '<svg x="17.5" y="17.5" width="29" height="29" '
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" class="af-medal" viewBox="0 0 64 64" width="64" height="64" color="${c.mark}" aria-hidden="true" focusable="false">
    <path d="${EDGE}" fill="${c.rim}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
    <circle cx="32" cy="32" r="21" fill="${c.face}" stroke="${INK}" stroke-width="1.8"/>
    ${mark}
  </svg>`;
}
