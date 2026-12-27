/** Metres and seconds. */
export const BLIGHT = {
  /** Before the blight starts to move in a new fight. */
  startDelay: 2,
  /** How fast its edge comes in, in m/s, on islands 1 to 3 and per phase of the guardian. */
  creep: { arenas: [0.5, 0.55, 0.6], boss: [0.4, 0.5, 0.6] },
  /** The edge never comes closer to the middle than this. */
  hold: { arenas: [6, 6, 5.5], boss: [10, 9, 8] },
  /** A combo burns a hole of this size and pushes the whole edge back by this share of the way it has come. */
  burnRadius: 4.4,
  burnPush: 0.08,
  /** How long a burnt hole stays green at its rim and, on top of that, at its middle. */
  regrow: 5,
  regrowMiddle: 4,
  /** A hero may stand in it this long before it hurts. */
  grace: 0.7,
  tickEvery: 0.6,
  tickDamage: 5,
  /** It takes no hero below this part of its health. */
  floor: 0.1,
  /** Damage on a foe that stands in it. */
  foeFactor: 0.65,
  /** The guardian shakes the blight loose when he runs into the barrier. */
  wallBurnRadius: 6,
} as const;

export const SECOND_GUARDIAN = {
  hpMul: 1.2,
  seeds: {
    count: 5,
    radius: 2.1,
    /** How far around the hero they land. */
    spread: 6,
    telegraph: 1.05,
    recovery: 0.7,
    damage: 20,
    patchRadius: 2.9,
    patchTime: 10,
  },
} as const;
