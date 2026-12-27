import type { TelegraphView } from '../../core/contracts.ts';
import { insideIslet } from '../../world/forest/layout.ts';
import { damageHero, sfx } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import type { MoonthiefBoss } from '../forest/moonthief.ts';
import { seeThroughTrick } from '../forest/moonthief.ts';
import { ForestRuleImpl } from '../forest/rule.ts';
import { heroLost } from '../senses.ts';
import type { Game } from '../sim.ts';
import type { AimProp, HitInfo } from '../stages/types.ts';
import { approachAngle, dist, mulberry32, yawFromDir } from '../util.ts';
import { HUNT } from './tuning.ts';

export const HUNT_HINTS = [
  'Shadows hunt you. Shade hides you, but only for a moment',
  'Strike out of the shade: every shadow near you bursts on your foe',
  'Dodge a shadow and it lies still. Strike it and it leaves shade behind',
] as const;

export interface Hunter {
  readonly id: number;
  x: number;
  z: number;
  /** Where it looks, as a yaw. */
  dir: number;
  /** 'sniff': it has lost the hero. 'rear': the marked circle is about to be bitten. 'dazed': a strike bursts it. */
  state: 'rise' | 'hunt' | 'sniff' | 'rear' | 'dazed' | 'gone';
  /** Seconds in this state. */
  t: number;
  /** Seconds it has hunted. */
  age: number;
  /** The circle it bites. */
  biteX: number;
  biteZ: number;
  /** It was burst, and did not just let go. */
  burst: boolean;
}

interface HunterBody extends Hunter {
  warning: TelegraphView | null;
}

interface HunterProp extends AimProp {
  x: number;
  z: number;
}

/** The second Shadow Forest: shadows hunt the hero, and shade hides nobody for long. */
export class HuntRule extends ForestRuleImpl {
  readonly hunters: HunterBody[] = [];
  bites = 0;
  scattered = 0;
  risen = 0;
  /** How often the true Moonthief was picked out of the three. */
  found = 0;
  private wait = 0;
  private wasFighting = false;
  private nextId = 1;
  private rng = mulberry32(0x4e3d);
  private readonly steps = HUNT_HINTS.map((text) => ({ text, done: false }));
  private readonly props: AimProp[] = [];
  private readonly ownProps: HunterProp[] = [];

  constructor() {
    super();
    this.hideTime = HUNT.hideTime;
    this.gazeSys.auto = false;
  }

  hintSteps(): readonly { text: string; done: boolean }[] {
    return this.steps;
  }

  urgentHint(game: Game): string | null {
    const boss = game.boss as MoonthiefBoss | null;
    return boss?.trick?.state === 'stand' ? 'Only one of the three carries the moon. Strike him!' : null;
  }

  override reset(game: Game): void {
    super.reset(game);
    this.wait = this.bites = this.scattered = this.risen = this.found = 0;
    this.wasFighting = false;
    this.nextId = 1;
    this.rng = mulberry32(0x4e3d);
    for (const s of this.steps) s.done = false;
    this.onAmbush((g, target) => this.gather(g, target));
  }

  override dispose(game: Game): void {
    this.dropAll();
    super.dispose(game);
  }

  private dropAll(): void {
    for (const h of this.hunters) h.warning?.destroy();
    this.hunters.length = 0;
  }

  private set(h: HunterBody, state: Hunter['state']): void {
    if (h.state === 'rear') {
      h.warning?.destroy();
      h.warning = null;
    }
    h.state = state;
    h.t = 0;
  }

  private clock(game: Game): number {
    const every = HUNT.again[Math.min(4, Math.max(1, game.islet)) - 1]!;
    return this.jarOpen(game.islet) ? every / 2 : every;
  }

  // --- where they come from ---

  raiseHunter(game: Game, x: number, z: number): void {
    const hero = game.activeHero();
    this.risen++;
    this.hunters.push({
      id: this.nextId++,
      x,
      z,
      dir: yawFromDir(hero.x - x, hero.z - z),
      state: 'rise',
      t: 0,
      age: 0,
      biteX: x,
      biteZ: z,
      burst: false,
      warning: null,
    });
    sfx(game, 'shadowHunt', x, z, 0.8, 1);
  }

  callOff(): void {
    for (const h of this.hunters) if (h.state !== 'gone') this.set(h, 'gone');
  }

  private raiseNearHero(game: Game): void {
    const hero = game.activeHero();
    const c = game.isletCenter(game.islet);
    const start = this.rng() * Math.PI * 2;
    let x = c.x;
    let z = c.z;
    for (let k = 0; k < 12; k++) {
      const a = start + (k * Math.PI) / 6;
      const px = hero.x + Math.sin(a) * HUNT.riseFrom;
      const pz = hero.z + Math.cos(a) * HUNT.riseFrom;
      if (!insideIslet(game.islet, px, pz, 1.2) || !game.world.isWalkable(px, pz)) continue;
      x = px;
      z = pz;
      break;
    }
    this.raiseHunter(game, x, z);
  }

  private mayRise(game: Game): boolean {
    if (game.director.state === 'combat') return game.islet >= 1 && game.islet <= 3;
    const boss = game.boss as MoonthiefBoss | null;
    // With the Moonthief one at a time, and never while he searches or stands in three places.
    return (
      game.islet === 4 &&
      !!boss?.search &&
      boss.phase >= 2 &&
      boss.state !== 'purified' &&
      boss.state !== 'dead' &&
      boss.search.state === 'none' &&
      boss.trick.state === 'none'
    );
  }

  private runClock(game: Game, dt: number): void {
    const on = this.mayRise(game);
    if (on && !this.wasFighting) this.wait = Math.max(this.wait, HUNT.firstAfter);
    if (!on && this.wasFighting && !game.boss) this.callOff();
    this.wasFighting = on;
    if (!on) return;
    let hunting = 0;
    for (const h of this.hunters) if (h.state !== 'gone') hunting++;
    if (hunting >= HUNT.most[Math.min(4, game.islet) - 1]!) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = this.clock(game);
    this.raiseNearHero(game);
  }

  // --- the hunt ---

  private crawl(h: HunterBody, x: number, z: number, speed: number, near: number, dt: number): void {
    const d = dist(h.x, h.z, x, z);
    if (d < 1e-3) return;
    h.dir = approachAngle(h.dir, yawFromDir(x - h.x, z - h.z), 7 * dt);
    const step = Math.min(Math.max(0, d - near), speed * dt);
    h.x += ((x - h.x) / d) * step;
    h.z += ((z - h.z) / d) * step;
  }

  private runHunter(game: Game, h: HunterBody, dt: number): void {
    const hero = game.activeHero();
    const lost = heroLost(game);
    h.t += dt;
    switch (h.state) {
      case 'rise':
        h.dir = approachAngle(h.dir, yawFromDir(hero.x - h.x, hero.z - h.z), 4 * dt);
        if (h.t >= HUNT.riseTime) this.set(h, 'hunt');
        return;
      case 'hunt': {
        if (lost) {
          this.set(h, 'sniff');
          return;
        }
        h.age += dt;
        const pace = Math.min(1, h.age / HUNT.speedUp);
        this.crawl(h, hero.x, hero.z, HUNT.speed + (HUNT.topSpeed - HUNT.speed) * pace, HUNT.reach * 0.6, dt);
        if (hero.down || dist(h.x, h.z, hero.x, hero.z) > HUNT.reach) return;
        this.set(h, 'rear');
        h.biteX = hero.x;
        h.biteZ = hero.z;
        h.warning = game.vfx.telegraph({ kind: 'circle', x: hero.x, z: hero.z, radius: HUNT.biteRadius }, true);
        h.warning.setProgress(0);
        sfx(game, 'warn', h.x, h.z, 0.5, 1.25);
        return;
      }
      case 'sniff':
        if (!lost) {
          this.set(h, 'hunt');
          return;
        }
        this.crawl(h, lost.x, lost.z, HUNT.sniffSpeed, 0.9 + (h.id % 3) * 0.3, dt);
        if (h.t < HUNT.giveUp) return;
        this.steps[0]!.done = true;
        this.letGo(game, h, false);
        return;
      case 'rear':
        h.warning?.setProgress(Math.min(1, h.t / HUNT.rearTime));
        if (h.t >= HUNT.rearTime) this.bite(game, h);
        return;
      case 'dazed':
        if (h.t < HUNT.dazed) return;
        h.age = 0;
        this.set(h, 'hunt');
        return;
    }
  }

  private bite(game: Game, h: HunterBody): void {
    const hero = game.activeHero();
    h.x = h.biteX;
    h.z = h.biteZ;
    game.vfx.burst('shadeBurst', { x: h.x, y: 0.4, z: h.z } as never, { radius: HUNT.biteRadius });
    sfx(game, 'swing3', h.x, h.z, 0.6, 1.3);
    if (!hero.down && dist(hero.x, hero.z, h.biteX, h.biteZ) <= HUNT.biteRadius + hero.radius * 0.5) {
      const l = dist(hero.x, hero.z, h.biteX, h.biteZ) || 1;
      const result = damageHero(game, hero, HUNT.damage, 'hunter', {
        dirX: (hero.x - h.biteX) / l,
        dirZ: (hero.z - h.biteZ) / l,
        knockback: HUNT.knockback,
      });
      if (result === 'hit' || result === 'down' || result === 'stoneheart') {
        this.bites++;
        this.letGo(game, h, false);
        return;
      }
    }
    this.set(h, 'dazed');
  }

  private letGo(game: Game, h: HunterBody, burst: boolean): void {
    h.burst = burst;
    this.set(h, 'gone');
    this.wait = Math.max(this.wait, this.clock(game));
    if (!burst) return;
    this.scattered++;
    game.vfx.burst('shadeBurst', { x: h.x, y: 0.5, z: h.z } as never, { radius: 1.8 });
    sfx(game, 'hide', h.x, h.z, 0.7, 1.4);
  }

  // --- what the heroes do to them ---

  /** An ambush throws every shadow around the hero at whoever it struck. */
  private gather(game: Game, target: EnemyState): void {
    const hero = game.activeHero();
    let any = false;
    for (const h of this.hunters) {
      if (h.state === 'gone' || dist(h.x, h.z, hero.x, hero.z) > HUNT.gather) continue;
      any = true;
      this.letGo(game, h, true);
      if (target.state === 'dead' || target.state === 'purified') continue;
      this.hurt(game, target, HUNT.gatherDamage, target.x - h.x, target.z - h.z);
    }
    if (any) this.steps[1]!.done = true;
  }

  override onStrike(game: Game, x: number, z: number, radius: number, damage: number, hit: HitInfo): boolean {
    let struck = super.onStrike(game, x, z, radius, damage, hit);
    if (!hit.heroHit) return struck;
    const light = game.activeHero().element === 'light';
    for (const h of this.hunters) {
      if (h.state === 'gone' || h.state === 'rise' || dist(x, z, h.x, h.z) > radius + HUNT.radius) continue;
      if (h.state === 'dazed') {
        // The blow that stopped it does not burst it as well.
        if (h.t < 0.15) continue;
        struck = true;
        this.steps[2]!.done = true;
        this.letGo(game, h, true);
        this.openShade(game, h.x, h.z, 'kit', { seconds: HUNT.shadeTime });
      } else if (light) {
        struck = true;
        this.set(h, 'dazed');
        game.vfx.burst('lightBurst', { x: h.x, y: 0.5, z: h.z } as never, { radius: 1.2 });
      }
    }
    return struck;
  }

  override onHeroHit(game: Game, e: EnemyState, hit: HitInfo, killed: boolean): void {
    super.onHeroHit(game, e, hit, killed);
    if (hit.heroHit && !killed && seeThroughTrick(game, e)) this.found++;
  }

  override aimProps(game: Game, ability = false): readonly AimProp[] {
    this.props.length = 0;
    for (const p of super.aimProps(game, ability)) this.props.push(p);
    let k = 0;
    for (const h of this.hunters) {
      if (h.state !== 'dazed') continue;
      const p = (this.ownProps[k++] ??= {
        id: -920000 - k,
        x: 0,
        z: 0,
        radius: HUNT.radius,
        hoverY: 0,
        reluctance: 1,
      });
      p.x = h.x;
      p.z = h.z;
      this.props.push(p);
    }
    return this.props;
  }

  strikeFactor(game: Game): number {
    return game.boss ? HUNT.bossStrike : HUNT.strike;
  }

  // --- every step ---

  override update(game: Game, dt: number): void {
    if (game.mode === 'playing') {
      this.runClock(game, dt);
      for (let i = this.hunters.length - 1; i >= 0; i--) {
        const h = this.hunters[i]!;
        this.runHunter(game, h, dt);
        if (h.state === 'gone' && h.t >= HUNT.fade) this.hunters.splice(i, 1);
      }
    }
    super.update(game, dt);
  }

  override onArenaCleared(game: Game, islet: number): void {
    super.onArenaCleared(game, islet);
    this.callOff();
  }

  override onBossFreed(game: Game): void {
    super.onBossFreed(game);
    this.callOff();
  }
}

export function getHuntRule(game: { rule: unknown }): HuntRule | null {
  return game.rule instanceof HuntRule ? game.rule : null;
}
