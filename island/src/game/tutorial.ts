import type { ComboId } from './tuning.ts';
import type { TelegraphView, TutorialStepId, TutorialView } from '../core/contracts.ts';
import type { EnemyState } from './entities.ts';
import { setAnim } from './entities.ts';
import type { Game } from './sim.ts';
import { PLAYABLES, TUNING } from './tuning.ts';
import { dist, yawFromDir } from './util.ts';

export interface TutorialHooks {
  onView: (view: TutorialView | null) => void;
  onFinished: (skipped: boolean) => void;
}

interface Marker {
  x: number;
  z: number;
  reached: boolean;
  view: TelegraphView | null;
}

const STEPS: readonly TutorialStepId[] = ['move', 'attack', 'abilities', 'swap', 'dodge', 'react', 'tame'];
function stemHpStep(step: TutorialStepId): boolean {
  return step === 'attack' || step === 'abilities' || step === 'react';
}
/** Health left on the practice foe after each of the player's hits. */
const PRACTICE_HP = [1, 0.74, 0.47, 0.2];
export const TUTORIAL_GOALS: Record<TutorialStepId, number> = {
  move: 2,
  attack: 6,
  abilities: 2,
  swap: 2,
  dodge: 1,
  react: 3,
  tame: 2,
};

export class Tutorial {
  readonly steps = STEPS;
  stepIndex = 0;
  progress = 0;
  done = false;
  doneT = 0;
  active = true;

  private game: Game;
  private hooks: TutorialHooks;
  private markers: Marker[] = [];
  private training: EnemyState | null = null;
  private span: TelegraphView | null = null;
  private spanT = 0;
  private spanPhase: 'idle' | 'telegraph' | 'pause' = 'idle';
  private spanDur = 0;
  private qUsed = false;
  private eUsed = false;
  private swapFrom = 0;
  private tamedTraining = false;
  /** Combos set off in the react lesson, and whether the player has struck since the last one. */
  private found: ComboId[] = [];
  private struck = false;
  private practiceHits = 0;
  private nextFoeT = 0;
  private cleaned = false;
  private lastKey = '';
  private onHit: (e: EnemyState, amount: number, heavy: boolean, source: string) => void;
  private onAbility: (hero: import('./entities.ts').HeroState, slot: 'q' | 'e') => void;
  private onTame: (e: EnemyState) => void;
  private onReaction: (e: EnemyState, combo: ComboId) => void;

  constructor(game: Game, hooks: TutorialHooks) {
    this.game = game;
    this.hooks = hooks;
    this.onHit = (e, _amount, _heavy, source) => {
      if (!this.active || this.done || e !== this.training) return;
      const step = this.steps[this.stepIndex];
      if (step === 'attack') {
        // The last tick of the lesson is a charged attack, for a team that has one.
        const cap = this.wantsCharge() && source !== 'charged' ? TUTORIAL_GOALS.attack - 1 : TUTORIAL_GOALS.attack;
        this.progress = Math.max(this.progress, Math.min(cap, this.progress + 1));
      } else if (step === 'react' && source !== 'swap') this.struck = true;
      else if (step === 'tame') this.practiceHits++;
    };
    this.onAbility = (_hero, slot) => {
      if (!this.active || this.done) return;
      if (this.steps[this.stepIndex] !== 'abilities') return;
      if (slot === 'q') this.qUsed = true;
      else this.eUsed = true;
      this.progress = (this.qUsed ? 1 : 0) + (this.eUsed ? 1 : 0);
    };
    this.onTame = (e) => {
      if (!this.active) return;
      if (e === this.training || this.game.trainingEnemy === e) {
        if (this.game.trainingEnemy === e) this.game.trainingEnemy = null;
        if (this.steps[this.stepIndex] !== 'tame') return;
        this.progress++;
        if (this.progress >= TUTORIAL_GOALS.tame) {
          this.tamedTraining = true;
          // Practice does not raise a friend's level.
          for (const a of this.game.assists) a.level = 1;
        } else {
          this.training = null;
          this.practiceHits = 0;
          this.nextFoeT = TUNING.tutorial.nextFoe;
        }
      }
    };
    this.onReaction = (e, combo) => {
      if (!this.active || this.done) return;
      if (this.steps[this.stepIndex] !== 'react' || e !== this.training || !this.struck) return;
      this.struck = false;
      if (!this.found.includes(combo)) this.found.push(combo);
      this.progress = Math.min(TUTORIAL_GOALS.react, this.found.length);
    };
    game.tutorial = this;
    game.noHeroDown = true;
    game.trainingAllowWaver = false;
    game.onHeroHitEnemy = this.onHit;
    game.onAbilityUsed = this.onAbility;
    game.onTame = this.onTame;
    game.onReaction = this.onReaction;
    this.setupStep();
  }

  debugInfo(): {
    stepIndex: number;
    step: TutorialStepId;
    goal: number;
    progress: number;
    done: boolean;
    markers: { x: number; z: number; reached: boolean }[];
    spanPhase: string;
    spanT: number;
    spanDur: number;
    training: {
      x: number;
      z: number;
      wavering: boolean;
      hp: number;
      mark: string | null;
      markT: number;
      tameProgress: number;
    } | null;
    tamedTraining: boolean;
  } {
    return {
      stepIndex: this.stepIndex,
      step: this.steps[this.stepIndex]!,
      goal: this.goal(),
      progress: this.progress,
      done: this.done,
      markers: this.markers.map((m) => ({ x: m.x, z: m.z, reached: m.reached })),
      spanPhase: this.spanPhase,
      spanT: this.spanT,
      spanDur: this.spanDur,
      training: this.training
        ? {
            x: this.training.x,
            z: this.training.z,
            wavering: this.training.wavering,
            hp: this.training.hp,
            mark: this.training.mark,
            markT: this.training.markT,
            tameProgress: this.training.tameProgress,
          }
        : null,
      tamedTraining: this.tamedTraining,
    };
  }

  private wantsCharge(): boolean {
    return this.game.frame.hold !== 'chain' && !!PLAYABLES[this.game.activeHero().id].charged;
  }

  private goal(): number {
    return TUTORIAL_GOALS[this.steps[this.stepIndex]!];
  }

  private view(): TutorialView {
    return {
      step: this.steps[this.stepIndex]!,
      index: this.stepIndex,
      total: STEPS.length,
      progress: Math.min(this.goal(), this.progress),
      goal: this.goal(),
      done: this.done,
      charge: this.steps[this.stepIndex] === 'attack' && this.progress === this.goal() - 1 && this.wantsCharge(),
      found: [...this.found],
    };
  }

  private emit(force = false): void {
    const v = this.view();
    const key = `${v.step}|${v.progress}|${v.goal}|${v.done ? 1 : 0}`;
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    this.hooks.onView(v);
  }

  private markersIntro(): void {
    const hero = this.game.activeHero();
    const spots = [
      { x: hero.x - 2.1, z: hero.z - 2.2 },
      { x: hero.x + 2.1, z: hero.z - 2.2 },
    ];
    this.markers = spots.map((s) => {
      const p = this.game.findSpawnPos(s.x, s.z, 0.4);
      const view = this.game.vfx.telegraph(
        { kind: 'circle', x: p.x, z: p.z, radius: TUNING.tutorial.markerRadius },
        false,
        0x7c5cfc
      );
      view.setProgress(0.65);
      return { x: p.x, z: p.z, reached: false, view };
    });
  }

  private desiredEnemyPos(): { x: number; z: number } {
    const hero = this.game.activeHero();
    const a = hero.yaw;
    const want = this.steps[this.stepIndex] === 'tame' ? 2.0 : 2.6;
    return this.game.findSpawnPos(hero.x + Math.sin(a) * want, hero.z + Math.cos(a) * want, 1.5);
  }

  private spawnTraining(): EnemyState {
    const pos = this.desiredEnemyPos();
    const e = this.game.spawnEnemy('fernhop', pos.x, pos.z);
    e.graceT = 0;
    e.state = 'stunned';
    e.stunT = 1e9;
    e.attackCd = 1e9;
    e.waverUsed = true;
    e.wavering = false;
    e.vx = 0;
    e.vz = 0;
    this.training = e;
    this.game.trainingEnemy = e;
    return e;
  }

  private ensureTraining(): EnemyState {
    const step = this.steps[this.stepIndex]!;
    if (step === 'move') {
      return this.training as EnemyState;
    }
    const hero = this.game.activeHero();
    let e = this.training;
    const alive = e && this.game.enemies.includes(e) && e.state !== 'dead' && e.state !== 'purified';
    if (step === 'tame' && this.tamedTraining) {
      return e as EnemyState;
    }
    if (!alive) {
      e = this.spawnTraining();
    } else if (e && dist(e.x, e.z, hero.x, hero.z) > 4.5) {
      const pos = this.desiredEnemyPos();
      e.x = pos.x;
      e.z = pos.z;
      e.prevX = pos.x;
      e.prevZ = pos.z;
    }
    const t = e!;
    t.graceT = 0;
    t.vx = 0;
    t.vz = 0;
    t.attackCd = 1e9;
    t.attackKind = null;
    if (t.telegraph) {
      t.telegraph.destroy();
      t.telegraph = null;
    }
    t.yaw = yawFromDir(hero.x - t.x, hero.z - t.z);
    if (step === 'tame' && this.progress > 0 && this.practiceHits < PRACTICE_HP.length - 1) {
      t.state = 'stunned';
      t.stunT = 1e9;
      t.wavering = false;
      t.waverUsed = true;
      t.hp = t.maxHp * PRACTICE_HP[this.practiceHits]!;
      if (t.anim.name !== 'stun') setAnim(t.anim, 'stun', 0.5);
    } else if (step === 'tame') {
      if (!this.tamedTraining) {
        t.state = 'waver';
        t.waverUsed = true;
        t.wavering = true;
        t.waverT = 1e9;
        t.hp = Math.min(t.hp, Math.max(1, Math.floor(t.maxHp * 0.2)));
        if (t.anim.name !== 'stun') setAnim(t.anim, 'stun', 0.5);
      }
    } else {
      t.state = 'stunned';
      t.stunT = 1e9;
      t.wavering = false;
      t.waverUsed = true;
      if (stemHpStep(step)) t.hp = t.maxHp;
      if (step === 'swap') {
        // reactions belong to a later lesson
        t.mark = null;
        t.markT = 0;
      }
      if (step !== 'dodge' && t.anim.name !== 'stun') setAnim(t.anim, 'stun', 0.5);
    }
    this.game.trainingEnemy = t;
    return t;
  }

  private setupStep(): void {
    this.progress = 0;
    this.done = false;
    this.doneT = 0;
    const step = this.steps[this.stepIndex]!;
    if (step === 'move') {
      if (this.markers.length === 0) this.markersIntro();
      this.training = null;
      this.game.trainingEnemy = null;
    } else if (step === 'attack') {
      if (this.training) {
        // reuse the live training enemy when entering the attack lesson
        this.ensureTraining();
      }
      const e = this.training ?? this.ensureTraining();
      e.hp = e.maxHp;
      e.mark = null;
      e.markT = 0;
    } else if (step === 'abilities') {
      const h = this.game.activeHero();
      this.qUsed = h.cooldowns.q > 0;
      this.eUsed = h.cooldowns.e > 0;
      this.progress = (this.qUsed ? 1 : 0) + (this.eUsed ? 1 : 0);
      const e = this.ensureTraining();
      e.hp = e.maxHp;
      e.mark = null;
      e.markT = 0;
    } else if (step === 'swap') {
      this.swapFrom = this.game.activeIndex;
      this.ensureTraining();
    } else if (step === 'dodge') {
      this.ensureTraining();
      this.spanPhase = 'idle';
      this.spanT = 0;
      if (this.span) {
        this.span.destroy();
        this.span = null;
      }
    } else if (step === 'react') {
      for (const h of this.game.heroes) h.cooldowns.swap = 0;
      this.found = [];
      this.struck = false;
      const e = this.ensureTraining();
      e.hp = e.maxHp;
      e.waverUsed = true;
      e.wavering = false;
    } else if (step === 'tame') {
      const pos = this.desiredEnemyPos();
      const e = this.ensureTraining();
      const d = dist(e.x, e.z, pos.x, pos.z);
      if (d > 3.5 && d < 99) {
        e.x = pos.x;
        e.z = pos.z;
        e.prevX = pos.x;
        e.prevZ = pos.z;
      }
      e.hp = Math.max(1, Math.floor(e.maxHp * 0.2));
      e.state = 'waver';
      e.wavering = true;
      e.waverT = 1e9;
      e.tameProgress = 0;
    }
    this.emit(true);
  }

  beforeStep(_dt: number): void {
    if (!this.active || this.cleaned) return;
    for (const h of this.game.heroes) {
      if (!h.down) h.hp = h.maxHp;
    }
    const step = this.steps[this.stepIndex]!;
    if (step === 'move') return;
    if (step === 'tame' && (this.tamedTraining || this.nextFoeT > 0)) return;
    if (step === 'react') {
      for (const h of this.game.heroes) h.cooldowns.swap = Math.min(h.cooldowns.swap, TUNING.tutorial.swapWait);
    }
    const e = this.ensureTraining();
    if (!e) return;
    if (this.done) {
      e.vx = 0;
      e.vz = 0;
    }
  }

  afterStep(dt: number): void {
    if (!this.active || this.cleaned) return;
    const game = this.game;
    if (this.done) {
      this.doneT += dt;
      if (this.doneT >= this.doneHold()) this.advance();
      return;
    }
    const step = this.steps[this.stepIndex]!;
    const hero = game.activeHero();
    if (step === 'move') {
      for (const m of this.markers) {
        if (m.reached) continue;
        if (dist(hero.x, hero.z, m.x, m.z) <= TUNING.tutorial.markerReach) {
          m.reached = true;
          if (m.view) {
            m.view.destroy();
            m.view = null;
          }
          game.vfx.burst('lightBurst', { x: m.x, y: game.world.heightAt(m.x, m.z) + 0.4, z: m.z } as never, {
            radius: TUNING.tutorial.markerRadius,
            color: 0x7c5cfc,
          });
          game.audio.play('uiPick', { x: m.x, z: m.z, gain: 0.5, pitch: 1.15 });
          this.progress++;
        }
      }
    } else if (step === 'abilities') {
      if (hero.cooldowns.q > 0) this.qUsed = true;
      if (hero.cooldowns.e > 0) this.eUsed = true;
      const used = (this.qUsed ? 1 : 0) + (this.eUsed ? 1 : 0);
      if (used !== this.progress) this.progress = used;
    } else if (step === 'swap') {
      if (game.activeIndex !== this.swapFrom) {
        this.swapFrom = game.activeIndex;
        this.progress++;
      }
    } else if (step === 'dodge') {
      const e = this.training;
      if (this.spanPhase === 'idle') {
        const center = game.findSpawnPos(hero.x, hero.z, 0.2);
        this.span = game.vfx.telegraph({ kind: 'circle', x: center.x, z: center.z, radius: 2.0 }, true);
        this.span.setProgress(0);
        this.spanT = 0;
        this.spanDur = TUNING.tutorial.dodgeTelegraph;
        this.spanPhase = 'telegraph';
        if (e) setAnim(e.anim, 'windup', this.spanDur);
      } else if (this.spanPhase === 'telegraph') {
        this.spanT += dt;
        const p = Math.min(1, this.spanT / this.spanDur);
        this.span?.setProgress(p);
        if (p >= 1 - TUNING.tutorial.dodgeWindowBefore / this.spanDur && hero.dodgeActive) {
          this.progress = 1;
        }
        if (this.spanT >= this.spanDur) {
          this.span?.destroy();
          this.span = null;
          const py = game.world.heightAt(hero.x, hero.z);
          game.vfx.burst('earthBurst', { x: hero.x, y: py + 0.25, z: hero.z } as never, { radius: 2.0 });
          game.vfx.burst('dust', { x: hero.x, y: py + 0.2, z: hero.z } as never, { radius: 2.0 });
          game.audio.play('warn', { x: hero.x, z: hero.z, gain: 0.35, pitch: 1.2 });
          if (e) setAnim(e.anim, 'attack1', 0.4);
          this.spanPhase = 'pause';
          this.spanT = 0;
          if (hero.dodgeActive) this.progress = 1;
        }
      } else {
        this.spanT += dt;
        if (this.spanT <= TUNING.tutorial.dodgeWindowAfter && hero.dodgeActive) this.progress = 1;
        if (this.spanT >= TUNING.tutorial.dodgePause) {
          this.spanPhase = 'idle';
          if (e) {
            e.anim.name = 'stun';
            e.anim.seq++;
          }
        }
      }
    }
    if (this.nextFoeT > 0) this.nextFoeT -= dt;
    if (this.progress >= this.goal()) this.completeStep();
    else this.emit();
  }

  private doneHold(): number {
    const step = this.steps[this.stepIndex];
    return step === 'react' || step === 'tame' ? TUNING.tutorial.doneHoldLong : TUNING.tutorial.doneHold;
  }

  private completeStep(): void {
    if (this.done) return;
    this.done = true;
    this.doneT = 0;
    this.progress = this.goal();
    if (this.span) {
      this.span.destroy();
      this.span = null;
    }
    this.spanPhase = 'idle';
    this.game.audio.play('tutorialStep', { gain: 0.7, pitch: 1 });
    this.emit();
  }

  private advance(): void {
    if (this.stepIndex + 1 >= this.steps.length) {
      this.finish(false);
      return;
    }
    this.stepIndex++;
    this.setupStep();
  }

  private cleanup(): void {
    if (this.cleaned) return;
    this.cleaned = true;
    this.active = false;
    const game = this.game;
    for (const m of this.markers) {
      if (m.view) {
        m.view.destroy();
        m.view = null;
      }
    }
    this.markers.length = 0;
    if (this.span) {
      this.span.destroy();
      this.span = null;
    }
    const e = this.training;
    if (e && game.enemies.includes(e) && e.state !== 'dead') {
      e.state = 'dead';
      const idx = game.enemies.indexOf(e);
      if (idx >= 0) game.enemies.splice(idx, 1);
      const py = game.world.heightAt(e.x, e.z);
      game.vfx.burst('dust', { x: e.x, y: py + 0.4, z: e.z } as never, { radius: 1.4 });
    }
    this.training = null;
    game.trainingEnemy = null;
    game.trainingAllowWaver = false;
    game.noHeroDown = false;
    if (game.onHeroHitEnemy === this.onHit) game.onHeroHitEnemy = null;
    if (game.onAbilityUsed === this.onAbility) game.onAbilityUsed = null;
    if (game.onTame === this.onTame) game.onTame = null;
    if (game.onReaction === this.onReaction) game.onReaction = null;
    if (game.tutorial === this) game.tutorial = null;
    this.hooks.onView(null);
  }

  private finish(skipped: boolean): void {
    if (!this.active) return;
    this.cleanup();
    this.hooks.onFinished(skipped);
  }

  skip(): void {
    if (!this.active) return;
    this.finish(true);
  }

  dispose(): void {
    if (this.cleaned) return;
    this.cleanup();
  }
}
