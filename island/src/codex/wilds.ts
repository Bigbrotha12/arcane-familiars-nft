import type { WildId } from '../core/contracts.ts';
import { TUNING } from '../game/tuning.ts';
import { fact, percent, say } from './shapes.ts';
import type { AllyPage, Fact, WildPage } from './types.ts';

const W = TUNING.enemies;
const A = TUNING.assist;
const elite = TUNING.elite;

const behind = (what: string): string =>
  `${what} From the front its armour lets only half through, so hit it from behind.`;

export const WILD_LIFE: Record<WildId, Pick<WildPage, 'fights' | 'answer' | 'facts'>> = {
  fernhop: {
    fights: `Crouches for ${say(W.fernhop.pounceTelegraph)} s, then pounces on the circle it marked. Elites pounce ${elite.fernhopChain} times in a row.`,
    answer: 'Step out of the circle, then hit back while it finds its feet.',
    facts: [
      fact('Health', W.fernhop.hp, 'health'),
      fact('Pounce', W.fernhop.pounceDamage, 'damage'),
      fact('Circle', W.fernhop.pounceRadius, 'm', 'radius'),
    ],
  },
  zephyrPip: {
    fights: `Keeps about ${say(W.zephyrPip.keepDistance)} m away and throws a fan of ${W.zephyrPip.dartCount} darts. Come close and it blinks off, then needs ${say(W.zephyrPip.blinkCooldown)} s before it can do that again.`,
    answer: 'Make it blink once, then catch it with a dash or a leap.',
    facts: [
      fact('Health', W.zephyrPip.hp, 'health'),
      fact('Dart', W.zephyrPip.dartDamage, 'damage', 'each'),
      fact('Dart speed', W.zephyrPip.dartSpeed, 'm/s'),
    ],
  },
  honeyguard: {
    fights: `Slams the ground in front of it when you are near, and charges down a marked lane when you are not. Elites send out a ring after the slam that you have to dodge through.`,
    answer: behind(`Lure its charge into the edge of the arena: it is stunned for ${say(W.honeyguard.chargeStun)} s.`),
    facts: [
      fact('Health', W.honeyguard.hp, 'health'),
      fact('Slam', W.honeyguard.slamDamage, 'damage', `${say(W.honeyguard.slamRange)} m in front`),
      fact('Charge', W.honeyguard.chargeDamage, 'damage'),
    ],
  },
  driftshell: {
    fights: `Spins along a marked line and bounces off the edge ${W.driftshell.spinBounces} times, then sits dizzy.`,
    answer: `Stay off the line and count the bounces. You have ${say(W.driftshell.dizzyTime)} s while it is dizzy.`,
    facts: [
      fact('Health', W.driftshell.hp, 'health'),
      fact('Spin', W.driftshell.spinDamage, 'damage'),
      fact('Dizzy', W.driftshell.dizzyTime, 's'),
    ],
  },
  geodig: {
    fights: `Digs in and comes for you as a mound, for ${say(W.geodig.burrowTime)} s at most. Then it erupts and throws ${W.geodig.shardCount} shards.`,
    answer: 'Watch the mound. Move when the circle shows, and slip between the shards.',
    facts: [
      fact('Health', W.geodig.hp, 'health'),
      fact('Eruption', W.geodig.eruptDamage, 'damage', `${say(W.geodig.eruptRadius)} m around it`),
      fact('Shard', W.geodig.shardDamage, 'damage', 'each'),
    ],
  },
  pingwing: {
    fights: `Sends out a ring of sound that grows to ${say(W.pingwing.ringRadius)} m, or swoops at you in a straight line.`,
    answer: 'Dodge through the ring rather than away from it. Sidestep the swoop.',
    facts: [
      fact('Health', W.pingwing.hp, 'health'),
      fact('Ring', W.pingwing.ringDamage, 'damage'),
      fact('Swoop', W.pingwing.swoopDamage, 'damage', `${say(W.pingwing.swoopLength)} m long`),
    ],
  },
  foxfire: {
    fights: `Keeps its distance and lobs a fireball at a marked spot. Cornered, it blinks away, at most every ${say(W.foxfire.blinkCooldown)} s.`,
    answer: 'Leave the spot, then close in. After one blink it has to stand and take it.',
    facts: [
      fact('Health', W.foxfire.hp, 'health'),
      fact('Fireball', W.foxfire.lobDamage, 'damage', `${say(W.foxfire.lobRadius)} m around the spot`),
    ],
  },
  basaltusk: {
    fights: `Lowers its head for ${say(W.basaltusk.chargeTelegraph)} s and charges ${say(W.basaltusk.chargeLength)} m in a line.`,
    answer: behind(
      `Stand behind glass: charging onto it shatters the glass and stuns it for ${say(W.basaltusk.glassStun)} s.`
    ),
    facts: [
      fact('Health', W.basaltusk.hp, 'health'),
      fact('Charge', W.basaltusk.chargeDamage, 'damage'),
      fact('Stunned by glass', W.basaltusk.glassStun, 's'),
    ],
  },
  kettletoad: {
    fights: `Swells and whistles for ${say(W.kettletoad.swellTime)} s, then lets off a ring of steam that grows to ${say(W.kettletoad.ringRadius)} m.`,
    answer: 'Hit it while it whistles, and dodge through the ring when it comes.',
    facts: [
      fact('Health', W.kettletoad.hp, 'health'),
      fact('Steam ring', W.kettletoad.ringDamage, 'damage'),
      fact('Whistle', W.kettletoad.swellTime, 's'),
    ],
  },
  glinthare: {
    fights: 'Marks three landing spots in a zigzag towards you and bounds from one to the next.',
    answer: `Step off the zigzag. It rests for ${say(W.glinthare.restTime)} s after the last bound.`,
    facts: [
      fact('Health', W.glinthare.hp, 'health'),
      fact('Bound', W.glinthare.boundDamage, 'damage', `${say(W.glinthare.boundRadius)} m around each spot`),
      fact('Rest', W.glinthare.restTime, 's'),
    ],
  },
  hushowl: {
    fights: `Rises out of sight. Its shadow follows you for ${say(W.hushowl.shadowTime)} s, stops, and ${say(W.hushowl.lockTime)} s later it dives there.`,
    answer: `Keep walking until the shadow stops, then step away. It sits dazed for ${say(W.hushowl.dazeTime)} s.`,
    facts: [
      fact('Health', W.hushowl.hp, 'health'),
      fact('Dive', W.hushowl.diveDamage, 'damage', `${say(W.hushowl.diveRadius)} m around the shadow`),
      fact('Dazed', W.hushowl.dazeTime, 's'),
    ],
  },
  mammoss: {
    fights: `Rolls up a snowball for ${say(W.mammoss.rollTime)} s and shoves it down a marked line.`,
    answer:
      'Hit the ball. It turns round, freezes the first enemy it meets and cannot hurt you any more. With nobody else about, it goes back to the Mammoss.',
    facts: [
      fact('Health', W.mammoss.hp, 'health'),
      fact('Snowball', W.mammoss.ballDamage, 'damage'),
      fact('Rolls', W.mammoss.ballLength, 'm'),
    ],
  },
};

const work = (id: WildId, ...more: Fact[]): Fact[] => [
  fact('Damage', A[id].damage, 'damage'),
  fact('Acts every', A[id].cooldown, 's'),
  fact('Within', A[id].reach, 'm'),
  ...more,
];

export const ALLY_FACTS: Record<WildId, readonly Fact[]> = {
  fernhop: work('fernhop'),
  zephyrPip: work('zephyrPip'),
  honeyguard: work(
    'honeyguard',
    fact('Holds their attention', A.honeyguard.tauntTime, 's', `enemies within ${say(A.honeyguard.tauntRange)} m`)
  ),
  driftshell: work('driftshell'),
  geodig: work('geodig'),
  pingwing: work('pingwing', fact('Ring', A.pingwing.radius, 'm', 'radius')),
  foxfire: work('foxfire'),
  basaltusk: work('basaltusk'),
  kettletoad: work('kettletoad', fact('Hardens a lava pool every', A.kettletoad.hardenEvery, 's')),
  glinthare: work('glinthare'),
  hushowl: work('hushowl'),
  mammoss: work('mammoss', fact('Slows by', percent(A.mammoss.slow), '%', `for ${say(A.mammoss.slowTime)} s`)),
};

/** The game writes "Joins you: pounces on your target". */
export function allyPage(id: WildId, role: string): AllyPage {
  const does = role.replace(/^Joins you:\s*/, '');
  return { does: `${does.charAt(0).toUpperCase()}${does.slice(1)}.`, facts: ALLY_FACTS[id] };
}
