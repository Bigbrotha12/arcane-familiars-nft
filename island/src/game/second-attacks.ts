import type { PlayableId } from '../core/contracts.ts';
import {
  addBlow,
  ahead,
  burst,
  circle,
  eruptions,
  fan,
  from,
  landing,
  lane,
  leapTo,
  lob,
  shadowOf,
  slow,
  strike,
  strikeCircle,
  strikeProps,
  wet,
} from './blows.ts';
import type { Release, Spot } from './blows.ts';
import { healTeam, sfx, staggerEnemy } from './combat.ts';
import type { EnemyState, HeroState } from './entities.ts';
import { setAnim } from './entities.ts';
import { SECOND } from './second-charged.ts';
import type { Game } from './sim.ts';
import { TUNING } from './tuning.ts';
import { lerp } from './util.ts';

const C = TUNING.charge;

/** Goes on from wherever the familiar has got to, and ends when it leaves the field. */
function beats(game: Game, hero: HeroState, count: number, every: number, beat: (i: number) => void): void {
  for (let i = 0; i < count; i++) {
    addBlow(game, hero, hero, every * i, {
      land: () => {
        if (hero.active && !hero.down) beat(i);
      },
    });
  }
}

/** The foes that can be struck within `reach`, the nearest first. */
function nearest(game: Game, at: Spot, reach: number): EnemyState[] {
  const away = (e: EnemyState): number => Math.hypot(e.x - at.x, e.z - at.z) - e.radius;
  return game.enemies
    .filter((e) => e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0 && !e.wavering && away(e) <= reach)
    .sort((a, b) => away(a) - away(b));
}

const alive = (e: EnemyState): boolean => e.state !== 'dead' && e.state !== 'purified';

const hearthBreath: Release = (game, hero, def) => {
  const cfg = SECOND.cinderKit;
  const { yaw } = hero;
  const dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const base = { ...from(hero, def), damage: def.damage / cfg.beats };
  setAnim(hero.anim, 'cast', 0.45);
  sfx(game, 'fireCast', hero.x, hero.z, 0.95, 0.8);
  beats(game, hero, cfg.beats, cfg.every, (i) => {
    for (const away of [1.3, 2.7, 4.1]) {
      const at = { x: hero.x + dir.x * away, z: hero.z + dir.z * away };
      burst(game, 'fireBurst', at.x, at.z, 0.5, { scale: 0.25 + away * 0.13 });
      if (i === 0) strikeProps(game, base.castId, at.x, at.z, 0.4 + away * 0.3, def.damage / 2, dir);
    }
    sfx(game, 'fireBurst', hero.x, hero.z, 0.45, 1.1 + i * 0.06);
    game.shake(0.1);
    strike(game, { ...base, x: hero.x, z: hero.z, covers: fan(yaw, def.reach, def.size, hero.radius) });
    if (i === cfg.beats - 1) {
      game.igniteFire(hero.x + dir.x * cfg.fireAt, hero.z + dir.z * cfg.fireAt, C.fireRadius, base.castId);
    }
  });
};

const fallingStars: Release = (game, hero, def, target) => {
  const cfg = SECOND.cometPup;
  const foes = nearest(game, hero, def.reach);
  const base = { ...from(hero, def), damage: def.damage / cfg.stars };
  setAnim(hero.anim, 'cast', 0.35);
  sfx(game, 'lightCast', hero.x, hero.z, 0.9, 1.15);
  for (let i = 0; i < cfg.stars; i++) {
    const foe = foes[i % Math.max(1, foes.length)];
    const spot = foe ?? target ?? ahead(hero, 2 + i * 0.9, (i % 2 ? 1 : -1) * 0.35);
    const wait = cfg.every * i;
    addBlow(game, hero, spot, wait + cfg.fall, {
      look: 'shot',
      size: 0.4,
      y: cfg.height,
      step: (b) => {
        if (foe && alive(foe)) [b.x, b.z] = [foe.x, foe.z];
        const k = Math.max(0, (b.t - wait) / cfg.fall);
        b.y = lerp(cfg.height, 0.4, k * k);
      },
      land: (b) => {
        burst(game, 'lightBurst', b.x, b.z, 0.4, { scale: 0.5 });
        sfx(game, 'lightBurst', b.x, b.z, 0.5, 1.1 + i * 0.08);
        game.shake(0.1);
        strikeCircle(game, { ...base, x: b.x, z: b.z }, def.size);
        game.world.electrify(b.x, b.z, def.size);
      },
    });
  }
};

const geyser: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.rippleDrake;
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  setAnim(hero.anim, 'cast', 0.35);
  sfx(game, 'waterCast', hero.x, hero.z, 0.9, 0.8);
  addBlow(game, hero, to, cfg.rise, {
    mark: shadowOf(game, to, def.size, hero.element),
    land: () => {
      for (const y of [0.2, 1.2, 2.2]) burst(game, 'waterBurst', to.x, to.z, y, { scale: 0.95 - y * 0.15 });
      sfx(game, 'waterBurst', to.x, to.z, 1, 1.1);
      game.shake(0.28);
      strikeCircle(game, { ...base, stagger: cfg.stun }, def.size);
      wet(game, to, def.size + 0.3);
    },
  });
};

const cloverBloom: Release = (game, hero, def) => {
  const cfg = SECOND.fernhop;
  let struck = 0;
  setAnim(hero.anim, 'attack3', 0.35);
  burst(game, 'bloomPetals', hero.x, hero.z, 0.2, { radius: def.size });
  burst(game, 'earthBurst', hero.x, hero.z, 0.2, { radius: def.size, color: 0x10b981 });
  game.addFxRing(hero.x, hero.z, 0x34d399, def.size * 0.5, def.size, 0.35);
  sfx(game, 'briar', hero.x, hero.z, 0.7, 1.25);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.5, 1.3);
  game.shake(0.2);
  strikeCircle(game, { ...from(hero, def), after: () => struck++ }, def.size);
  if (struck > 0) healTeam(game, cfg.heal * Math.min(cfg.most, struck));
};

const backdraft: Release = (game, hero, def) => {
  const cfg = SECOND.zephyrPip;
  const { x, z, yaw } = hero;
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  const base = from(hero, def, { x, z });
  strike(game, { ...base, covers: fan(yaw, def.reach, def.size, hero.radius) });
  for (const away of [1.4, 3]) {
    const p = ahead(hero, away);
    burst(game, 'windBurst', p.x, p.z, 0.4, { radius: away * 0.65 });
    strikeProps(game, base.castId, p.x, p.z, away * 0.5, def.damage / 2, dir);
  }
  game.moveEntity(x, z, -dir.x * cfg.back, -dir.z * cfg.back, hero.radius);
  leapTo(game, hero, { x: game.moveResX, z: game.moveResZ }, cfg.time, 0.7, () => {});
  hero.invuln = Math.max(hero.invuln, cfg.time);
  sfx(game, 'windCast', x, z, 1, 0.9);
  game.shake(0.22);
};

const honeyPot: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.honeyguard;
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  setAnim(hero.anim, 'attack3', 0.35);
  sfx(game, 'swing3', hero.x, hero.z, 0.8, 0.85);
  lob(
    game,
    hero,
    to,
    cfg,
    { look: 'drop', tint: 0xffa51f, size: cfg.radius },
    shadowOf(game, to, def.size, hero.element),
    () => {
      burst(game, 'landing', to.x, to.z, 0.1, { radius: def.size, color: 0xffb52e });
      burst(game, 'earthBurst', to.x, to.z, 0.3, { radius: def.size, color: 0xffa51f });
      sfx(game, 'waterBurst', to.x, to.z, 0.8, 0.7);
      sfx(game, 'earthSlam', to.x, to.z, 0.55, 1.1);
      game.shake(0.28);
      strikeCircle(game, { ...base, after: slow(cfg.slow, cfg.slowTime) }, def.size);
    }
  );
};

const greatBubble: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.driftshell;
  const start = ahead(hero, 0.8);
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  const way = Math.hypot(to.x - start.x, to.z - start.z);
  setAnim(hero.anim, 'cast', 0.4);
  sfx(game, 'waterCast', hero.x, hero.z, 0.95, 0.65);
  addBlow(game, hero, start, Math.max(0.12, way / cfg.speed), {
    look: 'drop',
    size: cfg.radius,
    y: 1,
    mark: shadowOf(game, to, def.size, hero.element),
    step: (b) => {
      const k = b.t / b.dur;
      b.x = lerp(start.x, to.x, k);
      b.z = lerp(start.z, to.z, k);
      b.y = 1 + Math.sin(k * Math.PI * 2) * 0.15;
    },
    land: () => {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        burst(game, 'waterBurst', to.x + Math.sin(a) * 1.1, to.z + Math.cos(a) * 1.1, 0.5, { scale: 0.6 });
      }
      sfx(game, 'waterBurst', to.x, to.z, 1, 0.75);
      game.shake(0.3);
      strikeCircle(game, { ...base, stagger: cfg.stun }, def.size);
      wet(game, to, def.size);
    },
  });
};

const crystalCrown: Release = (game, hero, def) => {
  const cfg = SECOND.geodig;
  setAnim(hero.anim, 'attack3', 0.3);
  for (let i = 0; i < cfg.crystals; i++) {
    const p = ahead(hero, def.size * 0.7, (i / cfg.crystals) * Math.PI * 2);
    burst(game, 'crystalLight', p.x, p.z, 0.3, { radius: 0.9 });
  }
  burst(game, 'lightBurst', hero.x, hero.z, 0.4, { scale: 0.7 });
  game.addFxRing(hero.x, hero.z, game.elementColor('light'), def.size * 0.6, def.size, 0.3);
  sfx(game, 'crystalChime', hero.x, hero.z, 0.8, 0.9);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.6, 1.2);
  game.shake(0.28);
  strikeCircle(game, from(hero, def), def.size);
  game.world.electrify(hero.x, hero.z, def.size);
};

const highNote: Release = (game, hero, def) => {
  const cfg = SECOND.pingwing;
  const dir = { x: hero.attackDirX, z: hero.attackDirZ };
  const { x, z } = hero;
  setAnim(hero.anim, 'cast', 0.35);
  strike(game, { ...from(hero, def), covers: lane(dir, def.reach, def.size), push: dir, stagger: cfg.stun });
  for (let d = 1; d <= def.reach; d += 1.5) {
    const [px, pz] = [x + dir.x * d, z + dir.z * d];
    strikeProps(game, hero.attackCastId, px, pz, def.size, def.damage, dir);
    burst(game, 'windBurst', px, pz, 0.7, { radius: 0.35 + d * 0.06 });
  }
  const y = game.world.heightAt(x, z) + 0.9;
  const at = (d: number) => () => ({ x: x + dir.x * d, y, z: z + dir.z * d }) as never;
  game.vfx.beam(at(0.7), at(def.reach), game.elementColor('wind'), C.beamTime, 0.5);
  sfx(game, 'windCast', x, z, 1, 1.7);
  sfx(game, 'crystalChime', x, z, 0.5, 1.6);
  game.shake(0.18);
};

const ringOfWisps: Release = (game, hero, def) => {
  const cfg = SECOND.foxfire;
  const { yaw } = hero;
  const base = { ...from(hero, def), damage: def.damage / cfg.wisps };
  setAnim(hero.anim, 'cast', 0.3);
  sfx(game, 'fireCast', hero.x, hero.z, 0.95, 1.1);
  for (let i = 0; i < cfg.wisps; i++) {
    const burnt = new Set<number>();
    const place = (t: number): Spot => {
      const mid = game.activeHero();
      const a = yaw + (i / cfg.wisps + t / cfg.turn) * Math.PI * 2;
      const r = cfg.orbit * Math.min(1, 0.4 + t * 4);
      return { x: mid.x + Math.sin(a) * r, z: mid.z + Math.cos(a) * r };
    };
    addBlow(game, hero, place(0), cfg.time, {
      look: 'shot',
      size: 0.5,
      step: (b) => {
        Object.assign(b, place(b.t));
        strikeCircle(game, { ...base, x: b.x, z: b.z, struck: burnt }, def.size);
      },
      land: (b) => burst(game, 'fireBurst', b.x, b.z, 0.7, { scale: 0.3 }),
    });
  }
};

const upheaval: Release = (game, hero, def) => {
  setAnim(hero.anim, 'attack3', 0.35);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.95, 0.85);
  sfx(game, 'rockfall', hero.x, hero.z, 0.6, 1.1);
  game.shake(0.42);
  game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
  eruptions(game, hero, def, SECOND.basaltusk, (at) => {
    burst(game, 'rockfall', at.x, at.z, 0.1, { radius: def.size });
    burst(game, 'fireBurst', at.x, at.z, 0.2, { scale: 0.35 });
  });
};

const scaldingSpit: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.kettletoad;
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  setAnim(hero.anim, 'cast', 0.35);
  sfx(game, 'waterCast', hero.x, hero.z, 0.9, 1.2);
  burst(game, 'steam', ahead(hero, 0.8).x, ahead(hero, 0.8).z, 0.8, { radius: 0.6 });
  lob(game, hero, to, cfg, { look: 'drop', size: cfg.radius }, shadowOf(game, to, def.size, hero.element), () => {
    burst(game, 'waterBurst', to.x, to.z, 0.4, { scale: 0.95 });
    burst(game, 'steam', to.x, to.z, 0.4, { radius: def.size * 0.8 });
    sfx(game, 'waterBurst', to.x, to.z, 0.9, 1.05);
    sfx(game, 'steam', to.x, to.z, 0.6);
    game.shake(0.25);
    strikeCircle(game, base, def.size);
    wet(game, to, def.size);
  });
};

/** One of several things that fly straight out of the familiar. */
function shoot(
  game: Game,
  hero: HeroState,
  yaw: number,
  cfg: { count: number; speed: number; homing?: number },
  def: Parameters<Release>[2],
  castId: number
): void {
  const dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
  game.spawnProjectile({
    kind: 'heroBolt',
    element: hero.element,
    owner: 'hero',
    source: 'charged',
    x: hero.x + dir.x * 0.5,
    y: game.world.heightAt(hero.x, hero.z) + 0.9,
    z: hero.z + dir.z * 0.5,
    dirX: dir.x,
    dirZ: dir.z,
    speed: cfg.speed,
    radius: def.size,
    damage: def.damage / cfg.count,
    maxT: def.reach / cfg.speed,
    homing: cfg.homing ?? 0,
    heavy: true,
    castId,
  });
}

const iceSplinters: Release = (game, hero, def) => {
  const cfg = SECOND.glinthare;
  setAnim(hero.anim, 'cast', 0.3);
  for (let i = 0; i < cfg.count; i++) {
    shoot(game, hero, hero.yaw + (i / (cfg.count - 1) - 0.5) * 2 * cfg.spread, cfg, def, hero.attackCastId);
  }
  const at = ahead(hero, 0.8);
  burst(game, 'iceShatter', at.x, at.z, 0.8, { radius: 0.9 });
  sfx(game, 'iceShatter', hero.x, hero.z, 0.6, 1.3);
  sfx(game, 'lightCast', hero.x, hero.z, 0.8, 1.3);
};

const wingbeat: Release = (game, hero, def) => {
  const cfg = SECOND.hushowl;
  setAnim(hero.anim, 'attack3', 0.35);
  burst(game, 'windBurst', hero.x, hero.z, 0.4, { radius: def.size });
  burst(game, 'snowPuff', hero.x, hero.z, 0.1, { radius: def.size * 0.7 });
  game.addFxRing(hero.x, hero.z, game.elementColor('wind'), def.size * 0.5, def.size, 0.35);
  sfx(game, 'windCast', hero.x, hero.z, 1, 0.75);
  sfx(game, 'owlDive', hero.x, hero.z, 0.6, 0.9);
  game.shake(0.28);
  strikeCircle(game, { ...from(hero, def), after: slow(cfg.slow, cfg.slowTime) }, def.size);
};

const avalanche: Release = (game, hero, def) => {
  const cfg = SECOND.mammoss;
  setAnim(hero.anim, 'attack3', 0.4);
  sfx(game, 'earthSlam', hero.x, hero.z, 1, 0.7);
  game.shake(0.6);
  game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
  eruptions(
    game,
    hero,
    def,
    cfg,
    (at) => {
      burst(game, 'snowPuff', at.x, at.z, 0.2, { radius: def.size * 1.2 });
      burst(game, 'rockfall', at.x, at.z, 0.1, { radius: def.size });
      sfx(game, 'rockfall', at.x, at.z, 0.55, 0.9);
    },
    { stagger: cfg.stun }
  );
};

const manyShades: Release = (game, hero, def, target) => {
  const cfg = SECOND.duskpaw;
  const foes = nearest(game, hero, def.reach).slice(0, cfg.most);
  const base = from(hero, def);
  const struck = new Set<number>();
  // With no foe about, one shade goes for whatever is aimed at, such as a crystal.
  const prey: Spot[] = foes.length > 0 ? foes : [target ?? ahead(hero, 2)];
  setAnim(hero.anim, 'attack3', 0.3);
  burst(game, 'shadeBurst', hero.x, hero.z, 0.5, { radius: 1.2 });
  sfx(game, 'ambush', hero.x, hero.z, 0.8, 1.1);
  prey.forEach((spot, i) => {
    addBlow(game, hero, spot, 0.12 + cfg.every * i, {
      land: () => {
        const { x, z } = spot;
        const dx = x - hero.x;
        const dz = z - hero.z;
        burst(game, 'shadeBurst', x, z, 0.5, { radius: 0.7 });
        burst(game, 'slash', x, z, 0.8, {
          dir: Math.atan2(dx, dz) + (i % 2 ? 0.7 : -0.7),
          scale: 1.2,
          color: game.elementColor(hero.element),
        });
        sfx(game, 'swing3', x, z, 0.55, 1.1 + i * 0.07);
        game.shake(0.1);
        strikeCircle(game, { ...base, x, z, struck }, def.size);
      },
    });
  });
};

const newMoon: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.lunadust;
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  setAnim(hero.anim, 'cast', 0.4);
  sfx(game, 'moonFall', to.x, to.z, 0.5, 0.8);
  game.addFxRing(to.x, to.z, 0x8b7bd8, cfg.field, cfg.field * 0.4, cfg.rise);
  strike(game, { ...base, damage: cfg.drawing, pull: cfg.pull, covers: circle(cfg.field) });
  addBlow(game, hero, to, cfg.rise, {
    look: 'drop',
    tint: 0x4b3a9e,
    size: cfg.radius,
    y: 0.4,
    mark: shadowOf(game, to, def.size, hero.element),
    step: (b) => {
      b.y = 0.4 + (b.t / b.dur) * 1.1;
    },
    land: () => {
      burst(game, 'moonDust', to.x, to.z, 0.4, { radius: def.size });
      burst(game, 'lightBurst', to.x, to.z, 0.8, { radius: def.size });
      sfx(game, 'lightBurst', to.x, to.z, 0.85, 0.7);
      game.shake(0.32);
      strikeCircle(game, { ...base, damage: def.damage - cfg.drawing }, def.size);
      game.world.electrify(to.x, to.z, def.size);
    },
  });
};

const wolfsBite: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.briarfang;
  leapTo(game, hero, landing(game, hero, def.reach, target, off), cfg.time, cfg.height, () => {
    const at = ahead(hero, 0.8);
    burst(game, 'slash', at.x, at.z, 0.8, { dir: hero.yaw, scale: 1.5, color: game.elementColor('earth') });
    burst(game, 'briarBurst', at.x, at.z, 0.05, { radius: def.size });
    sfx(game, 'briar', at.x, at.z, 0.8, 1.1);
    sfx(game, 'earthSlam', at.x, at.z, 0.7, 1.1);
    game.shake(0.32);
    const hold = (e: EnemyState): void => {
      if (!e.isBoss && !e.rootImmune) staggerEnemy(game, e, cfg.hold);
    };
    strikeProps(game, hero.attackCastId, at.x, at.z, def.size, def.damage);
    // One foe only: the nearest to its jaws.
    const prey = nearest(game, at, def.size)[0];
    if (!prey) return;
    const covers = (dx: number, dz: number): boolean => at.x + dx === prey.x && at.z + dz === prey.z;
    strike(game, { ...from(hero, def, at), covers, after: hold });
  });
};

const longStroke: Release = (game, hero, def) => {
  const cfg = SECOND.quillcoil;
  const start = ahead(hero, 0.6);
  const end = ahead(hero, def.reach - def.size);
  const base = { ...from(hero, def), damage: def.damage / 2, after: slow(cfg.slow, cfg.slowTime) };
  const [out, back] = [new Set<number>(), new Set<number>()];
  const way = Math.hypot(end.x - start.x, end.z - start.z) / cfg.speed;
  let drop = 0;
  let turned = false;
  setAnim(hero.anim, 'attack2', 0.3);
  sfx(game, 'swing3', hero.x, hero.z, 0.8, 0.95);
  sfx(game, 'waterBurst', hero.x, hero.z, 0.7);
  addBlow(game, hero, start, way * 2, {
    look: 'drop',
    tint: 0x3b2f8f,
    size: 0.45,
    y: 0.6,
    step: (b, dt) => {
      const returning = b.t > way;
      if (returning && !turned) {
        turned = true;
        sfx(game, 'waterBurst', b.x, b.z, 0.6, 1.2);
      }
      const home = returning ? game.activeHero() : start;
      const k = returning ? 2 - b.t / way : b.t / way;
      b.x = lerp(home.x, end.x, k);
      b.z = lerp(home.z, end.z, k);
      drop -= dt;
      if (drop <= 0) {
        drop = 0.06;
        burst(game, 'inkSplash', b.x, b.z, 0.2, { radius: 0.7 });
      }
      strikeCircle(game, { ...base, x: b.x, z: b.z, struck: returning ? back : out }, def.size);
    },
  });
};

const sunkenSeal: Release = (game, hero, def, target, off) => {
  const cfg = SECOND.glyphstone;
  const to = landing(game, hero, def.reach, target, off);
  const base = from(hero, def, to);
  setAnim(hero.anim, 'attack3', 0.4);
  sfx(game, 'tabletStamp', to.x, to.z, 0.9, 0.75);
  addBlow(game, hero, to, cfg.wait, {
    mark: shadowOf(game, to, def.size, hero.element),
    land: () => {
      burst(game, 'fireBurst', to.x, to.z, 0.4, { radius: def.size });
      burst(game, 'rockfall', to.x, to.z, 0.1, { radius: def.size });
      sfx(game, 'fireBurst', to.x, to.z, 1, 0.75);
      sfx(game, 'earthSlam', to.x, to.z, 0.8, 0.8);
      game.shake(0.6);
      strikeCircle(game, { ...base, stagger: cfg.stun }, def.size);
      game.igniteFire(to.x, to.z, def.size * 0.8, base.castId);
      game.rule?.onHeavySlam?.(game, to.x, to.z, true);
    },
  });
};

const paperRain: Release = (game, hero, def) => {
  const cfg = SECOND.foldwing;
  const { yaw, attackCastId } = hero;
  setAnim(hero.anim, 'cast', 0.5);
  sfx(game, 'paperFold', hero.x, hero.z, 0.95, 1.1);
  beats(game, hero, cfg.count, cfg.every, (i) => {
    shoot(game, hero, yaw + Math.sin(i * 2.4) * cfg.sway, cfg, def, attackCastId);
    if (i % 2 === 0) sfx(game, 'windCast', hero.x, hero.z, 0.4, 1.3 + i * 0.04);
  });
};

export const SECOND_RELEASES: Record<PlayableId, Release> = {
  cinderKit: hearthBreath,
  cometPup: fallingStars,
  rippleDrake: geyser,
  fernhop: cloverBloom,
  zephyrPip: backdraft,
  honeyguard: honeyPot,
  driftshell: greatBubble,
  geodig: crystalCrown,
  pingwing: highNote,
  foxfire: ringOfWisps,
  basaltusk: upheaval,
  kettletoad: scaldingSpit,
  glinthare: iceSplinters,
  hushowl: wingbeat,
  mammoss: avalanche,
  duskpaw: manyShades,
  lunadust: newMoon,
  briarfang: wolfsBite,
  quillcoil: longStroke,
  glyphstone: sunkenSeal,
  foldwing: paperRain,
};
