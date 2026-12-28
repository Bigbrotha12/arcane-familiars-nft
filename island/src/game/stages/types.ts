import type { BossId, Element, Mood, MusicSet, StageId, WildId, WorldView } from '../../core/contracts.ts';
import type { ArenaDef } from '../tuning.ts';
import type { Game } from '../sim.ts';
import type { AssistState, BossState, EnemyState, HeroState } from '../entities.ts';

export interface StageIslet {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** What makes one wild familiar fight the way it does. Looked up by WildId; an unknown id throws. */
export interface WildBehaviour {
  color: number;
  hoverY: number;
  /** Runs while the enemy is free to move: positioning and starting attacks. */
  updateIdle(game: Game, e: EnemyState, dt: number): void;
  /** Runs when the telegraph of e.attackKind is full. */
  resolveAttack(game: Game, e: EnemyState): void;
  /** Runs while e.state is 'charge'. */
  updateCharge?(game: Game, e: EnemyState, dt: number): void;
}

/** How a tamed familiar helps. */
export interface AllyBehaviour {
  color: number;
  role: string;
  hoverY: number;
  update(game: Game, a: AssistState, dt: number): void;
}

export interface BossDef {
  id: BossId;
  name: string;
  subtitle: string;
  portrait: string;
  /** Reactions and blows never stun or interrupt this boss; only its own weakness does. */
  steadfast?: boolean;
  create(game: Game, x: number, z: number): BossState;
  update(game: Game, boss: BossState, dt: number): void;
  /** Multiplies incoming damage; 1 when absent. */
  damageFactor?(game: Game, boss: BossState): number;
  plates?(boss: BossState): { left: number; total: number };
  /** Called instead of the default phase dispatch when the boss reaches phase 2 or 3. */
  startPhase?(game: Game, boss: BossState, phase: 2 | 3): void;
  /** A reaction combo landed on this boss. */
  onReaction?(game: Game, boss: BossState): void;
  /** The boss was just freed; its own warnings and leftovers go here. */
  onFreed?(game: Game, boss: BossState): void;
  /** Destroys any warning views the boss still owns. */
  dispose?(game: Game): void;
}

/** Something a hero can aim at that is not an enemy. Ids are negative, so they never clash with enemy ids. */
export interface AimProp {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly hoverY: number;
  /** Added to the auto-aim score, in metres: the larger, the later it is picked. Infinity: never by itself. */
  readonly reluctance: number;
}

/** One hit from the heroes' side, as the stage rule sees it. */
export interface HitInfo {
  /** Made by the active hero's own attack or ability, not by an ally, a reaction or damage over time. */
  heroHit: boolean;
  /** The last hit of a combo, every third shot of a familiar without one, or an ability. */
  heavy: boolean;
  ability: boolean;
  /** Unit direction the blow points in. */
  dirX: number;
  dirZ: number;
  /** The same number for every enemy and block one swing, shot or cast touches. */
  castId: number;
}

/** What started a cast. Only attacks and abilities are the player striking. */
export type CastKind = 'attack' | 'ability' | 'swap';

/** Systems only one stage has. Everything random in here uses its own stream, never game.rng. */
export interface StageRule {
  reset(game: Game): void;
  update(game: Game, dt: number): void;
  /** A reaction went off. `element` is the one of the strike that set it off, `prev` the mark it met; castId 0 is no hero's. */
  onReaction?(
    game: Game,
    x: number,
    z: number,
    element: Element,
    target: EnemyState | null,
    info?: { readonly prev: Element | null; readonly castId: number }
  ): void;
  /** Runs after a reaction has dealt all its damage and staggers. `target` may be dead or wavering by then. */
  onReactionEnd?(game: Game, target: EnemyState): void;
  /** An enemy took a hit and survived it. Runs last, after marks, reactions and wavering. */
  onEnemyHit?(game: Game, e: EnemyState, hit: HitInfo): void;
  /** The active hero hit an enemy, also when the hit defeated it or made it waver. Runs once per enemy and hit, after onEnemyHit. */
  onHeroHit?(game: Game, e: EnemyState, hit: HitInfo, killed: boolean): void;
  /** A hero began an attack, an ability or a swap-in strike; every hit of it carries this castId. */
  onHeroCast?(game: Game, hero: HeroState, castId: number, kind: CastKind): void;
  /** True: a held attack button starts nothing this tick. A fresh press still does. */
  holdAttack?(game: Game, hero: HeroState): boolean;
  /** What the player has to do this very moment. Shown before every other line. */
  urgentHint?(game: Game): string | null;
  /** True: the active hero can do nothing this tick but swap. `pressed` is a fresh press of any action. */
  holdHero?(game: Game, hero: HeroState, pressed: boolean): boolean;
  /** Added to an enemy's auto-aim score, in metres: negative is picked sooner. */
  aimBias?(game: Game, e: EnemyState, ability: boolean): number;
  /** Multiplies every hit on an enemy standing here; 1 when absent. */
  damageFactor?(game: Game, x: number, z: number): number;
  /** Multiplies the strikes of familiars of one element. With it the place's own likes and dislikes do not count. */
  elementFactor?(game: Game, element: Element | null): number;
  /** How the rule has marked a familiar, for its portrait. */
  heroMark?(game: Game, hero: HeroState): 'crossed' | 'underlined' | null;
  /** Something to announce in big letters, handed out once. */
  takeNews?(): { title: string; sub: string } | null;
  /** Multiplies what an enemy's blow does to a hero; 1 when absent. */
  strikeFactor?(game: Game, attackerId: number): number;
  /** How deep in darkness a place is: 0 = lit, 1 = pitch black. Only a stage without light has it. */
  gloomAt?(x: number, z: number): number;
  /** A hero's swing, shot or ability covered this circle. True when it struck something solid of the rule, which stops a shot. */
  onStrike?(game: Game, x: number, z: number, radius: number, damage: number, hit: HitInfo): boolean;
  /** Things auto-aim, lunges and homing shots may pick besides enemies. The same array every call. */
  aimProps?(game: Game, ability?: boolean): readonly AimProp[];
  /** Moves the active hero besides its own steps, in m/s, and scales its speed. On ice `slip` is the time in
   * seconds a change of speed takes. The same object every call; null when still. */
  heroDrift?(
    game: Game
  ): { readonly vx: number; readonly vz: number; readonly speedMul: number; readonly slip?: number } | null;
  /** More enemies than the arena's waves hold, read when its first wave starts. */
  extraEnemies?(game: Game, islet: number): number;
  /** A hero, enemy or boss slammed the ground hard. Hits from the heroes' side never hurt heroes. */
  onHeavySlam?(game: Game, x: number, z: number, friendly?: boolean): void;
  onPerfectDodge?(game: Game, attackerId: number | null): void;
  /** Water landed on the ground, whoever put it there. */
  onSoak?(game: Game, x: number, z: number, radius: number): void;
  /** A hero ability touched this circle. Called at most once per cast and place. */
  onAbility?(game: Game, x: number, z: number, radius: number, element: Element): void;
  /** Multiplies the knockback an enemy takes where it stands; 1 when absent. */
  knockbackFactor?(game: Game, x: number, z: number): number;
  /** Nothing may appear here: enemies, crystals, drops, curios. */
  blocksSpawn?(x: number, z: number, radius: number): boolean;
  /** The first bridge waits until this is true. A stage without it opens the bridge at once. */
  startGateOpen?(game: Game): boolean;
  onArenaCleared?(game: Game, islet: number): void;
  onBossFreed?(game: Game): void;
  /** Destroys any warning views and leftovers the rule still owns. */
  dispose?(game: Game): void;
}

export interface StageText {
  arenaClear(isletName: string): string;
  /** Objective line while the islet comes back to life. */
  clearing: string;
  guardianAwaits: string;
  bossObjective: string;
  victoryTitle: string;
  victorySub: string;
  defeatTitle: string;
  defeatSub: string;
}

export interface StageStory {
  opening: readonly string[];
  freed: readonly string[];
  echo: string | null;
}

export interface StageDef {
  id: StageId;
  /** The version of the second journey: the same place under other rules, for strong teams. */
  second?: true;
  name: string;
  next: StageId | null;
  isletNames: readonly [string, string, string, string, string];
  /** Plain data, so the headless tests can use it without building a world. */
  layout: readonly [StageIslet, StageIslet, StageIslet, StageIslet, StageIslet];
  arenas: Readonly<Record<1 | 2 | 3, ArenaDef>>;
  /** Enemies that may commit to an attack at once, per arena 1..3. */
  tokens: readonly [number, number, number];
  wilds: readonly WildId[];
  enemyHpMul: number;
  /**
   * Factors on the damage the heroes take: on the first try, after one defeat, after two and so on.
   * The last one stays until the stage is won. 1 when absent.
   */
  ease?: readonly number[];
  /** Factor on what resting familiars heal; 1 when absent. */
  benchRegenMul?: number;
  /** Factor on what Steam Engine heals; 1 when absent. */
  steamEngineMul?: number;
  /** Power-ups that read differently here, by id. */
  boonTexts?: Readonly<Record<string, string>>;
  boss: BossDef;
  crystals: { kind: 'pickup' | 'resonance'; perIslet: readonly number[] };
  /** Shown while the first bridge waits for startGateOpen. */
  startGateText?: string;
  /** Colours and light on the creatures. */
  lighting: 'day' | 'cave' | 'ember' | 'frost' | 'forest' | 'archive';
  /** The start islet is awake from the beginning. */
  startLit: boolean;
  /** Puddles that are there from the start of an arena. */
  startPuddles: boolean;
  /** Power-ups that can only be offered here. */
  boons: readonly string[];
  createRule: (() => StageRule) | null;
  moods: { explore: Mood; boss: Mood };
  music: MusicSet;
  story: StageStory;
  text: StageText;
  loadWorld(): Promise<(quality: 'high' | 'low') => WorldView>;
}
