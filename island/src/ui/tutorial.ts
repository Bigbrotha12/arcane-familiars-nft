import type { TutorialStepId, TutorialView } from '../core/contracts.ts';
import { isKeyMode, keysFor, type KeyMode } from './keys.ts';
import { clearChildren, keycapEl } from './dom.ts';
import { clamp, progressRatio } from './format.ts';
import { gemMarkup, icon } from './icons.ts';
import { elementInfo } from './data.ts';
import {
  BASE_REACTIONS,
  LESSON_ORDER,
  CHARGE_NEXT,
  CHARGE_NEXT_TOUCH,
  TAME_AGAIN,
  TAME_AGAIN_TOUCH,
  TOUCH_LESSONS,
  lessonContent,
  reactTask,
} from './lessons.ts';

export class TutorialPanel {
  readonly layer: HTMLElement;
  private card: HTMLElement;
  private dotsEl: HTMLElement;
  private stepCountEl: HTMLElement;
  private iconEl: HTMLElement;
  private titleEl: HTMLElement;
  private bodyEl: HTMLElement;
  private keysEl: HTMLElement;
  private diagramEl: HTMLElement;
  private progressTextEl: HTMLElement;
  private progressFillEl: HTMLElement;
  private announceEl: HTMLElement;
  private skipBtn: HTMLButtonElement;
  private aimMode: KeyMode = 'auto';
  private current: TutorialView | null = null;
  private lastStep: TutorialStepId | null = null;
  private lastMode: KeyMode | null = null;
  private lastDone = false;
  private lastAnnounce = '';
  onSkip: (() => void) | null = null;

  constructor() {
    this.layer = document.createElement('div');
    this.layer.className = 'layer tutorial-layer';
    this.layer.dataset.testid = 'tutorial-panel';
    this.layer.setAttribute('role', 'region');
    this.layer.setAttribute('aria-label', 'Tutorial');
    this.layer.hidden = true;
    const dots = LESSON_ORDER.map((_, i) => `<span class="tut-dot" data-step-dot="${i}"></span>`).join('');
    this.layer.innerHTML = `
      <div class="card tutorial-card" data-testid="tutorial-card">
        <div class="tut-head">
          <div class="tut-dots" aria-hidden="true">${dots}</div>
          <span class="tut-step-count"></span>
        </div>
        <div class="tut-title-row">
          <span class="tut-step-icon" aria-hidden="true"></span>
          <h2 class="tut-title"></h2>
          <span class="tut-progress-badge"><span class="tut-progress-text"></span></span>
          <span class="tut-check" aria-hidden="true">${icon('check')}</span>
        </div>
        <p class="tut-body"></p>
        <div class="tut-keys"></div>
        <div class="tut-diagram" hidden></div>
        <div class="tut-progress-track" aria-hidden="true"><span class="tut-progress-fill"></span></div>
        <div class="tut-footer">
          <span class="tut-hint">At your own pace</span>
          <button type="button" class="tutorial-skip" data-testid="tutorial-skip">Skip tutorial <kbd class="keycap tiny">T</kbd></button>
        </div>
        <div class="sr-only tut-announce" aria-live="polite"></div>
      </div>`;
    this.card = this.layer.querySelector('.tutorial-card') as HTMLElement;
    this.dotsEl = this.layer.querySelector('.tut-dots') as HTMLElement;
    this.stepCountEl = this.layer.querySelector('.tut-step-count') as HTMLElement;
    this.iconEl = this.layer.querySelector('.tut-step-icon') as HTMLElement;
    this.titleEl = this.layer.querySelector('.tut-title') as HTMLElement;
    this.bodyEl = this.layer.querySelector('.tut-body') as HTMLElement;
    this.keysEl = this.layer.querySelector('.tut-keys') as HTMLElement;
    this.diagramEl = this.layer.querySelector('.tut-diagram') as HTMLElement;
    this.progressTextEl = this.layer.querySelector('.tut-progress-text') as HTMLElement;
    this.progressFillEl = this.layer.querySelector('.tut-progress-fill') as HTMLElement;
    this.announceEl = this.layer.querySelector('.tut-announce') as HTMLElement;
    this.skipBtn = this.layer.querySelector('.tutorial-skip') as HTMLButtonElement;
    this.skipBtn.addEventListener('click', () => this.onSkip?.());
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    if (this.aimMode === mode) return;
    this.aimMode = mode;
    this.layer.dataset.mode = mode;
    this.skipBtn.innerHTML =
      mode === 'touch' ? keysFor('touch').texts.tutorialSkip : 'Skip tutorial <kbd class="keycap tiny">T</kbd>';
    if (this.current) {
      this.renderStep(this.normalizedStep(this.current), mode);
      this.renderTask(this.normalizedStep(this.current), this.current);
    }
  }

  update(view: TutorialView | null): void {
    if (!view) {
      if (this.current) {
        this.current = null;
        this.layer.hidden = true;
        this.point(null);
        this.card.classList.remove('is-done');
        this.lastDone = false;
      }
      return;
    }
    const step = this.normalizedStep(view);
    const wasHidden = this.layer.hidden;
    this.current = view;
    if (step !== this.lastStep || this.aimMode !== this.lastMode) {
      this.renderStep(step, this.aimMode);
      this.lastStep = step;
      this.lastMode = this.aimMode;
      this.lastDone = false;
      this.card.classList.remove('is-done');
    }
    if (wasHidden) {
      this.layer.hidden = false;
      this.layer.classList.remove('is-open');
      void this.layer.offsetWidth;
      this.layer.classList.add('is-open');
    }
    this.renderTask(step, view);
    const total = Math.max(1, Math.round(view.total) || LESSON_ORDER.length);
    const index = clamp(Math.round(view.index), 0, total - 1);
    const goal = Math.max(1, Math.round(view.goal) || 1);
    const shown = view.done ? goal : clamp(Math.floor(view.progress + 1e-4), 0, goal);
    const countText = `${index + 1} / ${total}`;
    if (this.stepCountEl.textContent !== countText) this.stepCountEl.textContent = countText;
    const dots = this.dotsEl.children;
    for (let i = 0; i < dots.length; i++) {
      const dot = dots[i] as HTMLElement;
      const isDone = i < index || (view.done && i === index);
      const isCurrent = i === index && !view.done;
      dot.classList.toggle('is-done', isDone && i < total);
      dot.classList.toggle('is-current', isCurrent && i < total);
      dot.classList.toggle('is-hidden-dot', i >= total);
    }
    const progText = `${shown} / ${goal}`;
    if (this.progressTextEl.textContent !== progText) this.progressTextEl.textContent = progText;
    const pct = `${Math.round((view.done ? 1 : progressRatio(view.progress, goal)) * 100)}%`;
    if (this.progressFillEl.style.width !== pct) this.progressFillEl.style.width = pct;
    if (view.done !== this.lastDone) {
      this.lastDone = view.done;
      this.card.classList.toggle('is-done', view.done);
    }
    this.point(view.done ? null : step);
    const content = lessonContent(step, this.aimMode);
    const announce = view.done
      ? `${content.title}: done!`
      : `${content.title}. Step ${index + 1} of ${total}. ${shown} of ${goal}.`;
    if (announce !== this.lastAnnounce) {
      this.lastAnnounce = announce;
      this.announceEl.textContent = announce;
    }
  }

  /** Names the running lesson on the UI root, so the control it is about can pulse on touch screens. */
  private point(step: TutorialStepId | null): void {
    const root = this.layer.parentElement;
    if (!root || (root.dataset.lesson ?? null) === step) return;
    if (step) root.dataset.lesson = step;
    else delete root.dataset.lesson;
  }

  private normalizedStep(view: TutorialView): TutorialStepId {
    return LESSON_ORDER.includes(view.step) ? view.step : 'move';
  }

  private renderStep(step: TutorialStepId, mode: KeyMode): void {
    const content = lessonContent(step, mode);
    this.card.dataset.step = step;
    this.iconEl.innerHTML = icon(content.icon);
    this.titleEl.textContent = content.title;
    clearChildren(this.keysEl);
    for (const group of content.keyGroups) {
      const row = document.createElement('span');
      row.className = 'tut-key-group';
      for (const label of group.keys) {
        row.appendChild(keycapEl(label, label.length > 2 ? 'wide tut-keycap' : 'tut-keycap'));
      }
      if (group.label) {
        const l = document.createElement('span');
        l.className = 'tut-key-label';
        l.textContent = group.label;
        row.appendChild(l);
      }
      this.keysEl.appendChild(row);
    }
    this.diagramEl.hidden = !content.diagram;
    if (step === 'swap') this.renderDotKey(this.diagramEl);
    else if (content.diagram) this.renderDiagram(this.diagramEl);
  }

  /** The attack, react and tame lessons change what they ask for as the player gets on. */
  private renderTask(step: TutorialStepId, view: TutorialView): void {
    const touch = this.aimMode === 'touch';
    let text = touch ? TOUCH_LESSONS[step] : lessonContent(step, this.aimMode).body;
    if (step === 'react') {
      const found = view.found ?? [];
      const task = reactTask(found, touch);
      text = touch ? task : `${text} ${task}`;
      this.diagramEl.querySelectorAll<HTMLElement>('.react-row').forEach((row) => {
        row.classList.toggle('is-found', found.includes(row.dataset.combo ?? ''));
      });
    } else if (step === 'attack' && view.charge && !view.done) {
      text = touch ? CHARGE_NEXT_TOUCH : CHARGE_NEXT(keysFor(this.aimMode).words.attack);
    } else if (step === 'tame' && view.progress >= 1 && !view.done) {
      text = touch ? TAME_AGAIN_TOUCH : TAME_AGAIN;
    }
    if (this.bodyEl.textContent !== text) this.bodyEl.textContent = text;
  }

  private renderDotKey(host: HTMLElement): void {
    const [first, second] = keysFor(this.aimMode).abilities;
    const row = (q: boolean, e: boolean, text: string) =>
      `<div class="dot-row"><span class="dot-pair" aria-hidden="true"><i class="med-ab-pip${q ? ' is-ready' : ''}"></i><i class="med-ab-pip${e ? ' is-ready' : ''}"></i></span><span>${text}</span></div>`;
    host.innerHTML =
      row(true, true, 'Both abilities ready') +
      row(false, true, `${first} recharging, ${second} ready`) +
      row(false, false, 'Both recharging');
  }

  private renderDiagram(host: HTMLElement): void {
    host.innerHTML = BASE_REACTIONS.map((r) => {
      const a = elementInfo(r.a);
      const b = elementInfo(r.b);
      return `<div class="react-row" data-combo="${r.id}" aria-label="${a.label} plus ${b.label} equals ${r.name}">
        <span class="react-gem" aria-hidden="true">${gemMarkup(r.a)}</span><span class="react-el">${a.label}</span>
        <span class="react-op" aria-hidden="true">+</span>
        <span class="react-gem" aria-hidden="true">${gemMarkup(r.b)}</span><span class="react-el">${b.label}</span>
        <span class="react-eq" aria-hidden="true">=</span><span class="react-name">${r.name}</span>
        <span class="react-tick" aria-hidden="true">${icon('check')}</span>
      </div>`;
    }).join('');
  }
}
