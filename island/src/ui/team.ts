import type { Bond, BondStat, Bonds, PlayableId, StageId, WildId } from '../core/contracts.ts';
import { STAGE_AFFINITY, affinityOf } from '../core/affinity.ts';
import {
  BOND,
  BOND_STATS,
  MAX_BOND_LEVEL,
  bondOf,
  bondProgress,
  bondTitle,
  chooseCharged,
  hasChoice,
  movePoint,
  pointBoost,
  pointsLeft,
} from '../game/bond.ts';
import { SECOND_CHARGED, chosenCharged } from '../game/second-charged.ts';
import { HEROES } from '../game/tuning.ts';
import { PLAYABLES, PLAYABLE_ORDER, attackText, elementInfo, visiblePlayableOrder } from './data.ts';
import { createPadListener } from './gamepad.ts';
import { emblemMarkup, gemMarkup, icon, type IconName } from './icons.ts';
import { reactionFormula, reactionsForTeam } from './lessons.ts';
import { isKeyMode, keysFor, type KeyMode } from './keys.ts';
import { stageDisplayName } from './stage-meta.ts';
import {
  assignSlot,
  canStart,
  homeStage,
  isUnlocked,
  makeSelection,
  slotOf,
  teamIds,
  toggleFamiliar,
  type TeamSelection,
  nextFocus,
  nextSlot,
  teamGroups,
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
const FOCUS_BOND = 'bond';
const FOCUS_FIRST = 'charged:1';
const FOCUS_SECOND = 'charged:2';

const STAT_ROWS: Record<BondStat, { name: string; icon: IconName; sign: '+' | '−'; text: string }> = {
  attack: { name: 'Attack', icon: 'sword', sign: '+', text: 'Basic attacks' },
  defense: { name: 'Defense', icon: 'shield', sign: '−', text: 'Damage it takes' },
  speed: { name: 'Speed', icon: 'feather', sign: '+', text: 'Running and dodging' },
  arcane: { name: 'Arcane', icon: 'sparkle', sign: '+', text: 'Abilities and combos' },
};

const pointCount = (n: number): string => (n === 1 ? '1 point' : `${n} points`);

export class TeamSelectScreen {
  readonly layer: HTMLElement;
  private cards = new Map<PlayableId, HTMLButtonElement>();
  private gridEl: HTMLElement;
  private detailEl: HTMLElement;
  private slotsEl: HTMLElement;
  private reactionsEl: HTMLElement;
  private startBtn: HTMLButtonElement;
  private backBtn: HTMLButtonElement;
  private countEl: HTMLElement;
  private announceEl: HTMLElement;
  private selection: TeamSelection = makeSelection([], []);
  private unlocked: WildId[] = [];
  private visible: PlayableId[] = [...PLAYABLE_ORDER];
  private focusKey: string = FOCUS_BACK;
  /** The card whose details the panel shows. */
  private detailId: PlayableId = PLAYABLE_ORDER[0]!;
  /** What the panel showed when the finger came down. */
  private shownAtPress: PlayableId | null = null;
  private keyMode: KeyMode = 'auto';
  private resolve: ((team: PlayableId[] | null) => void) | null = null;
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private stage: StageId | null = null;
  private hideTimer = 0;
  private bonds: Bonds = {};
  private onBond: ((id: PlayableId, bond: Bond) => void) | null = null;
  /** The panel shows the bond instead of the abilities. */
  private bondOpen = false;
  /** Familiars below this bond level can be looked at, but not picked. */
  private minLevel = 1;

  constructor() {
    let index = 0;
    const groups = teamGroups(PLAYABLE_ORDER)
      .map(({ stage, ids }) => {
        const place = stage ? stageDisplayName(stage) : 'Starters';
        const cards = ids.map((id) => this.cardMarkup(id, index++, stage ? place : '')).join('');
        return `<section class="crew-group" data-stage="${stage ?? 'starters'}" aria-label="${place}">
          <h2 class="crew-group-name">${place}</h2>
          <div class="crew-cards">${cards}</div>
        </section>`;
      })
      .join('');

    this.layer = document.createElement('section');
    this.layer.className = 'layer team-layer';
    this.layer.dataset.testid = 'team-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'team-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="crew-scrim" aria-hidden="true"></div>
      <div class="crew-inner">
        <header class="crew-head">
          <button type="button" tabindex="-1" class="btn btn-soft crew-back" data-testid="team-back">
            <span class="btn-ico crew-back-ico">${icon('arrowRight')}</span><span>Back</span>
          </button>
          <h1 class="crew-heading" id="team-heading">Choose Your Team</h1>
          <p class="crew-sub" data-testid="team-sub"></p>
        </header>
        <div class="crew-board">
          <div class="crew-grid" role="group" aria-label="Familiars">${groups}</div>
          <aside class="crew-detail" data-testid="team-detail" aria-label="Details"></aside>
        </div>
        <footer class="card crew-bar" aria-label="Your team">
          <div class="crew-bar-title"><h2>Your Team</h2><span class="crew-count" data-testid="team-count">0 / 3</span></div>
          <ul class="crew-slots" data-testid="team-slots"></ul>
          <div class="crew-react">
            <h3>Team reactions</h3>
            <div class="crew-reactions" data-testid="team-reactions"></div>
          </div>
          <button type="button" tabindex="-1" class="btn btn-primary crew-start" data-testid="team-start" disabled>
            <span class="btn-ico">${icon('play')}</span><span>Start Run</span>
          </button>
        </footer>
        <p class="crew-help"></p>
        <div class="sr-only team-announce" aria-live="polite"></div>
      </div>`;

    this.gridEl = this.layer.querySelector('.crew-grid') as HTMLElement;
    this.detailEl = this.layer.querySelector('.crew-detail') as HTMLElement;
    this.slotsEl = this.layer.querySelector('.crew-slots') as HTMLElement;
    this.applyMode();
    this.reactionsEl = this.layer.querySelector('.crew-reactions') as HTMLElement;
    this.startBtn = this.layer.querySelector('[data-testid="team-start"]') as HTMLButtonElement;
    this.backBtn = this.layer.querySelector('[data-testid="team-back"]') as HTMLButtonElement;
    this.countEl = this.layer.querySelector('.crew-count') as HTMLElement;
    this.announceEl = this.layer.querySelector('.team-announce') as HTMLElement;

    for (const id of PLAYABLE_ORDER) {
      const btn = this.layer.querySelector(`.crew-card[data-id="${id}"]`) as HTMLButtonElement;
      this.cards.set(id, btn);
      btn.addEventListener('click', () => {
        if (!this.resolve) return;
        // With a finger there is no hover: the first tap only shows the card.
        const acts = this.keyMode !== 'touch' || this.shownAtPress === id;
        this.shownAtPress = id;
        if (acts && this.canPick(id)) this.toggle(id);
        else this.focusKeyEl(id);
      });
    }
    // The press moves the focus, and with it the panel, before the click arrives.
    this.layer.addEventListener('pointerdown', () => (this.shownAtPress = this.detailId), true);
    this.detailEl.addEventListener('click', (e) => {
      if (!this.resolve) return;
      const target = e.target as Element;
      if (target.closest('.crew-do')) this.toggle(this.detailId);
      const key = target.closest<HTMLElement>('[data-focus]')?.dataset.focus;
      if (key) this.usePanel(key);
    });
    // Keeps the key target in step with focus moved by a click or assistive tech.
    this.layer.addEventListener('focusin', (e) => {
      if (e.target === this.startBtn) this.focusKey = FOCUS_START;
      else if (e.target === this.backBtn) this.focusKey = FOCUS_BACK;
      else if (this.detailEl.contains(e.target as Node))
        this.focusKey = (e.target as HTMLElement).dataset.focus ?? this.focusKey;
      else
        for (const [id, btn] of this.cards) {
          if (e.target !== btn) continue;
          this.focusKey = id;
          this.showDetail(id);
        }
    });
    this.gridEl.addEventListener('pointermove', (e) => {
      // Layout changes under a resting mouse also send events, but without movement.
      if (e.pointerType !== 'mouse' || !this.resolve || (e.movementX === 0 && e.movementY === 0)) return;
      const card = (e.target as Element).closest<HTMLElement>('.crew-card');
      const id = card?.dataset.id as PlayableId | undefined;
      if (!id || id === this.detailId) return;
      // One marker on the grid: the pointer takes the focus along, but never away from Start or Back.
      if (this.cards.has(this.focusKey as PlayableId) || this.inPanel(this.focusKey))
        this.cards.get(id)!.focus({ preventScroll: true });
      else this.showDetail(id);
    });
    this.backBtn.addEventListener('click', () => this.cancel());
    this.startBtn.addEventListener('click', () => this.startTeam());
  }

  show(options: {
    unlocked: WildId[];
    team: PlayableId[];
    stage?: StageId;
    unlockedStages?: readonly StageId[];
    bonds?: Bonds;
    onBond?: (id: PlayableId, bond: Bond) => void;
    minLevel?: number;
  }): Promise<PlayableId[] | null> {
    if (this.resolve) this.cancel();
    window.clearTimeout(this.hideTimer);
    this.unlocked = Array.from(new Set((options.unlocked ?? []).filter((id) => id in PLAYABLES)));
    this.visible = visiblePlayableOrder(this.unlocked, options.unlockedStages);
    for (const [id, btn] of this.cards) btn.hidden = !this.visible.includes(id);
    let groups = 0;
    for (const group of this.gridEl.querySelectorAll<HTMLElement>('.crew-group')) {
      group.hidden = !group.querySelector('.crew-card:not([hidden])');
      if (!group.hidden) groups++;
    }
    this.gridEl.style.setProperty('--groups', String(groups));
    this.gridEl.classList.toggle('is-columns', groups > 3);
    this.gridEl.scrollTop = 0;
    this.bonds = { ...options.bonds };
    this.onBond = options.onBond ?? null;
    this.minLevel = options.minLevel ?? 1;
    this.showAffinity(options.stage ?? null);
    this.bondOpen = false;
    this.focusKey = FOCUS_BACK;
    this.selection = makeSelection(
      (options.team ?? []).filter((id) => this.canPick(id)),
      this.unlocked
    );
    this.layer.hidden = false;
    this.layer.classList.remove('is-leaving');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.detailId = teamIds(this.selection)[0] ?? this.visible.find((id) => this.canPick(id)) ?? this.visible[0]!;
    this.applySelection(false);
    const startKey = canStart(this.selection) ? FOCUS_START : this.detailId;
    this.focusKey = startKey;
    this.focusKeyEl(startKey);
    this.revealInGrid(this.cards.get(this.detailId)!);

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
        if (!e.repeat) this.goBack();
        return;
      }
      const key = e.key;
      const lower = key.toLowerCase();
      if (lower === '1' || lower === '2' || lower === '3') {
        if (this.cards.has(this.focusKey as PlayableId)) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) this.assignToSlot(this.focusKey as PlayableId, Number(lower) - 1);
        }
        return;
      }
      if (lower === 'b') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.openBond(!this.bondOpen);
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
      if (a === 'back') this.goBack();
      else if (a === 'other') this.openBond(!this.bondOpen);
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

  private canPick(id: PlayableId): boolean {
    return isUnlocked(id, this.unlocked) && bondProgress(bondOf(this.bonds, id).xp).level >= this.minLevel;
  }

  private toggle(id: PlayableId): void {
    if (!this.canPick(id)) return;
    this.selection = toggleFamiliar(this.selection, id, this.unlocked);
    this.applySelection(true);
    this.focusKeyEl(id);
  }

  private showAffinity(stage: StageId | null): void {
    // In the second archive the red pen decides, and it changes its mind on every island.
    const redPen = stage === 'archive' && this.minLevel > 1;
    if (redPen) stage = null;
    this.stage = stage;
    const rule = stage ? STAGE_AFFINITY[stage] : null;
    const sub = this.layer.querySelector('.crew-sub') as HTMLElement;
    sub.innerHTML =
      stage && rule
        ? `<span class="crew-where">In ${stageDisplayName(stage)}:</span> <b class="is-strong">${elementInfo(rule.strong).label}<span> hits harder</span> ▲</b> <b class="is-soft">${elementInfo(rule.soft).label}<span> hits softer</span> ▼</b>`
        : redPen
          ? 'A red pen crosses out one element per island: mix your team'
          : 'Pick three different familiars for this run';
    if (this.minLevel > 1)
      sub.insertAdjacentHTML('afterbegin', `<b class="crew-gate">Bond level ${this.minLevel} and up</b> `);
    sub.classList.toggle('has-rule', rule !== null);
    for (const [id, card] of this.cards) {
      const hit = affinityOf(stage, PLAYABLES[id].element);
      const arrow = card.querySelector('.crew-affinity') as HTMLElement;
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
    const list: string[] = [FOCUS_BACK, ...this.visible, ...this.panelRows().flat()];
    if (canStart(this.selection)) list.push(FOCUS_START);
    return list;
  }

  private keyEl(key: string): HTMLButtonElement | null {
    if (key === FOCUS_BACK) return this.backBtn;
    if (key === FOCUS_START) return this.startBtn;
    if (this.inPanel(key)) return this.detailEl.querySelector(`[data-focus="${key}"]`);
    return this.cards.get(key as PlayableId) ?? null;
  }

  private focusKeyEl(key: string): void {
    const el = this.keyEl(key);
    if (!el || el.disabled) return;
    this.focusKey = key;
    el.focus({ preventScroll: true });
    if (this.inPanel(key)) el.scrollIntoView({ block: 'nearest' });
    else this.revealInGrid(el);
  }

  /** Keeps a keyboard or gamepad focused card inside the scrolling grid on short screens. */
  private revealInGrid(el: HTMLElement): void {
    const grid = this.gridEl;
    if (!grid.contains(el) || grid.scrollHeight <= grid.clientHeight + 1) return;
    const g = grid.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // Room above for the stage name.
    if (r.top - 26 < g.top) grid.scrollTop -= g.top - r.top + 26;
    else if (r.bottom + 8 > g.bottom) grid.scrollTop += r.bottom - g.bottom + 8;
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
    const rows = this.gridRows();
    this.focusKeyEl(
      nextFocus(this.focusKey, dir, rows, FOCUS_BACK, FOCUS_START, startOk, this.detailId, this.panelRows())
    );
  }

  private inPanel(key: string): boolean {
    return key === FOCUS_BOND || key.includes(':');
  }

  /** What can be focused in the detail panel, as it lies on screen. */
  private panelRows(): string[][] {
    if (!isUnlocked(this.detailId, this.unlocked)) return [];
    if (!this.bondOpen) return [[FOCUS_BOND]];
    const ways = hasChoice(bondOf(this.bonds, this.detailId)) ? [[FOCUS_FIRST, FOCUS_SECOND]] : [];
    return [[FOCUS_BOND], ...ways, ...BOND_STATS.map((stat) => [`${stat}:-`, `${stat}:+`])];
  }

  /** Back closes the bond first when the focus is in it. */
  private goBack(): void {
    if (this.bondOpen && this.inPanel(this.focusKey)) this.openBond(false);
    else this.cancel();
  }

  private openBond(open: boolean): void {
    if (!isUnlocked(this.detailId, this.unlocked)) return;
    this.bondOpen = open;
    this.renderDetail();
    this.detailEl.scrollTop = 0;
    this.focusKeyEl(open ? this.panelRows()[1]!.at(-1)! : this.detailId);
  }

  private usePanel(key: string): void {
    if (key === FOCUS_BOND) {
      this.bondOpen = !this.bondOpen;
      this.renderDetail();
      this.detailEl.scrollTop = 0;
      return;
    }
    const id = this.detailId;
    if (key === FOCUS_FIRST || key === FOCUS_SECOND) {
      const chosen = chooseCharged(bondOf(this.bonds, id), key === FOCUS_SECOND);
      if (!chosen) return;
      this.bonds[id] = chosen;
      this.onBond?.(id, chosen);
      this.renderDetail();
      this.announceEl.textContent = `Charged attack: ${chosenCharged(id, chosen).name}.`;
      return;
    }
    const [stat, sign] = key.split(':') as [BondStat, string];
    const bond = movePoint(bondOf(this.bonds, id), stat, sign === '+' ? 1 : -1);
    if (!bond) return;
    this.bonds[id] = bond;
    this.onBond?.(id, bond);
    this.showPoints(id);
    this.renderDetail();
    this.announceEl.textContent = `${STAT_ROWS[stat].name} ${bond.points[stat]}. ${pointCount(pointsLeft(bond))} left.`;
  }

  /** The mark on a card with points that wait to be placed. */
  private showPoints(id: PlayableId): void {
    const card = this.cards.get(id)!;
    const bond = bondOf(this.bonds, id);
    const left = isUnlocked(id, this.unlocked) ? pointsLeft(bond) : 0;
    const mark = card.querySelector('.crew-points') as HTMLElement;
    mark.hidden = left === 0;
    mark.textContent = `+${left}`;
    card.classList.toggle('is-bond-max', bondProgress(bond.xp).level === MAX_BOND_LEVEL);
  }

  /** The layout decides which cards share a row, so the rows are read off the screen. */
  private gridRows(): PlayableId[][] {
    const rows: { top: number; cells: { id: PlayableId; left: number }[] }[] = [];
    for (const id of this.visible) {
      const { offsetTop: top, offsetLeft: left } = this.cards.get(id)!;
      const row = rows.find((r) => Math.abs(r.top - top) < 12);
      if (row) row.cells.push({ id, left });
      else rows.push({ top, cells: [{ id, left }] });
    }
    return rows
      .sort((a, b) => a.top - b.top)
      .map((r) => r.cells.sort((a, b) => a.left - b.left).map((cell) => cell.id));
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
    if (this.inPanel(this.focusKey)) {
      this.usePanel(this.focusKey);
      return;
    }
    const id = this.focusKey as PlayableId;
    if (!this.cards.has(id)) return;
    if (!this.canPick(id)) {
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
    this.toggle(id);
  }

  private assignToSlot(id: PlayableId, slot: number): void {
    if (!this.cards.has(id) || !this.canPick(id)) return;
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
    const help = this.layer.querySelector('.crew-help') as HTMLElement;
    help.innerHTML =
      this.keyMode === 'touch'
        ? 'Tap a familiar to see what it does · tap it again or use the button to pick'
        : '<strong>Keys:</strong> arrows move · Enter / Space / J pick · 1 2 3 set slot · B bond · Esc back';
    this.layer.dataset.mode = this.keyMode;
  }

  private cardMarkup(id: PlayableId, index: number, place: string): string {
    const h = PLAYABLES[id];
    return `<button type="button" tabindex="-1" class="crew-card" data-testid="team-card-${id}" data-id="${id}" data-el="${h.element}"
      style="${this.elementVars(id)}; --i:${index}">
      <span class="crew-card-in"><span class="crew-card-body">
        <span class="crew-face"><img src="${h.portrait}" alt="" draggable="false"></span>
        <span class="crew-card-text">
          <strong class="crew-name">${h.name}</strong>
          <span class="crew-el">${emblemMarkup(h.element, 'crew-emblem')}${elementInfo(h.element).label}<span class="crew-affinity" hidden></span></span>
          <span class="crew-home">${place}</span>
        </span>
      </span></span>
      <span class="crew-lock" aria-hidden="true">${icon('lock')}</span>
      <span class="crew-badge" aria-hidden="true"></span>
      <span class="crew-points" aria-hidden="true" hidden></span>
      <span class="crew-needs" aria-hidden="true" hidden></span>
    </button>`;
  }

  private elementVars(id: PlayableId): string {
    const el = elementInfo(PLAYABLES[id].element);
    return `--el:${el.color}; --el-hi:${el.light}; --el-dark:${el.dark}; --el-pale:${el.pale}`;
  }

  /** Points the detail panel at a card. */
  private showDetail(id: PlayableId): void {
    if (id === this.detailId && this.detailEl.dataset.id === id) return;
    this.detailId = id;
    this.renderDetail();
  }

  private renderDetail(): void {
    const id = this.detailId;
    const h = PLAYABLES[id];
    const el = elementInfo(h.element);
    const unlocked = isUnlocked(id, this.unlocked);
    const hit = affinityOf(this.stage, h.element);
    const changed = this.detailEl.dataset.id !== id;
    for (const [other, card] of this.cards) card.classList.toggle('is-shown', other === id);
    this.detailEl.dataset.id = id;
    this.detailEl.style.cssText = this.elementVars(id);
    this.detailEl.classList.toggle('is-locked', !unlocked);
    const bond = bondOf(this.bonds, id);
    const progress = bondProgress(bond.xp);
    const title = unlocked ? bondTitle(progress.level) : null;
    const showBond = unlocked && this.bondOpen;
    this.detailEl.classList.toggle('is-bond', showBond);
    this.detailEl.classList.toggle('is-bond-max', unlocked && progress.level === MAX_BOND_LEVEL);

    const line = (glyph: string, title: string, text: string) =>
      `<li><span class="crew-do-ico">${glyph}</span><p><strong>${title}</strong> <span>${text}</span></p></li>`;
    const stats = unlocked
      ? `<div class="crew-stats">
          <span class="hp">${icon('heart')}<b>${h.hp}</b> HP</span>
          <span class="spd">${icon('feather')}<b>${(h.speed * pointBoost(bond.points.speed)).toFixed(1)}</b> speed</span>
        </div>`
      : '';
    const body = unlocked
      ? `<ul class="crew-does">
          ${line(icon('sword'), 'Attack', attackText(id, bond))}
          ${line(icon(h.q.icon), h.q.name, h.q.desc)}
          ${line(icon(h.e.icon), h.e.name, h.e.desc)}
        </ul>`
      : `<ol class="crew-does crew-steps">
          ${this.unlockSteps(id)
            .map(([title, text], i) => line(String(i + 1), title, text))
            .join('')}
        </ol>`;
    this.detailEl.innerHTML = `<div class="crew-detail-in">
        <div class="crew-detail-top"><div class="crew-detail-head">
          <span class="crew-face"><img src="${h.portrait}" alt="" draggable="false">${unlocked ? '' : `<span class="crew-lock" aria-hidden="true">${icon('lock')}</span>`}</span>
          <div class="crew-detail-title">
            <h2 data-testid="team-detail-name">${h.name}</h2>
            <p class="crew-role">${h.role}</p>
            <span class="crew-el">${emblemMarkup(h.element, 'crew-emblem')}${el.label}${hit ? `<span class="crew-affinity is-${hit}">${hit === 'strong' ? '▲' : '▼'}<span> hits ${hit === 'strong' ? 'harder' : 'softer'} here</span></span>` : ''}${title ? `<b class="crew-title" data-testid="team-bond-title">${title}</b>` : ''}</span>
          </div>
        </div>${stats}</div>
        ${unlocked ? this.bondMarkup(bond) : ''}
        ${showBond ? this.pointsMarkup(bond, id) : body}
        ${this.actionMarkup(id, unlocked)}
      </div>`;
    if (changed && this.resolve) {
      this.detailEl.firstElementChild?.animate(
        [
          { opacity: 0.35, transform: 'translateX(-8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 150, easing: 'ease-out' }
      );
    }
    // The markup is new, so the focus has to be given back.
    if (this.resolve && this.inPanel(this.focusKey)) {
      const el = this.keyEl(this.focusKey);
      if (el) el.focus({ preventScroll: true });
      else this.focusKeyEl(id);
    }
  }

  private bondMarkup(bond: Bond): string {
    const { level, into, need } = bondProgress(bond.xp);
    const left = pointsLeft(bond);
    const label = `Bond level ${level}${need > 0 ? `, ${into} of ${need} XP` : ', the highest'}${left > 0 ? `, ${pointCount(left)} to place` : ''}. ${this.bondOpen ? 'Shows the abilities.' : 'Shows its points.'}`;
    return `<button type="button" tabindex="-1" class="crew-bond" data-focus="${FOCUS_BOND}" data-testid="team-bond"
        aria-expanded="${this.bondOpen}" aria-label="${label}">
        <span class="crew-bond-heart">${icon('heart')}<b>${level}</b></span>
        <span class="crew-bond-mid">
          <span class="crew-bond-line"><strong><span class="long">Bond</span><span class="short">${bondTitle(level) ?? 'Bond'}</span></strong><span>${need > 0 ? `${into} / ${need} XP` : 'Highest level'}</span></span>
          <span class="crew-bond-bar"><i style="width:${need > 0 ? (into / need) * 100 : 100}%"></i></span>
        </span>
        ${left > 0 ? `<span class="crew-points">+${left}</span>` : ''}
        <span class="crew-bond-more">${icon(this.bondOpen ? 'x' : 'arrowRight')}</span>
      </button>`;
  }

  private chargedMarkup(bond: Bond, id: PlayableId): string {
    const ways = [HEROES[id].charged, SECOND_CHARGED[id]];
    if (!hasChoice(bond))
      return `<p class="crew-bond-note" data-testid="team-charged-later">At bond level ${BOND.choiceLevel} it learns another charged attack: <b>${ways[1]!.name}</b>.</p>`;
    const cards = ways.map((way, i) => {
      const on = (i === 1) === !!bond.second;
      return `<button type="button" role="radio" tabindex="-1" class="crew-charge" data-focus="${i ? FOCUS_SECOND : FOCUS_FIRST}" data-testid="team-charged-${i + 1}"
          aria-checked="${on}"><strong>${way.name}</strong><span>${way.desc}</span></button>`;
    });
    return `<div class="crew-charges" role="radiogroup" aria-label="Charged attack">
        <p class="crew-bond-note"><b>Charged attack.</b> Pick one, change it any time.</p>
        <div class="crew-charge-pair">${cards.join('')}</div>
      </div>`;
  }

  private pointsMarkup(bond: Bond, id: PlayableId): string {
    const { level } = bondProgress(bond.xp);
    const left = pointsLeft(bond);
    const next = BOND.pointLevels.find((l) => l > level);
    const note =
      left > 0
        ? `<b>${pointCount(left)} left</b> to place. Move them any time.`
        : next
          ? `<b>0 points left.</b> The next one comes at bond level ${next}.`
          : '<b>0 points left.</b> Move them any time.';
    const charged = this.chargedMarkup(bond, id);
    const step = (stat: BondStat, sign: '-' | '+', off: boolean): string =>
      `<button type="button" tabindex="-1" class="crew-step" data-focus="${stat}:${sign}" data-testid="team-point-${stat}-${sign === '+' ? 'add' : 'take'}"
        aria-disabled="${off}" aria-label="${sign === '+' ? 'Add a point to' : 'Take a point from'} ${STAT_ROWS[stat].name}"><span>${sign === '+' ? '+' : '−'}</span></button>`;
    const rows = BOND_STATS.map((stat) => {
      const row = STAT_ROWS[stat];
      const n = bond.points[stat];
      return `<li data-stat="${stat}">
          <span class="crew-do-ico">${icon(row.icon)}</span>
          <p><strong>${row.name}${n > 0 ? ` <em>${row.sign}${n * BOND.pointValue}%</em>` : ''}</strong><span>${row.text}</span></p>
          <span class="crew-steps-pair">${step(stat, '-', n === 0)}<b data-testid="team-point-${stat}">${n}</b>${step(stat, '+', left === 0)}</span>
        </li>`;
    }).join('');
    return `<div class="crew-bond-page">${hasChoice(bond) ? charged : ''}<p class="crew-bond-note" data-testid="team-points-left">${note}</p><ul class="crew-does crew-stat-rows">${rows}</ul>${hasChoice(bond) ? '' : charged}</div>`;
  }

  private unlockSteps(id: PlayableId): [string, string][] {
    const stage = homeStage(id);
    const place = stage ? stageDisplayName(stage) : 'the wild';
    return [
      ['Find it', `It lives in ${place}.`],
      ['Tame it', `Weaken it until it wavers, then stay close and hold ${keysFor(this.keyMode).words.tame}.`],
      ['Bring it home', 'Complete the stage with it at your side.'],
    ];
  }

  /** On touch the footer is the button that changes the team, elsewhere a line that says what a click does. */
  private actionMarkup(id: PlayableId, unlocked: boolean): string {
    const line = (html: string) => `<p class="crew-action" data-testid="team-detail-action">${html}</p>`;
    if (!unlocked) return line(`${icon('lock')}<span>Locked until you bring it home</span>`);
    if (!this.canPick(id))
      return line(
        `${icon('heart')}<span data-testid="team-needs-level">Needs bond level ${this.minLevel}. Runs together raise it</span>`
      );
    const slot = slotOf(this.selection, id);
    const next = nextSlot(this.selection);
    const leaving = slot < 0 ? this.selection.slots[next] : null;
    if (this.keyMode === 'touch') {
      const word = slot >= 0 ? 'Remove' : leaving ? `Replace ${PLAYABLES[leaving].name}` : 'Pick';
      return `<button type="button" tabindex="-1" class="btn ${slot >= 0 ? 'btn-soft' : 'btn-primary'} crew-do" data-testid="team-detail-action">${word}</button>`;
    }
    const press = 'Click<span class="crew-enter"> or press Enter</span>';
    return slot >= 0
      ? line(`<b class="crew-badge">${slot + 1}</b><span>In your team. ${press} to remove</span>`)
      : line(
          `<b class="crew-badge is-next">${next + 1}</b><span>${press} to pick${leaving ? `. Replaces ${PLAYABLES[leaving].name}` : ''}</span>`
        );
  }

  private applySelection(announce: boolean): void {
    const ids = teamIds(this.selection);
    for (const id of this.visible) {
      const btn = this.cards.get(id)!;
      const h = PLAYABLES[id];
      const unlocked = isUnlocked(id, this.unlocked);
      const slot = slotOf(this.selection, id);
      this.showPoints(id);
      const bond = bondOf(this.bonds, id);
      const left = pointsLeft(bond);
      const early = unlocked && !this.canPick(id);
      const needs = btn.querySelector('.crew-needs') as HTMLElement;
      needs.hidden = !early;
      needs.innerHTML = `<span class="long">Needs level ${this.minLevel}</span><span class="short">Level ${this.minLevel}</span>`;
      btn.classList.toggle('is-early', early);
      btn.classList.toggle('is-locked', !unlocked);
      btn.classList.toggle('is-selected', unlocked && slot >= 0);
      btn.setAttribute('aria-pressed', String(unlocked && slot >= 0));
      btn.setAttribute('aria-disabled', String(!unlocked || early));
      const badge = btn.querySelector('.crew-badge') as HTMLElement;
      badge.textContent = slot >= 0 && unlocked ? String(slot + 1) : '';
      const label = !unlocked
        ? `${h.name}, locked. ${this.unlockSteps(id)
            .map(([, text]) => text)
            .join(' ')}`
        : early
          ? `${h.name}, ${elementInfo(h.element).label} ${h.role}. Needs bond level ${this.minLevel}.`
          : slot >= 0
            ? `${h.name}, in team slot ${slot + 1}. ${elementInfo(h.element).label} ${h.role}, ${h.hp} HP. Attack: ${attackText(h.id, bond)} Abilities: ${h.q.name}, ${h.e.name}. ${this.keyMode === 'touch' ? 'Tap to see it, tap again to remove.' : 'Press Enter to remove.'}`
            : `${h.name}, ${elementInfo(h.element).label} ${h.role}, ${h.hp} HP, speed ${h.speed.toFixed(1)}. Attack: ${attackText(h.id, bond)} Abilities: ${h.q.name}: ${h.q.desc} ${h.e.name}: ${h.e.desc}. ${this.keyMode === 'touch' ? 'Tap to see it, tap again to add to team.' : 'Press Enter to add to team.'}`;
      btn.setAttribute(
        'aria-label',
        label +
          (unlocked
            ? `${this.affinityLabel(id)} Bond level ${bondProgress(bond.xp).level}.${left > 0 ? ` ${pointCount(left)} to place.` : ''}`
            : '')
      );
      btn.dataset.slot = unlocked && slot >= 0 ? String(slot + 1) : '';
      btn.dataset.locked = unlocked ? '0' : '1';
      btn.dataset.el = h.element;
    }

    this.slotsEl.innerHTML = ([0, 1, 2] as const)
      .map((i) => {
        const id = this.selection.slots[i];
        if (!id) {
          return `<li class="crew-slot is-empty" data-testid="team-slot-${i}">
          <span class="crew-face"><b class="crew-badge">${i + 1}</b></span>
          <span class="crew-slot-info"><strong>Empty</strong><span>Pick one</span></span>
        </li>`;
        }
        const h = PLAYABLES[id];
        const max = bondProgress(bondOf(this.bonds, id).xp).level === MAX_BOND_LEVEL;
        return `<li class="crew-slot is-filled${max ? ' is-bond-max' : ''}" data-testid="team-slot-${i}" data-id="${id}" style="${this.elementVars(id)}">
        <span class="crew-face"><img src="${h.portrait}" alt="" draggable="false"><b class="crew-badge">${i + 1}</b></span>
        <span class="crew-slot-info"><strong><span class="long">${h.name}</span><span class="short">${h.shortName}</span></strong><span>${elementInfo(h.element).label} · ${h.hp} HP</span></span>
      </li>`;
      })
      .join('');

    const reactions = reactionsForTeam(ids.map((id) => PLAYABLES[id].element));
    this.reactionsEl.innerHTML =
      reactions.length > 0
        ? reactions
            .map((r) => {
              const gems = reactionFormula(r)
                .elements.filter((el): el is NonNullable<typeof el> => !!el)
                .map((el) => gemMarkup(el))
                .join('');
              return `<span class="crew-chip" data-reaction="${r.id}" title="${r.desc}">${gems}<span>${r.name}</span></span>`;
            })
            .join('')
        : '<p class="crew-no-react">None yet. Mix two elements, like Fire + Water.</p>';

    const ready = canStart(this.selection);
    this.startBtn.disabled = !ready;
    this.startBtn.setAttribute('aria-disabled', String(!ready));
    this.layer.classList.toggle('is-ready', ready);
    const count = `${ids.length} / 3`;
    if (this.countEl.textContent !== count) this.countEl.textContent = count;
    this.renderDetail();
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
