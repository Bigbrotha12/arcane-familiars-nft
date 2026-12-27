import type { HeroDef } from '../game/tuning.ts';
import { SECOND, SECOND_CHARGED } from '../game/second-charged.ts';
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

type Entries = Record<HeroDef['id'], (c: HeroDef['charged']) => Entry>;

const ENTRIES: Entries = {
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

const S = SECOND;
const burns = fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second to enemies in it');
const shocks = fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second to enemies in it');

/** Straight ahead, as wide as it says to either side. */
const line = (c: HeroDef['charged'], text: string, tone: 'strike' | 'push' = 'strike'): Diagram =>
  draw(
    text,
    lane(c.reach, c.size * 2, tone),
    foe(0.2, c.reach * 0.4),
    foe(-0.2, c.reach * 0.8),
    measure(-c.size - 0.6, 0, -c.size - 0.6, c.reach)
  );

const SECOND_ENTRIES: Entries = {
  cinderKit: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Each burst', c.damage / S.cinderKit.beats, 'damage'),
      fact('Bursts', S.cinderKit.beats, 'count'),
      burns,
    ],
    diagram: draw(
      `Fire ${say(c.reach)} m deep, in an arc ${degrees(c.size) * 2} degrees wide that moves along with you.`,
      { t: 'sector', r: c.reach, half: c.size, dir: 0, tone: 'strike' },
      foe(0.4, 3),
      measure(0, 0, Math.sin(c.size) * c.reach, Math.cos(c.size) * c.reach)
    ),
  }),
  cometPup: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Stars', S.cometPup.stars, 'count', 'all on the same foe if it is alone'),
      fact('Each star', c.damage / S.cometPup.stars, 'damage'),
      shocks,
    ],
    diagram: draw(
      `The stars fall on the foes within ${say(c.reach)} m, wherever they stand.`,
      { t: 'disc', x: 0, z: 0, r: c.reach, tone: 'linger', dashed: true },
      measure(0, 0, c.reach, 0),
      ...[
        [-2.4, 2.6],
        [1.8, 4.2],
        [3.4, -2],
      ].flatMap(([x, z]) => [disc(x!, z!, c.size, 'strike'), foe(x!, z!)])
    ),
  }),
  rippleDrake: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Radius', c.size, 'm'),
      fact('Rises after', S.rippleDrake.rise, 's'),
      fact('Dazes', S.rippleDrake.stun, 's'),
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Comes up as far as ${say(c.reach)} m away and hits everything within ${say(c.size)} m.`
    ),
  }),
  fernhop: (c) => ({
    facts: [
      fact('Radius', c.size, 'm'),
      fact('Heals', S.fernhop.heal, 'health', `for each foe, for up to ${say(S.fernhop.most)} foes`),
    ],
    diagram: around(c.size, 'help', `The clover covers ${say(c.size)} m to all sides.`, foe(-1.5, 1.7), foe(1.6, -1.4)),
  }),
  zephyrPip: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Throws back', c.knockback, 'm', 'light enemies'),
      fact('Carries you', S.zephyrPip.back, 'm', 'backwards, out of reach on the way'),
    ],
    diagram: draw(
      `A gust ${say(c.reach)} m deep, in an arc ${degrees(c.size) * 2} degrees wide, and a hop back.`,
      { t: 'sector', r: c.reach, half: c.size, dir: 0, tone: 'push' },
      path([0, -0.6], [0, -S.zephyrPip.back]),
      foe(0.4, 2.4),
      measure(0, 0, Math.sin(c.size) * c.reach, Math.cos(c.size) * c.reach)
    ),
  }),
  honeyguard: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Radius', c.size, 'm'), slows(S.honeyguard.slow, S.honeyguard.slowTime)],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Flies up to ${say(c.reach)} m and covers everything within ${say(c.size)} m in honey.`
    ),
  }),
  driftshell: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Radius', c.size, 'm'),
      fact('Dazes', S.driftshell.stun, 's', 'guardians never'),
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Drifts up to ${say(c.reach)} m and bursts over everyone within ${say(c.size)} m.`
    ),
  }),
  geodig: (c) => ({
    facts: [fact('Radius', c.size, 'm'), fact('Throws back', c.knockback, 'm', 'light enemies'), shocks],
    diagram: around(
      c.size,
      'push',
      `The crystals reach ${say(c.size)} m to all sides.`,
      foe(-1.6, 1.6),
      path([-2, 2], [-3.1, 3.1])
    ),
  }),
  pingwing: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Dazes', S.pingwing.stun, 's', 'guardians never')],
    diagram: line(c, `A note ${say(c.reach)} m long and ${say(c.size * 2)} m wide that goes through everyone.`),
  }),
  foxfire: (c) => ({
    facts: [
      fact('Wisps', S.foxfire.wisps, 'count', 'each burns a foe once'),
      fact('Each wisp', c.damage / S.foxfire.wisps, 'damage'),
      fact('They last', S.foxfire.time, 's'),
    ],
    diagram: draw(
      `They circle ${say(S.foxfire.orbit)} m away from you and reach ${say(c.reach)} m.`,
      disc(0, 0, c.reach, 'strike'),
      ...[0, 1, 2].map((i) =>
        disc(
          Math.sin((i * Math.PI * 2) / 3) * S.foxfire.orbit,
          Math.cos((i * Math.PI * 2) / 3) * S.foxfire.orbit,
          0.4,
          'strike'
        )
      ),
      foe(-1.9, 1.1),
      measure(0, 0, c.reach, 0)
    ),
  }),
  basaltusk: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Throws back', c.knockback, 'm', 'light enemies')],
    diagram: draw(
      `A half circle of basalt, up to ${say(c.reach)} m away. Each foe is hit once.`,
      ...rows(c, S.basaltusk),
      foe(1.2, 1.8),
      foe(-1.6, 1.9),
      measure(0, 0, 0, c.reach)
    ),
  }),
  kettletoad: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Radius', c.size, 'm')],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Flies up to ${say(c.reach)} m, over whoever is in between, and scalds ${say(c.size)} m around where it lands.`
    ),
  }),
  glinthare: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Splinters', S.glinthare.count, 'count'),
      fact('Each', c.damage / S.glinthare.count, 'damage'),
    ],
    diagram: draw(
      `Five splinters in a fan ${degrees(S.glinthare.spread) * 2} degrees wide.`,
      ...[-1, -0.5, 0, 0.5, 1].map((k) => {
        const a = k * S.glinthare.spread;
        return path([Math.sin(a) * 0.7, Math.cos(a) * 0.7], [Math.sin(a) * c.reach, Math.cos(a) * c.reach]);
      }),
      foe(0, 2),
      foe(1.2, 5.2),
      measure(-2.6, 0, -2.6, c.reach)
    ),
  }),
  hushowl: (c) => ({
    facts: [
      fact('Radius', c.size, 'm'),
      fact('Throws back', c.knockback, 'm', 'light enemies'),
      slows(S.hushowl.slow, S.hushowl.slowTime),
    ],
    diagram: around(
      c.size,
      'push',
      `The gust covers ${say(c.size)} m to all sides.`,
      foe(-1.6, 1.8),
      path([-2, 2.2], [-3.3, 3.7])
    ),
  }),
  mammoss: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Throws back', c.knockback, 'm', 'light enemies'),
      fact('Dazes', S.mammoss.stun, 's', 'guardians never'),
    ],
    diagram: draw(
      `It rolls ${say(c.reach)} m ahead, ${say(c.size * 2)} m wide. Each foe is hit once.`,
      ...rows(c, S.mammoss),
      foe(0.5, 3),
      foe(-0.6, 7),
      measure(-c.size - 0.5, 0, -c.size - 0.5, c.reach)
    ),
  }),
  duskpaw: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Shades', S.duskpaw.most, 'count', 'one for each foe')],
    diagram: draw(
      `The shades find foes within ${say(c.reach)} m, on every side.`,
      { t: 'disc', x: 0, z: 0, r: c.reach, tone: 'linger', dashed: true },
      measure(0, 0, c.reach, 0),
      ...(
        [
          [-2.6, 2.4],
          [1.4, 4.4],
          [2.8, -1.8],
        ] as const
      ).flatMap(([x, z]) => [path([x * 0.2, z * 0.2], [x * 0.82, z * 0.82]), foe(x, z)])
    ),
  }),
  lunadust: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Draws in', S.lunadust.pull, 'm', `from up to ${say(S.lunadust.field)} m around it`),
      fact('As it draws', S.lunadust.drawing, 'damage'),
      fact('As it bursts', c.damage - S.lunadust.drawing, 'damage', `within ${say(c.size)} m`),
    ],
    diagram: draw(
      `It rises up to ${say(c.reach)} m away, draws foes to its middle and bursts.`,
      disc(0, c.reach, S.lunadust.field, 'push'),
      disc(0, c.reach, c.size, 'strike'),
      foe(-2.8, c.reach + 1.4),
      path([-2.2, c.reach + 1.1], [-0.9, c.reach + 0.4]),
      measure(-4.6, 0, -4.6, c.reach)
    ),
  }),
  briarfang: (c) => ({
    facts: [fact('Leaps', c.reach, 'm', 'at most'), fact('Holds', S.briarfang.hold, 's', 'foes that can be rooted')],
    diagram: draw(
      `A leap of up to ${say(c.reach)} m that bites one foe, the nearest.`,
      path([0, 0.6], [0, c.reach - 0.6]),
      disc(0, c.reach, c.size, 'strike'),
      foe(0, c.reach + 0.2),
      measure(-1.7, 0, -1.7, c.reach)
    ),
  }),
  quillcoil: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Each way', c.damage / 2, 'damage'),
      slows(S.quillcoil.slow, S.quillcoil.slowTime),
    ],
    diagram: line(c, `A line ${say(c.reach)} m long that is drawn out and back to you.`),
  }),
  glyphstone: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Radius', c.size, 'm'),
      fact('Erupts after', S.glyphstone.wait, 's'),
      fact('Dazes', S.glyphstone.stun, 's', 'guardians never'),
      burns,
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Glows up to ${say(c.reach)} m away, then hits everything within ${say(c.size)} m.`
    ),
  }),
  foldwing: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Darts', S.foldwing.count, 'count'),
      fact('Each', c.damage / S.foldwing.count, 'damage'),
    ],
    diagram: draw(
      `Dart after dart, up to ${say(c.reach)} m. They bend a little towards the foe.`,
      path([-0.2, 0.7], [-0.7, 4], [-0.2, c.reach - 1.2]),
      path([0, 0.7], [0, c.reach - 1.2]),
      path([0.2, 0.7], [0.7, 4], [0.2, c.reach - 1.2]),
      foe(0, c.reach - 0.4),
      measure(-1.8, 0, -1.8, c.reach)
    ),
  }),
};

function page(c: HeroDef['charged'], { facts, diagram }: Entry): ChargedPage {
  return {
    name: c.name,
    description: c.desc,
    facts: [
      fact('Damage', c.damage, 'damage'),
      ...facts,
      fact('Hold for', c.time, 's'),
      fact(
        'Hits it can take',
        c.grit,
        'count',
        `before the charge breaks, ${say(c.grit + TUNING.charge.guardGrit)} behind a guard`
      ),
    ],
    diagram,
  };
}

/** The one it starts with, and the other it can be given later on. */
export function chargedPages(def: HeroDef): readonly [ChargedPage, ChargedPage] {
  const second = SECOND_CHARGED[def.id];
  return [page(def.charged, ENTRIES[def.id](def.charged)), page(second, SECOND_ENTRIES[def.id](second))];
}
