import type { PlayableId, StageId, WildId } from '../core/contracts.ts';
import { STAGE_AFFINITY, affinityOf } from '../core/affinity.ts';
import { PLAYABLES, PLAYABLE_ORDER, elementInfo, visiblePlayableOrder } from './data.ts';
import { createPadListener } from './gamepad.ts';
import { emblemMarkup, gemMarkup, icon } from './icons.ts';
import { reactionFormula, reactionsForTeam } from './lessons.ts';
import { isKeyMode, keysFor, type KeyMode } from './keys.ts';
import { stageDisplayName } from './stage-meta.ts';
import {
  assignSlot,
  canStart,
  isUnlocked,
  makeSelection,
  slotOf,
  teamIds,
  toggleFamiliar,
  type TeamSelection,
  nextFocus,
} from './team-logic.ts';
import type { FocusDir } from './team-logic.ts';

const DIR_KEYS: Record<string, FocusDir | undefined> = {
  arrowleft: 'left',
  a: 'left',
  arrowright: 'right',
  d: 'right',
  arrowup: 'up',
  w: 'up',
  arrowdown: 'down',
  s: 'down',
};
const FOCUS_BACK = 'back';
const FOCUS_START = 'start';

export class TeamSelectScreen {
  readonly layer: HTMLElement;
  private cards = new Map<PlayableId, HTMLButtonElement>();
  private slotsEl: HTMLElement;
  private reactionsEl: HTMLElement;
  private startBtn: HTMLButtonElement;
  private backBtn: HTMLButtonElement;
  private pickCountEl: HTMLElement;
  private headCountEl: HTMLElement;
  private announceEl: HTMLElement;
  private selection: TeamSelection = makeSelection([], []);
  private unlocked: WildId[] = [];
  private visible: PlayableId[] = [...PLAYABLE_ORDER];
  private focusKey: string = FOCUS_BACK;
  private keyMode: KeyMode = 'auto';
  private resolve: ((team: PlayableId[] | null) => void) | null = null;
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private stage: StageId | null = null;
  private hideTimer = 0;

  constructor() {
    const cards = PLAYABLE_ORDER.map((id, index) => {
      const h = PLAYABLES[id];
      const el = elementInfo(h.element);
      return `<button type="button" tabindex="-1" class="team-card" data-testid="team-card-${id}" data-id="${id}" data-el="${h.element}"
        style="--el:${el.color}; --el-hi:${el.light}; --el-dark:${el.dark}; --el-pale:${el.pale}; --i:${index}">
        <span class="team-card-inner">
          <span class="team-card-head">
            <span class="team-portrait">
              <img src="${h.portrait}" alt="" draggable="false">
              <span class="team-lock" aria-hidden="true">${icon('lock')}</span>
            </span>
            <span class="team-card-title">
              <span class="team-name-row">
                <strong class="team-name">${h.name}</strong>
                <span class="team-el-pill">${emblemMarkup(h.element, 'team-el-emblem')}${el.label}<span class="team-affinity" hidden></span></span>
              </span>
              <span class="team-role">${h.role}</span>
              <span class="team-stats">
                <span class="team-stat hp"><span class="team-stat-ico">${icon('heart')}</span>${h.hp} HP</span>
                <span class="team-stat spd"><span class="team-stat-ico">${icon('feather')}</span>${h.speed.toFixed(1)} speed</span>
              </span>
            </span>
            <span class="team-badge" aria-hidden="true"></span>
          </span>
          <span class="team-attack">
            <span class="team-mini-label">${icon('sword')} Attack</span>
            <span class="team-attack-text">${h.attack}</span>
          </span>
          <span class="team-abilities">
            <span class="team-ability">
              <span class="team-ab-ico">${icon(h.q.icon)}</span>
              <span class="team-ab-text"><strong>${h.q.name}</strong><span>${h.q.desc}</span></span>
            </span>
            <span class="team-ability">
              <span class="team-ab-ico">${icon(h.e.icon)}</span>
              <span class="team-ab-text"><strong>${h.e.name}</strong><span>${h.e.desc}</span></span>
            </span>
          </span>
          <span class="team-locked-msg">${icon('lock')} <span>Bring a ${h.name} home to unlock</span></span>
        </span>
      </button>`;
    }).join('');

    this.layer = document.createElement('section');
    this.layer.className = 'layer team-layer';
    this.layer.dataset.testid = 'team-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'team-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="team-scrim" aria-hidden="true"></div>
      <div class="team-inner">
        <header class="team-head">
          <button type="button" tabindex="-1" class="btn btn-soft team-back" data-testid="team-back">
            <span class="btn-ico team-back-ico">${icon('arrowRight')}</span><span>Back</span>
          </button>
          <div class="team-title-wrap">
            <span class="team-kicker">Before the run</span>
            <h1 class="team-heading" id="team-heading">Choose Your Team</h1>
            <p class="team-sub" data-testid="team-sub"></p>
          </div>
          <div class="team-head-count"><span class="team-pick-count">0 / 3</span></div>
        </header>
        <div class="team-board">
          <div class="team-cards" role="group" aria-label="Familiars">${cards}</div>
          <aside class="card team-side" aria-label="Team slots and reactions">
            <div class="team-side-head">
              <h2>${icon('sparkle')} Your Team</h2>
              <span class="team-side-count">0 / 3</span>
            </div>
            <ul class="team-slots" data-testid="team-slots"></ul>
            <div class="team-react-box">
              <h3>${icon('flame')} Team reactions</h3>
              <div class="team-reactions" data-testid="team-reactions"></div>
            </div>
            <button type="button" tabindex="-1" class="btn btn-primary team-start" data-testid="team-start" disabled>
              <span class="btn-ico">${icon('play')}</span><span>Start Run</span>
            </button>
            <p class="team-help team-help-keys"></p>
            <p class="team-help">A fourth familiar replaces the slot that was filled longest ago.</p>
          </aside>
        </div>
        <div class="sr-only team-announce" aria-live="polite"></div>
      </div>`;

    this.slotsEl = this.layer.querySelector('.team-slots') as HTMLElement;
    this.applyMode();
    this.reactionsEl = this.layer.querySelector('.team-reactions') as HTMLElement;
    this.startBtn = this.layer.querySelector('[data-testid="team-start"]') as HTMLButtonElement;
    this.backBtn = this.layer.querySelector('[data-testid="team-back"]') as HTMLButtonElement;
    this.pickCountEl = this.layer.querySelector('.team-pick-count') as HTMLElement;
    this.headCountEl = this.layer.querySelector('.team-side-count') as HTMLElement;
    this.announceEl = this.layer.querySelector('.team-announce') as HTMLElement;

    for (const id of PLAYABLE_ORDER) {
      const btn = this.layer.querySelector(`.team-card[data-id="${id}"]`) as HTMLButtonElement;
      this.cards.set(id, btn);
      btn.addEventListener('click', () => {
        if (!this.resolve) return;
        this.focusKey = id;
        if (!isUnlocked(id, this.unlocked)) {
          btn.focus({ preventScroll: true });
          return;
        }
        this.selection = toggleFamiliar(this.selection, id, this.unlocked);
        this.applySelection(true);
        this.focusKeyEl(id);
      });
    }
    // Keeps the key target in step with focus moved by a click or assistive tech.
    this.layer.addEventListener('focusin', (e) => {
      if (e.target === this.startBtn) this.focusKey = FOCUS_START;
      else if (e.target === this.backBtn) this.focusKey = FOCUS_BACK;
      else for (const [id, btn] of this.cards) if (e.target === btn) this.focusKey = id;
    });
    this.backBtn.addEventListener('click', () => this.cancel());
    this.startBtn.addEventListener('click', () => this.startTeam());
  }

  show(options: {
    unlocked: WildId[];
    team: PlayableId[];
    stage?: StageId;
    unlockedStages?: readonly StageId[];
  }): Promise<PlayableId[] | null> {
    if (this.resolve) this.cancel();
    window.clearTimeout(this.hideTimer);
    this.unlocked = Array.from(new Set((options.unlocked ?? []).filter((id) => id in PLAYABLES)));
    this.visible = visiblePlayableOrder(this.unlocked, options.unlockedStages);
    for (const id of PLAYABLE_ORDER) {
      const btn = this.cards.get(id)!;
      btn.hidden = !this.visible.includes(id);
    }
    const grid = this.layer.querySelector('.team-cards') as HTMLElement | null;
    grid?.classList.toggle('is-many', this.visible.length > 6);
    grid?.classList.toggle('is-dozen', this.visible.length > 9);
    grid?.classList.toggle('is-fifteen', this.visible.length > 12);
    grid?.classList.toggle('is-eighteen', this.visible.length > 15);
    this.showAffinity(options.stage ?? null);
    this.selection = makeSelection(options.team ?? [], this.unlocked);
    this.layer.hidden = false;
    this.layer.classList.remove('is-leaving');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.applySelection(false);
    const startKey = canStart(this.selection)
      ? FOCUS_START
      : (teamIds(this.selection)[0] ?? this.visible.find((id) => isUnlocked(id, this.unlocked)) ?? this.visible[0]);
    this.focusKey = startKey;
    this.focusKeyEl(startKey);

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.moveFocus(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.cancel();
        return;
      }
      const key = e.key;
      const lower = key.toLowerCase();
      if (lower === '1' || lower === '2' || lower === '3') {
        if (this.focusKey !== FOCUS_BACK && this.focusKey !== FOCUS_START) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) this.assignToSlot(this.focusKey as PlayableId, Number(lower) - 1);
        }
        return;
      }
      const dir = DIR_KEYS[lower];
      if (dir) {
        e.preventDefault();
        e.stopPropagation();
        this.moveDir(dir);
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
      if (a === 'back') this.cancel();
      else if (a === 'start') {
        if (canStart(this.selection)) this.startTeam();
      } else if (a === 'left' || a === 'right' || a === 'up' || a === 'down') this.moveDir(a);
      else if (a === 'lb') this.moveFocus(-1);
      else if (a === 'rb') this.moveFocus(1);
      else if (a === 'select') this.activateFocused();
    });

    return new Promise<PlayableId[] | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  private showAffinity(stage: StageId | null): void {
    this.stage = stage;
    const rule = stage ? STAGE_AFFINITY[stage] : null;
    const sub = this.layer.querySelector('.team-sub') as HTMLElement;
    sub.innerHTML =
      stage && rule
        ? `In ${stageDisplayName(stage)}: <b class="is-strong">${elementInfo(rule.strong).label} hits harder ▲</b> <b class="is-soft">${elementInfo(rule.soft).label} hits softer ▼</b>`
        : 'Pick three different familiars for this run';
    for (const [id, card] of this.cards) {
      const hit = affinityOf(stage, PLAYABLES[id].element);
      const arrow = card.querySelector('.team-affinity') as HTMLElement;
      arrow.hidden = hit === null;
      arrow.textContent = hit === 'strong' ? '▲' : hit === 'soft' ? '▼' : '';
      arrow.classList.toggle('is-strong', hit === 'strong');
      arrow.classList.toggle('is-soft', hit === 'soft');
    }
  }

  private affinityLabel(id: PlayableId): string {
    const hit = affinityOf(this.stage, PLAYABLES[id].element);
    return hit === 'strong' ? ' Hits harder here.' : hit === 'soft' ? ' Hits softer here.' : '';
  }

  private focusableKeys(): string[] {
    const list: string[] = [FOCUS_BACK, ...this.visible];
    if (canStart(this.selection)) list.push(FOCUS_START);
    return list;
  }

  private keyEl(key: string): HTMLButtonElement | null {
    if (key === FOCUS_BACK) return this.backBtn;
    if (key === FOCUS_START) return this.startBtn;
    return this.cards.get(key as PlayableId) ?? null;
  }

  private focusKeyEl(key: string): void {
    const el = this.keyEl(key);
    if (!el || el.disabled) return;
    this.focusKey = key;
    el.focus({ preventScroll: true });
    this.revealInGrid(el);
  }

  /** Keeps a keyboard or gamepad focused card inside the scrolling grid on short screens. */
  private revealInGrid(el: HTMLElement): void {
    const grid = this.layer.querySelector('.team-cards') as HTMLElement | null;
    if (!grid || !grid.contains(el) || grid.scrollHeight <= grid.clientHeight + 1) return;
    const g = grid.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.height >= g.height - 8) {
      // The card is taller than the window: bring its heading into view.
      if (r.top < g.top || r.top > g.bottom - Math.min(r.height, 72)) grid.scrollTop += r.top - g.top - 6;
      return;
    }
    if (r.top < g.top) grid.scrollTop -= g.top - r.top + 8;
    else if (r.bottom > g.bottom) grid.scrollTop += r.bottom - g.bottom + 8;
  }

  private moveFocus(dir: number): void {
    const keys = this.focusableKeys();
    if (keys.length === 0) return;
    let index = keys.indexOf(this.focusKey);
    if (index < 0) index = 0;
    const next = (index + dir + keys.length) % keys.length;
    this.focusKeyEl(keys[next]);
  }

  private moveDir(dir: FocusDir): void {
    const startOk = canStart(this.selection);
    const cols = this.gridColumns();
    this.focusKeyEl(nextFocus(this.focusKey, dir, this.visible, FOCUS_BACK, FOCUS_START, startOk, cols));
  }

  /** The layout decides how many cards share a row, so it is read off the first row. */
  private gridColumns(): number {
    const top = this.cards.get(this.visible[0]!)?.offsetTop;
    if (top === undefined) return 3;
    let cols = 1;
    // Picked cards sit a few pixels higher than their neighbours.
    while (cols < this.visible.length && Math.abs(this.cards.get(this.visible[cols]!)!.offsetTop - top) < 24) cols++;
    return cols;
  }

  private activateFocused(): void {
    if (this.focusKey === FOCUS_BACK) {
      this.cancel();
      return;
    }
    if (this.focusKey === FOCUS_START) {
      if (canStart(this.selection)) this.startTeam();
      return;
    }
    const id = this.focusKey as PlayableId;
    if (!this.cards.has(id)) return;
    if (!isUnlocked(id, this.unlocked)) {
      const el = this.cards.get(id);
      el?.animate(
        [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-3px)' },
          { transform: 'translateX(3px)' },
          { transform: 'translateX(0)' },
        ],
        { duration: 180, easing: 'ease-out' }
      );
      return;
    }
    this.selection = toggleFamiliar(this.selection, id, this.unlocked);
    this.applySelection(true);
    this.focusKeyEl(id);
  }

  private assignToSlot(id: PlayableId, slot: number): void {
    if (!this.cards.has(id) || !isUnlocked(id, this.unlocked)) return;
    this.selection = assignSlot(this.selection, id, slot, this.unlocked);
    this.applySelection(true);
    this.focusKeyEl(id);
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    this.keyMode = mode;
    this.applyMode();
    this.applySelection(false);
  }

  private applyMode(): void {
    const help = this.layer.querySelector('.team-help-keys') as HTMLElement | null;
    if (!help) return;
    if (this.keyMode === 'touch') help.innerHTML = keysFor('touch').texts.teamHelp;
    else help.innerHTML = '<strong>Keys:</strong> arrows move · Enter / Space / J pick · 1 2 3 set slot · Esc back';
    this.layer.dataset.mode = this.keyMode;
  }

  private applySelection(announce: boolean): void {
    const ids = teamIds(this.selection);
    for (const id of this.visible) {
      const btn = this.cards.get(id)!;
      const h = PLAYABLES[id];
      const unlocked = isUnlocked(id, this.unlocked);
      const slot = slotOf(this.selection, id);
      btn.classList.toggle('is-locked', !unlocked);
      btn.classList.toggle('is-selected', unlocked && slot >= 0);
      btn.setAttribute('aria-pressed', String(unlocked && slot >= 0));
      btn.setAttribute('aria-disabled', String(!unlocked));
      const badge = btn.querySelector('.team-badge') as HTMLElement;
      badge.textContent = slot >= 0 && unlocked ? String(slot + 1) : '';
      const label = !unlocked
        ? `${h.name}, locked. Bring a ${h.name} home to unlock.`
        : slot >= 0
          ? `${h.name}, in team slot ${slot + 1}. ${elementInfo(h.element).label} ${h.role}, ${h.hp} HP. Attack: ${h.attack} Abilities: ${h.q.name}, ${h.e.name}. ${this.keyMode === 'touch' ? 'Tap again to remove.' : 'Press Enter to remove.'}`
          : `${h.name}, ${elementInfo(h.element).label} ${h.role}, ${h.hp} HP, speed ${h.speed.toFixed(1)}. Attack: ${h.attack} Abilities: ${h.q.name}: ${h.q.desc} ${h.e.name}: ${h.e.desc}. ${this.keyMode === 'touch' ? 'Tap to add to team.' : 'Press Enter to add to team.'}`;
      btn.setAttribute('aria-label', label + (unlocked ? this.affinityLabel(id) : ''));

      btn.dataset.slot = unlocked && slot >= 0 ? String(slot + 1) : '';
      btn.dataset.locked = unlocked ? '0' : '1';
      btn.dataset.el = h.element;
    }

    this.slotsEl.innerHTML = ([0, 1, 2] as const)
      .map((i) => {
        const id = this.selection.slots[i];
        if (!id) {
          return `<li class="team-slot is-empty" data-testid="team-slot-${i}">
          <kbd class="keycap team-slot-key">${i + 1}</kbd>
          <span class="team-slot-med empty" aria-hidden="true">${icon('sparkle')}</span>
          <span class="team-slot-info"><strong>Empty slot</strong><span>Choose a familiar</span></span>
        </li>`;
        }
        const h = PLAYABLES[id];
        const el = elementInfo(h.element);
        return `<li class="team-slot is-filled" data-testid="team-slot-${i}" data-id="${id}" style="--el:${el.color}; --el-hi:${el.light}; --el-pale:${el.pale}">
        <kbd class="keycap team-slot-key">${i + 1}</kbd>
        <span class="team-slot-med"><img src="${h.portrait}" alt="" draggable="false"></span>
        <span class="team-slot-info"><strong>${h.name}</strong><span>${el.label} · ${h.role} · ${h.hp} HP</span></span>
      </li>`;
      })
      .join('');

    const elements = ids.map((id) => PLAYABLES[id].element);
    const reactions = reactionsForTeam(elements);
    if (reactions.length > 0) {
      this.reactionsEl.innerHTML = `<div class="team-react-chips">${reactions
        .map((r) => {
          const f = reactionFormula(r);
          const gems = f.elements
            .filter((el): el is NonNullable<typeof el> => !!el)
            .map((el) => `<span class="react-gem" aria-hidden="true">${gemMarkup(el)}</span>`)
            .join('');
          return `<span class="team-react-chip" data-reaction="${r.id}" title="${r.desc}">${gems}<span class="team-react-name">${r.name}</span></span>`;
        })
        .join('')}</div>`;
    } else {
      this.reactionsEl.innerHTML = `<p class="team-react-warning">${icon('sparkle')}<span>No reactions yet! Mix two different elements — like Fire + Water — to set one off.</span></p>`;
    }

    const ready = canStart(this.selection);
    this.startBtn.disabled = !ready;
    this.startBtn.setAttribute('aria-disabled', String(!ready));
    this.layer.classList.toggle('is-ready', ready);
    const count = `${ids.length} / 3`;
    if (this.pickCountEl.textContent !== count) this.pickCountEl.textContent = count;
    if (this.headCountEl.textContent !== count) this.headCountEl.textContent = count;
    this.headCountEl.parentElement?.classList.toggle('is-ready', ready);
    if (announce) {
      this.announceEl.textContent = `${ids.length} of 3 picked. ${ids.map((id) => PLAYABLES[id].name).join(', ')}.${ready ? ' Ready to start.' : ''}`;
    }
    if (this.focusKey === FOCUS_START && !ready) {
      this.focusKeyEl(this.visible[this.visible.length - 1]!);
    }
  }

  private startTeam(): void {
    if (!this.resolve) return;
    if (!canStart(this.selection)) return;
    const team = this.selection.slots.map((id) => id as PlayableId);
    this.finish(team);
  }

  private cancel(): void {
    if (!this.resolve) return;
    this.finish(null);
  }

  private finish(result: PlayableId[] | null): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    this.layer.classList.remove('is-open');
    this.layer.classList.add('is-leaving');
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (!this.resolve) {
        this.layer.hidden = true;
        this.layer.classList.remove('is-leaving');
      }
    }, 180);
    resolve(result);
  }
}
