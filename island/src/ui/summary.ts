import type { BondGain, Boon, PlayableId, RunSummary, StageId, WildId } from '../core/contracts.ts';
import { badgeDef, type BadgeDef } from '../game/badges.ts';
import { bondLevel, bondProgress, bondTitle, gainedChoice, gainedPoint } from '../game/bond.ts';
import { PLAYABLES, STARTER_ORDER, WILDS, elementInfo } from './data.ts';
import { secondStage } from '../game/stages/index.ts';
import { stageDisplayName, stageSummaryCopy } from './stage-meta.ts';
import { clearChildren } from './dom.ts';
import { createPadListener } from './gamepad.ts';
import { formatTime, prefersReducedMotion } from './format.ts';
import { emblemMarkup, icon } from './icons.ts';
import { boonIconName } from './boonMeta.ts';
import { medalMarkup } from './medal.ts';

/** More than this would push the buttons off a phone. */
const MAX_BADGES = 4;

export class SummaryScreen {
  readonly layer: HTMLElement;
  private book: HTMLElement;
  private kickerEl: HTMLElement;
  private headingEl: HTMLElement;
  private storyEl: HTMLElement;
  private moreEl: HTMLElement;
  private tamedStage: HTMLElement;
  private teamList: HTMLElement;
  private bondXpEl: HTMLElement;
  /** Moves the bond bars to a moment of the count up, 0 to 1. */
  private bondBars: ((t: number) => void)[] = [];
  private unlockedEl: HTMLElement;
  private unlockedTextEl: HTMLElement;
  private boonsList: HTMLElement;
  private badgesEl: HTMLElement;
  private timeEl: HTMLElement;
  private defeatedEl: HTMLElement;
  private comboEl: HTMLElement;
  private reactionsEl: HTMLElement;
  private playAgainBtn: HTMLButtonElement;
  private titleBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private sealRing: HTMLElement;
  private sealText: HTMLElement;
  private resolve: ((action: 'retry' | 'title' | 'next') => void) | null = null;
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
            <p class="summary-more" data-testid="summary-more" hidden>Ember Hollow is still asleep. More soon.</p>
            <div class="summary-unlocked" data-testid="summary-unlocked" hidden>
              <span class="unlocked-ico" aria-hidden="true">${icon('sparkle')}</span>
              <span class="unlocked-text"></span>
            </div>
            <div class="summary-team">
              <h3 class="section-label">Your team <span class="summary-bond-xp" data-testid="summary-bond-xp" hidden></span></h3>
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
            <div class="summary-badges" data-testid="summary-badges" hidden>
              <h3 class="section-label">New badges</h3>
              <div class="summary-badge-list"></div>
            </div>
            <div class="summary-boons">
              <h3 class="section-label">Power-ups gathered</h3>
              <div class="boon-list"></div>
            </div>
            <div class="summary-actions">
              <button type="button" class="btn btn-primary summary-next" data-testid="summary-next" hidden>
                <span class="btn-ico">${icon('arrowRight')}</span>
                <span class="summary-next-text"><span class="summary-next-label">Journey on</span> <small class="summary-next-stage"></small></span>
              </button>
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
    this.moreEl = this.layer.querySelector('.summary-more') as HTMLElement;
    this.tamedStage = this.layer.querySelector('.tamed-stage') as HTMLElement;
    this.teamList = this.layer.querySelector('.summary-team-list') as HTMLElement;
    this.bondXpEl = this.layer.querySelector('.summary-bond-xp') as HTMLElement;
    this.unlockedEl = this.layer.querySelector('[data-testid="summary-unlocked"]') as HTMLElement;
    this.unlockedTextEl = this.layer.querySelector('.unlocked-text') as HTMLElement;
    this.badgesEl = this.layer.querySelector('.summary-badges') as HTMLElement;
    this.boonsList = this.layer.querySelector('.boon-list') as HTMLElement;
    this.timeEl = this.layer.querySelector('[data-stat="time"]') as HTMLElement;
    this.defeatedEl = this.layer.querySelector('[data-stat="defeated"]') as HTMLElement;
    this.comboEl = this.layer.querySelector('[data-stat="combo"]') as HTMLElement;
    this.reactionsEl = this.layer.querySelector('[data-stat="reactions"]') as HTMLElement;
    this.playAgainBtn = this.layer.querySelector('[data-testid="summary-play-again"]') as HTMLButtonElement;
    this.titleBtn = this.layer.querySelector('[data-testid="summary-title"]') as HTMLButtonElement;
    this.nextBtn = this.layer.querySelector('[data-testid="summary-next"]') as HTMLButtonElement;
    this.sealRing = this.layer.querySelector('.seal-ring') as HTMLElement;
    this.sealText = this.layer.querySelector('.seal-text') as HTMLElement;

    this.playAgainBtn.addEventListener('click', () => this.choose('retry'));
    this.titleBtn.addEventListener('click', () => this.choose('title'));
    this.nextBtn.addEventListener('click', () => this.choose('next'));
  }

  show(summary: RunSummary): Promise<'retry' | 'title' | 'next'> {
    if (this.resolve) this.choose('retry');
    if (this.raf) cancelAnimationFrame(this.raf);
    window.clearTimeout(this.hideTimer);
    this.layer.classList.remove('is-leaving');
    this.layer.classList.toggle('is-won', summary.won);
    this.layer.classList.toggle('is-lost', !summary.won);
    const stage: StageId = summary.stage ?? 'meadow';
    const copy = stageSummaryCopy(summary.second ? `second-${stage}` : stage);
    this.kickerEl.textContent = summary.won ? copy.kickerWon : copy.kickerLost;
    this.headingEl.textContent = summary.won ? 'Victory!' : 'Brave Try!';
    this.storyEl.textContent = summary.won ? copy.storyWon : (summary.easier && copy.storyEasier) || copy.storyLost;
    if (copy.moreSoon !== null) this.moreEl.textContent = copy.moreSoon;
    this.moreEl.hidden = !(summary.won && summary.nextStage === null && copy.moreSoon !== null);
    this.sealText.textContent = (summary.second && secondStage(stage)?.name) || stageDisplayName(stage);
    const sealEmblem = emblemMarkup(copy.emblem);
    if (this.sealRing.dataset.stage !== stage) {
      this.sealRing.dataset.stage = stage;
      this.sealRing.innerHTML = sealEmblem;
    }
    const nextName = summary.nextStage
      ? (summary.second && secondStage(summary.nextStage)?.name) || stageDisplayName(summary.nextStage)
      : null;
    this.nextBtn.hidden = nextName === null;
    (this.nextBtn.querySelector('.summary-next-stage') as HTMLElement).textContent = nextName ?? '';
    this.playAgainBtn.classList.toggle('btn-primary', nextName === null);
    this.playAgainBtn.classList.toggle('btn-soft', nextName !== null);
    this.nextBtn.classList.toggle('btn-primary', nextName !== null);

    this.renderTeam(summary.team ?? [], summary.bonds ?? []);
    this.renderHomecoming(summary.unlocked ?? [], summary.released ?? []);
    this.renderTamed(summary.tamed, summary.unlocked ?? []);
    this.renderBoons(summary.boons);
    this.renderBadges(summary.badges ?? []);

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
      for (const bar of this.bondBars) bar(t);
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
    const initial = nextName ? this.nextBtn : this.playAgainBtn;
    initial.focus({ preventScroll: true });

    this.keyHandler = (e: KeyboardEvent) => {
      const list = this.actions();
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this.moveAction(e.shiftKey ? -1 : 1);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'arrowleft' || lower === 'a' || lower === 'arrowup' || lower === 'w') {
        e.preventDefault();
        e.stopPropagation();
        this.moveAction(-1);
      } else if (lower === 'arrowright' || lower === 'd' || lower === 'arrowdown' || lower === 's') {
        e.preventDefault();
        e.stopPropagation();
        this.moveAction(1);
      } else if (lower === 'j' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        const focused = document.activeElement;
        if (focused === this.nextBtn && list.includes(this.nextBtn)) this.choose('next');
        else if (focused === this.titleBtn) this.choose('title');
        else this.choose('retry');
      }
    };
    document.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((a) => {
      if (a === 'left' || a === 'up') this.moveAction(-1);
      else if (a === 'right' || a === 'down') this.moveAction(1);
      else if (a === 'select' || a === 'start') {
        const active = document.activeElement;
        if (active === this.nextBtn && !this.nextBtn.hidden) this.choose('next');
        else if (active === this.titleBtn) this.choose('title');
        else if (active === this.playAgainBtn) this.choose('retry');
        else (this.nextBtn.hidden ? this.playAgainBtn : this.nextBtn).focus({ preventScroll: true });
      }
    });

    return new Promise<'retry' | 'title' | 'next'>((resolve) => {
      this.resolve = resolve;
    });
  }

  private renderTeam(team: PlayableId[], gains: BondGain[]): void {
    clearChildren(this.teamList);
    this.bondBars = [];
    const most = Math.max(0, ...gains.map((g) => g.to - g.from));
    this.bondXpEl.hidden = most === 0;
    this.bondXpEl.textContent = `+${most} bond XP`;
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
      const gain = gains.find((g) => g.id === id);
      if (gain) this.addBond(item, gain);
    }
  }

  private addBond(item: HTMLElement, gain: BondGain): void {
    const before = bondLevel(gain.from);
    const after = bondLevel(gain.to);
    const grew = after > before;
    const reward = !grew
      ? ''
      : gainedPoint(gain)
        ? '1 point to place'
        : gainedChoice(gain)
          ? 'New charged attack'
          : `New title: ${bondTitle(after)}`;
    item.classList.add('has-bond');
    item.setAttribute('role', 'group');
    item.setAttribute(
      'aria-label',
      `${item.getAttribute('aria-label')}. Bond level ${after}.${grew ? ` Level up! ${reward}.` : ''}`
    );
    item.insertAdjacentHTML(
      'beforeend',
      `<span class="summary-bond"><span class="summary-bond-heart">${icon('heart')}<b></b></span><span class="summary-bond-bar"><i></i></span></span>
      <span class="summary-bond-line"></span>
      ${grew ? `<span class="summary-bond-gift">${reward}</span>` : ''}`
    );
    const bar = item.querySelector('.summary-bond-bar i') as HTMLElement;
    const levelEl = item.querySelector('.summary-bond-heart b') as HTMLElement;
    const lineEl = item.querySelector('.summary-bond-line') as HTMLElement;
    this.bondBars.push((t) => {
      const { level, into, need } = bondProgress(gain.from + (gain.to - gain.from) * t);
      bar.style.width = `${need > 0 ? (into / need) * 100 : 100}%`;
      levelEl.textContent = String(level);
      lineEl.textContent = level > before ? 'Level up!' : need > 0 ? `${Math.round(into)}/${need} XP` : 'Top level';
      item.classList.toggle('is-level-up', level > before);
    });
  }

  private renderHomecoming(home: WildId[], released: WildId[]): void {
    const names = (ids: WildId[]) => {
      const list = ids.filter((id) => !!WILDS[id]).map((id) => WILDS[id].name);
      return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : (list[0] ?? '');
    };
    const came = names(home);
    const left = names(released);
    this.unlockedTextEl.textContent = came
      ? `${came} came home with you! Pick it before your next run.`
      : left
        ? `${left} went back to the wild. Complete the stage with a new friend at your side to bring it home.`
        : '';
    this.unlockedEl.hidden = !came && !left;
  }

  private renderTamed(tamed: WildId[], home: WildId[]): void {
    clearChildren(this.tamedStage);
    const unique = tamed.filter((id, i) => WILDS[id] && tamed.indexOf(id) === i);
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
      item.className = home.includes(id) ? 'tamed-hop is-home' : 'tamed-hop';
      item.style.setProperty('--hop-delay', `${i * 0.22}s`);
      item.style.setProperty('--el', w.color);
      item.dataset.testid = `summary-tamed-${id}`;
      item.innerHTML = `
        <div class="hop-med"><img src="${w.portrait}" alt="" draggable="false"><span class="hop-heart">${icon(home.includes(id) ? 'home' : 'heart')}</span></div>
        <span class="hop-name"></span>
        <span class="hop-shadow" aria-hidden="true"></span>`;
      (item.querySelector('.hop-name') as HTMLElement).textContent = w.name;
      item.setAttribute('aria-label', `${w.name}, ${home.includes(id) ? 'came home with you' : 'tamed'}`);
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

  private renderBadges(ids: readonly string[]): void {
    const badges = ids
      .map(badgeDef)
      .filter((b): b is BadgeDef => !!b)
      .sort((a, b) => b.rank - a.rank);
    this.badgesEl.hidden = badges.length === 0;
    const more = badges.length - MAX_BADGES;
    (this.badgesEl.querySelector('.summary-badge-list') as HTMLElement).innerHTML =
      badges
        .slice(0, MAX_BADGES)
        .map(
          (b) => `<span class="summary-badge">${medalMarkup(b)}<span class="summary-badge-name">${b.name}</span></span>`
        )
        .join('') + (more > 0 ? `<span class="summary-badge">and ${more} more</span>` : '');
  }

  private actions(): HTMLButtonElement[] {
    const list: HTMLButtonElement[] = [];
    if (!this.nextBtn.hidden) list.push(this.nextBtn);
    list.push(this.playAgainBtn, this.titleBtn);
    return list;
  }

  private moveAction(dir: number): void {
    const list = this.actions();
    if (list.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const index = active ? list.indexOf(active as HTMLButtonElement) : -1;
    const next = index < 0 ? (dir > 0 ? 0 : list.length - 1) : (index + dir + list.length) % list.length;
    list[next].focus({ preventScroll: true });
  }

  private choose(action: 'retry' | 'title' | 'next'): void {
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
