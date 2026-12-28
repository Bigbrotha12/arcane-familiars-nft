import { STAGE_AFFINITY } from '../core/affinity.ts';
import { HAS_SECOND_JOURNEY } from '../core/edition.ts';
import { Vector3 } from 'three';
import type {
  BossId,
  AudioSystem,
  Bond,
  BondGain,
  Boon,
  Element,
  HudState,
  PlayableId,
  Rarity,
  RunSummary,
  Settings,
  Stage,
  StageCard,
  StageId,
  StoryCard,
  UiSystem,
  WildId,
  WorldView,
  VfxSystem,
} from '../core/contracts.ts';
import { selectTitleView } from './title-scene.ts';
import {
  BOON_BY_ID,
  HERO_ORDER,
  PLAYABLES,
  PLAYABLE_ORDER,
  TITLE_ORBIT_SPEED,
  TUNING,
  WILD_NAMES,
  dodgeRecharge,
} from './tuning.ts';
import { Game } from './sim.ts';
import type { InputFrame } from './entities.ts';
import { createInputFrame } from './entities.ts';
import { createBot, botThink, pickBotBoon } from './bot.ts';
import type { BotState } from './bot.ts';
import {
  STAGE_IDS,
  addTamed,
  discoverCombo,
  isPlayableTeam,
  isStageId,
  isStageUnlocked,
  markStorySeen,
  parseStageId,
  recordBest,
  recordSecond,
  replaceSave,
  starterTeam,
  unlockedWilds,
  validTeamForUnlocked,
  writeSave,
} from './save.ts';
import type { SaveData } from './save.ts';
import { ABILITY_DEFS, rewriteSource } from './abilities.ts';
import { awardBadges, openCount } from './badges.ts';
import { FeatTracker } from './feat-tracker.ts';
import { BOND, bondLevel, bondOf, gainXp, pointsEarned, runXp } from './bond.ts';
import { randomName } from './team-card.ts';
import { publicBoon, rollBoonChoices } from './boons.ts';
import { damp, mulberry32 } from './util.ts';
import { healHero } from './combat.ts';
import { BOON_PREFS } from './tuning.ts';
import { Tutorial } from './tutorial.ts';
import { allyReplacedBy, allyRole } from './assist.ts';
import { MEADOW } from './stages/meadow.ts';
import { isStageReleased, releasedNextStage, secondStage, stageById, stageOrder } from './stages/index.ts';
import type { StageDef, StageRule } from './stages/types.ts';
import type { CavesRule } from './caves/rule.ts';
import { RULE_TUNING } from './caves/tuning-rule.ts';
import { comboBook, comboDef } from './combo-book.ts';
import { titanStateOf } from './ember/titan.ts';
import { TITAN_TUNING } from './ember/tuning-enemies.ts';
import { getFrostRule } from './frost/shared.ts';
import { getForestRule } from './forest/shared.ts';
import { moonthiefTimers } from './forest/moonthief.ts';
import type { MoonthiefBoss } from './forest/moonthief.ts';
import { MOONTHIEF_TUNING } from './forest/tuning-enemies.ts';
import { heroLost, huntsHero } from './senses.ts';
import { FOREST_LANDMARKS } from '../world/forest/layout.ts';
import { getArchiveRule, tideLevel } from './archive/shared.ts';
import { readerHud } from './archive/reader.ts';
import type { ReaderBoss } from './archive/reader.ts';

export type RunMode = 'title' | 'playing' | 'transition' | 'story' | 'paused' | 'ending' | 'summary';

const LOAD_FAIL_HINT = 'Could not load the next place. Check your connection and try again.';
export const BOSS_DRINK_HINT = 'Cool the pool before he drinks';
export const BOSS_CROWN_HINT = 'Slide her ice into her crown';
export const BOSS_MOON_HINT = 'Hide from the light, then strike him';
export const BOSS_WORDS_HINT = 'Your words strike out his';
export const PAGE_HINTS = [
  'Swap to react: a reaction writes a word',
  'Three words cast a spell',
  'The last word decides which',
] as const;
export const LECTERN_HINT = 'An ability on a lectern writes a word too';
export const SHADE_HINTS = [
  'Combine two elements: shade opens',
  'Step into the shade: they lose you',
  'Wait for the eyes, then strike',
] as const;
/** Seconds. */
const HINT_READ_TIME = 3.5;
const LAST_LINE_TIME = 2.4;
/** An ambush at least this strong shows the player has waited for the eyes. */
const PATIENT_AMBUSH = 0.8;
/** How deep in the dark a foe has to stand to lose its health bar. */
const UNSEEN = 0.7;
const ECHO_HINT_RANGE = 1.8;
const ECHO_LEADS: Record<StageId, string> = {
  meadow: 'Carved in the wall',
  caves: 'Carved in the wall',
  ember: 'Carved in the wall',
  frost: 'Frozen in the ice',
  forest: 'Carved in the bark',
  archive: 'On a library card',
};

interface StepMix {
  gain: number;
  pitch: number;
}
/** Stages whose ground can be heard underfoot. */
const FOOTSTEPS: Partial<Record<StageId, StepMix>> = {
  ember: { gain: 0.42, pitch: 0.8 },
  frost: { gain: 0.28, pitch: 0.74 },
  forest: { gain: 0.3, pitch: 0.66 },
  archive: { gain: 0.34, pitch: 1.12 },
};
const PREPARE_TIMEOUT_MS = 25000;

export interface RunDeps {
  stage: Stage;
  world: WorldView;
  vfx: VfxSystem;
  audio: AudioSystem;
  ui: UiSystem;
  save: SaveData;
  seed: number;
  /** Multiplier for flow transition delays; tests set 0 for instant transitions. */
  delayScale?: number;
  onSettingsApplied?: (settings: Settings) => void;
  /** Loads creatures and the stage world, swaps the world host, sets music and views, warms shaders. */
  prepareStage?: (def: StageDef, signal?: AbortSignal) => Promise<void>;
  /** Test hook: override the 25 s stage preparation limit. */
  prepareTimeoutMs?: number;
  /** `?story=1`: show story cards even in autopilot, tutorial and skip runs. */
  forceStory?: boolean;
}

type HudBossExt = NonNullable<HudState['boss']> & {
  thirst?: number | null;
  crown?: { left: number; total: number };
  moon?: number;
};

type HudEnemyExt = HudState['enemies'][number] & { frozen?: number };

type HudStateExt = Omit<HudState, 'boss' | 'enemies'> & { boss: HudBossExt | null; enemies: HudEnemyExt[] };

interface HudHeroObj {
  id: PlayableId;
  name: string;
  element: Element;
  hp: number;
  maxHp: number;
  active: boolean;
  down: boolean;
  cooldowns: { q: number; e: number; swap: number };
  cooldownSeconds: { q: number; e: number; swap: number };
  rewrite: { icon: string; name: string } | null;
  mark: 'crossed' | 'underlined' | null;
}

/** Kept with the seen story cards. */
const DOTS_TIP = 'tip:ability-dots';
const GAZE_TIP = 'tip:forest-gaze';
const AFFINITY_TIP = 'tip:affinity-';
const REPLACE_TIP = 'tip:friend-replaced';
/** Kept there too, once the pictures at the end of the journey have been watched. */
export const ENDING_SEEN = 'ending';

interface RunOptions {
  islet?: number;
  autopilot?: boolean;
  tutorial?: boolean;
  team?: PlayableId[];
  /** The stage of this run when absent. */
  stage?: StageId;
  /** The stage as it is in the second journey. */
  second?: boolean;
}

interface Destination {
  stage: StageId;
  second: boolean;
}

/** What the UI offers beyond the shared contract. */
type EndingUi = UiSystem & {
  showEnding?: (canSkip?: boolean) => Promise<void>;
  setEndingReplay?: (play: (() => Promise<void>) | null) => void;
};

export class RunFlow {
  mode: RunMode = 'title';
  game: Game | null = null;
  bot: BotState | null = null;
  autopilot = false;
  timescale = 1;
  titleTime = 0;
  runRealTime = 0;
  outcomeWon = false;
  /** The defeat made the next try easier. */
  private easierNext = false;
  outcomeDelay = 0;
  generation = 0;
  debugGod = false;
  stageId: StageId = 'meadow';
  private stageDef: StageDef = MEADOW;
  team: PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
  metrics = {
    arenaStarts: [0, -1, -1, -1, -1] as number[],
    arenaDurations: [0, 0, 0, 0, 0] as number[],
    bossStart: -1,
    bossDuration: 0,
    lostAtIslet: -1,
    firstBoonAt: -1,
  };

  private deps: RunDeps;
  private gen = 0;
  private cancelP: Promise<void> = Promise.resolve();
  private cancelRes: (() => void) | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private transitioning = false;
  private boonRng = mulberry32(1);
  private seedCounter = 0;
  private bootSeed: number;
  private hintText: string | null = null;
  /** Seconds until the boss goal shows as a hint, after the boss banner has left. */
  private bossGoalDelay = 0;
  private lastVignette = 0;
  private hud: HudStateExt;
  private hudHeroes: HudHeroObj[];
  private hudEnemies: HudEnemyExt[] = [];
  private hudEnemyPool: HudEnemyExt[] = [];
  private hudArena: NonNullable<HudState['arena']> = { index: 0, total: 3, label: '', enemiesLeft: 0 };
  private hudCrystals: NonNullable<HudState['crystals']> = { lit: 0, total: 0, charge: 1, rang: 0 };
  private hudBoss: HudBossExt = {
    name: '',
    hp: 0,
    maxHp: 1,
    phase: 1,
    portrait: '',
  };
  private hudTame: NonNullable<HudState['tamePrompt']> = { name: '', progress: 0, screenX: 0, screenY: 0 };
  private hudCurio: NonNullable<HudState['curioPrompt']> = { name: '', text: '', progress: 0, screenX: 0, screenY: 0 };
  private hudAssist: NonNullable<HudState['assist']> = { id: 'fernhop', name: '' };
  private hudAllies: NonNullable<HudState['allies']> = [];
  private hudBoons: NonNullable<HudState['boons']> = [];
  private blankFrame: InputFrame = createInputFrame();
  private camTarget = new Vector3();
  private camLeadX = 0;
  private camLeadZ = 0;
  private projVec = new Vector3();
  private titleCenter = new Vector3();
  private victoryHandled = false;
  private clearedHandledFor = -1;
  /** True while the boon overlay owns the input. */
  boonOpen = false;
  tutorialActive = false;
  private resumeMode: RunMode = 'playing';
  private unpauseWaiters: (() => void)[] = [];
  private hintShownT = { react: 0, tame: 0 };
  private allyAttackSeqs = new Map<number, number>();
  private notices: { text: string; dur: number }[] = [];
  private noticeText: string | null = null;
  private noticeT = 0;
  private downHintShown = false;
  private hudDenied = { q: 0, e: 0, dodge: 0, swap: 0 };
  private hudDodgeSeconds = 0;
  private tutorial: Tutorial | null = null;
  private arenaTotal = 0;
  private arenaRemovedBase = 0;
  private bloomSent = 0;
  /** The start islet of a dark stage stays dim until its crystal is woken. */
  private startAwake = true;
  private echoShown = false;
  /** The side of the map that was travelled last. */
  private lastSecond = false;
  /** A save that came with the link; offered once, in place of the first title. */
  private incoming: string | undefined;
  private loadId = 0;
  private loading = false;
  private postFade: (() => void) | null = null;
  private titleHint: string | null = null;
  private replaceTip: string | null = null;
  private runSkipped = false;
  private runTutorial = false;
  private storyTime = 0;
  private endingStoryDone = true;
  private keptFriend: WildId | null = null;
  private arenasCleared = 0;
  /** Set once the run has counted for the bond with its team. */
  private bondGains: BondGain[] | null = null;
  private feats: FeatTracker | null = null;
  /** Something happened that may have earned a badge. */
  private badgesDue = false;
  /** Badges earned in this run. */
  private runBadges: string[] = [];
  /** Seconds until the Reader shuts his book, or below 0. */
  private bookT = -1;
  private curioQueue: { choices: number; rarity?: Rarity }[] = [];
  private curioResumeMode: RunMode | null = null;
  private arenaBoonBusy = false;
  private startGateWait = false;
  private ruleHintIndex = 0;
  private ruleHintT = 0;
  private ruleHintIslet = 1;
  private bossWalkHintDone = false;
  private stepAccum = 0;
  private stepX = NaN;
  private stepZ = NaN;
  private titanPrevState = '';
  private titanPrevMode = '';
  private frostSentinelCount = 0;
  private frostCrownPrev = -1;
  private bossCrownHintDone = false;
  private bossCrownHintSeen = false;
  private bossCrownHintT = 0;
  private pageSteps = PAGE_HINTS.map((text) => ({ text, done: false }));
  private lecternSteps = [{ text: LECTERN_HINT, done: false }, ...this.pageSteps];
  private firstSpell: Element | null = null;
  private wordStruck = false;
  private shownChapter: BossId | null = null;
  private shadeSteps = SHADE_HINTS.map((text) => ({ text, done: false }));
  private moonKnocked = false;

  private delayScale: number;

  constructor(deps: RunDeps) {
    this.deps = deps;
    this.delayScale = deps.delayScale ?? 1;
    this.bootSeed = deps.seed >>> 0;
    this.hudHeroes = starterTeam().map((id) => ({
      id,
      name: '',
      element: 'fire',
      hp: 0,
      maxHp: 1,
      active: false,
      down: false,
      cooldowns: { q: 0, e: 0, swap: 0 },
      cooldownSeconds: { q: 0, e: 0, swap: 0 },
      rewrite: null,
      mark: null,
    }));
    this.hud = {
      heroes: this.hudHeroes as unknown as HudState['heroes'],
      dodge: 0,
      dodgeSeconds: 0,
      denied: this.hudDenied,
      combo: 0,
      arena: null,
      boss: null,
      crystals: null,
      tamePrompt: null,
      curioPrompt: null,
      enemies: this.hudEnemies,
      assist: null,
      allies: this.hudAllies,
      kindred: false,
      boons: this.hudBoons,
      objective: '',
    };
  }

  init(): void {
    this.wireSettings();
    this.enterTitle();
  }

  initForRun(opts: RunOptions = {}): void {
    this.wireSettings();
    this.startRun(opts);
  }

  async enterStage(id: StageId): Promise<void> {
    this.stageDef = stageById(id);
    this.stageId = id;
  }

  async boot(
    opts: {
      skipGate?: boolean;
      autoplay?: boolean;
      skipTo?: number | null;
      team?: PlayableId[];
      stage?: StageId;
      second?: boolean;
      incoming?: string;
    } = {}
  ): Promise<void> {
    this.cancelToken();
    this.incoming = opts.incoming;
    this.wireSettings();
    if (!opts.skipGate) {
      const gate = await this.guard(this.deps.ui.showGate());
      if (!gate.ok) return;
    }
    if (opts.autoplay || (opts.skipTo !== null && opts.skipTo !== undefined)) {
      this.startRun({
        islet: opts.skipTo ?? 0,
        autopilot: !!opts.autoplay,
        team: opts.team,
        stage: opts.stage,
        second: opts.second,
      });
    } else {
      this.enterTitle();
    }
  }

  private wireSettings(): void {
    const { audio, ui, save } = this.deps;
    audio.setVolumes({ music: save.settings.music, sfx: save.settings.sfx });
    audio.setMuted(false);
    ui.setAimMode(save.settings.aim);
    ui.setFixedStick(save.settings.fixedStick);
    ui.onTutorialSkip = () => this.skipTutorial();
    ui.onSettingsChanged = (s: Settings) => {
      save.settings = { ...s };
      writeSave(save);
      audio.setVolumes({ music: s.music, sfx: s.sfx });
      ui.setAimMode(s.aim);
      if (this.game) this.game.shakeEnabled = s.shake;
      this.deps.onSettingsApplied?.(save.settings);
    };
  }

  /** Tears down an in-progress tutorial without running its finish callbacks. */
  private disposeTutorial(): void {
    if (this.tutorial) {
      this.tutorial.dispose();
      this.tutorial = null;
    }
    this.tutorialActive = false;
    if (this.game) this.game.tutorial = null;
    this.deps.ui.tutorial(null);
  }

  skipTutorial(): void {
    if (!this.tutorialActive || !this.tutorial) return;
    this.tutorial.skip();
  }

  private finishTutorial(game: Game, gen: number, skipped: boolean): void {
    if (this.gen !== gen || this.game !== game) return;
    this.tutorialActive = false;
    this.tutorial = null;
    this.deps.ui.tutorial(null);
    if (!this.deps.save.tutorialDone) {
      this.deps.save.tutorialDone = true;
      writeSave(this.deps.save);
    }
    game.noHeroDown = false;
    game.tutorial = null;
    const { ui, audio, world } = this.deps;
    if (!skipped) {
      markStorySeen(this.deps.save, DOTS_TIP);
      ui.banner('Ready!', 'Cross the bridge of light', 'clear');
    }
    this.hintText = null;
    ui.hint(null);
    void this.guard(world.openBridge(0)).then((res) => {
      if (!res.ok || this.gen !== gen || this.game !== game) return;
      audio.play('bridge', { gain: 0.5 });
    });
  }

  dispose(): void {
    this.loadId++;
    this.loading = false;
    this.postFade = null;
    this.disposeTutorial();
    this.cancelToken();
    if (this.game) {
      this.game.dispose();
      this.game = null;
    }
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private cancelToken(): number {
    this.gen++;
    this.generation = this.gen;
    if (this.cancelRes) {
      this.cancelRes();
      this.cancelRes = null;
    }
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.unpauseWaiters.length = 0;
    this.cancelP = new Promise<void>((r) => {
      this.cancelRes = r;
    });
    return this.gen;
  }

  private async guard<T>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
    const cp = this.cancelP;
    return Promise.race([p.then((value) => ({ ok: true as const, value })), cp.then(() => ({ ok: false as const }))]);
  }

  private delay(seconds: number): Promise<void> {
    const ms = seconds * 1000 * this.delayScale;
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const id = setTimeout(() => {
        this.timers.delete(id);
        resolve();
      }, ms);
      this.timers.add(id);
    });
  }

  /*** title ***/
  enterTitle(hint?: string): void {
    this.titleHint = hint ?? null;
    const loadId = ++this.loadId;
    this.postFade = null;
    if (this.deps.prepareStage && this.deps.world.stage !== 'meadow') {
      this.loading = true;
      void this.loadWorldForTitle(loadId);
      return;
    }
    this.loading = false;
    this.enterTitleSync();
  }

  private async loadWorldForTitle(loadId: number): Promise<void> {
    const { ui } = this.deps;
    this.disposeTutorial();
    this.cancelToken();
    this.mode = 'transition';
    this.transitioning = true;
    this.boonOpen = false;
    try {
      await ui.fade(true);
      if (this.loadId !== loadId) return;
      this.dropGame();
      await this.prepareStageTimed(MEADOW);
    } catch {
      /* the title still opens, in whatever world is there */
    }
    if (this.loadId !== loadId) return;
    this.loading = false;
    // The title is set up while the screen is covered, so the cover lifts on a finished scene.
    this.enterTitleSync();
    try {
      await ui.fade(false);
    } catch {
      /* the fade is best effort */
    }
  }

  private dropGame(): void {
    if (this.game) {
      this.game.dispose();
      this.game = null;
    }
    this.bot = null;
  }

  /** The old run stands still on screen until the loading cover is closed. */
  get leaving(): boolean {
    return this.loading && this.game !== null && this.mode === 'transition';
  }

  private enterTitleSync(): void {
    const { stage, world, audio, ui, save } = this.deps;
    this.disposeTutorial();
    this.cancelToken();
    if (this.game) {
      this.game.dispose();
      this.game = null;
    }
    this.bot = null;
    this.mode = 'title';
    this.stageId = 'meadow';
    this.stageDef = MEADOW;
    this.boonOpen = false;
    this.transitioning = false;
    this.titleTime = 0;
    this.runRealTime = 0;
    this.outcomeWon = false;
    this.hintText = null;
    this.lastVignette = 0;
    this.curioQueue.length = 0;
    this.curioResumeMode = null;
    this.arenaBoonBusy = false;
    this.endingStoryDone = true;
    this.bossWalkHintDone = false;
    this.bossCrownHintDone = false;
    this.bossCrownHintSeen = false;
    this.bossCrownHintT = 0;
    this.resetSteps();
    this.postFade = null;
    world.reset();
    world.setBarrier(null);
    world.setNight?.(0);
    for (let i = 0; i < 5; i++) world.setIsletBloom(i, i === 0 ? 1 : 0);
    audio.setMusic('title');
    stage.setMood('title');
    ui.showHud(false);
    ui.hint(null);
    ui.tutorial(null);
    ui.damageVignette(0);
    const gen = this.gen;
    if (awardBadges(save).length > 0) writeSave(save);
    const titleOptions = this.titleOptions();
    const { incoming } = this;
    this.incoming = undefined;
    const choice = incoming ? Promise.resolve('save' as const) : ui.showTitle(titleOptions);
    if (this.titleHint) ui.hint(this.titleHint);
    void this.guard(choice).then(async (res) => {
      if (!res.ok || this.gen !== gen || this.mode !== 'title') return;
      if (res.value === 'book' || res.value === 'save') {
        const closed = await this.guard(this.openBook(res.value === 'save' ? 'save' : 'badges', incoming));
        if (closed.ok && this.gen === gen && this.mode === 'title') this.enterTitle();
        return;
      }
      if (res.value === 'tutorial' || !save.tutorialDone) {
        this.startRun({ islet: 0, tutorial: true, stage: 'meadow' });
        return;
      }
      for (;;) {
        const picked = await this.chooseTitleStage(gen);
        if (picked === undefined || this.gen !== gen || this.mode !== 'title') return;
        if (picked === null) {
          this.enterTitle();
          return;
        }
        const team = await this.chooseTeam(picked);
        if (team === undefined || this.gen !== gen || this.mode !== 'title') return;
        if (team) {
          this.startRun({ islet: 0, team, ...picked });
          return;
        }
        if (!this.hasStageChoice()) {
          this.enterTitle();
          return;
        }
      }
    });
  }

  private async openBook(page: 'badges' | 'save', incoming?: string): Promise<void> {
    const { ui, save } = this.deps;
    if (!save.card) save.card = { ...randomName(), title: null, picture: 'sky' };
    writeSave(save);
    await ui.showBook({
      save,
      page,
      incoming,
      onRestore: (next) => {
        if (!replaceSave(save, next)) return false;
        this.lastSecond = false;
        awardBadges(save);
        if (!save.card) save.card = { ...randomName(), title: null, picture: 'sky' };
        writeSave(save);
        return true;
      },
      onCard: (choice) => {
        save.card = { ...choice };
        writeSave(save);
      },
    });
    if (page === 'badges') save.feats.fresh = [];
    writeSave(save);
  }

  private stageCards(): StageCard[] {
    const { save } = this.deps;
    const cards: StageCard[] = [];
    for (const def of stageOrder()) {
      if (!isStageReleased(def.id)) continue;
      const progress = save.stages[def.id];
      const bestSeconds = progress?.bestSeconds ?? (def.id === 'meadow' ? save.bestSeconds : null);
      const wilds = def.wilds;
      cards.push({
        id: def.id,
        name: def.name,
        unlocked: isStageUnlocked(save, def.id),
        bestSeconds,
        found: wilds.filter((w) => save.tamed.includes(w)),
        wilds,
      });
    }
    return cards;
  }

  /** The second journey opens once every guardian of the first is free. */
  private secondCards(): StageCard[] {
    const { save } = this.deps;
    const ready = PLAYABLE_ORDER.filter((id) => this.mayJoinSecond(id)).length;
    let before: StageDef | null = null;
    return STAGE_IDS.flatMap((id) => {
      const def = secondStage(id);
      if (!def) return [];
      const waitsFor = before && !save.second[before.id]?.cleared ? before.name : null;
      before = def;
      return {
        id,
        name: def.name,
        unlocked: ready >= 3 && !waitsFor,
        bestSeconds: save.second[id]?.bestSeconds ?? null,
        found: [],
        wilds: [],
        lockText: waitsFor
          ? `Finish ${waitsFor} first`
          : ready >= 3
            ? undefined
            : `Needs 3 familiars at bond level ${BOND.choiceLevel}. You have ${ready}`,
      };
    });
  }

  private mayJoinSecond(id: PlayableId): boolean {
    const { save } = this.deps;
    if (!(HERO_ORDER as readonly PlayableId[]).includes(id) && !(save.tamed as PlayableId[]).includes(id)) return false;
    return bondLevel(bondOf(save.bonds, id).xp) >= BOND.choiceLevel;
  }

  /** The map's pick, null for back to title, undefined when the flow moved on meanwhile. */
  private async chooseTitleStage(gen: number): Promise<Destination | null | undefined> {
    const { ui, save } = this.deps;
    let current: StageId = parseStageId(save.lastStage);
    if (!isStageReleased(current) || !isStageUnlocked(save, current)) current = 'meadow';
    const first = { stage: current, second: false };
    if (!this.hasStageChoice()) return first;
    const allFree = STAGE_IDS.every((id) => save.stages[id]?.cleared);
    (ui as EndingUi).setEndingReplay?.(allFree ? () => this.replayEnding() : null);
    const second = allFree && HAS_SECOND_JOURNEY ? { stages: this.secondCards(), shown: this.lastSecond } : undefined;
    const res = await this.guard(ui.showStageMap(this.stageCards(), current, second));
    if (!res.ok || this.gen !== gen) return undefined;
    const value = res.value;
    if (value === null) return null;
    const card = second?.stages.find((c) => `second:${c.id}` === value);
    if (card) return card.unlocked ? { stage: card.id, second: true } : first;
    if (!isStageId(value)) return first;
    try {
      stageById(value);
    } catch {
      return first;
    }
    if (!isStageReleased(value) || !isStageUnlocked(save, value)) return first;
    return { stage: value, second: false };
  }

  /** The picked team, null for "back to title", undefined when the flow moved on meanwhile. */
  private async chooseTeam({ stage, second }: Destination): Promise<PlayableId[] | null | undefined> {
    const { ui, save } = this.deps;
    const gen = this.gen;
    const remembered = validTeamForUnlocked(save.team, save.tamed);
    const unlocked = unlockedWilds(save);
    const earned = PLAYABLE_ORDER.some((id) => pointsEarned(bondLevel(bondOf(save.bonds, id).xp)) > 0);
    if (unlocked.length === 0 && !earned && !second) return remembered;
    const unlockedStages: StageId[] = [];
    for (const def of stageOrder()) {
      if (def.id === 'meadow' || !isStageReleased(def.id)) continue;
      if (isStageUnlocked(save, def.id)) unlockedStages.push(def.id);
    }
    const onBond = (id: PlayableId, bond: Bond): void => {
      save.bonds = { ...save.bonds, [id]: bond };
      writeSave(save);
    };
    const minLevel = second ? BOND.choiceLevel : undefined;
    const base = { unlocked, team: remembered, stage, bonds: save.bonds, onBond, minLevel };
    const options = unlockedStages.length > 0 ? { ...base, unlockedStages } : base;
    const pick = await this.guard(ui.showTeamSelect(options));
    if (!pick.ok || this.gen !== gen) return undefined;
    if (!pick.value) return null;
    save.team = validTeamForUnlocked(pick.value, save.tamed);
    writeSave(save);
    return save.team.slice();
  }

  /*** start / restart ***/
  /** Entry point for starting a run. A stage that needs another world loads it before the run starts. */
  startRun(opts: RunOptions = {}): void {
    const def = !opts.stage ? this.stageDef : ((opts.second ? secondStage(opts.stage) : null) ?? stageById(opts.stage));
    const loadId = ++this.loadId;
    this.postFade = null;
    this.titleHint = null;
    if (this.deps.prepareStage && this.deps.world.stage !== def.id) {
      void this.loadAndStart(def, opts, loadId);
      return;
    }
    this.loading = false;
    this.stageDef = def;
    this.stageId = def.id;
    this.startRunNow(opts, def);
  }

  private async prepareStageTimed(def: StageDef): Promise<void> {
    const prepare = this.deps.prepareStage;
    if (!prepare) return;
    const timeoutMs = this.deps.prepareTimeoutMs ?? PREPARE_TIMEOUT_MS;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        prepare(def, controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('stage preparation timed out'));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async loadAndStart(def: StageDef, opts: RunOptions, loadId: number): Promise<void> {
    const { ui } = this.deps;
    this.loading = true;
    this.disposeTutorial();
    this.cancelToken();
    this.mode = 'transition';
    this.transitioning = true;
    this.boonOpen = false;
    this.curioQueue.length = 0;
    this.curioResumeMode = null;
    this.arenaBoonBusy = false;
    ui.showHud(false);
    try {
      await ui.fade(true);
      if (this.loadId !== loadId) return;
      this.dropGame();
      await this.prepareStageTimed(def);
      if (this.loadId !== loadId) return;
      this.stageDef = def;
      this.stageId = def.id;
      this.startRunNow(opts, def);
      await ui.fade(false);
      if (this.loadId !== loadId) return;
      this.loading = false;
      const cb = this.postFade;
      this.postFade = null;
      cb?.();
    } catch {
      if (this.loadId !== loadId) return;
      this.loading = false;
      this.enterTitle(LOAD_FAIL_HINT);
      // Loading the meadow lifts the cover itself.
      if (this.loading) return;
      try {
        await ui.fade(false);
      } catch {
        /* the fade is best effort */
      }
    }
  }

  private startRunNow(opts: RunOptions, def: StageDef): void {
    const islet = Math.max(0, Math.min(4, Math.floor(opts.islet ?? 0)));
    const wantTutorial = !!opts.tutorial && islet === 0;
    if (opts.autopilot !== undefined) this.autopilot = opts.autopilot;
    const { world, stage, audio, ui, save } = this.deps;
    this.disposeTutorial();
    this.cancelToken();
    if (this.game) {
      this.game.dispose();
      this.game = null;
    }
    const gen = this.gen;
    const runSeed = (this.bootSeed + this.seedCounter * 7919) >>> 0;
    this.seedCounter++;
    const chosenTeam: PlayableId[] = wantTutorial
      ? starterTeam()
      : opts.team && isPlayableTeam(opts.team)
        ? [...opts.team]
        : validTeamForUnlocked(save.team, save.tamed);
    this.team = chosenTeam;
    const game = new Game(
      { world, vfx: this.deps.vfx, audio, stage },
      runSeed,
      chosenTeam,
      def,
      save.bonds,
      this.easeOf(def)
    );
    this.game = game;
    getForestRule(game)?.onAmbush((_g, target, charge) => this.onAmbush(charge, target.isBoss));
    this.bot = createBot(runSeed, save.settings.aim === 'auto');
    this.boonRng = mulberry32((runSeed ^ 0x51ed270b) >>> 0);
    game.shakeEnabled = save.settings.shake;
    game.god = this.debugGod;
    this.mode = 'transition';
    this.transitioning = true;
    this.runRealTime = 0;
    this.outcomeWon = false;
    this.easierNext = false;
    this.outcomeDelay = 0;
    this.hintText = null;
    this.lastVignette = 0;
    this.victoryHandled = false;
    this.clearedHandledFor = -1;
    this.arenasCleared = 0;
    this.bondGains = null;
    this.feats = this.autopilot ? null : new FeatTracker(save.feats);
    this.runBadges = [];
    this.keptFriend = null;
    this.boonOpen = false;
    this.hintShownT = { react: 0, tame: 0 };
    this.bossGoalDelay = 0;
    this.camLeadX = 0;
    this.camLeadZ = 0;
    this.allyAttackSeqs.clear();
    this.notices.length = 0;
    this.noticeText = null;
    this.noticeT = 0;
    this.downHintShown = false;
    this.arenaTotal = 0;
    this.arenaRemovedBase = 0;
    this.bloomSent = 0;
    this.storyTime = 0;
    this.endingStoryDone = true;
    this.curioQueue.length = 0;
    this.curioResumeMode = null;
    this.arenaBoonBusy = false;
    this.ruleHintIndex = 0;
    this.ruleHintT = 0;
    this.ruleHintIslet = 1;
    this.bossWalkHintDone = false;
    this.bossCrownHintDone = false;
    this.bossCrownHintSeen = false;
    this.bossCrownHintT = 0;
    for (const step of this.shadeSteps) step.done = false;
    for (const step of this.lecternSteps) step.done = false;
    this.firstSpell = null;
    this.wordStruck = false;
    this.shownChapter = null;
    this.moonKnocked = false;
    this.resetSteps();
    this.postFade = null;
    this.runSkipped = islet > 0;
    this.runTutorial = wantTutorial;
    this.lastSecond = !!def.second;
    if (save.lastStage !== def.id) {
      save.lastStage = def.id;
      writeSave(save);
    }
    this.metrics = {
      arenaStarts: [0, -1, -1, -1, -1],
      arenaDurations: [0, 0, 0, 0, 0],
      bossStart: -1,
      bossDuration: 0,
      lostAtIslet: -1,
      firstBoonAt: -1,
    };
    this.titleTime = 0;
    this.tutorialActive = wantTutorial;
    ui.showHud(true);
    ui.hint(null);
    ui.tutorial(null);
    ui.damageVignette(0);
    world.reset();
    world.setBarrier(null);
    world.setNight?.(def.second ? 1 : 0);
    for (let i = 0; i < 5; i++) {
      // In the second journey every place is healed already.
      world.setIsletBloom(i, def.second || i < islet || (islet === 0 && i === 0 && def.startLit) ? 1 : 0);
    }
    this.startAwake = def.startLit || islet > 0;
    this.startGateWait = islet === 0 && game.rule?.startGateOpen !== undefined && !game.rule.startGateOpen(game);
    this.echoShown = false;
    stage.setMood(islet >= 4 ? def.moods.boss : def.moods.explore);
    void audio.setMusicSet(def.music);
    audio.setMusic(islet >= 4 ? 'boss' : 'explore');

    const finishAtStart = (): void => {
      if (this.gen !== gen || this.game !== game) return;
      this.mode = 'playing';
      this.transitioning = false;
      audio.setMusic('explore');
      if (wantTutorial) {
        this.tutorial = new Tutorial(game, {
          onView: (view) => ui.tutorial(view),
          onFinished: (skipped) => this.finishTutorial(game, gen, skipped),
        });
        return;
      }
      if (!this.startGateWait) this.openStartBridge(game, gen);
    };

    const wantsOpening =
      def.story.opening.length > 0 &&
      !save.storySeen.includes(storyKey(def, 'opening')) &&
      (this.deps.forceStory || (!this.autopilot && !wantTutorial && islet === 0));

    if (islet === 0) {
      game.placeAtIslet(0);
      game.tickStartOfRun();
    }

    if (wantsOpening) {
      this.mode = 'story';
      this.transitioning = false;
      ui.showHud(false);
      this.storyTime = 0;
      if (islet > 0) {
        game.placeAtIslet(islet);
        game.tickStartOfRun();
      }
      const afterStory = (): void => {
        if (this.gen !== gen || this.game !== game) return;
        if (islet === 0) {
          finishAtStart();
          return;
        }
        this.mode = 'transition';
        this.transitioning = true;
        void this.beginSkippedRun(game, gen, islet);
      };
      const beginStory = (): void => this.startOpeningStory(game, gen, def, afterStory);
      if (this.loading) this.postFade = beginStory;
      else beginStory();
      return;
    }

    if (islet === 0) {
      finishAtStart();
      return;
    }

    void this.beginSkippedRun(game, gen, islet);
  }

  private startOpeningStory(game: Game, gen: number, def: StageDef, after: () => void): void {
    const ui = this.deps.ui;
    const card: StoryCard = { speaker: '', portrait: null, lines: def.story.opening };
    const done = (): void => {
      if (this.gen !== gen || this.game !== game) return;
      markStorySeen(this.deps.save, storyKey(def, 'opening'));
      ui.showHud(true);
      after();
    };
    Promise.resolve()
      .then(() => ui.showStory(card))
      .then(done, done);
  }

  private async beginSkippedRun(game: Game, gen: number, islet: number): Promise<void> {
    const { world, audio } = this.deps;
    game.placeAtIslet(islet);
    game.tickStartOfRun();
    const opening: Promise<{ ok: true; value: void } | { ok: false }>[] = [];
    for (let i = 0; i < islet && i < 4; i++) opening.push(this.guard(world.openBridge(i)));
    const opened = await Promise.all(opening);
    if (opened.some((r) => !r.ok) || this.gen !== gen || this.game !== game) return;
    world.setBarrier(islet);
    if (islet >= 1 && islet <= 3) {
      game.prepareIsletCombat(islet);
      game.director.startArena(game, islet);
    } else if (islet === 4) {
      game.prepareIsletCombat(4);
      game.director.startBoss(game);
    }
    this.mode = 'playing';
    this.transitioning = false;
    audio.play('bridge', { gain: 0.4 });
    this.drainEvents(game);
  }

  private drainEvents(game: Game): void {
    if (this.feats?.watch(game)) this.badgesDue = true;
    // The tutorial and the choice of a power-up have enough to say; a note waits until they are over.
    if (this.badgesDue && this.mode === 'playing' && !this.tutorialActive) this.awardBadges(true);
    if (game.events.length === 0) return;
    const events = game.events.splice(0, game.events.length);
    for (const ev of events) this.feats?.onEvent(ev, game);
    this.badgesDue = true;
    for (const ev of events) {
      if (!this.game) continue;
      if (ev.type === 'arenaStarted') this.onArenaStarted(game, ev.islet ?? 1);
      else if (ev.type === 'bossStarted') this.onBossStarted(game);
      else if (ev.type === 'tamed' && ev.wild) {
        if (!this.deps.save.tamed.includes(ev.wild)) {
          const nm = WILD_NAMES[ev.wild] ?? ev.name ?? 'Familiar';
          if (this.noticeText !== null && this.noticeText.includes(' is down.')) {
            this.noticeText = null;
            this.noticeT = 0;
          }
          this.notices = this.notices.filter((n) => !n.text.includes(' is down.'));
          this.notices.unshift({
            text: `${nm} is a new friend! Complete the stage with it at your side and it comes home with you.`,
            dur: 6,
          });
        }
        this.deps.ui.banner(`${ev.name ?? 'Familiar'} Tamed!`, allyRole(ev.wild), 'tame');
      } else if (ev.type === 'combo' && ev.id) {
        if (discoverCombo(this.deps.save, ev.id)) {
          const def = comboDef(ev.id);
          if (def) this.deps.ui.banner(def.name, def.description, 'combo');
        }
      } else if (ev.type === 'curioBoon') {
        this.curioQueue.push({ choices: Math.max(0, Math.floor(ev.choices ?? 2)), rarity: ev.rarity });
      } else if (ev.type === 'word') {
        this.pageSteps[0]!.done = true;
        if (ev.source === 'lectern') this.lecternSteps[0]!.done = true;
      } else if (ev.type === 'spell') {
        this.onSpell(ev.element ?? null);
      } else if (ev.type === 'sweep') {
        (this.deps.ui as unknown as { sweepFlash?: () => void }).sweepFlash?.();
      } else if (ev.type === 'arenaCleared') {
        if (this.clearedHandledFor !== (ev.islet ?? -1)) {
          this.clearedHandledFor = ev.islet ?? -1;
          this.beginArenaClear(game, ev.islet ?? 1);
        }
      } else if (ev.type === 'bossPurified') {
        this.beginEnding(game, true);
      } else if (ev.type === 'defeat') {
        this.beginEnding(game, false);
      } else if (ev.type === 'heroDown') {
        if (!this.downHintShown && ev.name) {
          this.downHintShown = true;
          this.queueNotice(`${ev.name} is down. Tame a creature or clear the island to bring them back.`, 5);
        }
      } else if (ev.type === 'revived') {
        const text = `${ev.name ?? 'Familiar'} is back!`;
        if (this.noticeText !== null && this.noticeText.includes(' is down.')) {
          this.noticeText = null;
          this.noticeT = 0;
        }
        this.notices = this.notices.filter((n) => !n.text.includes(' is down.'));
        this.queueNotice(text, 2.4);
      }
    }
    this.pumpCurioBoons();
  }

  /** Later ones are told by the summary instead of a note. */
  private awardBadges(note: boolean): void {
    this.badgesDue = false;
    if (this.autopilot) return;
    const { save, ui, audio } = this.deps;
    const won = awardBadges(save);
    if (won.length === 0) return;
    writeSave(save);
    for (const badge of won) {
      this.runBadges.push(badge.id);
      if (note) ui.badgeEarned(badge.id);
    }
    if (note) audio.play('tameSuccess', { gain: 0.45, pitch: 1.35 });
  }

  private onArenaStarted(game: Game, i: number): void {
    const { world, audio, ui, stage } = this.deps;
    world.setBarrier(i);
    audio.setMusic('battle');
    audio.play('barrier', { gain: 0.55 });
    stage.setMood(this.stageDef.moods.explore);
    const arena = i === 1 || i === 2 || i === 3 ? game.stageDef.arenas[i] : undefined;
    ui.banner(arena?.label ?? game.stageDef.isletNames[i], `Arena ${i} of 3`, 'arena');
    if (i >= 1 && i <= 3) this.metrics.arenaStarts[i] = this.runRealTime;
    this.arenaTotal = arenaEnemyTotal(game.stageDef, i);
    this.arenaRemovedBase = game.stats.defeated + game.stats.tamed.length;
    this.bloomSent = 0;
  }

  private onBossStarted(game: Game): void {
    this.bloomSent = 0;
    const { world, audio, ui, stage } = this.deps;
    const boss = game.stageDef.boss;
    world.setBarrier(4);
    audio.setMusic('boss');
    audio.play('bossRoar', { gain: 0.85 });
    stage.setMood(this.stageDef.moods.boss);
    ui.banner(boss.name, boss.subtitle, 'boss');
    this.bossGoalDelay = 3.2;
    this.metrics.bossStart = this.runRealTime;
  }

  private beginArenaClear(game: Game, islet: number): void {
    const { world, audio, ui } = this.deps;
    const gen = this.gen;
    this.arenaBoonBusy = true;
    this.mode = 'transition';
    this.transitioning = true;
    this.setHint(null);
    this.arenasCleared++;
    writeSave(this.deps.save);
    if (islet >= 1 && islet <= 3) {
      const st = this.metrics.arenaStarts[islet];
      this.metrics.arenaDurations[islet] = st >= 0 ? Math.max(0, this.runRealTime - st) : this.runRealTime;
    }
    game.arenaLocked = false;
    world.setBarrier(null);
    world.setIsletBloom(islet, 1);
    audio.setMusic('explore');
    audio.play('arenaClear', { gain: 0.85 });
    ui.banner('Arena Clear!', this.stageDef.text.arenaClear(this.stageDef.isletNames[islet]), 'clear');
    for (const h of game.heroes) {
      if (!h.down) healHero(h, h.maxHp * TUNING.interWaveHeal);
    }
    void this.afterArenaClear(game, islet, gen);
  }

  private async afterArenaClear(game: Game, islet: number, gen: number): Promise<void> {
    const { ui, world, audio } = this.deps;
    try {
      const wait = await this.guard(this.delay(2.05));
      if (!wait.ok || this.gen !== gen || this.game !== game) return;
      const up1 = await this.guard(this.whenUnpaused());
      if (!up1.ok || this.gen !== gen || this.game !== game) return;
      this.mode = 'transition';
      this.metrics.firstBoonAt = this.metrics.firstBoonAt < 0 ? this.runRealTime : this.metrics.firstBoonAt;
      const choices = rollBoonChoices(
        Array.from(game.boons),
        this.boonRng,
        TUNING.boons.offerCount,
        this.team,
        this.stageDef.boons,
        undefined,
        this.stageDef.boonTexts
      );
      if (choices.length > 0) {
        if (this.autopilot) {
          const wait2 = await this.guard(this.delay(TUNING.bot.boonReadTime));
          if (!wait2.ok || this.gen !== gen || this.game !== game) return;
          const picked = pickBotBoon(choices, BOON_PREFS);
          if (picked && BOON_BY_ID[picked]) game.giveBoon(picked);
        } else {
          this.boonOpen = true;
          try {
            const res = await this.guard(ui.chooseBoon(choices));
            if (!res.ok || this.gen !== gen || this.game !== game) return;
            if (res.value && BOON_BY_ID[res.value]) game.giveBoon(res.value);
          } finally {
            if (this.gen === gen) this.boonOpen = false;
          }
        }
      }
      const bridge = await this.guard(world.openBridge(islet));
      if (!bridge.ok || this.gen !== gen || this.game !== game) return;
      const up2 = await this.guard(this.whenUnpaused());
      if (!up2.ok || this.gen !== gen || this.game !== game) return;
      audio.play('bridge', { gain: 0.5 });
      const next = islet + 1;
      ui.banner(
        'Bridge of Light',
        next >= 4 ? this.stageDef.text.guardianAwaits : `${this.stageDef.isletNames[next]} awaits`,
        'clear'
      );
      this.mode = 'playing';
      this.transitioning = false;
      this.hintText = null;
    } finally {
      if (this.gen === gen && this.game === game) this.arenaBoonBusy = false;
    }
  }

  /** How hard foes hit, in relation to the full strength: some stages go easier on a player who keeps losing. */
  private easeOf(def: StageDef, losses = this.deps.save.losses?.[def.id] ?? 0): number {
    return def.ease?.[Math.min(losses, def.ease.length - 1)] ?? 1;
  }

  /** Remembers defeats where they make the next try easier; a victory starts the count over. */
  private countLoss(won: boolean): void {
    const { save } = this.deps;
    const def = this.stageDef;
    if (!def.ease || this.autopilot) return;
    const before = this.easeOf(def);
    const losses = won ? 0 : (save.losses?.[def.id] ?? 0) + 1;
    save.losses = { ...save.losses, [def.id]: losses };
    this.easierNext = !won && this.easeOf(def) < before;
    writeSave(save);
  }

  private beginEnding(game: Game, won: boolean): void {
    if (this.mode === 'ending' || this.mode === 'summary') return;
    const { world, audio, ui, save } = this.deps;
    this.mode = 'ending';
    this.transitioning = false;
    this.outcomeWon = won;
    this.outcomeDelay = won ? TUNING.victoryPause : TUNING.defeatPause;
    if (this.metrics.bossStart >= 0) {
      this.metrics.bossDuration = Math.max(0, this.runRealTime - this.metrics.bossStart);
    }
    if (!won) this.metrics.lostAtIslet = game.islet;
    game.dispose();
    this.setHint(null);
    this.endingStoryDone = true;
    this.growBonds(won);
    this.countLoss(won);
    if (won) {
      if (this.stageDef.second) recordSecond(save, Math.round(this.runRealTime), this.stageId);
      else recordBest(save, Math.round(this.runRealTime), this.stageId);
      this.feats?.onWin(this.team, this.stageId);
      writeSave(save);
      world.setBarrier(null);
      for (let i = 0; i < 5; i++) world.setIsletBloom(i, 1);
      audio.play('arenaClear', { gain: 0.7 });
      this.keepFriend(game);
      ui.banner(this.stageDef.text.victoryTitle, this.stageDef.text.victorySub, 'victory');
      const key = storyKey(this.stageDef, 'freed');
      const showStory =
        this.stageDef.story.freed.length > 0 &&
        !save.storySeen.includes(key) &&
        (this.deps.forceStory || (!this.autopilot && !this.tutorialActive && !this.runTutorial && !this.runSkipped));
      if (showStory) {
        this.endingStoryDone = false;
        ui.showHud(false);
        // He reads his last line awake before he shuts the book.
        if (game.boss?.wild === 'reader') (game.boss as ReaderBoss).book01 = 0;
        void this.playFreedStory(game, this.gen, this.stageDef);
      } else this.shutBook(game);
    } else {
      world.setBarrier(null);
      ui.banner(this.stageDef.text.defeatTitle, this.stageDef.text.defeatSub, 'boss');
      audio.setMusic('defeat');
    }
    this.awardBadges(false);
  }

  private growBonds(won: boolean): void {
    if (this.bondGains) return;
    const { save } = this.deps;
    const { bonds, gains } = gainXp(save.bonds, this.team, runXp(won, this.arenasCleared));
    this.bondGains = gains;
    save.bonds = bonds;
    writeSave(save);
  }

  /** Where the way down opens: clear of the freed guardian, on the boss islet. */
  stairPoint(game: Game): { x: number; z: number } {
    if (this.stageDef.id === 'forest') return FOREST_LANDMARKS.archiveDoor;
    const isl = game.isletCenter(4);
    const b = game.boss;
    if (!b) return { x: isl.x, z: isl.z };
    // Beside the guardian, towards the middle: straight in front would hide behind the speech card.
    const side = b.x > isl.x ? -1 : 1;
    return { x: b.x + side * 7.2, z: b.z + 1.2 };
  }

  private async playFreedStory(game: Game, gen: number, def: StageDef): Promise<void> {
    const { freed } = def.story;
    const card: StoryCard = { speaker: def.boss.name, portrait: def.boss.portrait, lines: freed };
    if (def.id === 'archive') {
      card.onLine = (index) => {
        if (index === freed.length - 1) this.bookT = LAST_LINE_TIME;
      };
    }
    try {
      await this.deps.ui.showStory(card);
    } catch {
      /* a story card must never block the summary */
    }
    if (this.gen !== gen || this.game !== game) return;
    markStorySeen(this.deps.save, storyKey(def, 'freed'));
    this.endingStoryDone = true;
    if (def.id === 'archive' && ((game.boss as ReaderBoss | null)?.book01 ?? 1) < 1) this.shutBook(game);
  }

  private shutBook(game: Game): void {
    if (game.boss?.wild !== 'reader') return;
    this.bookT = -1;
    (game.boss as ReaderBoss).book01 = 1;
    this.deps.audio.play('paperFold', { gain: 0.9, pitch: 0.55 });
  }

  /** A single new friend needs no choice, so it is safe in the save before the guardian speaks. */
  private keepFriend(game: Game): void {
    const friends = this.newFriends(game);
    this.keptFriend = friends.length === 1 ? friends[0]! : null;
    if (this.keptFriend) addTamed(this.deps.save, this.keptFriend);
  }

  private pumpCurioBoons(): void {
    if (this.boonOpen || this.arenaBoonBusy || this.curioQueue.length === 0) return;
    if (this.mode !== 'playing' && this.mode !== 'transition') return;
    const game = this.game;
    if (!game) return;
    const { choices, rarity } = this.curioQueue.shift()!;
    void this.openCurioBoon(game, choices, rarity);
  }

  private async openCurioBoon(game: Game, choiceCount: number, rarity?: Rarity): Promise<void> {
    if (choiceCount <= 0) return;
    const gen = this.gen;
    const { ui } = this.deps;
    const choices = rollBoonChoices(
      Array.from(game.boons),
      this.boonRng,
      choiceCount as 3,
      this.team,
      this.stageDef.boons,
      rarity,
      this.stageDef.boonTexts
    );
    if (choices.length === 0) return;
    const prevMode = this.mode;
    this.boonOpen = true;
    if (prevMode === 'playing') {
      this.curioResumeMode = 'playing';
      this.mode = 'transition';
      this.transitioning = false;
    } else {
      this.curioResumeMode = null;
    }
    try {
      if (this.autopilot) {
        const wait = await this.guard(this.delay(TUNING.bot.boonReadTime));
        if (!wait.ok || this.gen !== gen || this.game !== game) return;
        const picked = pickBotBoon(choices, BOON_PREFS);
        if (picked && BOON_BY_ID[picked]) game.giveBoon(picked);
      } else {
        const res = await this.guard(ui.chooseBoon(choices));
        if (!res.ok || this.gen !== gen || this.game !== game) return;
        if (res.value && BOON_BY_ID[res.value]) game.giveBoon(res.value);
      }
    } finally {
      if (this.gen === gen && this.game === game) {
        this.boonOpen = false;
        if (this.curioResumeMode === 'playing' && this.mode === 'transition') this.mode = 'playing';
        this.curioResumeMode = null;
      }
    }
  }

  private async showSummaryFlow(won: boolean): Promise<void> {
    const game = this.game;
    if (!game) return;
    const gen = this.gen;
    const { ui, audio, stage } = this.deps;
    this.mode = 'summary';
    this.transitioning = false;
    if (this.hintText !== null) this.setHint(null);
    ui.showHud(false);
    ui.damageVignette(0);
    const seconds = Math.round(this.runRealTime);
    const nextStage = won ? this.registeredNextStage() : null;
    if (won) {
      stage.setMood('victory');
      audio.setMusic('victory');
    } else {
      audio.setMusic('defeat');
    }
    // Only a completed stage grows the collection.
    const friends = won ? this.newFriends(game) : [];
    let home = this.keptFriend ?? friends[0] ?? null;
    if (friends.length > 1 && !this.autopilot) {
      const pick = await this.guard(ui.chooseFriend(friends));
      if (!pick.ok || this.gen !== gen) return;
      home = friends.find((id) => id === pick.value) ?? home;
    }
    if (home && home !== this.keptFriend) addTamed(this.deps.save, home);
    if (won && this.endingDue()) {
      await this.playEnding(false);
      if (this.gen !== gen) return;
      markStorySeen(this.deps.save, ENDING_SEEN);
    }
    this.awardBadges(false);
    const summary: RunSummary = {
      stage: this.stageId,
      second: this.stageDef.second,
      nextStage,
      won,
      seconds,
      defeated: game.stats.defeated,
      tamed: game.stats.tamed.slice(),
      bestCombo: game.bestCombo,
      reactions: game.stats.reactions,
      boons: game.boonOrder
        .map((id) => publicBoon(BOON_BY_ID[id], this.stageDef.boonTexts))
        .filter((b): b is Boon => !!b),
      team: this.team.slice(),
      unlocked: home ? [home] : [],
      released: [...new Set(game.stats.tamed)].filter((id) => !this.deps.save.tamed.includes(id)),
      easier: this.easierNext,
      bonds: this.bondGains ?? undefined,
      badges: this.runBadges.slice(),
    };
    const res = await this.guard(ui.showSummary(summary));
    if (!res.ok || this.gen !== gen) return;
    if (res.value === 'next' && nextStage) {
      const second = this.stageDef.second === true;
      let team = this.team.slice();
      // Each place favours another element, so the team is asked for again.
      if (!this.autopilot) {
        const picked = await this.chooseTeam({ stage: nextStage, second });
        if (picked === undefined || this.gen !== gen) return;
        if (!picked) {
          this.enterTitle();
          return;
        }
        team = picked;
      }
      this.startRun({ stage: nextStage, team, second });
      return;
    }
    if (res.value !== 'retry') {
      this.enterTitle();
      return;
    }
    // A new unlock is offered right away instead of hiding behind the title screen.
    const team =
      home && !this.autopilot
        ? await this.chooseTeam({ stage: this.stageId, second: !!this.stageDef.second })
        : this.team.slice();
    if (team === undefined || this.gen !== gen) return;
    if (team) this.startRun({ islet: 0, team });
    else this.enterTitle();
  }

  /** The first time the last guardian is freed; the same runs that skip the other stories skip this one. */
  private endingDue(): boolean {
    if (this.stageId !== 'archive' || this.deps.save.storySeen.includes(ENDING_SEEN)) return false;
    return !!this.deps.forceStory || (!this.autopilot && !this.runTutorial && !this.runSkipped);
  }

  private async playEnding(canSkip: boolean): Promise<void> {
    const ui = this.deps.ui as EndingUi;
    if (!ui.showEnding) return;
    this.deps.audio.setMusic('ending');
    await this.guard(ui.showEnding(canSkip));
  }

  /** From the stage map, once every guardian is free. */
  private async replayEnding(): Promise<void> {
    const { gen } = this;
    await this.playEnding(true);
    if (this.gen === gen) this.deps.audio.setMusic('title');
  }

  /** Kinds at the player's side that are not in the collection yet, newest first. */
  private newFriends(game: Game): WildId[] {
    const { tamed } = this.deps.save;
    const ids = game.assists.map((a) => a.wild).filter((id) => !tamed.includes(id));
    return [...new Set(ids.reverse())];
  }

  private async openPause(): Promise<void> {
    const { ui, audio, save } = this.deps;
    const gen = this.gen;
    if (this.mode !== 'playing' && this.mode !== 'transition') return;
    this.resumeMode = this.mode;
    this.mode = 'paused';
    if (this.game) this.game.paused = true;
    const boons = this.game
      ? this.game.boonOrder
          .map((id) => BOON_BY_ID[id])
          .filter((def): def is NonNullable<typeof def> => !!def)
          .map((def) => publicBoon(def, this.stageDef.boonTexts))
      : [];
    const res = await this.guard(
      ui.showPause({ ...save.settings }, this.team.slice(), boons, comboBook(save.combos), this.stageId)
    );
    if (this.game) this.game.paused = false;
    if (!res.ok || this.gen !== gen) return;
    const out = res.value;
    save.settings = { ...out.settings };
    writeSave(save);
    audio.setVolumes({ music: out.settings.music, sfx: out.settings.sfx });
    if (this.game) this.game.shakeEnabled = out.settings.shake;
    if (out.action === 'restart') {
      if (this.tutorialActive) this.startRun({ islet: 0, tutorial: true });
      else this.startRun({ islet: 0, team: this.team.slice() });
      return;
    }
    if (out.action === 'title') {
      this.enterTitle();
      return;
    }
    this.mode = this.resumeMode;
    const waiters = this.unpauseWaiters.splice(0, this.unpauseWaiters.length);
    for (const w of waiters) w();
  }

  private whenUnpaused(): Promise<void> {
    if (this.mode !== 'paused') return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.unpauseWaiters.push(resolve);
    });
  }

  /** Input is live while playing and during transitions, except under the boon overlay or while loading. */
  get acceptsInput(): boolean {
    return (
      this.game !== null && !this.loading && !this.boonOpen && (this.mode === 'playing' || this.mode === 'transition')
    );
  }

  /** Opens the pause menu from outside the input path (window blur, hidden tab). */
  requestPause(): boolean {
    if (this.autopilot || !this.acceptsInput) return false;
    void this.openPause();
    return true;
  }

  setAutopilot(on: boolean): void {
    this.autopilot = on;
  }

  private setHint(text: string | null): void {
    if (text === this.hintText) return;
    this.hintText = text;
    this.deps.ui.hint(text);
  }

  private queueNotice(text: string, dur: number): void {
    this.notices.push({ text, dur });
  }

  private currentHint(game: Game, realDt: number): string | null {
    this.offerReplaceTip(game);
    if (this.bossGoalDelay > 0) {
      this.bossGoalDelay -= realDt;
      const goal = this.stageDef.text.bossObjective;
      if (this.bossGoalDelay <= 0 && goal && game.islet === 4) this.queueNotice(goal, 7);
    }
    // What the boss is doing right now cannot wait for older notices; they go on afterwards.
    const bossHint =
      game.rule?.urgentHint?.(game) ??
      this.bossWalkHint(game) ??
      this.bossMoonHint(game) ??
      this.bossWordsHint(game) ??
      this.bossCrownHint(game, realDt);
    if (bossHint !== null) return bossHint;
    if (this.noticeText !== null) {
      this.noticeT -= realDt;
      if (this.noticeT <= 0) this.noticeText = null;
    }
    if (this.noticeText === null && this.notices.length > 0) {
      const next = this.notices.shift()!;
      this.noticeText = next.text;
      this.noticeT = next.dur;
    }
    if (this.noticeText !== null) return this.noticeText;
    this.offerDotsTip(game);
    this.offerAffinityTip(game);
    return this.tutorialHint(game, realDt);
  }

  /** Name of the new friend that leaves if the wavering familiar in reach is tamed. */
  private friendReplaced(game: Game): string | null {
    const e = game.tameTarget;
    if (!e?.wavering || e.isBoss) return null;
    const ally = allyReplacedBy(game, e.wild as WildId);
    return ally && !this.deps.save.tamed.includes(ally.wild) ? ally.name : null;
  }

  /** Once per player, and at once: the wavering familiar does not wait for older notices. */
  private offerReplaceTip(game: Game): void {
    if (this.replaceTip !== null) {
      if (this.noticeText === this.replaceTip && !this.friendReplaced(game)) this.noticeText = null;
      if (this.noticeText !== this.replaceTip) this.replaceTip = null;
    }
    if (this.autopilot || this.tutorialActive || game.mode !== 'playing') return;
    if (this.deps.save.storySeen.includes(REPLACE_TIP)) return;
    const leaving = this.friendReplaced(game);
    if (!leaving) return;
    markStorySeen(this.deps.save, REPLACE_TIP);
    this.replaceTip = `Your choice: tame ${game.tameTarget!.name} and ${leaving} goes back to the wild, or let it go and keep ${leaving}`;
    this.noticeText = this.replaceTip;
    this.noticeT = 7;
  }

  /** Once per player who has not done the swap lesson: explains the portrait dots when they first go dark. */
  private offerDotsTip(game: Game): void {
    if (this.autopilot || this.tutorialActive || game.mode !== 'playing') return;
    if (game.director.state === 'boss' || this.deps.save.storySeen.includes(DOTS_TIP)) return;
    const active = game.activeHero();
    for (const h of game.heroes) {
      if (h === active || h.down || Math.max(h.cooldowns.q, h.cooldowns.e) < 2) continue;
      markStorySeen(this.deps.save, DOTS_TIP);
      this.queueNotice('Dots above a portrait are its abilities: bright is ready, dark is recharging', 7);
      return;
    }
  }

  /** Once per player and place, when the first number with an arrow shows. */
  private offerAffinityTip(game: Game): void {
    if (this.autopilot || !game.affinitySeen || game.mode !== 'playing') return;
    const rule = game.rule?.elementFactor ? null : STAGE_AFFINITY[this.stageId];
    const tip = `${AFFINITY_TIP}${this.stageId}`;
    if (!rule || this.deps.save.storySeen.includes(tip)) return;
    markStorySeen(this.deps.save, tip);
    this.queueNotice(
      `In ${stageInSentence(this.stageDef)}, ${rule.strong} hits harder ▲ and ${rule.soft} hits softer ▼. Combos always hit in full`,
      7
    );
  }

  private onAmbush(charge: number, onBoss: boolean): void {
    if (charge >= PATIENT_AMBUSH) this.shadeSteps[2]!.done = true;
    // On the boss it is announced by the falling moon.
    if (charge >= 1 && !onBoss) (this.deps.ui as { ambushFlash?: () => void }).ambushFlash?.();
  }

  /** Two different spells show that the last word has been noticed. */
  private onSpell(word: Element | null): void {
    this.pageSteps[1]!.done = true;
    if (this.firstSpell !== null && word !== this.firstSpell) this.pageSteps[2]!.done = true;
    this.firstSpell ??= word;
  }

  /** Names the older story the Reader turns to. */
  private announceChapter(game: Game): void {
    const news = game.rule?.takeNews?.();
    if (news) this.deps.ui.banner(news.title, news.sub, 'combo');
    const chapter = game.boss?.wild === 'reader' ? (game.boss as ReaderBoss).chapter : null;
    const figure = chapter?.figure ?? null;
    if (figure === this.shownChapter) return;
    this.shownChapter = figure;
    const stage = figure && STAGE_IDS.map(stageById).find((s) => s.boss.id === figure);
    if (stage) this.deps.ui.banner('An Old Chapter', `The ${stage.boss.name} strikes once more`, 'combo');
  }

  /** While the Reader reads, until the player has struck out one of his words. */
  private bossWordsHint(game: Game): string | null {
    const boss = game.boss;
    if (!boss || boss.wild !== 'reader' || game.islet !== 4 || this.wordStruck) return null;
    const reading = readerHud(boss);
    if (!reading) return null;
    for (let i = 0; i < reading.words.length; i++) if (reading.words[i]!.struck) this.wordStruck = true;
    return this.wordStruck ? null : BOSS_WORDS_HINT;
  }

  /** The forest rule keeps no lessons of its own: they are read off what the player has done. */
  private hintSteps(game: Game): readonly { text: string; done: boolean }[] | null {
    const forest = getForestRule(game);
    if (getArchiveRule(game) && !game.stageDef.second) return game.islet === 2 ? this.lecternSteps : this.pageSteps;
    if (!forest || game.stageDef.second) return ruleHintSteps(game.rule);
    return this.shadeSteps;
  }

  private trackShadeLessons(game: Game): void {
    const forest = getForestRule(game);
    if (!forest) return;
    if (!this.shadeSteps[0]!.done) {
      for (let i = 0; i < forest.shades.length; i++) {
        const kind = forest.shades[i]!.kind;
        if (kind === 'combo' || kind === 'dodge') this.shadeSteps[0]!.done = true;
      }
    }
    if (forest.hide.state === 'hidden') this.shadeSteps[1]!.done = true;
    if (forest.gaze.state !== 'idle' && !this.autopilot && !this.deps.save.storySeen.includes(GAZE_TIP)) {
      markStorySeen(this.deps.save, GAZE_TIP);
      this.queueNotice('The white ring goes where you were last seen: hide, then step away', 7);
    }
  }

  /** While the Moonthief searches, until the player has knocked the moon out of his horns once. */
  private bossMoonHint(game: Game): string | null {
    const boss = game.boss;
    if (!boss || boss.wild !== 'moonthief' || game.islet !== 4 || this.moonKnocked) return null;
    const moon = boss as MoonthiefBoss;
    if (moon.state === 'stunned' && moon.moon01 < 1) {
      this.moonKnocked = true;
      return null;
    }
    return moon.search.state !== 'none' ? BOSS_MOON_HINT : null;
  }

  private moonGauge(game: Game): number | null {
    const boss = game.boss;
    if (!boss || boss.wild !== 'moonthief') return null;
    const moon = boss as MoonthiefBoss;
    if (moon.state === 'stunned') return 0;
    if (moon.search.state !== 'none') return 1;
    const timers = moonthiefTimers(moon);
    if (!timers) return null;
    const S = MOONTHIEF_TUNING.search;
    const interval = moon.phase === 3 ? S.phase3Interval : S.interval;
    return Math.max(0, Math.min(1, 1 - timers.searchT / interval));
  }

  /** The stage's lessons in the first arena; those still open come back once in the second. */
  private ruleHint(game: Game, realDt: number): string | null {
    if (game.islet < 1 || game.islet > 2 || game.director.state !== 'combat') return null;
    if (game.islet !== this.ruleHintIslet) {
      this.ruleHintIslet = game.islet;
      this.ruleHintIndex = 0;
      this.ruleHintT = 0;
    }
    const steps = this.hintSteps(game);
    if (!steps) return null;
    for (;;) {
      if (this.ruleHintIndex >= steps.length) return null;
      const step = steps[this.ruleHintIndex]!;
      // A line that came up stays long enough to be read, however fast it was followed.
      const read = this.ruleHintT === 0 || this.ruleHintT >= HINT_READ_TIME;
      if ((step.done && read) || this.ruleHintT >= 12) {
        this.ruleHintIndex++;
        this.ruleHintT = 0;
        continue;
      }
      this.ruleHintT += realDt;
      return step.text;
    }
  }

  /** Until the first denied drink, when the Ember Titan starts walking to a pool to drink. */
  private bossWalkHint(game: Game): string | null {
    if (game.islet !== 4 || !game.boss || this.bossWalkHintDone) return null;
    const walking = (game.boss as { attackKind?: string | null }).attackKind === 'drinkWalk';
    return walking ? BOSS_DRINK_HINT : null;
  }

  /** While the Queen's first sentinels stand, until one of them cracks her crown or they wake. */
  private bossCrownHint(game: Game, realDt: number): string | null {
    if (game.boss?.wild !== 'frostQueen' || game.islet !== 4 || !game.boss || this.bossCrownHintDone) return null;
    const blocks = getFrostRule(game)?.blocks;
    let standing = false;
    if (blocks) {
      for (let i = 0; i < blocks.length; i++) {
        if (blocks[i]!.kind === 'sentinel') {
          standing = true;
          break;
        }
      }
    }
    if (standing) {
      if (!this.bossCrownHintSeen) {
        this.bossCrownHintSeen = true;
        this.bossCrownHintT = 0;
      }
      this.bossCrownHintT += realDt;
      if (this.bossCrownHintT >= 9) {
        this.bossCrownHintDone = true;
        return null;
      }
      return BOSS_CROWN_HINT;
    }
    if (this.bossCrownHintSeen) this.bossCrownHintDone = true;
    return null;
  }

  private tutorialHint(game: Game, realDt: number): string | null {
    if (game.mode !== 'playing' || this.tutorialActive) return null;
    if (game.director.state === 'boss' || game.islet >= 4) return null;
    if (game.rule && this.hintSteps(game)) return this.ruleHint(game, realDt);
    if (game.islet === 1 && game.director.state === 'combat') {
      const auto = this.deps.save.settings.aim !== 'mouse';
      const atk = auto ? '[J]' : '[Left Click]';
      const q = auto ? '[K]' : '[Q]';
      const e = auto ? '[L]' : '[E]';
      const swap = auto ? '[I]' : '[Tab]';
      const nag = TUNING.hintNagTime;
      const wavering = game.enemies.some((e2) => e2.wavering);
      if (wavering && !game.tutorialFlags.tamed) return 'Hold [F] near a wavering familiar to tame it';
      if (!game.tutorialFlags.reacted && this.hintShownT.react < nag) {
        this.hintShownT.react += realDt;
        return `Attack with ${atk} or cast ${q} / ${e}, then swap with ${swap} or [1] [2] [3] to react`;
      }
      if (!game.tutorialFlags.tamed && this.hintShownT.tame < nag) {
        this.hintShownT.tame += realDt;
        return 'Weaken a familiar, then hold [F] to tame it';
      }
      return null;
    }
    return null;
  }

  /** True when a nearby enemy carries a mark that swapping to a ready familiar would detonate. */
  private swapWouldReact(game: Game): boolean {
    const hero = game.activeHero();
    if (hero.down) return false;
    const reach = TUNING.swap.radius;
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0 || !e.mark || e.markT <= 0) continue;
      if (Math.hypot(e.x - hero.x, e.z - hero.z) > reach + e.radius) continue;
      for (const h of game.heroes) {
        if (h === hero || h.down || h.cooldowns.swap > 0 || h.element === e.mark) continue;
        return true;
      }
    }
    return false;
  }

  private openStartBridge(game: Game, gen: number): void {
    void this.guard(this.deps.world.openBridge(0)).then((res) => {
      if (res.ok && this.gen === gen && this.game === game) {
        this.deps.audio.play('bridge', { gain: 0.5 });
      }
    });
  }

  /** Raises the islet bloom as enemies are beaten or tamed; the clear sends the full wave. */
  private updateBloomProgress(game: Game): void {
    if (this.startGateWait && game.rule?.startGateOpen?.(game)) {
      this.startGateWait = false;
      if (!this.startAwake) {
        this.startAwake = true;
        this.deps.world.setIsletBloom(0, 1);
      }
      this.openStartBridge(game, this.gen);
    }
    if (this.stageDef.second) return;
    let target: number;
    if (game.director.state === 'combat' && game.islet >= 1 && game.islet <= 3 && this.arenaTotal > 0) {
      const removed = game.stats.defeated + game.stats.tamed.length - this.arenaRemovedBase;
      target = TUNING.bloomPerArena * Math.min(1, removed / this.arenaTotal);
    } else if (game.director.state === 'boss' && game.boss && game.boss.state !== 'purified') {
      const lost = 1 - Math.max(0, game.boss.hp) / game.boss.maxHp;
      target = (TUNING.bloomPerArena * 0.75 * Math.floor(lost * 12)) / 12;
    } else {
      return;
    }
    if (target > this.bloomSent + 1e-4) {
      this.bloomSent = target;
      this.deps.world.setIsletBloom(game.islet, target);
    }
  }

  private updateCamera(game: Game, frame: InputFrame, realDt = 1 / 60): void {
    const stage = this.deps.stage;
    const cam = TUNING.camera;
    const hero = game.activeHero();
    const y = this.deps.world.heightAt(hero.x, hero.z);
    if (game.boss && game.boss.state !== 'purified' && game.mode === 'playing') {
      const b = game.boss;
      const dx = b.x - hero.x;
      const dz = b.z - hero.z;
      const sep = Math.min(1, Math.hypot(dx, dz) / 14.7);
      // Close when trading blows, wider as the two drift apart so neither leaves the frame.
      let mid = 0.55;
      let zoom = cam.bossZoom + sep * 0.3;
      let lift = 1.6 + sep * 2.3;
      if (b.state === 'spawn') {
        // intro push-in on the stag, easing back to the fight framing; the player keeps control throughout
        const t = 1 - Math.min(1, Math.max(0, b.graceT / TUNING.boss.introTime));
        const out = t <= 0.55 ? 0 : (t - 0.55) / 0.45;
        const k = out * out * (3 - 2 * out);
        mid = 0.62 + (mid - 0.62) * k;
        zoom = cam.bossIntroZoom + (zoom - cam.bossIntroZoom) * k;
        lift = 4.2 + (lift - 4.2) * k;
      }
      const tx = hero.x + dx * mid;
      const tz = hero.z + dz * mid;
      this.camTarget.set(tx, this.deps.world.heightAt(tx, tz) + lift, tz);
      stage.follow(this.camTarget, zoom);
    } else {
      // Lead toward the cursor by distance, so the view never flips when the cursor crosses the hero.
      let lx = 0;
      let lz = 0;
      if (frame.autoAim || frame.facingCone > 0) {
        const ml = Math.hypot(frame.moveX, frame.moveZ);
        if (ml > 1e-4) {
          lx += (frame.moveX / ml) * TUNING.cameraAuto.moveLead;
          lz += (frame.moveZ / ml) * TUNING.cameraAuto.moveLead;
        }
        if (hero.targetId !== -1) {
          let tx = 0;
          let tz = 0;
          let has = false;
          if (hero.targetId >= 0) {
            const t = game.enemies.find((en) => en.id === hero.targetId);
            if (t) {
              tx = t.x;
              tz = t.z;
              has = true;
            }
          } else {
            const props = game.rule?.aimProps?.(game);
            if (props) {
              for (const p of props) {
                if (p.id === hero.targetId) {
                  tx = p.x;
                  tz = p.z;
                  has = true;
                  break;
                }
              }
            }
          }
          if (has) {
            const dx = tx - hero.x;
            const dz = tz - hero.z;
            const d = Math.hypot(dx, dz);
            if (d > 1e-4) {
              lx += (dx / d) * TUNING.cameraAuto.targetLead;
              lz += (dz / d) * TUNING.cameraAuto.targetLead;
            }
          }
        }
        const ll = Math.hypot(lx, lz);
        if (ll > TUNING.cameraAuto.maxLead) {
          lx *= TUNING.cameraAuto.maxLead / ll;
          lz *= TUNING.cameraAuto.maxLead / ll;
        }
        // Ease lead changes so a new target cannot swing the camera in one frame.
        const dt = Math.max(0, Math.min(0.1, realDt));
        lx = damp(this.camLeadX, lx, 0.14, dt);
        lz = damp(this.camLeadZ, lz, 0.14, dt);
        this.camLeadX = lx;
        this.camLeadZ = lz;
      } else if (frame !== this.blankFrame) {
        const cdx = frame.cursorX - hero.x;
        const cdz = frame.cursorZ - hero.z;
        const cd = Math.hypot(cdx, cdz);
        if (cd > 1e-3 && Number.isFinite(cd)) {
          const k = (Math.min(1, cd / cam.leadFullDist) * cam.lead) / cd;
          lx = cdx * k;
          lz = cdz * k;
        }
      }
      this.camTarget.set(hero.x + lx, y + cam.height, hero.z + lz);
      stage.follow(this.camTarget, cam.defaultZoom);
    }
  }

  private updateStoryCamera(): void {
    const isl = this.deps.world.islets[0] ?? { x: 0, z: 0, radius: 12 };
    const t = Math.min(this.storyTime, 30);
    const ang = 0.6 + t * 0.09;
    const r = Math.min(3.8, isl.radius * 0.28);
    const tx = isl.x + Math.sin(ang) * r;
    const tz = isl.z + Math.cos(ang) * r;
    this.camTarget.set(tx, this.deps.world.heightAt(tx, tz) + 1.25, tz);
    this.deps.stage.follow(this.camTarget, 1.12);
  }

  private checkEcho(game: Game): void {
    const spot = echoSpotOf(this.stageDef);
    if (!spot || !this.stageDef.story.echo || this.tutorialActive) return;
    if (this.echoShown || game.islet !== 0) return;
    const h = game.activeHero();
    if (h.down) return;
    if (Math.hypot(h.x - spot.x, h.z - spot.z) <= ECHO_HINT_RANGE) {
      this.echoShown = true;
      const lead = ECHO_LEADS[this.stageDef.id];
      this.queueNotice(`${lead}: "${this.stageDef.story.echo}"`, 5.5);
    }
  }

  private updateTitleCamera(): void {
    const t = this.titleTime;
    const isl = this.deps.world.islets[0] ?? { x: 0, z: 0, radius: 12 };
    const ang = t * TITLE_ORBIT_SPEED;
    const view = selectTitleView(window.innerWidth, window.innerHeight);
    const tx = isl.x + 0.3 + view.camX + Math.sin(ang) * 0.8;
    const tz = isl.z + 0.7 + view.camZ + Math.cos(ang) * 0.6;
    this.titleCenter.set(tx, this.deps.world.heightAt(tx, tz) + 1.05, tz);
    this.deps.stage.follow(this.titleCenter, TUNING.camera.titleZoom);
  }

  private screenPos(x: number, y: number, z: number, out: { sx: number; sy: number }): boolean {
    const { stage } = this.deps;
    const el = stage.renderer.domElement;
    const w = el.clientWidth || 1280;
    const h = el.clientHeight || 720;
    this.projVec.set(x, y, z).project(stage.camera);
    out.sx = (this.projVec.x * 0.5 + 0.5) * w;
    out.sy = (-this.projVec.y * 0.5 + 0.5) * h;
    return this.projVec.z < 1;
  }

  private sc = { sx: 0, sy: 0 };

  /** Writes the screen position; off-screen points are clamped to the edge band and the result is false. */
  private screenPosClamped(x: number, y: number, z: number, out: { sx: number; sy: number }): boolean {
    const { stage } = this.deps;
    const el = stage.renderer.domElement;
    const w = el.clientWidth || 1280;
    const h = el.clientHeight || 720;
    this.projVec.set(x, y, z).project(stage.camera);
    let nx = this.projVec.x;
    let ny = this.projVec.y;
    if (this.projVec.z <= 1 && Math.abs(nx) <= 1 && Math.abs(ny) <= 1) {
      out.sx = (nx * 0.5 + 0.5) * w;
      out.sy = (-ny * 0.5 + 0.5) * h;
      return true;
    }
    if (this.projVec.z > 1) {
      nx = -nx;
      ny = -ny;
      const l = Math.hypot(nx, ny);
      if (l < 0.01) {
        nx = 0;
        ny = -1;
      } else {
        nx = (nx / l) * 2;
        ny = (ny / l) * 2;
      }
    }
    let sx = (nx * 0.5 + 0.5) * w;
    let sy = (-ny * 0.5 + 0.5) * h;
    const minX = 48;
    const maxX = w - 48;
    const minY = 104;
    const maxY = h - 150;
    sx = Math.max(minX, Math.min(maxX, sx));
    sy = Math.max(minY, Math.min(maxY, sy));
    out.sx = sx;
    out.sy = sy;
    return false;
  }

  private resetSteps(): void {
    this.stepAccum = 0;
    this.stepX = NaN;
    this.stepZ = NaN;
    this.titanPrevState = '';
    this.titanPrevMode = '';
    this.frostSentinelCount = 0;
    this.frostCrownPrev = -1;
  }

  /** Stage mix for footsteps plus the kept stage systems that announce themselves only through state. */
  private trackStageAudio(game: Game): void {
    const mix = FOOTSTEPS[this.stageDef.id];
    if (!mix) {
      this.resetSteps();
      return;
    }
    this.trackTitanAudio(game);
    this.trackQueenAudio(game);
    if (game.mode !== 'playing') {
      this.resetSteps();
      return;
    }
    this.trackSteps(game, mix);
  }

  private trackTitanAudio(game: Game): void {
    const boss = game.boss;
    if (!boss || boss.wild !== 'emberTitan' || boss.state === 'purified' || boss.state === 'dead') {
      this.titanPrevState = '';
      this.titanPrevMode = '';
      return;
    }
    const st = titanStateOf(boss);
    const mode = st?.mode ?? '';
    if (mode === 'drink' && this.titanPrevMode !== 'drink') {
      this.deps.audio.play('steam', { x: boss.x, z: boss.z, gain: 0.75, pitch: 0.8 });
    }
    if (boss.state === 'stunned' && this.titanPrevState !== 'stunned') {
      this.deps.audio.play('denied', { x: boss.x, z: boss.z, gain: 0.85, pitch: 0.8 });
      this.bossWalkHintDone = true;
    }
    this.titanPrevState = boss.state;
    this.titanPrevMode = mode;
  }

  /** The Queen's court rising is the one event the rule does not voice itself; the rest of her sounds live in her own code. */
  private trackQueenAudio(game: Game): void {
    const boss = game.boss;
    if (!boss || boss.wild !== 'frostQueen' || boss.state === 'purified' || boss.state === 'dead') {
      this.frostSentinelCount = 0;
      this.frostCrownPrev = -1;
      return;
    }
    const blocks = getFrostRule(game)?.blocks;
    let sentinels = 0;
    let sx = 0;
    let sz = 0;
    if (blocks) {
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]!;
        if (b.kind !== 'sentinel') continue;
        if (sentinels === 0) {
          sx = b.x;
          sz = b.z;
        }
        sentinels++;
      }
    }
    if (sentinels > this.frostSentinelCount) {
      this.deps.audio.play('freeze', { x: sx, z: sz, gain: 0.62, pitch: 0.82 });
    }
    this.frostSentinelCount = sentinels;
    const crown = (boss as { crown?: number }).crown;
    if (typeof crown === 'number') {
      if (this.frostCrownPrev >= 0 && crown < this.frostCrownPrev) this.bossCrownHintDone = true;
      this.frostCrownPrev = crown;
    }
  }

  private trackSteps(game: Game, mix: StepMix): void {
    const h = game.activeHero();
    if (h.down) {
      this.resetSteps();
      return;
    }
    if (Number.isFinite(this.stepX)) {
      const moved = Math.hypot(h.x - this.stepX, h.z - this.stepZ);
      if (moved > 0 && moved < 1.2) this.stepAccum += moved;
    }
    this.stepX = h.x;
    this.stepZ = h.z;
    if (this.stepAccum >= 1.05) {
      this.stepAccum = 0;
      const wet = tideLevel(game);
      const gain = mix.gain * (1 - 0.6 * wet);
      this.deps.audio.play('footstep', { x: h.x, z: h.z, gain, pitch: mix.pitch });
      if (wet > 0.3) this.deps.audio.play('waterCast', { x: h.x, z: h.z, gain: 0.16 * wet, pitch: 1.7 });
    }
  }

  private titanThirst(game: Game): number | null {
    const boss = game.boss;
    if (!boss || boss.wild !== 'emberTitan') return null;
    const st = titanStateOf(boss);
    if (!st) return null;
    const interval = boss.phase === 3 ? TITAN_TUNING.drink.intervalPhase3 : TITAN_TUNING.drink.interval;
    const remaining = st.mode === 'idle' ? st.drinkTimer : 0;
    return Math.max(0, Math.min(1, 1 - remaining / interval));
  }

  private syncHud(game: Game): void {
    if (this.mode !== 'playing' && this.mode !== 'transition' && this.mode !== 'ending') return;
    const { world, ui } = this.deps;
    // heroes
    const maxSwap = TUNING.swap.cooldown * (game.boons.has('relayRunner') ? TUNING.boons.relayRunnerCooldownMul : 1);
    for (let i = 0; i < 3; i++) {
      const src = game.heroes[i];
      const dst = this.hudHeroes[i];
      dst.id = src.id;
      dst.name = src.name;
      dst.element = src.element;
      dst.hp = src.hp;
      dst.maxHp = src.maxHp;
      dst.active = src.active;
      dst.down = src.down;
      const pdef = PLAYABLES[src.id];
      const qMax = ABILITY_DEFS[pdef.qId].cooldown;
      const eMax = ABILITY_DEFS[pdef.eId].cooldown;
      dst.cooldowns.q = src.cooldowns.q > 0 ? Math.min(1, src.cooldowns.q / qMax) : 0;
      dst.cooldowns.e = src.cooldowns.e > 0 ? Math.min(1, src.cooldowns.e / eMax) : 0;
      dst.cooldowns.swap = src.cooldowns.swap > 0 ? Math.min(1, src.cooldowns.swap / maxSwap) : 0;
      dst.cooldownSeconds.q = Math.max(0, src.cooldowns.q);
      dst.cooldownSeconds.e = Math.max(0, src.cooldowns.e);
      dst.cooldownSeconds.swap = Math.max(0, src.cooldowns.swap);
      dst.mark = game.rule?.heroMark?.(game, src) ?? null;
      dst.rewrite = pdef.eId === 'rewrite' ? rewriteSource(game) : null;
    }
    const hero = game.activeHero();
    const charges = hero.dodgeCharges;
    this.hud.dodge =
      charges >= TUNING.dodge.charges
        ? TUNING.dodge.charges
        : charges + (hero.dodgeCd > 0 ? 1 - Math.min(1, hero.dodgeCd / dodgeRecharge(hero.speed)) : 1);
    this.hudDodgeSeconds = charges >= TUNING.dodge.charges ? 0 : Math.max(0, hero.dodgeCd);
    this.hud.dodgeSeconds = this.hudDodgeSeconds;
    this.hudDenied.q = game.denied.q;
    this.hudDenied.e = game.denied.e;
    this.hudDenied.dodge = game.denied.dodge;
    this.hudDenied.swap = game.denied.swap;
    this.hud.denied = this.hudDenied;
    this.hud.combo = game.combo;

    // arena / boss
    if (game.boss && game.boss.state !== 'purified') {
      this.hud.boss = this.hudBoss;
      this.hudBoss.name = game.boss.name;
      this.hudBoss.hp = Math.max(0, game.boss.hp);
      this.hudBoss.maxHp = game.boss.maxHp;
      this.hudBoss.phase = game.boss.phase;
      this.hudBoss.portrait = game.stageDef.boss.portrait;
      const plates = game.stageDef.boss.plates?.(game.boss);
      if (plates && game.boss.wild === 'frostQueen') {
        this.hudBoss.crown = { left: plates.left, total: plates.total };
        delete this.hudBoss.plates;
      } else {
        delete this.hudBoss.crown;
        if (plates) this.hudBoss.plates = plates;
        else delete this.hudBoss.plates;
      }
      const moon = this.moonGauge(game);
      if (moon === null) delete this.hudBoss.moon;
      else this.hudBoss.moon = moon;
      this.hudBoss.reading = readerHud(game.boss);
      const thirst = this.titanThirst(game);
      if (thirst === null) delete this.hudBoss.thirst;
      else this.hudBoss.thirst = thirst;
    } else {
      this.hud.boss = null;
    }
    if (game.director.state === 'combat' && game.islet >= 1 && game.islet <= 3) {
      this.hud.arena = this.hudArena;
      this.hudArena.index = game.islet - 1;
      this.hudArena.total = 3;
      this.hudArena.label = game.director.arenaLabel || game.stageDef.isletNames[game.islet];
      this.hudArena.enemiesLeft = game.enemies.length;
    } else {
      this.hud.arena = null;
    }
    const crystalRule = cavesRule(game);
    const inCaveFight =
      this.stageDef.crystals.kind === 'resonance' &&
      crystalRule !== null &&
      game.islet >= 1 &&
      game.islet <= 4 &&
      ((game.director.state === 'combat' && game.islet <= 3) || (game.director.state === 'boss' && game.islet === 4));
    if (inCaveFight && crystalRule) {
      let total = 0;
      let lit = 0;
      for (const c of crystalRule.crystals) {
        if (c.islet !== game.islet) continue;
        total++;
        if (c.lit > 0) lit++;
      }
      this.hudCrystals.lit = lit;
      this.hudCrystals.total = total;
      this.hudCrystals.charge = crystalRule.resonanceCharge;
      this.hudCrystals.rang = crystalRule.resonanceSeq;
      this.hud.crystals = this.hudCrystals;
    } else {
      this.hud.crystals = null;
    }

    // objective
    const curio = curioOf(game);
    const curioAvailable = !!curio && curio.kind !== null && !curio.used && curio.islet === game.islet;
    let objective = '';
    if (this.tutorialActive) {
      objective = '';
    } else if (game.director.state === 'idle') {
      if (game.islet < 4) {
        if (this.startGateWait && this.stageDef.startGateText) {
          objective = this.stageDef.startGateText;
        } else {
          const next = game.islet + 1;
          objective = `Cross the bridge to ${this.stageDef.isletNames[next]}`;
        }
      }
    } else if (game.director.state === 'combat') {
      objective = this.swapWouldReact(game)
        ? 'Swap to react!'
        : `Wave ${game.director.waveIndex + 1}/${game.director.waveTotal} · defeat or tame`;
    } else if (game.director.state === 'boss') {
      objective = this.mode === 'ending' ? '' : this.stageDef.text.bossObjective;
    } else if (game.director.state === 'cleared') {
      objective =
        curioAvailable && curio?.kind
          ? `The ${curioDisplayName(curio.kind)} glows nearby`
          : this.stageDef.text.clearing;
    }
    this.hud.objective = objective;

    // allies
    this.hudAllies.length = 0;
    const seenAllies = new Set<number>();
    for (const a of game.assists) {
      seenAllies.add(a.id);
      this.hudAllies.push({
        id: a.id,
        wild: a.wild,
        name: a.name,
        level: a.level,
        attackSeq: a.attackSeq,
        isNew: !this.deps.save.tamed.includes(a.wild),
      });
      const prevSeq = this.allyAttackSeqs.get(a.id);
      if (prevSeq === undefined) {
        this.allyAttackSeqs.set(a.id, a.attackSeq);
      } else if (a.attackSeq !== prevSeq) {
        this.allyAttackSeqs.set(a.id, a.attackSeq);
        const fx = this.deps.ui as UiSystem & { assistAttack?: (info?: { wild: WildId; id: number }) => void };
        fx.assistAttack?.({ wild: a.wild, id: a.id });
      }
    }
    for (const id of [...this.allyAttackSeqs.keys()]) {
      if (!seenAllies.has(id)) this.allyAttackSeqs.delete(id);
    }
    this.hud.kindred = game.boons.has('kindred');
    if (game.assists.length > 0) {
      const a = game.assists[game.assists.length - 1];
      this.hud.assist = this.hudAssist;
      this.hudAssist.id = a.wild;
      this.hudAssist.name = a.level > 1 ? `${a.name} · Lv ${a.level}` : a.name;
    } else {
      this.hud.assist = null;
    }

    // boons owned
    this.hudBoons.length = 0;
    for (const id of game.boonOrder) {
      const def = BOON_BY_ID[id];
      if (!def) continue;
      const pub = publicBoon(def, this.stageDef.boonTexts);
      this.hudBoons.push({ ...pub, procs: game.boonProcs[id] ?? 0 });
    }

    // tame prompt; taming wins over a curio in reach
    if (game.tameTarget && game.tameTarget.wavering && !hero.down) {
      const e = game.tameTarget;
      const vy = world.heightAt(e.x, e.z) + e.height + 0.55;
      this.screenPos(e.x, vy, e.z, this.sc);
      this.hud.tamePrompt = this.hudTame;
      this.hudTame.name = e.name;
      this.hudTame.replaces = this.friendReplaced(game);
      this.hudTame.progress = Math.min(1, Math.max(0, e.tameProgress));
      this.hudTame.screenX = this.sc.sx;
      this.hudTame.screenY = this.sc.sy;
      this.hud.curioPrompt = null;
    } else {
      this.hud.tamePrompt = null;
      if (
        !hero.down &&
        curioAvailable &&
        curio &&
        Math.hypot(hero.x - curio.x, hero.z - curio.z) <= RULE_TUNING.curio.range
      ) {
        const cy = world.heightAt(curio.x, curio.z) + 1.3;
        this.screenPos(curio.x, cy, curio.z, this.sc);
        this.hud.curioPrompt = this.hudCurio;
        this.hudCurio.name = curioDisplayName(curio.kind);
        this.hudCurio.text = curio.prompt;
        this.hudCurio.progress = Math.min(1, Math.max(0, curio.progress));
        this.hudCurio.screenX = this.sc.sx;
        this.hudCurio.screenY = this.sc.sy;
      } else {
        this.hud.curioPrompt = null;
      }
    }

    // enemy pips
    let count = 0;
    this.hud.shade = shadeOf(game.rule);
    this.hud.page = pageOf(game.rule);
    this.trackShadeLessons(game);
    const quietlyLost = heroLost(game)?.quiet === true;
    const frostBlocks = getFrostRule(game)?.blocks;
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified' || e.isBoss || e.graceT > 0) continue;
      // A bar over a foe in the dark would give it away.
      if (!e.wavering && (game.rule?.gloomAt?.(e.x, e.z) ?? 0) > UNSEEN) continue;
      let slot = this.hudEnemyPool[count];
      if (!slot) {
        slot = { screenX: 0, screenY: 0, hp: 1, mark: null, wavering: false, targeted: false };
        this.hudEnemyPool[count] = slot;
      }
      const vy = world.heightAt(e.x, e.z) + e.height + 0.35;
      const onScreen = this.screenPosClamped(e.x, vy, e.z, this.sc);
      slot.screenX = this.sc.sx;
      slot.screenY = this.sc.sy;
      // hp < 0 tells the HUD to draw an edge arrow instead of a bar
      slot.hp = onScreen ? Math.max(0, e.hp / e.maxHp) : -1;
      slot.mark = e.markT > 0 ? e.mark : null;
      slot.wavering = e.wavering;
      slot.frost = e.frost;
      if (frostBlocks && e.state === 'frozen') {
        let left = 1;
        for (let bi = 0; bi < frostBlocks.length; bi++) {
          const b = frostBlocks[bi]!;
          if (b.kind === 'enemy' && b.enemyId === e.id) {
            left = b.left;
            break;
          }
        }
        slot.frozen = left;
      } else {
        slot.frozen = undefined;
      }
      slot.targeted = hero.targetId === e.id;
      slot.lost = quietlyLost && huntsHero(game, e);
      count++;
    }
    this.hudEnemies.length = count;
    for (let i = 0; i < count; i++) this.hudEnemies[i] = this.hudEnemyPool[i];
    ui.updateHud(this.hud);

    const vig = game.vignette;
    if (Math.abs(vig - this.lastVignette) > 0.02 || (vig === 0 && this.lastVignette !== 0)) {
      this.lastVignette = vig;
      ui.damageVignette(vig);
    }
  }

  private startArenaDetection(game: Game): void {
    if (game.director.state !== 'idle' && game.director.state !== 'cleared') return;
    const hero = game.activeHero();
    if (hero.down) return;
    if (game.islet < 4) {
      for (let i = Math.max(1, game.islet + 1); i <= 3; i++) {
        const isl = game.isletCenter(i);
        const d = Math.hypot(hero.x - isl.x, hero.z - isl.z);
        if (d < isl.radius * 0.58 && this.deps.world.isBridgeOpen(i - 1)) {
          game.prepareIsletCombat(i);
          game.director.startArena(game, i);
          return;
        }
      }
      if (game.islet === 3) {
        const isl = game.isletCenter(4);
        const d = Math.hypot(hero.x - isl.x, hero.z - isl.z);
        if (d < isl.radius * 0.62 && this.deps.world.isBridgeOpen(3)) {
          game.prepareIsletCombat(4);
          game.director.startBoss(game);
        }
      }
    }
  }

  update(frame: InputFrame, dt: number, realDt: number): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this.mode === 'title') {
      this.titleTime += realDt;
      this.updateTitleCamera();
      return;
    }
    const game = this.game;
    if (!game || this.leaving) return;

    if (this.mode === 'story') {
      this.storyTime += realDt;
      this.updateStoryCamera();
      return;
    }

    if (this.mode === 'paused') {
      return;
    }

    this.pumpCurioBoons();

    if (this.mode === 'playing') {
      if (frame.pausePressed) {
        void this.openPause();
        return;
      }
      this.runRealTime += realDt;
      if (this.autopilot && this.bot) botThink(game, this.bot, frame, realDt);
      game.frame = frame;
      const scaled = dt * this.timescale;
      game.advance(scaled, realDt);
      this.trackStageAudio(game);
      this.startArenaDetection(game);
      this.drainEvents(game);
      this.updateBloomProgress(game);
      if (this.mode === 'playing') {
        this.announceChapter(game);
        this.updateCamera(game, frame, realDt);
        this.checkEcho(game);
        this.setHint(this.currentHint(game, realDt));
      }
      this.syncHud(game);
      return;
    }

    if (this.mode === 'transition') {
      // The hero stays controllable while the islet blooms and the bridge grows; only the boon overlay takes the input.
      const live = !this.boonOpen;
      if (live && frame.pausePressed) {
        void this.openPause();
        return;
      }
      if (live) this.runRealTime += realDt;
      if (live && this.autopilot && this.bot) botThink(game, this.bot, frame, realDt);
      const used = live ? frame : this.blankFrame;
      game.frame = used;
      game.advance(dt * (live ? this.timescale : 1), realDt);
      if (live) this.trackStageAudio(game);
      this.drainEvents(game);
      this.updateCamera(game, used, realDt);
      this.syncHud(game);
      this.setHint(this.currentHint(game, realDt));
      return;
    }

    if (this.mode === 'ending') {
      game.frame = this.blankFrame;
      game.advance(dt, realDt);
      // cinematic framing toward the boss
      if (this.bookT >= 0) {
        this.bookT -= realDt;
        if (this.bookT < 0) this.shutBook(game);
      }
      if (this.outcomeWon && game.boss?.wild === 'reader') {
        const b = game.boss;
        // Close enough to see him open his eyes, and high enough in the picture to stay clear of the speech card.
        this.camTarget.set(b.x, this.deps.world.heightAt(b.x, b.z) + 1.6, b.z + 1.2);
        this.deps.stage.follow(this.camTarget, 0.85);
      } else if (this.outcomeWon && game.boss) {
        const b = game.boss;
        const s =
          (this.stageDef.id === 'meadow' && !this.stageDef.second) || releasedNextStage(this.stageDef) !== null
            ? this.stairPoint(game)
            : b;
        const cx = b.x + (s.x - b.x) * 0.45;
        const cz = b.z + (s.z - b.z) * 0.45;
        this.camTarget.set(cx, this.deps.world.heightAt(b.x, b.z) + 2.4, cz);
        // The door under the roots stays where it is, however far away the Moonthief was freed.
        const far = Math.hypot(s.x - b.x, s.z - b.z) - 10;
        this.deps.stage.follow(this.camTarget, 1.5 + Math.min(0.9, Math.max(0, far) * 0.045));
      } else if (game.boss) {
        const b = game.boss;
        const h = game.activeHero();
        this.camTarget.set((b.x + h.x) * 0.5, this.deps.world.heightAt(h.x, h.z) + 1.1, (b.z + h.z) * 0.5);
        this.deps.stage.follow(this.camTarget, 1.35);
      }
      this.outcomeDelay -= realDt;
      this.syncHud(game);
      if (this.outcomeDelay <= 0 && (!this.outcomeWon || this.endingStoryDone)) {
        this.outcomeDelay = Infinity;
        void this.showSummaryFlow(this.outcomeWon);
      }
      return;
    }

    if (this.mode === 'summary') {
      // keep the frozen scene rendered; nothing to simulate
      return;
    }
  }

  /** For debug: jump directly to an islet mid-session. */
  skipTo(islet: number): void {
    this.startRun({ islet, autopilot: this.autopilot });
  }

  private registeredNextStage(): StageId | null {
    if (this.stageDef.second) {
      return STAGE_IDS.slice(STAGE_IDS.indexOf(this.stageDef.id) + 1).find((id) => secondStage(id)) ?? null;
    }
    return releasedNextStage(this.stageDef)?.id ?? null;
  }

  private hasStageChoice(): boolean {
    const { save } = this.deps;
    for (const def of stageOrder()) {
      if (def.id === 'meadow' || !isStageReleased(def.id)) continue;
      if (isStageUnlocked(save, def.id)) return true;
    }
    return false;
  }

  private titleOptions(): {
    tamed: WildId[];
    tutorialDone: boolean;
    unlockedStages?: StageId[];
    badges: { earned: number; fresh: number };
  } {
    const { save } = this.deps;
    const base = {
      tamed: save.tamed.slice(),
      tutorialDone: save.tutorialDone,
      badges: { earned: openCount(save.feats.badges), fresh: save.feats.fresh.length },
    };
    const unlockedStages: StageId[] = [];
    for (const def of stageOrder()) {
      if (def.id === 'meadow' || !isStageReleased(def.id)) continue;
      if (isStageUnlocked(save, def.id)) unlockedStages.push(def.id);
    }
    return unlockedStages.length > 0 ? { ...base, unlockedStages } : base;
  }
}

/** The stories of the second journey are told once of their own. */
function storyKey(def: StageDef, part: 'opening' | 'freed'): string {
  return `${def.second ? 'second-' : ''}${def.id}:${part}`;
}

function ruleHintSteps(rule: StageRule | null): readonly { text: string; done: boolean }[] | null {
  if (!rule || !('hintSteps' in rule)) return null;
  const fn = rule.hintSteps;
  if (typeof fn !== 'function') return null;
  return (fn as () => readonly { text: string; done: boolean }[]).call(rule);
}

function echoSpotOf(def: StageDef): { x: number; z: number } | null {
  if (!('echoSpot' in def)) return null;
  const spot = def.echoSpot;
  if (!spot || typeof spot !== 'object') return null;
  if (!('x' in spot) || !('z' in spot)) return null;
  if (typeof spot.x !== 'number' || typeof spot.z !== 'number') return null;
  return { x: spot.x, z: spot.z };
}

/** A stage rule that hides the hero offers this for the HUD. */
export interface ShadeHud {
  hud?(): HudState['shade'];
}

function givesShadeHud(rule: StageRule): rule is StageRule & Required<ShadeHud> {
  return 'hud' in rule && typeof rule.hud === 'function';
}

function shadeOf(rule: StageRule | null): HudState['shade'] {
  return rule && givesShadeHud(rule) ? rule.hud() : null;
}

/** A stage rule with a page of words offers this for the HUD. */
export interface PageHud {
  archiveHud?(): HudState['page'];
}

function givesPageHud(rule: StageRule): rule is StageRule & Required<PageHud> {
  return 'archiveHud' in rule && typeof rule.archiveHud === 'function';
}

function pageOf(rule: StageRule | null): HudState['page'] {
  return rule && givesPageHud(rule) ? rule.archiveHud() : null;
}

type CrystalRule = Pick<CavesRule, 'crystals' | 'resonanceCharge' | 'resonanceSeq'>;

function cavesRule(game: Game): CrystalRule | null {
  const rule = game.rule as Partial<CrystalRule> | null;
  return rule?.crystals ? (rule as CrystalRule) : null;
}

function curioOf(game: Game): {
  kind: string | null;
  x: number;
  z: number;
  islet: number;
  prompt: string;
  progress: number;
  used: boolean;
} | null {
  const rule = game.rule as {
    curio?: {
      kind: string | null;
      x: number;
      z: number;
      islet: number;
      prompt: string;
      progress: number;
      used: boolean;
    };
  } | null;
  return rule?.curio ?? null;
}

/** The stage's name in the middle of a sentence: "the Sunken Archive", but "Ember Hollow". */
export function stageInSentence(def: Pick<StageDef, 'id' | 'name'>): string {
  return def.id === 'ember' || def.id === 'frost' ? def.name : `the ${def.name}`;
}

export function curioDisplayName(kind: string | null): string {
  switch (kind) {
    case 'pool':
      return 'Glowing Pool';
    case 'nest':
      return 'Familiar Nest';
    case 'brazier':
      return 'Old Brazier';
    case 'spring':
      return 'Hot Spring';
    case 'fishingHole':
      return 'Fishing Hole';
    case 'woolTent':
      return 'Wool Tent';
    case 'fireflyJar':
      return 'Firefly Jar';
    case 'moonWell':
      return 'Moon Well';
    case 'overdueBook':
      return 'Overdue Book';
    case 'readingNook':
      return 'Reading Nook';
    default:
      return '';
  }
}

function arenaEnemyTotal(def: StageDef, islet: number): number {
  if (islet !== 1 && islet !== 2 && islet !== 3) return 0;
  const arena = def.arenas[islet];
  if (!arena) return 0;
  let n = 0;
  for (const w of arena.waves) for (const e of w.entries) n += e.count;
  return n;
}
