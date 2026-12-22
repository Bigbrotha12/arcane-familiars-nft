import type {
  AimMode,
  Boon,
  HudState,
  PlayableId,
  RunSummary,
  Settings,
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

export function createUi(root: HTMLElement): UiSystem {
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
    gate.layer
  );

  let currentAim: AimMode = 'auto';

  const applyAim = (mode: AimMode): void => {
    if (mode !== 'auto' && mode !== 'mouse') return;
    currentAim = mode;
    title.setAimMode(mode);
    hud.setAimMode(mode);
    tutorial.setAimMode(mode);
    pause.setAimMode(mode);
  };

  const ui: UiSystem & { assistAttack(): void } = {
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
      title.setAimMode(currentAim);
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
    assistAttack(): void {
      hud.pulseAssist();
    },
    chooseBoon(choices: Boon[]): Promise<string> {
      return boon.choose(choices);
    },
    banner(titleText: string, subtitle: string, tone: 'arena' | 'clear' | 'boss' | 'tame'): void {
      banner.show(titleText, subtitle, tone);
    },
    hint(text: string | null): void {
      hint.show(text);
    },
    showSummary(runSummary: RunSummary): Promise<'retry' | 'title'> {
      return summary.show(runSummary);
    },
    showTeamSelect(options: { unlocked: WildId[]; team: PlayableId[] }): Promise<PlayableId[] | null> {
      hud.show(false);
      hint.show(null);
      tutorial.update(null);
      return teamSelect.show(options);
    },
    showPause(
      settings: Settings,
      team: PlayableId[]
    ): Promise<{ action: 'resume' | 'restart' | 'title'; settings: Settings }> {
      if (settings.aim !== currentAim) applyAim(settings.aim);
      return pause.show(settings, team);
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
