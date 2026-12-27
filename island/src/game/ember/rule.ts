import { Vector3 } from 'three';
import type { Element } from '../../core/contracts.ts';
import { EMBER_CURIO, EMBER_POOLS } from '../../world/ember/layout.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { StageRule } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { damageEnemy, enemyHitPos, sfx, staggerEnemy } from '../combat.ts';
import { clamp, dist } from '../util.ts';
import { Curios } from '../curios.ts';
import type { CurioKindDef, CurioSpot, CurioView } from '../curios.ts';
import { absorbHeroDamage } from '../caves/kits.ts';
import type { BurstListener, PoolView, SurgeView } from './shared.ts';
import { Surges } from './surges.ts';
import type { SurgeEntry, SurgeHost } from './surges.ts';
import { CURIO_PROMPTS, RULE_TUNING } from './tuning-rule.ts';

export type EmberCurioKind = 'brazier' | 'spring';
export type EmberCurioView = CurioView<EmberCurioKind>;

export interface EmberRule extends StageRule {
  readonly pools: PoolView[];
  /** Pools turned to glass and shattered in the arenas (the start islet's practice pool is not counted). */
  readonly arenaGlassed: number;
  readonly arenaShattered: number;
  readonly surges: SurgeView[];
  readonly curio: EmberCurioView;
  onReaction(game: Game, x: number, z: number, element: Element): void;
  onHeavySlam(game: Game, x: number, z: number, friendly?: boolean): void;
  onPerfectDodge(game: Game, attackerId: number | null): void;
  onSoak(game: Game, x: number, z: number, radius: number): void;
  onAbility(game: Game, x: number, z: number, radius: number, element: Element): void;
  knockbackFactor(game: Game, x: number, z: number): number;
  blocksSpawn(x: number, z: number, radius: number): boolean;
  startGateOpen(game: Game): boolean;
  onArenaCleared(game: Game, islet: number): void;
  onBossFreed(game: Game): void;
  dispose(game: Game): void;
  hardenPool(game: Game, index: number): boolean;
  burstPool(game: Game, index: number): boolean;
  startBossSurges(game: Game): void;
  stopBossSurges(game: Game): void;
  onBurst(listener: BurstListener): () => void;
  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void;
  damageFactor(game: Game, x: number, z: number): number;
  reset(game: Game): void;
  update(game: Game, dt: number): void;
}

export class EmberRuleImpl implements EmberRule, SurgeHost {
  readonly pools: PoolView[] = [];
  arenaGlassed = 0;
  arenaShattered = 0;
  readonly surgeSys = new Surges();
  readonly surges: SurgeView[] = this.surgeSys.views;
  readonly curio: EmberCurioView;
  private readonly curios: Curios<EmberCurioKind>;
  private glassAge: Float64Array = new Float64Array(0);
  private glassDur: Float64Array = new Float64Array(0);
  private emptyT: Float64Array = new Float64Array(0);
  private lastToken: Int32Array = new Int32Array(0);
  private castSeq = 0;
  private lastQ = [0, 0, 0];
  private lastE = [0, 0, 0];
  private prevAbilityUsed: ((hero: HeroState, slot: 'q' | 'e') => void) | null = null;
  private readonly abilityHook = (hero: HeroState, slot: 'q' | 'e'): void => {
    const before = this.castSeq;
    this.syncCast(this.gameRef, hero);
    if (this.castSeq === before) this.castSeq++;
    this.prevAbilityUsed?.(hero, slot);
  };
  private readonly listeners = new Set<BurstListener>();
  private gameRef: Game | null = null;
  private time = 0;
  private heroLavaT = 0;
  private gateOpen = false;
  private brazierArena = -1;
  private brazierMul = 1;
  private readonly tmpPos = new Vector3();
  private readonly inside = new Map<number, number>();

  constructor() {
    const poolCount = EMBER_POOLS.reduce((n, list) => n + list.length, 0);
    this.glassAge = new Float64Array(poolCount);
    this.glassDur = new Float64Array(poolCount);
    this.emptyT = new Float64Array(poolCount);
    this.lastToken = new Int32Array(poolCount);
    let idx = 0;
    for (let islet = 0; islet < EMBER_POOLS.length; islet++) {
      const list = EMBER_POOLS[islet]!;
      for (let k = 0; k < list.length; k++) {
        const p = list[k]!;
        const view: PoolView = { x: p.x, z: p.z, r: p.r, islet, state: 'lava', cool: 0, left: 0, seq: 0 };
        Object.defineProperty(view, 'index', { value: idx, enumerable: false });
        this.pools.push(view);
        idx++;
      }
    }
    const kinds: CurioKindDef<EmberCurioKind>[] = [
      {
        id: 'brazier',
        prompt: CURIO_PROMPTS.brazier,
        afterArena: 1,
        place: (_game, islet) => this.curioSpot(islet, 'brazier'),
        complete: (game, spot) => {
          this.curioFlourish(game, spot.x, spot.z);
          this.completeBrazier(game);
        },
      },
      {
        id: 'spring',
        prompt: CURIO_PROMPTS.spring,
        afterArena: 2,
        place: (_game, islet) => this.curioSpot(islet, 'spring'),
        complete: (game, spot) => {
          this.curioFlourish(game, spot.x, spot.z);
          this.completeSpring(game, spot.x, spot.z);
        },
      },
    ];
    this.curios = new Curios(kinds, { range: RULE_TUNING.curio.range, holdTime: RULE_TUNING.curio.holdTime });
    this.curio = this.curios.state;
  }

  private curioSpot(islet: number, kind: EmberCurioKind): CurioSpot | null {
    for (const spot of EMBER_CURIO) {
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

  private completeBrazier(game: Game): void {
    const h = game.activeHero();
    if (h && !h.down) {
      h.hp = Math.max(RULE_TUNING.curio.brazierMinHp, h.hp - RULE_TUNING.curio.brazierHpCost);
    }
    this.brazierArena = game.islet + 1;
    this.brazierMul = RULE_TUNING.curio.brazierDamageMul;
  }

  private completeSpring(game: Game, x: number, z: number): void {
    for (const h of game.heroes) {
      if (h.down) continue;
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * RULE_TUNING.curio.springHealFrac);
    }
    const py = game.world.heightAt(x, z);
    game.vfx.burst('heal', { x, y: py + 0.7, z } as never, { radius: 3 });
    sfx(game, 'heal', x, z, 0.7, 1);
  }

  reset(game: Game): void {
    this.gameRef = game;
    if (game.onAbilityUsed !== this.abilityHook) {
      this.prevAbilityUsed = game.onAbilityUsed;
      game.onAbilityUsed = this.abilityHook;
    }
    this.time = 0;
    this.heroLavaT = RULE_TUNING.pool.heroTickInterval;
    this.gateOpen = false;
    this.brazierArena = -1;
    this.brazierMul = 1;
    this.castSeq = 0;
    this.lastQ[0] = this.lastQ[1] = this.lastQ[2] = 0;
    this.lastE[0] = this.lastE[1] = this.lastE[2] = 0;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      p.state = 'lava';
      p.cool = 0;
      p.left = 0;
      p.seq = 0;
      this.glassAge[i] = 0;
      this.glassDur[i] = 0;
      this.emptyT[i] = 0;
      this.lastToken[i] = -1;
    }
    this.surgeSys.reset();
    this.inside.clear();
    this.listeners.clear();
    this.curios.reset();
  }

  dispose(game: Game): void {
    this.surgeSys.dispose();
    this.listeners.clear();
    this.inside.clear();
    this.curios.reset();
    if (game.onAbilityUsed === this.abilityHook) game.onAbilityUsed = this.prevAbilityUsed;
    this.gameRef = null;
  }

  onBurst(listener: BurstListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  startBossSurges(game: Game): void {
    this.surgeSys.startBoss(game);
  }

  stopBossSurges(_game: Game): void {
    this.surgeSys.stopBoss();
  }

  private emit(game: Game, type: 'lavaHarden' | 'glassBurst' | 'lavaSurge', x: number, z: number): void {
    game.events.push({ type, x, z });
  }

  private syncCast(game: Game | null, hero?: HeroState): void {
    if (!game) return;
    const h = hero ?? game.activeHero();
    if (!h) return;
    const i = h.index;
    if (i < 0 || i > 2) return;
    const q = h.cooldowns.q;
    const e = h.cooldowns.e;
    const qJump = q > this.lastQ[i]! + 0.25;
    const eJump = e > this.lastE[i]! + 0.25;
    if (qJump || eJump) this.castSeq++;
    this.lastQ[i] = q;
    this.lastE[i] = e;
  }

  private glassDuration(game: Game): number {
    const g = RULE_TUNING.glass;
    return game.boons.has('slowGlass') ? g.duration * g.slowGlassMul : g.duration;
  }

  hardenPool(game: Game, index: number): boolean {
    const p = this.pools[index];
    if (!p || p.state !== 'lava') return false;
    p.state = 'glass';
    p.cool = 1;
    p.left = 1;
    p.seq++;
    this.glassAge[index] = 0;
    this.glassDur[index] = this.glassDuration(game);
    this.emptyT[index] = 0;
    if (p.islet === 0) this.gateOpen = true;
    else this.arenaGlassed++;
    const y = game.world.heightAt(p.x, p.z);
    this.tmpPos.set(p.x, y + 0.25, p.z);
    game.vfx.burst('crystalLight', this.tmpPos, { radius: p.r, color: 0xbff8ff });
    sfx(game, 'lavaHarden', p.x, p.z, 0.8, 1);
    this.emit(game, 'lavaHarden', p.x, p.z);
    if (game.boons.has('slowGlass')) game.boonProc('slowGlass');
    return true;
  }

  burstPool(game: Game, index: number): boolean {
    const p = this.pools[index];
    if (!p || p.state !== 'glass' || this.glassHolds()) return false;
    p.state = 'empty';
    p.cool = 0;
    p.left = 0;
    p.seq++;
    this.glassAge[index] = 0;
    this.glassDur[index] = 0;
    this.emptyT[index] = RULE_TUNING.glass.respawnDelay;
    this.lastToken[index] = -1;
    if (p.islet > 0) this.arenaShattered++;
    const y = game.world.heightAt(p.x, p.z);
    this.tmpPos.set(p.x, y + 0.3, p.z);
    game.vfx.burst('glassBurst', this.tmpPos, { radius: this.burstRadius(game) });
    sfx(game, 'glassShatter', p.x, p.z, 0.9, 1);
    this.emit(game, 'glassBurst', p.x, p.z);
    this.burstDamage(game, p);
    if (this.listeners.size > 0) {
      const list = Array.from(this.listeners);
      for (let i = 0; i < list.length; i++) list[i]!(p.x, p.z, index);
    }
    return true;
  }

  private burstRadius(game: Game): number {
    const g = RULE_TUNING.glass;
    return game.boons.has('bigBang') ? g.bigBangRadius : g.burstRadius;
  }

  private burstDamage(game: Game, p: PoolView): void {
    const g = RULE_TUNING.glass;
    const radius = this.burstRadius(game);
    const threshold = TUNING.enemies.tameThreshold;
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (!e || e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
      const reach = dist(e.x, e.z, p.x, p.z);
      if (reach > radius + (e.isBoss ? e.radius : 0)) continue;
      game.vfx.burst('glassShard', enemyHitPos(game, e, this.tmpPos), {
        dir: Math.atan2(e.x - p.x, e.z - p.z),
        radius: reach,
      });
      if (e.isBoss) continue;
      const floor = e.maxHp * threshold;
      const amount = Math.min(g.burstDamage, Math.max(0, e.hp - floor));
      if (amount > 0) {
        damageEnemy(game, e, amount, null, 'glassBurst', {
          stagger: g.burstStagger,
          silentDeath: true,
          suppressBoon: true,
        });
      } else if (!e.wavering) {
        staggerEnemy(game, e, g.burstStagger);
      }
    }
    if (game.boons.has('bigBang')) game.boonProc('bigBang');
  }

  onArenaCleared(game: Game, islet: number): void {
    this.curios.onArenaCleared(game, islet);
  }

  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void {
    this.curios.update(game, hero, held, dt);
  }

  onBossFreed(game: Game): void {
    void game;
    this.surgeSys.stopBoss();
  }

  startGateOpen(_game: Game): boolean {
    return this.gateOpen || this.time >= RULE_TUNING.start.gateTime;
  }

  blocksSpawn(x: number, z: number, radius: number): boolean {
    const margin = RULE_TUNING.pool.blocksMargin;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (dist(x, z, p.x, p.z) <= p.r + radius + margin) return true;
    }
    return this.surgeSys.blocksAt(x, z, radius, margin);
  }

  knockbackFactor(_game: Game, x: number, z: number): number {
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state !== 'glass') continue;
      if (dist(x, z, p.x, p.z) <= p.r) return RULE_TUNING.glass.knockbackFactor;
    }
    return 1;
  }

  damageFactor(game: Game, _x: number, _z: number): number {
    if (this.brazierArena >= 0 && game.islet === this.brazierArena) return this.brazierMul;
    return 1;
  }

  private poolTouches(x: number, z: number, radius: number, p: PoolView): boolean {
    return dist(x, z, p.x, p.z) <= p.r + radius;
  }

  onSoak(game: Game, x: number, z: number, radius: number): void {
    if (game.mode !== 'playing') return;
    const gate = RULE_TUNING.start.gateRange;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state !== 'lava') continue;
      if (p.islet === 0 && dist(x, z, p.x, p.z) <= p.r + gate + radius) {
        this.hardenPool(game, i);
        continue;
      }
      if (!this.poolTouches(x, z, radius, p)) continue;
      this.hardenPool(game, i);
    }
  }

  onAbility(game: Game, x: number, z: number, radius: number, element: Element): void {
    if (game.mode !== 'playing') return;
    this.syncCast(game);
    const gate = RULE_TUNING.start.gateRange;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      const d = dist(x, z, p.x, p.z);
      if (p.islet === 0 && p.state === 'lava' && d <= p.r + gate + radius) {
        this.hardenPool(game, i);
        continue;
      }
      if (d > p.r + radius) continue;
      if (p.state === 'lava') {
        if (element === 'water') {
          this.hardenPool(game, i);
          continue;
        }
        if (this.lastToken[i] === this.castSeq) continue;
        this.lastToken[i] = this.castSeq;
        p.cool = Math.min(1, p.cool + RULE_TUNING.pool.coolStep);
        if (p.cool >= 1 - 1e-9) this.hardenPool(game, i);
      } else if (p.state === 'glass' && this.glassAge[i]! >= RULE_TUNING.glass.minBurstAge) {
        this.burstPool(game, i);
      }
    }
  }

  onReaction(game: Game, x: number, z: number, element: Element): void {
    void element;
    if (game.mode !== 'playing') return;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      const d = dist(x, z, p.x, p.z);
      if (d > p.r + RULE_TUNING.pool.reactionRange) continue;
      if (p.state === 'lava') this.hardenPool(game, i);
      else if (p.state === 'glass' && this.glassAge[i]! >= RULE_TUNING.glass.minBurstAge) this.burstPool(game, i);
    }
  }

  onHeavySlam(game: Game, x: number, z: number, _friendly?: boolean): void {
    if (game.mode !== 'playing') return;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state !== 'glass') continue;
      if (this.glassAge[i]! < RULE_TUNING.glass.minBurstAge) continue;
      if (dist(x, z, p.x, p.z) <= p.r) this.burstPool(game, i);
    }
  }

  onPerfectDodge(game: Game, _attackerId: number | null): void {
    if (game.mode !== 'playing' || !game.boons.has('glassblower')) return;
    const h = game.activeHero();
    if (!h || h.down) return;
    const range = RULE_TUNING.boon.glassblowerRange;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state !== 'lava') continue;
      const d = dist(h.x, h.z, p.x, p.z);
      if (d <= range && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return;
    const p = this.pools[best]!;
    this.hardenPool(game, best);
    const markR = RULE_TUNING.boon.glassblowerMarkRadius;
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
      if (dist(e.x, e.z, p.x, p.z) > markR) continue;
      e.mark = 'water';
      e.markT = TUNING.markDuration;
    }
    game.boonProc('glassblower');
  }

  private pointOnFlow(x: number, z: number): boolean {
    return this.surgeSys.pointOnFlow(x, z);
  }

  protected pointOnLava(x: number, z: number): boolean {
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state === 'lava' && dist(x, z, p.x, p.z) <= p.r) return true;
    }
    return this.pointOnFlow(x, z);
  }

  /** Lava takes no hero below this part of its health. */
  protected readonly heroFloor: number = TUNING.enemies.tameThreshold;

  /** Glass neither melts nor shatters while this is true. */
  protected glassHolds(): boolean {
    return false;
  }

  private applyHeroLavaTick(game: Game, hero: HeroState): void {
    if (hero.down || game.god || game.noHeroDown) return;
    const dmg = RULE_TUNING.pool.heroTickDamage * hero.takenMul;
    const absorbed = absorbHeroDamage(game, hero, dmg);
    const taken = dmg - absorbed;
    const floor = hero.maxHp * this.heroFloor;
    const allowed = Math.min(taken, Math.max(0, hero.hp - floor));
    if (allowed <= 0) return;
    hero.hp -= allowed;
    game.stats.damageTakenBySource.lava = (game.stats.damageTakenBySource.lava ?? 0) + dmg;
    game.vignette = Math.max(game.vignette, 0.12);
  }

  private updateHeroLava(game: Game, dt: number): void {
    const hero = game.activeHero();
    if (!hero || hero.down) {
      this.heroLavaT = RULE_TUNING.pool.heroTickInterval;
      return;
    }
    const inLava = this.pointOnLava(hero.x, hero.z);
    if (!inLava) {
      this.heroLavaT = RULE_TUNING.pool.heroTickInterval;
      return;
    }
    if (hero.dodgeActive) {
      if (game.boons.has('fireWalker')) {
        for (let i = 0; i < this.pools.length; i++) {
          const p = this.pools[i]!;
          if (p.state !== 'lava') continue;
          if (dist(hero.x, hero.z, p.x, p.z) <= p.r) {
            if (this.hardenPool(game, i)) game.boonProc('fireWalker');
          }
        }
      }
      return;
    }
    const interval = RULE_TUNING.pool.heroTickInterval;
    this.heroLavaT -= dt;
    let guard = 0;
    while (this.heroLavaT <= 0 && guard++ < 32) {
      this.heroLavaT += interval;
      this.applyHeroLavaTick(game, hero);
    }
  }

  private updatePools(game: Game, dt: number): void {
    const holds = this.glassHolds();
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state === 'glass') {
        if (holds) continue;
        this.glassAge[i] = this.glassAge[i]! + dt;
        const dur = this.glassDur[i]!;
        const remaining = dur - this.glassAge[i]!;
        if (remaining <= 0) {
          let occupied = false;
          for (const e of game.enemies) {
            if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
            if (dist(e.x, e.z, p.x, p.z) <= p.r) {
              occupied = true;
              break;
            }
          }
          if (occupied) {
            this.burstPool(game, i);
          } else {
            p.state = 'lava';
            p.cool = 0;
            p.left = 0;
            p.seq++;
            this.glassAge[i] = 0;
            this.glassDur[i] = 0;
            this.lastToken[i] = -1;
          }
        } else {
          p.left = clamp(remaining / dur, 0, 1);
        }
      } else if (p.state === 'empty') {
        this.emptyT[i] = this.emptyT[i]! - dt;
        if (this.emptyT[i]! <= 0) {
          this.emptyT[i] = 0;
          p.state = 'lava';
          p.cool = 0;
          p.left = 0;
          p.seq++;
          this.lastToken[i] = -1;
        }
      }
    }
  }

  protected isImmune(e: EnemyState): boolean {
    return RULE_TUNING.pool.immune.includes(e.wild as string);
  }

  private hopOutPool(game: Game, e: EnemyState, p: PoolView, dt: number): void {
    let dx = e.x - p.x;
    let dz = e.z - p.z;
    let d = Math.hypot(dx, dz);
    if (d < 1e-4) {
      const a = e.id * 2.399963;
      dx = Math.cos(a);
      dz = Math.sin(a);
      d = 1;
    }
    dx /= d;
    dz /= d;
    const target = p.r + e.radius + 0.3;
    const remaining = target - d;
    if (remaining <= 0) return;
    const step = Math.min(remaining, RULE_TUNING.pool.hopOutSpeed * dt);
    game.moveEntity(e.x, e.z, dx * step, dz * step, e.radius);
    e.x = game.moveResX;
    e.z = game.moveResZ;
    if (dist(e.x, e.z, p.x, p.z) > p.r) this.inside.delete(e.id);
  }

  private hopOutSurge(game: Game, e: EnemyState, entry: SurgeEntry, dt: number): void {
    const v = entry.view;
    const sx = v.bx - v.ax;
    const sz = v.bz - v.az;
    const len2 = sx * sx + sz * sz || 1;
    const t = clamp(((e.x - v.ax) * sx + (e.z - v.az) * sz) / len2, 0, 1);
    const px = v.ax + sx * t;
    const pz = v.az + sz * t;
    let nx = e.x - px;
    let nz = e.z - pz;
    let nd = Math.hypot(nx, nz);
    if (nd < 1e-4) {
      nx = -sz;
      nz = sx;
      if (e.id % 2 === 0) {
        nx = -nx;
        nz = -nz;
      }
      nd = Math.hypot(nx, nz) || 1;
    }
    nx /= nd;
    nz /= nd;
    const target = v.w * 0.5 + e.radius + 0.3;
    const remaining = target - nd;
    if (remaining <= 0) return;
    const step = Math.min(remaining, RULE_TUNING.pool.hopOutSpeed * dt);
    game.moveEntity(e.x, e.z, nx * step, nz * step, e.radius);
    e.x = game.moveResX;
    e.z = game.moveResZ;
    if (!this.surgeSys.flowAt(e.x, e.z)) this.inside.delete(e.id);
  }

  private knockIn(game: Game, e: EnemyState, key: number): void {
    this.inside.set(e.id, key);
    if (this.isImmune(e)) return;
    const cfg = RULE_TUNING.pool;
    const floor = e.maxHp * TUNING.enemies.tameThreshold;
    const amount = Math.min(cfg.knockInDamage, Math.max(0, e.hp - floor));
    if (amount > 0) {
      damageEnemy(game, e, amount, null, 'lava', {
        stagger: cfg.knockInStagger,
        silentNumber: true,
        silentSound: true,
        silentDeath: true,
        suppressBoon: true,
      });
    } else if (!e.wavering) {
      staggerEnemy(game, e, cfg.knockInStagger);
    }
  }

  private steerAroundPools(game: Game, e: EnemyState, dt: number): void {
    const cfg = RULE_TUNING.pool;
    const hero = game.activeHero();
    if (!hero) return;
    let dirX = hero.x - e.x;
    let dirZ = hero.z - e.z;
    const dl = Math.hypot(dirX, dirZ);
    if (dl > 1e-4) {
      dirX /= dl;
      dirZ /= dl;
    } else {
      dirX = 0;
      dirZ = 1;
    }
    let sx = dirX * 0.3;
    let sz = dirZ * 0.3;
    let near = false;
    let fallbackX = 0;
    let fallbackZ = 0;
    let fallbackW = -1;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (p.state !== 'lava') continue;
      let px = e.x - p.x;
      let pz = e.z - p.z;
      const d = Math.hypot(px, pz);
      if (d < 1e-4) {
        px = dirX;
        pz = dirZ;
      } else {
        px /= d;
        pz /= d;
      }
      const avoidR = p.r + e.radius + cfg.avoidMargin;
      const edge = d - avoidR;
      if (edge > cfg.avoidRange) continue;
      near = true;
      let w: number;
      if (edge <= 0) {
        w = 1 + Math.min(1, -edge / Math.max(0.1, avoidR * 0.5));
      } else {
        w = 1 - edge / cfg.avoidRange;
      }
      if (w > fallbackW) {
        fallbackW = w;
        fallbackX = px;
        fallbackZ = pz;
      }
      let tx = -pz;
      let tz = px;
      const dotT = tx * dirX + tz * dirZ;
      const side = Math.abs(dotT) > 0.05 ? Math.sign(dotT) : e.id % 2 === 0 ? 1 : -1;
      tx *= side;
      tz *= side;
      if (edge <= 0) {
        sx += px * 1.0 * w + tx * 1.0 * w;
        sz += pz * 1.0 * w + tz * 1.0 * w;
      } else {
        sx += (px * 0.8 + tx * 1.2) * w;
        sz += (pz * 0.8 + tz * 1.2) * w;
      }
    }
    if (!near) return;
    let sl = Math.hypot(sx, sz);
    if (sl < 1e-3) {
      sx = fallbackX || dirX;
      sz = fallbackZ || dirZ;
      sl = Math.hypot(sx, sz) || 1;
    }
    sx /= sl;
    sz /= sl;
    const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
    const step = speed * dt * 1.35;
    game.moveEntity(e.x, e.z, sx * step, sz * step, e.radius);
    e.x = game.moveResX;
    e.z = game.moveResZ;
  }

  private updateEnemiesInLava(game: Game, dt: number): void {
    for (let ei = game.enemies.length - 1; ei >= 0; ei--) {
      const e = game.enemies[ei]!;
      if (!e || e.state === 'dead' || e.state === 'purified' || e.state === 'spawn') continue;
      if (e.isBoss) continue;
      if (e.graceT > 0) {
        this.inside.delete(e.id);
        continue;
      }
      let poolIdx = -1;
      for (let i = 0; i < this.pools.length; i++) {
        const p = this.pools[i]!;
        if (p.state !== 'lava') continue;
        if (dist(e.x, e.z, p.x, p.z) <= p.r) {
          poolIdx = i;
          break;
        }
      }
      if (poolIdx >= 0) {
        const prev = this.inside.get(e.id);
        if (prev !== poolIdx) this.knockIn(game, e, poolIdx);
        this.hopOutPool(game, e, this.pools[poolIdx]!, dt);
        continue;
      }
      const flow = this.surgeSys.flowAt(e.x, e.z);
      if (flow) {
        const key = -1 - flow.index;
        const prev = this.inside.get(e.id);
        if (prev !== key) this.knockIn(game, e, key);
        this.hopOutSurge(game, e, flow, dt);
        continue;
      }
      if (this.inside.has(e.id)) this.inside.delete(e.id);
      if (e.state !== 'idle' && e.state !== 'circle') continue;
      if (e.wavering) continue;
      if (Math.abs(e.vx) + Math.abs(e.vz) > 0.5) continue;
      this.steerAroundPools(game, e, dt);
    }
  }

  private updateSurgeBursts(game: Game, entry: SurgeEntry): void {
    if (this.pools[entry.poolA]?.state === 'glass') this.burstPool(game, entry.poolA);
    if (this.pools[entry.poolB]?.state === 'glass') this.burstPool(game, entry.poolB);
  }

  onFlowStart(game: Game, entry: SurgeEntry): void {
    const v = entry.view;
    const mx = (v.ax + v.bx) * 0.5;
    const mz = (v.az + v.bz) * 0.5;
    const y = game.world.heightAt(mx, mz);
    this.tmpPos.set(mx, y + 0.3, mz);
    game.vfx.burst('fireBurst', this.tmpPos, { radius: v.w * 0.5, color: 0xff7a3c });
    sfx(game, 'lavaSurge', mx, mz, 0.85, 1);
    this.emit(game, 'lavaSurge', mx, mz);
    this.updateSurgeBursts(game, entry);
  }

  onFlowTick(game: Game, entry: SurgeEntry): void {
    this.updateSurgeBursts(game, entry);
  }

  private syncCooldowns(game: Game): void {
    for (let i = 0; i < game.heroes.length && i < 3; i++) {
      const h = game.heroes[i]!;
      this.lastQ[i] = h.cooldowns.q;
      this.lastE[i] = h.cooldowns.e;
    }
  }

  update(game: Game, dt: number): void {
    this.gameRef = game;
    this.time += dt;
    this.updatePools(game, dt);
    this.updateHeroLava(game, dt);
    this.surgeSys.update(game, this, dt);
    this.updateEnemiesInLava(game, dt);
    this.syncCooldowns(game);
    if (this.brazierArena >= 0 && game.islet > this.brazierArena) this.brazierArena = -1;
  }
}

export function createEmberRule(): EmberRule {
  return new EmberRuleImpl();
}
