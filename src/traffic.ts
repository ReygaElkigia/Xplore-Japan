import { BIG, type Column, type Lane, lanesOf, NEEDS, PER_SPOT } from "./lanes";
import type { Net, Node } from "./net";
import { carsSee, type Signal } from "./signals";

/** Measures of a kind of car, in metres. */
export interface CarSize {
  length: number;
  width: number;
  /** From the front bumper to the middle of the front wheel. */
  nose: number;
  /** From one axle to the other. */
  base: number;
  /** Times the usual speed. */
  pace: number;
  /** Half of the narrowest road it takes. */
  needs: number;
}

/** A junction on the way of a car. */
interface Gate {
  /** Where the bumper stops, and where the car is through, in metres along the way. */
  at: number;
  to: number;
  /** Where the next street begins. */
  exit: number;
  node: number;
  signal?: Signal;
  /** Others go first. */
  yields: boolean;
  /** In the middle of the junction, where one waits to turn right. */
  middle: boolean;
  /** The way through, as x and y. */
  curve: number[];
  /** How far it turns to the left, in radians. */
  turn: number;
  /** The lane it comes from, and the one it goes to. */
  from: string;
  into: string;
  passed: boolean;
}

/** The player, who should not see how cars and people come and go. */
export interface Watcher {
  x: number;
  y: number;
  /** How far around the player the streets are full, in metres. */
  reach: number;
  /** Whether something that appears there would be noticed. */
  seen(x: number, y: number): boolean;
  /** Whether that is the way the player looks. */
  ahead(x: number, y: number): boolean;
}

/** What else is on the street: people, and the player. */
export interface Body {
  x: number;
  y: number;
  /** Metres per second. */
  vx: number;
  vy: number;
}

export interface Car {
  size: CarSize;
  /** Off the road while it waits for a new place. */
  out: boolean;
  /** Its middle. */
  x: number;
  y: number;
  z: number;
  /** The way it points, to the left of east, and how steeply it goes up. */
  heading: number;
  pitch: number;
  steer: number;
  speed: number;
  /** Metres driven, for the wheels. */
  driven: number;
  brakes: boolean;
  /** Blinkers: 1 left, -1 right. */
  blinks: number;
  /** Fades it in and out. */
  share: number;
}

interface Driver extends Car {
  /** The way ahead: x, y, z and the distance from its start for each point, and how fast one may go there. */
  path: number[];
  s: number;
  gates: Gate[];
  /** The road at the end of the way. */
  lane: number;
  forward: boolean;
  column: number;
  waits: number;
  /** Drivers differ a little. */
  temper: number;
}

const PER_POINT = 5;
const COMFORT = 2.1;

/** Whether houses hide one spot from another. */
export function hidden(walls: Float32Array, ax: number, ay: number, bx: number, by: number): boolean {
  const [dx, dy] = [bx - ax, by - ay];
  for (let i = 0; i < walls.length; i += 4) {
    const [px, py] = [walls[i] - ax, walls[i + 1] - ay];
    const [ex, ey] = [walls[i + 2] - walls[i], walls[i + 3] - walls[i + 1]];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const t = (px * ey - py * ex) / cross;
    const u = (px * dy - py * dx) / cross;
    if (t > 0.01 && t < 0.99 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/** Cars for each metre of a street at the busiest hour, on all its lanes together. */
const flowOf = (lane: Lane) => (lanesOf(lane).count * (lane.half >= 9 ? 2 / 32 : lane.half >= 5.5 ? 2 / 55 : lane.half >= 3.6 ? 2 / 110 : 1 / 170));
const limitOf = ({ half }: Lane) => (half >= 9 ? 12.5 : half >= 5.5 ? 11 : half >= 2.75 ? 8.5 : 4.5);
const turned = (angle: number) => ((((angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Cars that drive on the left, keep their distance, wait at lights and give way. */
export class Traffic {
  readonly cars: Driver[];
  private net: Pick<Net, "lanes" | "nodes"> = { lanes: [], nodes: [] };
  /** Whether a street leads anywhere in each direction, not just to a dead end. For cars, and for big ones. */
  private open: [boolean, boolean][] = [];
  private wide: [boolean, boolean][] = [];
  /** How many cars each street near the player has when it is busy, and all of them together. */
  private weights: number[] = [];
  private room = 0;
  private measured: [x: number, y: number] = [Infinity, 0];

  constructor(
    sizes: CarSize[],
    private readonly random: () => number = Math.random,
  ) {
    this.cars = sizes.map((size) => ({ size, out: true, x: 0, y: 0, z: 0, heading: 0, pitch: 0, steer: 0, speed: 0, driven: this.random() * 9, brakes: false, blinks: 0, share: 0, path: [], s: 0, gates: [], lane: 0, forward: true, column: 0, waits: 0, temper: 0.85 + this.random() * 0.3 }));
  }

  /** New streets around the player. Cars stay on their way as far as it is known. */
  learn(net: Net): void {
    const old = this.net;
    this.net = net;
    const { lanes } = net;
    this.open = ways(net, false);
    this.wide = ways(net, true);
    this.measured = [Infinity, 0];
    // The streets have other numbers now. Whoever is on one that is gone has to go as well.
    const same = new Map(lanes.map((lane, i) => [nameOf(lane), i]));
    for (const car of this.cars) {
      if (car.out) continue;
      const now = same.get(nameOf(old.lanes[car.lane]));
      if (now === undefined) car.out = true;
      else {
        const moved = new Map<number, number>();
        for (const gate of car.gates) {
          if (!moved.has(gate.node)) moved.set(gate.node, nearest(net, old.nodes[gate.node].at));
          gate.node = moved.get(gate.node)!;
        }
        car.gates = car.gates.filter((g) => g.node >= 0);
        car.lane = now;
        // It is known by now that a house stands on that street.
        if (!fits(lanes[now].columns[car.forward ? 0 : 1][car.column], car.size)) car.out = true;
      }
    }
  }

  /** Looks which streets are near enough to be filled with cars. */
  private measure(x: number, y: number, reach: number): void {
    if (Math.hypot(this.measured[0] - x, this.measured[1] - y) < 12) return;
    this.measured = [x, y];
    this.weights = this.net.lanes.map((lane, i) => {
      if (!this.open[i][0] && !this.open[i][1]) return 0;
      const { spots, length } = lane;
      let near = 0;
      for (let k = 0; k < spots.length; k += PER_SPOT) if (Math.hypot(spots[k] - x, spots[k + 1] - y) < reach) near++;
      return ((flowOf(lane) * length * near * PER_SPOT) / spots.length) * (this.open[i][0] && this.open[i][1] ? 1 : 0.6);
    });
    this.room = this.weights.reduce((a, b) => a + b, 0);
  }

  clear(): void {
    for (const car of this.cars) car.out = true;
    this.net = { lanes: [], nodes: [] };
    this.weights = [];
  }

  /** One step. `busy` is how much traffic there is, 0 to 1, and `others` are people who may stand in the way. */
  update(dt: number, time: number, busy: number, { x, y, reach, seen }: Watcher, others: Body[]): void {
    const { cars, net } = this;
    if (!net.lanes.length) return;
    this.measure(x, y, reach * 0.7);
    const wanted = Math.min(cars.length, Math.round(this.room * busy));
    let tried = 0;
    cars.forEach((car, i) => {
      car.share = Math.min(1, car.share + dt * 3);
      const away = Math.hypot(car.x - x, car.y - y);
      // Out of sight, cars go away when they are far, when there are too many, or when they are stuck.
      if (!car.out && (away > reach * 1.1 || ((away > reach * 0.7 || i >= wanted || car.waits > 45) && tried < 4 && (tried++, !seen(car.x, car.y))))) car.out = true;
      if (car.out && i < wanted && tried++ < 4) this.enter(car, { x, y, reach, seen });
    });
    for (const car of cars) if (!car.out) this.think(car, dt, time, others);
    for (const car of cars) if (!car.out) this.drive(car, dt);
  }

  /** Fills the streets at once, before anyone looks. */
  fill(busy: number, { x, y, reach }: Pick<Watcher, "x" | "y" | "reach">): void {
    this.measure(x, y, reach * 0.7);
    const wanted = Math.min(this.cars.length, Math.round(this.room * busy));
    const seen = (u: number, v: number) => Math.hypot(u - x, v - y) < 7;
    this.cars.forEach((car, i) => {
      car.out = true;
      for (let n = 0; n < 12 && car.out && i < wanted; n++) this.enter(car, { x, y, reach, seen });
    });
  }

  /** Puts a car on the street, of a few places the one that brings it before the player soonest. */
  private enter(car: Driver, { x: px, y: py, reach, seen }: Omit<Watcher, "ahead">): void {
    let best: { score: number; place: () => void } | undefined;
    for (let n = 0; n < 4; n++) {
      const found = this.placeFor(car, px, py);
      if (found && found.away < reach && found.score < (best?.score ?? Infinity) && !seen(found.x, found.y)) best = found;
    }
    best?.place();
  }

  private placeFor(car: Driver, px: number, py: number): { x: number; y: number; away: number; score: number; place: () => void } | undefined {
    const { net, random } = this;
    let pick = random() * this.room;
    const i = this.weights.findIndex((w) => (pick -= w) < 0);
    if (i < 0) return;
    const lane = net.lanes[i];
    const open = (car.size.needs >= BIG ? this.wide : this.open)[i];
    if (!open[0] && !open[1]) return;
    const forward = open[0] && (!open[1] || random() < 0.5);
    const columns = lane.columns[forward ? 0 : 1];
    const column = Math.floor(random() * columns.length);
    if (!fits(columns[column], car.size)) return;
    const [from, to] = [lane.ends[forward ? 0 : 1].trim, lane.length - lane.ends[forward ? 1 : 0].trim - Math.max(1, lane.ends[forward ? 1 : 0].stop)];
    if (to - from < car.size.length + 2) return;
    const s = from + car.size.length + random() * (to - from - car.size.length);
    const path: number[] = [];
    layLane(path, lane, forward, columns[column].offset, 0);
    // The way starts at the beginning of the street, behind the car.
    const [x, y] = spotOn(path, s - from - car.size.length / 2);
    const away = Math.hypot(x - px, y - py);
    if (this.cars.some((o) => !o.out && Math.hypot(o.x - x, o.y - y) < (o.size.length + car.size.length) / 2 + 9)) return;
    const [ahead, aside] = spotOn(path, s - from + 5);
    const comes = ((px - x) * (ahead - x) + (py - y) * (aside - y)) / (away * Math.hypot(ahead - x, aside - y) || 1);
    const place = () => {
      Object.assign(car, { out: false, path, s: s - from, lane: i, forward, column, gates: [], waits: 0, share: 0 });
      this.extend(car);
      car.speed = limitOf(lane) * 0.7 * random();
      this.pose(car);
    };
    return { x, y, away, score: away - 40 * comes, place };
  }

  /** Decides where to go at the next junction, until the way is long enough. */
  private extend(car: Driver): void {
    const { net, random } = this;
    const { path } = car;
    while (path.length && path[path.length - 2] - car.s < 75) {
      const lane = net.lanes[car.lane];
      const end = car.forward ? 1 : 0;
      const { node: n, stop, signal } = lane.ends[end];
      const node = net.nodes[n];
      const own = node?.arms.find((arm) => arm.lane === car.lane && arm.end === end);
      if (!own || node.edge) return;
      const { length: count, [car.column]: now } = lane.columns[end ? 0 : 1];
      const closed = divided(node, net.lanes);
      const options = node.arms.filter((arm) => arm !== own && this.open[arm.lane][arm.end]).map((arm) => {
        // To the left is positive. The own arm points backwards.
        const turn = turned(arm.angle - own.angle - Math.PI);
        const to = net.lanes[arm.lane];
        let weight = to.half * Math.min(to.half, 9) * (Math.abs(turn) < 0.5 ? (car.size.needs >= BIG ? 20 : 3) : 1);
        // Hardly anybody turns back, and big ones keep to the wide streets.
        if (Math.abs(turn) > 2.2) weight *= 1e-6;
        if (car.size.needs >= BIG && !this.wide[arm.lane][arm.end]) weight *= 1e-7;
        // From the lanes in the middle nobody turns left, and from the one at the kerb nobody turns right.
        if (count > 1 && turn > 0.6 && car.column < count - 1) weight *= 1e-5;
        if (count > 1 && turn < -0.6 && car.column > 0) weight *= 1e-5;
        // With a walk in the way, one either stays on the avenue or turns left.
        if (closed && !(lane.middle && to.middle) && !((lane.middle || to.middle) && turn > 0)) weight = 0;
        return { arm, turn, to, weight };
      }).filter(({ weight }) => weight);
      const all = options.reduce((sum, o) => sum + o.weight, 0);
      if (all <= 0) return;
      let pick = random() * all;
      const { arm, turn, to } = options.find((o) => (pick -= o.weight) < 0) ?? options[0];
      const forward = arm.end === 0;
      const columns = to.columns[arm.end];
      const lanes = columns.length;
      const wish = turn > 0.6 ? lanes - 1 : turn < -0.6 ? 0 : Math.min(lanes - 1, Math.round((car.column / Math.max(1, count - 1)) * (lanes - 1)));
      const column = [...columns.keys()].filter((i) => fits(columns[i], car.size)).sort((a, b) => Math.abs(a - wish) - Math.abs(b - wish))[0];
      if (column === undefined) return;

      const start = path[path.length - 2];
      const next: number[] = [];
      layLane(next, to, forward, columns[column].offset, 0);
      if (next.length < 2 * PER_POINT) return;
      const kerbs = (lane.half - now.offset + to.half - columns[column].offset) / 2;
      const bends = join(path, next, limitOf(to), car.s, car.size.length > 7 ? 8.5 : 4.4, kerbs - car.size.width / 2);
      const exit = path[path.length - 2];
      for (let i = PER_POINT; i < next.length; i += PER_POINT) path.push(next[i], next[i + 1], next[i + 2], next[i + 3] + exit - next[3], next[i + 4]);
      if (node.arms.length > 2) {
        // Others may come onto the same lane a little behind the junction.
        const far = Math.min(exit + 9, path[path.length - 2]);
        const gate: Gate = { at: start - (stop >= 0 ? stop : 0.6), to: exit, exit, node: n, signal, yields: stop >= 0 && !signal, middle: false, curve: [], turn, from: `${car.lane}/${car.column}`, into: `${arm.lane}/${column}`, passed: false };
        // To turn right, one drives to the middle of the junction and waits there for those who come.
        if (bends && turn < -0.6 && signal && bends > start + 2.5) car.gates.push({ ...gate, to: bends + 0.5, curve: trace(path, start, bends), yields: false }, { ...gate, at: bends, signal: undefined, middle: true, curve: trace(path, bends, far) });
        else car.gates.push({ ...gate, curve: trace(path, start, far) });
      }
      car.lane = arm.lane;
      car.forward = forward;
      car.column = column;
    }
  }

  /** Works out how much to speed up or brake. */
  private think(car: Driver, dt: number, time: number, others: Body[]): void {
    const { path, size, s } = car;
    // Points behind the car are not needed any more.
    let gone = 0;
    while (gone < path.length - 3 * PER_POINT && path[gone + PER_POINT + 3] < s - size.length - 3) gone += PER_POINT;
    if (gone > 20 * PER_POINT) path.splice(0, gone);
    this.extend(car);
    car.gates = car.gates.filter((gate) => s - size.length <= gate.to);

    const { speed } = car;
    const look = Math.min(48, 5 + speed * 1.6 + (speed * speed) / (2 * COMFORT));
    let wish = 14 * size.pace * car.temper;
    for (let i = 0; i < path.length; i += PER_POINT) {
      const ahead = path[i + 3] - s;
      if (ahead > look) break;
      const next = path[i + PER_POINT + 3] ?? Infinity;
      if (next < s) continue;
      wish = Math.min(wish, Math.sqrt((path[i + 4] * size.pace * car.temper) ** 2 + 2 * COMFORT * Math.max(0, ahead)));
    }

    // The nearest thing in the way, and how fast it moves off.
    let gap = Infinity;
    let lead = 0;
    const block = (at: number, v: number) => {
      if (at < gap) [gap, lead] = [at, v];
    };
    const last = path[path.length - 2] - s;
    if (last < look) block(last - 1, 0);
    for (const gate of car.gates) {
      const left = gate.at - s;
      if (left > look + 4) break;
      if (gate.passed) continue;
      if (left < -0.4) gate.passed = true;
      else if (this.mayPass(car, gate, left, time)) {
        if (left < 0.3) gate.passed = true;
      } else block(left, 0);
    }
    this.lookAhead(car, look, others, block);

    const room = Math.max(gap - 1.6, 0.05);
    const safe = Math.max(0, speed * 1.1 + (speed * (speed - lead)) / (2 * Math.sqrt(1.7 * COMFORT)));
    let push = 1.9 * (1 - (speed / Math.max(wish, 0.1)) ** 4 - (gap < 200 ? ((0.6 + safe) / room) ** 2 : 0));
    push = Math.max(-7.5, Math.min(1.9, push));
    car.brakes = push < -0.55 || (speed < 0.3 && gap < 6);
    car.speed = Math.max(0, speed + push * dt);
    if (gap < 1.2 && lead < 0.2) car.speed = Math.min(car.speed, Math.max(0, gap - 0.4));
    car.waits = car.speed < 0.2 ? car.waits + dt : 0;
    const turnsAt = car.gates.find((g) => s < g.to + 2);
    car.blinks = turnsAt && Math.abs(turnsAt.turn) > 0.6 && turnsAt.at - s < 32 ? Math.sign(turnsAt.turn) : 0;
  }

  private mayPass(car: Driver, gate: Gate, left: number, time: number): boolean {
    if (gate.signal) {
      const light = carsSee(gate.signal, time);
      if (light === "red") return false;
      if (light === "yellow" && left > (car.speed * car.speed) / 5.5 - 0.5) return false;
    } else if (gate.yields && (left > 2.5 || car.speed > 1.6) && left > 0.6) return false;
    // Whoever waits too long just goes. That should not happen, but a stuck street looks worse.
    if (car.waits > (gate.signal ? 70 : 14)) return true;
    // Nobody drives into a junction without room behind it, also for those who are in it already.
    let need = car.size.length + 2.5;
    const near: Driver[] = [];
    for (const other of this.cars) {
      if (other === car || other.out || Math.abs(other.x - car.x) > 70 || Math.abs(other.y - car.y) > 70) continue;
      let here = false;
      for (const its of other.gates) {
        if (its.node !== gate.node || other.s - other.size.length > its.to) continue;
        if (its.passed && its.into === gate.into && other.s < its.exit) [here, need] = [true, need + other.size.length + 2.5];
        if (its.from === gate.from) {
          // One at a time waits in the middle to turn right. The others stay behind the line.
          if (its.middle && !its.passed && !gate.middle && !other.gates.some((g) => g.node === its.node && !g.middle && !g.passed)) return false;
          continue;
        }
        // Those who stand in the middle themselves cannot come this way now.
        if (gate.middle && its.passed && other.waits > 2) continue;
        if ((its.passed || this.goesFirst(car, gate, other, its, time)) && crosses(gate.curve, its.curve)) return false;
      }
      if (!here && other.speed < 2.5) near.push(other);
    }
    const next = car.gates.find((g) => g.node !== gate.node && g.at > gate.at);
    if (next && next.at - gate.exit < car.size.length + 0.5 && next.signal && carsSee(next.signal, time) !== "green") return false;
    const { path } = car;
    for (let beyond = 0.5; beyond < need && near.length; beyond += 2) {
      const [x, y] = spotOn(path, gate.exit + beyond);
      if (near.some((o) => Math.hypot(x - o.x, y - o.y) < o.size.length / 2 + 0.6 && Math.abs((x - o.x) * Math.sin(o.heading) - (y - o.y) * Math.cos(o.heading)) < 1.5)) return false;
    }
    return true;
  }

  /** Whether the other car, which is not in the junction yet, has the right of way. */
  private goesFirst(car: Driver, gate: Gate, other: Driver, its: Gate, time: number): boolean {
    const left = its.at - other.s;
    if (left > 30 || other.speed < 0.8) return false;
    if (left / Math.max(other.speed, 1) > 3.4) return false;
    if (its.signal && carsSee(its.signal, time) === "red") return false;
    if (gate.yields !== its.yields) return gate.yields;
    // Who turns right across the road lets the others pass.
    if (gate.turn < -0.6 !== its.turn < -0.6) return gate.turn < -0.6;
    return left < gate.at - car.s - 0.01;
  }

  /** Looks along the way for cars and people on it. */
  private lookAhead(car: Driver, look: number, others: Body[], block: (at: number, speed: number) => void): void {
    const { path, s, size, x: cx, y: cy, heading } = car;
    const [ux, uy] = [Math.cos(heading), Math.sin(heading)];
    let first = 0;
    while (first < path.length - PER_POINT && path[first + PER_POINT + 3] < s) first += PER_POINT;
    /** Metres until the way comes nearer than `clear` to a line from a to b. */
    const meet = (ax: number, ay: number, bx: number, by: number, clear: number): number => {
      const [ex, ey] = [bx - ax, by - ay];
      const long = ex * ex + ey * ey || 1e-6;
      for (let i = first; i < path.length - PER_POINT; i += PER_POINT) {
        const from = path[i + 3] - s;
        if (from > look) break;
        const [px, py] = [path[i], path[i + 1]];
        const [dx, dy, length] = [path[i + PER_POINT] - px, path[i + PER_POINT + 1] - py, path[i + PER_POINT + 3] - path[i + 3]];
        const parts = Math.max(1, Math.ceil(length / 1.3));
        for (let k = 0; k < parts; k++) {
          const at = from + (length * k) / parts;
          if (at < 0 || at > look) continue;
          const [qx, qy] = [px + (dx * k) / parts - ax, py + (dy * k) / parts - ay];
          const t = Math.min(1, Math.max(0, (qx * ex + qy * ey) / long));
          if (Math.hypot(qx - ex * t, qy - ey * t) < clear) return at;
        }
      }
      return Infinity;
    };
    for (const other of this.cars) {
      if (other === car || other.out) continue;
      const [dx, dy] = [other.x - cx, other.y - cy];
      const far = Math.hypot(dx, dy);
      const reach = (other.size.length + size.length) / 2;
      if (far > look + reach || dx * ux + dy * uy < -reach * 0.4) continue;
      const [vx, vy, half] = [Math.cos(other.heading), Math.sin(other.heading), other.size.length / 2 - 0.7];
      const at = meet(other.x - vx * half, other.y - vy * half, other.x + vx * half, other.y + vy * half, (size.width + other.size.width) / 2 + 0.12);
      if (at < Infinity && !(car.waits > 5 && this.stuck(car, other))) block(at - 0.8, Math.max(0, other.speed * (vx * ux + vy * uy)));
    }
    for (const { x, y, vx, vy } of others) {
      const [dx, dy] = [x - cx, y - cy];
      if (dx * dx + dy * dy > (look + 4) ** 2 || dx * ux + dy * uy < 0) continue;
      // People on their way over the road are given room before they are there.
      const at = meet(x, y, x + vx * 1.5, y + vy * 1.5, size.width / 2 + 0.42);
      if (at < Infinity) block(at - 0.9, 0);
    }
  }

  /** Two that block each other in the middle of a junction: one of them has to go on. */
  private stuck(car: Driver, other: Driver): boolean {
    const inside = ({ gates, s }: Driver) => gates.some((g) => g.passed && s < g.exit + 1);
    return other.waits > 3 && inside(car) && inside(other) && Math.abs(turned(car.heading - other.heading)) > 0.35 && this.cars.indexOf(car) < this.cars.indexOf(other);
  }

  private drive(car: Driver, dt: number): void {
    const step = car.speed * dt;
    car.s += step;
    car.driven += step;
    this.pose(car, dt);
  }

  /** Both axles stay on the way, so the car swings through a bend like a real one. */
  private pose(car: Driver, dt = 0): void {
    const { size, s, path } = car;
    const [fx, fy, fz] = spotOn(path, s - size.nose);
    const [rx, ry, rz] = spotOn(path, s - size.nose - size.base);
    const [ax, ay] = spotOn(path, s - size.nose + 0.9);
    car.heading = Math.atan2(fy - ry, fx - rx);
    car.pitch = Math.atan2(fz - rz, size.base);
    const steer = Math.max(-0.6, Math.min(0.6, turned(Math.atan2(ay - fy, ax - fx) - car.heading)));
    car.steer = dt ? car.steer + (steer - car.steer) * Math.min(1, dt * 7) : steer;
    // The middle between the bumpers.
    const back = size.length / 2 - size.nose;
    const [ux, uy] = [Math.cos(car.heading), Math.sin(car.heading)];
    car.x = fx - ux * back;
    car.y = fy - uy * back;
    car.z = fz - (back / size.base) * (fz - rz);
  }
}

/** Whether there is room for a car between the houses. */
const fits = ({ room }: Column, { width }: CarSize) => room >= Math.min(width / 2 + 0.12, NEEDS.usual) || room >= width / 2 + 0.12;

/** Whether the walk down the middle of an avenue runs on through a junction. It only has gaps where people cross. */
const divided = ({ arms }: Node, lanes: Lane[]) => arms.filter(({ lane, end }) => lanes[lane].middle && lanes[lane].ends[end].zebra < 0).length > 1;

/** Which streets lead anywhere from their start to their end (0) and back (1), for all cars or for `big` ones. */
function ways({ lanes, nodes }: Pick<Net, "lanes" | "nodes">, big: boolean): [boolean, boolean][] {
  const open = lanes.map((lane): [boolean, boolean] => {
    const one = oneWay(lane);
    const [there, back] = lane.columns.map((columns) => lane.cars && (!big || lane.half >= BIG) && columns.some(({ room }) => room >= (big ? NEEDS.big : NEEDS.usual)));
    return [there && one !== -1, back && one !== 1];
  });
  for (let again = true; again; ) {
    again = false;
    lanes.forEach((lane, i) => {
      for (const way of [0, 1] as const) {
        if (!open[i][way]) continue;
        const node = nodes[lane.ends[way ? 0 : 1].node];
        if (!node.edge && !node.arms.some((arm) => arm.lane !== i && open[arm.lane][arm.end])) open[i][way] = !(again = true);
      }
    });
  }
  return open;
}

/** Where one is after so many metres of a way. */
function spotOn(path: number[], s: number): [x: number, y: number, z: number] {
  let i = PER_POINT;
  while (i < path.length - PER_POINT && path[i + 3] < s) i += PER_POINT;
  if (path.length < 2 * PER_POINT) return [path[0], path[1], path[2]];
  const j = i - PER_POINT;
  // Before the first point, the way goes straight back.
  const t = (s - path[j + 3]) / (path[i + 3] - path[j + 3] || 1);
  return [path[j] + (path[i] - path[j]) * t, path[j + 1] + (path[i + 1] - path[j + 1]) * t, path[j + 2] + (path[i + 2] - path[j + 2]) * t];
}

/**
 * Two cars cannot pass in a narrow street, so all go the same way there: 1 from its start to its end,
 * -1 back, 0 for both ways. Pieces of the same street agree, streets next to it may not.
 */
function oneWay(lane: Lane): -1 | 0 | 1 {
  if (lanesOf(lane).both) return 0;
  const { spots } = lane;
  const [dx, dy] = [spots[spots.length - PER_SPOT] - spots[0], spots[spots.length - PER_SPOT + 1] - spots[1]];
  const angle = Math.atan2(dy, dx);
  const points = ((Math.round(angle / (Math.PI / 6)) % 6) + 6) % 6;
  const [bx, by] = [Math.cos((points * Math.PI) / 6), Math.sin((points * Math.PI) / 6)];
  const aside = Math.floor((spots[0] * by - spots[1] * bx) / 45);
  const one = (((points * 7 + aside * 5) % 3) + 3) % 3 > 0 ? 1 : -1;
  return dx * bx + dy * by > 0 ? one : (-one as 1 | -1);
}

const nameOf = ({ spots, length }: Lane) => `${Math.round(spots[0])},${Math.round(spots[1])},${Math.round(length)}`;
function nearest({ nodes }: Pick<Net, "nodes">, [x, y]: readonly number[]): number {
  let [best, away] = [-1, 1.5];
  nodes.forEach(({ at }, i) => {
    const d = Math.hypot(at[0] - x, at[1] - y);
    if (d < away) [best, away] = [i, d];
  });
  return best;
}

/** Adds the points of one lane, from where the street begins to where the next junction does. */
function layLane(path: number[], lane: Lane, forward: boolean, offset: number, at: number): void {
  const { spots, length, ends } = lane;
  const limit = limitOf(lane);
  let [from, to] = forward ? [ends[0].trim, length - ends[1].trim] : [ends[1].trim, length - ends[0].trim];
  // Between two junctions close to each other hardly anything may be left.
  if (to - from < 0.8) {
    const middle = Math.min(length - 0.4, Math.max(0.4, (from + to) / 2));
    [from, to] = [middle - 0.4, middle + 0.4];
  }
  const count = spots.length / PER_SPOT;
  let s = 0;
  let last: number[] | undefined;
  let laid = at;
  const add = (x: number, y: number, z: number) => {
    const before = path.length ? path.slice(-PER_POINT) : undefined;
    if (before) laid += Math.hypot(x - before[0], y - before[1]);
    path.push(x, y, z, laid, limit);
  };
  for (let n = 0; n < count; n++) {
    const i = (forward ? n : count - 1 - n) * PER_SPOT;
    const side = forward ? offset : -offset;
    const point = [spots[i] + spots[i + 3] * side, spots[i + 1] + spots[i + 4] * side, spots[i + 2]];
    if (last) {
      const j = (forward ? n - 1 : count - n) * PER_SPOT;
      const step = Math.hypot(spots[i] - spots[j], spots[i + 1] - spots[j + 1]);
      const next = s + step;
      const mix = (t: number) => add(last![0] + (point[0] - last![0]) * t, last![1] + (point[1] - last![1]) * t, last![2] + (point[2] - last![2]) * t);
      if (step > 0.01 && next > from && s < to) {
        if (!path.length) mix(Math.max(0, (from - s) / step));
        mix(Math.min(1, (to - s) / step));
      }
      s = next;
    }
    last = point;
  }
}

/**
 * Adds a bend from the end of the way to the start of the next lane. Cars drive straight on into the
 * junction and turn there, on an arc that they can really take: `tightest` is its smallest radius.
 * To the left, they have `beside` metres to the kerb. Gives the spot where they begin to turn.
 */
function join(path: number[], next: number[], limit: number, now: number, tightest: number, beside: number): number | undefined {
  const way = (list: number[], i: number) => {
    const [dx, dy] = [list[i + PER_POINT] - list[i], list[i + PER_POINT + 1] - list[i + 1]];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  let [ux, uy] = way(path, path.length - 2 * PER_POINT);
  let [vx, vy] = way(next, 0);
  let cross = ux * vy - uy * vx;
  const bend = Math.min(2.6, Math.abs(Math.atan2(cross, ux * vx + uy * vy)));
  const half = Math.tan(bend / 2);
  /** Metres from the end of the way, and to the start of the next, to the corner between them. */
  const corner = () => {
    const [dx, dy] = [next[0] - path[path.length - PER_POINT], next[1] - path[path.length - PER_POINT + 1]];
    return [(dx * vy - dy * vx) / cross, (ux * dy - uy * dx) / cross];
  };
  let [a, b] = [0, 0];
  if (Math.abs(cross) > 0.3) {
    [a, b] = corner();
    const need = tightest * half;
    if (b < need) later(next, need - b);
    if (a < need) sooner(path, need - a, now + 2);
    [[ux, uy], [vx, vy]] = [way(path, path.length - 2 * PER_POINT), way(next, 0)];
    cross = ux * vy - uy * vx;
    [a, b] = corner();
  } else {
    // Where a street gets wider or narrower, cars change over slowly.
    const e = path.length - PER_POINT;
    const [dx, dy] = [next[0] - path[e], next[1] - path[e + 1]];
    const missing = Math.min(24, Math.abs(ux * dy - uy * dx) * 7) - (dx * ux + dy * uy);
    if (missing > 0) {
      sooner(path, missing / 2, now + 2);
      later(next, missing / 2);
      [[ux, uy], [vx, vy]] = [way(path, path.length - 2 * PER_POINT), way(next, 0)];
    }
  }

  const e = path.length - PER_POINT;
  const [ax, ay, az] = [path[e], path[e + 1], path[e + 2]];
  const [bx, by, bz] = [next[0], next[1], next[2]];
  const all = Math.hypot(bx - ax, by - ay) || 1;
  const add = (x: number, y: number, speed: number) => {
    const l = path.length - PER_POINT;
    const step = Math.hypot(x - path[l], y - path[l + 1]);
    if (step < 0.05) return;
    path.push(x, y, az + (bz - az) * Math.min(1, Math.hypot(x - ax, y - ay) / all), path[l + 3] + step, speed);
  };
  const arc = (px: number, py: number, qx: number, qy: number, hold: number, speed: number) => {
    const parts = Math.max(2, Math.ceil(Math.hypot(qx - px, qy - py) / 1.3));
    for (let i = 1; i <= parts; i++) {
      const t = i / parts;
      const [k0, k1, k2, k3] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
      add(k0 * px + k1 * (px + ux * hold) + k2 * (qx - vx * hold) + k3 * qx, k0 * py + k1 * (py + uy * hold) + k2 * (qy - vy * hold) + k3 * qy, speed);
    }
  };
  let bends: number | undefined;
  if (Math.abs(cross) > 0.3 && a > 0.5 && b > 0.5) {
    // The kerb of a corner is round as well, see `corners` in road-plan.ts.
    const cos = Math.cos(bend / 2);
    const free = beside / cos + 0.25 * Math.max(0, a + b - 2 * (beside + 0.85) * half) * Math.sin(bend / 2) - 0.45;
    const widest = cross > 0 ? Math.max(tightest, Math.min(12, free / (1 / cos - 1))) : 12;
    const leg = Math.min(a, b, widest * half);
    const radius = leg / half;
    const straight = (from: number, to: number, x: number, y: number, dx: number, dy: number) => {
      const parts = Math.ceil((to - from) / 4);
      for (let i = 1; i <= parts; i++) add(x + dx * (from + ((to - from) * i) / parts), y + dy * (from + ((to - from) * i) / parts), limit);
    };
    straight(0, a - leg, ax, ay, ux, uy);
    bends = path[path.length - 2];
    arc(ax + ux * (a - leg), ay + uy * (a - leg), bx - vx * (b - leg), by - vy * (b - leg), (4 / 3) * Math.tan(bend / 4) * radius, Math.min(limit, Math.max(2.4, Math.sqrt(2.3 * radius))));
    straight(leg - b, 0, bx, by, vx, vy);
  } else if (all > 0.05) arc(ax, ay, bx, by, all / 3, bend < 0.35 ? limit : Math.min(limit, Math.max(2.4, Math.sqrt((2.3 * all) / (2 * Math.sin(bend / 2))))));
  return bends;
}

/** Lets a lane begin some metres later. */
function later(next: number[], metres: number): void {
  const most = Math.min(metres, next[next.length - 2] - 0.8);
  if (most <= 0) return;
  const [x, y, z] = spotOn(next, most);
  while (next.length > 2 * PER_POINT && next[PER_POINT + 3] <= most) next.splice(0, PER_POINT);
  next.splice(0, 4, x, y, z, most);
}

/** Ends a way some metres sooner, but not before `least`. */
function sooner(path: number[], metres: number, least: number): void {
  const end = Math.max(least, path[path.length - 2] - metres);
  if (end >= path[path.length - 2]) return;
  const [x, y, z] = spotOn(path, end);
  while (path.length > 2 * PER_POINT && path[path.length - PER_POINT - 2] >= end) path.splice(-PER_POINT);
  path.splice(-PER_POINT, 4, x, y, z, end);
}

/** Part of a way as x and y, close enough together to compare it with others. */
function trace(path: number[], from: number, to: number): number[] {
  const parts = Math.max(1, Math.ceil((to - from) / 1.3));
  return Array.from({ length: parts + 1 }, (_, i) => spotOn(path, from + ((to - from) * i) / parts).slice(0, 2)).flat();
}

/** Whether two ways through a junction come too near to each other for two cars. */
function crosses(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length; j += 2) if ((a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2 < 3.6) return true;
  return false;
}
