import type { StageId, WildId } from '../core/contracts.ts';
import { CAVE_WILD_ORDER, EMBER_WILD_ORDER, MEADOW_WILD_ORDER, WILDS, WILD_ORDER } from './data.ts';
import { formatTime } from './format.ts';
import { createPadListener } from './gamepad.ts';
import { isGateKeyEvent } from './gate.ts';
import { icon, gemMarkup } from './icons.ts';
import { keysFor, type KeyMode } from './keys.ts';
import { placeLogoGems, logoMarkup } from './logo.ts';

function controlsMarkup(mode: KeyMode): string {
  const k = keysFor(mode);
  const caps = (labels: string[]) =>
    labels.map((l) => `<kbd class="keycap${l.length > 2 ? ' wide' : ''}">${l}</kbd>`).join('');
  if (mode === 'touch') {
    return `
      <div class="ctrl-item"><span class="keys">${caps(k.move)}</span><span class="ctrl-label">Move</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.attack)}</span><span class="ctrl-label">Attack · hold</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.abilities)}</span><span class="ctrl-label">Abilities</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.dodge)}</span><span class="ctrl-label">Dodge</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.swapNext)}</span><span class="ctrl-label">Swap familiar</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.tame)}</span><span class="ctrl-label">Hold to tame</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.pause)}</span><span class="ctrl-label">Pause</span></div>`;
  }
  if (mode === 'auto') {
    return `
      <div class="ctrl-item"><span class="keys">${caps(k.move)}</span><span class="ctrl-label">Move</span></div>
      <div class="ctrl-item"><span class="keys">${caps(k.attack)}</span><span class="ctrl-label">Attack · hold</span></div>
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
    <div class="ctrl-item"><span class="keys"><kbd class="keycap wide">Click</kbd><kbd class="keycap wide">hold</kbd></span><span class="ctrl-label">Attack chain</span></div>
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
  private bestEl: HTMLElement;
  private countEl: HTMLElement;
  private controlsGrid: HTMLElement;
  private controlsNoteEl: HTMLElement;
  private slots = new Map<
    WildId,
    { li: HTMLElement; img: HTMLImageElement; name: HTMLElement; badge: HTMLElement; status: HTMLElement }
  >();
  private resolve: ((action: 'play' | 'tutorial') => void) | null = null;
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
    this.layer.setAttribute('aria-label', 'Arcane Familiars: Skybound Meadow title screen');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="title-scrim" aria-hidden="true"></div>
      <div class="title-col">
        <div class="title-logo-wrap">${logoMarkup('title')}</div>
        <div class="title-subtitle" aria-hidden="true">
          <span class="subtitle-tail left"></span>
          <span class="subtitle-body">${icon('sparkle', 'sub-spark')}Skybound Meadow${icon('sparkle', 'sub-spark')}</span>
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
            </div>
            <span class="title-tutorial-note" data-testid="title-tutorial-note" hidden>${icon('leaf')} Starts with a short tutorial</span>
          </div>
          <div class="title-best" data-testid="title-best-time">
            <span class="best-icon">${icon('clock')}</span>
            <span class="best-text"><small>Best run</small><strong>--:--</strong></span>
          </div>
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
        ${gemMarkup(null, 'credits-gem')} A little storybook adventure · Fonts: Fredoka, DM Sans &amp; JetBrains Mono (OFL)
      </div>
    `;

    this.playBtn = this.layer.querySelector('[data-testid="title-play"]') as HTMLButtonElement;
    this.tutorialBtn = this.layer.querySelector('[data-testid="title-tutorial"]') as HTMLButtonElement;
    this.tutorialNote = this.layer.querySelector('[data-testid="title-tutorial-note"]') as HTMLElement;
    this.bestEl = this.layer.querySelector('[data-testid="title-best-time"]') as HTMLElement;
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
    if (mode !== 'auto' && mode !== 'mouse' && mode !== 'touch') return;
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
    bestSeconds: number | null;
    tutorialDone: boolean;
    unlockedStages?: readonly StageId[];
  }): Promise<'play' | 'tutorial'> {
    if (this.resolve) this.finish('play');
    const tamed = new Set(options.tamed);
    const caveIds = CAVE_WILD_ORDER;
    const emberIds = EMBER_WILD_ORDER;
    const cavesUnlocked = caveIds.some((id) => tamed.has(id));
    const emberUnlocked = (options.unlockedStages ?? []).includes('ember') || emberIds.some((id) => tamed.has(id));
    let visible = 0;
    let tamedVisible = 0;
    for (const id of WILD_ORDER) {
      const slot = this.slots.get(id)!;
      const wild = WILDS[id];
      const isTamed = tamed.has(id);
      const isMeadow = (MEADOW_WILD_ORDER as readonly WildId[]).includes(id);
      const isCave = (caveIds as readonly WildId[]).includes(id);
      const isEmber = (emberIds as readonly WildId[]).includes(id);
      const show = isMeadow || (cavesUnlocked && isCave) || (emberUnlocked && isEmber);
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
    const strong = this.bestEl.querySelector('strong') as HTMLElement;
    if (options.bestSeconds != null) {
      strong.textContent = formatTime(options.bestSeconds);
      strong.classList.remove('is-empty');
    } else {
      strong.textContent = 'No run yet';
      strong.classList.add('is-empty');
    }
    this.tutorialNote.hidden = !!options.tutorialDone;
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
          const next = document.activeElement === this.playBtn ? this.tutorialBtn : this.playBtn;
          next.focus({ preventScroll: true });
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
          this.playBtn.focus({ preventScroll: true });
        } else {
          this.tutorialBtn.focus({ preventScroll: true });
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
        if (a === 'select' && document.activeElement === this.tutorialBtn) this.finish('tutorial');
        else this.finish('play');
      } else if (a === 'left' || a === 'up' || a === 'lb') {
        this.playBtn.focus({ preventScroll: true });
      } else if (a === 'right' || a === 'down' || a === 'rb') {
        this.tutorialBtn.focus({ preventScroll: true });
      }
    });

    return new Promise<'play' | 'tutorial'>((resolve) => {
      this.resolve = resolve;
    });
  }

  private activateFocused(): void {
    if (document.activeElement === this.tutorialBtn) this.finish('tutorial');
    else this.finish('play');
  }

  private finish(action: 'play' | 'tutorial'): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    const pressed = action === 'tutorial' ? this.tutorialBtn : this.playBtn;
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
