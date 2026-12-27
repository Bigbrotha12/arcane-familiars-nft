import type { BookOptions } from '../core/contracts.ts';
import { BADGES, BADGE_GROUPS, type BadgeDef } from '../game/badges.ts';
import {
  NAME_FIRST,
  NAME_SECOND,
  buildCard,
  cardName,
  earnedPictures,
  earnedTitles,
  randomName,
  titleText,
  visitCode,
  type CardChoice,
} from '../game/team-card.ts';
import { cardBlob, paintCard, pictureName } from './card-art.ts';
import { createPadListener } from './gamepad.ts';
import { icon } from './icons.ts';
import { isKeyMode, type KeyMode } from './keys.ts';
import { medalMarkup } from './medal.ts';

type Tab = 'badges' | 'card';
type RowId = 'first' | 'second' | 'title' | 'picture';

const ROWS: readonly { id: RowId; label: string }[] = [
  { id: 'first', label: 'Name' },
  { id: 'second', label: '' },
  { id: 'title', label: 'Title' },
  { id: 'picture', label: 'Picture' },
];
const FILE_NAME = 'my-arcane-familiars.png';
const NOTE_MS = 2600;

/** Where the game itself is, without the page it was opened with. */
export function gameAddress(): string {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

const step = <T>(list: readonly T[], now: T, by: number): T =>
  list[(Math.max(0, list.indexOf(now)) + by + list.length) % list.length]!;

/** The badge book and the team card, two pages of one screen. */
export class BookScreen {
  readonly layer: HTMLElement;
  private tabs: Record<Tab, HTMLButtonElement>;
  private pages: Record<Tab, HTMLElement>;
  private backBtn: HTMLButtonElement;
  private list: HTMLElement;
  private canvas: HTMLCanvasElement;
  private rows = new Map<RowId, HTMLElement>();
  private shareBtn: HTMLButtonElement;
  private noteEl: HTMLElement;
  private helpEl: HTMLElement;
  private tab: Tab = 'badges';
  private options: BookOptions | null = null;
  private choice: CardChoice = { first: 0, second: 0, title: null, picture: 'sky' };
  private resolve: (() => void) | null = null;
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private paint: Promise<void> = Promise.resolve();
  private paintToken = 0;
  private noteTimer = 0;
  private hideTimer = 0;
  private busy = false;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer book-layer';
    this.layer.dataset.testid = 'book-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-label', 'Badges and team card');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="crew-scrim" aria-hidden="true"></div>
      <div class="keep-inner">
        <header class="keep-head">
          <button type="button" class="btn btn-soft crew-back" data-act="back" data-testid="book-back">
            <span class="btn-ico crew-back-ico">${icon('arrowRight')}</span><span>Back</span>
          </button>
          <div class="keep-tabs" role="tablist">
            <button type="button" role="tab" class="keep-tab" data-act="badges" data-testid="book-tab-badges">
              ${icon('trophy')}<span>Badges</span><b class="keep-count"></b>
            </button>
            <button type="button" role="tab" class="keep-tab" data-act="card" data-testid="book-tab-card">
              ${icon('heart')}<span>Team card</span>
            </button>
          </div>
          <span></span>
        </header>
        <div class="keep-page keep-badges" role="tabpanel" aria-label="Badges" tabindex="-1" data-testid="badge-list"></div>
        <div class="keep-page keep-card" role="tabpanel" aria-label="Team card" data-testid="card-page">
          <div class="keep-preview"><canvas role="img" data-testid="card-canvas"></canvas></div>
          <div class="card keep-side">
            <div class="keep-rows">
              ${ROWS.map(
                (row) => `
              <div class="keep-row" data-row="${row.id}" role="group" aria-label="${row.label || 'Name, second word'}">
                <span class="keep-label">${row.label}</span>
                <button type="button" class="keep-step is-prev" data-act="prev" aria-label="Previous">${icon('arrowRight')}</button>
                <span class="keep-value" aria-live="polite" data-testid="card-${row.id}"></span>
                <button type="button" class="keep-step" data-act="next" aria-label="Next">${icon('arrowRight')}</button>
              </div>`
              ).join('')}
            </div>
            <div class="keep-actions">
              <button type="button" class="btn btn-soft" data-act="surprise" data-testid="card-surprise">
                <span class="btn-ico">${icon('restart')}</span><span>Surprise me</span>
              </button>
              <button type="button" class="btn btn-primary" data-act="share" data-testid="card-share">
                <span class="btn-ico">${icon('heart')}</span><span>Share</span>
              </button>
              <button type="button" class="btn btn-primary" data-act="save" data-testid="card-save">
                <span class="btn-ico">${icon('star')}</span><span>Save picture</span>
              </button>
              <button type="button" class="btn btn-soft" data-act="link" data-testid="card-link">
                <span class="btn-ico">${icon('home')}</span><span>Copy visit link</span>
              </button>
            </div>
            <p class="keep-note" data-testid="card-note" aria-live="polite"></p>
          </div>
        </div>
        <p class="keep-help"></p>
      </div>`;
    const find = <T extends HTMLElement>(q: string): T => this.layer.querySelector(q) as T;
    this.tabs = { badges: find('.keep-tab[data-act="badges"]'), card: find('.keep-tab[data-act="card"]') };
    this.pages = { badges: find('.keep-badges'), card: find('.keep-card') };
    this.list = this.pages.badges;
    this.backBtn = find('[data-act="back"]');
    this.canvas = find('canvas');
    this.shareBtn = find('[data-act="share"]');
    this.noteEl = find('.keep-note');
    this.helpEl = find('.keep-help');
    for (const row of ROWS) this.rows.set(row.id, find(`[data-row="${row.id}"]`));
    this.layer.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (btn && this.resolve) this.act(btn);
    });
    this.setAimMode('auto');
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    this.helpEl.textContent =
      mode === 'touch' ? '' : 'Arrows or WASD move · Q and E turn the page · Enter choose · Esc back';
  }

  show(options: BookOptions): Promise<void> {
    if (this.resolve) this.finish();
    window.clearTimeout(this.hideTimer);
    this.options = options;
    this.choice = options.save.card ?? { ...randomName(), title: null, picture: 'sky' };
    this.renderBadges();
    this.say('');
    this.shareBtn.hidden = !canShareFiles();
    this.layer.hidden = false;
    this.layer.classList.remove('is-leaving');
    this.openTab('badges');
    this.list.scrollTop = 0;
    this.tabs.badges.focus({ preventScroll: true });
    this.keyHandler = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((a) => {
      if (a === 'back') this.finish();
      else if (a === 'lb') this.turn('badges');
      else if (a === 'rb') this.turn('card');
      else if (a === 'left' || a === 'right' || a === 'up' || a === 'down') this.move(a);
      else if (a === 'select' || a === 'start') this.press();
    });
    return new Promise((resolve) => {
      this.resolve = resolve;
    });
  }

  cancel(): void {
    if (this.resolve) this.finish();
  }

  // --- pages ---

  private openTab(tab: Tab): void {
    this.tab = tab;
    for (const id of ['badges', 'card'] as const) {
      this.pages[id].hidden = id !== tab;
      this.tabs[id].setAttribute('aria-selected', String(id === tab));
    }
    if (tab === 'card') this.renderCard();
  }

  private turn(tab: Tab): void {
    if (this.tab !== tab) this.openTab(tab);
    this.tabs[tab].focus({ preventScroll: true });
  }

  private renderBadges(): void {
    const { save } = this.options!;
    const { badges, fresh } = save.feats;
    const cell = (b: BadgeDef): string => {
      const got = badges.includes(b.id);
      const have = Math.min(b.goal, b.have(save));
      const gifts = [b.title && `Title: ${b.title}`, (b.picture ?? b.secondPicture) && 'Card picture']
        .filter(Boolean)
        .join(' · ');
      const bar =
        !got && b.goal > 1
          ? `<span class="keep-bar"><i style="width:${(have / b.goal) * 100}%"></i></span><span class="keep-num">${have} / ${b.goal}</span>`
          : '';
      return `<li class="keep-badge${got ? ' is-got' : ''}" data-badge="${b.id}">
        ${medalMarkup(b, got)}
        <span class="keep-text">
          <strong>${b.name}</strong>
          <span>${b.text}</span>
          ${gifts ? `<em>${gifts}</em>` : ''}
          ${bar ? `<span class="keep-progress">${bar}</span>` : ''}
        </span>
        ${fresh.includes(b.id) ? '<b class="keep-new">New</b>' : ''}
        <span class="sr-only">${got ? 'Earned' : 'Not earned yet'}</span>
      </li>`;
    };
    this.list.innerHTML = BADGE_GROUPS.map((group) => {
      const all = BADGES.filter((b) => b.group === group.id);
      const got = all.filter((b) => badges.includes(b.id)).length;
      return `<section><h2>${group.name} <span>${got} of ${all.length}</span></h2><ul>${all.map(cell).join('')}</ul></section>`;
    }).join('');
    (this.layer.querySelector('.keep-count') as HTMLElement).textContent = `${badges.length} / ${BADGES.length}`;
  }

  private values(row: RowId): readonly (string | number | null)[] {
    const earned = this.options!.save.feats.badges;
    if (row === 'first') return NAME_FIRST.map((_, i) => i);
    if (row === 'second') return NAME_SECOND.map((_, i) => i);
    return row === 'title' ? [null, ...earnedTitles(earned)] : earnedPictures(earned);
  }

  private renderCard(): void {
    const { save } = this.options!;
    const card = buildCard(save, this.choice);
    const text: Record<RowId, string> = {
      first: NAME_FIRST[card.first]!,
      second: NAME_SECOND[card.second]!,
      title: titleText(card.title) ?? (this.values('title').length > 1 ? 'No title' : 'Earn one with badges'),
      picture: pictureName(card.picture),
    };
    for (const [id, el] of this.rows) {
      (el.querySelector('.keep-value') as HTMLElement).textContent = text[id];
      el.classList.toggle('is-single', this.values(id).length < 2);
    }
    this.canvas.setAttribute('aria-label', `Team card of ${cardName(card)}`);
    const token = ++this.paintToken;
    this.paint = this.paint.then(() => (token === this.paintToken ? this.paintNow(card) : undefined));
  }

  private async paintNow(card: ReturnType<typeof buildCard>): Promise<void> {
    try {
      await paintCard(this.canvas, card, location.hostname === 'localhost' ? '' : location.host);
    } catch (err) {
      console.warn('team card not painted', err);
    }
  }

  private change(choice: Partial<CardChoice>): void {
    this.choice = { ...this.choice, ...choice };
    this.options?.onCard(this.choice);
    this.renderCard();
  }

  private stepRow(row: RowId, by: number): void {
    const list = this.values(row);
    if (list.length > 1) this.change({ [row]: step(list, this.choice[row], by) });
  }

  // --- what the buttons do ---

  private act(btn: HTMLElement): void {
    const row = btn.closest<HTMLElement>('[data-row]')?.dataset.row as RowId | undefined;
    switch (btn.dataset.act) {
      case 'back':
        this.finish();
        break;
      case 'badges':
      case 'card':
        this.openTab(btn.dataset.act);
        break;
      case 'prev':
        if (row) this.stepRow(row, -1);
        break;
      case 'next':
        if (row) this.stepRow(row, 1);
        break;
      case 'surprise':
        this.change(randomName());
        break;
      case 'share':
      case 'save':
        void this.givePicture(btn.dataset.act === 'share');
        break;
      case 'link':
        void this.copyLink();
        break;
    }
  }

  private visitLink(): string {
    return `${gameAddress()}?visit=${visitCode(buildCard(this.options!.save, this.choice))}`;
  }

  private async givePicture(share: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const link = this.visitLink();
      await this.paint;
      const blob = await cardBlob(this.canvas);
      if (!blob) return this.say('The picture did not work. Please try again.');
      if (share) {
        const files = [new File([blob], FILE_NAME, { type: 'image/png' })];
        await navigator.share({ files, text: `My team in Arcane Familiars. Let them visit you: ${link}` });
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = FILE_NAME;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      this.say('Picture saved.');
    } catch (err) {
      // Closing the share sheet is not a problem worth a message.
      if ((err as { name?: string }).name !== 'AbortError') this.say('Sharing did not work here. Try "Save picture".');
    } finally {
      this.busy = false;
    }
  }

  private async copyLink(): Promise<void> {
    const link = this.visitLink();
    try {
      await navigator.clipboard.writeText(link);
      this.say('Link copied. Your team visits whoever opens it.', 5200);
    } catch {
      this.say('This browser did not allow copying.');
    }
  }

  private say(text: string, ms = NOTE_MS): void {
    window.clearTimeout(this.noteTimer);
    this.noteEl.textContent = text;
    if (text) this.noteTimer = window.setTimeout(() => (this.noteEl.textContent = ''), ms);
  }

  // --- keys and pads ---

  /** Every stop of the current page, top to bottom, each with its choices from left to right. */
  private stops(): HTMLElement[][] {
    const head = [this.backBtn, this.tabs.badges, this.tabs.card];
    if (this.tab === 'badges') return [head];
    const actions = [...this.layer.querySelectorAll<HTMLElement>('.keep-actions .btn:not([hidden])')];
    const pairs: HTMLElement[][] = [];
    for (let i = 0; i < actions.length; i += 2) pairs.push(actions.slice(i, i + 2));
    const rows = [...this.rows.values()].filter((r) => !r.classList.contains('is-single'));
    return [head, ...rows.map((r) => [...r.querySelectorAll<HTMLElement>('.keep-step')]), ...pairs];
  }

  private move(dir: 'left' | 'right' | 'up' | 'down'): void {
    const stops = this.stops();
    const active = document.activeElement as HTMLElement;
    const y = stops.findIndex((line) => line.includes(active));
    const by = dir === 'left' || dir === 'up' ? -1 : 1;
    if (y < 0) return this.tabs[this.tab].focus({ preventScroll: true });
    if (dir === 'up' || dir === 'down') {
      if (this.tab === 'badges') {
        this.list.scrollBy({ top: by * this.list.clientHeight * 0.6, behavior: 'smooth' });
        return;
      }
      const line = stops[y + by];
      if (!line) return;
      const x = stops[y]!.indexOf(active);
      // Entering a row lands on its forward arrow, leaving it at the top on the open tab.
      const to = y + by === 0 ? this.tabs.card : line[y === 0 ? line.length - 1 : Math.min(x, line.length - 1)]!;
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (active.classList.contains('keep-step')) {
      const row = active.closest<HTMLElement>('[data-row]')!.dataset.row as RowId;
      const arrow = this.rows.get(row)!.querySelectorAll<HTMLElement>('.keep-step')[by < 0 ? 0 : 1]!;
      arrow.focus({ preventScroll: true });
      this.stepRow(row, by);
      return;
    }
    const line = stops[y]!;
    const to = line[line.indexOf(active) + by];
    if (!to) return;
    to.focus({ preventScroll: true });
    if (to === this.tabs.badges || to === this.tabs.card) this.act(to);
  }

  private press(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && this.layer.contains(active) && active.dataset.act) this.act(active);
  }

  private onKey(e: KeyboardEvent): void {
    const key = e.key.toLowerCase();
    const dirs: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      arrowleft: 'left',
      a: 'left',
      arrowright: 'right',
      d: 'right',
      arrowup: 'up',
      w: 'up',
      arrowdown: 'down',
      s: 'down',
    };
    const dir = dirs[key];
    const known = dir || ['escape', 'tab', 'q', 'e', 'j', 'enter', ' '].includes(key);
    if (!known || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (dir) return this.move(dir);
    if (e.repeat) return;
    if (key === 'escape') this.finish();
    else if (key === 'q') this.turn('badges');
    else if (key === 'e') this.turn('card');
    else if (key === 'tab') {
      const all = this.stops().flat();
      const at = all.indexOf(document.activeElement as HTMLElement);
      const to = all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]!;
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: 'nearest' });
    } else this.press();
  }

  private finish(): void {
    const { resolve } = this;
    if (!resolve) return;
    this.resolve = null;
    this.options = null;
    this.paintToken++;
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    this.stopPad?.();
    this.stopPad = null;
    this.layer.classList.add('is-leaving');
    this.hideTimer = window.setTimeout(() => {
      this.layer.hidden = true;
      this.layer.classList.remove('is-leaving');
    }, 160);
    resolve();
  }
}

function canShareFiles(): boolean {
  try {
    const probe = new File([new Uint8Array(1)], FILE_NAME, { type: 'image/png' });
    return typeof navigator.share === 'function' && navigator.canShare?.({ files: [probe] }) === true;
  } catch {
    return false;
  }
}
