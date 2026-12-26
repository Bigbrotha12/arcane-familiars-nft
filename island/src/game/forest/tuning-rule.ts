export const RULE_TUNING = {
  shade: {
    radius: 2.1,
    /** Metres behind the enemy a reaction hit, along the blow. */
    behind: 3,
    openDelay: 0.3,
    duration: 8,
    max: 3,
    oldPerArena: 2,
    oldReturnTime: 12,
  },
  hide: {
    enterTime: 0.2,
    maxTime: 3,
    lockout: 2.5,
    /** An attack begun this soon after stepping out is still an ambush. */
    grace: 1.2,
  },
  ambush: {
    minDamage: 25,
    maxDamage: 90,
    chargeTime: 1,
    fearTime: 1,
    splashRadius: 3,
    splashFrac: 1 / 3,
    splashFlinch: 0.5,
    fearImmunity: 3,
  },
  gaze: {
    arena2Interval: 13,
    arena3Interval: 10,
    speed: 4.5,
    followTime: 3.5,
    warnTime: 0.7,
    radius: 2.4,
    heroDamage: 14,
    enemyDamage: 30,
    enemyRoot: 0.8,
  },
  start: {
    gateTime: 12,
  },
  curio: {
    range: 2.2,
    holdTime: 1.1,
    fireflyCooldownMul: 1.3,
    fireflyGazeMul: 2,
    moonWellHealFrac: 0.4,
  },
} as const;

export const CURIO_PROMPTS = {
  fireflyJar: 'Abilities come back 30% faster in the next arena, but the gaze comes twice as often.',
  moonWell: 'Everyone heals 40% of their health.',
} as const;
