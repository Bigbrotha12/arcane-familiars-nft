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
  hp: 7200,
  radius: 1.8,
  height: 4.8,
  speed: 2.5,
  introTime: 1.5,
  phase2At: 0.6,
  phase3At: 0.28,
  transitionTime: 1.2,
  phaseSlowmo: 0.3,
  keepMin: 4,
  keepMax: 8,
  /** He turns back towards the middle this close to the edge, so his shades find ground. */
  rimMargin: 6,
  attackCooldown: 0.55,
  /** Phase 3 shortens the gaps between attacks by at most 12%. */
  phase3GapFactor: 0.88,
  swipe: { telegraph: 0.7, radius: 5.5, angle: 130 * DEG, damage: 22, recovery: 0.55, knockback: 3 },
  briarLine: { telegraph: 0.8, length: 12, width: 1.6, damage: 18, recovery: 0.5, knockback: 2 },
  wisps: {
    count: 3,
    telegraph: 0.8,
    /** They kindle in a ring this far from him. */
    ring: 2.6,
    radius: 0.42,
    speed: 3.6,
    turn: 1.8,
    life: 6,
    damage: 14,
    recovery: 0.5,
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
    approachTime: 6,
    /** He always takes a few steps between an attack and a search, and between a search and a dive. */
    approachMin: 0.4,
    diveAfter: 1.5,
    approachSpeed: 5.5,
    /** The light needs this long for a whole turn at its speed. */
    sweepTime: 5.8,
    turnSpeed: 55 * DEG,
    half: 22 * DEG,
    range: 16,
    caughtAfter: 0.15,
    caughtBursts: 3,
    caughtGap: 0.6,
    caughtWarn: 0.8,
    caughtRadius: 2.2,
    caughtDamage: 14,
    caughtShadeExtra: 2,
    snort: 0.6,
  },
  moonfall: { stun: 3.5, bonusTime: 6, bonusFactor: 1.3, returnTime: 0.6 },
  ambush: { breakEvery: 6, reel: 0.6 },
  sink: { interval: 12, sinkTime: 0.8, showTime: 0.9, behind: 2, radius: 2.8, damage: 20, recovery: 0.8, knockback: 3 },
  shadow: { radius: 1.6, minGap: 8, reluctance: 7, bossBias: -9 },
  duskpaws: { count: 2, again: 25 },
} as const;
