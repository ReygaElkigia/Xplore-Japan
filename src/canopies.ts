import { acrossOf, Canopy, type Carving, type Corner, FOOT, faceOf, isUpright, type Look, lowestOf, spotsOf, type Triangle, turnOf } from "./carving";
import type { P2, P3 } from "./mesh";
import { type Box, hypot } from "./shapes";

/**
 * The city data has roofs without walls as solid blocks down to the ground: over shopping streets, platforms, petrol
 * stations and bicycles. Here they are opened. Their walls end a little below the edge of the roof, which gets
 * a ceiling and stands on posts.
 */

/** Lower blocks than so many metres stay as they are. */
const LOWEST = 1.9;
/** From so many metres on, a roof is of glass, as those over shopping streets are. */
const GLASS = 5.6;
/** What is so much higher than it is wide, and at least so high, is a house on posts: it is open up to this height. */
const SLIM = 1.4;
const TALL = 9;
const OPEN = 4.6;
/** Metres from post to post, how close two of them may be, and how close to the wall of another house. */
const APART = 8;
const CLOSE = 3.2;
const ASIDE = 1.7;
/** So many of its posts a roof needs at least, if it is lower than so many metres. Higher ones reach from house to house over a street. */
const HELD = 0.25;
const SPANS = 4.3;
/** Metres to a side of the squares in which walls are looked up. */
const CELL = 8;
/** Two points are over each other if they are so close, seen from above. Packed files move them a little. */
const SAME = 0.2;

/** Where a post would stand, how far it goes up, and whether that is on a street. */
interface Post {
  at: P2;
  low: number;
  top: number;
  street: boolean;
}
/** What becomes of a roof: how thick it is at its edge, whether it is a house on posts, where its foot is and how high it is over that. */
interface Plan {
  band: number;
  slim: boolean;
  low: number;
  tall: number;
}
interface Roof extends Plan {
  owner: number;
  triangles: Triangle[];
  turned: 1 | -1;
  /** The height at which a wall ends below the roof, over a point at its foot. */
  ends: (foot: P3, way: P3) => number;
  posts: Post[];
}

/** Opens all those roofs of a file. No post may stand where `taken` says that the street is. */
export function openRoofs(pieces: Carving[], those: Map<number, Triangle[]>, taken: (at: P2) => boolean): void {
  const roofs: Roof[] = [];
  for (const [owner, triangles] of those) {
    const plan = planOf(triangles);
    if (!plan) {
      for (const triangle of triangles) triangle.of.keep(triangle);
      continue;
    }
    const { band, slim, low, tall } = plan;
    const turned = turnOf(triangles, low);
    const uprights = triangles.filter(isUpright);
    const ends: Roof["ends"] = ([e, n], [wx, wy]) => {
      let [best, other, lowest] = [Infinity, Infinity, Infinity];
      for (const { corners, way } of uprights)
        for (const { at: [a, b, c] } of corners) {
          if (c < low + 1.2) continue;
          lowest = Math.min(lowest, c);
          if (hypot(a - e, b - n) > SAME) continue;
          other = Math.min(other, c);
          if (way[0] * wx + way[1] * wy > 0.95) best = Math.min(best, c);
        }
      const top = [best, other, lowest].find((height) => height < Infinity) ?? low + tall;
      return slim ? Math.min(low + OPEN, top - band) : top - band;
    };
    roofs.push({ ...plan, owner, triangles, turned, ends, posts: postsOf(uprights, low, turned, ends).map(([at, top]) => ({ at, low, top: top + 0.05, street: taken(at) })) });
  }
  const carried = nextToWalls(roofs.flatMap(({ posts }) => posts), pieces);
  for (const roof of roofs) {
    const { owner, triangles, band, slim, low, tall, ends, posts } = roof;
    // The roofs of tram stops stand in the middle of a street, where there is nothing else of them here.
    if (tall < SPANS && posts.filter((post) => !post.street || carried.has(post)).length < Math.min(posts.length, Math.max(2, posts.length * HELD))) continue;
    const [[ox, oy]] = spotsOf(triangles[0]);
    const [ux, uy] = gridOf(triangles.filter(isUpright), low);
    const kind = slim ? Canopy.Boards : tall > GLASS ? Canopy.Glass : Canopy.Metal;
    for (const triangle of triangles) {
      const { way, of } = triangle;
      const atFoot = ({ at }: Corner) => at[2] < low + FOOT;
      if (triangle.corners.every(atFoot)) continue;
      const corners = triangle.corners.map((corner): Corner => (atFoot(corner) ? { at: [corner.at[0], corner.at[1], ends(corner.at, way)], paint: corner.paint } : corner));
      if (isUpright(triangle)) {
        const top = Math.max(...corners.map(({ at }) => at[2]));
        // Along the edge, as one sees it from outside.
        of.add(owner, corners, way, slim ? undefined : ([e, n, h]): Look => [(e - ox) * -way[1] + (n - oy) * way[0], top - h, Canopy.Edge, tall]);
        continue;
      }
      of.add(owner, corners, way);
      const under = corners.map(({ at: [e, n, h], paint }): Corner => ({ at: [e, n, slim ? Math.min(low + OPEN, h - band) : h - band], paint })).reverse();
      of.add(owner, under, slim ? [0, 0, -Math.sign(way[2])] : [-way[0], -way[1], -way[2]], ([e, n]) => [(e - ox) * ux + (n - oy) * uy, (n - oy) * ux - (e - ox) * uy, kind, tall]);
      of.cover(owner, under);
    }
    for (const post of posts) if (!post.street && !carried.has(post)) putUp(roof, post);
  }
}

/** Gives a ceiling to a house that hangs between two others, so far over the land. */
export function hangUp(owner: number, triangles: Triangle[], land: number): void {
  const low = lowestOf(triangles);
  const [[ox, oy]] = spotsOf(triangles[0]);
  const [ux, uy] = gridOf(triangles.filter(isUpright), low);
  for (const triangle of triangles) {
    const { corners, way, of } = triangle;
    if (isUpright(triangle) || corners.some(({ at }) => at[2] > low + FOOT)) {
      of.keep(triangle);
      continue;
    }
    of.add(owner, corners, way, ([e, n]) => [(e - ox) * ux + (n - oy) * uy, (n - oy) * ux - (e - ox) * uy, Canopy.Boards, low - land]);
    of.cover(owner, corners);
  }
}

function putUp({ owner, triangles: [{ of }], slim, tall, turned }: Roof, { at, low, top }: Post): void {
  const wide = slim ? 0.8 : tall > GLASS ? 0.32 : 0.16;
  const half = wide / 2;
  for (let side = 0; side < 4; side++) {
    const [nx, ny] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
    const corner = (along: number, height: number): Corner => ({ at: [at[0] + nx * half - ny * along, at[1] + ny * half + nx * along, height] });
    const four = [corner(-half, low), corner(half, low), corner(half, top), corner(-half, top)];
    of.add(owner, turned > 0 ? four : four.reverse(), [nx * turned, ny * turned, 0], ([e, n, h]) => [side * wide + half + (n - at[1]) * nx - (e - at[0]) * ny, top - h, Canopy.Post, top - low]);
  }
}

/** What becomes of a roof, or nothing if it stays as it is. */
function planOf(triangles: Triangle[]): Plan | undefined {
  const low = lowestOf(triangles);
  const high = triangles.reduce((most, { corners }) => Math.max(most, ...corners.map(({ at }) => at[2])), -Infinity);
  const tall = high - low;
  let area = 0;
  for (const triangle of triangles) if (!isUpright(triangle) && triangle.corners.some(({ at }) => at[2] > low + FOOT)) area += Math.abs(faceOf(spotsOf(triangle))[2]) / 2;
  const stands = triangles.some((triangle) => isUpright(triangle) && triangle.corners.some(({ at }) => at[2] < low + FOOT));
  // Some have no walls in the data either. All that they lack is their lower side.
  if (!stands || tall < 0.6) return { band: 0.12, slim: false, low: low - 2 * FOOT, tall };
  if (tall < LOWEST) return;
  return { band: Math.min(0.9, Math.max(0.2, tall * 0.085)), slim: tall > TALL && tall > SLIM * Math.sqrt(area), low, tall };
}

/** The way that most of the edges run or are at a right angle to, for the pattern of the ceiling. */
function gridOf(uprights: Triangle[], low: number): P2 {
  let [cos, sin] = [0, 0];
  for (const [[ax, ay], [bx, by]] of edgesOf(uprights, low)) {
    const [long, angle] = [hypot(bx - ax, by - ay), 4 * Math.atan2(by - ay, bx - ax)];
    cos += long * Math.cos(angle);
    sin += long * Math.sin(angle);
  }
  const angle = Math.atan2(sin, cos) / 4;
  return [Math.cos(angle), Math.sin(angle)];
}

/** The lower edges of the walls that stand on the ground, and the way out of each. */
function* edgesOf(uprights: Triangle[], low: number): Generator<[from: P3, to: P3, way: P3]> {
  for (const { corners, way } of uprights)
    for (let i = 0; i < 3; i++) {
      const [a, b] = [corners[i].at, corners[(i + 1) % 3].at];
      if (a[2] < low + FOOT && b[2] < low + FOOT && hypot(a[0] - b[0], a[1] - b[1]) > 0.05) yield [a, b, way];
    }
}

/** Where its posts stand and end: at the corners of a roof, and in between where those are far from each other. */
function postsOf(uprights: Triangle[], low: number, turned: 1 | -1, ends: (spot: P3, way: P3) => number): [at: P2, top: number][] {
  const found: [P2, number][] = [];
  const edges = [...edgesOf(uprights, low)].sort((a, b) => hypot(b[0][0] - b[1][0], b[0][1] - b[1][1]) - hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]));
  for (const [a, b, way] of edges) {
    const long = hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const flat = hypot(way[0], way[1]) * turned;
    const inset = Math.min(0.45, long / 3);
    const many = long < 1.4 * APART ? 1 : Math.round(long / APART);
    const [from, to] = [ends(a, way), ends(b, way)];
    for (let i = 0; i <= many; i++) {
      const s = inset + ((long - 2 * inset) * i) / many;
      const at: P2 = [a[0] + ux * s - (way[0] / flat) * 0.45, a[1] + uy * s - (way[1] / flat) * 0.45];
      if (found.every(([[u, v]]) => hypot(u - at[0], v - at[1]) > CLOSE)) found.push([at, from + ((to - from) * s) / long]);
    }
  }
  return found;
}

/** Finds the posts next to other houses, which carry the roof there. */
function nextToWalls(posts: Post[], pieces: Carving[]): Set<Post> {
  const gone = new Set<Post>();
  if (!posts.length) return gone;
  const cells = new Map<string, Post[]>();
  for (const post of posts) {
    const key = `${Math.floor(post.at[0] / CELL)},${Math.floor(post.at[1] / CELL)}`;
    cells.set(key, [...(cells.get(key) ?? []), post]);
  }
  const [xs, ys] = [0, 1].map((k) => posts.map(({ at }) => at[k]));
  const around: Box = [Math.min(...xs) - ASIDE, Math.min(...ys) - ASIDE, Math.max(...xs) + ASIDE, Math.max(...ys) + ASIDE];
  for (const piece of pieces)
    for (const spots of piece.walls(around)) {
      const [from, to] = acrossOf(spots);
      const least = Math.min(spots[0][2], spots[1][2], spots[2][2]);
      for (let i = Math.floor((Math.min(from[0], to[0]) - ASIDE) / CELL); i <= Math.floor((Math.max(from[0], to[0]) + ASIDE) / CELL); i++)
        for (let j = Math.floor((Math.min(from[1], to[1]) - ASIDE) / CELL); j <= Math.floor((Math.max(from[1], to[1]) + ASIDE) / CELL); j++)
          for (const post of cells.get(`${i},${j}`) ?? []) {
            if (gone.has(post) || least > post.low + 2.5) continue;
            const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
            const share = Math.min(1, Math.max(0, ((post.at[0] - from[0]) * dx + (post.at[1] - from[1]) * dy) / (dx * dx + dy * dy || 1)));
            if (hypot(post.at[0] - from[0] - dx * share, post.at[1] - from[1] - dy * share) < ASIDE) gone.add(post);
          }
    }
  return gone;
}
