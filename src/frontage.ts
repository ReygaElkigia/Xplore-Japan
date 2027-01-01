import { randomAt } from "./avenue";
import { type Bay, baysOf, dice, type Front, GROUND, MOST_OPEN, OLD, onShop, opensAt, Shop, SHOP_OF, signOf, stripsOf, Throw, USE } from "./bays";
import { shopNumber, Use } from "./handles";
import { shopOf, SWEETS } from "./items";
import type { Mesh, P2 } from "./mesh";
import * as plants from "./plants";
import * as more from "./street-details";
import type { StreetStyle } from "./street-plan";
import * as things from "./street-things";

/**
 * What hangs on the walls along a street and stands in front of them. The walls themselves are painted, see
 * facade.ts. By the rules in bays.ts, one knows here which shop or door is where, so that an awning is over one shop
 * window, crates stand beside a door and not in front of it, and no sign hides another one.
 */

/** Room that something takes away from people: a radius, and the middle of the circle. */
export type Circle = [radius: number, x?: number, y?: number];
export interface Fixing {
  /** Radians by which it is turned to the left. Otherwise its back is at the wall. */
  way?: number;
  solid?: Circle[];
  /** Where the height of the street is measured: metres along the wall. That is at the spot itself when left out. */
  level?: number;
  /** For what hangs over the street: how far it reaches, and from what height to what height it is. */
  over?: [reach: number, low: number, high: number];
  /** For what a shop takes in when it closes, see `Mesh.open`. */
  open?: number;
}
export interface Along {
  /** For large things, and for small ones that nobody can see from afar. */
  m: Mesh;
  f: Mesh;
  style: StreetStyle;
  /** Whether this is a shopping street, from 0 to 1. */
  busy: number;
  /** Fixes something to a wall, or puts it in front of that: `s` metres along the wall and `out` metres away from it. */
  fix(front: Front, s: number, out: number, draw: () => void, how?: Fixing): void;
  /** How many metres in front of a wall nothing is up in the air, for something so wide between two heights. */
  clear(front: Front, s: number, low: number, high: number, wide?: number): number;
  /** Metres from a spot to the edge of the nearest road, and how wide that road is. */
  nearest(at: P2): { away: number; width: number };
  /** Metres that a wall goes up over the street in front of it. */
  height(front: Front, s: number): number;
  /** A spot in front of a wall. */
  spot(front: Front, s: number, out: number): P2;
}

const BICYCLE: Circle[] = [[0.22, 0.55], [0.24], [0.22, -0.55]];
/** Where the edge of the roof is high enough for a sign over the shop, and how high shops are painted there, see facade.ts. */
const BOARD = { from: 3.35, high: 3.95, middle: 3.42, tall: 0.82, least: 3.2 };
/** The tall sign that goes with each of the wide ones, and those of firms on the floors above. */
const SAME: (number | undefined)[] = [14, 8, 1, 16, 19, 7, 1, 10, 5, 0, , 20, , , , , 17, 15, , , 3, 3, , 6];
const UPSTAIRS = [4, 9, 12, 13, 18, 20, 21, 23, 11, 2, 22, 17];
/** Shops that have some of their goods outside, and those with a machine for drinks next to the door. */
const [GOODS, DRINKS] = [new Set([3, 12, 13, 14]), new Set([3, 5, 10, 11, 13, 14])];
/** Where the door of each painted shop is, as a share of its width. */
const DOOR = { [Shop.Auto]: 0.5, [Shop.Dark]: 0.15, [Shop.Cafe]: 0.76, [Shop.Tavern]: 0.62, [Shop.Noodles]: 0.62, [Shop.Stall]: 0.5 };
const [RED, GREEN, CREAM] = [[196, 40, 28], [31, 90, 63], [240, 234, 220]] as const;
const CLOTHS = [[36, 62, 118], [120, 70, 40], [60, 62, 66], [92, 30, 34], [44, 78, 66]] as const;

export function dress(front: Front, { m, f, style, busy, fix, clear, nearest, height, spot }: Along): void {
  const { id, use, from, to } = front;
  if (use === USE.turret || use === USE.temple) return;
  const old = style.old && !(style.shops === 0 && front.large);
  const shopping = front.shops && front.shop && !old;
  const bays = baysOf(front, old ? "old" : shopping ? "shop" : "plain");
  const middle = (from + to) / 2;
  const tall = height(front, middle);
  if (tall < 2.4) return;
  const home = tall < 7.5 && use < 4;
  const street = nearest(spot(front, middle, 0.5));
  const own = randomAt(id, front.long * 2 + front.way);
  const [pipe, end, plate, hung, stacked, stands, billboard, wooden] = Array.from({ length: 8 }, own);

  /** Whatever takes room on the pavement, unless cars drive there. */
  const put = (s: number, out: number, solid: Circle[], draw: () => void, way = 0) => fix(front, s, out, draw, { solid, way });
  /** With a bin on their right, as far as the wall goes. */
  const machines = (s: number, count: number, r: () => number, until = to) => {
    for (let k = 0; k < count; k++) put(s + k * 1.05, 0.42, [[0.45]], () => things.vendingMachine(m, r));
    if (s + count * 1.05 + 0.1 < until) put(s + count * 1.05 - 0.22, 0.32, [[0.3]], () => more.recycleBin(f));
  };
  const bicycles = (s: number, count: number, r: () => number) => {
    for (let k = 0; k < count; k++) if (s + k * 0.7 < to - 0.6) put(s + k * 0.7, 0.85, BICYCLE, () => more.bicycle(f, r), 0.95 + (r() - 0.5) * 0.12);
  };
  const pots = (s: number, count: number, r: () => number) => put(s, 0, [[0.28, 0.2, -0.2], [0.28, 0.8, -0.2]], () => plants.pots(f, r, count));

  const shop = (bay: Bay) => {
    const { at, wide, place } = bay;
    const r = randomAt(id, place);
    const [cloth, goods, machine, bikes, lantern, flag, stand, light, which] = Array.from({ length: 9 }, r);
    const [s, sign] = [at + wide / 2, signOf(id, bay)];
    const [is, over, { away }] = [SHOP_OF[sign], height(front, s), nearest(spot(front, s, 0.5))];
    // Below a low roof, all of it is lower.
    const share = Math.min(1, (over - 0.06) / BOARD.high);
    const long = wide - 0.3;
    const open = opensAt(id, bay);
    /** Whatever is only there during the hours of the shop. */
    const show = (s: number, out: number, solid: Circle[], draw: () => void, way = 0) => fix(front, s, out, draw, { solid, way, open });
    if (over > BOARD.from) {
      const high = BOARD.tall * share * Math.min(1, long / BOARD.least);
      fix(front, s, 0, () => things.shopSign(m, BOARD.middle * share - high / 2, long, high, sign, dice(id, place, Throw.Late) < 0.6 ? open : 0), { level: s });
    }
    if (away > 14) return;
    if (light < 0.3 + 0.7 * busy) show(s, 1.1, [], () => m.lamp(0, 0, is === Shop.Auto ? things.LIGHT.white : things.LIGHT.warm, 6.5, 0.4));
    // Cloth over the window, below the sign. Cafes and stalls are painted with it.
    const always = is === Shop.Cafe || is === Shop.Stall;
    const deep = Math.min(1.15, clear(front, s, 2.2, 3.1, long) - 0.1);
    if (share === 1 && deep > 0.6 && (always || (is !== Shop.Tavern && is !== Shop.Noodles && cloth < 0.2))) {
      const [color, other] = is === Shop.Cafe ? [GREEN, CREAM] : is === Shop.Stall ? [RED, CREAM] : [CLOTHS[Math.floor(which * CLOTHS.length)], lantern < 0.4 ? CREAM : undefined];
      fix(front, s, 0, () => things.awning(m, long, 2.45, deep, color, other), { level: s, over: [deep, 2.2, 3] });
    }
    if ((is === Shop.Tavern || is === Shop.Noodles) && lantern < 0.5) fix(front, at + 0.12, 0, () => things.redLantern(m, 2.25, false), { over: [0.7, 2.2, 3], open });
    if (away < -0.2 || open > MOST_OPEN) return;
    if (shopOf(sign)) fix(front, onShop(bay, DOOR[is]), 0, () => m.handle(Use.shop, 0, 0, 0, shopNumber(sign, open)));
    const own_ = SAME[sign] ?? UPSTAIRS[Math.floor(which * UPSTAIRS.length)];
    if (is === Shop.Stall) for (const u of [0.21, 0.79]) show(onShop(bay, u), 0.12, [[0.45, -0.4, -0.3], [0.45, 0.4, -0.3]], () => more.goods(f, r, true));
    else if (DRINKS.has(sign) && machine < 0.16) machines(at + wide - 1.3, 1, r, at + wide);
    else if (GOODS.has(sign) && goods < 0.6) show(onShop(bay, 0.17), 0.12, [[0.45, -0.4, -0.3], [0.45, 0.4, -0.3]], () => more.goods(f, r, goods < 0.3));
    else if (is === Shop.Tavern && goods < 0.35) put(onShop(bay, 0.22), 0.12, [[0.4, 0, -0.1]], () => more.goods(f, r, false));
    else if (is === Shop.Cafe && goods < 0.6) pots(onShop(bay, 0.12), 3, r);
    else if (is === Shop.Dark && bikes < 0.2 && away > 0.9) bicycles(onShop(bay, 0.4), 1 + Math.floor(bikes * 14), r);
    if ((is === Shop.Noodles && flag < 0.7) || (is === Shop.Tavern && flag < 0.35) || (is === Shop.Auto && flag < 0.12)) show(onShop(bay, 0.9), 0.5, [[0.2]], () => things.banner(m, own_));
    if (stand < 0.16) show(onShop(bay, is === Shop.Dark ? 0.62 : 0.36), 0.75, [[0.3]], () => things.standingBoard(m, own_), (r() - 0.5) * 0.4);
  };

  const plain = (bay: Bay) => {
    const { at, wide, place } = bay;
    const r = randomAt(id, place);
    const [one, two, three] = Array.from({ length: 3 }, r);
    const s = at + wide / 2;
    const { away } = nearest(spot(front, s, 0.5));
    if (wide < 1.7 || height(front, s) < 2.9 || away < -0.2 || away > 14 || use === USE.shed) return;
    const kind = dice(id, place, Throw.Ground);
    const cooler = (u: number) => put(onShop(bay, u), 0, [[0.3, -0.15, -0.2], [0.3, 0.15, -0.2]], () => things.coolingUnit(m, f, r));
    if (away > 4) {
      // Side walls and backyards.
      if (kind > GROUND.garage && kind < GROUND.pipes ? one < 0.7 : kind > GROUND.bicycles && one < 0.25) cooler(0.59);
      else if (busy > 0.3 && tall > 7.5 && two < 0.12) fix(front, at + 0.4, 0, () => more.kitchenDuct(m, 7.3));
    } else if (kind < GROUND.entrance) {
      if (one < 0.3) pots(onShop(bay, two < 0.5 ? 0.02 : 0.8), 3, r);
    } else if (kind < GROUND.garage) {
      if (one < 0.1) put(onShop(bay, 0.04), 0.6, [[0.2]], () => more.cone(f));
    } else if (kind < GROUND.pipes) {
      if (one < 0.7) cooler(0.59);
    } else if (kind < GROUND.bicycles) {
      if (one < 0.75 && away > 0.8) bicycles(onShop(bay, 0.14 + two * 0.2), 2 + Math.floor(three * 3), r);
    } else if (one < (home ? 0.04 : 0.1 + 0.12 * busy) && style.shops) machines(at + 0.75, three < 0.35 && wide > 3.4 ? 2 : 1, r);
    else if (home && one < 0.45) pots(at + wide * (0.1 + two * 0.5), 2 + Math.floor(three * 4), r);
    else if (home && one < 0.58) put(at + wide * 0.4, 0.42, BICYCLE, () => more.bicycle(f, r), two < 0.5 ? 0 : Math.PI);
    else if (one < 0.68) cooler(0.7);
    else if (one < 0.84) fix(front, at + 0.35, 0, () => more.meters(f, r));
    else if (home) fix(front, s, 0, () => more.wallLamp(m, 2.3));
    else if (one < 0.9) fix(front, at + wide - 0.4, 0, () => more.poster(f, 1.55, Math.floor(two * 12)));
  };

  const timber = (bay: Bay) => {
    const { at, wide, place } = bay;
    const r = randomAt(id, place);
    const [one, two, three] = Array.from({ length: 3 }, r);
    const { away } = nearest(spot(front, at + wide / 2, 0.5));
    if (wide < 1.7 || away < -0.2 || away > 4) return;
    const kind = dice(id, place, Throw.Old);
    const sign = 24 + Math.floor(three * 8);
    const lit = () => fix(front, at + wide / 2, 1.1, () => m.lamp(0, 0, things.LIGHT.warm, 6.5, 0.4));
    if (style.shops && kind < OLD.tavern) {
      lit();
      if (one < 0.7) fix(front, at + 0.45, 0, () => things.redLantern(m, 2.3, two < 0.5), { over: [0.7, 2.2, 3] });
    } else if (kind < OLD.lattice) {
      if (one < 0.3) pots(at + wide * 0.3, 2 + Math.floor(two * 4), r);
      else if (one < 0.42) put(at + wide * 0.5, 0.42, BICYCLE, () => more.bicycle(f, r), two < 0.5 ? 0 : Math.PI);
      else if (style.shops && one < 0.46) machines(at + 0.8, 1, r);
    } else if (kind < OLD.lattice + OLD.shop * style.shops) {
      lit();
      fix(front, at + wide / 2, 0, () => m.handle(Use.shop, 0, 0, 0, shopNumber(SWEETS, 0)));
      if (one < 0.5) put(at + wide - 0.6, 0.6, [[0.2]], () => things.banner(m, sign));
    } else if (one < 0.5) pots(at + wide * 0.76, 2, r);
    else if (one < 0.65) fix(front, at + 0.2, 0, () => more.wallLamp(m, 2.1));
  };

  bays.forEach(old ? timber : shopping ? shop : plain);

  // ---- For the wall as a whole
  if (street.away > 14 || street.away < -2.5) return;
  if (pipe < 0.6 && tall < 16 && to - from > 1.5) fix(front, end < 0.5 ? from + 0.07 : to - 0.07, 0, () => more.downPipe(f, Math.min(tall - 0.25, 13), old || plate < 0.4));
  if (plate > 0.88 && bays.length > 1) fix(front, bays[1].at, 0, () => more.addressPlate(f, 2.1, shopping ? -0.02 : -0.012));
  if (street.away > 4) return;
  if (old) {
    // The narrow roof over the ground floor, along each straight piece.
    const { foot } = front;
    if (tall > 4.4 && dice(id, 0, Throw.Cell) < 0.8)
      for (let i = 0; i < foot.length; i += 6) {
        const [a, b] = [Math.max(from, foot[i + 4]), Math.min(to, foot[i + 5])];
        if (b - a > 1.5) fix(front, (a + b) / 2, 0.02, () => things.eaves(m, b - a + 0.1, 3.5, 0.95), { over: [0.95, 3.3, 3.9] });
      }
    const s = end < 0.5 ? from + 0.3 : to - 0.3;
    if (style.shops && tall > 6 && hung < 0.35 && clear(front, s, 4.1, 6) > 0.9) fix(front, s, 0, () => things.hangingSign(m, 4.1, 0.55, Math.min(1.9, tall - 4.3), 24 + Math.floor(wooden * 8)), { over: [0.85, 4.1, 6] });
    return;
  }

  // ---- Signs that stick out over the pavement, and an advertisement flat on the wall
  if (!style.shops || home || hung > (shopping ? 0.35 + 0.6 * busy : 0.3 * busy)) return;
  const taken: P2[] = shopping ? stripsOf(front, tall, style.shops).map(({ at, wide }) => [at, at + wide]) : [];
  const free = (a: number, b: number) => a >= from && b <= to && taken.every(([c, d]) => b <= c || a >= d);
  if (street.width >= 11 && to - from > 9 && tall > 8.5 && billboard < 0.5 * busy) {
    const wide = Math.min(8, (to - from) * 0.55, (tall - 6.4) * 4);
    const s = [0.5, 0.35, 0.65, 0.75].map((share) => from + (to - from) * share).find((at) => free(at - wide / 2 - 0.3, at + wide / 2 + 0.3));
    if (s && clear(front, s, 5, 6 + wide / 4, wide) > 0.6) {
      taken.push([s - wide / 2 - 0.3, s + wide / 2 + 0.3]);
      fix(front, s, 0, () => things.wallBoard(m, 5 + stands, wide, wide / 4, Math.floor(own() * 24)));
    }
  }
  const spots = [from + 0.35, to - 0.35, ...bays.slice(1).map(({ at }) => at)];
  if (end > 0.5) [spots[0], spots[1]] = [spots[1], spots[0]];
  let last: number | undefined;
  for (const s of spots) {
    const [z, wanted, choice, chance] = [4.3 + own() * 0.7, 3 + own() * 1.8, own(), own()];
    // The first one is where people see it best. Long walls get more of them, well apart.
    if (!free(s - 0.25, s + 0.25) || (last !== undefined && (Math.abs(s - last) < 8 || chance > 0.5))) continue;
    const high = Math.min(wanted, tall - z - 0.3, 9.6 - z);
    const reach = clear(front, s, z, z + high) - 0.25;
    if (high < 1.8 || reach < 0.5) continue;
    const below = shopping ? SAME[signOf(id, bays.find(({ at, wide }) => s < at + wide)!)] : undefined;
    const sign = choice < 0.5 && below !== undefined ? below : UPSTAIRS[Math.floor(choice * 97) % UPSTAIRS.length];
    const boards = Math.min(3 + Math.floor(choice * 5), Math.floor(high / 0.57));
    const wide = Math.min(high / 3.4, reach);
    if (stacked < 0.35 && reach > 1.5 && boards > 2) fix(front, s, 0, () => things.signStack(m, z, boards, Math.floor(choice * 24)), { over: [1.7, z, z + high] });
    else fix(front, s, 0, () => things.hangingSign(m, z, wide, Math.min(high, wide * 4.2), sign), { over: [wide + 0.25, z, z + high] });
    taken.push([s - 1.5, s + 1.5]);
    last = s;
  }
}
