import { isKeyMode } from './keys.ts';
import type { AimMode, Boon, ComboEntry, PlayableId, Settings, StageId } from '../core/contracts.ts';
import type { KeyMode } from './keys.ts';
import { cloneSettings, focusableIn } from './dom.ts';
import { createPadListener, type PadAction } from './gamepad.ts';
import { gemMarkup, icon } from './icons.ts';
import { clamp } from './format.ts';
import { guideBackButtonMarkup, guideMarkup } from './guide.ts';
import { STARTER_ORDER, elementInfo } from './data.ts';
import { boonIconName, RARITY_LABEL } from './boonMeta.ts';
import { buildComboBook, comboCountLabel } from './combo-logic.ts';
import { pauseSubtitle } from './stage-meta.ts';

type PauseResult = { action: 'resume' | 'restart' | 'title'; settings: Settings };

const AIM_MODES: readonly AimMode[] = ['auto', 'manual', 'mouse'];

function aimNote(mode: AimMode, touch: boolean): string {
  if (mode === 'auto') return 'Attacks turn to the best nearby foe.';
  if (mode === 'mouse') return 'Attacks go toward the cursor.';
  return touch
    ? 'Face your foe, or drag Attack to aim.'
    : 'Attacks go where you face. A gamepad’s right stick aims too.';
}

export class PauseScreen {
  readonly layer: HTMLElement;
  private card: HTMLElement;
  private viewMain: HTMLElement;
  private viewGuide: HTMLElement;
  private guideBody: HTMLElement;
  private resumeBtn: HTMLButtonElement;
  private guideBtn: HTMLButtonElement;
  private backBtn: HTMLButtonElement;
  private music: HTMLInputElement;
  private sfx: HTMLInputElement;
  private musicVal: HTMLElement;
  private sfxVal: HTMLElement;
  private aimBtns: Record<AimMode, HTMLButtonElement>;
  private aimNote: HTMLElement;
  private shakeBtn: HTMLButtonElement;
  private stickBtn: HTMLButtonElement;
  private holdBtn: HTMLButtonElement;
  private qualityBtn: HTMLButtonElement;
  private fullscreenBtn: HTMLButtonElement;
  private fullscreenLabel: HTMLElement;
  private subEl: HTMLElement;
  private boonsList: HTMLElement;
  private pauseSide: HTMLElement;
  private combosSection: HTMLElement;
  private combosCount: HTMLElement;
  private combosGrid: HTMLElement;
  private boons: Boon[] = [];
  private combos: ComboEntry[] | undefined = undefined;
  private settings: Settings = {
    music: 0.7,
    sfx: 0.8,
    shake: true,
    quality: 'high',
    aim: 'auto',
    fixedStick: false,
    holdRepeats: false,
  };
  private guideMode: KeyMode = 'auto';
  private team: PlayableId[] = [...STARTER_ORDER];
  private view: 'main' | 'guide' = 'main';
  private resolve: ((r: PauseResult) => void) | null = null;
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private fullscreenHandler: (() => void) | null = null;
  onSettingsChanged: ((settings: Settings) => void) | null = null;
  onExitFullscreen: (() => void) | null = null;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer pause-layer';
    this.layer.dataset.testid = 'pause-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'pause-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="pause-scrim" aria-hidden="true"></div>
      <div class="card pause-card">
        <div class="pause-tape" aria-hidden="true"></div>
        <div class="pause-view pause-view-main">
          <div class="pause-main-grid">
            <div class="pause-top">
          <div class="pause-head-row">
            <span class="pause-orn left" aria-hidden="true">${icon('leaf')}</span>
            <h1 class="pause-heading" id="pause-heading">Paused</h1>
            <span class="pause-orn right" aria-hidden="true">${icon('sparkle')}</span>
          </div>
          <p class="pause-sub">Take a breath. The meadow will wait.</p>
          <svg class="pause-sprig" viewBox="0 0 120 90" aria-hidden="true">
            <path d="M112 84C86 74 62 58 42 34" fill="none" stroke="#2F8F6B" stroke-width="4" stroke-linecap="round"/>
            <path d="M96 76c-4-12 2-22 14-26 1 12-4 21-14 26z" fill="#7BC950" stroke="#1E1B4B" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M78 64c-12 2-21-4-24-16 12-1 20 5 24 16z" fill="#59B45C" stroke="#1E1B4B" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M62 50c-4-11 1-20 12-24 1 11-4 20-12 24z" fill="#7BC950" stroke="#1E1B4B" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M48 38c-10 1-17-4-20-14 10-1 17 4 20 14z" fill="#59B45C" stroke="#1E1B4B" stroke-width="2.2" stroke-linejoin="round"/>
            <circle cx="34" cy="28" r="5" fill="#F472B6" stroke="#1E1B4B" stroke-width="2"/>
          </svg>
          <div class="pause-actions">
            <button type="button" class="btn btn-primary pause-resume" data-testid="pause-resume">
              <span class="btn-ico">${icon('play')}</span><span>Resume</span>
            </button>
            <div class="pause-secondary">
              <button type="button" class="btn btn-soft" data-testid="pause-guide"><span class="btn-ico">${icon('book')}</span><span>Guide</span></button>
              <button type="button" class="btn btn-soft" data-testid="pause-restart"><span class="btn-ico">${icon('restart')}</span><span>Restart</span></button>
              <button type="button" class="btn btn-soft" data-testid="pause-title"><span class="btn-ico">${icon('home')}</span><span>Title</span></button>
            </div>
          </div>
            </div>
            <div class="pause-side">
              <aside class="pause-boons" data-testid="pause-boons" aria-label="Your power-ups">
                <h2 class="pause-boons-title">${icon('sparkle')} Your power-ups</h2>
                <ul class="pause-boon-list"></ul>
              </aside>
              <section class="pause-combos" data-testid="pause-combos" aria-label="Reaction book" hidden>
                <div class="pause-combos-head">
                  <h2 class="pause-boons-title">${icon('book')} Reaction book</h2>
                  <span class="pause-combos-count" data-testid="combo-count">0 of 10 found</span>
                </div>
                <ul class="combo-grid"></ul>
              </section>
            </div>
          <div class="settings-block">
            <div class="settings-head">
              <span>Settings</span>
              <span class="head-squiggle" aria-hidden="true"><svg viewBox="0 0 90 12"><path d="M2 8c9-8 16-8 25 0s16 8 25 0 16-8 25 0 8 5 11 1" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></span>
            </div>
            <div class="setting-row">
              <label class="setting-label" for="af-music">${icon('music')} Music</label>
              <div class="slider-wrap">
                <input id="af-music" class="slider" type="range" min="0" max="100" step="1" value="70" data-testid="settings-music">
                <span class="slider-val" data-val="music">70%</span>
              </div>
            </div>
            <div class="setting-row">
              <label class="setting-label" for="af-sfx">${icon('volume')} Sound effects</label>
              <div class="slider-wrap">
                <input id="af-sfx" class="slider" type="range" min="0" max="100" step="1" value="80" data-testid="settings-sfx">
                <span class="slider-val" data-val="sfx">80%</span>
              </div>
            </div>
            <div class="setting-row aim-row">
              <span class="setting-label" id="af-aim-label">${icon('crosshair')} Aim</span>
              <div class="aim-toggle" role="radiogroup" aria-labelledby="af-aim-label" data-testid="settings-aim">
                <button type="button" class="aim-btn is-on" role="radio" aria-checked="true" data-aim="auto" data-testid="settings-aim-auto">Auto</button>
                <button type="button" class="aim-btn" role="radio" aria-checked="false" data-aim="manual" data-testid="settings-aim-manual">Manual</button>
                <button type="button" class="aim-btn" role="radio" aria-checked="false" data-aim="mouse" data-testid="settings-aim-mouse">Mouse</button>
              </div>
              <p class="aim-note" aria-live="polite"></p>
            </div>
            <div class="setting-row toggle-row">
              <span class="setting-label">${icon('sword')} Hold to repeat</span>
              <button type="button" class="switch" role="switch" aria-checked="false" aria-label="Hold to repeat attacks" data-testid="settings-hold">
                <span class="switch-text">Off</span><span class="switch-track"><span class="switch-knob"></span></span>
              </button>
            </div>
            <div class="setting-row toggle-row stick-row">
              <span class="setting-label">${icon('gamepad')} Fixed joystick</span>
              <button type="button" class="switch" role="switch" aria-checked="false" aria-label="Fixed joystick" data-testid="settings-stick">
                <span class="switch-text">Off</span><span class="switch-track"><span class="switch-knob"></span></span>
              </button>
            </div>
            <div class="setting-row toggle-row">
              <span class="setting-label">${icon('dodge')} Screen shake</span>
              <button type="button" class="switch is-on" role="switch" aria-checked="true" aria-label="Screen shake" data-testid="settings-shake">
                <span class="switch-text">On</span><span class="switch-track"><span class="switch-knob"></span></span>
              </button>
            </div>
            <div class="setting-row toggle-row">
              <span class="setting-label">${icon('sparkle')} Quality</span>
              <button type="button" class="switch is-on" role="switch" aria-checked="true" aria-label="High quality graphics" data-testid="settings-quality">
                <span class="switch-text">High</span><span class="switch-track"><span class="switch-knob"></span></span>
              </button>
            </div>
            <button type="button" class="btn btn-soft fullscreen-btn" data-testid="pause-fullscreen">
              <span class="btn-ico">${icon('fullscreen')}</span><span class="fs-label">Fullscreen</span>
            </button>
          </div>
          </div>
        </div>
        <div class="pause-view pause-view-guide" hidden>
          <div class="guide-head">
            ${guideBackButtonMarkup()}
            <div class="guide-title-wrap">
              <span class="guide-kicker">Paused · Field notes</span>
              <h1 class="pause-heading" id="guide-heading">Field Guide</h1>
            </div>
            <span class="guide-head-orn" aria-hidden="true">${icon('leaf')}</span>
          </div>
          <div class="guide-body"></div>
        </div>
      </div>`;

    this.card = this.layer.querySelector('.pause-card') as HTMLElement;
    this.viewMain = this.layer.querySelector('.pause-view-main') as HTMLElement;
    this.viewGuide = this.layer.querySelector('.pause-view-guide') as HTMLElement;
    this.guideBody = this.layer.querySelector('.guide-body') as HTMLElement;
    this.resumeBtn = this.layer.querySelector('[data-testid="pause-resume"]') as HTMLButtonElement;
    this.guideBtn = this.layer.querySelector('[data-testid="pause-guide"]') as HTMLButtonElement;
    this.backBtn = this.layer.querySelector('[data-testid="guide-back"]') as HTMLButtonElement;
    this.music = this.layer.querySelector('[data-testid="settings-music"]') as HTMLInputElement;
    this.sfx = this.layer.querySelector('[data-testid="settings-sfx"]') as HTMLInputElement;
    this.musicVal = this.layer.querySelector('[data-val="music"]') as HTMLElement;
    this.sfxVal = this.layer.querySelector('[data-val="sfx"]') as HTMLElement;
    const aimBtn = (mode: AimMode): HTMLButtonElement =>
      this.layer.querySelector(`[data-aim="${mode}"]`) as HTMLButtonElement;
    this.aimBtns = { auto: aimBtn('auto'), manual: aimBtn('manual'), mouse: aimBtn('mouse') };
    this.aimNote = this.layer.querySelector('.aim-note') as HTMLElement;
    this.shakeBtn = this.layer.querySelector('[data-testid="settings-shake"]') as HTMLButtonElement;
    this.stickBtn = this.layer.querySelector('[data-testid="settings-stick"]') as HTMLButtonElement;
    this.holdBtn = this.layer.querySelector('[data-testid="settings-hold"]') as HTMLButtonElement;
    this.qualityBtn = this.layer.querySelector('[data-testid="settings-quality"]') as HTMLButtonElement;
    this.fullscreenBtn = this.layer.querySelector('[data-testid="pause-fullscreen"]') as HTMLButtonElement;
    this.fullscreenLabel = this.fullscreenBtn.querySelector('.fs-label') as HTMLElement;
    this.subEl = this.layer.querySelector('.pause-sub') as HTMLElement;
    this.boonsList = this.layer.querySelector('.pause-boon-list') as HTMLElement;
    this.pauseSide = this.layer.querySelector('.pause-side') as HTMLElement;
    this.combosSection = this.layer.querySelector('.pause-combos') as HTMLElement;
    this.combosCount = this.layer.querySelector('.pause-combos-count') as HTMLElement;
    this.combosGrid = this.layer.querySelector('.combo-grid') as HTMLElement;

    this.resumeBtn.addEventListener('click', () => this.close('resume'));
    (this.layer.querySelector('[data-testid="pause-restart"]') as HTMLButtonElement).addEventListener('click', () =>
      this.close('restart')
    );
    (this.layer.querySelector('[data-testid="pause-title"]') as HTMLButtonElement).addEventListener('click', () =>
      this.close('title')
    );
    this.guideBtn.addEventListener('click', () => this.openGuide());
    this.backBtn.addEventListener('click', () => this.backToMain());

    this.music.addEventListener('input', () => {
      this.settings.music = clamp(Number(this.music.value) / 100, 0, 1);
      this.syncSliders();
      this.notify();
    });
    this.sfx.addEventListener('input', () => {
      this.settings.sfx = clamp(Number(this.sfx.value) / 100, 0, 1);
      this.syncSliders();
      this.notify();
    });
    for (const mode of AIM_MODES) this.aimBtns[mode].addEventListener('click', () => this.setAim(mode));
    this.shakeBtn.addEventListener('click', () => {
      this.settings.shake = !this.settings.shake;
      this.applySettings();
      this.notify();
    });
    this.stickBtn.addEventListener('click', () => {
      this.settings.fixedStick = !this.settings.fixedStick;
      this.applySettings();
      this.notify();
    });
    this.holdBtn.addEventListener('click', () => {
      this.settings.holdRepeats = !this.settings.holdRepeats;
      this.applySettings();
      this.notify();
    });
    this.qualityBtn.addEventListener('click', () => {
      this.settings.quality = this.settings.quality === 'high' ? 'low' : 'high';
      this.applySettings();
      this.notify();
    });
    this.fullscreenBtn.addEventListener('click', () => {
      void this.toggleFullscreen();
    });
  }

  private activeView(): HTMLElement {
    return this.view === 'guide' ? this.viewGuide : this.viewMain;
  }

  private notify(): void {
    this.onSettingsChanged?.(cloneSettings(this.settings));
  }

  private syncSliders(): void {
    const set = (input: HTMLInputElement, valEl: HTMLElement, value: number, color: string) => {
      const pct = Math.round(clamp(value, 0, 1) * 100);
      input.value = String(pct);
      input.style.setProperty('--pct', `${pct}%`);
      input.style.setProperty('--slider-color', color);
      valEl.textContent = `${pct}%`;
    };
    set(this.music, this.musicVal, this.settings.music, '#7C5CFC');
    set(this.sfx, this.sfxVal, this.settings.sfx, '#2DD4BF');
  }

  private isTouch(): boolean {
    return !!this.layer.closest('.is-touch');
  }

  /** There is no cursor on touch, so Mouse is not offered and behaves like Auto. */
  private shownAim(): AimMode {
    return this.settings.aim === 'mouse' && this.isTouch() ? 'auto' : this.settings.aim;
  }

  private applyAim(): void {
    const touch = this.isTouch();
    const aim = this.shownAim();
    for (const mode of AIM_MODES) {
      const btn = this.aimBtns[mode];
      btn.classList.toggle('is-on', mode === aim);
      btn.setAttribute('aria-checked', String(mode === aim));
      btn.tabIndex = 0;
      btn.hidden = mode === 'mouse' && touch;
    }
    this.aimNote.textContent = aimNote(aim, touch);
  }

  private stepAim(dir: -1 | 1): void {
    const modes = AIM_MODES.filter((mode) => !this.aimBtns[mode].hidden);
    const at = modes.indexOf(this.shownAim());
    const mode = modes[Math.max(0, Math.min(modes.length - 1, at + dir))]!;
    this.setAim(mode);
    this.aimBtns[mode].focus({ preventScroll: true });
  }

  private applySettings(): void {
    this.syncSliders();
    this.applyAim();
    const shakeOn = this.settings.shake;
    this.shakeBtn.classList.toggle('is-on', shakeOn);
    this.shakeBtn.setAttribute('aria-checked', String(shakeOn));
    (this.shakeBtn.querySelector('.switch-text') as HTMLElement).textContent = shakeOn ? 'On' : 'Off';
    const fixed = this.settings.fixedStick;
    this.stickBtn.classList.toggle('is-on', fixed);
    this.stickBtn.setAttribute('aria-checked', String(fixed));
    (this.stickBtn.querySelector('.switch-text') as HTMLElement).textContent = fixed ? 'On' : 'Off';
    const repeats = this.settings.holdRepeats;
    this.holdBtn.classList.toggle('is-on', repeats);
    this.holdBtn.setAttribute('aria-checked', String(repeats));
    (this.holdBtn.querySelector('.switch-text') as HTMLElement).textContent = repeats ? 'On' : 'Off';
    const high = this.settings.quality === 'high';
    this.qualityBtn.classList.toggle('is-on', high);
    this.qualityBtn.setAttribute('aria-checked', String(high));
    (this.qualityBtn.querySelector('.switch-text') as HTMLElement).textContent = high ? 'High' : 'Low';
    this.qualityBtn.setAttribute('aria-label', `Quality: ${high ? 'High' : 'Low'}`);
    this.syncFullscreenLabel();
  }

  private setAim(mode: AimMode): void {
    if (this.settings.aim === mode) {
      this.applyAim();
      return;
    }
    this.settings.aim = mode;
    this.guideMode = this.layer.closest('.is-touch') ? 'touch' : mode;
    this.applyAim();
    if (this.view === 'guide') this.renderGuide();
    this.notify();
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    if (this.guideMode === mode) return;
    this.guideMode = mode;
    if (this.view === 'guide') this.renderGuide();
  }

  private renderCombos(): void {
    if (this.combos === undefined) {
      this.combosSection.hidden = true;
      this.combosGrid.innerHTML = '';
      this.combosSection.remove();
      return;
    }
    if (!this.combosSection.parentElement) this.pauseSide.appendChild(this.combosSection);
    this.combosSection.hidden = false;
    const book = buildComboBook(this.combos);
    this.combosCount.textContent = comboCountLabel(book.found, book.total);
    this.combosGrid.innerHTML = '';
    for (const entry of book.slots) {
      const li = document.createElement('li');
      li.className = `combo-slot${entry.found ? ' is-found' : ''}`;
      li.dataset.comboId = entry.id;
      li.dataset.found = String(entry.found);
      li.dataset.testid = `combo-slot-${entry.id}`;
      const [a, b] = entry.elements;
      const elems = `<span class="combo-elems" aria-hidden="true">${gemMarkup(a)}<span class="combo-plus">+</span>${gemMarkup(b)}</span>`;
      if (entry.found) {
        li.innerHTML = `${elems}<span class="combo-info"><strong class="combo-name"></strong><span class="combo-desc"></span></span>`;
        (li.querySelector('.combo-name') as HTMLElement).textContent = entry.name;
        (li.querySelector('.combo-desc') as HTMLElement).textContent = entry.description;
        li.setAttribute(
          'aria-label',
          `${elementInfo(a).label} plus ${elementInfo(b).label}: ${entry.name}. ${entry.description}`
        );
      } else {
        li.innerHTML = `${elems}<span class="combo-info"><strong class="combo-name combo-unknown">Not found yet</strong></span>`;
        li.setAttribute('aria-label', `${elementInfo(a).label} plus ${elementInfo(b).label}. Not found yet.`);
      }
      this.combosGrid.appendChild(li);
    }
  }

  private renderBoons(): void {
    this.boonsList.innerHTML = '';
    if (this.boons.length === 0) {
      const li = document.createElement('li');
      li.className = 'pause-boon-empty';
      li.textContent = 'None yet. Clear an islet to choose a power-up.';
      this.boonsList.appendChild(li);
      return;
    }
    for (const boon of this.boons) {
      const info = elementInfo(boon.element);
      const li = document.createElement('li');
      li.className = 'pause-boon';
      li.dataset.boonId = boon.id;
      li.dataset.rarity = boon.rarity;
      li.dataset.testid = `pause-boon-${boon.id}`;
      li.style.setProperty('--el', info.color);
      li.style.setProperty('--el-hi', info.light);
      li.style.setProperty('--el-dark', info.dark);
      li.style.setProperty('--el-pale', info.pale);
      li.innerHTML = `<span class="pause-boon-ico" aria-hidden="true">${icon(boonIconName(boon.id))}</span>
        <div class="pause-boon-info">
          <div class="pause-boon-head">
            <strong class="pause-boon-name"></strong>
            <span class="pause-boon-rarity"></span>
          </div>
          <p class="pause-boon-desc"></p>
        </div>`;
      (li.querySelector('.pause-boon-name') as HTMLElement).textContent = boon.name;
      (li.querySelector('.pause-boon-rarity') as HTMLElement).textContent =
        `${RARITY_LABEL[boon.rarity] ?? 'Common'} · ${info.label}`;
      (li.querySelector('.pause-boon-desc') as HTMLElement).textContent = boon.description;
      li.setAttribute(
        'aria-label',
        `${boon.name}, ${RARITY_LABEL[boon.rarity] ?? 'Common'} ${info.label} power-up. ${boon.description}`
      );
      this.boonsList.appendChild(li);
    }
  }

  private renderGuide(): void {
    this.guideBody.innerHTML = guideMarkup(this.guideMode, this.team);
  }

  /** Short phone screens have one row of buttons, so Fullscreen joins them; elsewhere it closes the settings. */
  private placeFullscreen(): void {
    const short = this.isTouch() && window.matchMedia('(max-height: 520px)').matches;
    const home = this.layer.querySelector(short ? '.pause-secondary' : '.settings-block') as HTMLElement;
    if (this.fullscreenBtn.parentElement !== home) home.appendChild(this.fullscreenBtn);
  }

  private syncFullscreenLabel(): void {
    const active = !!document.fullscreenElement;
    this.fullscreenLabel.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        this.onExitFullscreen?.();
        await document.exitFullscreen();
      } else await document.documentElement.requestFullscreen();
    } catch {
      // Fullscreen can be refused by browser policy; leave the button as is.
    }
    this.syncFullscreenLabel();
  }

  show(
    settings: Settings,
    team: PlayableId[] = STARTER_ORDER,
    boons: Boon[] = [],
    combos?: ComboEntry[],
    stage: StageId = 'meadow'
  ): Promise<PauseResult> {
    if (this.resolve) {
      const result: PauseResult = { action: 'resume', settings: cloneSettings(this.settings) };
      this.close('resume');
      return Promise.resolve(result);
    }
    this.settings = cloneSettings(settings);
    this.team = Array.isArray(team) && team.length > 0 ? team.slice(0, 3) : [...STARTER_ORDER];
    this.boons = Array.isArray(boons) ? boons.slice() : [];
    this.combos = Array.isArray(combos) ? combos.slice(0, 10) : undefined;
    this.subEl.textContent = pauseSubtitle(stage);
    this.guideMode = this.layer.closest('.is-touch') ? 'touch' : this.settings.aim;
    this.view = 'main';
    this.viewMain.hidden = false;
    this.viewGuide.hidden = true;
    this.card.classList.remove('is-guide');
    this.layer.setAttribute('aria-labelledby', 'pause-heading');
    this.applySettings();
    this.renderBoons();
    this.renderCombos();
    this.renderGuide();
    this.card.scrollTop = 0;
    this.layer.hidden = false;
    this.layer.classList.remove('is-leaving');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.resumeBtn.focus({ preventScroll: true });

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.moveFocus(e.shiftKey ? -1 : 1);
        return;
      }
      const key = e.key;
      const lower = key.toLowerCase();
      if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (this.view === 'guide') this.backToMain();
        else this.close('resume');
        return;
      }
      const view = this.activeView();
      const activeEl = document.activeElement as HTMLElement | null;
      const active = activeEl && view.contains(activeEl) ? activeEl : null;

      if (active instanceof HTMLInputElement && active.type === 'range') {
        if (lower === 'arrowleft' || lower === 'a') {
          e.preventDefault();
          e.stopPropagation();
          this.adjustRange(active, -5);
          return;
        }
        if (lower === 'arrowright' || lower === 'd') {
          e.preventDefault();
          e.stopPropagation();
          this.adjustRange(active, 5);
          return;
        }
      }
      const isAimBtn = !!active && active.classList.contains('aim-btn');
      if (isAimBtn && (lower === 'arrowleft' || lower === 'a' || lower === 'arrowright' || lower === 'd')) {
        e.preventDefault();
        e.stopPropagation();
        this.stepAim(lower === 'arrowleft' || lower === 'a' ? -1 : 1);
        return;
      }
      const prev = lower === 'arrowup' || lower === 'arrowleft' || lower === 'w' || lower === 'a';
      const next = lower === 'arrowdown' || lower === 'arrowright' || lower === 's' || lower === 'd';
      if (prev || next) {
        e.preventDefault();
        e.stopPropagation();
        this.moveFocus(prev ? -1 : 1);
        return;
      }
      if (lower === 'j' || key === 'Enter' || key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          if (active instanceof HTMLButtonElement) active.click();
          else if (!active) {
            if (this.view === 'guide') this.backBtn.click();
            else this.resumeBtn.click();
          }
        }
      }
    };
    document.addEventListener('keydown', this.keyHandler, true);

    this.placeFullscreen();
    this.fullscreenHandler = () => this.syncFullscreenLabel();
    document.addEventListener('fullscreenchange', this.fullscreenHandler);

    this.stopPad = createPadListener((a) => this.onPad(a));

    return new Promise<PauseResult>((resolve) => {
      this.resolve = resolve;
    });
  }

  private adjustRange(input: HTMLInputElement, delta: number): void {
    const next = clamp(Number(input.value) + delta, 0, 100);
    if (String(next) === input.value) return;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  private moveFocus(dir: number): void {
    const items = focusableIn(this.activeView());
    if (items.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const idx = active ? items.indexOf(active) : -1;
    const next = idx < 0 ? (dir > 0 ? 0 : items.length - 1) : (idx + dir + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  }

  private openGuide(): void {
    this.view = 'guide';
    this.viewMain.hidden = true;
    this.viewGuide.hidden = false;
    this.card.classList.add('is-guide');
    this.layer.setAttribute('aria-labelledby', 'guide-heading');
    this.renderGuide();
    this.card.scrollTop = 0;
    this.backBtn.focus({ preventScroll: true });
  }

  private backToMain(): void {
    this.view = 'main';
    this.viewGuide.hidden = true;
    this.viewMain.hidden = false;
    this.card.classList.remove('is-guide');
    this.layer.setAttribute('aria-labelledby', 'pause-heading');
    this.card.scrollTop = 0;
    this.guideBtn.focus({ preventScroll: true });
  }

  private onPad(action: PadAction): void {
    if (this.view === 'guide') {
      if (action === 'back' || action === 'start' || action === 'select') {
        this.backToMain();
      }
      return;
    }
    if (action === 'back' || action === 'start') {
      this.close('resume');
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    if (action === 'down' || action === 'up' || action === 'lb' || action === 'rb') {
      const dir = action === 'up' || action === 'lb' ? -1 : 1;
      this.moveFocus(dir);
      return;
    }
    if (action === 'select') {
      if (!active || active === this.layer || active === this.card) {
        this.close('resume');
      } else if (active instanceof HTMLButtonElement) {
        active.click();
      }
      return;
    }
    if (action === 'left' || action === 'right') {
      if (active instanceof HTMLInputElement && active.type === 'range') {
        this.adjustRange(active, action === 'right' ? 5 : -5);
      } else if (active instanceof HTMLButtonElement && active.classList.contains('aim-btn')) {
        this.stepAim(action === 'left' ? -1 : 1);
      } else if (active instanceof HTMLButtonElement && active.classList.contains('switch')) {
        active.click();
      }
    }
  }

  private close(action: PauseResult['action']): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.fullscreenHandler) document.removeEventListener('fullscreenchange', this.fullscreenHandler);
    this.fullscreenHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    const result: PauseResult = { action, settings: cloneSettings(this.settings) };
    this.layer.classList.remove('is-open');
    this.layer.hidden = true;
    resolve(result);
  }
}
