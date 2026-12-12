/** Shared deterministic noise for procedural drawing. */

/** Deterministic pseudo-random number in [0, 1) for a seed. */
export const noise = (seed) => ((Math.sin(seed * 127.1 + 311.7) * 43758.5453 % 1) + 1) % 1;
