import type { HeroDef } from '../game/tuning.ts';
import { CHARGED, TUNING } from '../game/tuning.ts';
import { around, degrees, disc, draw, fact, foe, landsAt, lane, measure, path, percent, say } from './shapes.ts';
import type { ChargedPage, Diagram, Fact, Mark } from './types.ts';

type Entry = { facts: readonly Fact[]; diagram: Diagram };

const K = CHARGED;

const slows = (factor: number, seconds: number): Fact =>
  fact('Slows by', percent(1 - factor), '%', `for ${say(seconds)} s`);

/** Circles one after the other in rows ahead, as `eruptions` sets them off. */
function rows(c: HeroDef['charged'], cfg: { rows: readonly number[]; steps: number }): Mark[] {
  const stride = (c.reach - c.size) / cfg.steps;
  return Array.from({ length: cfg.steps }, (_, i) =>
    (i === 0 ? [0] : cfg.rows).map((a) =>
      disc(Math.sin(a) * stride * (i + 1), Math.cos(a) * stride * (i + 1), c.size, 'strike')
    )
  ).flat();
}

const ENTRIES: Record<HeroDef['id'], (c: HeroDef['charged']) => Entry> = {
  cinderKit: (c) => ({
    facts: [
      fact('Leaps', c.reach, 'm', 'at most'),
      fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Leaps up to ${say(c.reach)} m and hits everything within ${say(c.size)} m of where it lands.`
    ),
  }),
  cometPup: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: draw(
      `A beam ${say(c.reach)} m long and ${say(c.size * 2)} m wide that goes through everyone.`,
      lane(c.reach, c.size * 2, 'strike'),
      foe(0.2, c.reach * 0.4),
      foe(-0.2, c.reach * 0.78),
      measure(-1.6, 0, -1.6, c.reach)
    ),
  }),
  rippleDrake: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Throws back', c.knockback, 'm', 'light enemies')],
    diagram: draw(
      `A wave ${say(c.reach)} m deep, in an arc ${degrees(c.size) * 2} degrees wide.`,
      { t: 'sector', r: c.reach, half: c.size, dir: 0, tone: 'push' },
      foe(0.5, c.reach * 0.6),
      measure(0, 0, Math.sin(c.size) * c.reach, Math.cos(c.size) * c.reach)
    ),
  }),
  fernhop: (c) => ({
    facts: [
      fact('Leaps', c.reach, 'm', 'at most'),
      fact('Out of reach', K.fernhop.airtime, 's', 'while it is in the air'),
      fact('Holds', K.fernhop.root, 's', 'foes that can be rooted'),
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Hops up to ${say(c.reach)} m and lands on everything within ${say(c.size)} m.`
    ),
  }),
  zephyrPip: (c) => ({
    facts: [
      fact('Feathers', K.zephyrPip.count, 'count'),
      fact('Each', c.damage / K.zephyrPip.count, 'damage'),
      fact('Fly', K.zephyrPip.speed * K.zephyrPip.flight, 'm'),
    ],
    diagram: draw(
      'The feathers leave to all sides and bend towards the foes ahead.',
      path([-0.7, 0.1], [-2.6, 1.4], [-0.6, 5]),
      path([-0.5, 0.4], [-1.5, 2.4], [-0.3, 5]),
      path([0.5, 0.4], [1.5, 2.4], [0.3, 5]),
      path([0.7, 0.1], [2.6, 1.4], [0.6, 5]),
      foe(0, 5.6)
    ),
  }),
  honeyguard: (c) => ({
    facts: [fact('Radius', c.size, 'm'), slows(K.honeyguard.slow, K.honeyguard.slowTime)],
    diagram: draw(
      `A slam that covers ${say(c.size)} m around a spot right in front.`,
      disc(0, c.reach - c.size, c.size, 'strike'),
      foe(0.8, 2.6),
      measure(0, c.reach - c.size, c.size, c.reach - c.size)
    ),
  }),
  driftshell: (c) => ({
    facts: [fact('Radius', c.size, 'm'), fact('Pulls', K.driftshell.pull, 'm', 'closer, at most')],
    diagram: around(
      c.size,
      'push',
      `Everything within ${say(c.size)} m is dragged towards you.`,
      foe(-2.6, 2.4),
      path([-2.2, 2], [-1, 0.9]),
      foe(2.4, -2.6),
      path([2, -2.2], [0.9, -1])
    ),
  }),
  geodig: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Crystals', K.geodig.steps, 'count', 'each foe is hit by one'),
      fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: draw(
      `The crystals come up one after the other, up to ${say(c.reach)} m away.`,
      ...rows(c, K.geodig),
      foe(0.2, 4.4),
      measure(-c.size - 0.5, 0, -c.size - 0.5, c.reach)
    ),
  }),
  pingwing: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Each cry', c.damage / 2, 'damage'),
      fact('Echo after', K.pingwing.echo, 's'),
      slows(K.pingwing.slow, K.pingwing.slowTime),
    ],
    diagram: draw(
      `An arc ${degrees(c.size) * 2} degrees wide and ${say(c.reach)} m deep, struck twice.`,
      { t: 'sector', r: c.reach, half: c.size, dir: 0, tone: 'strike' },
      foe(0.4, 3.4),
      measure(0, 0, Math.sin(c.size) * c.reach, Math.cos(c.size) * c.reach)
    ),
  }),
  foxfire: (c) => ({
    facts: [
      fact('On its way', K.foxfire.passing, 'damage', 'to each foe it passes'),
      fact('Reach', c.reach, 'm'),
      fact('Burst radius', c.size, 'm'),
      fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: draw(
      `It flies up to ${say(c.reach)} m and bursts ${say(c.size)} m around its goal.`,
      lane(c.reach, K.foxfire.radius * 2, 'strike'),
      disc(0, c.reach, c.size, 'strike'),
      foe(0.5, 4),
      foe(-0.6, c.reach + 0.4),
      measure(-c.size - 0.5, 0, -c.size - 0.5, c.reach)
    ),
  }),
  basaltusk: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Radius', c.size, 'm'), fact('Dazes', K.basaltusk.stun, 's')],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Flies up to ${say(c.reach)} m, over whoever is in between, and hits ${say(c.size)} m around where it lands.`
    ),
  }),
  kettletoad: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact(
        'Foes miss',
        percent(TUNING.react.steam.missChance),
        '%',
        `of their attacks for ${say(K.kettletoad.missTime)} s`
      ),
    ],
    diagram: draw(
      `Steam ${say(c.reach)} m deep, in an arc ${degrees(c.size) * 2} degrees wide.`,
      { t: 'sector', r: c.reach, half: c.size, dir: 0, tone: 'strike' },
      foe(0.4, 3),
      measure(0, 0, Math.sin(c.size) * c.reach, Math.cos(c.size) * c.reach)
    ),
  }),
  glinthare: (c) => ({
    facts: [fact('Dash', c.reach, 'm', 'at most'), fact('Untouchable', K.glinthare.time, 's', 'on the way')],
    diagram: draw(
      `A dash of up to ${say(c.reach)} m that stops just behind the foe you aim at.`,
      lane(c.reach, c.size * 2, 'strike'),
      path([0, 0.6], [0, c.reach]),
      foe(0.3, 2.4),
      foe(-0.2, c.reach - 1.8),
      measure(-c.size - 0.5, 0, -c.size - 0.5, c.reach)
    ),
  }),
  hushowl: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Feathers', 3, 'count', 'each foe is hit by one')],
    diagram: draw(
      `Three lanes ${say(c.size * 2)} m wide that end ${say(c.reach)} m away.`,
      ...[-K.hushowl.spread, 0, K.hushowl.spread].map((a) => lane(c.reach, c.size * 2, 'strike', a)),
      foe(0.2, 4),
      foe(-1.6, 6),
      measure(-3, 0, -3, c.reach)
    ),
  }),
  mammoss: (c) => ({
    facts: [
      fact('Radius', c.size, 'm'),
      fact('Throws back', c.knockback, 'm', 'light enemies'),
      fact('Dazes', K.mammoss.stun, 's'),
    ],
    diagram: around(
      c.size,
      'push',
      `The shock runs out to ${say(c.size)} m on all sides.`,
      disc(0, 0, (c.size * 2) / 3, 'push'),
      disc(0, 0, c.size / 3, 'push'),
      foe(-2.4, 2.6),
      path([-2.8, 3], [-4, 4.3])
    ),
  }),
  duskpaw: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Untouchable', K.duskpaw.invuln, 's', 'as it steps out')],
    diagram: draw(
      `From up to ${say(c.reach)} m away to the far side of the foe.`,
      path([0, 0.6], [1.6, 3], [0.5, 6]),
      disc(0, 4.6, c.size, 'strike'),
      foe(0, 4.6),
      measure(-1.8, 0, -1.8, 4.6)
    ),
  }),
  lunadust: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Radius', c.size, 'm'),
      fact('Falls for', K.lunadust.fall, 's'),
      slows(K.lunadust.slow, K.lunadust.slowTime),
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Comes down up to ${say(c.reach)} m away and hits everything within ${say(c.size)} m.`
    ),
  }),
  briarfang: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Rows', K.briarfang.rows.length, 'count', 'each foe is hit once'),
      slows(K.briarfang.slow, K.briarfang.slowTime),
    ],
    diagram: draw(
      `Three rows of thorns that spread as they run, up to ${say(c.reach)} m away.`,
      ...rows(c, K.briarfang),
      foe(0.2, 2.6),
      foe(-1.8, 3.6),
      measure(-3.6, 0, -3.6, c.reach)
    ),
  }),
  quillcoil: (c) => ({
    facts: [
      fact('Radius', c.size, 'm'),
      fact('Each turn', c.damage / 2, 'damage'),
      slows(K.quillcoil.slow, K.quillcoil.slowTime),
    ],
    diagram: around(
      c.size,
      'strike',
      `Both turns reach ${say(c.size)} m to all sides.`,
      foe(-1.6, 1.6),
      foe(1.4, -1.8)
    ),
  }),
  glyphstone: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Dazes', K.glyphstone.stun, 's'),
      fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: draw(
      `A burning crack ${say(c.reach)} m long and ${say(c.size * 2)} m wide.`,
      ...rows(c, K.glyphstone),
      foe(0.4, 2.8),
      foe(-0.5, 5),
      measure(-c.size - 0.5, 0, -c.size - 0.5, c.reach)
    ),
  }),
  foldwing: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Circles at', K.foldwing.orbit, 'm'),
      fact('Each part', c.damage / 2, 'damage', 'once to each foe'),
    ],
    diagram: draw(
      `Once around you, then straight out to ${say(c.reach)} m.`,
      disc(0, 0, K.foldwing.orbit + c.size, 'strike'),
      lane(c.reach, c.size * 2, 'strike'),
      foe(-1.6, -0.9),
      foe(0.2, 5.4),
      measure(-3.2, 0, -3.2, c.reach)
    ),
  }),
};

export function chargedPage(def: HeroDef): ChargedPage {
  const c = def.charged;
  const entry = ENTRIES[def.id](c);
  return {
    name: c.name,
    description: c.desc,
    facts: [
      fact('Damage', c.damage, 'damage'),
      ...entry.facts,
      fact('Hold for', c.time, 's'),
      fact(
        'Hits it can take',
        c.grit,
        'count',
        `before the charge breaks, ${say(c.grit + TUNING.charge.guardGrit)} behind a guard`
      ),
    ],
    diagram: entry.diagram,
  };
}
