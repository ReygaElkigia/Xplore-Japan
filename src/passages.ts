import { acrossOf, Canopy, type Carving, type Corner, FOOT, faceOf, isUpright, type Look, lowestOf, split, type Triangle, turnOf } from "./carving";
import type { P2, P3 } from "./mesh";
import { hypot, nearestOn } from "./shapes";
import { EVERY, type Way } from "./ways";

/**
 * Some streets lead through a house: below its upper floors, or to a yard behind a row of old houses. In the city data
 * such a house stands on the street like any other. Here it gets a passage that is as wide as the street, with walls
 * and a ceiling of its own. The same goes for bridges that the data shows as solid blocks.
 */

/** Metres over the street at which one looks for walls across it. */
const CHEST = 1.5;
/** A bridge may have pillars on a street. It is only in the way if it fills more than this share of the room under it. */
const SOLID = 0.6;
/** Metres to a side of the squares in which streets are looked up by their middle. */
const CELL = 2;
/** How high passages are, by half of their width, and how high they have to be at least. What is lower is cut through. */
const HEIGHTS = [[1.4, 2.5], [2, 3.2], [6, 4.7], [Infinity, 5.3]];
const LEAST = 2.2;
/** Metres from the ceiling to the roof. */
const THICK = 0.45;
/** A house goes if less than this share of it is left beside the streets, as the rest would float over them. */
const LEFT = 0.12;
/** Cuts at the same place are so many metres apart, or what is on both sides would count as one wall. */
const HAIR = 0.004;
/** Bridges are built anew from what is made here, and nothing fits by the centimetre then. Their fronts reach so far below the ceiling. */
const LIP = 0.06;
/** Ends of two streets that are so close to each other meet there. */
const MEET = 0.6;

/** Where a street goes through a wall: how many metres along it, and 1 where it goes into the house or -1 where it comes out. */
type Hit = [along: number, into: number];
/** The houses that stand on a street, and where along it their walls are. */
export type Blocked = Map<number, Map<Way, Hit[]>>;

/** Finds the houses of a file that stand on a street, other than `those`. The file is `at` that place in the city. */
export async function blockedBy(pieces: Carving[], those: ReadonlySet<number>, ways: Way[], [ox, oy, oz]: P3): Promise<Blocked> {
  const blocked: Blocked = new Map();
  if (!ways.length) return blocked;
  // Nearly all walls are somewhere else, so the squares come first.
  const [west, south] = [Math.min(...ways.map(({ box }) => box[0])), Math.min(...ways.map(({ box }) => box[1]))];
  const [wide, deep] = [Math.ceil((Math.max(...ways.map(({ box }) => box[2])) - west) / CELL) + 1, Math.ceil((Math.max(...ways.map(({ box }) => box[3])) - south) / CELL) + 1];
  const squares = new Array<Way[] | undefined>(wide * deep);
  for (const way of ways)
    for (let i = 1, { line } = way; i < line.length; i++) {
      const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
      const steps = Math.ceil((hypot(bx - ax, by - ay) / CELL) * 4) + 1;
      for (let k = 0; k <= steps; k++) {
        const [u, v] = [(ax + ((bx - ax) * k) / steps - west) / CELL, (ay + ((by - ay) * k) / steps - south) / CELL];
        for (let j = Math.max(0, Math.floor(v - 0.3)); j <= v + 0.3 && j < deep; j++)
          for (let i = Math.max(0, Math.floor(u - 0.3)); i <= u + 0.3 && i < wide; i++) {
            const list = (squares[j * wide + i] ??= []);
            if (list.at(-1) !== way) list.push(way);
          }
      }
    }
  /** The streets in the squares that a triangle touches. */
  const near = ({ shape: { points, corners }, axes: { east: [ea, eb, ec], north: [na, nb, nc] } }: Carving, t: number) => {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = t; k < t + 3; k++) {
      const point = corners[k] * 3;
      const [a, b, c] = [points[point], points[point + 1], points[point + 2]];
      const [x, y] = [(a * ea + b * eb + c * ec + ox - west) / CELL, (a * na + b * nb + c * nc + oy - south) / CELL];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    let found: Set<Way> | undefined;
    for (let j = Math.max(0, Math.floor(y0)); j <= y1 && j < deep; j++)
      for (let i = Math.max(0, Math.floor(x0)); i <= x1 && i < wide; i++) {
        const list = squares[j * wide + i];
        if (!list) continue;
        found ??= new Set();
        for (const way of list) found.add(way);
      }
    return found;
  };
  const walls: { owner: number; way: Way; hit: Hit; low: number; top: number }[] = [];
  for (const piece of pieces) {
    const { corners } = piece.shape;
    for (let t = 0; t + 2 < corners.length; t += 3) {
      const crossing = near(piece, t);
      if (!crossing) continue;
      const owner = piece.ownerOf(corners[t]);
      if (those.has(owner)) continue;
      const spots = [0, 1, 2].map((k) => piece.spotOf(corners[t + k]));
      const face = faceOf(spots);
      if (Math.abs(face[2]) > 0.5 * hypot(...face)) continue;
      const [p, q] = acrossOf(spots).map(([x, y]): P2 => [x + ox, y + oy]);
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      /** Where the corners are, as shares of the way from `p` to `q`. */
      const shares = spots.map(([x, y]) => ((x + ox - p[0]) * dx + (y + oy - p[1]) * dy) / (dx * dx + dy * dy));
      for (const way of crossing) {
        if (Math.max(p[0], q[0]) < way.box[0] || Math.min(p[0], q[0]) > way.box[2] || Math.max(p[1], q[1]) < way.box[1] || Math.min(p[1], q[1]) > way.box[3]) continue;
        for (let i = 1; i < way.line.length; i++) {
          const [a, b] = [way.line[i - 1], way.line[i]];
          const met = meet(a, b, p, q);
          if (!met) continue;
          const heights = spots.flatMap(([, , from], k) => {
            const next = (k + 1) % 3;
            const share = (met[1] - shares[k]) / (shares[next] - shares[k]);
            return share >= 0 && share <= 1 ? [from + (spots[next][2] - from) * share] : [];
          });
          const into = (b[0] - a[0]) * face[0] + (b[1] - a[1]) * face[1] < 0 ? 1 : -1;
          walls.push({ owner, way, hit: [way.along[i - 1] + (way.along[i] - way.along[i - 1]) * met[0], into], low: Math.min(...heights), top: Math.max(...heights) });
        }
      }
    }
  }
  // Most of them are far over the street, and only for these it takes the heights of the land.
  for (const { owner, way, hit, low, top } of walls) {
    const level = levelOf(await way.measure(), hit[0]) - oz + CHEST;
    if (!(level >= low && level <= top)) continue;
    const list = blocked.get(owner) ?? new Map<Way, Hit[]>();
    list.set(way, [...(list.get(way) ?? []), hit]);
    blocked.set(owner, list);
  }
  return blocked;
}

/** Where the line from `a` to `b` crosses the one from `p` to `q`, as shares of both. */
function meet(a: P2, b: P2, p: P2, q: P2): [number, number] | undefined {
  const [ux, uy, vx, vy, wx, wy] = [b[0] - a[0], b[1] - a[1], q[0] - p[0], q[1] - p[1], p[0] - a[0], p[1] - a[1]];
  const turn = ux * vy - uy * vx;
  if (!turn) return;
  const [s, t] = [(wx * vy - wy * vx) / turn, (wx * uy - wy * ux) / turn];
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? [s, t] : undefined;
}
/** How high a way is at some place along it. Single points of the map are up to two metres off, so this is the one in the middle of those around. */
function levelOf(levels: number[], s: number): number {
  const middle = Math.round(s / EVERY);
  const around = levels.slice(Math.max(0, middle - 3), middle + 4).filter((level) => !Number.isNaN(level)).sort((a, b) => a - b);
  return around[Math.floor(around.length / 2)] ?? NaN;
}

/** A part of a passage: a rectangle on the map, against the clock from the near end of its right side. */
interface Gate {
  corners: [P2, P2, P2, P2];
  /** Its sides: the way out, and how far each of them is that way. Both long ones come first, so that there is a wall from the ground to the roof next to them. */
  sides: [x: number, y: number, far: number][];
  street: number;
  top: number;
}
/** Where a street lies in a house, in metres along it. */
interface Stretch {
  way: Way;
  from: number;
  to: number;
  /** Whether it comes from outside, and goes on there. */
  comes: boolean;
  goes: boolean;
}

/** Makes room for the streets in a house, or in a bridge. */
export async function openPassages(owner: number, triangles: Triangle[], hits: Map<Way, Hit[]>, ways: Way[], at: P3, bridge: boolean): Promise<void> {
  const low = lowestOf(triangles);
  const turned = turnOf(triangles, low);
  const above = triangles.filter((triangle) => !isUpright(triangle) && triangle.way[2] * turned > 0 && triangle.corners.some((corner) => corner.at[2] > low + FOOT));
  const roofs = above.map(({ corners }) => (turned > 0 ? corners : [...corners].reverse()));
  const gates = (await Promise.all(stretchesIn(roofs, hits, ways, at, bridge).map((stretch) => gatesFor(stretch, roofs, at)))).flat();
  if (!gates.length) {
    for (const triangle of triangles) triangle.of.keep(triangle);
    return;
  }
  const beside = roofs.flatMap((roof) => gates.reduce((pieces, gate) => pieces.flatMap((piece) => carve(piece, { ...gate, top: Infinity })), [roof]));
  if (!bridge && sizeOf(beside) < LEFT * sizeOf(roofs)) return;

  for (const triangle of triangles) {
    const { corners, way, of } = triangle;
    let pieces: Corner[][] = [corners];
    if (isUpright(triangle) || corners.some((corner) => corner.at[2] > low + FOOT)) for (const gate of gates) pieces = pieces.flatMap((piece) => carve(piece, gate));
    if (pieces[0] === corners) of.keep(triangle);
    else for (const piece of pieces) of.add(owner, piece, way);
  }

  gates.forEach((gate, i) => {
    const { corners, street } = gate;
    const top = gate.top + (bridge ? LIP : 0);
    const [[ox, oy], [ex, ey]] = corners;
    const long = hypot(ex - ox, ey - oy);
    const [ux, uy] = [(ex - ox) / long, (ey - oy) / long];
    for (const [nth, roof] of roofs.entries()) {
      const { of } = above[nth];
      const spots = roof.map((corner) => corner.at);
      const { paint } = roof[0];
      // The sides of the passage, as far as they lie in the house. Where two parts of it touch, only one keeps them.
      corners.forEach((p, k) => {
        const q = corners[(k + 1) % 4];
        const shares = within(p, q, spots);
        if (!shares) return;
        const wide = hypot(q[0] - p[0], q[1] - p[1]);
        const [nx, ny] = [(p[1] - q[1]) / wide, (q[0] - p[0]) / wide];
        const [[ax, ay], [bx, by]] = shares.map((s): P2 => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]);
        const wall = ([[bx, by, low], [ax, ay, low], [ax, ay, heightOn(spots, ax, ay)], [bx, by, heightOn(spots, bx, by)]] as P3[]).map((at): Corner => ({ at, paint }));
        let pieces = [split(wall, ([, , h]) => h - top)[1]];
        gates.forEach((other, j) => {
          if (j !== i) pieces = pieces.flatMap((piece) => carve(piece, other, j > i ? HAIR : -HAIR));
        });
        const upTo = Math.min(top, street + HEIGHTS[3][1]);
        const lookOf = ([e, n, h]: P3): Look => [(e - p[0]) * ny - (n - p[1]) * nx, upTo - h, Canopy.Wall, upTo - low];
        for (const piece of pieces) if (piece.length > 2) of.add(owner, turned > 0 ? piece : piece.reverse(), [nx * turned, ny * turned, 0], lookOf);
      });
      // And its ceiling.
      if (top === Infinity) continue;
      let pieces = [gate.sides.reduce((piece, side) => split(piece, outOf(side))[1], split(roof, ([, , h]) => h - top)[0]).map(({ at: [e, n] }): Corner => ({ at: [e, n, top], paint }))];
      gates.forEach((other, j) => {
        if (other.top > gate.top || (other.top === gate.top && j < i)) pieces = pieces.flatMap((piece) => carve(piece, { ...other, top: Infinity }, -HAIR));
      });
      for (const piece of pieces) {
        if (piece.length < 3) continue;
        const under = [...piece].reverse();
        of.add(owner, turned > 0 ? under : piece, [0, 0, -turned], ([e, n]) => [(e - ox) * ux + (n - oy) * uy, (n - oy) * ux - (e - ox) * uy, Canopy.Boards, top - street]);
        of.cover(owner, under);
      }
    }
  });
}

/** The streets in a house that one can walk through. Those that end in there stay closed, unless they meet others. */
function stretchesIn(roofs: Corner[][], hits: Map<Way, Hit[]>, ways: Way[], [ox, oy]: P3, bridge: boolean): Stretch[] {
  const corners = roofs.flatMap((roof) => roof.map(({ at }) => at));
  const [west, east] = [0, 1].map((k) => corners.reduce((best, [x]) => (k ? Math.max(best, x) : Math.min(best, x)), k ? -Infinity : Infinity) + ox);
  const [south, north] = [0, 1].map((k) => corners.reduce((best, [, y]) => (k ? Math.max(best, y) : Math.min(best, y)), k ? -Infinity : Infinity) + oy);
  const found: Stretch[] = [];
  for (const way of ways) {
    const { line, along, box } = way;
    if (box[0] > east || box[2] < west || box[1] > north || box[3] < south) continue;
    const parts: [number, number][] = [];
    for (let i = 1; i < line.length; i++) {
      const [p, q] = [line[i - 1], line[i]].map(([x, y]): P2 => [x - ox, y - oy]);
      for (const roof of roofs) {
        const shares = within(p, q, roof.map(({ at }) => at));
        if (shares) parts.push(shares.map((s) => along[i - 1] + (along[i] - along[i - 1]) * s) as [number, number]);
      }
    }
    parts.sort((a, b) => a[0] - b[0]);
    const joined: [number, number][] = [];
    for (const [from, to] of parts) {
      const last = joined.at(-1);
      if (last && from < last[1] + 0.3) last[1] = Math.max(last[1], to);
      else joined.push([from, to]);
    }
    for (const [from, to] of joined) {
      const [comes, goes] = [from > 0.05, to < along.at(-1)! - 0.05];
      const met = hits.get(way)?.filter(([s]) => s > from - 0.5 && s < to + 0.5) ?? [];
      if (met.length ? !bridge || solidIn(met, from, to, comes) > SOLID * (to - from) : !comes && !goes) found.push({ way, from, to, comes, goes });
    }
  }
  /** The streets that meet in the house, as one number for all of them. */
  const groups = found.map((_, i) => i);
  const endsOf = ({ way: { line }, comes, goes }: Stretch) => [...(comes ? [] : [line[0]]), ...(goes ? [] : [line.at(-1)!])];
  found.forEach((one, i) =>
    found.forEach((other, j) => {
      if (j <= i || !endsOf(one).some(([x, y]) => endsOf(other).some(([u, v]) => hypot(x - u, y - v) < MEET))) return;
      const [a, b] = [groups[i], groups[j]];
      groups.forEach((group, k) => group === b && (groups[k] = a));
    }),
  );
  const exits = (group: number) => found.reduce((sum, { comes, goes }, k) => (groups[k] === group ? sum + Number(comes) + Number(goes) : sum), 0);
  return found.filter((_, i) => exits(groups[i]) > 1);
}

/** How many metres of a street lie behind walls. */
function solidIn(hits: Hit[], from: number, to: number, comes: boolean): number {
  // Who begins inside goes through as many walls more on the way out.
  let depth = comes ? 0 : -hits.reduce((sum, [, into]) => sum + into, 0);
  let [solid, last] = [0, from];
  for (const [s, into] of [...hits].sort((a, b) => a[0] - b[0])) {
    if (depth) solid += s - last;
    depth += into;
    last = s;
  }
  return solid + (depth ? to - last : 0);
}

/** What has to be cut out of a house for one of its streets, in metres from the origin of its file. */
async function gatesFor({ way, from, to, comes, goes }: Stretch, roofs: Corner[][], [ox, oy, oz]: P3): Promise<Gate[]> {
  const half = way.half + 0.1;
  const levels = await way.measure();
  const known: number[] = [];
  for (let s = from; s < to + EVERY; s += EVERY) known.push(levelOf(levels, Math.min(s, to)) - oz);
  const [street, high] = [Math.min(...known), Math.max(...known)];
  if (Number.isNaN(street)) return [];
  // Walls may stand at an angle to the street, and others begin where one ends.
  const line = straightened(pieceOf(way, from - (comes ? 2 * half + 1 : half), to + (goes ? 2 * half + 1 : half)).map(([x, y]): P2 => [x - ox, y - oy]));
  const gates = line.slice(1).map((q, i): Gate => {
    const p = line[i];
    const long = hypot(q[0] - p[0], q[1] - p[1]);
    const [ux, uy] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    /** How far it goes on at a bend, so that the next part begins within this one. */
    const more = (other: P2 | undefined, at: P2, s: 1 | -1) => {
      if (!other) return 0;
      const [vx, vy] = [(other[0] - at[0]) * s, (other[1] - at[1]) * s];
      const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
      return 0.05 + half * Math.tan(Math.min(turn, 2) / 2);
    };
    const [a, b] = [more(line[i - 1], p, -1), more(line[i + 2], q, 1)];
    const corner = (s: number, t: number): P2 => [p[0] + ux * s - uy * t, p[1] + uy * s + ux * t];
    const corners: Gate["corners"] = [corner(-a, -half), corner(long + b, -half), corner(long + b, half), corner(-a, half)];
    const side = (x: number, y: number, [u, v]: P2): [number, number, number] => [x, y, x * u + y * v];
    return { corners, sides: [side(-uy, ux, corners[2]), side(uy, -ux, corners[0]), side(ux, uy, corners[1]), side(-ux, -uy, corners[0])], street, top: Infinity };
  });
  const over = gates.flatMap(({ sides }) =>
    roofs.flatMap((roof) => {
      const piece = sides.reduce((rest, side) => split(rest, outOf(side))[1], roof);
      return piece.length > 2 ? [[Math.min(...piece.map(({ at }) => at[2])), sizeOf([piece])]] : [];
    }),
  );
  over.sort((a, b) => a[0] - b[0]);
  // Half of what stands over the street is higher than that.
  let left = over.reduce((sum, [, area]) => sum + area, 0) / 2;
  const roof = over.find(([, area]) => (left -= area) <= 0)?.[0] ?? -Infinity;
  const top = Math.min(high + HEIGHTS.find(([most]) => half <= most + 0.1)![1], roof - THICK);
  return gates.map((gate) => ({ ...gate, top: top < high + LEAST ? Infinity : top }));
}

/** Square metres, as seen from above. */
function sizeOf(pieces: Corner[][]): number {
  let area = 0;
  for (const piece of pieces) for (let i = 1; i + 1 < piece.length; i++) area += Math.abs(faceOf([piece[0].at, piece[i].at, piece[i + 1].at])[2]) / 2;
  return area;
}

const outOf = ([x, y, far]: Gate["sides"][number], more = 0) => ([e, n]: P3) => e * x + n * y - far - more;
/** What is left of a piece outside of a passage that is so many metres wider on all sides. */
function carve(piece: Corner[], { sides, top }: Pick<Gate, "sides" | "top">, more = 0): Corner[][] {
  const left: Corner[][] = [];
  let rest = piece;
  for (const side of sides) {
    const [beyond, within] = split(rest, outOf(side, more));
    if (!within.length) return [piece];
    if (beyond.length) left.push(beyond);
    rest = within;
  }
  const [above, below] = split(rest, ([, , h]) => h - top);
  if (!below.length) return [piece];
  if (above.length) left.push(sides.reduce((part, side) => split(part, outOf(side, more + HAIR))[1], split(piece, ([, , h]) => h - top)[0]));
  return left.filter((part) => part.length > 2);
}

/** From where to where a line lies over a triangle whose corners run against the clock, as shares of its length. */
function within([ax, ay]: P2, [bx, by]: P2, spots: P3[]): [from: number, to: number] | undefined {
  let [from, to] = [0, 1];
  for (let i = 0; i < 3; i++) {
    const [[px, py], [qx, qy]] = [spots[i], spots[(i + 1) % 3]];
    const side = (x: number, y: number) => (qx - px) * (y - py) - (qy - py) * (x - px);
    const [d, e] = [side(ax, ay), side(bx, by)];
    if (d < 0 && e < 0) return;
    if (d < 0) from = Math.max(from, d / (d - e));
    else if (e < 0) to = Math.min(to, d / (d - e));
  }
  return to - from > 1e-6 ? [from, to] : undefined;
}
/** How high a triangle is at a spot. */
function heightOn(spots: P3[], x: number, y: number): number {
  const [nx, ny, nz] = faceOf(spots);
  const [[px, py, pz]] = spots;
  return pz - (nx * (x - px) + ny * (y - py)) / nz;
}

/** A part of a way. It goes on straight where it is not that long. */
function pieceOf({ line, along }: Way, from: number, to: number): P2[] {
  const long = along.at(-1)!;
  const beyond = ([ax, ay]: P2, [bx, by]: P2, metres: number): P2 => {
    const far = hypot(bx - ax, by - ay);
    return [bx + ((bx - ax) / far) * metres, by + ((by - ay) / far) * metres];
  };
  const spot = (s: number): P2 => {
    if (s < 0) return beyond(line[1], line[0], -s);
    if (s > long) return beyond(line.at(-2)!, line.at(-1)!, s - long);
    const i = Math.max(1, along.findIndex((at) => at >= s));
    const share = (s - along[i - 1]) / (along[i] - along[i - 1] || 1);
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * share, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * share];
  };
  return [spot(from), ...line.filter((_, i) => along[i] > from + 0.01 && along[i] < to - 0.01), spot(to)];
}
/** Leaves out the points at which a line does not really bend. */
function straightened(line: P2[]): P2[] {
  const out = [line[0]];
  for (let i = 1; i + 1 < line.length; i++) if (nearestOn([out.at(-1)!, line[i + 1]], ...line[i]).far > 0.06) out.push(line[i]);
  return [...out, line.at(-1)!];
}
