import type { Stroller } from "./crowd";
import type { Person } from "./people";
import { clearIn, walkTime } from "./signals";
import type { Body, Car, Watcher } from "./traffic";
import { type Block, PER_STEP, type Walk, type Walkways } from "./walkways";

/** One walk after the other, in the direction it is taken. */
interface Step {
  /** Its number, or -1 when the walk is no longer known. */
  walk: number;
  forward: boolean;
  next?: Step;
}
interface Walker extends Stroller {
  /** Metres per second when nothing is in the way. */
  pace: number;
  step: Step;
  /** Metres since the start of the walk, in the direction they go. */
  s: number;
  /** Metres to their left of the middle of the walk where they want to be, and where they like to be: -1 to 1. */
  aim: number;
  habit: number;
  /** The way they are heading, in radians to the left of east. */
  goal: number;
  /** Who they are with, the side of that person they walk on, and seconds that they walk behind instead. */
  with?: Walker;
  beside: number;
  behind: number;
  /** Those who are with them. */
  friends: Walker[];
  /** Seconds they will stand, and seconds until they do. */
  pause: number;
  soon: number;
  /** Seconds that they have not got ahead although they want to, and metres per second that they do. */
  stuck: number;
  went: number;
  /** Seconds for which they are looked after at every step, since they came too close to a wall. */
  tight: number;
  leaves: boolean;
  /** Metres that they walk to the left of the middle of their walk, and how far to either side there is room for them. */
  side: number;
  free: [low: number, high: number];
  own: number;
  /** Seconds that they have for the player who greeted them, and whether they were greeted before. */
  greets: number;
  met: boolean;
  /** They wave, where others bow. */
  waves: boolean;
  vx: number;
  vy: number;
}

/** Metres between the middles of two people who pass each other, and of two friends. */
const ROOM = 0.62;
const CLOSE = 0.56;
/** Metres to both sides of a spot where others count as being there. */
const AROUND = 12;
/** Metres from the kerb where one waits. */
const WAIT = 0.6;
const TURN = 2 * Math.PI;
/** Seconds that somebody stops for a greeting. */
const GREETS = 2.9;
const NOWHERE: Walkways = { walks: [], knots: [], blocks: [] };

/** The road that a walk leads over, as metres from where one comes from to both of its kerbs. */
function roadOn({ over, length }: Walk, forward: boolean): [from: number, to: number] {
  if (!over) return [Infinity, Infinity];
  return forward ? [over.from, over.to] : [length - over.to, length - over.from];
}
/** Metres to where one waits before a road, `side` metres off the middle of the walk. At a corner, the kerb is further back on both sides. */
const lineOf = (walk: Walk, forward: boolean, side: number) => Math.max(0, roadOn(walk, forward)[0] - WAIT - Math.abs(side) * (walk.over?.corner ?? 0));

/** Metres that people may leave the middle of a walk here. Before a crossing at a corner there is less than on the road. */
function roomAt(walk: Walk, forward: boolean, s: number): number {
  if (!walk.over?.corner) return walk.room;
  const [from, to] = roadOn(walk, forward);
  return clamp(0.6 + 0.5 * Math.min(s - from + 0.6, to - s + 0.6), 0.6, walk.room);
}

/** Metres to a side of the squares in which people and things are looked up. */
const CELL = 5;
const cellOf = (x: number, y: number) => Math.floor(x / CELL) * 65536 + Math.floor(y / CELL);

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/** How full the ways are so many metres from the player, when people are about as far as `reach`. */
const fullness = (away: number, reach: number) => clamp((reach - away) / (reach * 0.55), 0, 1);
const turned = (angle: number) => ((((angle + Math.PI) % TURN) + TURN) % TURN) - Math.PI;

/** A spot of a walk, and the way it runs there: x, y, z, and east and north of that way. */
type Spot = [x: number, y: number, z: number, ux: number, uy: number];
function spotOn({ line, length }: Walk, forward: boolean, s: number): Spot {
  const at = forward ? s : length - s;
  let i = PER_STEP;
  while (i < line.length - PER_STEP && line[i + 3] < at) i += PER_STEP;
  const j = i - PER_STEP;
  const t = clamp((at - line[j + 3]) / (line[i + 3] - line[j + 3] || 1), 0, 1);
  const mix = (k: number) => line[j + k] + (line[i + k] - line[j + k]) * t;
  const [dx, dy] = [mix(4), mix(5)];
  const long = (Math.hypot(dx, dy) || 1) * (forward ? 1 : -1);
  return [mix(0), mix(1), mix(2), dx / long, dy / long];
}

/**
 * Looks how houses narrow a walk at some spot of it: from how many metres to how many to its left one
 * can pass, seen from its start. Undefined when that is not known yet, and the first number is the
 * larger one when a house stands there.
 */
export type Gap = (spot: Spot, walk: Walk) => [low: number, high: number] | undefined;

/** Metres east and north that somebody at a spot has to step aside so as not to touch a wall, or nothing. */
export type Aside = (x: number, y: number, z: number) => [number, number] | undefined;
/** How many times a second everybody is looked after in this way. */
const LOOKED = 7;

/** What things on the pavement leave of such a gap. */
function past([low, high]: [low: number, high: number], [x, y, , ux, uy]: Spot, blocks: Block[]): [low: number, high: number] {
  for (const { at, turn, long, wide, pass } of blocks) {
    const [dx, dy] = [x - at[0], y - at[1]];
    if (Math.abs(dx) + Math.abs(dy) > long + 12) continue;
    // From where to where it takes the line across the way.
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    let [from, to] = [-Infinity, Infinity];
    for (const [spot, left, size] of [[dx * c + dy * s, ux * s - uy * c, long], [dy * c - dx * s, ux * c + uy * s, wide]]) {
      const half = size / 2 + 0.34;
      if (Math.abs(left) < 1e-6) {
        if (Math.abs(spot) > half) from = Infinity;
        continue;
      }
      const [a, b] = [(-half - spot) / left, (half - spot) / left];
      [from, to] = [Math.max(from, Math.min(a, b)), Math.min(to, Math.max(a, b))];
    }
    if (from >= to || from >= high || to <= low) continue;
    // Everybody passes it on the same side, unless there is no room.
    const [right, left] = [from - low > 0.45, high - to > 0.45];
    const same = pass * (ux * c + uy * s);
    if (left && ((Math.abs(same) > 0.35 ? same > 0 : from + to < 0) || !right)) low = to;
    else if (right) high = from;
    else return [1, -1];
  }
  return [low, high];
}

/** People who walk along the streets, step aside for each other, wait at crossings and stop for a chat. */
export class Strollers {
  readonly people: Walker[];
  /** How many times as many people as usual walk on paths, where these lead to a sight. */
  visitors = 1;
  private ways: Walkways = NOWHERE;
  /** How many people fit onto each way, and onto all of them, as far as `reach` metres from the player. */
  private weights: number[] = [];
  private room = 0;
  private reach = 0;
  /** How many there can be, as a share of those who fit. */
  private packed = 1;
  private measured: [x: number, y: number, busy: number] = [Infinity, 0, 0];
  /** Things that stand on the pavement, as x, y and radius, by the square they are in. */
  private readonly solids = new Map<number, number[]>();
  /** The same for each part of the city that told of them. */
  private readonly told = new Map<string, ArrayLike<number>>();
  /** Everybody who is there, by the square they are in. */
  private readonly cells = new Map<number, Walker[]>();
  /** What the houses leave of each walk, for every metre of it. */
  private gaps = new WeakMap<Walk, Float32Array>();
  private time = 0;
  private turn = 0;
  private looked = 0;

  constructor(
    people: Person[],
    private readonly gap: Gap = () => undefined,
    private readonly aside: Aside = () => undefined,
    private readonly random: () => number = Math.random,
  ) {
    const r = this.random;
    this.people = people.map(({ pace, folk }) => ({ pace, waves: folk === "child" || folk === "tourist", out: true, x: 0, y: 0, z: 0, heading: 0, speed: 0, doing: "walk", look: 0, nod: 0, bow: 0, wave: 0, greets: 0, met: false, share: 0, step: { walk: 0, forward: true }, s: 0, aim: 0, habit: clamp(0.15 + (r() * 2 - 1) * 1.1, -1, 1), goal: r() * TURN, beside: 0, behind: 0, friends: [], pause: 0, soon: 20 + r() * 160, stuck: 0, went: 1, tight: 0, leaves: false, side: 0, free: [-9, 9], own: r(), vx: 0, vy: 0 }));
    // Many are with somebody. Children never go alone.
    const free = new Set(people.keys());
    const take = (i: number, fits: (p: Person) => boolean) => [...free].find((j) => j !== i && fits(people[j]));
    const pair = (i: number, j: number | undefined, side: number) => {
      if (j === undefined) return;
      free.delete(j);
      Object.assign(this.people[j], { with: this.people[i], beside: side });
      this.people[i].friends.push(this.people[j]);
    };
    for (const [i, { folk }] of people.entries()) {
      if (!free.has(i) || folk === "child") continue;
      free.delete(i);
      const side = r() < 0.5 ? 1 : -1;
      const child = folk === "casual" && r() < 0.5 ? take(i, (p) => p.folk === "child") : undefined;
      if (child !== undefined) pair(i, child, side);
      else if (r() < { office: 0.2, casual: 0.42, student: 0.72, old: 0.35, child: 0, kimono: 0.7, tourist: 0.66, worker: 0.25 }[folk]) {
        pair(i, take(i, (p) => p.folk === folk), side);
        if ((folk === "student" || folk === "tourist") && r() < 0.35) pair(i, take(i, (p) => p.folk === folk), -side);
      }
    }
  }

  /** New ways around the player. Everybody stays on theirs as long as it is still known. `built` says that no houses were missing before. */
  learn(ways: Walkways, built = false): void {
    const old = this.ways;
    this.ways = ways;
    this.measured[0] = Infinity;
    const same = new Map(ways.walks.map((walk, i) => [nameOf(walk), i]));
    // Then it is clear what they leave of a walk that is still there.
    for (const was of built ? old.walks : []) {
      const [gaps, now] = [this.gaps.get(was), ways.walks[same.get(nameOf(was)) ?? -1]];
      if (gaps && now?.room === was.room && now.line.length === was.line.length && was.line.every((v, i) => v === now.line[i])) this.gaps.set(now, gaps);
    }
    for (const one of this.people) {
      if (one.out || one.with) continue;
      const was = old.walks[one.step.walk];
      const now = was && same.get(nameOf(was));
      if (now === undefined) one.leaves = true;
      one.step = { walk: now ?? -1, forward: one.step.forward };
    }
  }

  /** Says what stands on the pavements of one part of the city, as x, y and radius. That takes the place of what was said before. */
  avoid(name: string, solids: ArrayLike<number>): void {
    const again = this.told.has(name);
    this.told.set(name, solids);
    if (!again) return this.add(solids);
    this.solids.clear();
    for (const all of this.told.values()) this.add(all);
  }
  private add(solids: ArrayLike<number>): void {
    for (let i = 0; i < solids.length; i += 3) {
      const key = cellOf(solids[i], solids[i + 1]);
      const list = this.solids.get(key);
      if (list) list.push(solids[i], solids[i + 1], solids[i + 2]);
      else this.solids.set(key, [solids[i], solids[i + 1], solids[i + 2]]);
    }
  }

  /** Looks anew where the houses leave room, since there are more of them now. */
  measureAgain(): void {
    this.gaps = new WeakMap();
  }

  clear(): void {
    for (const one of this.people) one.out = true;
    this.ways = NOWHERE;
    this.solids.clear();
    this.told.clear();
  }

  /** From where to where one can stand at one spot of a walk, seen in the direction one goes. Undefined where that is not known, or behind its end. */
  private gapAt(walk: Walk, forward: boolean, s: number): [low: number, high: number] | undefined {
    if (s > walk.length) return;
    const { blocks } = this.ways;
    const last = Math.floor(walk.length);
    let list = this.gaps.get(walk);
    if (!list) this.gaps.set(walk, (list = new Float32Array(2 * last + 2).fill(NaN)));
    const at = clamp(Math.round(forward ? s : walk.length - s), 0, last);
    let [from, to] = [list[2 * at], list[2 * at + 1]];
    if (Number.isNaN(from)) {
      const spot = spotOn(walk, true, at);
      // No house stands on the road that a walk leads over.
      const onRoad = !!walk.over && at > walk.over.from - 1 && at < walk.over.to + 1;
      const known = onRoad ? undefined : this.gap(spot, walk);
      if (!known && !blocks.length) return;
      const most = walk.room + (onRoad ? 3 : 1);
      [from, to] = known && known[0] > known[1] ? known : past(known ?? [-most, most], spot, blocks);
      if (known || onRoad) list.set([from, to], 2 * at);
    }
    return forward ? [from, to] : [-to, -from];
  }

  /**
   * How far one can step aside within the next steps, to the right and to the left. Where a house stands on
   * the pavement, that is on one side only, or nowhere: then the first number is the larger one.
   */
  private limits(walk: Walk, forward: boolean, s: number, next?: Step): [low: number, high: number] {
    let [low, high] = [-Infinity, Infinity];
    const { blocks, walks } = this.ways;
    if (walk.over && !walk.much && !blocks.length) return [low, high];
    let then = next && walks[next.walk];
    if (next && then) {
      // To the side is not the same any more behind a sharp bend.
      const [[, , , ux, uy], [, , , vx, vy]] = [spotOn(walk, forward, walk.length), spotOn(then, next.forward, 0)];
      if (ux * vx + uy * vy < 0.3) then = undefined;
    }
    let last: [low: number, high: number] | undefined;
    for (let ahead = 0; ahead < 5; ahead++) {
      const beyond = s + ahead - walk.length;
      if (beyond > 0 && !then) break;
      const found = beyond > 0 ? this.gapAt(then!, next!.forward, beyond) : this.gapAt(walk, forward, s + ahead);
      if (!found) break;
      const [a, b] = found;
      // Nor does one get on where the gap is somewhere else after one step.
      if (a > b || (last && Math.max(last[0], a) > Math.min(last[1], b))) {
        if (beyond > 0) break;
        return [1, -1];
      }
      last = found;
      // What comes next must not lead away from where one can stand now.
      if (Math.max(low, a) > Math.min(high, b)) break;
      [low, high] = [Math.max(low, a), Math.min(high, b)];
    }
    return [low, high];
  }

  private readonly busyOn = ({ much, lane, over }: Walk) => (lane < 0 && !over ? much * this.visitors : much);

  /** Looks how many people fit onto the ways near the player. When there are not enough for all of them, they stay closer. */
  private measure({ x, y, reach: most }: Pick<Watcher, "x" | "y" | "reach">, busy: number): void {
    if (Math.hypot(this.measured[0] - x, this.measured[1] - y) < 8 && Math.abs(this.measured[2] - busy) < 0.1) return;
    this.measured = [x, y, busy];
    for (let reach = most; ; reach *= 0.88) {
      this.weights = this.ways.walks.map((walk) => {
        const { line, length } = walk;
        const much = this.busyOn(walk);
        if (much <= 0) return 0;
        let near = 0;
        for (let i = 0; i < line.length; i += PER_STEP) near += fullness(Math.hypot(line[i] - x, line[i + 1] - y), reach);
        return ((much * length) / 10) * (near / (line.length / PER_STEP));
      });
      this.room = this.weights.reduce((a, b) => a + b, 0);
      this.reach = reach;
      if (this.room * busy < this.people.length * 1.15 || reach < most * 0.62) return;
    }
  }

  /** How many people there should be. Keeps what share that is of those who fit. */
  private wanted(busy: number): number {
    const many = Math.min(this.people.length, Math.round(this.room * busy));
    this.packed = Math.max(many, 1) / Math.max(this.room, 1);
    return many;
  }

  /** One step. `busy` is how many people are about, where 1 is much. */
  update(dt: number, time: number, busy: number, watcher: Watcher, player: Body, cars: Car[]): void {
    const { people } = this;
    if (!this.ways.walks.length) return;
    this.time = time;
    this.measure(watcher, busy);
    const { reach } = this;
    // Far away they are so small that nobody sees them come and go.
    const seen: Watcher["seen"] = (x, y) => Math.hypot(x - watcher.x, y - watcher.y) < Math.max(55, reach * 0.85) && watcher.seen(x, y);
    const wanted = this.wanted(busy);
    let there = people.reduce((sum, { out }) => sum + (out ? 0 : 1), 0);
    let tried = 0;
    for (const one of people) {
      if (one.with) {
        one.out = one.with.out;
        one.share = one.with.share;
        continue;
      }
      one.share = clamp(one.share + (one.leaves ? -dt : dt) * 1.6, 0, 1);
      if (one.leaves && one.share <= 0) [one.out, one.leaves] = [true, false];
      if (!one.out && !one.leaves) {
        const far = Math.hypot(one.x - watcher.x, one.y - watcher.y);
        const needless = there > wanted + 2 || one.stuck > 12;
        if (far > reach * 1.25) one.leaves = true;
        else if ((needless || far > reach * 0.8) && tried < 3) {
          tried++;
          // Those far ahead may stay, since the player comes to them.
          one.leaves = !(needless ? seen : watcher.seen)(one.x, one.y);
        }
      } else if (one.out && there < wanted && tried < 12) {
        tried++;
        if (this.enter(one, { ...watcher, reach, seen })) there += 1 + one.friends.length;
      }
    }
    this.sort();
    // Far away every other step is enough.
    this.turn = 1 - this.turn;
    const step = (one: Walker): number => (Math.abs(one.x - watcher.x) + Math.abs(one.y - watcher.y) < 45 ? dt : one.own * 1000 % 2 < 1 === !!this.turn ? 2 * dt : 0);
    for (const one of people) {
      if (one.out || one.with) continue;
      const now = step(one);
      if (!now) continue;
      if (one.greets > 0 || one.friends.some(({ greets }) => greets > 0)) for (const each of [one, ...one.friends]) this.answer(each, now, player);
      else if (one.step.walk >= 0) {
        this.walk(one, now, player, cars);
        for (const friend of one.friends) this.follow(friend, one, now, player, cars);
      } else for (const each of [one, ...one.friends]) this.go(each, now, each.heading, each.speed, player); // They are gone in a moment.
    }
    this.dodge(dt, cars);
    this.part(dt, player);
    this.slipPast(dt);
    // Around the corner of a house, the shortest way may lead through it.
    const many = Math.ceil(people.length * Math.min(1, dt * LOOKED));
    for (const [i, one] of people.entries()) {
      const due = (i - this.looked + people.length) % people.length < many;
      one.tight -= dt;
      if (one.out || (!due && one.tight < 0) || Math.abs(one.x - watcher.x) + Math.abs(one.y - watcher.y) > 60) continue;
      const move = this.aside(one.x, one.y, one.z);
      if (move) [one.x, one.y, one.tight] = [one.x + move[0], one.y + move[1], 0.6];
    }
    this.looked = (this.looked + many) % people.length;
  }

  /** Who the player has right in front of them and could greet: their number, or -1. `heading` is in radians to the right of north. */
  facing({ x, y }: Body, heading: number): number {
    const { walks } = this.ways;
    let [best, least] = [-1, 0.26];
    for (const [i, one] of this.people.entries()) {
      const [dx, dy] = [one.x - x, one.y - y];
      const far = Math.hypot(dx, dy);
      if (one.out || one.share < 1 || far > 2.7 || far < 0.5 || one.greets > 0) continue;
      const aside = Math.abs(turned(Math.PI / 2 - heading - Math.atan2(dy, dx)));
      // Nobody stops on the road, or for somebody behind their back.
      const { step, s } = one.with ?? one;
      const walk = walks[step.walk];
      if (aside > least || !walk || Math.cos(Math.atan2(-dy, -dx) - one.heading) < -0.35) continue;
      const [from, to] = roadOn(walk, step.forward);
      if (s < from - 0.3 || s > to + 0.3) [best, least] = [i, aside];
    }
    return best;
  }
  /** Whether somebody is with them to talk to. */
  inCompany(i: number): boolean {
    const { with: pal, friends, doing } = this.people[i];
    return (!!pal || friends.length > 0) && doing !== "phone";
  }
  /** They stop for a moment and answer. Returns whether they were greeted before. */
  greet(i: number): boolean {
    const one = this.people[i];
    const { met } = one;
    Object.assign(one, { greets: GREETS, met: true });
    return met;
  }
  /** Somebody who was greeted turns to the player, bows or waves, and goes on. Whoever is with them waits. */
  private answer(one: Walker, dt: number, player: Body): void {
    const [dx, dy] = [player.x - one.x, player.y - one.y];
    const own = one.greets > 0;
    one.doing = "wait";
    this.go(one, dt, own ? Math.atan2(dy, dx) : one.heading, 0, player);
    one.look = clamp(turned(Math.atan2(dy, dx) - one.heading), -1.1, 1.1);
    one.greets = Math.max(0, one.greets - dt);
    const t = GREETS - one.greets;
    // First they look up, then they greet.
    const now = own && t > 0.5 && t < (one.waves ? 2.3 : 1.25) ? 1 : 0;
    [one.bow, one.wave] = one.waves ? [0, now] : [now, 0];
  }

  /** Nobody walks through a pole or a bicycle. They slip past it, or make room for it where they stand. */
  private slipPast(dt: number): void {
    for (const one of this.people) {
      if (one.out) continue;
      for (let i = -1; i < 2; i++)
        for (let j = -1; j < 2; j++) {
          const list = this.solids.get(cellOf(one.x + i * CELL, one.y + j * CELL));
          if (list)
            for (let k = 0; k < list.length; k += 3) {
              const [dx, dy, need] = [one.x - list[k], one.y - list[k + 1], list[k + 2] + 0.2];
              if (Math.abs(dx) > need || Math.abs(dy) > need) continue;
              const far = Math.hypot(dx, dy);
              if (far > need) continue;
              const [ux, uy] = far > 0.02 ? [dx / far, dy / far] : [-Math.sin(one.heading), Math.cos(one.heading)];
              const step = Math.min(1.8, (need - far) * 12) * dt;
              const [hx, hy] = [Math.cos(one.heading), Math.sin(one.heading)];
              // To the side on which they pass it anyway.
              const slip = one.speed > 0.1 && hx * ux + hy * uy < -0.2 ? step * 1.2 * (hy * ux - hx * uy < 0 ? -1 : 1) : 0;
              one.x += ux * step - uy * slip;
              one.y += uy * step + ux * slip;
            }
        }
    }
  }

  /** Everybody whom cars have to look out for. */
  get onRoad(): Body[] {
    const { walks } = this.ways;
    return this.people.filter((one) => {
      if (one.out) return false;
      const { step, s } = one.with ?? one;
      const walk = walks[step.walk];
      if (!walk) return false;
      const [from, to] = roadOn(walk, step.forward);
      return walk.shared || (s > from - 0.1 && s < to + 0.1);
    });
  }

  private sort(): void {
    const { cells } = this;
    cells.clear();
    for (const one of this.people) {
      if (one.out) continue;
      const key = cellOf(one.x, one.y);
      const cell = cells.get(key);
      if (cell) cell.push(one);
      else cells.set(key, [one]);
    }
  }

  /** Everybody in the squares around a spot. */
  private *close(x: number, y: number): Generator<Walker> {
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++) {
        const cell = this.cells.get(cellOf(x + i * CELL, y + j * CELL));
        if (cell) yield* cell;
      }
  }

  /** Whoever is about to touch a car makes room for it, such as one that turns close by a corner. */
  private dodge(dt: number, cars: Car[]): void {
    for (const { out, x, y, heading, size } of cars) {
      if (out) continue;
      const [c, s, long, wide] = [Math.cos(heading), Math.sin(heading), size.length / 2 + 0.3, size.width / 2 + 0.3];
      for (const one of this.people) {
        const [dx, dy] = [one.x - x, one.y - y];
        if (one.out || Math.abs(dx) > long || Math.abs(dy) > long) continue;
        const [u, v] = [dx * c + dy * s, dy * c - dx * s];
        const [ahead, aside] = [long - Math.abs(u), wide - Math.abs(v)];
        if (ahead < 0 || aside < 0) continue;
        const step = Math.min(2, Math.min(ahead, aside) * 9) * dt;
        const [p, q] = ahead < aside ? [Math.sign(u) * step, 0] : [0, (Math.sign(v) || 1) * step];
        one.x += p * c - q * s;
        one.y += p * s + q * c;
      }
    }
  }

  /** Shoulders do not go through each other, whatever everybody has in mind. */
  private part(dt: number, player: Body): void {
    for (const a of this.people) {
      if (a.out) continue;
      // They make room for the player, who would else look into their face from a hand's width away.
      const [px, py] = [a.x - player.x, a.y - player.y];
      const close = Math.hypot(px, py);
      if (close < 1.05) {
        const step = Math.min(1.6, (1.05 - close) * (close < 0.62 ? 9 : 4)) * dt;
        const [ux, uy] = close < 0.03 ? [-Math.sin(a.heading), Math.cos(a.heading)] : [px / close, py / close];
        a.x += ux * step;
        a.y += uy * step;
      }
      for (const b of this.close(a.x, a.y)) {
        // Every two only once.
        if (b.own >= a.own) continue;
        let [dx, dy] = [a.x - b.x, a.y - b.y];
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) continue;
        let far = Math.hypot(dx, dy);
        // In a crowd that does not move, they squeeze through.
        const room = Math.max(a.stuck, b.stuck) > 2.5 ? 0.36 : 0.5;
        if (far > room) continue;
        if (far < 0.03) [dx, dy, far] = [-Math.sin(a.heading), Math.cos(a.heading), 1];
        const push = (Math.min(1.6, (room - Math.min(far, room)) * 9) * dt) / 2;
        // Two who come towards each other slip past, each to their own left.
        const [ax, ay, bx, by] = [Math.cos(a.heading), Math.sin(a.heading), Math.cos(b.heading), Math.sin(b.heading)];
        const meets = Math.max(0, -(ax * bx + ay * by)) * Math.max(0, (bx * dx + by * dy - ax * dx - ay * dy) / far / 2);
        const [u, v] = [(dx / far) * push, (dy / far) * push];
        const slip = push * 1.4 * meets;
        a.x += u - ay * slip;
        a.y += v + ax * slip;
        b.x -= u + by * slip;
        b.y -= v - bx * slip;
      }
    }
  }

  /** Fills the streets at once, before anyone looks. */
  fill(busy: number, watcher: Pick<Watcher, "x" | "y" | "reach">): void {
    this.measure(watcher, busy);
    const [{ x, y }, { reach }] = [watcher, this];
    const wanted = this.wanted(busy);
    let there = 0;
    for (const one of this.people) one.out = true;
    for (const one of this.people)
      for (let n = 0; n < 8 && one.out && !one.with && there < wanted; n++) if (this.enter(one, { x, y, reach, seen: (u, v) => Math.hypot(u - x, v - y) < 2.5, ahead: () => false })) there += 1 + one.friends.length;
    for (const one of this.people) one.share = one.out ? 0 : 1;
  }

  private enter(one: Walker, { x, y, reach, seen, ahead }: Watcher): boolean {
    const { random: r, people } = this;
    let pick = r() * this.room;
    const i = this.weights.findIndex((w) => (pick -= w) < 0);
    if (i < 0) return false;
    const walk = this.ways.walks[i];
    const [forward, s] = [r() < 0.5, r() * walk.length];
    const [low, high] = this.limits(walk, forward, s);
    if (low > high) return false;
    const off = clamp(one.habit * walk.room, low, high);
    const [from, to] = roadOn(walk, forward);
    if (s > from - 1 && s < to + 1) return false;
    const [px, py, pz, ux, uy] = spotOn(walk, forward, s);
    const [ax, ay] = [px - uy * off, py + ux * off];
    const away = Math.hypot(ax - x, ay - y);
    if (away > reach * 1.05 || people.some((o) => !o.out && Math.hypot(o.x - ax, o.y - ay) < 1.3)) return false;
    // The street that one looks along is as full far away as close by, since that is where one is going.
    if (this.fullAt(i, forward ? s : walk.length - s) >= (ahead(ax, ay) ? 1 : fullness(away, reach)) || seen(ax, ay)) return false;
    const heading = Math.atan2(uy, ux);
    // Most go on in the direction they are going now.
    const goal = heading + (r() + r() - 1) * 1.6;
    Object.assign(one, { out: false, leaves: false, share: 0, x: ax, y: ay, z: pz, heading, goal, step: { walk: i, forward }, s, aim: off, speed: one.pace * 0.8, pause: 0, soon: 15 + r() * 170, stuck: 0, doing: "walk", greets: 0, met: false });
    for (const friend of one.friends) Object.assign(friend, { x: ax - uy * friend.beside * CLOSE, y: ay + ux * friend.beside * CLOSE, z: pz, heading, speed: one.speed, doing: "walk", stuck: 0, behind: 0, greets: 0, met: false });
    // Some stand already.
    if (r() < 0.14) this.rest(one);
    return true;
  }

  /** How many people are around a spot of a walk, as a share of those who belong there. */
  private fullAt(walk: number, at: number): number {
    const own = this.ways.walks[walk];
    let near = 0;
    for (const { out, step, s, friends, with: other } of this.people) if (!out && !other && step.walk === walk && Math.abs((step.forward ? s : own.length - s) - at) < AROUND) near += 1 + friends.length;
    const long = Math.min(own.length, at + AROUND) - Math.max(0, at - AROUND);
    return (near * 10) / (long * this.busyOn(own) * this.packed);
  }

  private rest(one: Walker): void {
    one.pause = 14 + this.random() * 40;
    one.soon = one.pause + 40 + this.random() * 200;
  }

  /** The next walk, mostly in the direction somebody wants to go. */
  private choose(one: Walker, { walk, forward }: Step): Step {
    const { walks, knots } = this.ways;
    const own = walks[walk];
    const at = own.knots[forward ? 1 : 0];
    const options = knots[at].walks.flatMap((i): [Step, number][] => {
      const next = walks[i];
      // A walk may start and end at the same corner.
      const ahead = next.knots[0] === at;
      if (i === walk) return [[{ walk, forward: !forward }, 1e-4]];
      const [, , , ux, uy] = spotOn(next, ahead, Math.min(2, next.length / 2));
      let weight = next.over && !next.much ? (next.over.signal ? (walkTime(next.over.signal, this.time) > 6 ? 0.8 : 0.25) : 0.45) : 0.12 + Math.sqrt(this.busyOn(next));
      weight *= Math.exp(1.9 * Math.cos(Math.atan2(uy, ux) - one.goal));
      // A house stands there, or where it leads to.
      const end = next.over && this.gap(spotOn(next, ahead, next.length), next);
      const [low, high] = end && end[0] > end[1] ? end : this.limits(next, ahead, 0);
      if (low > high) weight = 1e-5;
      return [[{ walk: i, forward: ahead }, weight]];
    });
    let pick = this.random() * options.reduce((sum, [, w]) => sum + w, 0);
    const [step] = options.find(([, w]) => (pick -= w) < 0) ?? options[0];
    if (step.walk === walk) one.goal += Math.PI;
    return step;
  }

  /** Whether one can cross a road now. */
  private mayCross(walk: Walk, pace: number, cars: Car[]): boolean {
    const { from, to, signal } = walk.over!;
    const need = (to - from) / pace;
    if (signal && !(walkTime(signal, this.time) > 0 && need / 1.15 < clearIn(signal, this.time))) return false;
    // With green light, cars give way, except for those that are too close to stop.
    const [least, soon] = signal ? [2, 1.5] : [0.7, need + 0.8];
    const [[ax, ay], [bx, by]] = [spotOn(walk, true, from), spotOn(walk, true, to)];
    const [dx, dy] = [bx - ax, by - ay];
    return !cars.some(({ out, x, y, speed, heading, size }) => {
      if (out || speed < least) return false;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const [ex, ey] = [ax + dx * t - x, ay + dy * t - y];
      const far = Math.hypot(ex, ey) - size.length / 2;
      return far < 40 && ex * Math.cos(heading) + ey * Math.sin(heading) > 0 && far < speed * soon + 1;
    });
  }

  private walk(one: Walker, dt: number, player: Body, cars: Car[]): void {
    const { walks, blocks } = this.ways;
    let way = walks[one.step.walk];
    // Where they are on their way.
    let [px, py, , ux, uy] = spotOn(way, one.step.forward, one.s);
    let went = clamp((one.x - px) * ux + (one.y - py) * uy, -0.4, 0.4);
    if (went < -0.05) {
      // On the inside of a sharp bend, one can be past it and still behind where it begins.
      const [qx, qy, , vx, vy] = spotOn(way, one.step.forward, one.s + 1);
      const more = 1 + (one.x - qx) * vx + (one.y - qy) * vy;
      if (more > 0.2) went = Math.min(more, 0.4);
    }
    one.s = clamp(one.s + went, 0, way.length);
    one.went += (went / Math.max(dt, 0.004) - one.went) * Math.min(1, dt * 2.5);
    const left = way.length - one.s;
    let held = false;
    if (left < 0.8 + Math.abs(one.aim)) {
      const next = (one.step.next ??= this.choose(one, one.step));
      const then = walks[next.walk];
      const [nx, ny, , vx, vy] = spotOn(then, next.forward, 0);
      const along = (one.x - nx) * vx + (one.y - ny) * vy;
      // Around a corner, one is on the next walk before the end of this one is reached.
      if (left < 0.12 || (along > 0.1 && ux * vx + uy * vy < 0.95)) {
        // Who would stand on the road right away stays here until they can cross.
        held = !!then.over && along > lineOf(then, next.forward, (one.y - ny) * vx - (one.x - nx) * vy) + 0.05 && !this.mayCross(then, one.pace, cars);
        if (!held) {
          one.step = next;
          way = then;
          one.s = clamp(along, 0, way.length * 0.5);
        }
      }
    }
    const { forward } = one.step;
    let z: number;
    [px, py, z, ux, uy] = spotOn(way, forward, one.s);
    one.z += (z - one.z) * Math.min(1, dt * 14);
    const side = (one.y - py) * ux - (one.x - px) * uy;
    const room = roomAt(way, forward, one.s);
    /** Where the houses are, seen in the direction they go. */
    const wall = way.wall * (forward ? 1 : -1);

    // ---- What they want
    let wish = one.pace;
    // Two who walk side by side share the room.
    const [pal] = one.friends.filter(({ behind }) => !behind);
    let want = one.habit * room;
    if (pal) want = clamp(want, -room, room - 0.28 * Math.sign(pal.beside)) - 0.28 * pal.beside;
    let faces: number | undefined;
    one.soon -= dt;
    one.pause = Math.max(0, one.pause - dt);
    if (one.soon < 0 && wall && !way.over && way.much > 0.15 && one.s > 3 && one.s < way.length - 4) this.rest(one);
    // Whoever comes to the end of a walk looks at what stands on the next one.
    if (way.length - one.s < 4.5) one.step.next ??= this.choose(one, one.step);
    let [low, high] = this.limits(way, forward, one.s, one.step.next);
    if (low > high) {
      // A house stands on the pavement ahead. They go back, and whoever is in there already is gone soon.
      const [from, to] = this.limits(way, !forward, way.length - one.s);
      if (from > to) one.leaves = true;
      else Object.assign(one, { step: { walk: one.step.walk, forward: !forward }, s: way.length - one.s, goal: one.goal + Math.PI });
      return;
    }
    [one.side, one.free] = [side, [low, high]];
    if (pal && high - low > CLOSE + 0.1) [low, high] = pal.beside > 0 ? [low, high - CLOSE] : [low + CLOSE, high];
    if (one.pause > 0 && wall && !way.shared) {
      // Aside, with the back to the wall.
      want = clamp(wall * (room + 0.45), low, high);
      const there = Math.abs(side - want) < 0.16;
      wish = there ? 0 : 0.55;
      if (there) faces = Math.atan2(ux * -wall, -uy * -wall) + (one.own - 0.5) * 1.1;
      one.doing = there ? (pal ? "talk" : "phone") : "walk";
    } else {
      one.pause = 0;
      one.doing = "walk";
    }
    if (way.shared) for (const { out, x, y } of cars) if (!out && Math.hypot(x - one.x, y - one.y) < 13) want = wall * (room + 0.28);
    const { over } = way;
    if (held) {
      wish = 0;
      one.doing = one.own < 0.3 && !pal ? "phone" : "wait";
    } else if (over) {
      const [to, end] = [lineOf(way, forward, side) - one.s, roadOn(way, forward)[1] - one.s];
      if (to > -0.3 && !this.mayCross(way, one.pace, cars)) {
        wish = Math.min(wish, to < 0.06 ? 0 : Math.sqrt(2 * 1.1 * to));
        held = wish < 0.2;
        if (held) one.doing = one.own < 0.3 && !pal ? "phone" : "wait";
      } else if (over.signal && end > 0) {
        // Those who are late hurry.
        wish = clamp(end / Math.max(0.6, clearIn(over.signal, this.time) - 1), one.pace, 2.1);
      }
    } else if (one.s > way.length - 1.6) {
      // Whoever comes to a road that they cannot cross slows down before it.
      const next = (one.step.next ??= this.choose(one, one.step));
      const road = walks[next.walk];
      if (road.over && roadOn(road, next.forward)[0] < 0.4 && !this.mayCross(road, one.pace, cars)) {
        wish = Math.min(wish, Math.max(0, (way.length - one.s - 0.35) * 1.2));
        held = wish < 0.2;
        if (held) one.doing = "wait";
      }
    }

    // ---- Who is in the way
    const near = wish > 0.05 ? this.around(one, player, cars) : [];
    // Where many come towards them, everybody keeps to the left, as in Tokyo.
    let many = 0;
    for (let i = 0; i < near.length; i += 5) {
      const [dx, dy] = [near[i] - one.x, near[i + 1] - one.y];
      if (dx * ux + dy * uy > -0.3 && near[i + 2] * ux + near[i + 3] * uy < -0.25) many++;
    }
    if (many > 1 && !one.pause) want += (room * 0.7 - (pal ? 0.28 * (1 + pal.beside) : 0) - want) * Math.min(1, (many - 1) / 3);
    // Who cannot get through takes more room than usual.
    const limit = room + (over ? 0.5 : 0.12) + clamp((one.stuck - 0.6) * 0.5, 0, 0.9);
    const most = one.doing !== "walk" || way.shared ? limit + 0.4 : limit;
    const reachable = (v: number) => clamp(clamp(v, -most, most), low, high);
    let [best, cost, gap, stop] = [want, Infinity, Infinity, Infinity];
    if (wish > 0.05) {
      for (const shift of [undefined, 0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95]) {
        const c = reachable(shift === undefined ? want : side + shift);
        let [free, price, solid] = this.price(one, near, c - side, ux, uy, wish);
        if (pal) {
          const [its, more, hard] = this.price(one, near, c - side + pal.beside * CLOSE, ux, uy, wish);
          [free, price, solid] = [Math.min(free, its + 0.3), price + more * 0.7, Math.min(solid, hard)];
        }
        const sum = price + 0.55 * Math.abs(c - want) + 0.3 * Math.abs(c - side);
        if (sum < cost) [best, cost, gap, stop] = [c, sum, free, solid];
      }
    }
    one.aim += clamp(best - one.aim, -dt * 1.3, dt * 1.3);
    const wanted = wish;
    if (gap < 1.7) {
      wish = Math.min(wish, Math.max(one.stuck > 1.6 ? Math.min(0.8, one.stuck * 0.2) : 0, (gap - ROOM) * 1.2));
      // Behind others who wait for the light, one waits as well.
      const road = over ? way : way.length - one.s < 3 && one.step.next ? walks[one.step.next.walk] : undefined;
      if (wish < 0.8 && road?.over?.signal && (road !== way || one.s < lineOf(way, forward, side)) && !this.mayCross(road, one.pace, cars)) {
        [wish, held] = [0, true];
        one.doing = one.own < 0.3 && !pal ? "phone" : "wait";
      }
    }
    // Not even who is in a hurry walks through a car.
    wish = Math.min(wish, Math.max(0, stop * 2));
    one.stuck = !held && !one.pause && wanted > 0.3 && one.went < 0.25 ? one.stuck + dt : Math.max(0, one.stuck - dt * 2);

    // ---- And off they go, towards a spot a little ahead. Where something stands right there, they step aside first.
    const [from, to] = (blocks.length && !one.pause && this.gapAt(way, forward, one.s + 0.7)) || [-Infinity, Infinity];
    const ahead = from <= to && (side < from - 0.12 || side > to + 0.12) ? 0.2 : 0.75 + 0.45 * one.speed;
    let [tx, ty] = [0, 0];
    if (one.s + ahead <= way.length) {
      const [x, y, , vx, vy] = spotOn(way, forward, one.s + ahead);
      [tx, ty] = [x - vy * one.aim, y + vx * one.aim];
    } else {
      const next = (one.step.next ??= this.choose(one, one.step));
      const road = walks[next.walk];
      const [x, y, , vx, vy] = spotOn(road, next.forward, Math.min(road.length, one.s + ahead - way.length));
      const reach = roomAt(road, next.forward, 0);
      const off = clamp(one.aim, -reach, reach);
      [tx, ty] = [x - vy * off, y + vx * off];
    }
    this.go(one, dt, faces ?? Math.atan2(ty - one.y, tx - one.x), wish, player);
  }

  /** Walks next to a friend, or stands in front of one who stopped. */
  private follow(one: Walker, first: Walker, dt: number, player: Body, cars: Car[]): void {
    const [ux, uy] = [Math.cos(first.heading), Math.sin(first.heading)];
    const talks = first.doing === "talk";
    one.doing = talks ? "talk" : first.doing === "wait" || first.doing === "phone" ? "wait" : "walk";
    if (talks) {
      const [low, high] = first.free;
      // Face to face, or shoulder to shoulder where there is something in front of them.
      const { wall } = this.ways.walks[first.step.walk];
      const front = first.side - wall * (first.step.forward ? 0.78 : -0.78);
      const [a, b] = front > low - 0.05 && front < high + 0.05 ? [0.78, one.beside * (first.friends.length > 1 ? 0.42 : 0.12)] : [0.12, one.beside * 0.62];
      const [tx, ty] = [first.x + ux * a - uy * b, first.y + uy * a + ux * b];
      const far = Math.hypot(tx - one.x, ty - one.y);
      this.go(one, dt, far < 0.18 ? Math.atan2(first.y - one.y, first.x - one.x) : Math.atan2(ty - one.y, tx - one.x), far < 0.18 ? 0 : Math.min(0.8, far * 1.6), player);
    } else {
      const second = first.friends[0] !== one;
      const near = this.around(one, player, cars);
      /** Where they should be: metres ahead, and to the left. */
      const from = (back: number, b: number): [number, number] => {
        const [dx, dy] = [first.x - ux * back - uy * b - one.x, first.y - uy * back + ux * b - one.y];
        return [dx * ux + dy * uy, dy * ux - dx * uy];
      };
      // Falls back where there is no room for two.
      const way = this.ways.walks[first.step.walk];
      const { room } = way;
      const [, beside] = from(0, one.beside * CLOSE);
      const spot = first.side + one.beside * CLOSE;
      const tight = room < (second ? 0.5 : 0.2) || spot < first.free[0] - 0.05 || spot > first.free[1] + 0.05 || this.price(one, near, beside, ux, uy, Math.max(0.4, first.speed))[1] > 0.9;
      one.behind = tight ? 1.6 : Math.max(0, one.behind - dt);
      let [ahead, side] = one.behind ? from(second ? 1.5 : 0.8, one.beside * 0.14) : from(0, one.beside * CLOSE);
      // Whoever is left behind may still have something to get around that the other has passed.
      const s = first.s - from(0, 0)[0];
      if (s > 0 && s < way.length) {
        const [px, py, , vx, vy] = spotOn(way, first.step.forward, s);
        const now = (one.y - py) * vx - (one.x - px) * vy;
        const [low, high] = this.limits(way, first.step.forward, s, first.step.next);
        if (low <= high) side = clamp(now + side, low, high) - now;
      }
      let wish = clamp(first.speed + ahead * 1.3, 0, 2.6);
      const [gap] = this.price(one, near, side * 0.5, ux, uy, wish);
      if (gap < 1.5) wish = Math.min(wish, Math.max(one.stuck > 1.6 ? 0.4 : 0, (gap - ROOM) * 1.2));
      one.stuck = wish < 0.25 && first.speed > 0.4 ? one.stuck + dt : first.stuck;
      const far = 1.1 + Math.max(0, ahead);
      this.go(one, dt, wish < 0.08 ? first.heading : Math.atan2(uy * far + ux * side, ux * far - uy * side), wish, player);
    }
    one.z += (first.z - one.z) * Math.min(1, dt * 10);
  }

  /** Everybody and everything close enough to matter: x, y, speed east and north, and the room they need. */
  private around(one: Walker, player: Body, cars: Car[]): number[] {
    const near: number[] = [];
    const { x, y } = one;
    for (const other of this.close(x, y)) {
      if (other === one || other.with === one || (one.with && (other === one.with || other.with === one.with))) continue;
      if (Math.abs(other.x - x) < 5 && Math.abs(other.y - y) < 5) near.push(other.x, other.y, other.vx, other.vy, ROOM);
    }
    if (Math.abs(player.x - x) < 6 && Math.abs(player.y - y) < 6) near.push(player.x, player.y, player.vx, player.vy, 1.1);
    // Nobody walks through a car that stands in the way. Those that drive let people pass.
    for (const { out, x: u, y: v, heading, speed, size } of cars) {
      if (out || speed > 1.2 || Math.abs(u - x) > 7 || Math.abs(v - y) > 7) continue;
      const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
      for (let k = -1; k <= 1; k += 0.5) near.push(u + (cos * k * (size.length - size.width)) / 2, v + (sin * k * (size.length - size.width)) / 2, 0, 0, -(size.width / 2 + 0.36));
    }
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++) {
        const list = this.solids.get(cellOf(x + i * CELL, y + j * CELL));
        if (list) for (let k = 0; k < list.length; k += 3) if (Math.abs(list[k] - x) < 4 && Math.abs(list[k + 1] - y) < 4) near.push(list[k], list[k + 1], 0, 0, list[k + 2] + 0.3);
      }
    return near;
  }

  /** How bad it would be to step `aside` to the left: metres to who is straight ahead then, how close all others come, and metres to a car. */
  private price(one: Walker, near: number[], aside: number, ux: number, uy: number, speed: number): [free: number, price: number, solid: number] {
    let [free, price, solid] = [Infinity, 0, Infinity];
    const patience = one.stuck > 1.2 ? Math.max(0.45, 1.25 - one.stuck * 0.2) : 1;
    for (let i = 0; i < near.length; i += 5) {
      const [dx, dy] = [near[i] - one.x + uy * aside, near[i + 1] - one.y - ux * aside];
      const [along, across] = [dx * ux + dy * uy, dy * ux - dx * uy];
      const car = near[i + 4] < 0;
      const need = car ? -near[i + 4] : near[i + 4] * patience;
      if (along < -0.25) continue;
      if (car && Math.abs(across) < need - 0.1) solid = Math.min(solid, along - Math.sqrt(need * need - across * across));
      const [wx, wy] = [near[i + 2] - ux * speed, near[i + 3] - uy * speed];
      const w = wx * wx + wy * wy;
      const t = w > 0.01 ? clamp(-(dx * wx + dy * wy) / w, 0, 2.8) : 0;
      const closest = Math.hypot(dx + wx * t, dy + wy * t);
      if (closest < need) price += (1 - closest / need) * (3.4 / (0.5 + t));
      if (Math.abs(across) < need * 0.72 && along > 0.05) free = Math.min(free, along + ROOM - need + Math.max(0, near[i + 2] * ux + near[i + 3] * uy) * 0.7);
    }
    return [free, price, solid];
  }

  private go(one: Walker, dt: number, towards: number, wish: number, player: Body): void {
    one.speed += clamp(wish - one.speed, -dt * 3.2, dt * 1.7);
    const most = dt * (one.speed > 0.3 ? 3.4 : 2.2);
    one.heading = turned(one.heading + clamp(turned(towards - one.heading), -most, most));
    // Nobody walks sideways: whoever has to turn far does that first.
    const pace = one.speed * Math.max(0, Math.cos(clamp(turned(towards - one.heading) * 1.1, -Math.PI / 2, Math.PI / 2)));
    [one.vx, one.vy] = [Math.cos(one.heading) * pace, Math.sin(one.heading) * pace];
    one.x += one.vx * dt;
    one.y += one.vy * dt;

    // ---- What they look at
    const { time } = this;
    const [dx, dy] = [player.x - one.x, player.y - one.y];
    const [far, angle] = [Math.hypot(dx, dy), turned(Math.atan2(dy, dx) - one.heading)];
    const chats = Math.max(0, Math.sin(time * 0.5 + (one.with ?? one).own * 50));
    if (one.with && one.doing !== "talk") one.look = one.behind ? 0 : -one.beside * 0.95 * chats;
    else if (one.friends.length && one.doing === "walk") one.look = one.friends[0].beside * 0.95 * Math.max(0, Math.sin(time * 0.5 + one.own * 50 + 1.4));
    // Some notice whoever comes towards them.
    else if (far < 5 && Math.abs(angle) < 1.1 && one.own < 0.45 && one.doing !== "phone") one.look = angle * 0.8;
    else one.look = 0;
    one.nod = 0;
  }
}

const nameOf = ({ line, length }: Walk) => `${Math.round(line[0] * 2)},${Math.round(line[1] * 2)},${Math.round(length * 2)}`;
