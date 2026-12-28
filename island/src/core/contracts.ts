import type { Color, Group, Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { SaveData } from '../game/save.ts';
import type { CardChoice } from '../game/team-card.ts';

export type Element = 'fire' | 'water' | 'light' | 'wind' | 'earth';
export const ELEMENT_COLOR: Record<Element, number> = {
  fire: 0xf97316,
  water: 0x3b9cf6,
  light: 0xffd15c,
  wind: 0x22d3ee,
  earth: 0x10b981,
};

export type HeroId = 'cinderKit' | 'cometPup' | 'rippleDrake';
export type StageId = 'meadow' | 'caves' | 'ember' | 'frost' | 'forest' | 'archive';
export type WildId =
  | 'fernhop'
  | 'zephyrPip'
  | 'honeyguard'
  | 'driftshell'
  | 'geodig'
  | 'pingwing'
  | 'foxfire'
  | 'basaltusk'
  | 'kettletoad'
  | 'glinthare'
  | 'hushowl'
  | 'mammoss'
  | 'duskpaw'
  | 'lunadust'
  | 'briarfang'
  | 'quillcoil'
  | 'glyphstone'
  | 'foldwing';
export type BossId = 'meadowGuardian' | 'caveWarden' | 'emberTitan' | 'frostQueen' | 'moonthief' | 'reader';
/** Anyone who can be on the team: the starters, plus wild familiars once tamed. */
export type PlayableId = HeroId | WildId;
export type CreatureId = PlayableId | BossId;

export type AnimName =
  | 'attack1'
  | 'attack2'
  | 'attack3' // quick melee swipes, impact at 40% of duration
  | 'cast' // rear up / inhale, release at 45%
  | 'leap' // crouch, airborne tuck, land; the game moves root.y itself
  | 'dodge' // full-body tuck roll or quick side dash
  | 'windup' // anticipation pose, HELD until another anim plays
  | 'charge' // head down gallop, loops until stopAnim
  | 'hurt'
  | 'stun' // stun loops until stopAnim
  | 'happy' // joyful hop + spin, used for taming and victory
  | 'faint'
  | 'sleep' // held curl-up nap pose until another anim plays or stopAnim
  | 'sit'; // held sitting pose until another anim plays or stopAnim

/** Ground plane is XZ, Y up, creatures face +Z at rotation.y = 0. 1 unit = 1 metre-ish; Cinder Kit is ~1.5 tall. */
export interface CreatureView {
  readonly id: CreatureId;
  readonly root: Group;
  readonly height: number;
  readonly radius: number;
  /** World position projectiles and breath leave from. */
  muzzle(out: Vector3): Vector3;
  /** 0 = idle, 1 = full run. turn is signed yaw rate in rad/s, used for body lean. */
  setLocomotion(speed01: number, turn: number): void;
  /** Head look offset relative to the body (radians): yaw positive turns left, pitch positive looks up. Eased and clamped, weight 0 = off. */
  setLook(yaw: number, pitch: number, weight: number): void;
  play(anim: AnimName, durationSec: number): void;
  stopAnim(): void;
  flash(color: number, seconds: number): void;
  /** Sickly violet corruption tint on wild familiars, 0..1. Taming fades it to 0. */
  setBlight(amount: number): void;
  /** 0 = solid, 1 = fully dissolved into motes. */
  setDissolve(amount: number): void;
  setOutline(color: number | null): void;
  /** 0 = lit, 1 = only the eyes show. */
  setGloom?(amount: number): void;
  update(dt: number): void;
  dispose(): void;
}

export interface Islet {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface SurfaceSample {
  burning: number;
  wet: number;
  charged: number;
}

/** A pool of light in a dark stage. */
export interface WorldLight {
  x: number;
  z: number;
  radius: number;
  /** 0..1 */
  intensity: number;
}

/** A square picture of the ground, `data` row by row from the lowest x and z: 0 = green, 255 = blighted. */
export interface BlightView {
  /** The middle of the square. */
  readonly x: number;
  readonly z: number;
  /** Its side length in metres. */
  readonly span: number;
  readonly data: Uint8Array;
}

export interface WorldView {
  readonly stage: StageId;
  readonly root: Object3D;
  /** Frees every GPU resource the world owns; it is unusable afterwards. */
  dispose(): void;
  /** Up to 8 pools of light besides the one around the focus. Does nothing in stages that are lit. */
  setLights(lights: readonly WorldLight[]): void;
  /** Always five: 0 = start, 1..3 = arenas, 4 = boss. */
  readonly islets: readonly Islet[];
  heightAt(x: number, z: number): number;
  isWalkable(x: number, z: number): boolean;
  /** Slides `to` along edges and solid props so a circle of `radius` stays on walkable ground. Writes x and z of `to`. */
  resolveMove(from: Vector3, to: Vector3, radius: number): Vector3;
  /** Grows the light bridge from islet i to i + 1; walkable once finished. Resolves when done. */
  openBridge(i: number): Promise<void>;
  isBridgeOpen(i: number): boolean;
  /** Seals an islet with a shimmering ring while a fight is on. */
  setBarrier(islet: number | null): void;
  reset(): void;

  ignite(x: number, z: number, radius: number): void;
  /** Puts out fire and leaves a puddle. */
  soak(x: number, z: number, radius: number): void;
  /** Charges any puddle touching the circle; returns true if water was there. */
  electrify(x: number, z: number, radius: number): boolean;
  sampleSurface(x: number, z: number): SurfaceSample;
  /** Steam happens where fire meets water. */
  onSteam: ((x: number, z: number) => void) | null;

  /** Bends grass around moving bodies. Up to 12 (x, z, radius) entries. */
  setGrassPushers(list: readonly { x: number; z: number; r: number }[]): void;
  /** 0 = blighted grey violet, 1 = lush. Eased by the world itself. */
  setIsletBloom(islet: number, amount: number): void;
  /** Wind across the stage for snow, flags and plants: a unit direction, strength 0..1. Only stages with weather have it. */
  setWind?(dirX: number, dirZ: number, strength: number): void;
  /** 0 = no moon in the sky, 1 = full moon and silver light. Only the forest has it. */
  setMoon?(amount: number): void;
  /** Water over an islet's floor: 0 = dry, 1 = ankle-deep. Only the archive has it. */
  setTide?(islet: number, level: number): void;
  /** The sun reaches the bottom of the sea, at the end of the journey. Only the archive has it. */
  setDawn?(amount: number): void;
  /** Blight on the move over one islet, called again whenever it changed; null lets it fade away. Only the meadow has it. */
  setBlight?(field: BlightView | null): void;
  /** 0 = day, 1 = moonlit night in the meadow, no light of its own in the caves, raised stones in the hollow,
   * camp fires on the peak, no moon over the forest, red ink in the sea around the archive. */
  setNight?(amount: number): void;
  update(dt: number, focus: Vector3): void;
}

export type VfxName =
  | 'slash' // crescent arc in front of the attacker
  | 'hit'
  | 'critHit' // spiky star burst with sparks
  | 'dust'
  | 'dashTrail'
  | 'landing'
  | 'fireBurst'
  | 'waterBurst'
  | 'lightBurst'
  | 'windBurst'
  | 'earthBurst'
  | 'steam'
  | 'prism'
  | 'solarFlare' // elemental reactions, big
  | 'heal'
  | 'tameHearts'
  | 'tameBurst'
  | 'purify'
  | 'swapIn'
  | 'petals'
  | 'firestorm' // a turning column of flame
  | 'maelstrom' // a whirlpool with spray at its rim
  | 'aurora' // curtains of light rise and wave
  | 'magmaBurst' // the ground cracks open and throws embers
  | 'crystalBloom' // a flower of crystals snaps open
  | 'blightBurn' // blight goes up in light and petals
  | 'bloomPetals' // a low, open ring of petals that leaves the fight in view
  | 'levelUp'
  | 'summon'
  | 'crystalLight' // a resonance crystal wakes
  | 'crystalEcho' // a lit crystal draws breath before its echo
  | 'resonance' // all four answer, ring across the islet
  | 'rockfall' // stalactite crash, stone chips and dust
  | 'freeze' // frost closes around a body, ice crystals snap outwards
  | 'iceShatter' // a block bursts into chunks and glitter
  | 'glassBurst' // hardened lava bursts, splinters skim out to its reach
  | 'glassShard' // splinters fly along `dir` over `radius` metres and strike the position
  | 'snowPuff' // soft powder kicked up by slides, dives and landings
  | 'shadeBurst' // a shade bursts into moths and leaves
  | 'briarBurst' // thorny vines shoot out of the ground
  | 'moonDust' // silver dust drifting down over a circle
  | 'inkSplash' // a glossy splash of ink
  | 'pageBurst' // loose pages whirl up
  | 'chargeMotes' // a few motes drawn into a charging familiar
  | 'chargeReady'; // the charge is full, a short star

export interface VfxOptions {
  dir?: number;
  radius?: number;
  color?: number;
  scale?: number;
  duration?: number;
}

export interface ProjectileView {
  setPosition(x: number, y: number, z: number): void;
  destroy(burst: boolean): void;
}
export interface TelegraphView {
  setProgress(t: number): void;
  destroy(): void;
}
export type TelegraphShape =
  | { kind: 'circle'; x: number; z: number; radius: number }
  | { kind: 'ring'; x: number; z: number; inner: number; outer: number }
  | { kind: 'line'; x: number; z: number; dir: number; length: number; width: number }
  | { kind: 'cone'; x: number; z: number; dir: number; radius: number; angle: number };

export interface VfxSystem {
  readonly root: Object3D;
  burst(name: VfxName, position: Vector3, options?: VfxOptions): void;
  projectile(element: Element, radius: number): ProjectileView;
  /** Ground decal that fills up as progress goes 0 -> 1. hostile = red-magenta, friendly = element colour. */
  telegraph(shape: TelegraphShape, hostile: boolean, color?: number): TelegraphView;
  /** Glow line between two moving points (taming tether, prism chains). */
  beam(from: () => Vector3, to: () => Vector3, color: number, seconds: number, width?: number): void;
  damageNumber(
    position: Vector3,
    text: string,
    style: 'normal' | 'crit' | 'strong' | 'soft' | 'reaction' | 'heal' | 'hurt' | 'ambush'
  ): void;
  update(dt: number, camera: PerspectiveCamera): void;
}

export type Mood =
  | 'title'
  | 'meadow'
  | 'meadowNight'
  | 'meadowNightBoss'
  | 'boss'
  | 'victory'
  | 'caves'
  | 'cavesBoss'
  | 'cavesDark'
  | 'cavesDarkBoss'
  | 'ember'
  | 'emberBoss'
  | 'emberTide'
  | 'emberTideBoss'
  | 'frost'
  | 'frostBoss'
  | 'frostNight'
  | 'frostNightBoss'
  | 'forest'
  | 'forestBoss'
  | 'forestNight'
  | 'forestNightBoss'
  | 'archive'
  | 'archiveBoss'
  | 'archiveNight'
  | 'archiveNightBoss';

export interface Stage {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** Camera follows this point with damping; zoom 1 = default, >1 further. */
  follow(target: Vector3, zoom: number): void;
  snap(): void;
  shake(strength: number): void;
  /** Short directional camera shove along a ground direction, springing back within ~0.2 s. strength 0..1. */
  kick(dirX: number, dirZ: number, strength: number): void;
  /** Scales game dt for a moment. Real time in ms. */
  hitStop(ms: number, scale?: number): void;
  punchZoom(amount: number): void;
  setMood(mood: Mood): void;
  /** Screen-space cursor to ground plane at height y. */
  cursorToGround(ndcX: number, ndcY: number, y: number, out: Vector3): Vector3;
  /** Applies hit stop, moves the camera; returns the scaled dt for the game. */
  begin(realDt: number): number;
  render(): void;
}

export type SfxName =
  | 'uiHover'
  | 'uiClick'
  | 'uiPick'
  | 'swing1'
  | 'swing2'
  | 'swing3'
  | 'hit'
  | 'critHit'
  | 'hurt'
  | 'dodge'
  | 'swap'
  | 'fireCast'
  | 'fireBurst'
  | 'waterCast'
  | 'waterBurst'
  | 'lightCast'
  | 'lightBurst'
  | 'windCast'
  | 'earthSlam'
  | 'steam'
  | 'prism'
  | 'solarFlare'
  | 'heal'
  | 'warn'
  | 'tameLoop'
  | 'tameSuccess'
  | 'enemyFaint'
  | 'heroFaint'
  | 'bridge'
  | 'barrier'
  | 'arenaClear'
  | 'bossRoar'
  | 'bossCharge'
  | 'bossPhase'
  | 'victory'
  | 'defeat'
  | 'footstep'
  | 'hitHeavy' // finisher and heavy blow, deep thump
  | 'abilityReady'
  | 'denied' // cooldown finished; pressed too early
  | 'tutorialStep' // step completed
  | 'gale'
  | 'bloom' // wind and earth reactions
  | 'crystalChime'
  | 'resonance'
  | 'rockfall'
  | 'lavaHarden' // lava turns to glass
  | 'glassShatter'
  | 'lavaSurge' // a channel floods
  | 'kettleWhistle'
  | 'freeze' // crackle that closes with a glassy tick
  | 'iceCrack' // light hit on a block
  | 'iceLaunch' // stone on ice, starting to slide
  | 'iceShatter'
  | 'sweep' // three or more bowled over
  | 'windSigh' // the Queen's breath, long and soft
  | 'owlDive'
  | 'snowRoll'
  | 'shadeOpen' // a hush, leaves folding over
  | 'hide' // stepping into the dark
  | 'eyesOpen' // the ambush is at full strength
  | 'ambush' // the strike out of the dark
  | 'gaze' // the pale light fixes on a spot
  | 'briar' // vines burst from the ground
  | 'howl'
  | 'moonFall' // the moon is knocked out of the horns
  | 'wordWrite' // a word on the page; three variants rising in pitch
  | 'spellCast'
  | 'wordWipe'
  | 'strikeOut' // one of the Reader's words is crossed out
  | 'wordRead' // the Reader's sleepy murmur
  | 'tideBell'
  | 'tideRise'
  | 'paperFold'
  | 'tabletStamp'
  | 'guardianAnswer'
  | 'chargeUp' // rises while an attack charges
  | 'chargeReady'
  | 'firestorm' // the five named wind and earth combos
  | 'maelstrom'
  | 'aurora'
  | 'magmaBurst'
  | 'crystalBloom'
  | 'blightBurn' // a combo clears blighted ground
  | 'lightsOut' // the Warden puts the crystals out
  | 'lavaTide' // the lava is about to rise
  | 'whiteout' // a blizzard is about to break
  | 'shadowHunt' // a shadow rises to hunt the hero
  | 'redPen'; // the red pen strikes a line through the hall
export type MusicState = 'title' | 'explore' | 'battle' | 'boss' | 'victory' | 'defeat' | 'ending' | 'none';

/** Explore, battle and boss tracks plus ambience of one stage. */
export type MusicSet = StageId;

export interface AudioSystem {
  /** Call from a user gesture. */
  unlock(): Promise<void>;
  /** `variant` picks one file of the sound instead of a random one. */
  play(name: SfxName, options?: { x?: number; z?: number; gain?: number; pitch?: number; variant?: number }): void;
  /** Stops a long sfx such as tameLoop or chargeUp. */
  stop(name: SfxName): void;
  setMusic(state: MusicState): void;
  /** Loads and selects the tracks of a stage. */
  setMusicSet(set: MusicSet): Promise<void>;
  setListener(x: number, z: number): void;
  setVolumes(volumes: { music: number; sfx: number }): void;
  setMuted(muted: boolean): void;
  update(dt: number): void;
}

export interface HeroHud {
  id: PlayableId;
  name: string;
  element: Element;
  hp: number;
  maxHp: number;
  active: boolean;
  down: boolean;
  /** 0..1 remaining cooldown; swap is the tag-in cooldown. */
  cooldowns: { q: number; e: number; swap: number };
  /** Same cooldowns in seconds left, for the countdown numbers. */
  cooldownSeconds: { q: number; e: number; swap: number };
  /** The ability this familiar's Rewrite would repeat now; null or missing for everyone else. */
  rewrite?: { icon: string; name: string } | null;
  /** What the red pen has done to its word in the second archive. */
  mark?: 'crossed' | 'underlined' | null;
}
/** Counters that go up by one each time the player presses something that is not ready. */
export interface DeniedCounts {
  q: number;
  e: number;
  dodge: number;
  swap: number;
}
export interface HudAlly {
  id: number;
  wild: WildId;
  name: string;
  level: number;
  attackSeq: number;
  /** Not in the collection yet: comes home when it is still here as the stage is completed. */
  isNew?: boolean;
}

export interface HudBoon {
  id: string;
  name: string;
  description: string;
  element: Element | null;
  rarity: Rarity;
  procs: number;
}

export interface HudState {
  /** Always three, in team order (keys 1, 2, 3). */
  heroes: HeroHud[];
  dodge: number;
  /** Seconds until the next dodge charge, 0 when full. */
  dodgeSeconds: number;
  denied: DeniedCounts;
  combo: number;
  arena: { index: number; total: number; label: string; enemiesLeft: number } | null;
  boss: {
    name: string;
    hp: number;
    maxHp: number;
    phase: number;
    portrait: string;
    /** Words the Reader is reading aloud. */
    reading?: { words: { word: Element; struck: boolean; spoken: boolean }[]; next01: number } | null;
    /** Armour pips, when the boss has any. */
    plates?: { left: number; total: number };
  } | null;
  /** Resonance crystals of the current cave arena or boss fight. */
  crystals?: {
    lit: number;
    total: number;
    /** How far the next resonance has recharged; 1 is ready. */
    charge: number;
    /** Goes up by one with every resonance. */
    rang: number;
  } | null;
  /** The page of the archive, or null in stages without words. */
  page?: {
    /** Up to three words, oldest first. */
    words: readonly Element[];
    /** Goes up by one with every word, spell and wipe. */
    seq: number;
    /** The spell that would be cast if the active familiar wrote the last word now; null with fewer than two words. */
    next: Element | null;
    /** 1 plus 0.25 per matching earlier word. */
    strength: number;
  } | null;
  /** Hiding in the forest, or null in stages without shade. */
  shade?: {
    hidden: boolean;
    /** 0..1, how far the eyes are open; 1 is an ambush at full strength. */
    charge: number;
    /** 0..1 of the hiding time left. */
    left: number;
    /** 0..1 of the time until you can hide again. */
    lockout: number;
  } | null;
  tamePrompt: {
    name: string;
    progress: number;
    screenX: number;
    screenY: number;
    /** Name of the new friend this tame would send away. */
    replaces?: string | null;
  } | null;
  /** A curio in reach: what holding the tame button does, 0..1 progress. */
  curioPrompt?: { name: string; text: string; progress: number; screenX: number; screenY: number } | null;
  enemies: {
    screenX: number;
    screenY: number;
    hp: number;
    mark: Element | null;
    wavering: boolean;
    targeted: boolean;
    /** Frost marks, 0..3; three freeze. Absent in stages without frost. */
    frost?: number;
    /** Lost sight of the hero and is looking for it. */
    lost?: boolean;
  }[];
  /** Newest ally, kept for older consumers; `allies` carries the full list. */
  assist: { id: WildId; name: string } | null;
  allies?: HudAlly[];
  kindred?: boolean;
  boons?: HudBoon[];
  objective: string;
}

export type Rarity = 'common' | 'rare' | 'epic';
export interface Boon {
  id: string;
  name: string;
  description: string;
  element: Element | null;
  rarity: Rarity;
}
export type BondStat = 'attack' | 'defense' | 'speed' | 'arcane';
export type BondPoints = Record<BondStat, number>;
/** How close a familiar and the player have grown. */
export interface Bond {
  /** All bond XP ever gained. */
  xp: number;
  /** Stat points the player has placed. */
  points: BondPoints;
  /** It fights with the second of its charged attacks. */
  second?: boolean;
}
/** A familiar that is not in here is at the start: level 1 without XP. */
export type Bonds = Partial<Record<PlayableId, Bond>>;
/** Bond XP of one familiar before and after a run. */
export interface BondGain {
  id: PlayableId;
  from: number;
  to: number;
}
export interface RunSummary {
  stage: StageId;
  /** A stage of the second journey. */
  second?: boolean;
  /** The stage that opens after this one, when won and built. */
  nextStage: StageId | null;
  won: boolean;
  /** After a defeat: foes hit softer on the next try. */
  easier?: boolean;
  seconds: number;
  defeated: number;
  tamed: WildId[];
  bestCombo: number;
  reactions: number;
  boons: Boon[];
  team: PlayableId[];
  /** New friends that came home from this run. */
  unlocked: WildId[];
  /** New friends tamed in this run that were no longer there at its end. */
  released?: WildId[];
  /** What the run did for the bond with each familiar of the team. */
  bonds?: BondGain[];
  /** Ids of the badges earned in this run. */
  badges?: string[];
}
/**
 * auto: attacks lock onto the best nearby foe. manual: attacks go where the familiar faces, on any device.
 * mouse: the cursor aims.
 */
export type AimMode = 'auto' | 'manual' | 'mouse';
export interface Settings {
  music: number;
  sfx: number;
  shake: boolean;
  quality: 'high' | 'low';
  aim: AimMode;
  /** Touch joystick stays in its corner instead of appearing under the thumb. */
  fixedStick: boolean;
  /** Holding attack goes on striking and charges after the last hit of a chain. */
  holdRepeats: boolean;
}

export type TutorialStepId = 'move' | 'attack' | 'abilities' | 'swap' | 'dodge' | 'react' | 'tame';
export interface TutorialView {
  step: TutorialStepId;
  index: number;
  total: number;
  progress: number;
  goal: number;
  done: boolean;
  /** The attack lesson now waits for a charged attack. */
  charge?: boolean;
  /** Combos already set off in the react lesson. */
  found?: readonly string[];
}

export interface StoryCard {
  /** Empty for narration. */
  speaker: string;
  portrait: string | null;
  lines: readonly string[];
  /** Told each time a line comes up, from 0. */
  onLine?: (index: number) => void;
}
export interface StageCard {
  id: StageId;
  name: string;
  unlocked: boolean;
  bestSeconds: number | null;
  found: WildId[];
  wilds: readonly WildId[];
  /** Why it cannot be chosen, when that is not the guardian before it. */
  lockText?: string;
}

/** What the stage map can return: a stage, or one of the second journey. */
export type StagePick = StageId | `second:${StageId}`;

/** One slot of the combo book. Name and description are shown only once found. */
export interface ComboEntry {
  id: string;
  name: string;
  elements: readonly [Element, Element];
  description: string;
  found: boolean;
}

export type TitleAction = 'play' | 'tutorial' | 'book' | 'save';

export interface BookOptions {
  save: SaveData;
  /** Fires with every change to the card. */
  onCard: (choice: CardChoice) => void;
  /** Puts another save in place of this one; `save` then holds the new one. False when it could not be stored. */
  onRestore: (next: SaveData) => boolean;
  /** The page to open on, the badges when absent. */
  page?: 'badges' | 'save';
  /** Text with a save in it that came with the link. */
  incoming?: string;
}

export interface UiSystem {
  /** "Press any key" screen, so the browser lets sound start before the title. Resolves on the first key, click or pad button. */
  showGate(): Promise<void>;
  /** tutorialDone = false makes Play lead into the tutorial and says so. */
  showTitle(options: {
    tamed: WildId[];
    tutorialDone: boolean;
    badges?: { earned: number; fresh: number };
  }): Promise<TitleAction>;
  /** The badge book and the team card. Resolves when the player goes back. */
  showBook(options: BookOptions): Promise<void>;
  /** A small note at the side of the screen; several wait for each other. */
  badgeEarned(id: string): void;
  /**
   * Pick three different familiars. Shown only when something is unlocked or a stat point has been earned.
   * onBond fires with every stat point that moves and every change of the charged attack. Resolves null when the player goes back to the title.
   */
  showTeamSelect(options: {
    unlocked: WildId[];
    team: PlayableId[];
    stage?: StageId;
    bonds?: Bonds;
    onBond?: (id: PlayableId, bond: Bond) => void;
    /** Only familiars at this bond level or above can be picked. */
    minLevel?: number;
  }): Promise<PlayableId[] | null>;
  /** Tutorial panel for the current step, or null to hide it. onTutorialSkip fires from its skip button. */
  tutorial(view: TutorialView | null): void;
  onTutorialSkip: (() => void) | null;
  /** Switches every key label between the keyboard and mouse layouts. */
  setAimMode(mode: AimMode): void;
  setFixedStick(fixed: boolean): void;
  showHud(visible: boolean): void;
  updateHud(state: HudState): void;
  /** Resolves with the picked boon id. */
  chooseBoon(choices: Boon[]): Promise<string>;
  /** Two new friends when a stage is completed: resolves with the one that comes home, or '' when closed. */
  chooseFriend(wilds: WildId[]): Promise<string>;
  banner(title: string, subtitle: string, tone: 'arena' | 'clear' | 'victory' | 'boss' | 'tame' | 'combo'): void;
  hint(text: string | null): void;
  showSummary(summary: RunSummary): Promise<'retry' | 'title' | 'next'>;
  /** Lines that advance by themselves; any key or tap moves on. Resolves when finished or skipped. */
  showStory(card: StoryCard): Promise<void>;
  /** Resolves null when the player goes back. */
  showStageMap(
    stages: StageCard[],
    current: StageId,
    /** The second journey, once it is open; `shown` starts on that side of the map. */
    second?: { stages: StageCard[]; shown: boolean }
  ): Promise<StagePick | null>;
  /** Covers the whole view in indigo, or uncovers it. Resolves when the fade is over. */
  fade(covered: boolean): Promise<void>;
  /** Toggles the pause and settings menu; resolves when it closes. */
  showPause(
    settings: Settings,
    team: PlayableId[],
    boons?: Boon[],
    combos?: ComboEntry[],
    stage?: StageId
  ): Promise<{ action: 'resume' | 'restart' | 'title'; settings: Settings }>;
  damageVignette(strength: number): void;
  onSettingsChanged: ((settings: Settings) => void) | null;
}

/** Look-dev palette shared by world, vfx and ui. */
export type Palette = Record<string, Color>;
