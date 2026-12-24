/**
 * Opaque things draw in this order. Whatever covers the ground (grass, props, creatures) goes first, so
 * the costly ground shader skips the pixels behind them, and the backdrop fills only what is left.
 */
export const GROUND_ORDER = 50;
export const BACKDROP_ORDER = 90;
