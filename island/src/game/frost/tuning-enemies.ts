/** Queen of Frostpeak tuning. Wild familiars use TUNING.enemies. */
export const QUEEN_TUNING = {
  hp: 6700,
  radius: 1.7,
  height: 4.6,
  /** Slow drift. */
  speed: 2.3,
  introTime: 1.5,
  phase2At: 0.6,
  phase3At: 0.28,
  keepMin: 5,
  keepMax: 9,
  phaseSlowmo: 0.3,
  transitionTime: 1.2,
  attackCooldown: 0.35,
  /** Phase 3 shortens the gap between attacks by at most 12%. */
  phase3GapFactor: 0.88,
  lances: { telegraph: 0.8, count: 3, spread: 0.4, length: 11, width: 1.3, damage: 28, recovery: 0.45, knockback: 2.4 },
  snowflake: {
    telegraph: 1.0,
    arms: 6,
    length: 9,
    width: 1.2,
    damage: 28,
    turn: Math.PI / 6,
    recovery: 0.5,
    knockback: 2.4,
  },
  spin: { telegraph: 0.6, radius: 3.4, damage: 30, recovery: 0.4, knockback: 3.4, triggerRange: 4.8 },
  crown: { plates: 3, blockDamage: 120, stun: 3.5, bonusTime: 6, bonusFactor: 1.3 },
  sentinels: { interval: 14, phase1: 2, later: 3 },
  wake: { directions: 4, telegraph: 1.2, length: 6, width: 1.1, damage: 16, knockback: 1.8 },
  sigh: { interval: 16 },
  hushowls: { count: 2, resummon: 25 },
  winter: {
    interval: 18,
    firstDelay: 3,
    spots: 3,
    radius: 2.6,
    warnTime: 3,
    biteDamage: 15,
    biteGap: 0.6,
    dur: 4.2,
    heroNearMax: 8,
    recover: 0.5,
  },
} as const;

export const FROST_TUNING = QUEEN_TUNING;

/** Mammoss snowball size and hit margins, shared by the wild behaviour and the view. */
export const MAMMOSS_BALL = {
  radius: 0.55,
  maxRadius: 0.8,
  growFrom: 0.3,
  hitMargin: 0.25,
} as const;
