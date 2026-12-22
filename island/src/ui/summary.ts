import type { Boon, PlayableId, RunSummary, WildId } from '../core/contracts.ts';
import { PLAYABLES, STARTER_ORDER, WILDS, elementInfo } from './data.ts';
import { clearChildren } from './dom.ts';
import { createPadListener } from './gamepad.ts';
import { formatTime, prefersReducedMotion } from './format.ts';
import { emblemMarkup, icon } from './icons.ts';
import { boonIconName } from './boonMeta.ts';

export class SummaryScreen {
  readonly layer: HTMLElement;
  private book: HTMLElement;
  private kickerEl: HTMLElement;
  private headingEl: HTMLElement;
  private storyEl: HTMLElement;
  private tamedStage: HTMLElement;
  private teamList: HTMLElement;
  private unlockedEl: HTMLElement;
  private unlockedTextEl: HTMLElement;
  private boonsList: HTMLElement;
  private timeEl: HTMLElement;
  private defeatedEl: HTMLElement;
  private comboEl: HTMLElement;
  private reactionsEl: HTMLElement;
  private playAgainBtn: HTMLButtonElement;
  private titleBtn: HTMLButtonElement;
  private resolve: ((action: 'retry' | 'title') => void) | null = null;
  private stopPad: (() => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private raf = 0;
  private hideTimer = 0;

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer summary-layer';
    this.layer.dataset.testid = 'summary-screen';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'summary-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="summary-scrim" aria-hidden="true"></div>
      <div class="book">
        <span class="book-bookmark" aria-hidden="true"></span>
        <span class="book-corner tl" aria-hidden="true"></span>
        <span class="book-corner br" aria-hidden="true"></span>
        <div class="book-pages">
          <div class="book-spine" aria-hidden="true"></div>
          <div class="book-page left">
            <div class="summary-kicker"></div>
            <h1 class="summary-heading" id="summary-heading"></h1>
            <p class="summary-story"></p>
            <div class="summary-unlocked" data-testid="summary-unlocked" hidden>
              <span class="unlocked-ico" aria-hidden="true">${icon('sparkle')}</span>
              <span class="unlocked-text"></span>
            </div>
            <div class="summary-team">
              <h3 class="section-label">Your team</h3>
              <div class="summary-team-list" data-testid="summary-team"></div>
            </div>
            <div class="summary-tamed">
              <h3 class="section-label">Tamed friends</h3>
              <div class="tamed-stage"></div>
            </div>
            <div class="summary-seal" aria-hidden="true">
              <div class="seal-ring">${emblemMarkup('earth')}</div>
              <span class="seal-text">Skybound Meadow</span>
            </div>
          </div>
          <div class="book-page right">
            <h2 class="stats-title">${icon('quill')} Your run</h2>
            <ul class="summary-stats" data-testid="summary-stats">
              <li class="stat-row"><span class="stat-ico time">${icon('clock')}</span><span class="stat-label">Time</span><strong class="stat-val" data-stat="time">00:00</strong></li>
              <li class="stat-row"><span class="stat-ico foe">${icon('sword')}</span><span class="stat-label">Familiars defeated</span><strong class="stat-val" data-stat="defeated">0</strong></li>
              <li class="stat-row"><span class="stat-ico combo">${icon('sparkle')}</span><span class="stat-label">Best combo</span><strong class="stat-val" data-stat="combo">0</strong></li>
              <li class="stat-row"><span class="stat-ico react">${icon('flame')}</span><span class="stat-label">Reactions</span><strong class="stat-val" data-stat="reactions">0</strong></li>
            </ul>
            <div class="summary-boons">
              <h3 class="section-label">Boons gathered</h3>
              <div class="boon-list"></div>
            </div>
            <div class="summary-actions">
              <button type="button" class="btn btn-primary summary-play-again" data-testid="summary-play-again">
                <span class="btn-ico">${icon('restart')}</span><span>Play again</span>
              </button>
              <button type="button" class="btn btn-soft summary-title" data-testid="summary-title">
                <span class="btn-ico">${icon('home')}</span><span>Title</span>
              </button>
            </div>
          </div>
        </div>
      </div>`;

    this.book = this.layer.querySelector('.book') as HTMLElement;
    this.kickerEl = this.layer.querySelector('.summary-kicker') as HTMLElement;
    this.headingEl = this.layer.querySelector('.summary-heading') as HTMLElement;
    this.storyEl = this.layer.querySelector('.summary-story') as HTMLElement;
    this.tamedStage = this.layer.querySelector('.tamed-stage') as HTMLElement;
    this.teamList = this.layer.querySelector('.summary-team-list') as HTMLElement;
    this.unlockedEl = this.layer.querySelector('[data-testid="summary-unlocked"]') as HTMLElement;
    this.unlockedTextEl = this.layer.querySelector('.unlocked-text') as HTMLElement;
    this.boonsList = this.layer.querySelector('.boon-list') as HTMLElement;
    this.timeEl = this.layer.querySelector('[data-stat="time"]') as HTMLElement;
    this.defeatedEl = this.layer.querySelector('[data-stat="defeated"]') as HTMLElement;
    this.comboEl = this.layer.querySelector('[data-stat="combo"]') as HTMLElement;
    this.reactionsEl = this.layer.querySelector('[data-stat="reactions"]') as HTMLElement;
    this.playAgainBtn = this.layer.querySelector('[data-testid="summary-play-again"]') as HTMLButtonElement;
    this.titleBtn = this.layer.querySelector('[data-testid="summary-title"]') as HTMLButtonElement;

    this.playAgainBtn.addEventListener('click', () => this.choose('retry'));
    this.titleBtn.addEventListener('click', () => this.choose('title'));
  }

  show(summary: RunSummary): Promise<'retry' | 'title'> {
    if (this.resolve) this.choose('retry');
    if (this.raf) cancelAnimationFrame(this.raf);
    window.clearTimeout(this.hideTimer);
    this.layer.classList.remove('is-leaving');
    this.layer.classList.toggle('is-won', summary.won);
    this.layer.classList.toggle('is-lost', !summary.won);
    this.kickerEl.textContent = summary.won ? 'The meadow blooms' : 'The blight lingers';
    this.headingEl.textContent = summary.won ? 'Victory!' : 'Brave Try!';
    this.storyEl.textContent = summary.won
      ? 'The Guardian blooms with light, the blight melts into wildflowers, and the sky belongs to the familiars once more.'
      : 'The familiars rest beneath the violet mist. The meadow remembers your courage and will bloom when you return.';

    this.renderTeam(summary.team ?? []);
    this.renderUnlocked(summary.unlocked ?? []);
    this.renderTamed(summary.tamed);
    this.renderBoons(summary.boons);

    const seconds = Math.max(0, summary.seconds);
    const totals = {
      time: seconds,
      defeated: Math.max(0, Math.round(summary.defeated)),
      combo: Math.max(0, Math.round(summary.bestCombo)),
      reactions: Math.max(0, Math.round(summary.reactions)),
    };
    const render = (t: number) => {
      this.timeEl.textContent = formatTime(t * totals.time);
      this.defeatedEl.textContent = String(Math.round(t * totals.defeated));
      this.comboEl.textContent = String(Math.round(t * totals.combo));
      this.reactionsEl.textContent = String(Math.round(t * totals.reactions));
    };
    if (prefersReducedMotion()) {
      render(1);
    } else {
      render(0);
      const start = performance.now() + 160;
      const dur = 850;
      const tick = (now: number) => {
        if (!this.resolve) return;
        const p = Math.max(0, Math.min(1, (now - start) / dur));
        const eased = 1 - Math.pow(1 - p, 3);
        render(eased);
        if (p < 1) this.raf = requestAnimationFrame(tick);
        else {
          this.raf = 0;
          render(1);
        }
      };
      this.raf = requestAnimationFrame(tick);
    }

    this.layer.hidden = false;
    void this.book.offsetWidth;
    this.layer.classList.add('is-open');
    this.playAgainBtn.focus({ preventScroll: true });

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          const next = document.activeElement === this.playAgainBtn ? this.titleBtn : this.playAgainBtn;
          next.focus({ preventScroll: true });
        }
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'arrowleft' || lower === 'a' || lower === 'arrowup' || lower === 'w') {
        e.preventDefault();
        e.stopPropagation();
        this.playAgainBtn.focus({ preventScroll: true });
      } else if (lower === 'arrowright' || lower === 'd' || lower === 'arrowdown' || lower === 's') {
        e.preventDefault();
        e.stopPropagation();
        this.titleBtn.focus({ preventScroll: true });
      } else if (lower === 'j' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.choose(document.activeElement === this.titleBtn ? 'title' : 'retry');
      }
    };
    document.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((a) => {
      if (a === 'left' || a === 'right' || a === 'up' || a === 'down') {
        this.playAgainBtn.focus({ preventScroll: true });
        if (a === 'right' || a === 'down') this.titleBtn.focus({ preventScroll: true });
      } else if (a === 'select' || a === 'start') {
        const active = document.activeElement;
        if (active === this.titleBtn) this.choose('title');
        else this.choose('retry');
      }
    });

    return new Promise<'retry' | 'title'>((resolve) => {
      this.resolve = resolve;
    });
  }

  private renderTeam(team: PlayableId[]): void {
    clearChildren(this.teamList);
    const ids = Array.from(new Set((team ?? []).filter((id): id is PlayableId => !!PLAYABLES[id]))).slice(0, 3);
    const showIds = ids.length > 0 ? ids : [...STARTER_ORDER];
    for (const id of showIds) {
      const h = PLAYABLES[id];
      const el = elementInfo(h.element);
      const item = document.createElement('div');
      item.className = 'summary-team-item';
      item.dataset.testid = `summary-team-${id}`;
      item.style.setProperty('--el', el.color);
      item.style.setProperty('--el-pale', el.pale);
      item.innerHTML = `<span class="summary-team-med"><img src="${h.portrait}" alt="" draggable="false"></span><span class="summary-team-name"></span>`;
      (item.querySelector('.summary-team-name') as HTMLElement).textContent = h.name;
      item.setAttribute('aria-label', `${h.name}, ${el.label}`);
      this.teamList.appendChild(item);
    }
  }

  private renderUnlocked(unlocked: WildId[]): void {
    const ids = Array.from(new Set((unlocked ?? []).filter((id): id is WildId => !!WILDS[id])));
    if (ids.length === 0) {
      this.unlockedEl.hidden = true;
      this.unlockedTextEl.textContent = '';
      return;
    }
    const names = ids.map((id) => WILDS[id].name);
    const joined = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const plural = names.length > 1;
    this.unlockedTextEl.textContent = plural
      ? `New familiars unlocked: ${joined}. Pick them before your next run.`
      : `New familiar unlocked: ${joined}. Pick it before your next run.`;
    this.unlockedEl.hidden = false;
  }

  private renderTamed(tamed: WildId[]): void {
    clearChildren(this.tamedStage);
    const unique = tamed.filter((id, i) => WILDS[id] && tamed.indexOf(id) === i).slice(0, 3);
    if (unique.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tamed-empty';
      empty.innerHTML = `<span class="empty-sprout">${icon('leaf')}</span><span>No wild familiars tamed this run</span>`;
      this.tamedStage.appendChild(empty);
      this.tamedStage.classList.add('is-empty');
      return;
    }
    this.tamedStage.classList.remove('is-empty');
    unique.forEach((id, i) => {
      const w = WILDS[id];
      const item = document.createElement('div');
      item.className = 'tamed-hop';
      item.style.setProperty('--hop-delay', `${i * 0.22}s`);
      item.style.setProperty('--el', w.color);
      item.dataset.testid = `summary-tamed-${id}`;
      item.innerHTML = `
        <div class="hop-med"><img src="${w.portrait}" alt="" draggable="false"><span class="hop-heart">${icon('heart')}</span></div>
        <span class="hop-name"></span>
        <span class="hop-shadow" aria-hidden="true"></span>`;
      (item.querySelector('.hop-name') as HTMLElement).textContent = w.name;
      item.setAttribute('aria-label', `${w.name}, tamed`);
      this.tamedStage.appendChild(item);
    });
  }

  private renderBoons(boons: Boon[]): void {
    clearChildren(this.boonsList);
    if (!boons || boons.length === 0) {
      const span = document.createElement('span');
      span.className = 'boon-empty';
      span.textContent = 'None this run';
      this.boonsList.appendChild(span);
      return;
    }
    for (const boon of boons) {
      const info = elementInfo(boon.element);
      const chip = document.createElement('span');
      chip.className = 'boon-chip';
      chip.dataset.rarity = boon.rarity;
      chip.style.setProperty('--el', info.color);
      chip.innerHTML = `<span class="chip-emblem">${icon(boonIconName(boon.id))}</span><span class="chip-name"></span>`;
      (chip.querySelector('.chip-name') as HTMLElement).textContent = boon.name;
      chip.setAttribute('title', `${boon.name}: ${boon.description}`);
      this.boonsList.appendChild(chip);
    }
  }

  private choose(action: 'retry' | 'title'): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    this.layer.classList.remove('is-open');
    this.layer.classList.add('is-leaving');
    this.hideTimer = window.setTimeout(() => {
      this.layer.hidden = true;
      this.layer.classList.remove('is-leaving');
    }, 180);
    resolve(action);
  }
}
