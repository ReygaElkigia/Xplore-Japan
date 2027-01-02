import { CLOTHS, FLYERS, LARGE, type Picture, shapeOf, SMALL, WIDE } from "./art";
import { randomAt } from "./avenue";
import { type Bay, baysOf, dice, type Front, GROUND, MOST_OPEN, OLD, OLD_FORM, onShop, opensAt, Shop, SHOP_OF, shownAt, signOf, stripsOf, Throw, USE } from "./bays";
import { shopNumber, Use } from "./handles";
import { shopOf, SWEETS } from "./items";
import type { Mesh, P2, Region } from "./mesh";
import * as plants from "./plants";
import { WIDE_SIGNS } from "./signs";
import * as more from "./street-details";
import type { StreetStyle } from "./street-plan";
import { NAME_BOARDS } from "./street-sheet";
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
  /** It is there even if there is no room for people to get past it. */
  must?: boolean;
  /** How high the floor of its shop is, above the ellipsoid. What has none stands on the street. */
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
  /** How high the street is at a spot, above the ellipsoid. */
  ground(at: P2): number;
  /** The level that a bay keeps, above the ellipsoid, or nothing where it has no room for a door, see `BEFORE` and `ROOM` in bays.ts. */
  level(front: Front, bay: Bay): number | undefined;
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
/** What the posters of places to eat show, by the numbers of the wide signs in signs.ts, and what hangs in other windows. */
const DISHES: (Picture[] | undefined)[] = [[LARGE.ramen], [LARGE.yakitori], [LARGE.coffee, LARGE.latte], , [LARGE.sushi], , [LARGE.latte, LARGE.coffee], , [LARGE.gyudon], [LARGE.tensoba, SMALL.soba]];
Object.assign(DISHES, { 20: [SMALL.okonomiyaki], 21: [LARGE.takoyaki], 24: [LARGE.latte], 25: [SMALL.sweets], 28: [LARGE.latte] });
const EVENTS = [LARGE.jellyfish, LARGE.fireworks, LARGE.robe, LARGE.actor, LARGE.kimono, LARGE.fuji, LARGE.onsen, LARGE.otaru, SMALL.redFuji, SMALL.rain, SMALL.blossom, SMALL.maple, SMALL.miyajima, SMALL.gates, SMALL.tokyo];
export const FRAMED = [FLYERS.umbrellas, FLYERS.harps, FLYERS.cloth, FLYERS.fish, FLYERS.cakes, FLYERS.combs, FLYERS.wave];
const NEWS = [CLOTHS.sale, CLOTHS.sale, CLOTHS.fire, CLOTHS.summer];
const [LYING, UPRIGHT] = [Object.values(WIDE), Object.values(LARGE)];
/** The sweet shops of old towns: the lying sign that each has over its door, and the tall one on its banner. */
const SWEET = [[24, 24], [25, 25], [26, 28], [28, 24], [31, 25]] as const;
const pick = <T>(list: readonly T[], share: number): T => list[Math.floor(share * list.length)];
/** Where the door of each painted shop is, as a share of its width. */
const DOOR = { [Shop.Auto]: 0.5, [Shop.Dark]: 0.15, [Shop.Cafe]: 0.76, [Shop.Tavern]: 0.62, [Shop.Noodles]: 0.62, [Shop.Stall]: 0.5 };
const [RED, GREEN, CREAM] = [[196, 40, 28], [31, 90, 63], [240, 234, 220]] as const;
const AWNINGS = [[36, 62, 118], [120, 70, 40], [60, 62, 66], [92, 30, 34], [44, 78, 66]] as const;

export function dress(front: Front, { m, f, style, busy, fix, clear, nearest, height, ground, level: levelOf, spot }: Along): void {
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
  const called = randomAt(id, 5)();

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

  /** Steps up to a door on a hill, whose floor is over the street there. */
  const steps = (s: number, wide: number, level: number) => {
    const rise = level - ground(spot(front, s, 0.2));
    const room = wide / 4 + 0.08;
    if (rise > 0.08) fix(front, s, 0, () => more.doorSteps(f, rise, wide), { solid: [[room, -wide / 4, -0.1], [room, wide / 4, -0.1]], must: true, level });
  };

  const shop = (bay: Bay) => {
    const { at, wide, place } = bay;
    const level = levelOf(front, bay);
    if (level === undefined) return;
    // A shop at a corner looks the same on both sides, but has different things in front of them.
    const [look, r] = [randomAt(id, place), randomAt(id, bay.own + 0.5)];
    const [cloth, lantern, which] = Array.from({ length: 3 }, look);
    const [goods, machine, bikes, flag, stand, light, bill, which_] = Array.from({ length: 8 }, r);
    const [s, sign] = [at + wide / 2, signOf(id, bay)];
    const [is, over, { away }] = [SHOP_OF[sign], front.top - level, nearest(spot(front, s, 0.5))];
    // Below a low roof, all of it is lower.
    const share = Math.min(1, (over - 0.06) / BOARD.high);
    const long = wide - 0.3;
    const open = opensAt(id, bay);
    /** Whatever is only there during the hours of the shop. */
    const show = (s: number, out: number, solid: Circle[], draw: () => void, way = 0) => fix(front, s, out, draw, { solid, way, open });
    if (over > BOARD.from) {
      const high = BOARD.tall * share * Math.min(1, long / BOARD.least);
      fix(front, s, 0, () => things.shopSign(m, BOARD.middle * share - high / 2, long, high, sign, dice(id, place, Throw.Late) < 0.6 ? open : 0, [!!bay.left, !!bay.right]), { level });
    }
    if (away > 14) return;
    if (light < 0.3 + 0.7 * busy) show(s, 1.1, [], () => m.lamp(0, 0, is === Shop.Auto ? things.LIGHT.white : things.LIGHT.warm, 6.5, 0.4));
    // Cloth over the window, below the sign. Cafes and stalls are painted with it.
    const always = is === Shop.Cafe || is === Shop.Stall;
    const deep = Math.min(1.15, clear(front, s, 2.2, 3.1, long) - 0.1);
    if (share === 1 && deep > 0.6 && (always || (is !== Shop.Tavern && is !== Shop.Noodles && cloth < 0.2))) {
      const [color, other] = is === Shop.Cafe ? [GREEN, CREAM] : is === Shop.Stall ? [RED, CREAM] : [AWNINGS[Math.floor(which * AWNINGS.length)], lantern < 0.4 ? CREAM : undefined];
      fix(front, s, 0, () => things.awning(m, long, 2.45, deep, color, other), { level, over: [deep, 2.2, 3] });
    }
    if (over > 3 && (is === Shop.Tavern || is === Shop.Noodles) && lantern < 0.5) fix(front, at + 0.12, 0, () => things.redLantern(m, 2.25, false), { level, over: [0.7, 2.2, 3], open });
    steps(onShop(bay, DOOR[is]), is === Shop.Auto || is === Shop.Stall ? 2.2 : 1.3, level);
    if (away < -0.2 || open > MOST_OPEN) return;
    if (shopOf(sign)) fix(front, onShop(bay, DOOR[is]), 0, () => m.handle(Use.shop, 0, 0, 0, shopNumber(sign, open)), { level });
    const own_ = SAME[sign] ?? UPSTAIRS[Math.floor(which * UPSTAIRS.length)];
    // Posters on the glass where nothing is painted on it, and menus with photographs.
    const dishes = DISHES[sign];
    const shown = pick(dishes ?? EVENTS, which_);
    const stick = (u: number, draw: () => void) => fix(front, onShop(bay, u), 0, draw, { level, open });
    if (is === Shop.Auto && bill < 0.75) stick(0.828, () => more.windowPoster(m, shown, 1.59, 0.594));
    else if (is === Shop.Dark && bill < 0.6) stick(0.51, () => more.windowPoster(m, shown, 1.3, 0.594));
    else if (is === Shop.Tavern && bill < 0.7) stick(0.233, () => more.photoMenu(m, 1.72, 0.9));
    else if (is === Shop.Noodles) {
      stick(0.211, () => more.photoMenu(m, 0.47, 1.4, which_ < 0.5 ? 0 : 1));
      stick(0.904, () => more.windowPoster(m, shown, 1.51, 0.44));
    }
    if (is === Shop.Stall) for (const u of [0.21, 0.79]) show(onShop(bay, u), 0.12, [[0.45, -0.4, -0.3], [0.45, 0.4, -0.3]], () => more.goods(f, r, true));
    else if (DRINKS.has(sign) && machine < 0.16) machines(at + wide - 1.3, 1, r, at + wide);
    else if (GOODS.has(sign) && goods < 0.6) show(onShop(bay, 0.17), 0.12, [[0.45, -0.4, -0.3], [0.45, 0.4, -0.3]], () => more.goods(f, r, goods < 0.3));
    else if (is === Shop.Tavern && goods < 0.35) put(onShop(bay, 0.22), 0.12, [[0.4, 0, -0.1]], () => more.goods(f, r, false));
    else if (is === Shop.Cafe && goods < 0.6) pots(onShop(bay, 0.12), 3, r);
    else if (is === Shop.Dark && bikes < 0.2 && away > 0.9) bicycles(onShop(bay, 0.4), 1 + Math.floor(bikes * 14), r);
    if ((is === Shop.Noodles && flag < 0.7) || (is === Shop.Tavern && flag < 0.35) || (is === Shop.Auto && flag < 0.12)) show(onShop(bay, 0.9), 0.5, [[0.2]], () => things.banner(m, own_));
    // A board on the pavement: a folding one with a dish, seen by those who walk past, or a lit box.
    const place_ = onShop(bay, is === Shop.Dark ? 0.62 : 0.36);
    if (dishes && stand < 0.5) show(place_, 0.8, [[0.36]], () => more.easel(m, shown), (stand < 0.35 ? Math.PI / 2 : 0) + (r() - 0.5) * 0.5);
    else if (stand < 0.16) show(place_, 0.75, [[0.3]], () => things.standingBoard(m, own_), (r() - 0.5) * 0.4);
  };

  const plain = (bay: Bay) => {
    const { at, wide, place } = bay;
    const r = randomAt(id, place);
    const [one, two, three] = Array.from({ length: 3 }, r);
    const s = at + wide / 2;
    const { away } = nearest(spot(front, s, 0.5));
    const level = levelOf(front, bay);
    if (wide < 1.7 || level === undefined || front.top - level < 2.9 || away < -0.2 || away > 14 || use === USE.shed) return;
    const kind = dice(id, place, Throw.Ground);
    if (kind < GROUND.entrance) steps(s, 2.4, level);
    else if (kind < GROUND.garage) steps(onShop(bay, 0.84), 1, level);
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
    } else if (kind < GROUND.posters) {
      if (!home) fix(front, s, 0, () => more.posters(m, r, Math.min(1 + Math.floor(one * 4), Math.floor((wide - 0.4) / 0.55))));
      else if (one < 0.07) put(s, 0.32, [[0.3, -0.7], [0.3], [0.3, 0.7]], () => more.noticeBoard(m, r));
      else if (one < 0.2) fix(front, s, 0, () => more.posters(m, r, 1));
      else if (one < 0.5) pots(at + wide * (0.1 + two * 0.5), 2 + Math.floor(three * 4), r);
    } else if (one < (home ? 0.04 : 0.1 + 0.12 * busy) && style.shops) machines(at + 0.75, three < 0.35 && wide > 3.4 ? 2 : 1, r);
    else if (home && one < 0.45) pots(at + wide * (0.1 + two * 0.5), 2 + Math.floor(three * 4), r);
    else if (home && one < 0.58) put(at + wide * 0.4, 0.42, BICYCLE, () => more.bicycle(f, r), two < 0.5 ? 0 : Math.PI);
    else if (one < 0.68) cooler(0.7);
    else if (one < 0.84) fix(front, at + 0.35, 0, () => more.meters(f, r));
    else if (home) fix(front, s, 0, () => more.wallLamp(m, 2.3));
  };

  const timber = (bay: Bay) => {
    const { at, wide, place } = bay;
    const r = randomAt(id, place);
    const [one, two, , four] = Array.from({ length: 4 }, r);
    const level = levelOf(front, bay);
    if (wide < 1.7 || level === undefined || front.top - level < 2.54) return;
    const kind = dice(id, place, Throw.Old);
    const [eating, selling] = [style.shops > 0 && kind < OLD.tavern, kind >= OLD.lattice && kind < OLD.lattice + OLD.shop * style.shops];
    // The name of the house hangs on boards over all its doors, also far from a street. They cover the one that is painted there.
    const [lying, upright] = pick(SWEET, called);
    const name = (u: number, width: number, height: number, region: Region) => {
      const [across, up] = [shownAt(wide, OLD_FORM), Math.min(1, (front.top - level - 0.04) / 3.55)];
      fix(front, at + wide / 2 + (u - 0.5) * across, 0, () => things.nameBoard(m, 2.64 * up, (width * across) / OLD_FORM[0], height * up, region), { level });
    };
    if (eating) name(0.582, 1.74, 0.43, pick(NAME_BOARDS, called));
    else if (selling) name(0.5, 2.5, 0.56, WIDE_SIGNS[lying]);
    const { away } = nearest(spot(front, at + wide / 2, 0.5));
    if (away < -0.2 || away > 4) return;
    if (kind < OLD.tavern || kind >= OLD.lattice) steps(at + wide * 0.56, 1.9, level);
    const lit = () => fix(front, at + wide / 2, 1.1, () => m.lamp(0, 0, things.LIGHT.warm, 6.5, 0.4));
    const frame = (u: number, z: number) => fix(front, at + wide * u, 0, () => more.framed(m, pick(FRAMED, two), z, 0.5), { level });
    if (eating) {
      lit();
      if (one < 0.7) fix(front, at + 0.45, 0, () => things.redLantern(m, 2.3, two < 0.5), { level, over: [0.7, 2.2, 3] });
      if (four < 0.5) frame(0.882, 1.28);
      else if (four < 0.7) put(at + wide * 0.16, 0.7, [[0.36]], () => more.easel(m, two < 0.5 ? LARGE.tensoba : LARGE.sushi), 0.2);
    } else if (kind < OLD.lattice) {
      if (one < 0.3) pots(at + wide * 0.3, 2 + Math.floor(two * 4), r);
      else if (one < 0.42) put(at + wide * 0.5, 0.42, BICYCLE, () => more.bicycle(f, r), two < 0.5 ? 0 : Math.PI);
      else if (style.shops && one < 0.46) machines(at + 0.8, 1, r);
    } else if (selling) {
      lit();
      fix(front, at + wide / 2, 0, () => m.handle(Use.shop, 0, 0, 0, shopNumber(SWEETS, 0)), { level });
      if (one < 0.5) put(at + wide - 0.6, 0.6, [[0.2]], () => things.banner(m, upright));
      if (four < 0.35) put(at + wide * 0.2, 0.75, [[0.36]], () => more.easel(m, two < 0.5 ? LARGE.latte : SMALL.sweets), Math.PI / 2);
    } else if (one < 0.5) pots(at + wide * 0.76, 2, r);
    else if (one < 0.65) fix(front, at + 0.2, 0, () => more.wallLamp(m, 2.1));
    else if (style.shops && one < 0.85) frame(0.15, 1.3);
  };

  bays.forEach(old ? timber : shopping ? shop : plain);

  // ---- For the wall as a whole
  if (street.away > 14 || street.away < -2.5) return;
  if (pipe < 0.6 && tall < 16 && to - from > 1.5) fix(front, end < 0.5 ? from + 0.07 : to - 0.07, 0, () => more.downPipe(f, Math.min(tall - 0.25, 13), old || plate < 0.4));
  if (plate > 0.88 && bays.length > 1) fix(front, bays[1].at, 0, () => more.addressPlate(f, 2.1, shopping ? -0.02 : -0.012));
  if (street.away > 4) return;
  if (old) {
    // The narrow roof over the ground floor, along each straight piece. On a hill it steps down with the doors.
    const { foot } = front;
    if (tall > 4.4 && dice(id, 0, Throw.Cell) < 0.8) {
      const steps: { at: number; to: number; level: number }[] = [];
      for (const bay of bays) {
        const [last, level] = [steps.at(-1), levelOf(front, bay)];
        if (level === undefined) continue;
        if (last && last.to > bay.at - 0.01 && Math.abs(last.level - level) < 0.06) last.to = bay.at + bay.wide;
        else steps.push({ at: bay.at, to: bay.at + bay.wide, level });
      }
      for (const { at, to, level } of steps)
        for (let i = 0; i < foot.length; i += 6) {
          const [a, b] = [Math.max(at, foot[i + 4]), Math.min(to, foot[i + 5])];
          if (b - a > 1.5) fix(front, (a + b) / 2, 0.02, () => things.eaves(m, b - a + 0.1, 3.5, 0.95), { level, over: [0.95, 3.3, 3.9] });
        }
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
    // A long one with the word of a shop, or a picture, lying or upright.
    const [look, which] = [own(), own()];
    const picture = look < 0.3 ? undefined : pick(look < 0.65 ? LYING : UPRIGHT, which);
    const shape = picture ? shapeOf(picture) : things.LONG;
    const wide = Math.min(shape > 1 ? 4.6 : 8, (to - from) * 0.55, (tall - 6.4) / shape);
    const s = [0.5, 0.35, 0.65, 0.75].map((share) => from + (to - from) * share).find((at) => free(at - wide / 2 - 0.3, at + wide / 2 + 0.3));
    if (s && wide > 1.8 && clear(front, s, 5, 6 + wide * shape, wide) > (picture ? 1.3 : 0.6)) {
      taken.push([s - wide / 2 - 0.3, s + wide / 2 + 0.3]);
      fix(front, s, 0, () => (picture ? things.pictureBoard(m, 5 + stands, wide, picture) : things.wallBoard(m, 5 + stands, wide, Math.floor(which * 24))), { over: [1.2, 5, 6.5 + wide * shape] });
    }
  }
  // A cloth over the shops: mostly news of a sale.
  if (shopping && tall > 7 && to - from > 7 && wooden < 0.3 * busy && clear(front, middle, 3.9, 4.7, 4) > 0.3) {
    const wide = Math.min(4.8, (to - from) * 0.6);
    fix(front, middle, 0, () => more.cloth(m, pick(NEWS, (wooden * 41) % 1), 4.28, wide, -0.2));
    taken.push([middle - wide / 2 - 0.3, middle + wide / 2 + 0.3]);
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
    const boards = Math.min(3 + Math.floor(choice * 5), Math.floor(high / things.STORY));
    const wide = Math.min(high / 3.4, reach);
    if (stacked < 0.35 && reach > 1.5 && boards > 2) fix(front, s, 0, () => things.signStack(m, z, boards, Math.floor(choice * 24)), { over: [1.7, z, z + high] });
    else fix(front, s, 0, () => things.hangingSign(m, z, wide, Math.min(high, wide * 4.2), sign), { over: [wide + 0.25, z, z + high] });
    taken.push([s - 1.5, s + 1.5]);
    last = s;
  }
}
