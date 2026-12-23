import type {
  AimMode,
  Boon,
  HudState,
  PlayableId,
  RunSummary,
  Settings,
  StageCard,
  StageId,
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
import { BannerView } from './banner.ts';
import { BoonScreen } from './boon.ts';
import { GateScreen } from './gate.ts';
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

export type UiWithControls = UiSystem & {
  assistAttack(info?: { wild: WildId; id: number }): void;
  controls: UiControls;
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

  const portraitCover = document.createElement('section');
  portraitCover.className = 'portrait-cover';
  portraitCover.dataset.testid = 'portrait-cover';
  portraitCover.setAttribute('role', 'dialog');
  portraitCover.setAttribute('aria-label', 'Turn your phone sideways');
  portraitCover.innerHTML = `<div class="portrait-cover-card"><span class="portrait-phone" aria-hidden="true">${icon('fullscreen')}</span><h2>Turn your phone sideways</h2><p>Skybound Meadow plays best in landscape.</p></div>`;

  container.append(
    hud.vignette,
    hud.layer,
    tutorial.layer,
    hint.layer,
    banner.layer,
    title.layer,
    boon.layer,
    pause.layer,
    summary.layer,
    teamSelect.layer,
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
    title.setTouchMode(touch.isTouch());
    hud.setTouchMode(touch.isTouch());
    hint.setTouchMode(touch.isTouch());
  };

  const applyAim = (mode: AimMode): void => {
    if (mode !== 'auto' && mode !== 'mouse') return;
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
  applyMode();

  const ui: UiWithControls = {
    controls,
    onSettingsChanged: null,
    onTutorialSkip: null,
    showGate(): Promise<void> {
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      return gate.show();
    },
    showTitle(options: {
      tamed: WildId[];
      bestSeconds: number | null;
      tutorialDone: boolean;
    }): Promise<'play' | 'tutorial'> {
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      applyMode();
      return title.show(options);
    },
    tutorial(view: TutorialView | null): void {
      tutorial.update(view);
    },
    setAimMode(mode: AimMode): void {
      applyAim(mode);
    },
    showHud(visible: boolean): void {
      hud.show(visible);
    },
    updateHud(state: HudState): void {
      hud.update(state);
    },
    assistAttack(info?: { wild: WildId; id: number }): void {
      hud.pulseAssist(info?.id);
    },
    chooseBoon(choices: Boon[]): Promise<string> {
      return boon.choose(choices);
    },
    banner(titleText: string, subtitle: string, tone: 'arena' | 'clear' | 'boss' | 'tame' | 'combo'): void {
      banner.show(titleText, subtitle, tone);
    },
    hint(text: string | null): void {
      hint.show(text);
    },
    showSummary(runSummary: RunSummary): Promise<'retry' | 'title'> {
      return summary.show(runSummary);
    },
    fade(_covered: boolean): Promise<void> {
      return Promise.resolve();
    },
    showStory(_card: StoryCard): Promise<void> {
      return Promise.resolve();
    },
    showStageMap(_stages: StageCard[], current: StageId): Promise<StageId | null> {
      return Promise.resolve(current);
    },
    showTeamSelect(options: { unlocked: WildId[]; team: PlayableId[] }): Promise<PlayableId[] | null> {
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      return teamSelect.show(options);
    },
    showPause(
      settings: Settings,
      team: PlayableId[],
      boons: Boon[] = []
    ): Promise<{ action: 'resume' | 'restart' | 'title'; settings: Settings }> {
      if (settings.aim !== currentAim) applyAim(settings.aim);
      return pause.show(settings, team, boons);
    },
    damageVignette(strength: number): void {
      hud.damageVignette(strength);
    },
  };

  tutorial.onSkip = () => {
    ui.onTutorialSkip?.();
  };

  pause.onSettingsChanged = (settings) => {
    if (settings.aim !== currentAim) applyAim(settings.aim);
    ui.onSettingsChanged?.(settings);
  };

  return ui;
}
