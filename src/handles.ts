/** What one can use on the street: the first number of each thing that `Mesh.handle` tells of. */
export const Use = { drinks: 1, bin: 2, bench: 3, shop: 4, stamp: 5, fortune: 6 } as const;

/** So many numbers for each: what it is, three for where it is, how far it is turned to the left, and one more about it. */
export const HANDLE = 6;
/** That one number for a shop: its sign, and after the point how early it opens, see `Throw.Open`. */
export const shopNumber = (sign: number, opens: number) => sign + Math.min(0.999, opens);
