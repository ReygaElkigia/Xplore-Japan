import { ATTRACTIONS } from "./attractions";
import { along, avenueOf, freeOf, nearestOther, randomAt, walkOf } from "./avenue";
import { BEFORE, type Front, ROOM, spotOn } from "./bays";
import { lightsAt } from "./climate";
import { streetAt } from "./decks";
import { doorsteps } from "./doorsteps";
import { Footprints, MARGIN, type Walls } from "./footprints";
import { type Along, type Circle, dress, FRAMED } from "./frontage";
import { streetAround } from "./ground-nodes";
import { Houses } from "./houses";
import { CLOTHS } from "./art";
import { around, entrance, kiosksNear, lift } from "./kiosks";
import { carsReach } from "./lanes";
import { castleAt, halfOf, inTemple, isStone, isUnpaved, isWild, latOf, lengthOf, lonOf, MAP, mapTile, metresPerDegree, PARTS, pavementOf, type Point, raisedAt, signalOf, stoneStreets, stopsOf, xOf, yOf } from "./map-data";
import { Mesh, type P2, type Parted, SEASONAL } from "./mesh";
import * as plants from "./plants";
import { areaOf, hypot, inside as within, nearestOn } from "./shapes";
import * as more from "./street-details";
import * as things from "./street-things";
import { standingNear } from "./survey";
import { isDeep, LEDGE, SLOPE, watersOf } from "./waters";

/** Metres that things on a pavement leave for whoever walks there. */
const WAY = 0.9;
/** Of two things that would stand in each other, the one with the higher rank stays. */
const RANK = { small: 0, pole: 1, wires: 2, fixed: 3 };
/** How many metres high they are. None of them reaches into a bridge. */
const TALL = { sign: 3.4, lamp: 9, wires: 11.2 };
/** Metres from the underside of a bridge to the top of its railings. */
const DEEP = 2.6;

export interface StreetStyle {
  /** An old quarter: tiled eaves, lanterns and wooden signs. */
  old: boolean;
  /** How many shops and signs there are: 0 for none, 1 as usual. */
  shops: number;
}
export interface Furnished {
  whole: Parted;
  /** Small things that nobody can see from afar. */
  fine?: Parted;
  /** The walls of houses that the 3D data lacks. */
  houses?: Blob;
  /** Pavement in front of houses that stand in a road, see doorsteps.ts. */
  steps?: Blob;
  lon: number;
  lat: number;
  /** Height of the ground in the middle, which all heights in the model count from. */
  height: number;
  /** Light that falls on the street, see `Mesh.lamp`. */
  lamps: number[];
  /** What stands in the way of people: metres from the middle, x and y, a radius, and for what shops take in at night `Mesh.open`. */
  solids: number[];
  /** Hedges and rails, which nobody walks through: from x and y to x and y, and half as thick as they are. */
  bars: number[];
  /** What one can use there, see `Mesh.handle`. */
  handles: number[];
}
/** What people have to know about the things in a square. */
export type Standing = Pick<Furnished, "lon" | "lat" | "solids"> & Partial<Pick<Furnished, "bars">>;

interface Thing {
  /** Where the ground is measured: metres from the middle of the square. */
  at: P2;
  /** Or how high it is, above the ellipsoid. */
  level?: number;
  draw(ground: number): void;
}
/** Something up in the air: a line from x and y to x and y, how far others have to stay away from it, and from what height to what height it is. */
interface Aloft {
  line: [P2, P2];
  thick: number;
  low: number;
  high: number;
  /** It makes way for poles. */
  thing?: Thing;
}
/** Something that takes room away from people, at the kerb or by the houses. */
interface Placed {
  circles: [x: number, y: number, radius: number][];
  row: "kerb" | "house";
  rank: number;
  /** Trees are made elsewhere, see woods-plan.ts. */
  thing?: Thing;
  /** See `Mesh.open`. */
  open?: number;
  /** Poles may stand in a hedge. */
  hedge?: boolean;
}

/** Everything along the streets of one square as a single model, or null when there is nothing. For `walls`, see `CityStreamer.wallsAround`, and for `known`, `fitter.fronts`. */
export async function furnish(px: number, py: number, style: StreetStyle, walls?: Walls, known: Front[] = []): Promise<Furnished | null> {
  const [tx, ty] = [Math.floor(px / PARTS), Math.floor(py / PARTS)];
  const tile = await mapTile(MAP, tx, ty);
  const { roads, buildings, junctions } = tile;
  const [west, north, size] = [px / PARTS, py / PARTS, 1 / PARTS];
  const [lon, lat] = [lonOf(west + size / 2), latOf(north + size / 2)];
  const [perLon, perLat] = metresPerDegree(lat);
  const local = ([x, y]: Point): P2 => [(lonOf(x) - lon) * perLon, (latOf(y) - lat) * perLat];
  const half = local([west + size, north + size / 2])[0];
  const inside = ([x, y]: P2) => x >= -half && x < half && y >= -half && y < half;
  const ground = await streetAround(lon, lat, half + MARGIN);
  const height = ground(0, 0);
  if (Number.isNaN(height)) return null;
  /** The houses that one sees, which are not quite where the map has them. */
  const real = walls?.length ? new Footprints(walls, half + MARGIN, ground) : undefined;

  const [m, f, houses] = [new Mesh(), new Mesh(), new Houses()];
  const list: Thing[] = [];
  const placed: Placed[] = [];
  const bars: number[] = [];
  const aloft: Aloft[] = [];
  const terraced = roads.some(({ raised }) => raised);
  const { kiosks, taken } = await kiosksNear(tx, ty, lon, lat);
  /** `solid` is how much room something takes away from people, and `level` how high it is if that is not on the ground there. Gives what stands there then. */
  const stand = (at: P2, turn: number, draw: () => void, solid: Circle[], free: (at: P2, room?: number) => boolean, row: Placed["row"], rank: number, level?: number, open = 0): Thing | undefined => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const circles = solid.map(([radius, x = 0, y = 0]): Placed["circles"][number] => [at[0] + c * x - s * y, at[1] + s * x + c * y, radius]);
    if (!free(at) || circles.some(([x, y, radius]) => !free([x, y], radius))) return;
    const there = placed.filter((other) => other.circles.some(([x, y, room]) => circles.some(([u, v, radius]) => !(other.hedge && radius <= 0.2) && hypot(x - u, y - v) < room + radius - 0.02)));
    if (rank < RANK.fixed && there.some((other) => other.rank >= rank)) return;
    for (const other of there) {
      placed.splice(placed.indexOf(other), 1);
      if (other.thing) other.thing.draw = () => {};
    }
    if (rank >= RANK.pole) for (const { line, thing } of aloft) if (thing && nearestOn(line, ...at).far < 0.4) thing.draw = () => {};
    const up = terraced ? raisedAt([xOf(lon + at[0] / perLon), yOf(lat + at[1] / perLat)]) : 0;
    const thing: Thing = {
      at,
      level,
      draw(z) {
        m.open = f.open = open;
        m.at(at[0], at[1], z + up, turn, () => f.at(at[0], at[1], z + up, turn, draw));
        m.open = f.open = 0;
      },
    };
    list.push(thing);
    if (circles.length) placed.push({ circles, row, rank, thing, open });
    return thing;
  };
  /** Whether a house, or the way down to a subway, takes the room at a spot. */
  const blocked = (at: P2, room = 0.4) => taken(at, room) || !!real?.blocks(...at, room);
  /** Whether people still get past something as wide as this, on the side of the houses or on that of the road. */
  const passable = ([x, y]: P2, radius: number, row: Placed["row"]): boolean => {
    let [gap, before] = [3, Infinity];
    for (const { road, line } of near) {
      const { far } = nearestOn(line, x, y);
      if (far - road.width / 2 >= gap) continue;
      gap = far - road.width / 2;
      // Without a pavement, they walk on the road.
      before = far - (isStone(road) || !pavementOf(road) ? 0 : halfOf(road));
    }
    let behind = real?.nearest(x, y, radius + WAY)?.far ?? Infinity;
    for (const other of placed) {
      if (other.row === row) continue;
      for (const [u, v, room] of other.circles) {
        const free = hypot(u - x, v - y) - room;
        if (row === "kerb") behind = Math.min(behind, free);
        else before = Math.min(before, free);
      }
    }
    return Math.max(before, behind) >= radius + WAY;
  };
  /** The spot nearest to where something belongs at which it touches no house, no bridge and no car, or nothing. */
  const roomFor = (at: P2, turn: number, solid: Circle[], tall = TALL.sign): P2 | undefined => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const spotOf = ([, x = 0, y = 0]: Circle): P2 => [u + c * x - s * y, v + s * x + c * y];
    let [u, v] = at;
    if (real)
      for (const one of [...solid, ...(solid.length ? solid : [[0.2] as Circle])]) {
        const from = spotOf(one);
        const to = real.free(from, one[0], 0.9, tall);
        if (!to) return;
        [u, v] = [u + to[0] - from[0], v + to[1] - from[1]];
      }
    return hypot(u - at[0], v - at[1]) > 1 || solid.some((one) => driven(spotOf(one), one[0])) ? undefined : [u, v];
  };
  /** Puts something where it belongs by rule, unless there is no room for it. Says whether there was. */
  const place = (rank: number, tall: number, at: P2, turn: number, draw: () => void, ...solid: Circle[]): boolean => {
    const spot = inside(at) ? roomFor(at, turn, solid, tall) : undefined;
    // The wires hang where they do.
    return !!spot && !!stand(spot, turn, draw, solid, (p, room) => !taken(p, room) && (!room || rank === RANK.wires || passable(p, room, "kerb")), "kerb", rank);
  };
  const put = place.bind(null, RANK.small, TALL.sign);
  const BICYCLE: Circle[] = [[0.22, 0.55], [0.24], [0.22, -0.55]];
  const SHELTER: Circle[] = [...[-1.8, -0.9, 0, 0.9, 1.8].map((x): Circle => [0.24, x, 0.54]), [0.3, 1.82, 0]];

  const streets = roads.filter((r) => r.kind === "road").map((road) => ({ road, line: road.points.map(local) }));
  const near = streets.filter(({ line }) => line.some(([x, y]) => Math.abs(x) < half + 120 && Math.abs(y) < half + 120));
  const drives = near.filter(({ road }) => !isStone(road) && halfOf(road) >= 1.7).map(({ road, line }) => ({ line, middle: road.middle ?? 0, reach: carsReach({ half: halfOf(road), middle: road.middle ?? 0 }) }));
  /** Whether cars come by at a spot, for something as wide as this. */
  const driven = ([x, y]: P2, radius: number) =>
    drives.some(({ line, middle, reach }) => {
      const { far } = nearestOn(line, x, y);
      return far < reach + radius && (!middle || far > middle - radius);
    });
  /** Metres from a point to the edge of the nearest road, and how wide that road is. */
  const nearest = ([x, y]: P2) => {
    let best = { away: Infinity, width: 0 };
    for (const { road, line } of near)
      for (let i = 1; i < line.length; i++) {
        const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const away = hypot(x - ax - dx * t, y - ay - dy * t) - road.width / 2;
        if (away < best.away) best = { away, width: road.width };
      }
    return best;
  };

  // ---- What really stands there
  for (const way of kiosks) {
    if (way.what !== "subway" || !inside(way.at)) continue;
    // The street may rise along it.
    const ends = [-0.5, 0.5].map((k) => {
      const end = { z: 0 };
      list.push({ at: [way.at[0] + Math.cos(way.way) * way.long * k, way.at[1] + Math.sin(way.way) * way.long * k], draw: (z) => (end.z = z) });
      return end;
    });
    stand(way.at, way.way - Math.PI / 2, () => entrance(m, way, (ends[1].z - ends[0].z) / way.long), around(way), () => true, "kerb", RANK.fixed);
  }
  const standing = (await standingNear(lon, lat, 260)).map((one) => ({ ...one, at: [(one.lon - lon) * perLon, (one.lat - lat) * perLat] as P2 }));
  /** Whether everything on the streets here was surveyed, so that nothing of the kind is placed by rule. */
  const surveyed = standing.some(({ built }) => !built);
  for (const { what, at, turn, long, wide } of standing) {
    if (what === "subway" || !inside(at)) continue;
    const r = randomAt(at[0] + 31, at[1]);
    // Its front is at the side of the road, or of the pavement when one uses it from there.
    const road = near.map(({ line }) => nearestOn(line, ...at)).sort((a, b) => a.far - b.far)[0]?.to ?? [at[0], at[1] - 1];
    const faces = (way: number) => Math.sin(way) * (road[0] - at[0]) - Math.cos(way) * (road[1] - at[1]);
    // What is about as long as wide may have been measured either way.
    const [quarter] = [0, 2, ...(long < wide * (what === "lift" ? 1.6 : 1.35) ? [1, 3] : [])].sort((a, b) => faces(turn + (b * Math.PI) / 2) - faces(turn + (a * Math.PI) / 2));
    const own = (draw: () => void, turned: number, ...solid: Circle[]) => {
      const way = turn + (quarter * Math.PI) / 2 + turned;
      const spot = roomFor(at, way, solid);
      if (spot) stand(spot, way, draw, solid, () => true, "kerb", RANK.pole);
    };
    if (what === "lift") {
      const [x, y] = quarter % 2 ? [wide, long] : [long, wide];
      const r = Math.min(x, y) / 2;
      own(() => lift(m, x, y), Math.PI, ...[-1, 0, 1].map((s): Circle => [r, s * (x / 2 - r), s * (y / 2 - r)]));
    } else if (what === "shelter") {
      const count = Math.max(1, Math.round(long / 4.2));
      const step = Math.max(3.8, Math.min(4.2, long / count));
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * step;
        own(() => m.at(x, 0, 0, 0, () => more.busShelter(m, r)), 0, ...SHELTER.map(([radius, u, v]): Circle => [radius, u! + x, v]));
      }
    } else if (what === "stop") own(() => more.busStop(m), 0, [0.2]);
    else if (what === "phone") own(() => more.phoneBox(m), Math.PI, [0.6]);
    else if (what === "post") own(() => more.postBox(m), Math.PI, [0.32]);
    else if (what === "meter") own(() => more.parkingMeter(f), 0, [0.12]);
    else if (what === "statue") own(() => more.statue(m, r), 0, [0.7]);
    else own(() => more.stoneLantern(m), 0, [0.3]);
  }
  // The trees themselves are made with those of the parks, see woods-plan.ts.
  const avenues = new Map(streets.map((street) => [street.road, avenueOf(street, streets, junctions, blocked)]));
  for (const avenue of avenues.values())
    for (const { at } of avenue?.spots ?? []) if (Math.abs(at[0]) < half + 4 && Math.abs(at[1]) < half + 4) placed.push({ circles: [[...at, 0.3]], row: "kerb", rank: RANK.fixed });

  // ---- Along the buildings
  const shapes = buildings.filter(({ ring: [[x, y]] }) => !inTemple(lonOf(x), latOf(y)) && !castleAt(lonOf(x), latOf(y))).map((b) => ({ ...b, ring: b.ring.map(local) })).filter(({ ring }) => ring.some(([x, y]) => Math.abs(x) < half + 40 && Math.abs(y) < half + 40));
  const large = shapes.filter((s) => s.size > 0).length / Math.max(1, shapes.length);
  // Streets with mostly solid buildings are shopping streets, others are quiet.
  const busy = Math.min(1, Math.max(0, (large - 0.25) / 0.4)) * Math.min(1, style.shops);
  // Those from the city, and those of houses that we built because it lacks them.
  const lots = shapes.filter(({ ring }) => Math.abs(areaOf(ring)) >= 40).map((shape) => ({ ...shape, ring: areaOf(shape.ring) > 0 ? shape.ring : [...shape.ring].reverse() }));
  const plans = lots.filter(({ own }) => own).map((lot) => {
    const { ring, size: floors } = lot;
    const middle = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length) as P2;
    const inOthers = (x: number, y: number) => !!real?.inside(x, y) || lots.some((other) => other !== lot && other.own && within(other.ring, x, y));
    const plan = houses.plan(ring, floors, style.old, style.shops, m, randomAt(middle[0] + lon * 1000, middle[1] + lat * 1000), inOthers);
    const level = ground(...middle);
    if (inside(middle)) list.push({ at: middle, level, draw: plan.build });
    return plan.fronts.map((front): Front => ({ ...front, top: front.top + level }));
  });
  const fronts = [...known.filter(({ passage }) => !passage), ...plans.flat()].filter(({ foot: [x, y] }) => {
    const there = [lon + x / perLon, lat + y / perLat] as const;
    return !inTemple(...there) && !castleAt(...there);
  });
  const spot = (front: Front, s: number, out: number): P2 => {
    const { at: [x, y], turn } = spotOn(front, s);
    return [x + Math.sin(turn) * out, y - Math.cos(turn) * out];
  };
  const tall = (front: Front, s: number) => front.top - ground(...spot(front, s, BEFORE.out));
  const levelOf: Along["level"] = (front, { at, wide, left, right }) => {
    const before = [0.5 - BEFORE.aside, 0.5, 0.5 + BEFORE.aside].map((share) => ground(...spot(front, at + wide * share, BEFORE.out)));
    // Before the other wall of a shop at a corner: close to that, and at the far end of the shop.
    const around = ([[left, at, -1], [right, at + wide, 1]] as const).flatMap(([turn, s, way]) => {
      const [x, y] = spot(front, s, 0);
      return turn ? [ground(...spot(front, s + way * BEFORE.out, 0)), ground(x + turn.beyond[0], y + turn.beyond[1])] : [];
    });
    const level = Math.max(...before, ...around);
    return level - Math.min(...before) < ROOM.falls && front.top - level > ROOM.high ? level : undefined;
  };

  // ---- Poles on one side of narrow streets, joined by wires. Signs keep away from both.
  for (const { road, line } of streets) {
    const { width } = road;
    if (width >= 9 || road.deck || style.old || stoneStreets(road.points[0]) || isUnpaved(lon, lat)) continue;
    // They stand beside the drain.
    const side = (randomAt(road.points[0][0] * 64, road.points[0][1] * 64)() < 0.5 ? -1 : 1) * (width / 2 - (width > 4 ? 0.62 : 0.2));
    const way = side > 0 ? 0 : Math.PI;
    const [from, to] = freeOf(road, lengthOf(line));
    const count = Math.round((to - from) / 28);
    const spots = (count > 0 ? Array.from({ length: count + 1 }, (_, i) => along(line, from + ((to - from) * i) / count, side)) : []).map((one) => {
      // A little aside where a house comes too close, together with its wires.
      const free = real ? real.free(one.at, 0.22, 1.1, TALL.wires) : one.at;
      return { ...one, at: free ?? one.at, stands: !!free };
    });
    spots.forEach((one, i) => {
      const other = spots[i + 1];
      const poles = randomAt(one.at[0] + 7, one.at[1]);
      if (one.stands && nearestOther(streets, road, one.at) > 0.3) {
        aloft.push({ line: [one.at, one.at], thick: 0.4, low: 0, high: 11 });
        if (inside(one.at)) {
          place(RANK.wires, TALL.wires, one.at, one.turn + way, () => things.utilityPole(m, f, poles), [0.2]);
          // Lines to the houses around.
          const ends = fronts.filter((front) => front.to - front.from > 2 && tall(front, (front.from + front.to) / 2) > 5.2).map((front) => spot(front, (front.from + front.to) / 2, 0));
          const walls = ends.map((p) => ({ p, d: hypot(p[0] - one.at[0], p[1] - one.at[1]) })).filter(({ d }) => d > 2.5 && d < 13).sort((x, y) => x.d - y.d);
          for (const { p } of walls.filter((_, k) => k % 3 === 0).slice(0, 3)) {
            const foot: { z?: number } = {};
            list.push({ at: p, draw: (z) => (foot.z = z) });
            list.push({ at: one.at, draw: (z) => things.dropWire(f, [...one.at, z + 7.7], [...p, foot.z! + 4.4 + poles() * 0.6]) });
          }
        }
      }
      if (!other) return;
      // Nor do wires lead through a house or a roof.
      if (real && [0.1, 0.3, 0.5, 0.7, 0.9].some((share) => real.lid(one.at[0] + (other.at[0] - one.at[0]) * share, one.at[1] + (other.at[1] - one.at[1]) * share, 1) < TALL.wires)) return;
      const across: P2 = [-Math.sin(one.turn + way), Math.cos(one.turn + way)];
      const beside = ([x, y]: P2, by: number): P2 => [x + across[0] * by, y + across[1] * by];
      aloft.push({ line: [beside(one.at, -0.25), beside(other.at, -0.25)], thick: 0.3, low: 4.7, high: 8.2 }, { line: [one.at, other.at], thick: 0.85, low: 10, high: 10.8 });
      if (!inside(one.at)) return;
      // The wires need the height at both ends.
      const next: { z?: number } = {};
      list.push({ at: other.at, draw: (z) => (next.z = z) });
      list.push({ at: one.at, draw: (z) => things.wires(m, [...one.at, z], [...other.at, next.z!], across) });
    });
  }
  for (const { circles, rank } of placed) if (rank >= RANK.fixed) for (const [x, y] of circles) aloft.push({ line: [[x, y], [x, y]], thick: 0.5, low: 0, high: 9 });
  // The large signs that some walls really have.
  for (const { lon: east, lat: north, axis = 0, buildings } of ATTRACTIONS)
    for (const one of buildings) {
      const at: P2 = [(east - lon) * perLon + one.east, (north - lat) * perLat + one.north];
      if (hypot(...at) > half * 1.42 + 30) continue;
      const [[left, front, low], [right, , high]] = one.make().bounds;
      const way = (((one.turn ?? 0) - axis) * Math.PI) / 180;
      aloft.push({ line: [left, right].map((u): P2 => [at[0] + Math.cos(way) * u, at[1] + Math.sin(way) * u]) as [P2, P2], thick: Math.min(1, -front), low, high });
    }

  // ---- What hangs on the walls, and stands in front of them
  const clear: Along["clear"] = (front, s, low, high, wide = 0) => {
    const { at: [x, y], turn } = spotOn(front, s);
    const [c, d] = [Math.cos(turn), Math.sin(turn)];
    let free = 3;
    for (const one of aloft) {
      if (one.low > high || one.high < low) continue;
      const { line: [a, b], thick } = one;
      const reach = wide / 2 + thick;
      // Along the wall and away from it. Of a line, only what lies in front of the thing counts.
      const u = (a[0] - x) * c + (a[1] - y) * d;
      const p = (b[0] - x) * c + (b[1] - y) * d;
      if (Math.min(u, p) > reach || Math.max(u, p) < -reach) continue;
      const v = (a[0] - x) * d - (a[1] - y) * c;
      const q = (b[0] - x) * d - (b[1] - y) * c;
      const cut = (to: number) => (p === u ? v : v + ((q - v) * (Math.min(Math.max(u, p), Math.max(Math.min(u, p), to)) - u)) / (p - u));
      const near = Math.min(cut(-reach), cut(reach));
      if (Math.max(cut(-reach), cut(reach)) > -0.3) free = Math.min(free, near - thick);
    }
    // Nor does anything hang in a bridge or in another house.
    for (let out = 0.25; out < free; out += 0.5) {
      const there = spot(front, s, out);
      const lid = real?.lid(...there, wide / 2) ?? Infinity;
      if ((lid < high && lid + DEEP > low) || (out > 0.7 && real?.inside(...there))) free = out - 0.3;
    }
    return free;
  };
  const fix: Along["fix"] = (front, s, out, draw, { way = 0, solid = [], must, level, over, open } = {}) => {
    const [wall, at] = [spot(front, s, 0), spot(front, s, out)];
    if (!inside(wall)) return;
    const turn = spotOn(front, s).turn + way;
    if (solid.some(([radius, x = 0, y = 0]) => driven([at[0] + Math.cos(turn) * x - Math.sin(turn) * y, at[1] + Math.sin(turn) * x + Math.cos(turn) * y], radius))) return;
    // In a narrow alley, the wall across from it may be too close.
    const free = (p: P2, room?: number) => !taken(p, room) && (!room || (!real?.blocks(...p, 0.15) && passable(p, room, "house")));
    const thing = stand(at, turn, draw, solid, free, "house", RANK.small, level, open) ?? (must ? stand(at, turn, draw, [], free, "house", RANK.small, level, open) : undefined);
    if (thing && over) aloft.push({ line: [wall, spot(front, s, over[0])], thick: 1.6, low: over[1], high: over[2], thing });
  };
  for (const front of fronts) dress(front, { m, f, style, busy, fix, clear, nearest, height: tall, ground: (at) => ground(...at), level: levelOf, spot });
  const { carpet, posts } = doorsteps(near, junctions, local, fronts, real, inside);
  for (const { at, turn } of posts) stand(at, turn, () => more.bollard(f, 1), [[0.12]], (p, room) => !taken(p, room), "house", RANK.small);

  // ---- Under open roofs and in passages through houses: posters, and the light of the lamps that canopy-look.ts draws
  for (const wall of known) {
    const { id, long, way, passage } = wall;
    if (!passage) continue;
    const r = randomAt(id, long * 2 + way);
    const [first, many] = [Math.floor(r() * 90), Math.floor((long - 1) / 5)];
    for (let i = 0; i < many; i++) {
      const s = (long * (i + 0.5)) / many;
      if (tall(wall, s) > 2.3) fix(wall, s, 0, () => (style.old ? more.framed(m, FRAMED[(first + i) % FRAMED.length], 1.5, 0.6) : more.lightBox(m, first + i)));
    }
    if (!style.old && many > 1 && r() < 0.4) for (const aside of [-0.53, 0.53]) fix(wall, long / many + aside, 0.42, () => things.vendingMachine(m, r), { solid: [[0.45]] });
  }
  if (real)
    for (const { kind, deck, points, width } of roads) {
      if (deck || (kind !== "road" && kind !== "path")) continue;
      const line = points.map(local);
      const length = lengthOf(line);
      for (let s = Math.min(3, length / 2); s < length; s += 6) {
        const { at } = along(line, s, 0);
        const lid = inside(at) ? real.lid(...at, 0.5) : Infinity;
        if (lid > 2 && lid < 16) m.lamp(...at, things.LIGHT.white, 5 + width, 0.55);
      }
    }

  // ---- Along the roads
  const lit = lightsAt(lon, lat);
  const crossings = new Set<string>();
  for (const { road, line } of streets) {
    const { width } = road;
    const length = lengthOf(line);
    const pavement = pavementOf(road);
    const drive = width - 2 * pavement;
    const r = randomAt(road.points[0][0] * 64, road.points[0][1] * 64);
    const old = style.old || stoneStreets(road.points[0]);
    const [from, to] = freeOf(road, length);
    const on = (s: number, side: number) => along(line, s, side);
    const outside = (p: P2, clear: number) => nearestOther(streets, road, p) > clear;
    /** Puts up a pole, for which smaller things make way. Beside a tree or another pole it moves a little. */
    const pole = (s: number, side: number, turned: number, draw: () => void, radius: number, tall = TALL.lamp) =>
      [0, 0.8, -0.8].some((by) => {
        const { at, turn } = on(s + by, side);
        return place(RANK.pole, tall, at, turn + turned, draw, [radius]);
      });
    const hedge = (s: number, side: number, long: number, own: () => number, open = false) => {
      const { at, turn } = on(s, side);
      if (!put(at, turn, () => plants.hedge(m, long, own, open))) return;
      const [u, v] = [Math.cos(turn), Math.sin(turn)];
      bars.push(...at, at[0] + u * long, at[1] + v * long, 0.26);
      placed.push({ circles: Array.from({ length: Math.ceil(long / 0.5) }, (_, k) => [at[0] + u * (k + 0.5) * 0.5, at[1] + v * (k + 0.5) * 0.5, 0.3]), row: "kerb", rank: RANK.small, hedge: true });
    };

    if (pavement >= 1.5)
      for (let s = from + 6, i = 0; s < to; s += width > 18 ? 13 : 17, i++) {
        const side = (i % 2 ? 1 : -1) * (width / 2 - pavement + 0.45);
        pole(s, side, side > 0 ? 0 : Math.PI, () => things.streetLamp(m), 0.12);
      }
    const avenue = avenues.get(road);
    for (const { at, turn, side, s } of avenue?.spots ?? []) {
      const own = randomAt(at[0] + 3, at[1] + 1);
      if (road.raised) {
        // Low azaleas between the cherries, and lanterns of stone here and there.
        hedge(s + 0.8, side, avenue!.step - 1.6, own, true);
        const lamp = on(s + avenue!.step / 2, side + Math.sign(side) * 0.12);
        if (Math.round(s / avenue!.step) % 2) put(lamp.at, lamp.turn + (side > 0 ? 0 : Math.PI), () => more.stoneLantern(m), [0.3]);
        continue;
      }
      place(RANK.small, TALL.lamp, at, turn, () => {
        plants.treePit(f, own);
        if (lit) m.lamp(0, 0, lit.color, 10, SEASONAL + 0.6);
      });
      const long = avenue!.step - 3;
      if (!avenue!.hedges || s + long + 2 > to) continue;
      const next = on(s + 1.4, side);
      if (outside(next.at, 0.5) && !Array.from({ length: Math.ceil(long) + 1 }, (_, k) => on(s + 1.4 + Math.min(k, long), side).at).some((at) => blocked(at, 0.35) || !passable(at, 0.35, "kerb"))) hedge(s + 1.4, side, long, own);
    }
    // What makes a rest in the shade worthwhile, on the walk in the middle and on the widest pavements.
    const step = avenue?.step ?? 14;
    if (road.middle && !road.raised) {
      const [first, last] = walkOf(road, length, junctions);
      for (let s = first + 8 + step * 0.4, i = 0; s < last - 4; s += step / 2, i++)
        for (const side of [-1, 1]) {
          const { at, turn } = on(s, side * (road.middle - 2.35));
          const [way, own] = [turn + (side > 0 ? 0 : Math.PI), randomAt(at[0], at[1] - 9)];
          const what = (i + (side > 0 ? 0 : 3)) % 6;
          if (what === 0 || what === 3) put(at, way, () => more.bench(f, 1.9), [0.4, -0.5], [0.4, 0.5]);
          else if (what === 1) put(at, way, () => more.gardenLamp(m), [0.16]);
          else if (what === 4) put(at, way, () => plants.trough(f, own), [0.45, -0.45], [0.45, 0.45]);
          else if (what === 5 && i % 12 === 5 && side > 0) put(at, way, () => more.statue(m, own), [0.7]);
        }
    } else if (pavement >= 4.4 && !old)
      for (const side of [-1, 1])
        for (let s = from + 9 + r() * 20; s < to - 6; s += 26 + r() * 34) {
          const { at, turn } = on(s, side * (width / 2 - pavement + 1.75));
          const own = randomAt(at[0], at[1] - 9);
          if (!outside(at, 1)) continue;
          // One sits with the road behind.
          if (road.deck || own() < 0.55) put(at, turn + (side > 0 ? Math.PI : 0), () => more.bench(f, 1.7), [0.4, -0.5], [0.4, 0.5]);
          else put(at, turn, () => plants.trough(f, own), [0.45, -0.45], [0.45, 0.45]);
        }
    const kerbside = avenue?.hedges ? "hedge" : r() < 0.4 ? "beam" : "pipe";
    /** Now and then a cloth hangs on it that asks drivers to take care. */
    const rail = (asks: boolean) => {
      if (kerbside === "beam") return more.beamRail(m, 7);
      things.guardRail(m, 7);
      if (asks) m.at(3.5, 0, 0, 0, () => more.cloth(m, CLOTHS.roads, 0.6, 3.3, -0.05));
    };
    if (pavement >= 2 && kerbside !== "hedge")
      for (let s = from + 1; s + 8 < to; s += 9)
        for (const side of [-1, 1]) {
          const { at, turn } = on(s, side * (width / 2 - pavement + 0.2));
          const own = randomAt(at[0], at[1] + 5);
          if (own() >= 0.45 || !outside(at, 0.5) || [2, 4.5, 7].some((ahead) => blocked(on(s + ahead, side * (width / 2 - pavement + 0.2)).at, 0.15))) continue;
          if (put(at, turn + (side > 0 ? 0 : Math.PI), () => m.at(side > 0 ? 0 : -7, 0, 0, 0, () => rail(own() < 0.06)))) bars.push(...at, at[0] + Math.cos(turn) * 7, at[1] + Math.sin(turn) * 7, 0.05);
        }

    // ---- Signs, boxes and what else stands at the kerb
    const kit = randomAt(road.points.at(-1)![0] * 64, road.points.at(-1)![1] * 64);
    const stops = stopsOf(road, junctions);
    /** At the left kerb for who drives towards `end`, turned to face them. */
    const facing = (s: number, way: 1 | -1, off: number, draw: () => void) => {
      const { at, turn } = on(s, way * off);
      if (outside(at, 0.4)) put(at, turn - (way * Math.PI) / 2, draw, [0.1]);
    };
    const kerb = pavement ? drive / 2 + 0.42 : width / 2 - 0.16;
    // Nothing of all that stands on bridges.
    const crowded = !road.deck;
    if (crowded && !old && length > 9)
      for (const end of [0, 1] as const) {
        const way = end ? 1 : -1;
        const before = (metres: number) => (end ? length - road.trim[1] - metres : road.trim[0] + metres);
        if (stops[end] && !road.crossing[end]) {
          facing(before(0.9), way, kerb, () => more.signPost(m, ["stop"]));
          // Where walls hide who comes from the side.
          if (width < 7.5 && kit() < 0.45) facing(before(0.3), way, -kerb, () => more.curveMirror(m, kit() < 0.4));
        } else if (road.crossing[end] && drive < 5.5) facing(before(5.4), way, kerb, () => more.signPost(m, ["crossing"]));
        if (length < 40) continue;
        const pickOne = kit();
        if (pickOne < 0.3) facing(before(length * 0.72), way, kerb, () => more.signPost(m, [drive > 9 ? "forty" : "thirty", "noParking"], 3.0));
        else if (pickOne < 0.55) facing(before(length * 0.6), way, kerb, () => more.signPost(m, ["noParking"]));
        else if (drive < 5.5 && pickOne < 0.7) facing(before(length * 0.9), way, kerb, () => more.signPost(m, end ? ["oneWay"] : ["noEntry"]));
        if (pavement && kit() < 0.35) facing(before(length * 0.38), way, kerb, () => more.hydrantSign(m, Math.floor(kit() * 4)));
        if (drive >= 11 && length > 60 && kit() < 0.5 && !surveyed && !standing.some(({ what }) => what === "shelter")) {
          const stop = before(length * 0.3);
          facing(stop, way, kerb + 0.3, () => more.busStop(m));
          const { at, turn } = on(stop - way * 3.4, way * (kerb + 1.3));
          if (pavement >= 4.4 && outside(at, 1)) put(at, turn + (way > 0 ? 0 : Math.PI), () => more.busShelter(m, kit), ...SHELTER);
        }
      }
    if (crowded && pavement >= 2.4)
      for (const side of [-1, 1]) {
        for (let s = from + 14 + kit() * 24; s < to - 4; s += 34 + kit() * 30) {
          const { at, turn } = on(s, side * (drive / 2 + 0.62));
          const [what, own] = [kit(), randomAt(at[0], at[1])];
          if (!outside(at, 0.8)) continue;
          if (what < 0.55) put(at, turn + (side > 0 ? Math.PI : 0), () => more.cabinet(m, own), [0.42]);
          else if (what < 0.68) {
            if (!surveyed) put(at, turn + (side > 0 ? Math.PI : 0), () => more.postBox(m), [0.32]);
          } else if (what < 0.73) {
            if (!surveyed) put(at, turn + (side > 0 ? Math.PI : 0), () => more.phoneBox(m), [0.6]);
          }
          else if (what < 0.95 && pavement >= 3)
            // Bicycles, close together.
            for (let k = 0; k < 4 + own() * 7; k++) {
              const spot = on(s + k * 0.68, side * (drive / 2 + 1.08));
              if (s + k * 0.68 < to - 1) put(spot.at, spot.turn + side * 0.85 + (own() - 0.5) * 0.12, () => more.bicycle(f, own), ...BICYCLE);
            }
        }
        // Posts keep cars off the corners.
        const kind = kit();
        for (const end of [0, 1]) if (kit() < 0.6) for (const k of [0, 1, 2]) {
          const { at, turn } = on(end ? to + 1 - k * 1.3 : from - 1 + k * 1.3, side * (drive / 2 + 0.45));
          if (!road.crossing[end]) put(at, turn, () => more.bollard(f, kind), [0.1]);
        }
      }
    if (crowded && !old && kit() < 0.1 && length > 30) {
      const { at, turn } = on(length * (0.3 + kit() * 0.3), (pavement >= 1.5 ? drive / 2 + 0.5 : width / 2 - 0.35) * (kit() < 0.5 ? 1 : -1));
      put(at, turn, () => more.coneBar(f, 2), [0.24], [0.24, 1], [0.24, 2]);
    }
    if (old && length > 12)
      for (let s = from + 5, i = 0; s < to; s += 17, i++) {
        const side = (i % 2 ? 1 : -1) * (width / 2 - 0.32);
        const { at, turn } = on(s, side);
        if (outside(at, 0.4)) place(RANK.pole, TALL.lamp, at, turn + (side > 0 ? 0 : Math.PI), () => more.shoppingLamp(m), [0.14]);
      }

    // Traffic lights at both ends of the larger roads, on the near left side.
    for (const i of [0, 1] as const) {
      if (!road.crossing[i] || drive < 5.5 || length < road.trim[0] + road.trim[1] + 8) continue;
      const s = i ? length - road.trim[1] - 0.6 : road.trim[0] + 0.6;
      const left = i ? 1 : -1;
      const { at } = on(s, left * (drive / 2 + 0.6));
      const key = at.map((n) => Math.round(n / 5)).join();
      if (crossings.has(key)) continue;
      crossings.add(key);
      const junction = junctions.find(({ arms }) => arms.some((a) => a.road === road && a.end === i));
      const signal = junction ? signalOf(junction, junction.arms.find((a) => a.road === road && a.end === i)!) : { group: 0 as const, offset: 0 };
      pole(s, left * (drive / 2 + 0.6), i ? 0 : Math.PI, () => things.trafficLight(m, f, Math.min(5, drive / 2 - 0.4), signal, drive >= 8), 0.14);
      // On the other side, a light for people only.
      pole(s, -left * (drive / 2 + 0.6), i ? Math.PI : 0, () => things.walkPole(m, signal), 0.1, TALL.sign);
    }
  }

  // ---- Lamps and benches along the ways through parks
  if (!isWild(lon, lat)) {
    const ways = roads.filter(({ kind, deck, unseen }) => kind === "path" && !deck && !unseen).map((road) => ({ road, line: road.points.map(local) }));
    const waters = watersOf(tile, tx, ty).filter(isDeep).map((water) => ({ rings: water.rings.map((ring) => ring.map(local)), shore: water.shore.map((edge) => edge.map(local)) }));
    const homes = buildings.map(({ ring }) => [...ring, ring[0]].map(local)).filter((ring) => ring.some(([x, y]) => Math.abs(x) < half + 40 && Math.abs(y) < half + 40));
    /** Whether something small can stand there: well away from streets, houses, the water and all other ways. */
    const isFree = (way: (typeof ways)[number], [x, y]: P2) =>
      nearest([x, y]).away > 6 &&
      !inTemple(lon + x / perLon, lat + y / perLat) &&
      ways.every(({ road, line }) => road === way.road || nearestOn(line, x, y).far > road.width / 2 + 0.4) &&
      homes.every((ring) => !within(ring, x, y) && nearestOn(ring, x, y).far > 0.8) &&
      waters.every(({ rings, shore }) => !rings.reduce((odd, ring) => (within(ring, x, y) ? !odd : odd), false) && shore.every((edge) => nearestOn(edge, x, y).far > LEDGE + SLOPE.most + 0.3));
    for (const way of ways) {
      const { road: { width, points }, line } = way;
      const length = lengthOf(line);
      const r = randomAt(points[0][0] * 64 + 5, points[0][1] * 64);
      if (width < 2.4) continue;
      for (let s = 4 + r() * 7, i = r() < 0.5 ? 0 : 1; s < length - 3; s += 23, i++) {
        const side = (i % 2 ? 1 : -1) * (width / 2 + 0.42);
        const [lamp, seat] = [along(line, s, side), along(line, s + 3.4, side + Math.sign(side) * 0.4)];
        const turn = side > 0 ? 0 : Math.PI;
        if (!inside(lamp.at) || !isFree(way, lamp.at)) continue;
        put(lamp.at, lamp.turn + turn, () => more.gardenLamp(m), [0.16]);
        if (r() < 0.6 && s + 5 < length && isFree(way, seat.at)) put(seat.at, seat.turn + turn, () => more.bench(f, 1.7), [0.4, -0.5], [0.4, 0.5]);
      }
    }
  }

  if (!list.length) return null;
  const heights = await streetAt(Float64Array.from(list.flatMap(({ at: [x, y] }) => [lon + x / perLon, lat + y / perLat])));
  list.forEach(({ level = NaN, draw }, i) => {
    const z = Number.isNaN(level) ? heights[i] : level;
    draw(Number.isNaN(z) ? 0 : z - height);
  });
  if (!m.triangles) return null;
  const steps = carpet.corners.length ? carpet.toFile(await carpet.fit((at, lies) => streetAt(Float64Array.from(at, (v, i) => (i % 2 ? lat + v / perLat : lon + v / perLon)), (i) => lies[i])), height) : undefined;
  return { whole: m.toParts(), fine: f.triangles ? f.toParts() : undefined, houses: houses.toFile(), steps, lon, lat, height, lamps: [...m.lamps, ...f.lamps], handles: [...m.handles, ...f.handles], solids: placed.flatMap(({ thing, circles, open = 0 }) => (thing ? circles.flatMap((one) => [...one, open]) : [])), bars };
}
