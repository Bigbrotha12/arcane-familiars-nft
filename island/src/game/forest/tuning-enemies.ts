/** What the three wild familiars of the forest need besides TUNING.enemies. */
export const WILD_TUNING = {
  /** Elites strike a little wider. */
  eliteArea: 1.2,
  duskpaw: {
    /** It sinks from here; further away it walks up. */
    range: 7,
    behind: 3.75,
    behindMin: 3,
    behindMax: 4.5,
    /** The eyes show at least this long. */
    minSink: 0.45,
    pounceSpeed: 20,
    knockback: 2,
  },
  lunadust: { range: 11, knockback: 0.8 },
  briarfang: { range: 7.5, briarEvery: 0.6, knockback: 2.4 },
} as const;

const DEG = Math.PI / 180;

/** Moonthief tuning. Wild familiars use TUNING.enemies and WILD_TUNING. */
export const MOONTHIEF_TUNING = {
  hp: 7800,
  radius: 1.8,
  height: 4.8,
  speed: 3,
  introTime: 1.5,
  phase2At: 0.6,
  phase3At: 0.28,
  transitionTime: 1.2,
  phaseSlowmo: 0.3,
  keepMin: 4,
  keepMax: 7,
  /** He turns back towards the middle this close to the edge, so his shades find ground. */
  rimMargin: 6,
  attackCooldown: 0.5,
  /** Phase 3 shortens the gaps between attacks by at most 12%. */
  phase3GapFactor: 0.88,
  swipe: { telegraph: 0.7, radius: 6.2, angle: 140 * DEG, damage: 26, recovery: 0.4, knockback: 3 },
  briarLine: { telegraph: 0.8, length: 12, width: 2.2, damage: 26, recovery: 0.4, knockback: 2 },
  wisps: {
    count: 4,
    telegraph: 0.8,
    /** They kindle in a ring this far from him. */
    ring: 2.6,
    radius: 0.42,
    speed: 4,
    turn: 1.8,
    life: 6,
    damage: 23,
    recovery: 0.4,
  },
  search: {
    interval: 16,
    phase3Interval: 14,
    liftTime: 1.5,
    shades: 3,
    shadeMin: 4,
    shadeMax: 6,
    shadeApart: 4,
    /** One of them opens within this distance of the hero. */
    shadeReach: 6,
    /** He walks up to at most this far from the hero before he lifts his head. */
    startRange: 10.5,
    approachTime: 2.5,
    /** He always takes a few steps between an attack and a search, and between a search and a dive. */
    approachMin: 0.4,
    diveAfter: 1.5,
    approachSpeed: 5.5,
    /** The light needs this long for a whole turn at its speed. */
    sweepTime: 5,
    turnSpeed: 64 * DEG,
    /** The light starts this far to the side of the hero and turns towards them. */
    startAngle: 140 * DEG,
    half: 22 * DEG,
    range: 16,
    caughtAfter: 0.15,
    caughtBursts: 3,
    caughtGap: 0.6,
    caughtWarn: 0.8,
    caughtRadius: 2.6,
    caughtDamage: 24,
    caughtShadeExtra: 2,
    snort: 0.4,
  },
  moonfall: { stun: 3.5, bonusTime: 6, bonusFactor: 1.3, returnTime: 0.6 },
  ambush: { breakEvery: 10, reel: 0.5 },
  sink: { interval: 8, sinkTime: 0.8, showTime: 0.9, behind: 2, radius: 3.5, damage: 26, recovery: 0.6, knockback: 3 },
  /** `maxBehind`: at most this far up the screen from him, so that both lights are seen. */
  shadow: { radius: 1.6, minGap: 6, maxGap: 7.5, maxBehind: 4, reluctance: 7, bossBias: -9 },
  duskpaws: { count: 2, again: 20, pounceDamage: 24 },
} as const;
