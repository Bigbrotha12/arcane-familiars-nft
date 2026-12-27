import type {
  AimMode,
  BookOptions,
  TitleAction,
  Boon,
  ComboEntry,
  HudState,
  PlayableId,
  RunSummary,
  Settings,
  StageId,
  StagePick,
  StoryCard,
  TutorialView,
  UiSystem,
  WildId,
} from '../core/contracts.ts';
import './base.css';
import './title.css';
import './hud.css';
import './gate.css';
import './tutorial.css';
import './screens.css';
import './team.css';
import './touch.css';
import './c10.css';
import './page.css';
import './ending.css';
import './book.css';
import { BannerView } from './banner.ts';
import { BadgeNote } from './badge-note.ts';
import { BookScreen } from './book.ts';
import { BoonScreen } from './boon.ts';
import type { Visitor } from '../game/team-card.ts';
import { GateScreen } from './gate.ts';
import { FadeScreen } from './fade.ts';
import { StoryScreen } from './story.ts';
import { StageMapScreen } from './stage-map.ts';
import { EndingScreen } from './ending.ts';
import { HintView } from './hint.ts';
import { HudView } from './hud.ts';
import { PauseScreen } from './pause.ts';
import { SummaryScreen } from './summary.ts';
import { TitleScreen } from './title.ts';
import { TeamSelectScreen } from './team.ts';
import { TutorialPanel } from './tutorial.ts';
import { TouchModeManager } from './touch-mode.ts';
import type { UiControlEvent, UiControls } from './controls.ts';
import { icon } from './icons.ts';

export type UiWithControls = Omit<UiSystem, 'showPause'> & {
  assistAttack(info?: { wild: WildId; id: number }): void;
  /** Short soft flash across the HUD when a slide bowls over a sweep. */
  sweepFlash(): void;
  /** The reward word for an ambush at full strength. */
  ambushFlash(): void;
  /** The pictures and credits at the end of the journey. */
  showEnding(canSkip?: boolean): Promise<void>;
  /** Puts "The ending" on the stage map; null takes it away. The map waits while it plays. */
  setEndingReplay(play: (() => Promise<void>) | null): void;
  /** Names the team that came in through a visit link on the title screen. */
  setVisitor(visitor: Visitor | null): void;
  controls: UiControls;
  showPause(
    settings: Settings,
    team: PlayableId[],
    boons?: Boon[],
    combos?: ComboEntry[],
    stage?: StageId
  ): Promise<{ action: 'resume' | 'restart' | 'title'; settings: Settings }>;
};

export function createUi(root: HTMLElement): UiWithControls {
  const container = document.createElement('div');
  container.className = 'af-ui';
  root.appendChild(container);

  const hud = new HudView();
  const gate = new GateScreen();
  const title = new TitleScreen();
  const tutorial = new TutorialPanel();
  const boon = new BoonScreen();
  const banner = new BannerView();
  const hint = new HintView();
  const pause = new PauseScreen();
  const summary = new SummaryScreen();
  const teamSelect = new TeamSelectScreen();
  const fade = new FadeScreen();
  const story = new StoryScreen();
  const stageMap = new StageMapScreen();
  const ending = new EndingScreen();
  const book = new BookScreen();
  const badgeNote = new BadgeNote();

  const portraitCover = document.createElement('section');
  portraitCover.className = 'portrait-cover';
  portraitCover.dataset.testid = 'portrait-cover';
  portraitCover.setAttribute('role', 'dialog');
  portraitCover.setAttribute('aria-label', 'Turn your phone sideways');
  portraitCover.innerHTML = `<div class="portrait-cover-card"><span class="portrait-phone" aria-hidden="true">${icon('fullscreen')}</span><h2>Turn your phone sideways</h2><p>${document.fullscreenEnabled ? 'Or tap here to go fullscreen.' : 'Arcane Familiars plays best in landscape.'}</p></div>`;

  container.append(
    hud.vignette,
    hud.layer,
    tutorial.layer,
    hint.layer,
    banner.layer,
    banner.comboLayer,
    badgeNote.layer,
    fade.layer,
    title.layer,
    book.layer,
    boon.layer,
    teamSelect.layer,
    story.layer,
    stageMap.layer,
    pause.layer,
    summary.layer,
    ending.layer,
    gate.layer,
    portraitCover
  );

  let currentAim: AimMode = 'auto';
  const controls: UiControls = {
    onControl: null,
    onTouchModeChange: null,
    onPortraitPause: null,
    onAttemptFullscreen: null,
    isTouchMode: () => touch.isTouch(),
  };

  const applyMode = (): void => {
    const mode = touch.isTouch() ? 'touch' : currentAim;
    title.setAimMode(mode);
    hud.setAimMode(mode);
    tutorial.setAimMode(mode);
    pause.setAimMode(mode);
    teamSelect.setAimMode(mode);
    gate.setAimMode(mode);
    boon.setAimMode(mode);
    story.setAimMode(mode);
    stageMap.setAimMode(mode);
    ending.setAimMode(mode);
    book.setAimMode(mode);
    title.setTouchMode(touch.isTouch());
    hud.setTouchMode(touch.isTouch());
    hint.setTouchMode(touch.isTouch());
  };

  const applyAim = (mode: AimMode): void => {
    if (mode !== 'auto' && mode !== 'manual' && mode !== 'mouse') return;
    currentAim = mode;
    applyMode();
  };

  const touch = new TouchModeManager(container, {
    onChange: (isTouch) => {
      controls.onTouchModeChange?.(isTouch);
      applyMode();
      if (isTouch) hud.setTouchMode(true);
    },
    onPortraitPause: () => {
      controls.onPortraitPause?.();
    },
  });

  hud.onControl = (event: UiControlEvent) => {
    controls.onControl?.(event);
  };
  title.onPlayTouch = () => controls.onAttemptFullscreen?.();

  // Phones drop fullscreen when the player looks at another app. The next tap brings it back,
  // unless the player left fullscreen with the button.
  let hadFullscreen = false;
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) hadFullscreen = true;
  });
  pause.onExitFullscreen = () => {
    hadFullscreen = false;
  };
  container.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerType !== 'touch' || document.fullscreenElement) return;
      const target = e.target as Element;
      if (target.closest('.fullscreen-btn')) return;
      if (hadFullscreen || target.closest('.portrait-cover')) controls.onAttemptFullscreen?.();
    },
    true
  );
  applyMode();

  const ui: UiWithControls = {
    controls,
    onSettingsChanged: null,
    onTutorialSkip: null,
    showGate(): Promise<void> {
      boon.clear();
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      story.cancel();
      stageMap.cancel();
      return gate.show();
    },
    showTitle(options: Parameters<UiSystem['showTitle']>[0]): Promise<TitleAction> {
      book.cancel();
      badgeNote.clear();
      boon.clear();
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      story.cancel();
      stageMap.cancel();
      ending.cancel();
      applyMode();
      return title.show(options);
    },
    showBook(options: BookOptions): Promise<void> {
      return book.show(options);
    },
    badgeEarned(id: string): void {
      badgeNote.show(id);
    },
    setVisitor(visitor: Visitor | null): void {
      title.setVisitor(visitor);
    },
    tutorial(view: TutorialView | null): void {
      tutorial.update(view);
    },
    setFixedStick(fixed: boolean): void {
      hud.setFixedStick(fixed);
    },
    setAimMode(mode: AimMode): void {
      applyAim(mode);
    },
    showHud(visible: boolean): void {
      if (visible) boon.clear();
      hud.show(visible);
    },
    updateHud(state: HudState): void {
      hud.update(state);
    },
    assistAttack(info?: { wild: WildId; id: number }): void {
      hud.pulseAssist(info?.id);
    },
    sweepFlash(): void {
      hud.sweepFlash();
    },
    ambushFlash(): void {
      hud.ambushFlash();
    },
    showEnding(canSkip?: boolean): Promise<void> {
      boon.clear();
      hud.show(false);
      hint.show(null);
      story.cancel();
      return ending.show(canSkip);
    },
    setEndingReplay(play: (() => Promise<void>) | null): void {
      stageMap.setEndingReplay(play);
    },
    chooseBoon(choices: Boon[]): Promise<string> {
      story.cancel();
      stageMap.cancel();
      return boon.choose(choices);
    },
    chooseFriend(wilds: WildId[]): Promise<string> {
      hud.show(false);
      hint.show(null);
      story.cancel();
      stageMap.cancel();
      return boon.chooseFriend(wilds);
    },
    banner(titleText: string, subtitle: string, tone: 'arena' | 'clear' | 'victory' | 'boss' | 'tame' | 'combo'): void {
      banner.show(titleText, subtitle, tone);
    },
    hint(text: string | null): void {
      hint.show(text);
    },
    showSummary(runSummary: RunSummary): Promise<'retry' | 'title' | 'next'> {
      badgeNote.clear();
      boon.clear();
      story.cancel();
      stageMap.cancel();
      return summary.show(runSummary);
    },
    fade(covered: boolean): Promise<void> {
      return fade.show(covered);
    },
    showStory(card: StoryCard): Promise<void> {
      stageMap.cancel();
      return story.show(card);
    },
    showStageMap(...args: Parameters<UiSystem['showStageMap']>): Promise<StagePick | null> {
      story.cancel();
      return stageMap.show(...args);
    },
    showTeamSelect(options: Parameters<UiSystem['showTeamSelect']>[0]): Promise<PlayableId[] | null> {
      boon.clear();
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      story.cancel();
      stageMap.cancel();
      return teamSelect.show(options);
    },
    showPause(
      settings: Settings,
      team: PlayableId[],
      boons: Boon[] = [],
      combos?: ComboEntry[],
      stage?: StageId
    ): Promise<{ action: 'resume' | 'restart' | 'title'; settings: Settings }> {
      story.cancel();
      stageMap.cancel();
      if (settings.aim !== currentAim) applyAim(settings.aim);
      return pause.show(settings, team, boons, combos, stage);
    },
    damageVignette(strength: number): void {
      hud.damageVignette(strength);
    },
  };

  tutorial.onSkip = () => {
    ui.onTutorialSkip?.();
  };

  pause.onSettingsChanged = (settings) => {
    hud.setFixedStick(settings.fixedStick);
    if (settings.aim !== currentAim) applyAim(settings.aim);
    ui.onSettingsChanged?.(settings);
  };

  return ui;
}
