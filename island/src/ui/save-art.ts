import encodeQR from 'qr';
import type { Element } from '../core/contracts.ts';
import type { SaveData } from '../game/save.ts';
import { buildCard, cardName, type CardChoice } from '../game/team-card.ts';
import { bondLevel } from '../game/bond.ts';
import {
  BODY,
  CREAM,
  DISPLAY,
  INK,
  box,
  cover,
  fitFont,
  load,
  mark,
  medallion,
  outlined,
  pictureFile,
} from './card-art.ts';
import { PLAYABLES } from './data.ts';
import { icon } from './icons.ts';
import { saveFacts } from './save-facts.ts';

export const SAVE_W = 1600;
export const SAVE_H = 900;
const SHEET = { x: 846, y: 62, w: 698, h: 776 };
/** Leaves paper around the code: readers need four empty cells. */
const CODE_SIZE = 600;
const PAPER = '#FFFDF8';

/** Dark enough on paper for every reader. */
const EYES: Record<Element, string> = {
  fire: '#A3200C',
  water: '#0B4F8A',
  light: '#7A4A00',
  wind: '#0B5F4C',
  earth: '#3B5B12',
};

export function saveMatrix(link: string): boolean[][] {
  // The empty ring is the least it draws; the picture has its own.
  const cells = encodeQR(link, 'raw', { ecc: 'medium', encoding: 'byte', border: 1 });
  return cells.slice(1, -1).map((row) => row.slice(1, -1));
}

function paintCode(g: CanvasRenderingContext2D, link: string, elements: readonly Element[]): void {
  const cells = saveMatrix(link);
  const n = cells.length;
  // Whole pixels keep the edges sharp.
  const size = Math.floor(CODE_SIZE / n);
  const x0 = Math.round(SHEET.x + (SHEET.w - n * size) / 2);
  const y0 = Math.round(SHEET.y + 48 + (CODE_SIZE - n * size) / 2);
  /** The three eyes, one for each familiar. */
  const eye = (r: number, c: number): number =>
    r < 7 && c < 7 ? 0 : r < 7 && c >= n - 7 ? 1 : r >= n - 7 && c < 7 ? 2 : -1;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!cells[r]![c]) continue;
      const e = eye(r, c);
      g.fillStyle = e < 0 ? INK : EYES[elements[e] ?? 'wind'];
      g.fillRect(x0 + c * size, y0 + r * size, size, size);
    }
}

export function saveDate(when: Date): string {
  return when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Paints the picture that holds a whole save. `address` is where the game can be played. */
export async function paintSave(
  canvas: HTMLCanvasElement,
  save: SaveData,
  choice: CardChoice,
  link: string,
  address: string,
  when: Date
): Promise<void> {
  const card = buildCard(save, choice);
  const facts = saveFacts(save);
  const [back, faces, marks] = await Promise.all([
    load(pictureFile(card.picture)),
    Promise.all(card.team.map((id) => load(PLAYABLES[id].portrait))),
    Promise.all(facts.map((f) => load(mark(icon(f.icon), '#7C5CFC')))),
    ...['700 64px Fredoka', '600 26px Fredoka', '700 20px "DM Sans"'].map((f) =>
      document.fonts.load(f).catch(() => [])
    ),
  ]);
  canvas.width = SAVE_W;
  canvas.height = SAVE_H;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#7C9CF0';
  g.fillRect(0, 0, SAVE_W, SAVE_H);
  if (back) cover(g, back);
  g.fillStyle = 'rgba(30,27,75,0.3)';
  g.fillRect(0, 0, SAVE_W, SAVE_H);

  const sheet = (x: number, y: number, w: number, h: number): void => {
    box(g, x, y + 9, w, h, 36);
    g.fillStyle = 'rgba(30,27,75,0.35)';
    g.fill();
    box(g, x, y, w, h, 36);
    g.fillStyle = PAPER;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = INK;
    g.stroke();
  };

  // The code.
  sheet(SHEET.x, SHEET.y, SHEET.w, SHEET.h);
  paintCode(
    g,
    link,
    card.team.map((id) => PLAYABLES[id].element)
  );
  const mid = SHEET.x + SHEET.w / 2;
  g.textAlign = 'center';
  g.fillStyle = INK;
  g.font = `600 36px ${DISPLAY}`;
  g.fillText('Scan me to bring this save back', mid, SHEET.y + SHEET.h - 72);
  g.fillStyle = '#4A4678';
  g.font = `700 24px ${BODY}`;
  g.fillText('or open this picture in the game', mid, SHEET.y + SHEET.h - 34);

  // Whose it is, and from when.
  g.textAlign = 'left';
  const name = cardName(card);
  fitFont(g, name, 700, 78, DISPLAY, 740);
  outlined(g, name, 58, 134, 17, '#FFE9A8');
  const date = `Saved on ${saveDate(when)}`;
  g.font = `600 32px ${DISPLAY}`;
  box(g, 58, 164, g.measureText(date).width + 52, 56, 28);
  g.fillStyle = '#5EEAD4';
  g.fill();
  g.lineWidth = 4.5;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = INK;
  g.fillText(date, 84, 203);

  // The team stands on the edge of the panel.
  const panelY = 400;
  sheet(58, panelY, 736, 438);
  g.textAlign = 'center';
  card.team.forEach((id, i) => {
    const x = 184 + i * 242;
    medallion(g, id, faces[i] ?? null, x, panelY - 14, 98);
    g.fillStyle = INK;
    fitFont(g, PLAYABLES[id].name, 600, 31, DISPLAY, 224);
    g.fillText(PLAYABLES[id].name, x, panelY + 132);
    g.fillStyle = '#4A4678';
    g.font = `700 22px ${BODY}`;
    g.fillText(`Level ${bondLevel(save.bonds[id]?.xp ?? 0)}`, x, panelY + 162);
  });
  g.textAlign = 'left';
  const gap = facts.length > 4 ? 46 : 55;
  facts.forEach((fact, i) => {
    const y = panelY + 222 + i * gap;
    const art = marks[i];
    if (art) g.drawImage(art, 104, y - 26, 34, 34);
    g.fillStyle = INK;
    g.font = `700 28px ${BODY}`;
    g.fillText(fact.text, 154, y);
  });

  g.font = `700 34px ${DISPLAY}`;
  outlined(g, 'Arcane Familiars', 58, 62, 9, CREAM);
  if (address) {
    const w = g.measureText('Arcane Familiars').width;
    g.font = `700 21px ${BODY}`;
    outlined(g, address, 58 + w + 18, 61, 6, CREAM);
  }
}
