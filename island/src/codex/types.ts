import type { AnimName, BossId, Element, PlayableId, Rarity, StageId, WildId } from '../core/contracts.ts';
import type { AbilityId, ComboId } from '../game/tuning.ts';

export type { AbilityId, AnimName, BossId, ComboId, Element, PlayableId, Rarity, StageId, WildId };

export type Unit = 'damage' | 'health' | 's' | 'm' | 'm/s' | '%' | 'deg' | 'x' | 'count';

export interface Fact {
  label: string;
  value: number;
  unit: Unit;
  note?: string;
}

export type Tone = 'strike' | 'linger' | 'help' | 'push' | 'danger';

/**
 * Metres on the ground seen from above. The one acting stands at 0,0 and faces +z, which is drawn upwards.
 * `dir` turns clockwise from +z, in radians.
 */
export type Mark =
  | { t: 'disc'; x: number; z: number; r: number; tone: Tone; dashed?: boolean }
  | { t: 'ring'; x: number; z: number; inner: number; outer: number; tone: Tone }
  | { t: 'sector'; r: number; half: number; dir: number; tone: Tone }
  | { t: 'lane'; x: number; z: number; dir: number; length: number; from: number; to: number; tone: Tone }
  | { t: 'path'; points: readonly (readonly [number, number])[]; arrow: boolean }
  | { t: 'dot'; x: number; z: number; r: number; who: 'self' | 'foe' | 'shot' | 'thing' }
  | { t: 'measure'; from: readonly [number, number]; to: readonly [number, number]; value: number };

export interface Diagram {
  marks: readonly Mark[];
  /** Says the same thing as the drawing. */
  text: string;
}

export interface AttackStep {
  windup: number;
  strike: number;
  /** Until the next step may start while the attack is held. */
  recovery: number;
  /** All that lands when everything hits. */
  damage: number;
  range: number;
  /** Radians to each side; 0 for shots. */
  half: number;
  lunge: number;
}

export interface AttackPage {
  kind: 'melee' | 'bolt' | 'darts';
  description: string;
  steps: readonly AttackStep[];
  cycle: number;
  facts: readonly Fact[];
  /** What "damage" counts, for familiars with more than one hit per step. */
  damageNote: string | null;
  diagram: Diagram;
}

export interface ChargedPage {
  name: string;
  description: string;
  facts: readonly Fact[];
  diagram: Diagram;
}

export interface AbilityPage {
  id: AbilityId;
  /** The key the game's own prompts show. */
  slot: 'K' | 'L';
  name: string;
  icon: string;
  description: string;
  /** What the one-line description leaves out. */
  detail: string;
  facts: readonly Fact[];
  diagram: Diagram;
  /** The motion the game plays for it. */
  anim: { name: AnimName; seconds: number };
}

export interface WildPage {
  /** Places it turns up, home first. */
  found: readonly { stage: StageId; islets: readonly string[] }[];
  fights: string;
  answer: string;
  facts: readonly Fact[];
}

export interface AllyPage {
  /** Sentence without the leading "Joins you:". */
  does: string;
  facts: readonly Fact[];
}

export type StatId = 'attack' | 'defense' | 'speed' | 'arcane' | 'health' | 'reach';

export interface FamiliarPage {
  id: PlayableId;
  slug: string;
  name: string;
  element: Element;
  role: string;
  intro: string;
  home: StageId | null;
  portrait: string;
  /** Height of its outline in metres. */
  height: number;
  stats: Record<StatId, number>;
  /** Seconds until a spent dodge is back. */
  dodgeBack: number;
  attack: AttackPage;
  charged: readonly [ChargedPage, ChargedPage];
  abilities: readonly [AbilityPage, AbilityPage];
  ally: AllyPage | null;
  wild: WildPage | null;
}

export interface ComboPage {
  id: ComboId;
  name: string;
  elements: readonly [Element, Element];
  description: string;
  detail: string;
  facts: readonly Fact[];
}

export interface PowerPage {
  id: string;
  name: string;
  description: string;
  element: Element | null;
  rarity: Rarity;
  icon: string;
  stage: StageId | null;
  /** Familiars that get something out of it; null when anyone does. */
  helps: readonly PlayableId[] | null;
  /** The game only offers it with all of these on the team. */
  needs: readonly PlayableId[];
  needsElements: readonly Element[];
}

export interface GuardianAttack {
  id: string;
  name: string;
  looks: string;
  answer: string;
  facts: readonly Fact[];
  diagram: Diagram | null;
}

export interface GuardianPage {
  id: BossId;
  name: string;
  portrait: string;
  /** Metres. */
  height: number;
  intro: string;
  health: number;
  weakness: string;
  phases: readonly { at: number; text: string }[];
  attacks: readonly GuardianAttack[];
}

export interface Paragraph {
  title: string;
  text: string;
  facts: readonly Fact[];
}

export interface PlacePage {
  id: StageId;
  slug: string;
  name: string;
  short: string;
  intro: string;
  rules: readonly Paragraph[];
  curios: readonly { id: string; name: string; where: string; text: string }[];
  natives: readonly PlayableId[];
  islets: readonly { name: string; foes: readonly { id: PlayableId; count: number; elites: number }[] }[];
  enemyHealth: number;
  guardian: GuardianPage;
}

export interface ElementInk {
  label: string;
  color: string;
  dark: string;
  pale: string;
  gem: string;
}

export interface BondPage {
  maxLevel: number;
  /** Levels that bring a stat point. */
  pointLevels: readonly number[];
  /** Opens the choice between two charged attacks. */
  choiceLevel: number;
  /** Percent per point. */
  pointValue: number;
  titles: readonly { level: number; name: string }[];
  winXp: number;
  /** XP of a lost run, for each arena cleared and at most. */
  arenaXp: number;
  lossMaxXp: number;
}

export interface CodexData {
  familiars: readonly FamiliarPage[];
  combos: readonly ComboPage[];
  powers: readonly PowerPage[];
  places: readonly PlacePage[];
  elements: Record<Element, ElementInk>;
  rarities: Record<Rarity, string>;
  bench: readonly Fact[];
  taming: readonly Fact[];
  bond: BondPage;
  markSeconds: number;
  /** Times the health of an ordinary one. */
  eliteHealth: number;
  starters: readonly PlayableId[];
  save: { meadowKey: string; stagesKey: string; meadowWilds: readonly PlayableId[] };
}
