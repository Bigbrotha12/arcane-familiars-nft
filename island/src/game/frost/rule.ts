import { FROST_CURIO } from '../../world/frost/layout.ts';
import { Curios } from '../curios.ts';
import type { CurioKindDef, CurioSpot, CurioView } from '../curios.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AimProp, HitInfo, StageRule } from '../stages/types.ts';
import { sfx } from '../combat.ts';
import { BlockSystem, nextHitHeavy } from './blocks.ts';
import { SighSystem } from './sigh.ts';
import type { SighHost } from './sigh.ts';
import type {
  BlockView,
  FrostRuleLike,
  LaunchSpot,
  QueenStruckListener,
  SentinelWakeListener,
  SighView,
  SnowmanView,
  WallView,
} from './shared.ts';
import { resetMammossBalls, updateMammossBalls } from './enemies.ts';
import { CURIO_PROMPTS, RULE_TUNING } from './tuning-rule.ts';

export type FrostCurioKind = 'fishingHole' | 'woolTent';
export type FrostCurioView = CurioView<FrostCurioKind>;

export interface FrostRule extends StageRule, FrostRuleLike {
  readonly blocks: BlockView[];
  readonly sigh: SighView;
  readonly wall: WallView;
  readonly snowman: SnowmanView;
  readonly curio: FrostCurioView;
  readonly launchSpots: readonly LaunchSpot[];
  freezeEnemy(game: Game, e: EnemyState, seconds?: number): boolean;
  addFrost(game: Game, e: EnemyState, marks: number, castId: number): number;
  blockAt(x: number, z: number, r: number): BlockView | null;
  launchBlock(game: Game, block: BlockView, dirX: number, dirZ: number): boolean;
  raiseSentinels(game: Game, n: number, cx: number, cz: number): BlockView[];
  startSigh(game: Game, dirX: number, dirZ: number): void;
  clearSigh(game: Game): void;
  clearSentinels(game: Game): void;
  crumbleSentinels(game: Game): void;
  onQueenStruck(listener: QueenStruckListener): () => void;
  onSentinelWake(listener: SentinelWakeListener): () => void;
  aimBias(game: Game, e: EnemyState, ability?: boolean): number;
  startGateOpen(game: Game): boolean;
  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void;
  reset(game: Game): void;
  update(game: Game, dt: number): void;
  dispose(game: Game): void;
  onReactionEnd(game: Game, target: EnemyState): void;
  onEnemyHit(game: Game, e: EnemyState, hit: HitInfo): void;
  onStrike(game: Game, x: number, z: number, radius: number, damage: number, hit: HitInfo): boolean;
  onPerfectDodge(game: Game, attackerId: number | null): void;
  onArenaCleared(game: Game, islet: number): void;
  onBossFreed(game: Game): void;
  blocksSpawn(x: number, z: number, radius: number): boolean;
  extraEnemies(game: Game, islet: number): number;
  aimProps(game: Game, ability?: boolean): readonly AimProp[];
  heroDrift(
    game: Game
  ): { readonly vx: number; readonly vz: number; readonly speedMul: number; readonly slip: number } | null;
}

export class FrostRuleImpl implements FrostRule, SighHost {
  protected readonly blockSys = new BlockSystem();
  protected readonly sighSys = new SighSystem();
  readonly blocks: BlockView[] = this.blockSys.blocks;
  readonly sigh: SighView = this.sighSys.view;
  readonly wall: WallView = this.blockSys.wall;
  readonly snowman: SnowmanView = this.blockSys.snowman;
  readonly launchSpots: readonly LaunchSpot[] = this.blockSys.launchSpots;
  readonly curio: FrostCurioView;
  private readonly curios: Curios<FrostCurioKind>;
  private readonly queenListeners = new Set<QueenStruckListener>();
  private readonly wakeListeners = new Set<SentinelWakeListener>();
  private readonly aimPropsArr: AimProp[] = [];
  private time = 0;
  private extraForIslet = -1;

  constructor() {
    const kinds: CurioKindDef<FrostCurioKind>[] = [
      {
        id: 'fishingHole',
        prompt: CURIO_PROMPTS.fishingHole,
        afterArena: 1,
        place: (_game, islet) => this.curioSpot(islet, 'fishingHole'),
        complete: (game, spot) => {
          this.curioFlourish(game, spot.x, spot.z);
          this.extraForIslet = 2;
          game.events.push({ type: 'curioBoon', choices: 1 });
        },
      },
      {
        id: 'woolTent',
        prompt: CURIO_PROMPTS.woolTent,
        afterArena: 2,
        place: (_game, islet) => this.curioSpot(islet, 'woolTent'),
        complete: (game, spot) => {
          this.curioFlourish(game, spot.x, spot.z);
          for (const h of game.heroes) {
            if (h.down) continue;
            h.hp = Math.min(h.maxHp, h.hp + h.maxHp * RULE_TUNING.curio.woolTentHealFrac);
          }
          const py = game.world.heightAt(spot.x, spot.z);
          game.vfx.burst('heal', { x: spot.x, y: py + 0.7, z: spot.z } as never, { radius: 3 });
          sfx(game, 'heal', spot.x, spot.z, 0.7, 1);
        },
      },
    ];
    this.curios = new Curios(kinds, { range: RULE_TUNING.curio.range, holdTime: RULE_TUNING.curio.holdTime });
    this.curio = this.curios.state;
    this.attachBlockCallbacks();
  }

  private attachBlockCallbacks(): void {
    this.blockSys.onQueenStruck = (game, kind, x, z): void => {
      for (const listener of Array.from(this.queenListeners)) listener(game, kind, x, z);
    };
    this.blockSys.onSentinelWake = (game, block): void => {
      for (const listener of Array.from(this.wakeListeners)) listener(game, block);
    };
  }

  private curioSpot(islet: number, kind: FrostCurioKind): CurioSpot | null {
    for (const spot of FROST_CURIO) {
      if (spot.islet === islet && spot.kind === kind) return { x: spot.x, z: spot.z };
    }
    return null;
  }

  private curioFlourish(game: Game, x: number, z: number): void {
    const py = game.world.heightAt(x, z);
    game.vfx.burst('tameHearts', { x, y: py + 0.8, z } as never);
    game.vfx.burst('tameBurst', { x, y: py + 0.8, z } as never);
    sfx(game, 'tameSuccess', x, z, 0.8, 1);
  }

  reset(game: Game): void {
    this.time = 0;
    this.extraForIslet = -1;
    this.blockSys.time = 0;
    this.blockSys.reset(game);
    this.sighSys.reset();
    this.attachBlockCallbacks();
    this.queenListeners.clear();
    this.wakeListeners.clear();
    this.curios.reset();
    resetMammossBalls(game);
  }

  dispose(game: Game): void {
    this.sighSys.cancel(game);
    this.sighSys.reset();
    this.blockSys.dispose();
    this.queenListeners.clear();
    this.wakeListeners.clear();
    this.curios.reset();
    this.aimPropsArr.length = 0;
    resetMammossBalls(game);
  }

  update(game: Game, dt: number): void {
    if (game.mode !== 'playing') {
      if (this.sigh.state !== 'idle' || this.sigh.ice > 0) this.sighSys.cancel(game);
      return;
    }
    this.time += dt;
    this.blockSys.time = this.time;
    this.blockSys.update(game, dt);
    updateMammossBalls(game);
    const boss = game.boss as unknown as { winter?: { phase?: number } } | null;
    const winter = boss?.winter?.phase ?? 0;
    if (winter > 0 && (this.sigh.state !== 'idle' || this.sigh.ice > 0)) {
      this.sighSys.cancel(game);
    }
    this.sighSys.update(game, dt, this);
  }

  pushRestBlocks(game: Game, dirX: number, dirZ: number, step: number): void {
    this.blockSys.pushResting(game, dirX, dirZ, step);
  }

  resetSighBlockSlide(game: Game): void {
    void game;
    for (const meta of this.blockSys.meta.values()) meta.sighPushed = 0;
  }

  freezeEnemy(game: Game, e: EnemyState, seconds?: number): boolean {
    return this.blockSys.freezeEnemy(game, e, seconds);
  }

  addFrost(game: Game, e: EnemyState, marks: number, castId: number): number {
    return this.blockSys.addFrost(game, e, marks, castId);
  }

  blockAt(x: number, z: number, r: number): BlockView | null {
    let best: BlockView | null = null;
    let bestD = Infinity;
    const blocks = this.blockSys.blocks;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]!;
      const d = Math.hypot(x - b.x, z - b.z);
      if (d <= b.radius + r && d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  launchBlock(game: Game, block: BlockView, dirX: number, dirZ: number): boolean {
    return this.blockSys.launchBlock(game, block, dirX, dirZ);
  }

  raiseSentinels(game: Game, n: number, cx: number, cz: number): BlockView[] {
    return this.blockSys.raiseSentinels(game, n, cx, cz);
  }

  startSigh(game: Game, dirX: number, dirZ: number): void {
    this.sighSys.start(game, dirX, dirZ);
  }

  clearSigh(game: Game): void {
    this.sighSys.cancel(game);
  }

  clearSentinels(game: Game): void {
    this.blockSys.clearSentinels(game);
  }

  crumbleSentinels(game: Game): void {
    this.blockSys.crumbleSentinels(game);
  }

  onQueenStruck(listener: QueenStruckListener): () => void {
    this.queenListeners.add(listener);
    return () => {
      this.queenListeners.delete(listener);
    };
  }

  onSentinelWake(listener: SentinelWakeListener): () => void {
    this.wakeListeners.add(listener);
    return () => {
      this.wakeListeners.delete(listener);
    };
  }

  onReactionEnd(game: Game, target: EnemyState): void {
    this.blockSys.time = this.time;
    this.blockSys.onReactionEnd(game, target);
  }

  onEnemyHit(game: Game, e: EnemyState, hit: HitInfo): void {
    this.blockSys.time = this.time;
    this.blockSys.onEnemyHit(game, e, hit);
  }

  onStrike(game: Game, x: number, z: number, radius: number, damage: number, hit: HitInfo): boolean {
    this.blockSys.time = this.time;
    return this.blockSys.onStrike(game, x, z, radius, damage, hit);
  }

  onPerfectDodge(game: Game, attackerId: number | null): void {
    if (game.mode !== 'playing' || attackerId === null || !game.boons.has('coldSnap')) return;
    const e = this.blockSys.enemyById(game, attackerId);
    if (!e) return;
    if (this.blockSys.freezeEnemy(game, e)) game.boonProc('coldSnap');
  }

  onArenaCleared(game: Game, islet: number): void {
    this.curios.onArenaCleared(game, islet);
    this.sighSys.markArenaCleared(islet);
  }

  onBossFreed(game: Game): void {
    void game;
    this.blockSys.clearAll();
    this.sighSys.cancel(game);
  }

  blocksSpawn(x: number, z: number, radius: number): boolean {
    return this.blockSys.blocksSpawn(x, z, radius);
  }

  extraEnemies(_game: Game, islet: number): number {
    if (islet !== this.extraForIslet) return 0;
    return RULE_TUNING.curio.fishingExtraEnemies;
  }

  startGateOpen(_game: Game): boolean {
    return this.wall.state === 'broken' || this.time >= RULE_TUNING.start.gateTime;
  }

  aimProps(game: Game, ability = false): readonly AimProp[] {
    this.aimPropsArr.length = 0;
    this.blockSys.fillAimProps(
      game,
      this.aimPropsArr as unknown as Array<{
        id: number;
        x: number;
        z: number;
        radius: number;
        hoverY: number;
        reluctance: number;
      }>,
      ability
    );
    return this.aimPropsArr;
  }

  aimBias(game: Game, e: EnemyState, ability = false): number {
    if (!e || e.state !== 'frozen' || e.wavering) return 0;
    return ability || nextHitHeavy(game) || this.blockSys.nextHitLaunches(e) ? -1000 : 0;
  }

  heroDrift(
    game: Game
  ): { readonly vx: number; readonly vz: number; readonly speedMul: number; readonly slip: number } | null {
    return this.sighSys.heroDrift(game, this);
  }

  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void {
    this.curios.update(game, hero, held, dt);
  }
}

export function createFrostRule(): FrostRule {
  return new FrostRuleImpl();
}
