import type { StageCard, StageId } from '../core/contracts.ts';
import type { KeyMode } from './keys.ts';
import { WILDS } from './data.ts';
import { formatTime } from './format.ts';
import { createPadListener } from './gamepad.ts';
import { icon } from './icons.ts';
import { buildMapSlots, initialMapFocus, moveMapFocus, type MapSlot } from './map-logic.ts';

const NODE_ART: readonly string[] = [
  `<svg viewBox="0 0 64 40" aria-hidden="true"><g stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"><path d="M8 31c0-7 6-12 13-12 7 0 13 5 13 12z" fill="#10b981"/><path d="M29 31c0-8 6-14 14-14s14 6 14 14z" fill="#7bc950"/><path d="M7 31h44" stroke-linecap="round"/><path d="M18 12c2-5 7-8 12-6 3-4 10-3 12 2 5 0 8 4 7 8-5 2-11 1-16-1-5 2-11 2-15-3z" fill="#fff8f0"/></g></svg>`,
  `<svg viewBox="0 0 64 40" aria-hidden="true"><g stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"><path d="M8 32l10-20 7 10 6-14 9 15 7-7 9 16z" fill="#5a4e8c"/><path d="M26 22l5-14 5 9-4 2 3 3z" fill="#7dd3fc"/><path d="M40 23l4-12 5 9-4 1 2 2z" fill="#c4b5fd"/><path d="M8 32h48" stroke-linecap="round"/></g></svg>`,
  `<svg viewBox="0 0 64 40" aria-hidden="true"><g stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"><path d="M7 32l11-18 8 9 8-15 9 17 6-8 8 15z" fill="#c2410c"/><path d="M20 21c2-5 5-8 8-10 1 5 4 7 7 10-3 3-8 3-15 0z" fill="#fdba74"/><path d="M39 25c2-4 5-6 7-7 1 4 3 6 5 8-3 2-6 2-12-1z" fill="#fbbf24"/><path d="M7 32h49" stroke-linecap="round"/></g></svg>`,
  `<svg viewBox="0 0 64 40" aria-hidden="true"><g stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"><path d="M7 32l12-22 8 11 7-16 10 17 6-8 9 18z" fill="#3b82f6"/><path d="M27 5l7 16-6 2 4 4-8 2z" fill="#e0f2fe"/><path d="M43 14l4 10-4 1 2 3-6 2z" fill="#f0fdff"/><path d="M7 32h49" stroke-linecap="round"/></g></svg>`,
  `<svg viewBox="0 0 64 40" aria-hidden="true"><g stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"><path d="M7 32c2-9 7-14 15-14 4-7 13-8 19-3 7-1 12 6 16 17z" fill="#2d2466"/><path d="M24 33v-8c0-3 2-5 5-5s5 2 5 5v8z" fill="#1e1b4b"/><path d="M25 25c0-3 2-5 4-5s4 2 4 5" fill="none" stroke="#a78bfa" stroke-width="1.6"/><path d="M7 32h49" stroke-linecap="round"/></g></svg>`,
];

const MISSING_SHAPE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6c1.3 2.2 2.8 2.7 4.4 2.1 2 .8 3.4 2.7 3.4 5.1 0 1.6-.6 2.9-1.5 4-.2 2.3-1.8 4.5-4.2 5.1-1 .3-2 .3-3 0-2.4-.6-4-2.8-4.2-5.1-.9-1.1-1.5-2.4-1.5-4 0-2.4 1.4-4.3 3.4-5.1 1.6.6 3.1.1 4.4-2.1z" fill="currentColor"/></svg>';

export class StageMapScreen {
  readonly layer: HTMLElement;
  private nodesEl: HTMLElement;
  private helpEl: HTMLElement;
  private backBtn: HTMLButtonElement;
  private nodes: HTMLButtonElement[] = [];
  private slots: MapSlot[] = [];
  private focusIndex = 0;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private stopPad: (() => void) | null = null;
  private resolve: ((stage: StageId | null) => void) | null = null;
  private mode: KeyMode = 'auto';

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer stage-map-layer';
    this.layer.dataset.testid = 'stage-map';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'stage-map-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="map-sky" aria-hidden="true">
        <svg class="map-scene" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="mapTrailGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#fff3c4"/>
              <stop offset="0.48" stop-color="#fbbf24"/>
              <stop offset="0.78" stop-color="#7c5cfc"/>
              <stop offset="1" stop-color="#a5f3fc"/>
            </linearGradient>
            <radialGradient id="mapDepth" cx="0.82" cy="0.88" r="0.62">
              <stop offset="0" stop-color="#0f0d2c" stop-opacity="0.92"/>
              <stop offset="0.55" stop-color="#1e1b4b" stop-opacity="0.55"/>
              <stop offset="1" stop-color="#1e1b4b" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="1440" height="900" fill="url(#mapDepth)"/>
          <g class="map-clouds">
            <path d="M-40 150c70-70 180-82 270-36 58-78 190-92 270-16 76-36 174-18 208 54 90-28 186 8 212 74H-40z" fill="#fff8f0" opacity=".88"/>
            <path d="M60 92c42-44 120-52 178-16 46-50 144-44 178 12 60-18 124 2 146 48H84z" fill="#fff" opacity=".62"/>
            <path d="M1050 190c56-42 138-38 184 14 44-44 128-40 160 16 54-14 96 12 108 54h-512c18-42 34-68 60-84z" fill="#c9b6f2" opacity=".55"/>
            <path d="M-30 760c86-54 184-48 254 12 74-44 184-36 244 26 76-32 162-8 190 62H-30z" fill="#2d2466" opacity=".55"/>
            <path d="M980 880l92-196 62 104 48-76 86 168z" fill="#1e1b4b" opacity=".72"/>
            <path d="M1220 900l64-136 44 76 36-52 72 112z" fill="#12102f" opacity=".85"/>
            <g fill="#7dd3fc" opacity=".42">
              <path d="M1094 738l9-28 9 28-9 14z"/>
              <path d="M1146 716l7-21 7 21-7 11z"/>
              <path d="M1296 806l8-25 8 25-8 13z"/>
            </g>
          </g>
          <g class="map-path-art">
            <path d="M134 150 C 240 380, 360 410, 500 286 S 680 306, 800 476 S 1020 616, 1194 540"
              fill="none" stroke="#1e1b4b" stroke-width="24" stroke-linecap="round" opacity=".28"/>
            <path d="M134 150 C 240 380, 360 410, 500 286 S 680 306, 800 476 S 1020 616, 1194 540"
              fill="none" stroke="url(#mapTrailGrad)" stroke-width="8" stroke-linecap="round" stroke-dasharray="2 18"/>
            <path d="M134 150 C 240 380, 360 410, 500 286 S 680 306, 800 476 S 1020 616, 1194 540"
              fill="none" stroke="#fff8f0" stroke-width="2.5" stroke-linecap="round" opacity=".55"/>
          </g>
        </svg>
      </div>
      <div class="map-inner">
        <header class="map-head">
          <button type="button" class="btn btn-soft map-back" data-testid="map-back" aria-label="Back">
            <span class="btn-ico map-back-ico">${icon('arrowRight')}</span><span>Back</span>
          </button>
          <div class="map-title-wrap">
            <span class="map-kicker">Choose where to wake</span>
            <h1 class="map-heading" id="stage-map-heading">The Journey Down</h1>
          </div>
          <span class="map-head-orn" aria-hidden="true">${icon('sparkle')}</span>
        </header>
        <div class="map-board">
          <div class="map-nodes" role="group" aria-label="Stages"></div>
        </div>
        <p class="map-help" data-testid="map-help"></p>
      </div>`;
    this.nodesEl = this.layer.querySelector('.map-nodes') as HTMLElement;
    this.helpEl = this.layer.querySelector('.map-help') as HTMLElement;
    this.backBtn = this.layer.querySelector('.map-back') as HTMLButtonElement;
    this.backBtn.addEventListener('click', () => this.finish(null));
    this.applyMode();
  }

  setAimMode(mode: KeyMode): void {
    if (mode !== 'auto' && mode !== 'mouse' && mode !== 'touch') return;
    this.mode = mode;
    this.applyMode();
  }

  private applyMode(): void {
    const touch = this.mode === 'touch';
    this.helpEl.textContent = touch
      ? 'Tap a stage to travel · Tap Back to return'
      : 'Arrows or WASD move · Enter, J or Space choose · Esc back';
  }

  show(stages: StageCard[], current: StageId): Promise<StageId | null> {
    if (this.resolve) this.finish(null);
    this.slots = buildMapSlots(Array.isArray(stages) ? stages : [], current);
    this.focusIndex = initialMapFocus(this.slots, current);
    this.renderNodes();
    this.layer.hidden = false;
    this.layer.classList.remove('is-open');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.updateFocus(true);

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.resolve) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        if (!e.repeat) this.finish(null);
        return;
      }
      if (e.key === 'Tab') {
        if (!e.repeat) this.move(e.shiftKey ? -1 : 1);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'arrowleft' || lower === 'arrowup' || lower === 'a' || lower === 'w') {
        this.move(-1);
        return;
      }
      if (lower === 'arrowright' || lower === 'arrowdown' || lower === 'd' || lower === 's') {
        this.move(1);
        return;
      }
      if (lower === 'j' || e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) this.chooseFocused();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((action) => {
      if (!this.resolve) return;
      if (action === 'back') this.finish(null);
      else if (action === 'left' || action === 'up' || action === 'lb') this.move(-1);
      else if (action === 'right' || action === 'down' || action === 'rb') this.move(1);
      else if (action === 'select' || action === 'start') this.chooseFocused();
    });

    return new Promise<StageId | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  cancel(): void {
    if (this.resolve) this.finish(null);
  }

  private renderNodes(): void {
    this.nodesEl.innerHTML = '';
    this.nodes = [];
    this.slots.forEach((slot, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-node';
      btn.dataset.index = String(index);
      btn.dataset.kind = slot.kind;
      btn.dataset.testid = slot.kind === 'stage' && slot.id ? `map-node-${slot.id}` : `map-node-silhouette-${index}`;
      btn.style.setProperty('--i', String(index));
      btn.style.setProperty('--depth', String(index));
      btn.classList.toggle('is-locked', slot.kind === 'stage' && !slot.unlocked);
      btn.classList.toggle('is-silhouette', slot.kind === 'silhouette');
      btn.classList.toggle('is-current', slot.current);
      if (slot.kind === 'silhouette') {
        btn.innerHTML = `
          <span class="map-silhouette-art" aria-hidden="true">
            <svg viewBox="0 0 120 80"><path d="M6 72l18-32 14 18 16-36 20 32 14-20 26 38z" fill="currentColor"/><path d="M50 40l4-18 6 10 4-4 8 16z" fill="#fff8f0" opacity=".18"/></svg>
          </span>
          <span class="map-node-body">
            <span class="map-lock"><span class="map-lock-ico">${icon('lock')}</span><span class="map-lock-text"></span></span>
          </span>`;
        (btn.querySelector('.map-lock-text') as HTMLElement).textContent = slot.lockText ?? 'Not yet awake';
        btn.setAttribute('aria-label', `${slot.lockText ?? 'Not yet awake'}. Unnamed stage, not selectable.`);
      } else {
        const wilds = slot.wilds;
        const found = slot.found;
        const foundCount = wilds.filter((w) => found.includes(w)).length;
        const bestText = slot.bestSeconds != null ? formatTime(slot.bestSeconds) : '--:--';
        const art = NODE_ART[index % NODE_ART.length];
        btn.innerHTML = `
          <span class="map-node-art" aria-hidden="true">${art}</span>
          <span class="map-node-body">
            <span class="map-name-row">
              <strong class="map-name"></strong>
              ${slot.current ? '<span class="map-current">Current</span>' : ''}
            </span>
            <span class="map-best">${icon('clock')}<span class="map-best-text"></span></span>
            <span class="map-wilds"></span>
            ${
              slot.lockText
                ? `<span class="map-lock"><span class="map-lock-ico">${icon('lock')}</span><span class="map-lock-text"></span></span>`
                : ''
            }
          </span>`;
        (btn.querySelector('.map-name') as HTMLElement).textContent = slot.name;
        (btn.querySelector('.map-best-text') as HTMLElement).textContent = `Best ${bestText}`;
        const lockText = btn.querySelector('.map-lock-text') as HTMLElement | null;
        if (lockText) lockText.textContent = slot.lockText ?? '';
        const wildsEl = btn.querySelector('.map-wilds') as HTMLElement;
        for (const id of wilds) {
          const w = WILDS[id];
          if (!w) continue;
          const isFound = found.includes(id);
          const chip = document.createElement('span');
          chip.className = `map-wild ${isFound ? 'is-found' : 'is-missing'}`;
          chip.dataset.wild = id;
          chip.title = isFound ? `${w.name}, found` : 'Not found yet';
          if (isFound) {
            const img = document.createElement('img');
            img.src = w.portrait;
            img.alt = '';
            img.draggable = false;
            chip.appendChild(img);
          } else {
            chip.innerHTML = MISSING_SHAPE;
          }
          wildsEl.appendChild(chip);
        }
        const aria = `${slot.name}${slot.current ? ', current stage' : ''}. Best time ${bestText}. ${foundCount} of ${wilds.length} familiars found. ${slot.lockText ?? 'Available.'}`;
        btn.setAttribute('aria-label', aria);
      }
      btn.addEventListener('click', () => {
        this.focusIndex = index;
        this.updateFocus(true);
        if (slot.canChoose && slot.id) this.finish(slot.id);
        else this.shakeNode(index);
      });
      btn.addEventListener('focus', () => {
        if (this.focusIndex !== index) {
          this.focusIndex = index;
          this.updateFocus(false);
        }
      });
      this.nodesEl.appendChild(btn);
      this.nodes.push(btn);
    });
  }

  private updateFocus(focusNode: boolean): void {
    this.nodes.forEach((node, i) => {
      const active = i === this.focusIndex;
      node.classList.toggle('is-focused', active);
      node.tabIndex = active ? 0 : -1;
    });
    if (focusNode) {
      const node = this.nodes[this.focusIndex];
      if (node) {
        try {
          node.focus({ preventScroll: true });
        } catch {
          node.focus();
        }
      }
    }
  }

  private move(delta: number): void {
    if (this.slots.length === 0) return;
    this.focusIndex = moveMapFocus(this.focusIndex, delta > 0 ? 'next' : 'prev', this.slots.length);
    this.updateFocus(true);
  }

  private chooseFocused(): void {
    const slot = this.slots[this.focusIndex];
    if (!slot) return;
    if (slot.canChoose && slot.id) this.finish(slot.id);
    else this.shakeNode(this.focusIndex);
  }

  private shakeNode(index: number): void {
    const node = this.nodes[index];
    if (!node) return;
    node.classList.remove('is-denied');
    void node.offsetWidth;
    node.classList.add('is-denied');
    window.setTimeout(() => node.classList.remove('is-denied'), 380);
  }

  private finish(stage: StageId | null): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    this.layer.classList.remove('is-open');
    this.layer.hidden = true;
    resolve(stage);
  }
}
