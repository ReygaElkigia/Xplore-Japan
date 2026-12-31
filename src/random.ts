export type Random = () => number;

/** The same row of numbers every time, between 0 and 1. */
export const randomFrom = (seed: number): Random => () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
