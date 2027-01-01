import { Cartesian3, Cartographic, type Scene } from "cesium";
import { Beams } from "./beams";
import { Crowd, type Folks } from "./crowd";
import { Fleet } from "./fleet";
import type { Land } from "./land";
import { metresPerDegree } from "./map-data";
import type { Net } from "./net";
import type { Folk } from "./people";
import type { Place } from "./places";
import type { Houses } from "./squares";
import { shared } from "./shared";
import { walkTime } from "./signals";
import type { Block, Solid } from "./solid";
import type { Noise } from "./sound";
import type { Standing } from "./street-plan";
import { type Aside, type Gap, Strollers } from "./strollers";
import { type Body, hidden, Traffic, type Watcher } from "./traffic";
import type { Choice } from "./walker";
import { inTraffic, sidewalks } from "./walkways";
import { isWet } from "./waters";

interface Spot {
  lon: number;
  lat: number;
  height: number;
}

/** Metres around the player for which the streets are known, and how far one walks before that is renewed. */
const KNOWN = 250;
const APART = 70;
const EARTH = 6.371e6;

/** How busy the roads are at each hour of the day, and the pavements, also where people go out at night. */
const CARS = [0.22, 0.14, 0.1, 0.1, 0.15, 0.3, 0.55, 0.85, 1, 0.92, 0.88, 0.88, 0.85, 0.86, 0.88, 0.92, 0.97, 1, 1, 0.9, 0.78, 0.64, 0.5, 0.34];
const PEOPLE = [0.12, 0.08, 0.05, 0.05, 0.07, 0.15, 0.35, 0.7, 1, 0.75, 0.7, 0.8, 1, 0.95, 0.85, 0.85, 0.9, 1, 1, 0.95, 0.85, 0.7, 0.45, 0.25];
const NIGHTLIFE = [0.6, 0.45, 0.35, 0.3, 0.25, 0.25, 0.3, 0.5, 0.65, 0.6, 0.65, 0.8, 0.95, 0.95, 0.9, 0.9, 0.95, 1, 1.1, 1.15, 1.15, 1.1, 1, 0.8];
const atHour = (list: number[]) => {
  const [i, f] = [Math.floor(shared.hour) % 24, shared.hour % 1];
  return list[i] * (1 - f) + list[(i + 1) % 24] * f;
};

/** Who is about in each kind of place. */
const FOLKS: Record<NonNullable<Place["folks"]> | "usual", Folks> = {
  usual: { office: 24, casual: 42, student: 9, old: 13, child: 5, tourist: 4, worker: 3 },
  offices: { office: 50, casual: 27, student: 3, old: 6, child: 2, tourist: 9, worker: 3 },
  shoppers: { office: 24, casual: 47, student: 5, old: 9, child: 4, tourist: 9, worker: 1, kimono: 1 },
  young: { office: 15, casual: 50, student: 15, old: 3, child: 2, tourist: 13, worker: 2 },
  sights: { office: 2, casual: 39, student: 7, old: 15, child: 9, tourist: 25, worker: 1, kimono: 2 },
  "old town": { office: 3, casual: 36, student: 6, old: 11, child: 5, tourist: 22, worker: 1, kimono: 16 },
};

/** The cars and people around the player. */
export class Life {
  /** How many there can be at once. */
  amount = { cars: 0, people: 0 };
  private place: Pick<Place, "folks" | "shops"> = {};
  private readonly beams: Beams;
  private fleet?: Fleet;
  private traffic?: Traffic;
  private crowd?: Crowd;
  private strollers?: Strollers;
  /** What the crowd was made for. */
  private made = "";
  private net?: Net;
  /** The streets right around the point that the player wanted to go to. */
  private first?: { net: Net; lon: number; lat: number };
  private from?: Spot;
  private known = [Infinity, 0];
  private asking = false;
  /** How many tiles of the city were missing when the streets were learnt, and when to look for more of them. */
  private lacked = 0;
  private next = 0;
  private trip = 0;
  /** The streets were filled with cars, and with people. */
  private readonly full = { cars: false, people: false };
  private making?: Promise<void>;
  private readonly player: Body = { x: 0, y: 0, vx: 0, vy: 0 };
  /** What stands on the pavements, as it was told. */
  private readonly solids = new Map<string, Standing>();

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    /** How warmly people dress, from 0 in summer to 1. */
    private readonly cold: () => number,
    private readonly solid: Solid,
    private readonly city: Houses,
  ) {
    this.beams = new Beams(scene);
  }

  /** Builds cars and people, if there are none yet or not as they should be. On the way to a place, `near` is a spot there. */
  prepare(place = this.place, near?: Spot): Promise<void> {
    this.place = place;
    const last = this.making;
    const next = (async () => {
      await last;
      await this.buildCars(near);
      await this.buildPeople(near);
    })().finally(() => {
      if (this.making === next) this.making = undefined;
    });
    return (this.making = next);
  }
  private readonly rest = () => new Promise((r) => setTimeout(r));
  /** Makes what is the same in every place, so that nobody has to wait for it later. */
  async paint(): Promise<void> {
    await Fleet.paint(this.scene, this.rest);
    await Crowd.paint(this.scene, this.rest);
  }
  private async buildCars(near?: Spot): Promise<void> {
    const { cars } = this.amount;
    if ((this.fleet?.count ?? 0) === cars) return;
    const next = cars ? await Fleet.make(this.scene, cars, this.rest) : undefined;
    this.fleet?.destroy();
    this.fleet = next;
    this.traffic = next && new Traffic(next.kinds);
    this.full.cars = false;
    if (this.net) this.traffic?.learn(this.net);
    this.expect(next, near);
  }
  /**
   * None of them is on the street yet. They are drawn all the same, so that the graphics driver gets to
   * know them while the city loads, and not when everything else is there.
   */
  private expect(all: Fleet | Crowd | undefined, near = this.from): void {
    const at = this.from ?? near;
    if (!all || !at) return;
    all.settle(at.lon, at.lat, at.height);
    all.show = true;
  }
  private async buildPeople(near?: Spot): Promise<void> {
    const { people } = this.amount;
    const kind = this.place.folks ?? "usual";
    const cold = Math.round(this.cold() * 10) / 10;
    const made = people ? `${people} ${kind} ${cold}` : "";
    if (made === this.made) return;
    const next = people ? await Crowd.make(this.scene, people, FOLKS[kind], cold, this.rest) : undefined;
    this.crowd?.destroy();
    this.crowd = next;
    this.made = made;
    this.strollers = next && new Strollers(next.people, this.gap, this.aside);
    if (this.strollers) this.strollers.visitors = kind === "sights" ? 4 : kind === "old town" ? 3 : 1.3;
    this.full.people = false;
    if (this.net) this.strollers?.learn(this.net);
    this.expect(next, near);
    if (this.from) for (const [name, one] of this.solids) this.avoid(name, one);
  }

  /** Where somebody could arrive near a point: at `spots` that are not in the water, or on a pavement. */
  async choices(lon: number, lat: number, all: Cartographic[]): Promise<Choice[]> {
    const net = await this.land.net(lon, lat, 60, { lon, lat, height: 0 }).catch(() => null);
    this.first = net ? { net, lon, lat } : undefined;
    const [perLon, perLat] = metresPerDegree(lat);
    const degree = Math.PI / 180;
    const wet = await Promise.all(all.map((spot) => isWet(spot.longitude / degree, spot.latitude / degree).catch(() => false)));
    const beside = (net ? sidewalks(net, 30) : []).map(([x, y, z]): Choice => ({ spot: Cartographic.fromDegrees(lon + x / perLon, lat + y / perLat, z), busy: false }));
    // Who asks for a point far out on a lake gets just that.
    const free = all.filter((_, i) => !wet[i] || (!beside.length && !wet.includes(false)));
    return [...free.map((spot): Choice => ({ spot, busy: !!net && inTraffic(net, (spot.longitude / degree - lon) * perLon, (spot.latitude / degree - lat) * perLat) })), ...beside];
  }
  /** Whether cars drive over a spot close to where the player arrived. */
  busy(lon: number, lat: number): boolean {
    const { first } = this;
    if (!first) return false;
    const [perLon, perLat] = metresPerDegree(first.lat);
    return inTraffic(first.net, (lon - first.lon) * perLon, (lat - first.lat) * perLat);
  }
  /** What stands on the streets around a point, as metres east and north of it and how thick it is. */
  standing(lon: number, lat: number): [x: number, y: number, r: number][] {
    const [perLon, perLat] = metresPerDegree(lat);
    return [...this.solids.values()].flatMap(({ lon: east, lat: north, solids }) => {
      const [x, y] = [(east - lon) * perLon, (north - lat) * perLat];
      return Array.from({ length: solids.length / 4 }, (_, i): [number, number, number] => [solids[i * 4] + x, solids[i * 4 + 1] + y, solids[i * 4 + 2]]);
    });
  }

  /** The player arrived at this spot, and everything is measured from there. */
  enter(from: Spot): void {
    this.from = from;
    this.zero = this.solid.local(Cartesian3.fromDegrees(from.lon, from.lat, from.height));
    this.fleet?.settle(from.lon, from.lat, from.height);
    this.crowd?.settle(from.lon, from.lat, from.height);
    for (const [name, one] of this.solids) this.avoid(name, one);
  }

  /** The last houses have come. Before anybody looks, everyone goes where these leave room. */
  arrange(): void {
    this.strollers?.measureAgain();
    this.full.people = false;
  }

  leave(): void {
    this.trip++;
    this.from = this.net = undefined;
    this.known = [Infinity, 0];
    this.asking = this.full.cars = this.full.people = false;
    this.solids.clear();
    this.traffic?.clear();
    this.strollers?.clear();
    if (this.fleet) this.fleet.show = false;
    if (this.crowd) this.crowd.show = false;
    this.beams.clear();
  }

  /** Whether everything is there. */
  get ready(): boolean {
    if (this.making) return false;
    return !this.from || ((!this.fleet || (this.full.cars && this.fleet.ready)) && (!this.crowd || (this.full.people && this.crowd.ready)));
  }

  /** Says what stands in the way of people in one square, such as poles or trees. */
  stands(name: string, what: Standing): void {
    this.solids.set(name, what);
    if (this.from) this.avoid(name, what);
  }
  private avoid(name: string, { lon, lat, solids }: Standing): void {
    const [x, y] = this.metres(lon, lat);
    const all: number[] = [];
    for (let i = 0; i < solids.length; i += 4) all.push(solids[i] + x, solids[i + 1] + y, solids[i + 2]);
    this.strollers?.avoid(name, all);
  }

  /** Where the spot of arrival is for `solid`. */
  private zero: [x: number, y: number, z: number] = [0, 0, 0];
  private readonly gap: Gap = ([x, y, z, ux, uy], { room, wall }) => {
    const [a, b, c] = this.zero;
    // Towards the road, one may step off the pavement.
    const aside = room + 1;
    return this.solid.gap([x + a, y + b, z + c], ux, uy, wall > 0 ? -aside - 0.2 : -aside, wall < 0 ? aside + 0.2 : aside, room);
  };

  private readonly aside: Aside = (x, y, z) => this.solid.aside(x + this.zero[0], y + this.zero[1], z + this.zero[2], 0.27);

  /** Metres east and north of the spot of arrival, along the ground. */
  private metres(lon: number, lat: number): [number, number] {
    const from = this.from!;
    const [perLon, perLat] = metresPerDegree(from.lat);
    return [(lon - from.lon) * perLon, (lat - from.lat) * perLat];
  }

  private async learn(lon: number, lat: number, x: number, y: number, reach: number): Promise<void> {
    const { trip, from } = this;
    this.asking = true;
    this.known = [x, y];
    this.lacked = this.city.missing(lon, lat, reach);
    const net = await this.land.net(lon, lat, KNOWN, from!, this.city.wallsAround(lon, lat, reach, from)).catch((err: unknown) => {
      console.warn("Could not find the streets for cars and people", err);
      return null;
    });
    if (trip !== this.trip) return;
    this.asking = false;
    if (!net) return;
    this.net = net;
    this.traffic?.learn(net);
    this.strollers?.learn(net);
  }

  /** To be called for every frame on foot, once the light of the frame is known. */
  update(dt: number, { lon, lat, heading }: { lon: number; lat: number; heading: number }, range: number): void {
    const { from, fleet, traffic, crowd, strollers, beams, player, full } = this;
    if (!from) return;
    const [x, y] = this.metres(lon, lat);
    if (!this.asking) {
      // Where cars can drive depends on the houses, of which some may have been missing.
      const reach = Math.min(KNOWN - 40, range * 0.66) + 12;
      const now = performance.now();
      let more = false;
      if (this.lacked && now > this.next) {
        this.next = now + 1_000;
        const missing = this.city.missing(lon, lat, reach);
        more = missing < this.lacked && (!missing || this.city.calm);
      }
      if (more || Math.hypot(x - this.known[0], y - this.known[1]) > APART) void this.learn(lon, lat, x, y, reach);
    }
    if (!this.net) return;
    const { walls, urban } = this.net;
    if (dt > 0) {
      const [vx, vy] = [(x - player.x) / dt, (y - player.y) / dt];
      const calm = Math.hypot(vx, vy) < 12 ? Math.min(1, dt * 8) : 0;
      Object.assign(player, { x, y, vx: player.vx + (vx - player.vx) * calm, vy: player.vy + (vy - player.vy) * calm });
    }

    const turn = (heading * Math.PI) / 180;
    const [ahead, side] = [Math.sin(turn), Math.cos(turn)];
    const seen: Watcher["seen"] = (u, v) => {
      const [dx, dy] = [u - x, v - y];
      const away = Math.hypot(dx, dy);
      // Behind the mist, behind one's back, or behind a house.
      if (away > range * 0.94 || (away > 42 && (dx * ahead + dy * side) / away < 0.3)) return false;
      return away < 5 || !hidden(walls, x, y, u, v);
    };

    if (traffic) {
      const watcher = { x, y, reach: Math.min(KNOWN - 40, range * 0.66), seen };
      const busy = atHour(CARS) * (1 - 0.35 * shared.flakes - 0.15 * shared.rain);
      if (!full.cars) traffic.fill(busy, watcher);
      full.cars = true;
      traffic.update(dt, shared.time, busy, watcher, strollers ? [player, ...strollers.onRoad] : [player]);
    }
    if (strollers) {
      const { shops = 1 } = this.place;
      const watcher = { x, y, reach: Math.min(120, range * 0.42), seen };
      const busy = atHour(shops > 1 ? NIGHTLIFE : PEOPLE) * (0.35 + 0.65 * urban) * (0.75 + 0.35 * shops) * (1 - 0.35 * shared.rain - 0.3 * shared.flakes);
      if (!full.people) strollers.fill(busy, watcher);
      full.people = true;
      strollers.update(dt, shared.time, busy, watcher, player, traffic?.cars ?? []);
    }

    // The streets are measured along the ground, the shaders count along the flat space around the spot of arrival.
    const lean = Math.tan((from.lat * Math.PI) / 180) / EARTH;
    const place = (u: number, v: number, w: number): [number, number, number] => [u * (1 - v * lean), v + (u * u * lean) / 2, w - (u * u + v * v) / (2 * EARTH)];
    const lit = shared.night > 0.12 || shared.rain > 0.25 || shared.fog > 0.35 || shared.flakes > 0.3 ? 1 : 0;
    beams.begin();
    if (fleet && traffic) {
      fleet.show = true;
      fleet.update(dt, traffic.cars, place, lit);
      for (const { out, x: u, y: v, z, heading: way, size, brakes, share } of traffic.cars) {
        if (out) continue;
        const [s, t] = place(u, v, z);
        beams.car(s, t, way, size.length, size.width, lit, brakes, share);
      }
    }
    beams.person(...(place(x, y, 0).slice(0, 2) as [number, number]));
    if (crowd && strollers) {
      crowd.show = true;
      crowd.update(dt, strollers.people, player, place);
      for (const { out, x: u, y: v, z } of strollers.people) {
        if (out) continue;
        const [s, t] = place(u, v, z);
        beams.person(s, t);
      }
    }
    beams.send();
  }

  /** Who the player looks at from close by and could greet: a number for `greet`, or -1. */
  facing({ heading }: { heading: number }): number {
    return this.strollers?.facing(this.player, (heading * Math.PI) / 180) ?? -1;
  }
  /** Somebody stops and answers. Says who that is, and whether they were greeted before. */
  greet(who: number): { folk: Folk; again: boolean } {
    return { folk: this.crowd!.people[who].folk, again: this.strollers!.greet(who) };
  }

  /** What there is to hear on the streets. */
  get noise(): Noise {
    const { net, player: { x, y }, traffic, strollers } = this;
    const away = (one: { x: number; y: number }) => Math.hypot(one.x - x, one.y - y);
    const cars = (traffic?.cars ?? []).filter((car) => !car.out && away(car) < 70);
    const noise: Noise = {
      cars: cars.map((car) => ({ x: car.x - x, y: car.y - y, speed: car.speed, big: car.size.length > 6 })),
      people: (strollers?.people ?? []).filter((one) => !one.out).map(away).filter((far) => far < 30),
      busy: net ? atHour(CARS) * (traffic && net.lanes.length ? 0.25 + 0.75 * net.urban : 0.1) : 0,
    };
    // At night the lights are quiet, so that people can sleep.
    if (!net || shared.hour < 7 || shared.hour > 21) return noise;
    let near = 45;
    for (const { at, arms } of net.nodes) {
      if (Math.hypot(at[0] - x, at[1] - y) > 70) continue;
      for (const { lane, end, angle } of arms) {
        const { signal, trim, zebra } = net.lanes[lane].ends[end];
        if (!signal || zebra < 0 || !walkTime(signal, shared.time)) continue;
        const spot = { x: at[0] + Math.cos(angle) * (trim + zebra), y: at[1] + Math.sin(angle) * (trim + zebra) };
        const far = away(spot);
        if (far < near) [near, noise.sings] = [far, { x: spot.x - x, y: spot.y - y, group: signal.group }];
      }
    }
    return noise;
  }

  /** Everything here that the player cannot walk through, in metres from them. */
  blocks(lon: number, lat: number): Block[] {
    if (!this.from) return [];
    const [x, y] = this.metres(lon, lat);
    const found: Block[] = [];
    for (const { out, x: u, y: v, heading, size } of this.traffic?.cars ?? []) {
      if (out || Math.hypot(u - x, v - y) > 9) continue;
      const [a, b] = [(Math.cos(heading) * size.length) / 2, (Math.sin(heading) * size.length) / 2];
      const [c, d] = [(-Math.sin(heading) * size.width) / 2, (Math.cos(heading) * size.width) / 2];
      const [p, q] = [u - x, v - y];
      found.push({ corners: [p + a + c, q + b + d, p - a + c, q - b + d, p - a - c, q - b - d, p + a - c, q + b - d], reach: 0.32 });
    }
    for (const { out, x: u, y: v } of this.strollers?.people ?? []) if (!out && Math.hypot(u - x, v - y) < 3) found.push({ corners: [u - x, v - y], reach: 0.4 });
    for (const { lon: east, lat: north, solids, bars = [] } of this.solids.values()) {
      const [p, q] = this.metres(east, north);
      for (let i = 0; i < bars.length; i += 5) {
        const [a, b, c, d] = [bars[i] + p - x, bars[i + 1] + q - y, bars[i + 2] + p - x, bars[i + 3] + q - y];
        if (Math.min(a, c) < 2 && Math.max(a, c) > -2 && Math.min(b, d) < 2 && Math.max(b, d) > -2) found.push({ corners: [a, b, c, d], reach: bars[i + 4] + 0.28 });
      }
      for (let i = 0; i < solids.length; i += 4) {
        if (solids[i + 3] > shared.shops) continue;
        const [u, v] = [solids[i] + p - x, solids[i + 1] + q - y];
        if (Math.abs(u) < 4 && Math.abs(v) < 4) found.push({ corners: [u, v], reach: solids[i + 2] + 0.28 });
      }
    }
    return found;
  }
}
