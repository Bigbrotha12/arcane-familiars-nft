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
    /** At most this part of the smaller shade's width lies inside another one. */
    maxOverlap: 1 / 3,
    sinkTime: 0.5,
    burstTime: 0.6,
    /** One perfect dodge in this many seconds opens a shade. */
    dodgeInterval: 4,
    placeStep: 0.25,
  },
  hide: {
    enterTime: 0.2,
    maxTime: 3,
    /** An old shade the hero leaves after this long goes to rest. */
    useTime: 1,
    lockout: 2.5,
    /** An attack begun this soon after stepping out is still an ambush. */
    grace: 1.2,
    /** A hidden hero is forgiven this much of a step over the rim. */
    leaveMargin: 0.2,
  },
  ambush: {
    minDamage: 25,
    maxDamage: 90,
    chargeTime: 1,
    fearTime: 1,
    splashRadius: 3,
    splashFrac: 1 / 3,
    splashFlinch: 0.5,
    /** Runs from the end of a fright. */
    fearImmunity: 3,
    /** A held attack waits for the eyes only while somebody is this near. */
    holdRange: 12,
    /** An attack that has not landed after this long is no ambush any more. */
    castMemory: 6,
  },
  gaze: {
    arena2Interval: 9,
    arena3Interval: 6,
    /** Never sooner than this after the start of an arena. */
    firstDelay: 6,
    /** How far from the hero the ring appears. */
    startDistance: 7,
    speed: 4.5,
    followTime: 3.5,
    warnTime: 0.7,
    radius: 2.4,
    heroDamage: 34,
    enemyDamage: 30,
    enemyRoot: 0.8,
    witherTime: 1,
  },
  start: {
    gateTime: 12,
    /** Hidden this long, the eye of the door falls shut. */
    hiddenTime: 0.8,
  },
  boon: {
    longDuskTimeMul: 2,
    longDuskRadiusMul: 1.5,
    mothTargets: 4,
    mothDamage: 20,
    mothRange: 12,
    patientChargeMul: 2,
    nightCooldownRefund: 0.25,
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
  fireflyJar: 'Abilities come back 30% faster in the next arena, but the forest looks for you twice as often.',
  moonWell: 'Everyone heals 40% of their health.',
} as const;
