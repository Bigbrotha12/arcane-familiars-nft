import { Vector3 } from 'three';
import type { Element, WorldLight } from '../../core/contracts.ts';
import { CAVES_CRYSTALS } from '../../world/caves/layout.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { StageRule } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { damageEnemy, sfx } from '../combat.ts';
import { dist, dist2 } from '../util.ts';
import { Curios } from './curios.ts';
import type { CurioView } from './curios.ts';
import { Stalactites } from './hazards.ts';
import type { StalactiteView } from './hazards.ts';
import { breakPlates } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface CrystalView {
  x: number;
  z: number;
  islet: number;
  lit: number;
  flashSeq: number;
  /** Burnt out: it cannot be woken yet. */
  asleep?: boolean;
}

interface PendingEcho {
  x: number;
  z: number;
  element: Element;
  due: number;
  fromHero: boolean;
}

export interface CavesRule extends StageRule {
  readonly crystals: CrystalView[];
  readonly stalactites: StalactiteView[];
  readonly lights: WorldLight[];
  readonly curio: CurioView;
  readonly hints: { touched: boolean; echoed: boolean; resonated: boolean };
  /** How far the next resonance has recharged; 1 is ready. */
  readonly resonanceCharge: number;
  /** Goes up by one with every resonance. */
  readonly resonanceSeq: number;
  onReaction(game: Game, x: number, z: number, element: Element): void;
  onPerfectDodge(game: Game, attackerId: number | null): void;
  onHeavySlam(game: Game, x: number, z: number, friendly?: boolean): void;
  onArenaCleared(game: Game, islet: number): void;
  startGateOpen(game: Game): boolean;
  litCrystalAt(x: number, z: number, r: number): boolean;
  snuffAll(): void;
  rain(count: number, seconds: number): void;
  unlitCrystalNear(x: number, z: number, maxDist?: number): CrystalView | null;
  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void;
  dispose(game: Game): void;
}

export class CavesRuleImpl implements CavesRule {
  readonly crystals: CrystalView[] = [];
  readonly hazards = new Stalactites();
  readonly stalactites: StalactiteView[] = this.hazards.list;
  readonly lights: WorldLight[] = [];
  readonly curios = new Curios();
  readonly curio: CurioView = this.curios.state;
  readonly hints = { touched: false, echoed: false, resonated: false };
  protected litT: number[] = [];
  protected litMax: number[] = [];
  private echoCd: number[] = [];
  private dropped: boolean[] = [];
  private slot: number[] = [];
  private lastFlash: number[] = [];
  private lightPool: WorldLight[] = Array.from({ length: RULE_TUNING.crystal.maxLights }, () => ({
    x: 0,
    z: 0,
    radius: RULE_TUNING.crystal.lightRadius,
    intensity: 1,
  }));
  private lightIdx = new Int32Array(RULE_TUNING.crystal.maxLights);
  private lightDist = new Float64Array(RULE_TUNING.crystal.maxLights);
  private echoes: PendingEcho[] = [];
  private time = 0;
  private resonanceLock = 0;
  resonanceSeq = 0;
  private heroEchoCd = 0;
  private gameRef: Game | null = null;

  constructor() {
    this.populateCrystals();
  }

  private populateCrystals(): void {
    this.crystals.length = 0;
    this.litT.length = 0;
    this.litMax.length = 0;
    this.echoCd.length = 0;
    this.dropped.length = 0;
    this.slot.length = 0;
    this.lastFlash.length = 0;
    for (let islet = 0; islet < CAVES_CRYSTALS.length; islet++) {
      const spots = CAVES_CRYSTALS[islet]!;
      for (let s = 0; s < spots.length; s++) {
        const p = spots[s]!;
        this.crystals.push({ x: p.x, z: p.z, islet, lit: 0, flashSeq: 0 });
        this.litT.push(0);
        this.litMax.push(RULE_TUNING.crystal.lightDuration);
        this.echoCd.push(0);
        this.dropped.push(false);
        this.slot.push(s);
        this.lastFlash.push(-99);
      }
    }
  }

  reset(game: Game): void {
    this.gameRef = game;
    this.time = 0;
    this.resonanceLock = 0;
    this.heroEchoCd = 0;
    this.echoes.length = 0;
    this.hints.touched = false;
    this.hints.echoed = false;
    this.hints.resonated = false;
    this.populateCrystals();
    this.hazards.reset();
    this.curios.reset();
    this.lights.length = 0;
    game.world.setLights(this.lights);
  }

  get resonanceCharge(): number {
    return 1 - this.resonanceLock / RULE_TUNING.crystal.resonanceLockout;
  }

  startGateOpen(_game: Game): boolean {
    for (let i = 0; i < this.crystals.length; i++) {
      if (this.crystals[i]!.islet === 0 && this.litT[i]! > 0) return true;
    }
    return false;
  }

  dispose(game: Game): void {
    this.hazards.reset();
    this.echoes.length = 0;
    this.lights.length = 0;
    this.curios.reset();
    game.world.setLights(this.lights);
    this.gameRef = null;
  }

  protected readonly burnTime: number = RULE_TUNING.crystal.lightDuration;
  protected readonly lightRadius: number = RULE_TUNING.crystal.lightRadius;

  /** Whether a hero's touch or blow does anything to this crystal now. */
  protected canWake(_index: number): boolean {
    return true;
  }

  private lightDuration(game: Game): number {
    return game.boons.has('longEcho') ? this.burnTime * RULE_TUNING.crystal.longEchoMul : this.burnTime;
  }

  private lightCrystal(game: Game, i: number, flash: boolean): void {
    if (!this.canWake(i)) return;
    const c = this.crystals[i]!;
    const wasLit = this.litT[i]! > 0;
    const dur = this.lightDuration(game);
    this.litT[i] = dur;
    this.litMax[i] = dur;
    c.lit = 1;
    if (game.islet === 1) this.hints.touched = true;
    if (!wasLit || (flash && this.time - this.lastFlash[i]! > 0.15)) {
      c.flashSeq++;
      this.lastFlash[i] = this.time;
    }
    if (!wasLit) {
      if (!this.dropped[i]) {
        this.dropped[i] = true;
        const kind = this.slot[i]! % 2 === 0 ? 'heal' : 'mote';
        game.drops.push({ id: game.nextId++, x: c.x, z: c.z, kind, t: 0, alive: true });
      }
      const py = game.world.heightAt(c.x, c.z);
      game.vfx.burst('crystalLight', { x: c.x, y: py + 0.7, z: c.z } as never, {
        radius: RULE_TUNING.crystal.lightRange,
      });
      sfx(game, 'crystalChime', c.x, c.z, 0.8, 1);
      if (game.boons.has('longEcho')) game.boonProc('longEcho');
    }
  }

  onStrike(game: Game, x: number, z: number, r: number): boolean {
    if (game.mode !== 'playing') return false;
    const reach = r + RULE_TUNING.crystal.hitRadius;
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]!;
      if (dist(c.x, c.z, x, z) <= reach) this.lightCrystal(game, i, true);
    }
    return false;
  }

  litCrystalAt(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.crystals.length; i++) {
      if (this.litT[i]! <= 0) continue;
      const c = this.crystals[i]!;
      if (dist(c.x, c.z, x, z) <= r) return true;
    }
    return false;
  }

  snuffAll(): void {
    for (let i = 0; i < this.crystals.length; i++) {
      this.litT[i] = 0;
      this.crystals[i]!.lit = 0;
    }
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      if (!this.echoes[i]!.fromHero) {
        const last = this.echoes.pop()!;
        if (i < this.echoes.length) this.echoes[i] = last;
      }
    }
    this.lights.length = 0;
  }

  rain(count: number, seconds: number): void {
    const game = this.gameRef;
    if (!game) return;
    this.hazards.rain(game, count, seconds);
  }

  unlitCrystalNear(x: number, z: number, maxDist = Infinity): CrystalView | null {
    let best: CrystalView | null = null;
    let bestD = maxDist;
    for (let i = 0; i < this.crystals.length; i++) {
      if (this.litT[i]! > 0 || !this.canWake(i)) continue;
      const c = this.crystals[i]!;
      const d = dist(c.x, c.z, x, z);
      if (d <= bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  onReaction(game: Game, x: number, z: number, element: Element): void {
    if (game.mode !== 'playing') return;
    const c = RULE_TUNING.crystal;
    for (let i = 0; i < this.crystals.length; i++) {
      if (this.litT[i]! <= 0 || this.echoCd[i]! > 0) continue;
      const cr = this.crystals[i]!;
      if (dist(cr.x, cr.z, x, z) > c.echoComboRange) continue;
      this.echoCd[i] = c.echoCooldown;
      this.echoes.push({ x: cr.x, z: cr.z, element, due: this.time + c.echoDelay, fromHero: false });
      cr.flashSeq++;
      this.echoFlare(game, cr.x, cr.z, element);
    }
    if (game.boons.has('lanternHeart') && this.heroEchoCd <= 0) {
      const h = game.activeHero();
      if (!h.down && dist(h.x, h.z, x, z) <= c.echoComboRange) {
        this.heroEchoCd = c.echoCooldown;
        this.echoes.push({ x: h.x, z: h.z, element, due: this.time + c.echoDelay, fromHero: true });
        this.echoFlare(game, h.x, h.z, element);
      }
    }
  }

  /** Draws the eye to where the beams are about to come from. */
  private echoFlare(game: Game, x: number, z: number, element: Element): void {
    game.vfx.burst('crystalEcho', { x, y: game.world.heightAt(x, z) + 0.7, z } as never, {
      color: game.elementColor(element),
    });
  }

  onPerfectDodge(game: Game, attackerId: number | null): void {
    if (attackerId === null || !game.boons.has('caveIn')) return;
    for (const e of game.enemies) {
      if (e.id !== attackerId) continue;
      if (e.state === 'dead' || e.state === 'purified') return;
      this.hazards.spawn(game, e.x, e.z, false, true);
      game.boonProc('caveIn');
      return;
    }
  }

  onHeavySlam(game: Game, x: number, z: number, friendly = true): void {
    if (this.hazards.slamCd > 0) return;
    this.hazards.slamCd = RULE_TUNING.stalactite.slamCooldown;
    this.hazards.spawn(game, x, z, false, friendly);
  }

  onArenaCleared(game: Game, islet: number): void {
    this.curios.onArenaCleared(game, islet);
  }

  /** Every crystal in the cavern answers at once, and nothing falls any more. */
  onBossFreed(game: Game): void {
    this.hazards.reset();
    this.echoes.length = 0;
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i]!;
      this.litT[i] = this.litMax[i]!;
      c.lit = 1;
      c.flashSeq++;
    }
    this.updateLights(game);
    game.world.setLights(this.lights);
    sfx(game, 'resonance', game.activeHero().x, game.activeHero().z, 0.9, 1);
  }

  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void {
    this.curios.update(game, hero, held, dt);
  }

  private resolveEcho(game: Game, echo: PendingEcho): void {
    const c = RULE_TUNING.crystal;
    const count = game.boons.has('echoChamber') ? c.echoChamberTargets : c.echoTargets;
    const range2 = c.echoCrystalRange * c.echoCrystalRange;
    const targets: EnemyState[] = [];
    for (let n = 0; n < count; n++) {
      let best: EnemyState | null = null;
      let bestD = Infinity;
      for (const e of game.enemies) {
        if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
        if (targets.includes(e)) continue;
        const d = dist2(e.x, e.z, echo.x, echo.z);
        if (d <= range2 && (d < bestD || (d === bestD && best !== null && e.id < best.id))) {
          bestD = d;
          best = e;
        }
      }
      if (!best) break;
      targets.push(best);
    }
    if (targets.length === 0) return;
    if (game.islet === 1) this.hints.echoed = true;
    if (!echo.fromHero) {
      const source = this.crystals.find((cr) => cr.x === echo.x && cr.z === echo.z);
      if (source) source.flashSeq++;
    }
    const color = game.elementColor(echo.element);
    game.vfx.damageNumber(new Vector3(echo.x, game.world.heightAt(echo.x, echo.z) + 0.9, echo.z), 'ECHO', 'reaction');
    for (const e of targets) {
      sfx(game, 'crystalChime', echo.x, echo.z, 0.65, 1.2);
      const from = new Vector3(echo.x, game.world.heightAt(echo.x, echo.z) + 0.7, echo.z);
      const to = new Vector3(e.x, game.world.heightAt(e.x, e.z) + e.height * 0.6, e.z);
      game.vfx.beam(
        () => from,
        () => to,
        color,
        c.echoBeamTime,
        0.6
      );
      damageEnemy(game, e, c.echoDamage, null, 'echo', {
        silentSound: true,
        silentDeath: true,
        suppressBoon: true,
      });
      if (e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0) {
        e.mark = echo.element;
        e.markT = TUNING.markDuration;
      }
    }
  }

  private triggerResonance(game: Game, islet: number): void {
    const c = RULE_TUNING.crystal;
    this.resonanceLock = c.resonanceLockout;
    this.resonanceSeq++;
    const isl = game.isletCenter(islet);
    if (islet === 1) this.hints.resonated = true;
    game.vfx.damageNumber(new Vector3(isl.x, game.world.heightAt(isl.x, isl.z) + 0.8, isl.z), 'RESONANCE!', 'reaction');
    game.vfx.burst('resonance', { x: isl.x, y: game.world.heightAt(isl.x, isl.z) + 0.8, z: isl.z } as never, {
      radius: isl.radius,
    });
    sfx(game, 'resonance', isl.x, isl.z, 1, 1);
    game.events.push({ type: 'resonance', x: isl.x, z: isl.z });
    game.shake(0.5);
    breakPlates(game, 'all');
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (e.state === 'dead' || e.state === 'purified') continue;
      if (dist(e.x, e.z, isl.x, isl.z) > isl.radius) continue;
      damageEnemy(game, e, c.resonanceDamage, null, 'resonance', {
        stagger: c.resonanceStagger,
        heavy: true,
        silentNumber: true,
        silentSound: true,
        silentDeath: true,
      });
    }
  }

  private hasResonanceTarget(game: Game, islet: number): boolean {
    const isl = game.isletCenter(islet);
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
      if (e.isBoss && (e as import('../entities.ts').BossState).invulnT > 0) continue;
      if (dist(e.x, e.z, isl.x, isl.z) <= isl.radius) return true;
    }
    return false;
  }

  private checkResonance(game: Game): void {
    if (this.resonanceLock > 0) return;
    const islet = game.islet;
    if (islet < 1 || islet > 4) return;
    let count = 0;
    let lit = 0;
    for (let i = 0; i < this.crystals.length; i++) {
      const cr = this.crystals[i]!;
      if (cr.islet !== islet) continue;
      count++;
      if (this.litT[i]! > 0) lit++;
    }
    if (count === 4 && lit === 4 && this.hasResonanceTarget(game, islet)) this.triggerResonance(game, islet);
  }

  protected updateLights(game: Game): void {
    const c = RULE_TUNING.crystal;
    const hero = game.activeHero();
    const max = c.maxLights;
    let count = 0;
    for (let i = 0; i < this.crystals.length; i++) {
      if (this.litT[i]! <= 0) continue;
      const cr = this.crystals[i]!;
      const d = dist(cr.x, cr.z, hero.x, hero.z);
      let pos: number;
      if (count < max) {
        pos = count;
        count++;
      } else {
        if (d >= this.lightDist[max - 1]!) continue;
        pos = max - 1;
      }
      while (pos > 0 && d < this.lightDist[pos - 1]!) {
        this.lightIdx[pos] = this.lightIdx[pos - 1]!;
        this.lightDist[pos] = this.lightDist[pos - 1]!;
        pos--;
      }
      this.lightIdx[pos] = i;
      this.lightDist[pos] = d;
    }
    const lights = this.lights;
    for (let i = 0; i < count; i++) {
      const cr = this.crystals[this.lightIdx[i]!]!;
      const slot = this.lightPool[i]!;
      slot.x = cr.x;
      slot.z = cr.z;
      slot.radius = this.lightRadius;
      slot.intensity = 1;
      lights[i] = slot;
    }
    lights.length = count;
  }

  update(game: Game, dt: number): void {
    this.gameRef = game;
    this.time += dt;
    const recharging = this.resonanceLock > 0;
    if (recharging) this.resonanceLock = Math.max(0, this.resonanceLock - dt);
    if (this.heroEchoCd > 0) this.heroEchoCd = Math.max(0, this.heroEchoCd - dt);
    const c = RULE_TUNING.crystal;
    for (let i = 0; i < this.crystals.length; i++) {
      if (this.echoCd[i]! > 0) this.echoCd[i] = Math.max(0, this.echoCd[i]! - dt);
      if (this.litT[i]! > 0) {
        this.litT[i] = Math.max(0, this.litT[i]! - dt);
        this.crystals[i]!.lit = this.litT[i]! > 0 ? this.litT[i]! / Math.max(0.001, this.litMax[i]!) : 0;
      }
    }
    const hero = game.activeHero();
    if (!hero.down) {
      for (let i = 0; i < this.crystals.length; i++) {
        const cr = this.crystals[i]!;
        if (dist(cr.x, cr.z, hero.x, hero.z) <= c.lightRange) this.lightCrystal(game, i, false);
      }
    }
    this.checkResonance(game);
    if (recharging && this.resonanceLock === 0 && this.hasResonanceTarget(game, game.islet)) {
      sfx(game, 'crystalChime', hero.x, hero.z, 0.9, 1.5);
    }
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const echo = this.echoes[i]!;
      if (this.time < echo.due) continue;
      const last = this.echoes.pop()!;
      if (i < this.echoes.length) this.echoes[i] = last;
      this.resolveEcho(game, echo);
    }
    this.hazards.update(game, dt);
    this.updateLights(game);
    game.world.setLights(this.lights);
  }
}

export function createCavesRule(): CavesRule {
  return new CavesRuleImpl();
}
