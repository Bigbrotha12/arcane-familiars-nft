import type { Element, HudState } from '../core/contracts.ts';
import { elementInfo } from './data.ts';
import { SPELL_NAMES, glyphMarkup } from './glyphs.ts';

type HudPage = NonNullable<HudState['page']>;
type Reading = NonNullable<NonNullable<HudState['boss']>['reading']>;

export type PageChange =
  | { kind: 'none' }
  /** Words from `from` on are new. */
  | { kind: 'write'; from: number }
  | { kind: 'spell'; word: Element }
  /** Words from `from` on are gone. */
  | { kind: 'wipe'; from: number };

/** What happened between two pages. `steps` is how far `seq` moved: a spell and the word after it are two. */
export function pageChange(before: readonly Element[], after: readonly Element[], steps: number): PageChange {
  if (steps === 0) return { kind: 'none' };
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  if (before.length === 3 && (after.length < 2 || steps > 1)) return { kind: 'spell', word: before[2]! };
  if (after.length > before.length) return { kind: 'write', from: same };
  if (after.length < before.length) return { kind: 'wipe', from: same };
  // A word queued behind a full page changes nothing that shows.
  return same === after.length ? { kind: 'none' } : { kind: 'write', from: same };
}

/** The open book beside the ability buttons: two words, and the one that decides the spell. */
export class PageView {
  readonly el: HTMLElement;
  private slots: HTMLElement[];
  private nameEl: HTMLElement;
  private shown: Element[] = [];
  private seq = -1;
  private ghost: Element | null = null;
  private strength = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hud-page';
    this.el.dataset.testid = 'hud-page';
    this.el.setAttribute('role', 'img');
    this.el.setAttribute('aria-label', 'Your page: empty');
    this.el.hidden = true;
    this.el.innerHTML = `
      <span class="page-name"></span>
      <span class="page-book">
        <span class="page-leaf is-left"><span class="page-slot"></span><span class="page-slot"></span></span>
        <span class="page-leaf is-right"><span class="page-slot is-last"></span></span>
      </span>`;
    this.slots = Array.from(this.el.querySelectorAll('.page-slot')) as HTMLElement[];
    this.nameEl = this.el.querySelector('.page-name') as HTMLElement;
  }

  /** Forgets what it showed, so that the next page appears without a stroke or a turn. */
  reset(): void {
    this.seq = -1;
  }

  update(page: HudPage | null | undefined): void {
    if (!page) {
      if (!this.el.hidden) this.el.hidden = true;
      this.seq = -1;
      return;
    }
    if (this.el.hidden) this.el.hidden = false;
    const next = page.words.length === 2 ? page.next : null;
    if (page.seq !== this.seq) {
      const fresh = this.seq < 0 || page.seq < this.seq;
      const change: PageChange = fresh ? { kind: 'none' } : pageChange(this.shown, page.words, page.seq - this.seq);
      this.seq = page.seq;
      this.apply(page.words, change, fresh);
      this.ghost = null;
      this.setGhost(next, page);
    } else if (next !== this.ghost || (next && page.strength !== this.strength)) {
      this.setGhost(next, page);
    }
  }

  private apply(words: readonly Element[], change: PageChange, fresh: boolean): void {
    if (change.kind === 'spell') {
      this.turn();
      this.fly(change.word);
    } else if (change.kind === 'wipe') {
      for (let i = change.from; i < this.shown.length; i++) this.drip(i, this.shown[i]!);
    }
    for (let i = 0; i < 3; i++) {
      const word = words[i];
      const slot = this.slots[i]!;
      const isNew = !fresh && change.kind === 'write' && i >= change.from;
      if (word === this.shown[i] && !fresh && !isNew && slot.dataset.word === (word ?? '')) continue;
      slot.dataset.word = word ?? '';
      slot.innerHTML = word ? glyphMarkup(word, isNew) : '<i class="page-line"></i>';
    }
    this.shown = words.slice();
    const list = words.map((w) => elementInfo(w).label).join(', ');
    this.el.setAttribute('aria-label', `Your page: ${list || 'empty'}`);
    this.el.classList.toggle('is-full', words.length === 3);
  }

  private setGhost(next: Element | null, page: HudPage): void {
    this.ghost = next;
    this.strength = page.strength;
    this.el.classList.toggle('has-ghost', next !== null);
    if (!next) {
      // A full page keeps the name of the spell it is about to become.
      const last = page.words.length === 3 ? page.words[2]! : null;
      this.setName(last, page.strength);
      if (this.slots[2]!.dataset.word === 'ghost') {
        this.slots[2]!.dataset.word = '';
        this.slots[2]!.innerHTML = '<i class="page-line"></i>';
      }
      return;
    }
    this.slots[2]!.dataset.word = 'ghost';
    this.slots[2]!.innerHTML = glyphMarkup(next, false, 'is-ghost');
    this.setName(next, page.strength);
  }

  private setName(word: Element | null, strength: number): void {
    const bonus = Math.round((strength - 1) * 100);
    this.nameEl.innerHTML = word ? `${SPELL_NAMES[word]}${bonus > 0 ? `<em>+${bonus}%</em>` : ''}` : '';
    this.nameEl.style.setProperty('--el', word ? elementInfo(word).light : '');
  }

  private play(node: HTMLElement): void {
    node.setAttribute('aria-hidden', 'true');
    node.addEventListener('animationend', (e) => {
      if (e.target === node) node.remove();
    });
    this.el.appendChild(node);
  }

  private turn(): void {
    this.el.querySelector('.page-turn')?.remove();
    const leaf = document.createElement('span');
    leaf.className = 'page-turn';
    this.play(leaf);
  }

  private fly(word: Element): void {
    this.el.querySelector('.page-fly')?.remove();
    const name = document.createElement('span');
    name.className = 'page-fly';
    name.textContent = SPELL_NAMES[word];
    name.style.setProperty('--el', elementInfo(word).light);
    this.play(name);
  }

  private drip(slot: number, word: Element): void {
    const drop = document.createElement('span');
    drop.className = `page-drip is-slot-${slot}`;
    drop.innerHTML = glyphMarkup(word);
    this.play(drop);
  }
}

/** The Reader's words under his health bar. */
export class ReadingView {
  readonly el: HTMLElement;
  private row: HTMLElement;
  private cards: HTMLElement[] = [];
  private lines: HTMLElement[] = [];
  private words: Element[] = [];
  private states: ('' | 'struck' | 'spoken')[] = [];
  private slot = 0;
  private last01 = 0;
  private lastStep = -1;
  private open = false;
  private timer = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'boss-reading';
    this.el.dataset.testid = 'hud-boss-reading';
    this.el.setAttribute('role', 'img');
    this.el.hidden = true;
    this.el.innerHTML = '<span class="reading-label">He reads</span><span class="reading-row"></span>';
    this.row = this.el.querySelector('.reading-row') as HTMLElement;
  }

  /** Returns true while the cards take up room. */
  update(reading: Reading | null | undefined): boolean {
    if (!reading || reading.words.length === 0) {
      if (this.open) this.close();
      return !this.el.hidden;
    }
    const count = reading.words.length;
    let fresh = !this.open || this.words.length !== count;
    for (let i = 0; !fresh && i < count; i++) {
      const w = reading.words[i]!;
      fresh = w.word !== this.words[i] || (this.states[i] !== '' && !w.struck && !w.spoken);
    }
    if (fresh) this.build(reading);
    for (let i = 0; i < count; i++) {
      const w = reading.words[i]!;
      const state = w.struck ? 'struck' : w.spoken ? 'spoken' : '';
      if (state !== this.states[i]) this.mark(i, state);
    }
    // One line per word, each 0 to 1: the drop back to 0 is the step to the next line.
    if (reading.next01 < this.last01 - 0.4) this.advance();
    this.last01 = reading.next01;
    const step = Math.round(reading.next01 * 100);
    if (step !== this.lastStep) {
      this.lastStep = step;
      const line = this.lines[this.slot];
      if (line) line.style.transform = `scaleX(${step / 100})`;
    }
    return true;
  }

  private advance(): void {
    const line = this.lines[this.slot];
    if (line) line.style.transform = 'scaleX(1)';
    this.slot = Math.min(this.slot + 1, this.lines.length);
    this.lastStep = -1;
  }

  private build(reading: Reading): void {
    window.clearTimeout(this.timer);
    this.words = reading.words.map((w) => w.word);
    this.states = this.words.map(() => '');
    this.slot = 0;
    this.last01 = reading.next01;
    this.lastStep = -1;
    this.row.innerHTML = this.words
      .map(
        (word, i) =>
          `<span class="reading-line" style="--i:${i}"><i></i></span><span class="reading-card" style="--i:${i}">${glyphMarkup(word)}<svg class="reading-strike" viewBox="0 0 40 40" aria-hidden="true"><path d="M3 30C12 24 25 17 37 8" pathLength="1"/></svg></span>`
      )
      .join('');
    this.cards = Array.from(this.row.querySelectorAll('.reading-card')) as HTMLElement[];
    this.lines = Array.from(this.row.querySelectorAll('.reading-line i')) as HTMLElement[];
    this.el.setAttribute('aria-label', `He reads: ${this.words.map((w) => elementInfo(w).label).join(', ')}`);
    this.el.classList.remove('is-closing');
    this.el.hidden = false;
    this.open = true;
  }

  private mark(i: number, state: '' | 'struck' | 'spoken'): void {
    this.states[i] = state;
    this.cards[i]!.classList.toggle('is-struck', state === 'struck');
    this.cards[i]!.classList.toggle('is-spoken', state === 'spoken');
  }

  private close(): void {
    this.open = false;
    // The reading ends in the same moment as its last word is struck out, so that word never arrives marked.
    const left = this.states.indexOf('');
    if (left >= 0 && this.states.indexOf('', left + 1) < 0) this.mark(left, 'struck');
    this.el.classList.add('is-closing');
    this.timer = window.setTimeout(() => {
      this.el.hidden = true;
    }, 900);
  }

  clear(): void {
    window.clearTimeout(this.timer);
    this.open = false;
    this.el.hidden = true;
  }
}
