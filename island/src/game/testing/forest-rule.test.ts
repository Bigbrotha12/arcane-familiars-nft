import { describe, expect, it } from 'vitest';
import { FOREST_SHADES, insideIslet } from '../../world/forest/layout.ts';
import { damageEnemy, damageHero, triggerReaction, triggerSteamAt } from '../combat.ts';
import {
  ambushArmed,
  ambushCharge,
  burstAllShades,
  burstShade,
  heroHidden,
  heroVeiled,
  onAmbush,
  openShade,
  setSearching,
  shadeAt,
  shadeHud,
} from '../forest/shared.ts';
import type { Shade } from '../forest/shared.ts';
import { heroLost, heroSeenAt } from '../senses.ts';
import { FIXED_DT } from '../tuning.ts';
import { mulberry32 } from '../util.ts';
import { makeGame, step } from './helpers.ts';
import { SOLIDS, dummy, hideIn, makeForest, moveHero, old, run } from './forest-rule-harness.ts';
import type { ForestHarness } from './forest-rule-harness.ts';

const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

function heroHit(h: ForestHarness, e: ReturnType<typeof dummy>, castId: number, amount = 1): void {
  damageEnemy(h.game, e, amount, null, 'melee', { heroHit: true, castId, dirX: 1, dirZ: 0 });
}

function byKind(h: ForestHarness, kind: Shade['kind']): Shade[] {
  return h.rule.shades.filter((s) => s.kind === kind && (s.state === 'open' || s.state === 'opening'));
}

function centre(h: ForestHarness): { x: number; z: number } {
  return h.game.isletCenter(h.game.islet);
}

describe('shade', () => {
  it('opens 3 m behind the enemy a reaction hit, along the blow, 0.3 s later, for 8 s', () => {
    const h = makeForest();
    const c = centre(h);
    moveHero(h, c.x, c.z + 6);
    const e = dummy(h, c.x, c.z);
    e.mark = 'fire';
    e.markT = 5;
    damageEnemy(h.game, e, 1, 'water', 'melee', { heroHit: true, castId: 9, dirX: 1, dirZ: 0 });
    h.game.stepFixed(FIXED_DT);
    const s = byKind(h, 'combo')[0]!;
    expect(s.x).toBeCloseTo(c.x + 3, 1);
    expect(s.z).toBeCloseTo(c.z, 1);
    expect(s.radius).toBe(2.1);
    expect(s.state).toBe('opening');
    run(h, 0.27);
    expect(s.state).toBe('opening');
    run(h, 0.05);
    expect(s.state).toBe('open');
    expect(h.game.events.some((ev) => ev.type === 'shadeOpen' && ev.x === s.x)).toBe(true);
    run(h, 7.9);
    expect(s.state).toBe('open');
    run(h, 0.15);
    expect(s.state).toBe('sinking');
    run(h, 1);
    expect(h.rule.shades).not.toContain(s);
  });

  it('lies behind it as the hero sees it when the reaction had no direction, one per blow', () => {
    const h = makeForest();
    const c = centre(h);
    moveHero(h, c.x, c.z + 4);
    dummy(h, c.x, c.z);
    dummy(h, c.x + 1, c.z);
    triggerSteamAt(h.game, c.x, c.z, 3);
    h.game.stepFixed(FIXED_DT);
    const open = byKind(h, 'combo');
    expect(open).toHaveLength(1);
    expect(open[0]!.z).toBeCloseTo(c.z - 3, 1);
  });

  it('keeps three at most, the oldest goes first, never the one that hides the hero', () => {
    const h = makeForest();
    const c = centre(h);
    moveHero(h, c.x, c.z + 7);
    const at = (k: number) =>
      openShade(h.game, c.x + Math.sin(k * 1.57) * 4.5, c.z + Math.cos(k * 1.57) * 4.5, 'kit', { radius: 1 })!;
    const first = at(0);
    const second = at(1);
    at(2);
    at(3);
    expect(first.state).toBe('sinking');
    expect(byKind(h, 'kit')).toHaveLength(3);
    hideIn(h, second);
    openShade(h.game, c.x, c.z, 'kit', { radius: 1 });
    expect(second.state).toBe('open');
    expect(byKind(h, 'kit')).toHaveLength(3);
  });

  it('is never off the ground or over another by more than a third, from ten thousand places', () => {
    const rng = mulberry32(99);
    for (const islet of [1, 2, 3, 4]) {
      const h = makeForest(islet);
      for (let i = 0; i < 4; i++) h.world.setBridgeOpenImmediate(i);
      const c = h.game.isletCenter(islet);
      const R = c.radius;
      for (let i = 0; i < 2500; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * R;
        const d = rng() * Math.PI * 2;
        moveHero(h, c.x + Math.sin(a) * r - Math.sin(d), c.z + Math.cos(a) * r - Math.cos(d));
        const target = { id: 5, x: c.x + Math.sin(a) * r, z: c.z + Math.cos(a) * r } as never;
        h.rule.onReactionEnd!(h.game, target);
        h.rule.update(h.game, FIXED_DT);
        const s = byKind(h, 'combo').at(-1)!;
        expect(s).toBeDefined();
        let bad = !insideIslet(islet, s.x, s.z, s.radius - 1e-6);
        for (let k = 0; k < 40; k++) {
          const ang = (k / 40) * Math.PI * 2;
          bad ||= !h.world.isWalkable(s.x + Math.sin(ang) * s.radius * 0.99, s.z + Math.cos(ang) * s.radius * 0.99);
        }
        bad ||= SOLIDS.some((o) => gap(o, s) < o.r + s.radius - 1e-6);
        for (const o of h.rule.shades) {
          if (o === s || (o.state !== 'open' && o.state !== 'opening')) continue;
          bad ||= o.radius + s.radius - gap(o, s) > (2 * Math.min(o.radius, s.radius)) / 3 + 1e-6;
        }
        if (bad) throw new Error(`bad shade at ${s.x}, ${s.z} on clearing ${islet}`);
        h.game.events.length = 0;
      }
    }
  }, 60_000);

  it('has old shades at their places: one at the start, two in every arena, back 12 s after use', () => {
    for (const islet of [0, 1, 2, 3, 4]) {
      const h = makeForest(islet);
      const olds = h.rule.shades.filter((s) => s.kind === 'old');
      expect(olds.map((s) => [s.x, s.z])).toEqual(
        FOREST_SHADES.filter((s) => s.islet === islet).map((s) => [s.x, s.z])
      );
      expect(olds).toHaveLength(islet === 0 ? 1 : 2);
    }
    const h = makeForest();
    const s = old(h);
    burstShade(h.game, s);
    run(h, 11.9);
    expect(s.state).not.toBe('open');
    expect(s.left).toBeGreaterThan(0.9);
    run(h, 0.8);
    expect(s.state).toBe('open');
  });

  it('opens under the hero after a perfect dodge, at most every 4 s', () => {
    const h = makeForest();
    const c = centre(h);
    moveHero(h, c.x, c.z);
    const dodge = (): void => {
      const hero = h.game.activeHero();
      hero.dodgeActive = true;
      hero.dodgeT = 0.01;
      hero.dodgePerfectDone = false;
      expect(damageHero(h.game, hero, 5, 'test')).toBe('perfect');
      hero.dodgeActive = false;
    };
    dodge();
    const s = byKind(h, 'dodge')[0]!;
    expect(gap(s, c)).toBeLessThan(0.01);
    expect(s.state).toBe('open');
    moveHero(h, c.x - 5, c.z);
    dodge();
    expect(byKind(h, 'dodge')).toHaveLength(1);
    run(h, 4.05);
    dodge();
    expect(byKind(h, 'dodge')).toHaveLength(2);
  });

  it('does not exist elsewhere: every helper is harmless in another stage', () => {
    const h = makeGame();
    expect(openShade(h.game, 0, 0, 'kit')).toBeNull();
    expect(shadeAt(h.game, 0, 0)).toBeNull();
    expect(heroHidden(h.game) || heroVeiled(h.game) || ambushArmed(h.game)).toBe(false);
    expect(ambushCharge(h.game)).toBe(0);
    expect(shadeHud(h.game)).toBeNull();
    burstAllShades(h.game);
    setSearching(h.game, true);
    onAmbush(h.game, () => {})();
    step(h.game, 0.1);
  });
});

describe('hiding', () => {
  it('starts 0.2 s after stepping in and sends everybody to the spot', () => {
    const h = makeForest();
    const s = old(h);
    moveHero(h, s.x + 1, s.z);
    run(h, 0.18);
    expect(h.rule.hide.state).toBe('entering');
    expect(heroLost(h.game)).toBeNull();
    run(h, 0.06);
    expect(heroHidden(h.game)).toBe(true);
    expect(heroLost(h.game)).toMatchObject({ quiet: true, by: 'shade' });
    moveHero(h, s.x - 1, s.z);
    run(h, 0.5);
    expect(heroSeenAt(h.game).x).toBeCloseTo(s.x + 1, 5);
    expect(h.game.events.filter((e) => e.type === 'hide')).toHaveLength(1);
    expect(h.audio.count('hide')).toBe(1);
  });

  it('ends after 3 s: the shade sinks and nobody hides again for 2.5 s', () => {
    const h = makeForest();
    const s = old(h);
    hideIn(h, s, 2.9);
    expect(heroHidden(h.game)).toBe(true);
    run(h, 0.15);
    expect(h.rule.hide.state).toBe('lockout');
    expect(heroVeiled(h.game)).toBe(false);
    expect(heroLost(h.game)).toBeNull();
    expect(s.state).toBe('sinking');
    const next = openShade(h.game, s.x - 6, s.z, 'kit')!;
    moveHero(h, next.x, next.z);
    run(h, 2.3);
    expect(h.rule.hide.state).toBe('lockout');
    expect(next.state).toBe('open');
    run(h, 0.45);
    expect(h.rule.hide.state).toBe('hidden');
  });

  it('keeps 1.2 s of grace and veil after stepping out, then locks for 2.5 s; a used shade rests, a brief one stays', () => {
    const h = makeForest();
    const s = old(h);
    hideIn(h, s, 1.1);
    moveHero(h, s.x + 5, s.z);
    run(h, 0.05);
    expect(h.rule.hide.state).toBe('grace');
    expect(s.state).toBe('sinking');
    expect(heroHidden(h.game)).toBe(false);
    expect(heroVeiled(h.game)).toBe(true);
    expect(heroLost(h.game)).toBeNull();
    expect(ambushCharge(h.game)).toBe(1);
    run(h, 1.1);
    expect(heroVeiled(h.game)).toBe(true);
    run(h, 0.1);
    expect(heroVeiled(h.game)).toBe(false);
    expect(ambushCharge(h.game)).toBe(0);
    expect(h.rule.hide.state).toBe('lockout');
    const next = h.rule.shades.find((o) => o.kind === 'old' && o.id !== s.id && o.state === 'open')!;
    moveHero(h, next.x, next.z);
    run(h, 2.4);
    expect(heroHidden(h.game)).toBe(false);
    run(h, 0.4);
    expect(heroHidden(h.game)).toBe(true);
  });

  it('an old shade left within a second stays open', () => {
    const h = makeForest();
    const s = old(h);
    hideIn(h, s, 0.5);
    moveHero(h, s.x + 5, s.z);
    run(h, 0.05);
    expect(s.state).toBe('open');
  });

  it('goes on through a swap', () => {
    const h = makeForest();
    hideIn(h, old(h), 0.5);
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
    expect(h.game.activeIndex).toBe(1);
    run(h, 0.6);
    expect(heroHidden(h.game)).toBe(true);
    expect(ambushCharge(h.game)).toBe(1);
  });

  it('never hides between arenas or after the end', () => {
    const h = makeForest();
    const s = old(h);
    hideIn(h, s, 0.5);
    h.game.director.state = 'cleared';
    h.rule.onArenaCleared!(h.game, 1);
    expect(h.rule.hide.state).toBe('seen');
    expect(openShade(h.game, s.x, s.z, 'kit')).toBeNull();
    run(h, 2);
    expect(h.rule.shades).toHaveLength(0);
    expect(heroLost(h.game)).toBeNull();

    const w = makeForest();
    hideIn(w, old(w), 0.5);
    w.game.mode = 'victory';
    w.rule.update(w.game, FIXED_DT);
    expect(w.rule.hide.state).toBe('seen');
  });

  it('hidden time stays under 45% over 120 s of a player who only hides', () => {
    for (const leaveAt of [2.9, 3.5]) {
      const h = makeForest();
      const c = centre(h);
      let hidden = 0;
      let t = 0;
      run(h, 120, () => {
        t += FIXED_DT;
        const v = h.rule.hide;
        if (v.state === 'hidden') {
          hidden += FIXED_DT;
          if (v.t > leaveAt) moveHero(h, c.x, c.z + 5);
          return;
        }
        const open = h.rule.shades.find((s) => s.state === 'open');
        if (open) moveHero(h, open.x, open.z);
      });
      expect(hidden / t).toBeLessThan(0.45);
      expect(hidden).toBeGreaterThan(20);
    }
  });

  it('fills the HUD', () => {
    const h = makeForest();
    hideIn(h, old(h), 0.5);
    const hud = shadeHud(h.game)!;
    expect(hud.hidden).toBe(true);
    expect(hud.charge).toBeCloseTo(0.5, 1);
    expect(hud.left).toBeCloseTo(1 - 0.5 / 3, 1);
    expect(hud.lockout).toBe(0);
    burstShade(
      h.game,
      h.rule.shades.find((s) => s.id === h.rule.hide.shadeId)!
    );
    run(h, 1.25);
    expect(shadeHud(h.game)).toMatchObject({ hidden: false, charge: 0 });
    expect(shadeHud(h.game)!.lockout).toBeCloseTo(0.5, 1);
  });
});

describe('search shades', () => {
  it('neither run out nor lock while the search is on, then live out their seconds', () => {
    const h = makeForest(4);
    const c = centre(h);
    moveHero(h, c.x, c.z + 8);
    setSearching(h.game, true);
    const s = openShade(h.game, c.x, c.z, 'search', { seconds: 2 })!;
    expect([s.x, s.z]).toEqual([c.x, c.z]);
    run(h, 10);
    expect(s.state).toBe('open');
    hideIn(h, s, 5);
    expect(heroHidden(h.game)).toBe(true);
    expect(shadeHud(h.game)!.left).toBe(1);
    moveHero(h, c.x, c.z + 6);
    run(h, 0.1);
    expect(heroVeiled(h.game)).toBe(true);
    moveHero(h, c.x, c.z);
    run(h, 0.1);
    expect(heroVeiled(h.game)).toBe(true);
    run(h, 0.2);
    expect(heroHidden(h.game)).toBe(true);
    moveHero(h, c.x, c.z + 8);
    setSearching(h.game, false);
    run(h, 1.9);
    expect(s.state).toBe('open');
    run(h, 0.2);
    expect(s.state).toBe('sinking');
  });

  it('come on top of the three, and all burst at once', () => {
    const h = makeForest(4);
    const c = centre(h);
    setSearching(h.game, true);
    for (const dx of [-5, 0, 5]) openShade(h.game, c.x + dx, c.z, 'search');
    for (const dx of [-5, 0, 5]) openShade(h.game, c.x + dx, c.z + 6, 'kit');
    expect(byKind(h, 'search')).toHaveLength(3);
    expect(byKind(h, 'kit')).toHaveLength(3);
    burstAllShades(h.game);
    expect(h.rule.shades.every((s) => s.state === 'burst')).toBe(true);
  });
});

describe('the ambush', () => {
  function strike(seconds: number, hp = 1000) {
    const h = makeForest();
    const s = old(h);
    const e = dummy(h, s.x + 1.5, s.z, hp);
    hideIn(h, s, seconds);
    return { h, s, e };
  }

  it('adds 25 at once and 90 after 1 s, on top of a normal hit, without mark or reaction', () => {
    for (const [wait, extra] of [
      [0, 25],
      [0.5, 57.5],
      [1.2, 90],
    ] as const) {
      const { h, e } = strike(wait);
      const castId = h.game.newCast(h.game.activeHero(), 'attack');
      heroHit(h, e, castId, 10);
      h.game.stepFixed(FIXED_DT);
      expect(Math.abs(1000 - e.hp - 10 - extra)).toBeLessThan(2);
      expect(e.mark).toBeNull();
      expect(h.game.stats.reactions).toBe(0);
      expect(h.vfx.stats.lastNumberStyle).toBe('ambush');
      expect(h.audio.count('ambush')).toBe(1);
      expect(h.game.events.filter((ev) => ev.type === 'ambush')).toHaveLength(1);
    }
  });

  it('is as strong as when the attack began, and tells its listeners once', () => {
    const { h, e } = strike(0.5);
    const seen: number[] = [];
    const off = onAmbush(h.game, (_g, target, charge) => {
      expect(target).toBe(e);
      expect(e.hp).toBeLessThan(960);
      seen.push(charge);
    });
    const castId = h.game.newCast(h.game.activeHero(), 'attack');
    run(h, 0.6);
    expect(h.audio.count('eyesOpen')).toBe(1);
    heroHit(h, e, castId);
    run(h, 0.1);
    heroHit(h, e, castId);
    run(h, 0.1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeCloseTo(0.5, 1);
    off();
  });

  it('bursts the shade, ends hiding and locks for 2.5 s', () => {
    const { h, s, e } = strike(1.1);
    heroHit(h, e, h.game.newCast(h.game.activeHero(), 'ability'));
    h.game.stepFixed(FIXED_DT);
    expect(s.state).toBe('burst');
    expect(h.vfx.stats.burstNames.get('shadeBurst')).toBeGreaterThan(0);
    expect(h.rule.hide.state).toBe('lockout');
    expect(heroLost(h.game)).toBeNull();
    expect(ambushArmed(h.game)).toBe(false);
  });

  it('counts for 1.2 s after stepping out, not longer', () => {
    for (const [wait, extra] of [
      [1.0, 90],
      [1.4, 0],
    ] as const) {
      const { h, s, e } = strike(1.1);
      moveHero(h, s.x + 5, s.z);
      run(h, wait);
      heroHit(h, e, h.game.newCast(h.game.activeHero(), 'attack'));
      h.game.stepFixed(FIXED_DT);
      expect(Math.round(999 - e.hp)).toBe(extra);
    }
  });

  it('frightens for 1 s and those within 3 m take a third and flinch 0.5 s, then nobody for 3 s', () => {
    const { h, s, e } = strike(1.1);
    const near = dummy(h, e.x + 2.5, e.z);
    const far = dummy(h, e.x + 4.5, e.z);
    for (const o of [e, near, far]) {
      o.state = 'circle';
      o.stunT = 0;
    }
    heroHit(h, e, h.game.newCast(h.game.activeHero(), 'attack'));
    h.rule.update(h.game, FIXED_DT);
    expect(e.stunT).toBe(1);
    expect(near.stunT).toBe(0.5);
    expect(far.stunT).toBe(0);
    expect(1000 - near.hp).toBeCloseTo(30, 0);
    expect(far.hp).toBe(1000);
    h.rule.burstShade(h.game, s);

    const again = (wait: number): number => {
      h.game.enemies.forEach((o) => {
        o.x = e.x;
        o.z = e.z;
      });
      for (let i = 0; i < wait / FIXED_DT; i++) h.rule.update(h.game, FIXED_DT);
      e.state = 'circle';
      e.stunT = 0;
      h.rule.hide.state = 'grace';
      h.rule.hide.t = 0;
      h.rule.hide.charge = 1;
      heroHit(h, e, h.game.newCast(h.game.activeHero(), 'attack'));
      h.rule.update(h.game, FIXED_DT);
      return e.stunT;
    };
    expect(again(3.5)).toBe(0);
    expect(again(0.6)).toBe(1);
  });

  it('never takes a wild familiar below the taming threshold', () => {
    const { h, e } = strike(1.1, 100);
    e.hp = 60;
    heroHit(h, e, h.game.newCast(h.game.activeHero(), 'attack'));
    h.game.stepFixed(FIXED_DT);
    expect(e.hp).toBeCloseTo(31, 5);
  });

  it('hurts a guardian at any health and does not frighten it', () => {
    const h = makeForest(4);
    const s = old(h);
    const b = h.game.spawnBoss();
    b.graceT = 0;
    b.invulnT = 0;
    b.introT = 0;
    b.hp = b.maxHp * 0.1;
    b.x = s.x + 2;
    b.z = s.z;
    hideIn(h, s, 1.1);
    b.invulnT = 0;
    b.graceT = 0;
    const before = b.hp;
    const state = b.state;
    heroHit(h, b, h.game.newCast(h.game.activeHero(), 'attack'));
    h.rule.update(h.game, FIXED_DT);
    expect(before - b.hp).toBeGreaterThan(60);
    expect(b.state).toBe(state);
  });

  it('is not sprung by swaps, older bolts, allies, burning, shards or retaliation', () => {
    const h = makeForest();
    const s = old(h);
    const e = dummy(h, s.x + 1.5, s.z);
    const bolt = h.game.newCast(h.game.activeHero(), 'attack');
    hideIn(h, s, 1.1);
    heroHit(h, e, bolt);
    heroHit(h, e, h.game.newCast(h.game.activeHero(), 'swap'));
    heroHit(h, e, 0);
    const cast = h.game.newCast(h.game.activeHero(), 'attack');
    damageEnemy(h.game, e, 1, null, 'assist', { castId: cast });
    damageEnemy(h.game, e, 1, null, 'burn', {});
    damageEnemy(h.game, e, 1, null, 'starGuard', { heroHit: true, hitHeroHit: false, castId: cast });
    damageEnemy(h.game, e, 1, null, 'crystalBloom', { castId: cast });
    h.game.stepFixed(FIXED_DT);
    expect(h.audio.count('ambush')).toBe(0);
    expect(heroHidden(h.game)).toBe(true);
    expect(s.state).toBe('open');
  });

  it('is not spent by an attack that hits nothing', () => {
    const { h, e } = strike(1.1);
    h.game.newCast(h.game.activeHero(), 'attack');
    run(h, 0.5);
    expect(heroHidden(h.game)).toBe(true);
    heroHit(h, e, h.game.newCast(h.game.activeHero(), 'attack'));
    h.game.stepFixed(FIXED_DT);
    expect(h.audio.count('ambush')).toBe(1);
  });

  it('takes the enemy aimed at, or else the nearest one the swing hits', () => {
    for (const aimed of [true, false]) {
      const { h, s, e } = strike(1.1);
      const nearest = dummy(h, s.x + 1, s.z);
      const cast = h.game.newCast(h.game.activeHero(), 'attack');
      h.game.activeHero().targetId = aimed ? e.id : -1;
      let hit: unknown = null;
      onAmbush(h.game, (_g, t) => (hit = t));
      heroHit(h, e, cast);
      heroHit(h, nearest, cast);
      h.rule.update(h.game, FIXED_DT);
      expect(hit).toBe(aimed ? e : nearest);
    }
  });

  it('is no reaction and opens no shade', () => {
    const { h, e } = strike(1.1);
    e.mark = 'fire';
    e.markT = 5;
    heroHit(h, e, h.game.newCast(h.game.activeHero(), 'attack'));
    run(h, 0.2);
    expect(byKind(h, 'combo')).toHaveLength(0);
    expect(e.mark).toBe('fire');
  });
});

describe('hold waits, tap strikes', () => {
  it('strikes once at full strength while held', () => {
    const h = makeForest();
    const s = old(h);
    dummy(h, s.x + 1.5, s.z, 5000);
    const charges: number[] = [];
    onAmbush(h.game, (_g, _t, c) => charges.push(c));
    hideIn(h, s);
    h.frame.attackHeld = true;
    run(h, 0.9);
    expect(h.game.activeHero().attacking).toBe(false);
    run(h, 0.8);
    expect(charges).toEqual([1]);
  });

  it('strikes at once on a fresh press', () => {
    const h = makeForest();
    const s = old(h);
    dummy(h, s.x + 1.5, s.z, 5000);
    const charges: number[] = [];
    onAmbush(h.game, (_g, _t, c) => charges.push(c));
    hideIn(h, s);
    h.frame.attackHeld = true;
    h.frame.attackPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackPressed = false;
    expect(h.game.activeHero().attacking).toBe(true);
    run(h, 0.5);
    expect(charges).toHaveLength(1);
    expect(charges[0]).toBeLessThan(0.1);
  });

  it('does not wait when nobody is within 12 m', () => {
    const h = makeForest();
    const s = old(h);
    const e = dummy(h, s.x + 11.5, s.z);
    hideIn(h, s);
    const hero = h.game.activeHero();
    expect(h.rule.holdAttack!(h.game, hero)).toBe(true);
    e.x = s.x + 12.5;
    expect(h.rule.holdAttack!(h.game, hero)).toBe(false);
  });
});

describe('a team without reactions', () => {
  it('still hides by old shades and dodges', () => {
    const h = makeForest(1, ['fernhop', 'honeyguard', 'briarfang']);
    const e = dummy(h, centre(h).x, centre(h).z);
    for (const hero of h.game.heroes) damageEnemy(h.game, e, 1, hero.element, 'melee', { heroHit: true, castId: 3 });
    run(h, 0.5);
    expect(byKind(h, 'combo')).toHaveLength(0);
    hideIn(h, old(h), 0.2);
    expect(heroHidden(h.game)).toBe(true);
    run(h, 7);
    moveHero(h, centre(h).x, centre(h).z + 2);
    h.rule.onPerfectDodge!(h.game, null);
    expect(byKind(h, 'dodge')).toHaveLength(1);
    run(h, 0.3);
    expect(heroHidden(h.game)).toBe(true);
  });

  it('reacts through the real trigger too', () => {
    const h = makeForest();
    const e = dummy(h, centre(h).x, centre(h).z);
    triggerReaction(h.game, e, 'steam', 'fire', 'water');
    h.game.stepFixed(FIXED_DT);
    expect(byKind(h, 'combo')).toHaveLength(1);
  });
});
