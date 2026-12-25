import type { Boon, Rarity, WildId } from '../core/contracts.ts';
import { clearChildren } from './dom.ts';
import { PLAYABLES, elementInfo } from './data.ts';
import { icon } from './icons.ts';
import { createPadListener } from './gamepad.ts';
import { prefersReducedMotion } from './format.ts';
import { boonBurstMarkup } from './icons.ts';
import { boonIconName, RARITY_LABEL } from './boonMeta.ts';
import { isKeyMode, boonPickAria, type KeyMode } from './keys.ts';
import { BoonQueue } from './boon-queue.ts';

/** Presses this soon after the cards appear were meant for the fight, not for a card. */
const PICK_GUARD_MS = 400;

/** The same cards serve power-ups and, with a portrait, the friend that comes home. */
interface Choice {
  boon: Boon;
  portrait?: string;
}

interface CardRef {
  button: HTMLButtonElement;
  choice: Choice;
}

export class BoonScreen {
  readonly layer: HTMLElement;
  private headingEl: HTMLElement;
  private cardsEl: HTMLElement;
  private subEl: HTMLElement;
  private cards: CardRef[] = [];
  private padHintEl: HTMLElement;
  private padHintMarkup = '';
  private keyMode: KeyMode = 'auto';
  private queue = new BoonQueue<Choice[]>();
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private selected = -1;
  private hideTimer = 0;
  private openedAt = 0;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer boon-layer';
    this.layer.dataset.testid = 'boon-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'boon-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="boon-scrim" aria-hidden="true"></div>
      <div class="boon-inner">
        <header class="boon-head">
          <div class="boon-orn top-left" aria-hidden="true">${icon('leaf')}</div>
          <div class="boon-orn top-right" aria-hidden="true">${icon('sparkle')}</div>
          <h1 class="boon-heading" id="boon-heading">Choose a power-up</h1>
          <p class="boon-sub">Pick one power-up for this run</p>
          <div class="boon-pad-hint" aria-hidden="true">
            <span class="keycap tiny">1</span><span class="keycap tiny">2</span><span class="keycap tiny">3</span>
            <span class="hint-or">or</span>
            <span class="mini-pad">${icon('gamepad')}</span><span class="keycap tiny">A</span>
            <span class="hint-or">to choose</span>
          </div>
        </header>
        <div class="boon-cards" role="group" aria-label="Power-up choices"></div>
      </div>`;
    this.headingEl = this.layer.querySelector('.boon-heading') as HTMLElement;
    this.cardsEl = this.layer.querySelector('.boon-cards') as HTMLElement;
    this.subEl = this.layer.querySelector('.boon-sub') as HTMLElement;
    this.padHintEl = this.layer.querySelector('.boon-pad-hint') as HTMLElement;
    this.padHintMarkup = this.padHintEl.innerHTML;
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    if (this.keyMode === mode) return;
    this.keyMode = mode;
    this.padHintEl.innerHTML = mode === 'touch' ? 'Tap a card to choose' : this.padHintMarkup;
    this.cards.forEach((card, i) => card.button.setAttribute('aria-label', this.cardAria(card.choice, i)));
  }

  private cardAria({ boon, portrait }: Choice, index: number): string {
    const info = elementInfo(boon.element);
    const rarity: Rarity = boon.rarity in RARITY_LABEL ? boon.rarity : 'common';
    const desc = boon.description.trim().endsWith('.') ? boon.description.trim() : `${boon.description.trim()}.`;
    if (portrait) return `${boon.name}, ${info.label} familiar. ${desc} ${boonPickAria(this.keyMode, index + 1)}`;
    return `${boon.name}. ${RARITY_LABEL[rarity]} ${boon.element ? info.label : 'arcane'} power-up. ${desc} ${boonPickAria(this.keyMode, index + 1)}`;
  }

  choose(boons: Boon[]): Promise<string> {
    return this.request(boons.map((boon) => ({ boon })));
  }

  /** Resolves with the wild id that comes home. */
  chooseFriend(wilds: WildId[]): Promise<string> {
    return this.request(
      wilds.map((id) => {
        const { name, element, role, attack, portrait } = PLAYABLES[id];
        return { boon: { id, name, element, rarity: 'rare', description: `${role}. ${attack}` }, portrait };
      })
    );
  }

  private request(choices: Choice[]): Promise<string> {
    return new Promise<string>((resolve) => {
      if (this.queue.add(choices, resolve)) this.present(choices);
    });
  }

  /** Drops an open choice and every waiting one, resolving them with an empty id. */
  clear(): void {
    window.clearTimeout(this.hideTimer);
    this.cancel();
    this.queue.clear('');
    this.layer.classList.remove('is-open', 'is-leaving');
    this.layer.hidden = true;
  }

  private present(choices: Choice[]): void {
    window.clearTimeout(this.hideTimer);
    this.layer.classList.remove('is-leaving');
    this.buildCards(choices);
    this.layer.hidden = false;
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.openedAt = performance.now();
    const friends = !!choices[0]?.portrait;
    this.layer.classList.toggle('is-friends', friends);
    this.layer.dataset.count = String(choices.length);
    this.headingEl.textContent = friends ? 'Who comes home with you?' : 'Choose a power-up';
    this.subEl.textContent = friends
      ? 'The other goes back to the wild. You can tame it again another day.'
      : 'Pick one power-up for this run';
    this.selected = this.cards.length > 0 ? 0 : -1;
    if (this.cards[0]) {
      this.cards[0].button.classList.add('is-selected');
      this.cards[0].button.focus({ preventScroll: true });
    } else {
      this.layer.focus({ preventScroll: true });
    }

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.moveSelection(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault();
        e.stopPropagation();
        this.pickIndex(Number(e.key) - 1);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'arrowleft' || lower === 'a' || lower === 'arrowup' || lower === 'w') {
        e.preventDefault();
        e.stopPropagation();
        this.moveSelection(-1);
        return;
      }
      if (lower === 'arrowright' || lower === 'd' || lower === 'arrowdown' || lower === 's') {
        e.preventDefault();
        e.stopPropagation();
        this.moveSelection(1);
        return;
      }
      if (lower === 'j' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat && this.settled()) this.pickIndex(this.selected >= 0 ? this.selected : 0);
      }
    };
    document.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((a) => {
      if (a === 'left' || a === 'up') this.moveSelection(-1);
      else if (a === 'right' || a === 'down') this.moveSelection(1);
      else if (a === 'lb') this.moveSelection(-1);
      else if (a === 'rb') this.moveSelection(1);
      else if (this.settled()) {
        const idx = this.selected >= 0 ? this.selected : 0;
        this.pickIndex(idx);
      }
    });
  }

  private buildCards(choices: Choice[]): void {
    clearChildren(this.cardsEl);
    this.cards = [];
    choices.slice(0, 3).forEach((choice, i) => {
      const { boon, portrait } = choice;
      const info = elementInfo(boon.element);
      const elKey = boon.element ?? 'arcane';
      const rarity: Rarity = boon.rarity in RARITY_LABEL ? boon.rarity : 'common';
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.className = 'boon-card';
      button.dataset.testid = `boon-card-${i}`;
      button.dataset.boonId = boon.id;
      button.dataset.el = elKey;
      button.dataset.rarity = rarity;
      button.style.setProperty('--card-i', String(i));
      button.style.setProperty('--el', info.color);
      button.style.setProperty('--el-light', info.light);
      button.style.setProperty('--el-dark', info.dark);
      button.style.setProperty('--el-pale', info.pale);
      button.innerHTML = `
        <span class="boon-card-inner">
          <span class="boon-art">
            ${boonBurstMarkup(boon.element)}
            <span class="boon-emblem">${
              portrait ? `<img src="${portrait}" alt="" draggable="false">` : icon(boonIconName(boon.id))
            }</span>
            <span class="rarity-ribbon rarity-${rarity}"><span class="rarity-text"></span></span>
          </span>
          <span class="boon-content">
            <span class="boon-tag"><span class="tag-gem"></span><span class="tag-label"></span></span>
            <span class="boon-name"></span>
            <span class="boon-desc"></span>
            <span class="boon-foot">
              <span class="boon-key keycap">${i + 1}</span>
              <span class="boon-pick">${portrait ? 'Bring home' : 'Choose'} <span class="pick-arrow">${icon('arrowRight')}</span></span>
            </span>
          </span>
        </span>`;
      (button.querySelector('.rarity-text') as HTMLElement).textContent = portrait ? 'New' : RARITY_LABEL[rarity];
      (button.querySelector('.tag-label') as HTMLElement).textContent = boon.element
        ? `${info.label} ${portrait ? 'familiar' : 'power-up'}`
        : 'Arcane power-up';
      (button.querySelector('.tag-gem') as HTMLElement).style.background = info.color;
      (button.querySelector('.boon-name') as HTMLElement).textContent = boon.name;
      (button.querySelector('.boon-desc') as HTMLElement).textContent = boon.description;
      button.setAttribute('aria-label', this.cardAria(choice, i));
      if (!prefersReducedMotion()) {
        button.addEventListener('pointermove', (ev) => {
          if (ev.pointerType === 'touch') return;
          const rect = button.getBoundingClientRect();
          const nx = (ev.clientX - rect.left) / rect.width - 0.5;
          const ny = (ev.clientY - rect.top) / rect.height - 0.5;
          button.classList.add('is-tilting');
          button.style.setProperty('--ry', `${(nx * 10).toFixed(2)}deg`);
          button.style.setProperty('--rx', `${(-ny * 8).toFixed(2)}deg`);
        });
        button.addEventListener('pointerleave', () => {
          button.classList.remove('is-tilting', 'is-hover');
          button.style.removeProperty('--rx');
          button.style.removeProperty('--ry');
        });
        button.addEventListener('pointerenter', () => button.classList.add('is-hover'));
      }
      button.addEventListener('click', () => {
        if (this.settled()) this.pickIndex(i);
      });
      this.cardsEl.appendChild(button);
      this.cards.push({ button, choice });
    });
  }

  private moveSelection(dir: number): void {
    if (this.cards.length === 0) return;
    const next = (this.selected + dir + this.cards.length) % this.cards.length;
    this.selected = next;
    this.cards.forEach((c, i) => c.button.classList.toggle('is-selected', i === next));
    this.cards[next].button.focus({ preventScroll: true });
  }

  private settled(): boolean {
    return performance.now() - this.openedAt >= PICK_GUARD_MS;
  }

  private pickIndex(index: number): void {
    const card = this.cards[index];
    if (!card || !this.queue.active) return;
    const id = card.choice.boon.id;
    this.cancel();
    const next = this.queue.complete(id);
    this.cards.forEach((c, i) => {
      c.button.disabled = true;
      c.button.classList.toggle('is-picked', i === index);
      c.button.classList.toggle('is-dimmed', i !== index);
    });
    this.layer.classList.add('is-leaving');
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.layer.hidden = true;
      this.layer.classList.remove('is-open', 'is-leaving');
      if (next) this.present(next.choices);
    }, 200);
  }

  private cancel(): void {
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
  }
}
