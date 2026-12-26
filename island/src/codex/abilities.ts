import { CAVE_KITS } from '../game/caves/kits.ts';
import { EMBER_KITS } from '../game/ember/kits.ts';
import { FROST_KITS } from '../game/frost/kits.ts';
import { FOREST_KITS } from '../game/forest/kits.ts';
import { ARCHIVE_KITS } from '../game/archive/kits.ts';
import { FIXED_DT, TUNING } from '../game/tuning.ts';
import { around, dash, degrees, disc, draw, fact, foe, landsAt, lane, measure, path, percent, say } from './shapes.ts';
import type { AbilityId, AbilityPage, AnimName, Mark } from './types.ts';

type Entry = Pick<AbilityPage, 'detail' | 'facts' | 'diagram' | 'anim'>;

const T = TUNING.abilities;
const C = CAVE_KITS;
const E = EMBER_KITS;
const F = FROST_KITS;
const S = FOREST_KITS;
const R = ARCHIVE_KITS;

const play = (name: AnimName, seconds: number) => ({ name, seconds });

/** How often a zone strikes that counts up to `tick` and dies at `duration`. */
export function ticks(duration: number, tick: number): number {
  let n = 0;
  let sinceTick = 0;
  for (let t = FIXED_DT; ; t += FIXED_DT) {
    sinceTick += FIXED_DT;
    if (sinceTick >= tick) {
      sinceTick -= tick;
      n++;
    }
    if (t >= duration) return n;
  }
}

const more = (factor: number): number => percent(factor - 1);
const every = (seconds: number): string => `every ${say(seconds)} s`;

function fan(count: number, spread: number, length: number, shot: number): Mark[] {
  const marks: Mark[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i - (count - 1) / 2) * spread;
    marks.push(path([Math.sin(a) * 0.7, Math.cos(a) * 0.7], [Math.sin(a) * length, Math.cos(a) * length]));
    marks.push({ t: 'dot', x: Math.sin(a) * length * 0.55, z: Math.cos(a) * length * 0.55, r: shot, who: 'shot' });
  }
  return marks;
}

const cinderDashLength = T.cinderDash.speed * T.cinderDash.duration;
const honeyChargeLength = T.honeyCharge.speed * T.honeyCharge.duration;
const wispRange = E.foxfireTrio.speed * E.foxfireTrio.life;

export const ABILITIES: Record<AbilityId, Entry> = {
  cinderDash: {
    detail: 'You pass through enemies and the ground catches fire behind you.',
    facts: [
      fact('Damage', T.cinderDash.damage, 'damage', 'once to each enemy you pass'),
      fact('Length', cinderDashLength, 'm'),
      fact('Reach to each side', T.cinderDash.radius, 'm'),
      fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second to anyone standing in it'),
    ],
    diagram: dash(
      cinderDashLength,
      T.cinderDash.radius,
      `A straight dash of ${say(cinderDashLength)} m. It hits enemies within ${say(T.cinderDash.radius)} m of the line.`
    ),
    anim: play('charge', 0.7),
  },
  blazeRing: {
    detail: `It needs ${say(T.blazeRing.windup)} s to gather, then bursts. Whatever it touches keeps burning, and so does the ground.`,
    facts: [
      fact('Damage', T.blazeRing.damage, 'damage'),
      fact('Then burns for', T.blazeRing.burnDps * T.blazeRing.burnDur, 'damage', `over ${say(T.blazeRing.burnDur)} s`),
      fact('Radius', T.blazeRing.radius, 'm'),
      fact('Wind-up', T.blazeRing.windup, 's'),
    ],
    diagram: around(
      T.blazeRing.radius,
      'strike',
      `A ring all around you, ${say(T.blazeRing.radius)} m in every direction.`,
      foe(-2, 2.6)
    ),
    anim: play('cast', 0.8),
  },
  cometDive: {
    detail: 'A heavy slam where you land. Water on the ground becomes charged and shocks enemies standing in it.',
    facts: [
      fact('Damage', T.cometDive.damage, 'damage'),
      fact('Leap up to', T.cometDive.range, 'm'),
      fact('Slam radius', T.cometDive.radius, 'm'),
      fact('In the air', T.cometDive.airtime, 's'),
      fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: landsAt(
      T.cometDive.range,
      T.cometDive.radius,
      'strike',
      `A leap of up to ${say(T.cometDive.range)} m, then a slam ${say(T.cometDive.radius)} m around the landing spot.`
    ),
    anim: play('leap', 0.8),
  },
  starGuard: {
    detail:
      'It covers the whole team, so it holds when you swap. It only stops things that fly: a paw or a slam still hurts, though it takes one more to break a charged attack.',
    facts: [
      fact('Lasts', T.starGuard.duration, 's'),
      fact('Returned shot', T.starGuard.reflectDamage, 'damage'),
      fact('Steadies a charge', TUNING.charge.guardGrit, 'count', 'more hit before it breaks'),
    ],
    diagram: draw(
      'A shield close around whoever you are playing. Shots that touch it fly back at the nearest enemy.',
      { t: 'ring', x: 0, z: 0, inner: 0.7, outer: 1, tone: 'help' },
      foe(0.2, 5),
      path([0.4, 4.4], [0.5, 1.1]),
      path([-0.4, 1.1], [-0.2, 4.4])
    ),
    anim: play('cast', 0.8),
  },
  tideRush: {
    detail: 'The wave runs on without you and leaves puddles along its way, ready for something electric.',
    facts: [
      fact('Damage', T.tideRush.damage, 'damage'),
      fact('Runs', T.tideRush.distance, 'm'),
      fact('Width', T.tideRush.width, 'm'),
      fact('Speed', T.tideRush.speed, 'm/s'),
    ],
    diagram: draw(
      `A wave ${say(T.tideRush.width)} m wide that runs ${say(T.tideRush.distance)} m straight ahead.`,
      lane(T.tideRush.distance, T.tideRush.width, 'strike'),
      path([0, 0.6], [0, T.tideRush.distance]),
      foe(0.6, 5.5),
      measure(-2.2, 0, -2.2, T.tideRush.distance),
      measure(-T.tideRush.width / 2, T.tideRush.distance + 0.7, T.tideRush.width / 2, T.tideRush.distance + 0.7)
    ),
    anim: play('cast', 0.7),
  },
  healingSpring: {
    detail:
      'Only the familiar you are playing drinks from it, so swap the hurt one in. Standing in it all the way gives the full amount.',
    facts: [
      fact('Heals', T.healingSpring.healPerSec, 'health', 'a second while you stand in it'),
      fact('Lasts', T.healingSpring.duration, 's'),
      fact('In all', T.healingSpring.healPerSec * T.healingSpring.duration, 'health'),
      fact('Radius', T.healingSpring.radius, 'm'),
    ],
    diagram: around(
      T.healingSpring.radius,
      'help',
      `A round spring where you stand, ${say(T.healingSpring.radius)} m from the middle to the edge.`
    ),
    anim: play('cast', 0.8),
  },
  cloverLeap: {
    detail: 'Small enemies are held fast by clover for a moment after you land.',
    facts: [
      fact('Damage', T.cloverLeap.damage, 'damage'),
      fact('Leap up to', T.cloverLeap.range, 'm'),
      fact('Slam radius', T.cloverLeap.radius, 'm'),
      fact('Roots for', T.cloverLeap.rootTime, 's'),
    ],
    diagram: landsAt(
      T.cloverLeap.range,
      T.cloverLeap.radius,
      'strike',
      `A hop of up to ${say(T.cloverLeap.range)} m, then a slam ${say(T.cloverLeap.radius)} m around the landing spot.`
    ),
    anim: play('leap', 0.8),
  },
  thornGarden: {
    detail: 'The patch stays where you put it. Lead enemies through it, or pin them there with a combo.',
    facts: [
      fact('Damage', T.thornGarden.damage, 'damage', every(T.thornGarden.tick)),
      fact('Lasts', T.thornGarden.duration, 's'),
      fact(
        'In all',
        T.thornGarden.damage * ticks(T.thornGarden.duration, T.thornGarden.tick),
        'damage',
        'to an enemy that stays inside'
      ),
      fact('Slows by', percent(1 - T.thornGarden.slowFactor), '%'),
      fact('Radius', T.thornGarden.radius, 'm'),
      fact('Placed up to', T.thornGarden.range, 'm'),
    ],
    diagram: landsAt(
      T.thornGarden.range,
      T.thornGarden.radius,
      'linger',
      `A patch ${say(T.thornGarden.radius)} m in radius, placed up to ${say(T.thornGarden.range)} m away.`
    ),
    anim: play('cast', 0.7),
  },
  featherBlink: {
    detail: 'You always blink away from the nearest enemy. The gust does no damage; it buys room.',
    facts: [
      fact('Distance', T.featherBlink.distance, 'm', 'straight back'),
      fact('Gust radius', T.featherBlink.radius, 'm', 'around where you stood'),
      fact('Gust blows for', T.featherBlink.gustDuration, 's'),
      fact('Untouchable for', T.featherBlink.invuln, 's'),
    ],
    diagram: draw(
      `You jump ${say(T.featherBlink.distance)} m back, and a gust ${say(T.featherBlink.radius)} m in radius pushes from where you stood.`,
      disc(0, 0, T.featherBlink.radius, 'push'),
      path([0, -0.6], [0, -T.featherBlink.distance]),
      { t: 'dot', x: 0, z: -T.featherBlink.distance, r: 0.45, who: 'thing' },
      foe(0.3, 1.8),
      path([0.4, 2.4], [0.6, 4.6]),
      measure(-T.featherBlink.radius - 0.4, 0, -T.featherBlink.radius - 0.4, -T.featherBlink.distance),
      measure(0, 0, T.featherBlink.radius, 0)
    ),
    anim: play('dodge', 0.5),
  },
  whirlwind: {
    detail:
      'It drifts slowly the way you were aiming and drags enemies into the middle, which lines them up for a wide attack.',
    facts: [
      fact('Damage', T.whirlwind.damage, 'damage', every(T.whirlwind.tick)),
      fact('Lasts', T.whirlwind.duration, 's'),
      fact(
        'In all',
        T.whirlwind.damage * ticks(T.whirlwind.duration, T.whirlwind.tick),
        'damage',
        'to an enemy that stays inside'
      ),
      fact('Radius', T.whirlwind.radius, 'm'),
      fact('Placed up to', T.whirlwind.range, 'm'),
      fact('Drifts', T.whirlwind.speed * T.whirlwind.duration, 'm'),
    ],
    diagram: draw(
      `A whirl ${say(T.whirlwind.radius)} m in radius, set down up to ${say(T.whirlwind.range)} m away. It drifts another ${say(T.whirlwind.speed * T.whirlwind.duration)} m.`,
      disc(0, T.whirlwind.range, T.whirlwind.radius, 'strike'),
      {
        t: 'disc',
        x: 0,
        z: T.whirlwind.range + T.whirlwind.speed * T.whirlwind.duration,
        r: T.whirlwind.radius,
        tone: 'linger',
        dashed: true,
      },
      path([0, T.whirlwind.range], [0, T.whirlwind.range + T.whirlwind.speed * T.whirlwind.duration]),
      foe(1.6, T.whirlwind.range + 0.8),
      measure(-T.whirlwind.radius - 0.5, 0, -T.whirlwind.radius - 0.5, T.whirlwind.range),
      measure(0, T.whirlwind.range, T.whirlwind.radius, T.whirlwind.range)
    ),
    anim: play('cast', 0.7),
  },
  honeyCharge: {
    detail: 'Small enemies are swept up, carried to the end of the run and left dizzy there.',
    facts: [
      fact('Damage', T.honeyCharge.damage, 'damage', 'once to each enemy'),
      fact('Length', honeyChargeLength, 'm'),
      fact('Reach to each side', T.honeyCharge.radius, 'm'),
      fact('Dizzy for', T.honeyCharge.carryStun, 's', 'if carried'),
    ],
    diagram: dash(
      honeyChargeLength,
      T.honeyCharge.radius,
      `A straight charge of ${say(honeyChargeLength)} m that hits within ${say(T.honeyCharge.radius)} m of the line.`
    ),
    anim: play('charge', 0.9),
  },
  royalGuard: {
    detail: 'Enemies in range turn on you and leave your ally alone. The guard drops when you swap.',
    facts: [
      fact('Damage taken', percent(T.royalGuard.damageMul), '%', 'of the usual'),
      fact('Lasts', T.royalGuard.duration, 's'),
      fact('Steadies a charge', TUNING.charge.guardGrit, 'count', 'more hit before it breaks'),
      fact('Draws from', T.royalGuard.radius, 'm', 'around you'),
    ],
    diagram: around(
      T.royalGuard.radius,
      'help',
      `Every enemy within ${say(T.royalGuard.radius)} m comes for you.`,
      foe(-2.6, 3),
      path([-2.2, 2.5], [-0.7, 0.8]),
      foe(2.8, 2.6),
      path([2.4, 2.1], [0.7, 0.7])
    ),
    anim: play('windup', 1.2),
  },
  shellSpin: {
    detail: `Reach a wall and you bounce back along the way. You take ${percent(C.shellSpin.damageTakenMul)}% of the usual damage while you spin.`,
    facts: [
      fact('Damage', C.shellSpin.damage, 'damage', 'once to each enemy, and again after a bounce'),
      fact('Length', C.shellSpin.distance, 'm'),
      fact('Reach to each side', C.shellSpin.radius, 'm'),
    ],
    diagram: dash(
      C.shellSpin.distance,
      C.shellSpin.radius,
      `A spin of ${say(C.shellSpin.distance)} m that hits within ${say(C.shellSpin.radius)} m of the line.`
    ),
    anim: play('charge', 0.9),
  },
  tidalShell: {
    detail: `The bubble soaks up hits for the whole team until it is full or time runs out, and a hit it soaks up never breaks a charged attack. Then it bursts into ${C.tidalShell.puddleCount} puddles.`,
    facts: [
      fact('Soaks up', C.tidalShell.absorb, 'health', 'worth of damage'),
      fact('Lasts', C.tidalShell.duration, 's', 'at most'),
      fact('Shoves within', C.tidalShell.pushRadius, 'm', 'when it bursts'),
    ],
    diagram: draw(
      `A bubble around you. When it bursts it shoves everything within ${say(C.tidalShell.pushRadius)} m.`,
      disc(0, 0, C.tidalShell.pushRadius, 'push'),
      {
        t: 'ring',
        x: 0,
        z: 0,
        inner: C.tidalShell.bubbleRadius - 0.25,
        outer: C.tidalShell.bubbleRadius,
        tone: 'help',
      },
      foe(-0.4, 3),
      path([-0.5, 3.6], [-0.7, 4.8]),
      measure(0, 0, C.tidalShell.pushRadius, 0)
    ),
    anim: play('cast', 0.8),
  },
  burrow: {
    detail: `You can steer underground, move faster there and feel no wind. Press attack to come up early. For ${say(C.burrow.vulnDuration)} s after you surface you cannot act.`,
    facts: [
      fact('Damage', C.burrow.damage, 'damage'),
      fact('Radius', C.burrow.radius, 'm'),
      fact('Untouchable for', C.burrow.duration, 's'),
      fact('Speed underground', C.burrow.speedMul, 'x'),
    ],
    diagram: draw(
      `You travel underground for up to ${say(C.burrow.duration)} s, then burst out in a ring ${say(C.burrow.radius)} m in radius.`,
      disc(0, 6, C.burrow.radius, 'strike'),
      path([0, 0.6], [-0.7, 2.4], [0.5, 4.2], [0, 6]),
      foe(1, 6.8),
      measure(0, 6, C.burrow.radius, 6)
    ),
    anim: play('leap', 0.9),
  },
  geode: {
    detail: `Stay close to it: it heals you, and when you hit an enemy near it, it throws ${C.geode.shardCount} shards, at most once every ${say(C.geode.shardInterval)} s. When its time is up it shatters.`,
    facts: [
      fact('Heals', C.geode.healPerSec, 'health', `per second within ${say(C.geode.healRadius)} m`),
      fact('Each shard', C.geode.shardDamage, 'damage'),
      fact('Answers hits within', C.geode.triggerRadius, 'm'),
      fact('Stands for', C.geode.duration, 's'),
      fact('Shatters for', C.geode.shatterDamage, 'damage', `within ${say(C.geode.shatterRadius)} m`),
    ],
    diagram: draw(
      `A crystal where you stand. For ${say(C.geode.duration)} s it heals you and answers your hits within ${say(C.geode.triggerRadius)} m, then it shatters over ${say(C.geode.shatterRadius)} m.`,
      disc(0, 0, C.geode.shatterRadius, 'strike'),
      { t: 'dot', x: 0, z: 0.9, r: 0.45, who: 'thing' },
      foe(1.2, 2.2),
      foe(-1.7, 1.4),
      measure(0, 0, C.geode.shatterRadius, 0)
    ),
    anim: play('cast', 0.7),
  },
  swoop: {
    detail: `Catch ${C.swoop.refundHits} or more enemies in one pass and it is ready ${say(C.swoop.refund)} s sooner.`,
    facts: [
      fact('Damage', C.swoop.damage, 'damage', 'once to each enemy'),
      fact('Length', C.swoop.distance, 'm'),
      fact('Reach to each side', C.swoop.radius, 'm'),
    ],
    diagram: dash(
      C.swoop.distance,
      C.swoop.radius,
      `A swoop of ${say(C.swoop.distance)} m that hits within ${say(C.swoop.radius)} m of the line.`,
      foe(-0.6, 2.4),
      foe(0.2, 6.4)
    ),
    anim: play('charge', 0.8),
  },
  sonar: {
    detail: 'The ring marks everything with wind, so swap to any other element straight after for a combo.',
    facts: [
      fact('Damage', C.sonar.damage, 'damage'),
      fact('Slows by', percent(C.sonar.slow), '%', `for ${say(C.sonar.slowDuration)} s`),
      fact('Radius', C.sonar.radius, 'm', `reached in ${say(C.sonar.expandTime)} s`),
    ],
    diagram: around(
      C.sonar.radius,
      'strike',
      `A ring that grows from you out to ${say(C.sonar.radius)} m.`,
      { t: 'disc', x: 0, z: 0, r: C.sonar.radius * 0.62, tone: 'linger', dashed: true },
      { t: 'disc', x: 0, z: 0, r: C.sonar.radius * 0.3, tone: 'linger', dashed: true },
      foe(-3, 4),
      foe(3.6, 3.4)
    ),
    anim: play('cast', 0.7),
  },
  foxfireTrio: {
    detail: 'Each wisp picks its own enemy and curves after it. Wide open ground suits them best.',
    facts: [
      fact('Each wisp', E.foxfireTrio.damage, 'damage'),
      fact('Wisps', E.foxfireTrio.count, 'count'),
      fact('In all', E.foxfireTrio.damage * E.foxfireTrio.count, 'damage', 'if they all find one enemy'),
      fact('Fly up to', wispRange, 'm'),
    ],
    diagram: draw(
      `${E.foxfireTrio.count} wisps spread out and then curve towards enemies. They fly ${say(wispRange)} m at most.`,
      ...fan(E.foxfireTrio.count, E.foxfireTrio.spread, wispRange * 0.72, E.foxfireTrio.radius),
      foe(-2.6, 9),
      foe(0.6, 10.2),
      foe(3.4, 8.8),
      measure(-5.2, 0, -5.2, wispRange)
    ),
    anim: play('cast', 0.7),
  },
  cinderCloak: {
    detail:
      'While he is gone, wild familiars go for the spot where he vanished, so slip behind them. Bosses are not fooled. It has to be Foxfire who lands the strong hit: the cloak falls off when you swap.',
    facts: [
      fact('Unseen and unhurt for', E.cinderCloak.vanishTime, 's'),
      fact('Next hit', E.cinderCloak.hitMul, 'x', `within ${say(E.cinderCloak.window)} s`),
      fact(
        'And burns for',
        E.cinderCloak.burnDps * E.cinderCloak.burnSeconds,
        'damage',
        `over ${say(E.cinderCloak.burnSeconds)} s`
      ),
    ],
    diagram: draw(
      'No area of its own. You vanish where you stand and slip past, and your next hit is the strong one.',
      { t: 'disc', x: 0, z: 0, r: E.cinderCloak.castAreaRadius, tone: 'help', dashed: true },
      path([0.5, 0.6], [1.8, 2], [1.2, 3.6]),
      { t: 'dot', x: 1.1, z: 4, r: 0.45, who: 'thing' },
      foe(-0.2, 4.4)
    ),
    anim: play('dodge', 0.5),
  },
  tuskRush: {
    detail: 'Small enemies ride along on the tusks and are left dizzy where you stop.',
    facts: [
      fact('Damage', E.tuskRush.damage, 'damage', 'once to each enemy'),
      fact('Length', E.tuskRush.distance, 'm'),
      fact('Reach to each side', E.tuskRush.radius, 'm'),
      fact('Dizzy for', E.tuskRush.carryStun, 's', 'if carried'),
    ],
    diagram: dash(
      E.tuskRush.distance,
      E.tuskRush.radius,
      `A straight charge of ${say(E.tuskRush.distance)} m that hits within ${say(E.tuskRush.radius)} m of the line.`
    ),
    anim: play('charge', 0.9),
  },
  basaltHide: {
    detail:
      'Stay close to them while you wait: the shockwave goes off around you when the hide falls away. Swap out early and there is none.',
    facts: [
      fact('Damage taken', percent(E.basaltHide.damageMul), '%', 'of the usual'),
      fact('Lasts', E.basaltHide.duration, 's'),
      fact('Steadies a charge', TUNING.charge.guardGrit, 'count', 'more hit before it breaks'),
      fact('Shockwave', E.basaltHide.damage, 'damage'),
      fact('Radius', E.basaltHide.radius, 'm'),
    ],
    diagram: around(
      E.basaltHide.radius,
      'strike',
      `A shockwave ${say(E.basaltHide.radius)} m around you, ${say(E.basaltHide.duration)} s after you start.`,
      foe(-1.4, 2)
    ),
    anim: play('windup', 1.2),
  },
  bigHop: {
    detail: 'A light enemy gets shoved, and the puddle stays wet for something electric.',
    facts: [
      fact('Damage', E.bigHop.damage, 'damage'),
      fact('Leap up to', E.bigHop.range, 'm'),
      fact('Slam radius', E.bigHop.radius, 'm'),
      fact('Puddle', E.bigHop.puddleRadius, 'm', 'in radius'),
    ],
    diagram: landsAt(
      E.bigHop.range,
      E.bigHop.radius,
      'strike',
      `A hop of up to ${say(E.bigHop.range)} m, then a slam ${say(E.bigHop.radius)} m around the landing spot.`
    ),
    anim: play('leap', 0.8),
  },
  boilOver: {
    detail: 'The cloud stays with the familiar you are playing, even after a swap. Walk it into them.',
    facts: [
      fact('Damage', E.boilOver.damage, 'damage', every(E.boilOver.tickInterval)),
      fact('Lasts', E.boilOver.duration, 's'),
      fact(
        'In all',
        E.boilOver.damage * Math.floor(E.boilOver.duration / E.boilOver.tickInterval + 1e-9),
        'damage',
        'to an enemy that stays inside'
      ),
      fact('Slows by', percent(1 - E.boilOver.slowFactor), '%'),
      fact('Radius', E.boilOver.radius, 'm'),
    ],
    diagram: around(
      E.boilOver.radius,
      'linger',
      `A cloud ${say(E.boilOver.radius)} m around you that moves when you move.`,
      foe(-1.2, 1.6)
    ),
    anim: play('cast', 0.8),
  },
  snowDouble: {
    detail: 'Enemies go for the hare instead of you. When it melts it bursts among them.',
    facts: [
      fact('Dash', F.snowDouble.distance, 'm'),
      fact('Hare lasts', F.snowDouble.hareDuration, 's'),
      fact('Draws from', F.snowDouble.lureRange, 'm', 'around it'),
      fact('Bursts for', F.snowDouble.burstDamage, 'damage', `within ${say(F.snowDouble.burstRadius)} m`),
    ],
    diagram: draw(
      `You dash ${say(F.snowDouble.distance)} m. The hare stays behind and bursts over ${say(F.snowDouble.burstRadius)} m.`,
      disc(0, 0, F.snowDouble.burstRadius, 'strike'),
      path([0, 0.6], [0, F.snowDouble.distance]),
      { t: 'dot', x: 0, z: F.snowDouble.distance, r: 0.45, who: 'thing' },
      foe(-1.5, 0.9),
      foe(1.3, -1.1),
      measure(-F.snowDouble.burstRadius - 0.5, 0, -F.snowDouble.burstRadius - 0.5, F.snowDouble.distance),
      measure(0, 0, F.snowDouble.burstRadius, 0)
    ),
    anim: play('charge', 0.7),
  },
  glitterRun: {
    detail: 'Run circles around them. The trail marks enemies with light, ready for a combo.',
    facts: [
      fact('Speed', F.glitterRun.speedMul, 'x', `for ${say(F.glitterRun.duration)} s`),
      fact('Trail', F.glitterRun.damage, 'damage', every(F.glitterRun.tickInterval)),
      fact('Trail stays', F.glitterRun.trailDuration, 's'),
      fact('Trail width', F.glitterRun.trailRadius * 2, 'm'),
    ],
    diagram: draw(
      `The trail is ${say(F.glitterRun.trailRadius * 2)} m wide and stays where you ran for ${say(F.glitterRun.trailDuration)} s.`,
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const a = (i / 6) * Math.PI * 0.9;
        return disc(-2.6 + 2.6 * Math.cos(a), -2.6 * Math.sin(a), F.glitterRun.trailRadius, 'linger');
      }),
      path([-4.9, -0.6], [-4.4, -1.9], [-2.6, -2.6], [-0.8, -1.9], [-0.1, -0.7]),
      foe(-2.4, -0.2)
    ),
    anim: play('charge', 1.4),
  },
  silentDive: {
    detail: 'While you are up there nothing can touch you.',
    facts: [
      fact('Damage', F.silentDive.damage, 'damage'),
      fact('Dive up to', F.silentDive.range, 'm'),
      fact('Radius', F.silentDive.radius, 'm'),
      fact('Untouchable for', F.silentDive.airtime, 's'),
    ],
    diagram: landsAt(
      F.silentDive.range,
      F.silentDive.radius,
      'strike',
      `A dive on a spot up to ${say(F.silentDive.range)} m away, hitting ${say(F.silentDive.radius)} m around it.`
    ),
    anim: play('leap', 0.9),
  },
  blizzardWings: {
    detail: 'More push than pain. It clears the ground in front of you.',
    facts: [
      fact('Damage', F.blizzardWings.damage, 'damage'),
      fact('Reach', F.blizzardWings.range, 'm'),
      fact('Width', degrees(F.blizzardWings.angle), 'deg'),
    ],
    diagram: draw(
      `A cone ${degrees(F.blizzardWings.angle)} degrees wide that reaches ${say(F.blizzardWings.range)} m.`,
      { t: 'sector', r: F.blizzardWings.range, half: F.blizzardWings.angle / 2, dir: 0, tone: 'push' },
      foe(-0.8, 3.6),
      path([-1, 4.3], [-1.5, 6.4]),
      foe(1.2, 4.2),
      path([1.4, 4.9], [2, 6.9]),
      measure(
        0,
        0,
        Math.sin(F.blizzardWings.angle / 2) * F.blizzardWings.range,
        Math.cos(F.blizzardWings.angle / 2) * F.blizzardWings.range
      )
    ),
    anim: play('cast', 0.7),
  },
  snowball: {
    detail: 'It does the least right in front of you and the most at the far end, so give it room to grow.',
    facts: [
      fact('Damage at first', F.snowball.damageStart, 'damage'),
      fact('Damage at the end', F.snowball.damageEnd, 'damage'),
      fact('Rolls', F.snowball.range, 'm'),
      fact('Grows to', F.snowball.radiusEnd * 2, 'm', `across, from ${say(F.snowball.radiusStart * 2)} m`),
    ],
    diagram: draw(
      `A ball that rolls ${say(F.snowball.range)} m and grows from ${say(F.snowball.radiusStart * 2)} m to ${say(F.snowball.radiusEnd * 2)} m across.`,
      lane(F.snowball.range, F.snowball.radiusStart * 2, 'strike', 0, F.snowball.radiusEnd * 2),
      path([0, 0.6], [0, F.snowball.range]),
      { t: 'dot', x: 0, z: F.snowball.range - 1.1, r: 1.1, who: 'thing' },
      foe(0.3, 5),
      measure(-F.snowball.radiusEnd - 0.6, 0, -F.snowball.radiusEnd - 0.6, F.snowball.range)
    ),
    anim: play('cast', 0.8),
  },
  woollyHuddle: {
    detail:
      'Stay in to the end: swap out early and there is no heal. Nothing can push or slow you meanwhile, and a hit the wool soaks up never breaks a charged attack.',
    facts: [
      fact('Shield', F.woollyHuddle.shield, 'health', 'worth of damage'),
      fact('Lasts', F.woollyHuddle.duration, 's'),
      fact('Then heals', F.woollyHuddle.heal, 'health', 'for everyone on the team'),
    ],
    diagram: draw(
      'A thick coat around you alone. The heal at the end reaches the team wherever they are.',
      { t: 'ring', x: 0, z: 0, inner: 0.7, outer: 1.1, tone: 'help' },
      foe(-0.4, 2.8),
      path([-0.3, 2.2], [-0.15, 1.3])
    ),
    anim: play('windup', 1.2),
  },
  duskPounce: {
    detail:
      'For a moment wild familiars still see you where you jumped from. In the Shadow Forest you can hide in the shade you left.',
    facts: [
      fact('Damage', S.duskPounce.damage, 'damage'),
      fact('Leap', S.duskPounce.range, 'm'),
      fact('Radius', S.duskPounce.radius, 'm'),
      fact('Shade stays', S.duskPounce.shadeTime, 's'),
    ],
    diagram: landsAt(
      S.duskPounce.range,
      S.duskPounce.radius,
      'strike',
      `A leap of ${say(S.duskPounce.range)} m that hits ${say(S.duskPounce.radius)} m around the landing.`
    ),
    anim: play('leap', 0.8),
  },
  nineLives: {
    detail:
      'Best just before a big blow lands: that hit misses, and your claws answer. If nobody tries, part of the wait is forgiven.',
    facts: [
      fact('Lasts', S.nineLives.duration, 's'),
      fact('Damage', S.nineLives.damage, 'damage'),
      fact('Radius', S.nineLives.radius, 'm'),
      fact('Comes back unused', percent(S.nineLives.refund), '%', 'of the cooldown'),
    ],
    diagram: around(
      S.nineLives.radius,
      'strike',
      `Fire claws at everything within ${say(S.nineLives.radius)} m of you.`,
      foe(0.6, 1.5)
    ),
    anim: play('cast', 0.7),
  },
  moonbeam: {
    detail: 'Turn while it shines and the light turns with you.',
    facts: [
      fact('Damage', S.moonbeam.damage, 'damage', every(S.moonbeam.tick)),
      fact('Reach', S.moonbeam.range, 'm'),
      fact('Shines for', S.moonbeam.duration, 's'),
    ],
    diagram: landsAt(
      S.moonbeam.range,
      S.moonbeam.radius,
      'strike',
      `Moonlight up to ${say(S.moonbeam.range)} m away, ${say(S.moonbeam.radius * 2)} m across.`
    ),
    anim: play('cast', 0.9),
  },
  dreamDust: {
    detail:
      'Only a blow of your own wakes a sleeper, so make it a heavy one. Guardians do not sleep, they just get a little slower.',
    facts: [
      fact('Sleep', S.dreamDust.sleep, 's', `${say(S.dreamDust.eliteSleep)} s for elites`),
      fact('Waking hit', S.dreamDust.wakeMul, 'x', 'the damage'),
      fact('Reach', S.dreamDust.range, 'm'),
      fact('Radius', S.dreamDust.radius, 'm'),
    ],
    diagram: landsAt(
      S.dreamDust.range,
      S.dreamDust.radius,
      'linger',
      `A cloud up to ${say(S.dreamDust.range)} m away that covers ${say(S.dreamDust.radius)} m around it.`
    ),
    anim: play('cast', 0.8),
  },
  brambleRun: {
    detail: 'Lead them over the briars: they catch each foe once and keep scratching.',
    facts: [
      fact('Damage', S.brambleRun.damage, 'damage'),
      fact('Length', S.brambleRun.distance, 'm'),
      fact('Radius', S.brambleRun.radius, 'm'),
      fact('Briars', S.brambleRun.briarDamage, 'damage', every(S.brambleRun.briarTick)),
      fact('Briars stay', S.brambleRun.briarTime, 's'),
    ],
    diagram: dash(
      S.brambleRun.distance,
      S.brambleRun.radius,
      `A straight dash of ${say(S.brambleRun.distance)} m with thorns in its wake.`
    ),
    anim: play('charge', 0.7),
  },
  packHowl: {
    detail: 'Howl first, then let the whole pack loose. It counts for tamed friends too.',
    facts: [
      fact('More damage', more(S.packHowl.damageMul), '%', `for ${say(S.packHowl.duration)} s`),
      fact('Flinch', S.packHowl.flinch, 's', `within ${say(S.packHowl.radius)} m`),
    ],
    diagram: around(
      S.packHowl.radius,
      'push',
      `Enemies within ${say(S.packHowl.radius)} m flinch. Your friends hear it anywhere.`,
      foe(-1.4, 2.2)
    ),
    anim: play('cast', 1.1),
  },
  flourish: {
    detail: 'Glide past them, not at them: whoever follows you runs into the ink.',
    facts: [
      fact('Damage', R.flourish.damage, 'damage'),
      fact('Length', R.flourish.distance, 'm'),
      fact('Untouchable', R.flourish.invuln, 's'),
      fact('Ink', R.flourish.inkDamage, 'damage', every(R.flourish.inkTick)),
      fact('Ink stays', R.flourish.inkTime, 's', `and slows by ${percent(R.flourish.slow)}%`),
    ],
    diagram: dash(
      R.flourish.distance,
      R.flourish.radius,
      `An S of ${say(R.flourish.distance)} m that strikes ${say(R.flourish.radius)} m to each side.`
    ),
    anim: play('leap', 0.7),
  },
  rewrite: {
    detail:
      'It hits as water, whatever it was before, and your friend can still use the real one. Some abilities belong to one familiar alone: those are skipped. With nothing to repeat it writes a Flourish.',
    facts: [fact('Strength', percent(R.rewrite.power), '%', 'of the ability it repeats')],
    diagram: around(1.2, 'help', 'It looks like the ability it repeats, written in ink.', foe(0.5, 3)),
    anim: play('cast', 0.8),
  },
  wardStone: {
    detail: 'Put it down where you want to stand, then stay there and swing.',
    facts: [
      fact('Less damage taken', percent(R.wardStone.guard), '%', `inside, for ${say(R.wardStone.duration)} s`),
      fact('Steadies a charge', TUNING.charge.guardGrit, 'count', 'more hit before it breaks'),
      fact('Burning', R.wardStone.burnDps, 'damage', 'a second to foes inside'),
      fact('Reach', R.wardStone.range, 'm'),
      fact('Radius', R.wardStone.radius, 'm'),
    ],
    diagram: landsAt(
      R.wardStone.range,
      R.wardStone.radius,
      'help',
      `A rune up to ${say(R.wardStone.range)} m away that covers ${say(R.wardStone.radius)} m around it.`
    ),
    anim: play('cast', 0.9),
  },
  tabletToss: {
    detail: 'Throw it into a crowd. With nobody else near, it has nowhere to leap.',
    facts: [
      fact('Damage', R.tabletToss.damage, 'damage', 'once to each enemy'),
      fact('Leaps between', R.tabletToss.targets, 'count', `enemies up to ${say(R.tabletToss.leap)} m apart`),
      fact('Reach', R.tabletToss.range, 'm'),
      fact('Ready sooner', R.tabletToss.refund, 's', 'for every enemy after the first'),
    ],
    diagram: draw(
      `A tablet that flies up to ${say(R.tabletToss.range)} m, leaps on from there and comes back.`,
      foe(0.4, 4),
      foe(-1.6, 5.6),
      foe(0.6, 7.2),
      path([0, 0.6], [0.4, 4], [-1.6, 5.6], [0.6, 7.2]),
      measure(1.8, 0, 1.8, R.tabletToss.range)
    ),
    anim: play('attack2', 0.7),
  },
  thousandCranes: {
    detail: 'They fly with you, so go where it is crowded.',
    facts: [
      fact('Damage', R.thousandCranes.damage, 'damage', every(R.thousandCranes.interval)),
      fact('Cranes', R.thousandCranes.cranes, 'count'),
      fact('Lasts', R.thousandCranes.duration, 's'),
      fact('Radius', R.thousandCranes.radius, 'm'),
    ],
    diagram: around(
      R.thousandCranes.radius,
      'strike',
      `Cranes circle you and strike within ${say(R.thousandCranes.radius)} m.`,
      foe(0.6, 1.8)
    ),
    anim: play('cast', 0.8),
  },
  foldAway: {
    detail: 'Nothing can touch a sheet of paper from the side. The gust shoves them off as you unfold.',
    facts: [
      fact('Untouchable', R.foldAway.duration, 's', `and ${more(R.foldAway.speedMul)}% faster`),
      fact('Damage', R.foldAway.damage, 'damage'),
      fact('Shoves', R.foldAway.push, 'm'),
      fact('Radius', R.foldAway.radius, 'm'),
    ],
    diagram: around(
      R.foldAway.radius,
      'push',
      `The gust shoves back everything within ${say(R.foldAway.radius)} m.`,
      foe(-0.6, 1.9)
    ),
    anim: play('dodge', 0.6),
  },
};
