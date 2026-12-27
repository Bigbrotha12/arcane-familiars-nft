import type { HudState } from '../../core/contracts.ts';
import { FOREST_CURIO } from '../../world/forest/layout.ts';
import type { CurioKind } from '../../world/forest/layout.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy, sfx, staggerEnemy } from '../combat.ts';
import { Curios } from '../curios.ts';
import type { CurioSpot, CurioView } from '../curios.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { findHero, loseHero } from '../senses.ts';
import type { Game } from '../sim.ts';
import type { AimProp, CastKind, HitInfo, StageRule } from '../stages/types.ts';
import { PLAYABLES, TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import { clearForestHazards, forestHeroSlow, updateForestHazards } from './enemies.ts';
import { GazeSystem } from './gaze.ts';
import { moonthiefAimBias, moonthiefAimProps, moonthiefSearching, moonthiefStrike } from './moonthief.ts';
import { ShadeSystem } from './shades.ts';
import type {
  AmbushListener,
  BriarOpts,
  BriarView,
  DoorView,
  ForestRuleLike,
  GazeOpts,
  GazeView,
  HidePhase,
  HideView,
  OpenShadeOpts,
  Shade,
  ShadeKind,
} from './shared.ts';
import { CURIO_PROMPTS, RULE_TUNING } from './tuning-rule.ts';

const H = RULE_TUNING.hide;
const A = RULE_TUNING.ambush;
const B = RULE_TUNING.boon;

export interface ForestRule extends StageRule, ForestRuleLike {
  readonly curio: CurioView<CurioKind>;
  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void;
}

/** An attack or ability begun out of the dark: its first hit is the ambush. */
interface AmbushCast {
  castId: number;
  charge: number;
  shadeId: number;
  t: number;
}

function isPresent(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

export class ForestRuleImpl implements ForestRule {
  protected readonly shadeSys = new ShadeSystem();
  protected readonly gazeSys = new GazeSystem();
  readonly shades: readonly Shade[] = this.shadeSys.shades;
  readonly gaze: GazeView = this.gazeSys.view;
  readonly briars: readonly BriarView[] = this.gazeSys.briars;
  readonly hide: HideView = { state: 'seen', t: 0, charge: 0, shadeId: 0, x: 0, z: 0 };
  readonly door: DoorView = { state: 'awake', t: 0 };
  readonly curio: CurioView<CurioKind>;
  private readonly curios: Curios<CurioKind>;
  private readonly listeners = new Set<AmbushListener>();
  private readonly fearless = new Map<number, number>();
  private readonly casts: AmbushCast[] = [];
  private readonly drift = { vx: 0, vz: 0, speedMul: 1 };
  private readonly hudState = { hidden: false, charge: 0, left: 1, lockout: 0 };
  private time = 0;
  /** Seconds of the hiding time that are used up. */
  private hidingT = 0;
  /** How long one shade hides the hero. */
  protected hideTime: number = H.maxTime;
  private veilT = 0;
  /** Hiding in a search shade leaves no lockout. */
  private free = false;
  private dodgeReadyAt = 0;
  private jarIslet = -1;

  /** The first enemy a reaction hit this step, waiting for the blow's direction. */
  private reactionId = 0;
  private reactionX = 0;
  private reactionZ = 0;
  private blowX = 0;
  private blowZ = 0;

  /** The ambush that lands at the end of this step, once every enemy of the swing is known. */
  private landing: AmbushCast | null = null;
  private prey: EnemyState | null = null;
  private preyScore = Infinity;

  constructor() {
    const place =
      (kind: CurioKind) =>
      (_game: Game, islet: number): CurioSpot | null =>
        FOREST_CURIO.find((c) => c.islet === islet && c.kind === kind) ?? null;
    this.curios = new Curios<CurioKind>(
      [
        {
          id: 'fireflyJar',
          prompt: CURIO_PROMPTS.fireflyJar,
          afterArena: 1,
          place: place('fireflyJar'),
          complete: (game, spot) => {
            this.flourish(game, spot);
            this.jarIslet = 2;
          },
        },
        {
          id: 'moonWell',
          prompt: CURIO_PROMPTS.moonWell,
          afterArena: 2,
          place: place('moonWell'),
          complete: (game, spot) => {
            this.flourish(game, spot);
            for (const h of game.heroes) {
              if (!h.down) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * RULE_TUNING.curio.moonWellHealFrac);
            }
            game.vfx.burst('heal', { x: spot.x, y: game.world.heightAt(spot.x, spot.z) + 0.7, z: spot.z } as never, {
              radius: 3,
            });
            sfx(game, 'heal', spot.x, spot.z, 0.7, 1);
          },
        },
      ],
      { range: RULE_TUNING.curio.range, holdTime: RULE_TUNING.curio.holdTime }
    );
    this.curio = this.curios.state;
  }

  private flourish(game: Game, spot: CurioSpot): void {
    const at = { x: spot.x, y: game.world.heightAt(spot.x, spot.z) + 0.8, z: spot.z } as never;
    game.vfx.burst('tameHearts', at);
    game.vfx.burst('tameBurst', at);
    sfx(game, 'tameSuccess', spot.x, spot.z, 0.8, 1);
  }

  reset(game: Game): void {
    this.dispose(game);
    this.time = 0;
    this.dodgeReadyAt = 0;
    this.jarIslet = -1;
    this.door.state = 'awake';
    this.door.t = 0;
    this.gazeSys.reset();
  }

  dispose(game: Game): void {
    this.shadeSys.reset();
    this.gazeSys.clear();
    this.curios.reset();
    this.listeners.clear();
    this.fearless.clear();
    this.forgetHiding(game);
    clearForestHazards(game);
  }

  /** Whoever was hidden is simply seen again, without grace or lockout. */
  private forgetHiding(game: Game): void {
    if (this.hide.state === 'hidden') findHero(game, 'shade');
    this.setHide('seen');
    this.hide.charge = 0;
    this.hide.shadeId = 0;
    this.veilT = 0;
    this.hidingT = 0;
    this.casts.length = 0;
    this.landing = null;
    this.prey = null;
    this.reactionId = 0;
  }

  private setHide(state: HidePhase): void {
    this.hide.state = state;
    this.hide.t = 0;
  }

  /** The clearing where shade lies now, or -1 on the way between two. */
  protected clearing(game: Game): number {
    const s = game.director.state;
    return game.mode === 'playing' && s !== 'cleared' && s !== 'done' ? game.islet : -1;
  }

  update(game: Game, dt: number): void {
    if (game.mode !== 'playing') {
      this.shadeSys.sinkAll();
      this.gazeSys.clear();
      this.forgetHiding(game);
      return;
    }
    this.time += dt;
    const clearing = this.clearing(game);
    this.shadeSys.enterClearing(game, clearing);
    if (clearing < 0 && this.hide.state !== 'seen') this.forgetHiding(game);
    this.openForReaction(game, clearing);
    this.landAmbush(game);
    for (let i = this.casts.length - 1; i >= 0; i--) {
      this.casts[i]!.t += dt;
      if (this.casts[i]!.t > A.castMemory) this.casts.splice(i, 1);
    }
    this.shadeSys.update(dt, this.hide.state === 'hidden' ? this.hide.shadeId : 0);
    if (clearing >= 0) this.updateHiding(game, dt);
    this.updateDoor(game, dt);
    const jar = this.jarOpen(clearing);
    const fighting = game.director.state === 'combat' ? clearing : -1;
    this.gazeSys.update(game, dt, fighting, jar ? RULE_TUNING.curio.fireflyGazeMul : 1);
    if (jar) this.quicken(game, dt);
    updateForestHazards(game, dt);
  }

  /** The fireflies of the jar are out in this clearing: the forest looks for the hero twice as often. */
  protected jarOpen(clearing: number): boolean {
    return clearing === this.jarIslet && clearing > 0;
  }

  // --- hiding ---

  private updateHiding(game: Game, dt: number): void {
    const v = this.hide;
    const hero = game.activeHero();
    v.t += dt;
    this.veilT = Math.max(0, this.veilT - dt);
    if (hero.down) {
      if (v.state !== 'seen') this.forgetHiding(game);
      return;
    }
    if (v.state === 'hidden') {
      const shade = this.shadeSys.byId(v.shadeId);
      if (!shade || shade.state !== 'open') {
        this.endHiding(game, false);
        return;
      }
      this.free = shade.kind === 'search' && this.shadeSys.searching;
      if (dist(hero.x, hero.z, shade.x, shade.z) > shade.radius + H.leaveMargin) {
        // A shade that was really used rests, also when the hero walks out of it.
        if (!this.free && shade.kind === 'old' && this.hidingT >= H.useTime) this.shadeSys.sink(shade);
        this.endHiding(game, true);
        return;
      }
      this.openEyes(game, dt);
      if (this.free) return;
      this.hidingT += dt;
      if (this.hidingT >= this.hideTime - 1e-6) {
        this.shadeSys.sink(shade);
        this.endHiding(game, false);
      }
      return;
    }
    if (v.state === 'grace') {
      if (v.t >= H.grace - 1e-6) this.lockOut();
      else if (!this.free) return;
    }
    if (v.state === 'lockout') {
      if (v.t < H.lockout - 1e-6) return;
      this.setHide('seen');
    }
    const shade = this.shadeSys.covering(hero.x, hero.z);
    if (!shade) {
      if (v.state === 'entering') this.setHide('seen');
      return;
    }
    if (v.state !== 'entering' || v.shadeId !== shade.id) {
      this.setHide('entering');
      v.shadeId = shade.id;
      v.charge = 0;
      return;
    }
    if (v.t >= H.enterTime - 1e-6) this.vanish(game, hero, shade);
  }

  private vanish(game: Game, hero: HeroState, shade: Shade): void {
    const v = this.hide;
    this.setHide('hidden');
    v.charge = 0;
    v.x = hero.x;
    v.z = hero.z;
    this.hidingT = 0;
    this.free = shade.kind === 'search' && this.shadeSys.searching;
    // The rule alone decides when hiding ends, and calls findHero then.
    loseHero(game, hero.x, hero.z, Infinity, 'shade', true);
    sfx(game, 'hide', hero.x, hero.z, 0.7, 1);
    game.events.push({ type: 'hide', x: hero.x, z: hero.z });
  }

  private openEyes(game: Game, dt: number): void {
    const v = this.hide;
    if (v.charge >= 1) return;
    const patient = game.boons.has('patientPaws');
    v.charge += (dt / A.chargeTime) * (patient ? B.patientChargeMul : 1);
    if (v.charge < 1 - 1e-6) return;
    v.charge = 1;
    if (patient) game.boonProc('patientPaws');
    sfx(game, 'eyesOpen', v.x, v.z, 0.6, 1);
  }

  private endHiding(game: Game, steppedOut: boolean): void {
    if (this.hide.state !== 'hidden') return;
    findHero(game, 'shade');
    if (steppedOut) {
      this.setHide('grace');
      this.veilT = H.grace;
    } else {
      this.lockOut();
    }
  }

  private lockOut(): void {
    this.setHide(this.free ? 'seen' : 'lockout');
    this.hide.charge = 0;
    this.hide.shadeId = 0;
  }

  heroHidden(_game: Game): boolean {
    return this.hide.state === 'hidden';
  }

  heroVeiled(_game: Game): boolean {
    return this.hide.state === 'hidden' || this.veilT > 0;
  }

  ambushCharge(_game: Game): number {
    return this.canAmbush() ? this.hide.charge : 0;
  }

  ambushArmed(_game: Game): boolean {
    return this.canAmbush() || this.casts.length > 0;
  }

  private canAmbush(): boolean {
    return this.hide.state === 'hidden' || this.hide.state === 'grace';
  }

  holdAttack(game: Game, hero: HeroState): boolean {
    if (this.hide.state !== 'hidden' || this.hide.charge >= 1) return false;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (isPresent(e) && !e.wavering && dist(e.x, e.z, hero.x, hero.z) <= A.holdRange) return true;
    }
    return false;
  }

  hud(): HudState['shade'] {
    const v = this.hide;
    const h = this.hudState;
    h.hidden = v.state === 'hidden';
    h.charge = this.canAmbush() ? v.charge : 0;
    h.left = h.hidden ? 1 - this.hidingT / this.hideTime : 1;
    h.lockout = v.state === 'lockout' ? Math.max(0, 1 - v.t / H.lockout) : v.state === 'grace' && !this.free ? 1 : 0;
    return h;
  }

  // --- the ambush ---

  onHeroCast(_game: Game, hero: HeroState, castId: number, kind: CastKind): void {
    if (kind === 'swap' || !hero.active || !this.canAmbush()) return;
    this.casts.push({ castId, charge: this.hide.charge, shadeId: this.hide.shadeId, t: 0 });
  }

  onHeroHit(game: Game, e: EnemyState, hit: HitInfo, killed: boolean): void {
    this.noteBlow(e, hit);
    if (hit.castId === 0 || (this.landing && this.landing.castId !== hit.castId)) return;
    if (!this.landing) {
      for (let i = 0; i < this.casts.length; i++) {
        if (this.casts[i]!.castId === hit.castId) this.landing = this.casts[i]!;
      }
      if (!this.landing) return;
      this.prey = null;
      this.preyScore = Infinity;
    }
    const hero = game.activeHero();
    // The Moonthief while he searches, then somebody it can still hurt, the one aimed at, the nearest.
    const score =
      (moonthiefSearching(e) ? -10000 : 0) +
      (killed ? 4000 : e.wavering ? 2000 : 0) +
      (e.id === hero.targetId ? 0 : 1000) +
      dist(e.x, e.z, hero.x, hero.z);
    if (score >= this.preyScore) return;
    this.prey = e;
    this.preyScore = score;
  }

  private landAmbush(game: Game): void {
    const cast = this.landing;
    const prey = this.prey;
    this.landing = null;
    this.prey = null;
    if (!cast || !prey) return;
    for (let i = this.casts.length - 1; i >= 0; i--) {
      if (this.casts[i]!.shadeId === cast.shadeId) this.casts.splice(i, 1);
    }
    const { x, z } = prey;
    const hero = game.activeHero();
    const l = dist(x, z, hero.x, hero.z) || 1;
    const dirX = (x - hero.x) / l;
    const dirZ = (z - hero.z) / l;
    const damage = A.minDamage + (A.maxDamage - A.minDamage) * cast.charge;

    if (this.hide.shadeId === cast.shadeId) {
      this.veilT = 0;
      if (this.hide.state === 'hidden') this.endHiding(game, false);
      else if (this.hide.state === 'grace') this.lockOut();
    }
    const shade = this.shadeSys.byId(cast.shadeId);
    if (shade) this.shadeSys.burst(game, shade);
    sfx(game, 'ambush', x, z, 0.6 + 0.35 * cast.charge, 1);
    game.vfx.burst('shadeBurst', { x, y: game.world.heightAt(x, z) + 0.7, z } as never, {
      radius: A.splashRadius,
      dir: Math.atan2(dirX, dirZ),
      scale: 0.6 + 0.4 * cast.charge,
    });
    const I = TUNING.impact;
    game.queueImpact(dirX, dirZ, I.kickReaction, I.shakeHeavy, I.hitStopHeavy);
    game.events.push({ type: 'ambush', x, z });

    const near = game.enemies.slice();
    this.hurt(game, prey, damage, dirX, dirZ);
    this.frighten(game, prey, A.fearTime);
    for (const e of near) {
      if (e === prey || !isPresent(e) || dist(e.x, e.z, x, z) > A.splashRadius + e.radius) continue;
      this.hurt(game, e, damage * A.splashFrac, e.x - x, e.z - z);
      this.frighten(game, e, A.splashFlinch);
    }
    if (game.boons.has('mothSwarm')) this.sendMoths(game, prey, near);
    if (cast.charge >= 1 && game.boons.has('nightWalker')) this.refresh(game, hero);
    for (const listener of Array.from(this.listeners)) listener(game, prey, cast.charge);
  }

  protected hurt(game: Game, e: EnemyState, damage: number, dirX: number, dirZ: number): void {
    // The floor is there for whoever can be tamed; a guardian has no such threshold.
    damageEnemy(game, e, damage, null, 'ambush', {
      floorFrac: e.isBoss ? undefined : 0,
      silentSound: true,
      dirX,
      dirZ,
    });
  }

  private frighten(game: Game, e: EnemyState, seconds: number): void {
    if (e.isBoss || !isPresent(e) || e.wavering || (this.fearless.get(e.id) ?? 0) > this.time) return;
    this.fearless.set(e.id, this.time + seconds + A.fearImmunity);
    staggerEnemy(game, e, seconds);
  }

  private sendMoths(game: Game, prey: EnemyState, near: readonly EnemyState[]): void {
    const others = near
      .filter((e) => e !== prey && isPresent(e) && !e.wavering && dist(e.x, e.z, prey.x, prey.z) <= B.mothRange)
      .sort((a, b) => dist(a.x, a.z, prey.x, prey.z) - dist(b.x, b.z, prey.x, prey.z))
      .slice(0, B.mothTargets);
    for (const e of others) {
      this.hurt(game, e, B.mothDamage, e.x - prey.x, e.z - prey.z);
      game.vfx.burst('shadeBurst', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.6, z: e.z } as never, {
        radius: 0.9,
        dir: Math.atan2(e.x - prey.x, e.z - prey.z),
        scale: 0.4,
      });
    }
    if (others.length > 0) game.boonProc('mothSwarm');
  }

  private refresh(game: Game, hero: HeroState): void {
    if (hero.dodgeCharges < TUNING.dodge.charges) {
      hero.dodgeCharges++;
      if (hero.dodgeCharges >= TUNING.dodge.charges) hero.dodgeCd = 0;
    }
    const def = PLAYABLES[hero.id];
    this.shorten(hero, 'q', ABILITY_DEFS[def.qId].cooldown * B.nightCooldownRefund);
    this.shorten(hero, 'e', ABILITY_DEFS[def.eId].cooldown * B.nightCooldownRefund);
    game.boonProc('nightWalker');
  }

  /** Leaves a last blink, so the game itself sees the ability become ready and says so. */
  private shorten(hero: HeroState, slot: 'q' | 'e', seconds: number): void {
    if (hero.cooldowns[slot] > 0) hero.cooldowns[slot] = Math.max(1e-3, hero.cooldowns[slot] - seconds);
  }

  private quicken(game: Game, dt: number): void {
    const extra = dt * (RULE_TUNING.curio.fireflyCooldownMul - 1);
    for (const h of game.heroes) {
      this.shorten(h, 'q', extra);
      this.shorten(h, 'e', extra);
    }
  }

  onAmbush(listener: AmbushListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // --- where shade comes from ---

  onReactionEnd(_game: Game, target: EnemyState): void {
    // One blow opens one shade, however many enemies react to it.
    if (this.reactionId !== 0) return;
    this.reactionId = target.id;
    this.reactionX = target.x;
    this.reactionZ = target.z;
    this.blowX = 0;
    this.blowZ = 0;
  }

  onEnemyHit(_game: Game, e: EnemyState, hit: HitInfo): void {
    this.noteBlow(e, hit);
  }

  private noteBlow(e: EnemyState, hit: HitInfo): void {
    if (this.reactionId !== e.id || this.blowX !== 0 || this.blowZ !== 0) return;
    this.blowX = hit.dirX;
    this.blowZ = hit.dirZ;
  }

  private openForReaction(game: Game, clearing: number): void {
    if (this.reactionId === 0) return;
    this.reactionId = 0;
    if (clearing < 0) return;
    let dx = this.blowX;
    let dz = this.blowZ;
    if (dx === 0 && dz === 0) {
      const hero = game.activeHero();
      const l = dist(this.reactionX, this.reactionZ, hero.x, hero.z);
      dx = l > 1e-3 ? (this.reactionX - hero.x) / l : Math.sin(hero.yaw);
      dz = l > 1e-3 ? (this.reactionZ - hero.z) / l : Math.cos(hero.yaw);
    }
    this.shadeSys.openBehind(game, this.reactionX, this.reactionZ, dx, dz, this.hidingIn());
  }

  onPerfectDodge(game: Game, _attackerId: number | null): void {
    if (this.time < this.dodgeReadyAt) return;
    const hero = game.activeHero();
    if (this.shadeSys.covering(hero.x, hero.z)) return;
    if (this.openShade(game, hero.x, hero.z, 'dodge')) {
      this.dodgeReadyAt = this.time + RULE_TUNING.shade.dodgeInterval;
    }
  }

  private hidingIn(): number {
    return this.hide.state === 'hidden' || this.hide.state === 'entering' ? this.hide.shadeId : 0;
  }

  openShade(game: Game, x: number, z: number, kind: ShadeKind, opts: OpenShadeOpts = {}): Shade | null {
    const clearing = this.clearing(game);
    if (clearing < 0) return null;
    this.shadeSys.enterClearing(game, clearing);
    return this.shadeSys.open(game, x, z, kind, opts, this.hidingIn());
  }

  burstShade(game: Game, shade: Shade): void {
    if (!this.shadeSys.burst(game, shade)) return;
    if (this.hide.state === 'hidden' && this.hide.shadeId === shade.id) this.endHiding(game, false);
  }

  burstAllShades(game: Game): void {
    for (let i = this.shades.length - 1; i >= 0; i--) this.burstShade(game, this.shades[i]!);
  }

  setSearching(_game: Game, on: boolean): void {
    this.shadeSys.searching = on;
  }

  // --- the gaze, the door, the rest ---

  startGaze(_game: Game, x: number, z: number, opts?: GazeOpts): void {
    this.gazeSys.start(x, z, opts);
  }

  burstBriars(game: Game, x: number, z: number, radius: number, opts?: BriarOpts): void {
    this.gazeSys.burst(game, x, z, radius, opts);
  }

  clearBriars(_game: Game): void {
    this.gazeSys.clearBriars();
  }

  private updateDoor(game: Game, dt: number): void {
    const d = this.door;
    d.t += dt;
    if (d.state === 'open') return;
    const inOldShade =
      game.islet === 0 && this.hide.state === 'hidden' && this.shadeSys.byId(this.hide.shadeId)?.kind === 'old';
    if (game.islet > 0 || this.time >= RULE_TUNING.start.gateTime - 1e-6) {
      d.state = 'open';
      d.t = 0;
    } else if (inOldShade !== (d.state === 'dozing')) {
      d.state = inOldShade ? 'dozing' : 'awake';
      d.t = 0;
    } else if (inOldShade && this.hide.t >= RULE_TUNING.start.hiddenTime - 1e-6) {
      d.state = 'open';
      d.t = 0;
    }
  }

  startGateOpen(_game: Game): boolean {
    return this.door.state === 'open';
  }

  onArenaCleared(game: Game, islet: number): void {
    this.shadeSys.enterClearing(game, -1);
    this.forgetHiding(game);
    this.fearless.clear();
    this.gazeSys.clear();
    clearForestHazards(game);
    this.curios.onArenaCleared(game, islet);
  }

  onBossFreed(game: Game): void {
    this.shadeSys.searching = false;
    this.shadeSys.sinkAll();
    this.gazeSys.clear();
    this.forgetHiding(game);
    clearForestHazards(game);
  }

  aimProps(game: Game, ability = false): readonly AimProp[] {
    return moonthiefAimProps(game, ability);
  }

  aimBias(game: Game, e: EnemyState): number {
    return moonthiefAimBias(game, e);
  }

  onStrike(game: Game, x: number, z: number, radius: number, _damage: number, hit: HitInfo): boolean {
    return moonthiefStrike(game, x, z, radius, hit);
  }

  heroDrift(game: Game): { readonly vx: number; readonly vz: number; readonly speedMul: number } | null {
    this.drift.speedMul = forestHeroSlow(game);
    return this.drift.speedMul === 1 ? null : this.drift;
  }

  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void {
    this.curios.update(game, hero, held, dt);
  }
}

export function createForestRule(): ForestRule {
  return new ForestRuleImpl();
}
