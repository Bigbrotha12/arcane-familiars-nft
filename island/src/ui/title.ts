import type { StageId, TitleAction, WildId } from '../core/contracts.ts';
import { OPEN_BADGES } from '../game/badges.ts';
import { EDITION_NAME, GAME_TITLE } from '../core/edition.ts';
import type { Visitor } from '../game/team-card.ts';
import { CREDITS_LINE } from './credits.ts';
import { MEADOW_WILD_ORDER, PLAYABLES, WILDS, WILD_ORDER, elementInfo, wildVisible } from './data.ts';
import { createPadListener } from './gamepad.ts';
import { isGateKeyEvent } from './gate.ts';
import { icon, gemMarkup } from './icons.ts';
import { isKeyMode, keysFor, type KeyMode } from './keys.ts';
import { placeLogoGems, logoMarkup } from './logo.ts';

function controlsMarkup(mode: KeyMode): string {
  const k = keysFor(mode);
  const caps = (labels: string[]) =>
    labels.map((l) => `<kbd class="keycap${l.length > 2 ? ' wide' : ''}">${l}</kbd>`).join('');
  if (mode === 'touch') {
    return `
      <div class="ctrl-item"><span class="keys">${caps(k.move)}</span><span class="ctrl-label">Move</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.attack)}</span><span class="ctrl-label">Attack · hold to charge</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.abilities)}</span><span class="ctrl-label">Abilities</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.dodge)}</span><span class="ctrl-label">Dodge</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.swapNext)}</span><span class="ctrl-label">Swap familiar</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.tame)}</span><span class="ctrl-label">Hold to tame</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.pause)}</span><span class="ctrl-label">Pause</span></div>`;
  }
  if (mode === 'auto' || mode === 'manual') {
    return `
      <div class="ctrl-item"><span class="keys">${caps(k.move)}</span><span class="ctrl-label">Move</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.attack)}</span><span class="ctrl-label">Attack · hold to charge</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.abilities)}</span><span class="ctrl-label">Abilities</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.dodge)}</span><span class="ctrl-label">Dodge</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.swapNext)}</span><span class="ctrl-label">Next familiar</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.swapPick)}</span><span class="ctrl-label">Pick familiar</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.tame)}</span><span class="ctrl-label">Hold to tame</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.pause)}</span><span class="ctrl-label">Pause</span></div>`;
  }
  return `
    <div class="ctrl-item"><span class="keys">${caps(k.move)}</span><span class="ctrl-label">Move</span></div>
    <div class="ctrl-item"><span class="keys"><kbd class="keycap keycap-icon mouse-key">${icon('mouse')}</kbd></span><span class="ctrl-label">Aim with mouse</span></div>
    <div class="ctrl-item"><span class="keys"><kbd class="keycap wide">Click</kbd></span><span class="ctrl-label">Attack · hold to charge</span></div>
    <div class="ctrl-item"><span class="keys">${caps(k.dodge)}</span><span class="ctrl-label">Dodge</span></div>
    <div class="ctrl-item"><span class="keys">${caps(k.abilities)}</span><span class="ctrl-label">Abilities</span></div>
    <div class="ctrl-item"><span class="keys">${caps(k.swapPick)}${caps(k.swapNext)}</span><span class="ctrl-label">Swap familiar</span></div>
    <div class="ctrl-item"><span class="keys">${caps(k.tame)}</span><span class="ctrl-label">Hold to tame</span></div>
    <div class="ctrl-item"><span class="keys">${caps(k.pause)}</span><span class="ctrl-label">Pause</span></div>`;
}

function controlsNote(mode: KeyMode): string {
  return keysFor(mode).texts.controlsNote;
}

export class TitleScreen {
  readonly layer: HTMLElement;
  private playBtn: HTMLButtonElement;
  private tutorialBtn: HTMLButtonElement;
  private tutorialNote: HTMLElement;
  private bookBtn: HTMLButtonElement;
  private saveBtn: HTMLButtonElement;
  private visitorEl: HTMLElement;
  private countEl: HTMLElement;
  private controlsGrid: HTMLElement;
  private controlsNoteEl: HTMLElement;
  private slots = new Map<
    WildId,
    { li: HTMLElement; img: HTMLImageElement; name: HTMLElement; badge: HTMLElement; status: HTMLElement }
  >();
  private resolve: ((action: TitleAction) => void) | null = null;
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private logo: HTMLElement;
  private aimMode: KeyMode = 'auto';
  private mouseClickGuardUntil = 0;
  private touchMode = false;
  onPlayTouch: (() => void) | null = null;

  constructor() {
    const wilds = WILD_ORDER.map((id) => {
      const w = WILDS[id];
      return `<li class="wild-slot" data-wild="${id}" data-testid="title-wild-${id}" style="--el:${w.color}" aria-label="${w.name}, not tamed">
        <div class="wild-medallion">
          <img src="${w.portrait}" alt="" draggable="false" />
          <span class="wild-badge">${icon('lock')}</span>
        </div>
        <span class="wild-name">???</span>
        <span class="wild-status" hidden>Playable</span>
      </li>`;
    }).join('');

    this.layer = document.createElement('section');
    this.layer.className = 'layer title-layer';
    this.layer.dataset.testid = 'title-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-label', `${GAME_TITLE} title screen`);
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="title-scrim" aria-hidden="true"></div>
      <div class="title-col">
        <div class="title-logo-wrap">${logoMarkup('title')}</div>
        <div class="title-subtitle" aria-hidden="true">
          <span class="subtitle-tail left"></span>
          <span class="subtitle-body">${icon('sparkle', 'sub-spark')}${EDITION_NAME}${icon('sparkle', 'sub-spark')}</span>
          <span class="subtitle-tail right"></span>
        </div>
        <div class="title-play-row">
          <div class="title-play-col">
            <div class="title-button-row">
              <button type="button" class="btn btn-primary title-play" data-testid="title-play">
                <span class="play-icon">${icon('play')}</span><span>Play</span>
              </button>
              <button type="button" class="btn btn-soft title-tutorial" data-testid="title-tutorial">
                <span class="btn-ico">${icon('book')}</span><span>Tutorial</span>
              </button>
              <button type="button" class="btn btn-soft title-book" data-testid="title-book">
                <span class="btn-ico">${icon('trophy')}</span><span>Badges</span><b></b>
                <span class="title-book-new" data-testid="title-book-new" hidden></span>
              </button>
            </div>
            <span class="title-tutorial-note" data-testid="title-tutorial-note" hidden>${icon('leaf')} Starts with a short tutorial</span>
            <button type="button" class="title-save" data-testid="title-save">${icon('home')}<span></span></button>
          </div>
        </div>
        <div class="title-visitor" data-testid="title-visitor" hidden>
          <span class="title-visitor-faces" aria-hidden="true"></span>
          <span class="title-visitor-text"><strong></strong><span></span></span>
        </div>
      </div>
      <section class="card controls-card" data-testid="title-controls" aria-label="Controls">
        <div class="controls-head">
          <span class="head-leaf">${icon('leaf')}</span>
          <span>How to play</span>
          <span class="head-squiggle" aria-hidden="true">
            <svg viewBox="0 0 90 12"><path d="M2 8c9-8 16-8 25 0s16 8 25 0 16-8 25 0 8 5 11 1" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
          </span>
        </div>
        <div class="controls-grid" data-testid="title-controls-grid"></div>
        <div class="controls-note" data-testid="title-controls-note"></div>
      </section>
      <aside class="card collection-card" data-testid="title-collection" aria-label="Wild familiars collection">
        <div class="collection-head">
          <h2>${icon('flower')} Wild Familiars</h2>
          <span class="collection-count">0 / 3 tamed</span>
        </div>
        <ul class="wild-list">${wilds}</ul>
      </aside>
      <div class="title-credits" data-testid="title-credits">
        ${gemMarkup(null, 'credits-gem')} ${CREDITS_LINE.replace('&', '&amp;')}
      </div>
    `;

    this.playBtn = this.layer.querySelector('[data-testid="title-play"]') as HTMLButtonElement;
    this.tutorialBtn = this.layer.querySelector('[data-testid="title-tutorial"]') as HTMLButtonElement;
    this.tutorialNote = this.layer.querySelector('[data-testid="title-tutorial-note"]') as HTMLElement;
    this.bookBtn = this.layer.querySelector('[data-testid="title-book"]') as HTMLButtonElement;
    this.saveBtn = this.layer.querySelector('[data-testid="title-save"]') as HTMLButtonElement;
    this.visitorEl = this.layer.querySelector('[data-testid="title-visitor"]') as HTMLElement;
    this.countEl = this.layer.querySelector('.collection-count') as HTMLElement;
    this.controlsGrid = this.layer.querySelector('.controls-grid') as HTMLElement;
    this.controlsNoteEl = this.layer.querySelector('.controls-note') as HTMLElement;
    this.logo = this.layer.querySelector('.title-logo') as HTMLElement;
    this.applyControls();

    for (const id of WILD_ORDER) {
      const li = this.layer.querySelector(`.wild-slot[data-wild="${id}"]`) as HTMLElement;
      const img = li.querySelector('img') as HTMLImageElement;
      const name = li.querySelector('.wild-name') as HTMLElement;
      const badge = li.querySelector('.wild-badge') as HTMLElement;
      const status = li.querySelector('.wild-status') as HTMLElement;
      this.slots.set(id, { li, img, name, badge, status });
    }

    this.playBtn.addEventListener('click', (e) => {
      if (e.detail > 0 && performance.now() < this.mouseClickGuardUntil) return;
      if (this.touchMode) this.onPlayTouch?.();
      this.finish('play');
    });
    this.tutorialBtn.addEventListener('click', (e) => {
      if (e.detail > 0 && performance.now() < this.mouseClickGuardUntil) return;
      this.finish('tutorial');
    });
    this.bookBtn.addEventListener('click', (e) => {
      if (e.detail > 0 && performance.now() < this.mouseClickGuardUntil) return;
      this.finish('book');
    });
    this.saveBtn.addEventListener('click', (e) => {
      if (e.detail > 0 && performance.now() < this.mouseClickGuardUntil) return;
      this.finish('save');
    });
    const warmGems = () => placeLogoGems(this.logo);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(warmGems).catch(() => {});
    }
    requestAnimationFrame(warmGems);
  }

  setTouchMode(touch: boolean): void {
    this.touchMode = touch;
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    if (this.aimMode === mode) return;
    this.aimMode = mode;
    this.applyControls();
  }

  private applyControls(): void {
    this.controlsGrid.innerHTML = controlsMarkup(this.aimMode);
    this.controlsNoteEl.innerHTML = `${icon('sparkle')}<span>${controlsNote(this.aimMode)}</span>`;
    this.controlsGrid.dataset.mode = this.aimMode;
  }

  show(options: {
    tamed: WildId[];
    tutorialDone: boolean;
    unlockedStages?: readonly StageId[];
    badges?: { earned: number; fresh: number };
  }): Promise<TitleAction> {
    if (this.resolve) this.finish('play');
    const tamed = new Set(options.tamed);
    const tamedList = Array.from(tamed);
    const stages = options.unlockedStages ?? [];
    let visible = 0;
    let tamedVisible = 0;
    for (const id of WILD_ORDER) {
      const slot = this.slots.get(id)!;
      const wild = WILDS[id];
      const isTamed = tamed.has(id);
      const isMeadow = (MEADOW_WILD_ORDER as readonly WildId[]).includes(id);
      const show = isMeadow || wildVisible(id, tamedList, stages);
      slot.li.hidden = !show;
      if (!show) continue;
      visible++;
      if (isTamed) tamedVisible++;
      slot.li.classList.toggle('is-tamed', isTamed);
      slot.img.src = wild.portrait;
      slot.name.textContent = isTamed ? wild.name : '???';
      slot.li.setAttribute('aria-label', isTamed ? `${wild.name}, tamed` : `${wild.name}, not yet tamed`);
      slot.badge.innerHTML = isTamed ? icon('star') : icon('lock');
      slot.status.hidden = !isTamed;
    }
    this.countEl.textContent = `${tamedVisible} / ${visible} tamed`;
    const list = this.layer.querySelector('.wild-list') as HTMLElement | null;
    list?.classList.toggle('is-many', visible > 4);
    list?.classList.toggle('is-crowded', visible > 12);
    const { earned, fresh } = options.badges ?? { earned: 0, fresh: 0 };
    (this.bookBtn.querySelector('b') as HTMLElement).textContent = `${earned}/${OPEN_BADGES.length}`;
    const freshEl = this.bookBtn.querySelector('.title-book-new') as HTMLElement;
    freshEl.hidden = fresh === 0;
    freshEl.textContent = `${fresh} new`;
    this.tutorialNote.hidden = !!options.tutorialDone;
    (this.saveBtn.querySelector('span') as HTMLElement).textContent = options.tutorialDone
      ? 'Back up or move your save'
      : 'Played before? Bring your save';
    this.layer.hidden = false;
    this.layer.classList.remove('is-leaving');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    placeLogoGems(this.logo);
    this.mouseClickGuardUntil = performance.now() + 140;
    this.playBtn.focus({ preventScroll: true });

    this.keyHandler = (e: KeyboardEvent) => {
      if (isGateKeyEvent(e)) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          this.moveFocus(e.shiftKey ? -1 : 1, true);
        }
        return;
      }
      const key = e.key;
      const lower = key.toLowerCase();
      if (
        lower === 'arrowleft' ||
        lower === 'arrowright' ||
        lower === 'arrowup' ||
        lower === 'arrowdown' ||
        lower === 'a' ||
        lower === 'd' ||
        lower === 'w' ||
        lower === 's'
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (lower === 'arrowleft' || lower === 'arrowup' || lower === 'a' || lower === 'w') {
          this.moveFocus(-1);
        } else {
          this.moveFocus(1);
        }
        return;
      }
      if (lower === 'j' || key === 'Enter' || key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.activateFocused();
      }
    };
    document.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((a) => {
      if (a === 'select' || a === 'start') {
        if (a === 'select') this.activateFocused();
        else this.finish('play');
      } else if (a === 'left' || a === 'up' || a === 'lb') {
        this.moveFocus(-1);
      } else if (a === 'right' || a === 'down' || a === 'rb') {
        this.moveFocus(1);
      }
    });

    return new Promise<TitleAction>((resolve) => {
      this.resolve = resolve;
    });
  }

  /** Someone's team that came in through a visit link. */
  setVisitor(visitor: Visitor | null): void {
    this.visitorEl.hidden = !visitor;
    if (!visitor) return;
    (this.visitorEl.querySelector('.title-visitor-faces') as HTMLElement).innerHTML = visitor.team
      .map((id) => {
        const p = PLAYABLES[id];
        return `<span style="--el-pale:${elementInfo(p.element).pale}"><img src="${p.portrait}" alt="" draggable="false"></span>`;
      })
      .join('');
    (this.visitorEl.querySelector('strong') as HTMLElement).textContent = `${visitor.name}'s team is visiting`;
    const badges = `${visitor.badges} ${visitor.badges === 1 ? 'badge' : 'badges'}`;
    (this.visitorEl.querySelector('.title-visitor-text span') as HTMLElement).textContent = visitor.title
      ? `${visitor.title} · ${badges}`
      : visitor.badges > 0
        ? badges
        : 'They have just set out';
  }

  private moveFocus(by: number, around = false): void {
    const all = [this.playBtn, this.tutorialBtn, this.bookBtn, this.saveBtn];
    const at = Math.max(0, all.indexOf(document.activeElement as HTMLButtonElement)) + by;
    const to = around ? (at + all.length) % all.length : Math.min(all.length - 1, Math.max(0, at));
    all[to]!.focus({ preventScroll: true });
  }

  private activateFocused(): void {
    if (document.activeElement === this.tutorialBtn) this.finish('tutorial');
    else if (document.activeElement === this.bookBtn) this.finish('book');
    else if (document.activeElement === this.saveBtn) this.finish('save');
    else this.finish('play');
  }

  private finish(action: TitleAction): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    const pressed = { play: this.playBtn, tutorial: this.tutorialBtn, book: this.bookBtn, save: this.saveBtn }[action];
    pressed.classList.add('is-pressed');
    this.layer.classList.remove('is-open');
    this.layer.classList.add('is-leaving');
    window.setTimeout(() => {
      pressed.classList.remove('is-pressed');
      if (!this.resolve && !this.layer.classList.contains('is-open')) {
        this.layer.hidden = true;
        this.layer.classList.remove('is-leaving');
      }
    }, 180);
    resolve(action);
  }
}
