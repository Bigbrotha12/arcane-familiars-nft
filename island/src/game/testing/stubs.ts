import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import type {
  BookOptions,
  TitleAction,
  AudioSystem,
  Boon,
  ComboEntry,
  Element,
  HudState,
  Mood,
  MusicSet,
  MusicState,
  ProjectileView,
  RunSummary,
  Settings,
  SfxName,
  Stage,
  AimMode,
  StageCard,
  StagePick,
  StageId,
  StoryCard,
  SurfaceSample,
  TelegraphShape,
  TelegraphView,
  UiSystem,
  VfxName,
  VfxOptions,
  VfxSystem,
  WildId,
  WorldView,
} from '../../core/contracts.ts';
import { ISLET_NAMES } from '../tuning.ts';
import type { SaveData } from '../save.ts';
import { defaultSettings } from '../save.ts';
import { emptyFeats } from '../badges.ts';
import { DEFAULT_ISLETS } from '../entities.ts';
import type { Islet } from '../../core/contracts.ts';

const BRIDGE_RIM = 1.6;

function bridgeInfo(i: number, islets: readonly Islet[]): { ax: number; az: number; bx: number; bz: number } | null {
  const a = islets[i];
  const b = islets[i + 1];
  if (!a || !b) return null;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  const ux = dx / l;
  const uz = dz / l;
  return {
    ax: a.x + ux * (a.radius - BRIDGE_RIM),
    az: a.z + uz * (a.radius - BRIDGE_RIM),
    bx: b.x - ux * (b.radius - BRIDGE_RIM),
    bz: b.z - uz * (b.radius - BRIDGE_RIM),
  };
}

export interface StubWorld extends WorldView {
  openCount: number;
  bridgeOpen: boolean[];
  bloom: number[];
  barrier: number | null;
  igniteCount: number;
  soakCount: number;
  electrifyCount: number;
  setBridgeOpenImmediate(i: number): void;
}

interface StubBurnPatch {
  x: number;
  z: number;
  r: number;
  t: number;
  dur: number;
}
interface StubWetPatch {
  x: number;
  z: number;
  r: number;
  t: number;
  dur: number;
  charged: boolean;
  chargeT: number;
}

export function createStubWorld(opts?: { instantBridges?: boolean; layout?: readonly Islet[] }): StubWorld;
export function createStubWorld(layout: readonly Islet[]): StubWorld;
export function createStubWorld(
  optsOrLayout: { instantBridges?: boolean; layout?: readonly Islet[] } | readonly Islet[] = {}
): StubWorld {
  const opts =
    optsOrLayout && (Array.isArray(optsOrLayout) || typeof optsOrLayout !== 'object')
      ? { layout: optsOrLayout as readonly Islet[] }
      : (optsOrLayout as { instantBridges?: boolean; layout?: readonly Islet[] });
  const instant = opts.instantBridges ?? true;
  const bridgeOpen = [false, false, false, false];
  const bloom = [1, 0, 0, 0, 0];
  const islets: readonly Islet[] = opts.layout ?? DEFAULT_ISLETS;
  const burns: StubBurnPatch[] = [];
  const wets: StubWetPatch[] = [];
  let steamCd = 0;
  const pointOnBridge = (x: number, z: number, i: number): boolean => {
    const b = bridgeInfo(i, islets);
    if (!b) return false;
    const dx = b.bx - b.ax;
    const dz = b.bz - b.az;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const t = (x - b.ax) * ux + (z - b.az) * uz;
    const lat = Math.abs((x - b.ax) * -uz + (z - b.az) * ux);
    return t >= 0 && t <= len && lat <= 1.9;
  };
  const walkableAt = (x: number, z: number): boolean => {
    for (let i = 0; i < islets.length; i++) {
      const isl = islets[i];
      if (Math.hypot(x - isl.x, z - isl.z) <= isl.radius - 0.15) return true;
    }
    for (let i = 0; i < 4; i++) {
      if (bridgeOpen[i] && pointOnBridge(x, z, i)) return true;
    }
    return false;
  };
  const api: StubWorld = {
    stage: 'meadow',
    root: new Group(),
    dispose(): void {},
    setLights(): void {},
    islets,
    openCount: 0,
    bridgeOpen,
    bloom,
    barrier: null,
    igniteCount: 0,
    soakCount: 0,
    electrifyCount: 0,
    heightAt(_x: number, _z: number): number {
      return 0;
    },
    isWalkable(x: number, z: number): boolean {
      return walkableAt(x, z);
    },
    resolveMove(from: Vector3, to: Vector3, _radius: number): Vector3 {
      if (walkableAt(to.x, to.z)) return to;
      if (walkableAt(to.x, from.z)) {
        to.z = from.z;
        return to;
      }
      if (walkableAt(from.x, to.z)) {
        to.x = from.x;
        return to;
      }
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      for (const f of [0.6, 0.3, 0.1]) {
        if (walkableAt(from.x + dx * f, from.z + dz * f)) {
          to.x = from.x + dx * f;
          to.z = from.z + dz * f;
          return to;
        }
      }
      to.x = from.x;
      to.z = from.z;
      return to;
    },
    openBridge(i: number): Promise<void> {
      api.openCount++;
      if (instant) {
        if (i >= 0 && i < 4) bridgeOpen[i] = true;
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        setTimeout(() => {
          if (i >= 0 && i < 4) bridgeOpen[i] = true;
          resolve();
        }, 10);
      });
    },
    isBridgeOpen(i: number): boolean {
      return !!bridgeOpen[i];
    },
    setBarrier(islet: number | null): void {
      api.barrier = islet;
    },
    reset(): void {
      for (let i = 0; i < 4; i++) bridgeOpen[i] = false;
      api.barrier = null;
      api.igniteCount = 0;
      api.soakCount = 0;
      api.electrifyCount = 0;
      burns.length = 0;
      wets.length = 0;
      steamCd = 0;
      for (let i = 0; i < 5; i++) bloom[i] = i === 0 ? 1 : 0;
    },
    ignite(x: number, z: number, r: number): void {
      api.igniteCount++;
      for (const w of wets) {
        if (Math.hypot(x - w.x, z - w.z) <= w.r * 0.7 + r * 0.2) {
          w.charged = false;
          w.chargeT = 0;
          api.onSteam?.(w.x, w.z);
          return;
        }
      }
      if (burns.length > 120) burns.shift();
      burns.push({ x, z, r, t: 0, dur: 5 });
    },
    soak(x: number, z: number, r: number): void {
      api.soakCount++;
      for (let i = burns.length - 1; i >= 0; i--) {
        const b = burns[i];
        if (Math.hypot(x - b.x, z - b.z) <= r + b.r * 0.3) {
          burns.splice(i, 1);
        }
      }
      for (const w of wets) {
        if (Math.hypot(x - w.x, z - w.z) <= r && w.charged) {
          // fresh water dilutes existing charge
          w.charged = false;
          w.chargeT = 0;
        }
      }
      if (wets.length > 80) wets.shift();
      wets.push({ x, z, r, t: 0, dur: 20, charged: false, chargeT: 0 });
    },
    electrify(x: number, z: number, r: number): boolean {
      api.electrifyCount++;
      let any = false;
      for (const w of wets) {
        if (Math.hypot(x - w.x, z - w.z) <= r + w.r) {
          w.charged = true;
          w.chargeT = 7;
          any = true;
        }
      }
      return any;
    },
    sampleSurface(x: number, z: number): SurfaceSample {
      let burning = 0;
      let wet = 0;
      let charged = 0;
      let underWet = false;
      for (const w of wets) {
        if (Math.hypot(x - w.x, z - w.z) <= w.r) {
          wet = Math.max(wet, 0.8);
          underWet = true;
          if (w.charged && w.chargeT > 0) charged = 1;
        }
      }
      if (!underWet) {
        for (const b of burns) {
          if (Math.hypot(x - b.x, z - b.z) <= b.r) {
            burning = Math.max(burning, Math.max(0, 1 - b.t / b.dur));
          }
        }
      }
      return { burning, wet, charged };
    },
    onSteam: null,
    setGrassPushers(_list): void {},
    setIsletBloom(islet: number, amount: number): void {
      if (islet >= 0 && islet < 5) bloom[islet] = amount;
    },
    update(dt: number, _focus: Vector3): void {
      steamCd = Math.max(0, steamCd - dt);
      for (let i = burns.length - 1; i >= 0; i--) {
        const b = burns[i];
        b.t += dt;
        if (b.t >= b.dur) burns.splice(i, 1);
      }
      for (let i = wets.length - 1; i >= 0; i--) {
        const w = wets[i];
        w.t += dt;
        if (w.chargeT > 0) {
          w.chargeT -= dt;
          if (w.chargeT <= 0) w.charged = false;
        }
        if (w.t >= w.dur) wets.splice(i, 1);
      }
      if (steamCd <= 0) {
        outer: for (let i = burns.length - 1; i >= 0; i--) {
          const b = burns[i];
          for (let j = wets.length - 1; j >= 0; j--) {
            const w = wets[j];
            if (Math.hypot(b.x - w.x, b.z - w.z) <= b.r + w.r * 0.6) {
              api.onSteam?.(w.x, w.z);
              burns.splice(i, 1);
              steamCd = 0.35;
              break outer;
            }
          }
        }
      }
    },
    setBridgeOpenImmediate(i: number): void {
      if (i >= 0 && i < 4) bridgeOpen[i] = true;
    },
  };
  return api;
}

export interface VfxStats {
  bursts: number;
  projectiles: number;
  telegraphs: number;
  beams: number;
  numbers: number;
  lastBurst: VfxName | null;
  lastNumber: string | null;
  lastNumberStyle: string | null;
  lastNumberY: number;
  numberTexts: string[];
  destroyedProjectiles: number;
  destroyedTelegraphs: number;
  activeTelegraphs: number;
  telegraphHostile: boolean[];
  beamWidths: (number | undefined)[];
  beamCalls: { from: () => Vector3; to: () => Vector3; color: number; seconds: number; width?: number }[];
  burstNames: Map<string, number>;
}

export interface StubVfx extends VfxSystem {
  stats: VfxStats;
}

export function createStubVfx(): StubVfx {
  const stats: VfxStats = {
    bursts: 0,
    projectiles: 0,
    telegraphs: 0,
    beams: 0,
    numbers: 0,
    lastBurst: null,
    lastNumber: null,
    lastNumberStyle: null,
    lastNumberY: 0,
    numberTexts: [],
    destroyedProjectiles: 0,
    destroyedTelegraphs: 0,
    activeTelegraphs: 0,
    telegraphHostile: [],
    beamWidths: [],
    beamCalls: [],
    burstNames: new Map(),
  };
  return {
    root: new Group(),
    stats,
    burst(name: VfxName, _pos: Vector3, _options?: VfxOptions): void {
      stats.bursts++;
      stats.lastBurst = name;
      stats.burstNames.set(name, (stats.burstNames.get(name) ?? 0) + 1);
    },
    projectile(_element: Element, _radius: number): ProjectileView {
      stats.projectiles++;
      return {
        setPosition(_x: number, _y: number, _z: number): void {},
        destroy(_burst: boolean): void {
          stats.destroyedProjectiles++;
        },
      };
    },
    telegraph(shape: TelegraphShape, hostile: boolean, color?: number): TelegraphView {
      stats.telegraphs++;
      stats.activeTelegraphs++;
      stats.telegraphHostile.push(hostile);
      void shape;
      void color;
      let destroyed = false;
      return {
        setProgress(_t: number): void {},
        destroy(): void {
          if (destroyed) return;
          destroyed = true;
          stats.destroyedTelegraphs++;
          stats.activeTelegraphs--;
        },
      };
    },
    beam(from: () => Vector3, to: () => Vector3, color: number, seconds: number, width?: number): void {
      stats.beams++;
      stats.beamWidths.push(width);
      stats.beamCalls.push({ from, to, color, seconds, width });
    },
    damageNumber(position: Vector3, text: string, style: string): void {
      stats.numbers++;
      stats.numberTexts.push(text);
      stats.lastNumber = text;
      stats.lastNumberStyle = style;
      stats.lastNumberY = position.y;
    },
    update(_dt: number, _camera: PerspectiveCamera): void {},
  };
}

export interface StubAudio extends AudioSystem {
  played: { name: SfxName; gain: number }[];
  loops: Set<string>;
  music: MusicState;
  musicSet: MusicSet;
  volumes: { music: number; sfx: number };
  muted: boolean;
  count(name: SfxName): number;
}

export function createStubAudio(): StubAudio {
  const played: { name: SfxName; gain: number }[] = [];
  const loops = new Set<string>();
  return {
    played,
    loops,
    music: 'none',
    musicSet: 'meadow',
    volumes: { music: 0.7, sfx: 0.85 },
    muted: false,
    async unlock(): Promise<void> {},
    play(name: SfxName, options?: { x?: number; z?: number; gain?: number; pitch?: number }): void {
      played.push({ name, gain: options?.gain ?? 1 });
    },
    stop(name: SfxName): void {
      loops.delete(name);
    },
    setMusic(state: MusicState): void {
      this.music = state;
    },
    setMusicSet(set: MusicSet): Promise<void> {
      this.musicSet = set;
      return Promise.resolve();
    },
    setListener(_x: number, _z: number): void {},
    setVolumes(volumes: { music: number; sfx: number }): void {
      this.volumes = { ...volumes };
    },
    setMuted(muted: boolean): void {
      this.muted = muted;
    },
    update(_dt: number): void {},
    count(name: SfxName): number {
      let c = 0;
      for (const p of played) if (p.name === name) c++;
      return c;
    },
  };
}

export interface StubStage extends Stage {
  followCalls: { x: number; y: number; z: number; zoom: number }[];
  hitStops: number[];
  shakes: number[];
  kicks: { dirX: number; dirZ: number; strength: number }[];
  punches: number[];
  mood: string;
  dom: { clientWidth: number; clientHeight: number };
}

export function createStubStage(): StubStage {
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 300);
  camera.position.set(0, 18.5, 15.5);
  scene.add(camera);
  const followCalls: { x: number; y: number; z: number; zoom: number }[] = [];
  const hitStops: number[] = [];
  const shakes: number[] = [];
  const kicks: { dirX: number; dirZ: number; strength: number }[] = [];
  const punches: number[] = [];
  const dom = { clientWidth: 1280, clientHeight: 720 };
  const stub: StubStage = {
    renderer: {
      domElement: dom,
      outputColorSpace: '',
    } as unknown as WebGLRenderer,
    scene,
    camera,
    followCalls,
    hitStops,
    shakes,
    kicks,
    punches,
    mood: 'title',
    dom,
    follow(target: Vector3, zoom: number): void {
      followCalls.push({ x: target.x, y: target.y, z: target.z, zoom });
    },
    snap(): void {},
    shake(strength: number): void {
      shakes.push(strength);
    },
    kick(dirX: number, dirZ: number, strength: number): void {
      kicks.push({ dirX, dirZ, strength });
    },
    hitStop(ms: number, _scale?: number): void {
      hitStops.push(ms);
    },
    punchZoom(amount: number): void {
      punches.push(amount);
    },
    setMood(mood: Mood): void {
      stub.mood = mood;
    },
    cursorToGround(ndcX: number, ndcY: number, y: number, out: Vector3): Vector3 {
      out.set(ndcX * 8, y, -ndcY * 8 - 4);
      return out;
    },
    begin(realDt: number): number {
      return realDt;
    },
    render(): void {},
  };
  return stub;
}

export interface StubUi extends UiSystem {
  books: BookOptions[];
  badgeNotes: string[];
  assistAttack(): void;
  banners: { title: string; subtitle: string; tone: string }[];
  hints: (string | null)[];
  summaries: RunSummary[];
  boonsShown: Boon[][];
  pauseShown: Settings[];
  vignettes: number[];
  hudVisible: boolean;
  lastHud: HudState | null;
  titleCalls: number;
  titleOptions: Parameters<UiSystem['showTitle']>[0][];
  tutorialViews: (import('../../core/contracts.ts').TutorialView | null)[];
  lastTutorial: import('../../core/contracts.ts').TutorialView | null;
  aimMode: AimMode;
  fixedStick: boolean;
  aimModes: AimMode[];
  gateCalls: number;
  friendChoices: WildId[][];
  friendPick: ((wilds: WildId[]) => string) | null;
  teamSelectCalls: number;
  teamSelectOptions: Parameters<UiSystem['showTeamSelect']>[0][];
  teamSelectResult: import('../../core/contracts.ts').PlayableId[] | null;
  teamSelectResolve: ((team: import('../../core/contracts.ts').PlayableId[] | null) => void) | null;
  pauseTeams: import('../../core/contracts.ts').PlayableId[][];
  assistAttacks: number;
  gateResolve: (() => void) | null;
  summaryResult: 'retry' | 'title' | 'next' | 'pending';
  titleResolve: ((r?: 'play' | 'tutorial') => void) | null;
  summaryResolve: ((v: 'retry' | 'title' | 'next') => void) | null;
  pauseQueue: { action: 'resume' | 'restart' | 'title'; settings: Settings }[];
  boonPick: ((choices: Boon[]) => string) | null;
  storyCards: StoryCard[];
  fadeCalls: boolean[];
  mapCalls: { stages: StageCard[]; current: StageId; second?: { stages: StageCard[]; shown: boolean } }[];
  mapResult: StagePick | null | undefined;
  pauseCombos: (ComboEntry[] | undefined)[];
}

export function createStubUi(): StubUi {
  const ui: StubUi = {
    onSettingsChanged: null,
    books: [],
    badgeNotes: [],
    banners: [],
    hints: [],
    summaries: [],
    boonsShown: [],
    pauseShown: [],
    vignettes: [],
    hudVisible: false,
    lastHud: null,
    titleCalls: 0,
    titleOptions: [],
    tutorialViews: [],
    lastTutorial: null,
    aimMode: 'auto',
    fixedStick: false,
    aimModes: [],
    gateCalls: 0,
    friendChoices: [],
    friendPick: null,
    teamSelectCalls: 0,
    teamSelectOptions: [],
    teamSelectResult: null,
    teamSelectResolve: null,
    pauseTeams: [],
    assistAttacks: 0,
    gateResolve: null,
    summaryResult: 'pending',
    titleResolve: null,
    summaryResolve: null,
    pauseQueue: [],
    boonPick: null,
    storyCards: [],
    fadeCalls: [],
    mapCalls: [],
    mapResult: undefined,
    pauseCombos: [],
    onTutorialSkip: null,
    showGate(): Promise<void> {
      ui.gateCalls++;
      return new Promise<void>((resolve) => {
        ui.gateResolve = resolve;
      });
    },
    showBook(options): Promise<void> {
      ui.books.push(options);
      return Promise.resolve();
    },
    badgeEarned(id: string): void {
      ui.badgeNotes.push(id);
    },
    showTitle(options): Promise<TitleAction> {
      ui.titleCalls++;
      ui.titleOptions.push(options);
      return new Promise<TitleAction>((resolve) => {
        ui.titleResolve = (r) => resolve(r ?? 'play');
      });
    },
    tutorial(view): void {
      ui.tutorialViews.push(view);
      ui.lastTutorial = view;
    },
    showTeamSelect(options): Promise<import('../../core/contracts.ts').PlayableId[] | null> {
      ui.teamSelectCalls++;
      ui.teamSelectOptions.push(options);
      return new Promise((resolve) => {
        ui.teamSelectResolve = (team) => resolve(team);
      });
    },
    setFixedStick(fixed: boolean) {
      this.fixedStick = fixed;
    },
    setAimMode(mode): void {
      ui.aimMode = mode;
      ui.aimModes.push(mode);
    },
    showHud(visible: boolean): void {
      ui.hudVisible = visible;
    },
    updateHud(state: HudState): void {
      ui.lastHud = state;
    },
    chooseBoon(choices: Boon[]): Promise<string> {
      ui.boonsShown.push(choices);
      const pick = ui.boonPick ? ui.boonPick(choices) : (choices[0]?.id ?? '');
      return Promise.resolve(pick);
    },
    chooseFriend(wilds: WildId[]): Promise<string> {
      ui.friendChoices.push(wilds);
      return Promise.resolve(ui.friendPick ? ui.friendPick(wilds) : '');
    },
    banner(title: string, subtitle: string, tone: 'arena' | 'clear' | 'victory' | 'boss' | 'tame'): void {
      ui.banners.push({ title, subtitle, tone });
    },
    hint(text: string | null): void {
      ui.hints.push(text);
    },
    showSummary(summary: RunSummary): Promise<'retry' | 'title' | 'next'> {
      ui.summaries.push(summary);
      return new Promise<'retry' | 'title' | 'next'>((resolve) => {
        ui.summaryResolve = resolve;
      });
    },
    fade(covered: boolean): Promise<void> {
      ui.fadeCalls.push(covered);
      return Promise.resolve();
    },
    showStory(card: StoryCard): Promise<void> {
      ui.storyCards.push(card);
      return Promise.resolve();
    },
    showStageMap(stages, current, second): Promise<StagePick | null> {
      ui.mapCalls.push({
        stages: stages.map((c) => ({ ...c, found: c.found.slice(), wilds: c.wilds.slice() })),
        current,
        second,
      });
      return Promise.resolve(ui.mapResult === undefined ? current : ui.mapResult);
    },
    showPause(
      settings: Settings,
      team: import('../../core/contracts.ts').PlayableId[],
      _boons: Boon[] = [],
      combos?: ComboEntry[]
    ): Promise<{ action: 'resume' | 'restart' | 'title'; settings: Settings }> {
      ui.pauseShown.push(settings);
      ui.pauseTeams.push([...team]);
      ui.pauseCombos.push(combos);
      const next = ui.pauseQueue.shift();
      return Promise.resolve(next ?? { action: 'resume', settings });
    },
    damageVignette(strength: number): void {
      ui.vignettes.push(strength);
    },
    assistAttack(): void {
      ui.assistAttacks++;
    },
  };
  return ui;
}

export function createFreshSave(): SaveData {
  return {
    tamed: [],
    team: ['cinderKit', 'cometPup', 'rippleDrake'],
    bestSeconds: null,
    tutorialDone: false,
    settings: defaultSettings(),
    stages: {},
    second: {},
    combos: [],
    storySeen: [],
    lastStage: 'meadow',
    bonds: {},
    feats: emptyFeats(),
    card: null,
  };
}

export { ISLET_NAMES };
export type { WildId };
