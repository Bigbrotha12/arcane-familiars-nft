import type { PlayableId } from '../core/contracts.ts';
import { OPEN_BADGES, bestBadges, openCount } from '../game/badges.ts';
import { CARD_PICTURES, cardName, titleText, type CardPicture, type TeamCard } from '../game/team-card.ts';
import { STAGE_IDS } from '../game/save.ts';
import { secondStage } from '../game/stages/index.ts';
import { PLAYABLES, elementInfo } from './data.ts';
import { formatTime } from './format.ts';
import { icon } from './icons.ts';
import { medalMarkup } from './medal.ts';
import { stageDisplayName } from './stage-meta.ts';

export const CARD_W = 1200;
export const CARD_H = 675;

export const INK = '#1E1B4B';
export const CREAM = '#FFF8F0';
export const DISPLAY = "'Fredoka', 'Trebuchet MS', sans-serif";
export const BODY = "'DM Sans', 'Trebuchet MS', sans-serif";

export function pictureName(id: CardPicture): string {
  if (id === 'sky') return 'Open Sky';
  const second = STAGE_IDS.find((stage) => id === `second-${stage}`);
  return second ? (secondStage(second)?.name ?? stageDisplayName(second)) : stageDisplayName(id);
}

const images = new Map<string, Promise<HTMLImageElement | null>>();

/** Null when it cannot be loaded, so one missing picture does not cost the whole card. */
export function load(src: string): Promise<HTMLImageElement | null> {
  let ready = images.get(src);
  if (!ready) {
    ready = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => {
        images.delete(src);
        resolve(null);
      };
      img.src = src;
    });
    images.set(src, ready);
  }
  return ready;
}

const svg = (markup: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
export const mark = (markup: string, color: string): string =>
  svg(markup.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" color="${color}" `));

export function outlined(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  fill: string
): void {
  g.lineJoin = 'round';
  g.lineWidth = width;
  g.strokeStyle = INK;
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

/** Sets the largest size up to `size` at which the text fits. */
export function fitFont(
  g: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  family: string,
  max: number
) {
  for (let px = size; ; px -= 2) {
    g.font = `${weight} ${px}px ${family}`;
    if (px <= 14 || g.measureText(text).width <= max) return;
  }
}

export function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function cover(g: CanvasRenderingContext2D, img: HTMLImageElement): void {
  const { width, height } = g.canvas;
  const w = img.naturalWidth || 1600;
  const h = img.naturalHeight || 900;
  const k = Math.max(width / w, height / h);
  g.drawImage(img, (width - w * k) / 2, (height - h * k) / 2, w * k, h * k);
}

export const pictureFile = (picture: CardPicture): string =>
  picture === 'sky' ? './ui/meadow-bg.svg' : `./ui/ending/${picture}.webp`;

/** A familiar's face in a ring of its element. */
export function medallion(
  g: CanvasRenderingContext2D,
  id: PlayableId,
  face: HTMLImageElement | null,
  x: number,
  y: number,
  r: number
): void {
  const el = elementInfo(PLAYABLES[id].element);
  const glow = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  glow.addColorStop(0, '#FFFDF8');
  glow.addColorStop(0.6, el.pale);
  glow.addColorStop(1, el.light);
  const disc = (radius: number, fill: string | CanvasGradient): void => {
    g.beginPath();
    g.arc(x, y, radius, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  disc(r + 9, INK);
  disc(r + 4, el.color);
  disc(r - 4, glow);
  if (face) g.drawImage(face, x - r * 0.96, y - r * 1.02, r * 1.92, r * 1.92);
}

/** Paints the whole card. `address` is where the game can be played. */
export async function paintCard(canvas: HTMLCanvasElement, card: TeamCard, address: string): Promise<void> {
  const picture = CARD_PICTURES.includes(card.picture) ? card.picture : 'sky';
  const medals = bestBadges(card.badges, 6);
  const [back, heart, clock, sparkle, faces, medalArt] = await Promise.all([
    load(pictureFile(picture)),
    load(mark(icon('heart'), '#E0457B')),
    load(mark(icon('clock'), '#B45309')),
    load(mark(icon('sparkle'), '#7C5CFC')),
    Promise.all(card.team.map((id) => load(PLAYABLES[id].portrait))),
    Promise.all(medals.map((b) => load(svg(medalMarkup(b))))),
    ...['700 64px Fredoka', '600 26px Fredoka', '700 20px "DM Sans"'].map((f) =>
      document.fonts.load(f).catch(() => [])
    ),
  ]);
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.imageSmoothingQuality = 'high';
  g.textBaseline = 'alphabetic';

  g.fillStyle = '#7C9CF0';
  g.fillRect(0, 0, CARD_W, CARD_H);
  if (back) cover(g, back);
  const shade = g.createLinearGradient(0, 0, 0, CARD_H);
  shade.addColorStop(0, 'rgba(30,27,75,0.42)');
  shade.addColorStop(0.3, 'rgba(30,27,75,0)');
  shade.addColorStop(0.55, 'rgba(30,27,75,0)');
  shade.addColorStop(1, 'rgba(30,27,75,0.5)');
  g.fillStyle = shade;
  g.fillRect(0, 0, CARD_W, CARD_H);

  // Who it is.
  const name = cardName(card);
  g.textAlign = 'left';
  fitFont(g, name, 700, 66, DISPLAY, 720);
  outlined(g, name, 50, 98, 15, '#FFE9A8');
  const title = titleText(card.title);
  if (title) {
    g.font = `600 30px ${DISPLAY}`;
    const w = g.measureText(title).width + 48;
    box(g, 50, 122, w, 50, 25);
    g.fillStyle = '#5EEAD4';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = INK;
    g.fillText(title, 74, 157);
  }
  g.textAlign = 'right';
  g.font = `700 32px ${DISPLAY}`;
  outlined(g, 'Arcane Familiars', CARD_W - 44, 70, 9, CREAM);
  if (address) {
    g.font = `700 19px ${BODY}`;
    outlined(g, address, CARD_W - 44, 100, 6, CREAM);
  }

  // The panel at the bottom.
  const panelY = 436;
  box(g, 26, panelY, CARD_W - 52, CARD_H - panelY - 26, 34);
  g.fillStyle = INK;
  g.globalAlpha = 0.28;
  g.translate(0, 7);
  g.fill();
  g.translate(0, -7);
  g.globalAlpha = 1;
  const paper = g.createLinearGradient(0, panelY, 0, CARD_H);
  paper.addColorStop(0, '#FFFDF8');
  paper.addColorStop(1, '#FFEFD9');
  g.fillStyle = paper;
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = INK;
  g.stroke();

  // The team stands on its edge.
  g.textAlign = 'center';
  card.team.forEach((id, i) => {
    const x = 150 + i * 206;
    const y = panelY + 8;
    const r = 92;
    const info = PLAYABLES[id];
    medallion(g, id, faces[i] ?? null, x, y, r);

    g.fillStyle = INK;
    fitFont(g, info.name, 600, 29, DISPLAY, 194);
    g.fillText(info.name, x, y + 140);
    const line = `Level ${card.levels[i] ?? 1}`;
    g.font = `700 20px ${BODY}`;
    const w = g.measureText(line).width;
    if (heart) g.drawImage(heart, x - w / 2 - 15, y + 153, 22, 22);
    g.fillStyle = '#4A4678';
    g.fillText(line, x + 13, y + 171);
  });

  // What they did.
  const left = 716;
  g.strokeStyle = 'rgba(30,27,75,0.2)';
  g.lineWidth = 3;
  g.setLineDash([2, 9]);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(left - 22, panelY + 26);
  g.lineTo(left - 22, CARD_H - 52);
  g.stroke();
  g.setLineDash([]);
  g.textAlign = 'left';
  g.fillStyle = INK;
  g.font = `600 30px ${DISPLAY}`;
  g.fillText(`${openCount(card.badges)} of ${OPEN_BADGES.length} badges`, left, panelY + 50);
  medalArt.forEach((art, i) => art && g.drawImage(art, left - 4 + i * 74, panelY + 64, 70, 70));
  if (medals.length === 0) {
    g.font = `700 20px ${BODY}`;
    g.fillStyle = '#4A4678';
    g.fillText('The adventure is about to begin', left, panelY + 104);
  }
  const fact = (art: HTMLImageElement | null, text: string, x: number): number => {
    if (art) g.drawImage(art, x, panelY + 154, 25, 25);
    g.font = `700 21px ${BODY}`;
    g.fillStyle = '#35315F';
    g.fillText(text, x + 32, panelY + 174);
    return x + 32 + g.measureText(text).width + 24;
  };
  const next = fact(sparkle, `${card.freed.length} of 6 guardians freed`, left);
  if (card.best) fact(clock, `Best ${formatTime(card.best.seconds)}`, next);

  g.lineWidth = 10;
  g.strokeStyle = INK;
  g.strokeRect(0, 0, CARD_W, CARD_H);
}

export function cardBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.93));
}
