import { Cartesian3, Cartographic, type Scene } from "cesium";
import { Beams } from "./beams";
import { Crowd, type Folks } from "./crowd";
import { Fleet } from "./fleet";
import type { Land } from "./land";
import { PER_SPOT } from "./lanes";
import { metresPerDegree } from "./map-data";
import type { P3 } from "./mesh";
import type { Net } from "./net";
import type { Folk } from "./people";
import type { Place } from "./places";
import type { Houses } from "./squares";
import type { Roofs } from "./roofs";
import { hypot } from "./shapes";
import { shared } from "./shared";
import { walkTime } from "./signals";
import type { Block, Solid } from "./solid";
import type { Noise, Voice } from "./sound";
import type { Standing } from "./street-plan";
import { type Aside, type Gap, Strollers } from "./strollers";
import { type Body, hidden, Traffic, type Watcher } from "./traffic";
import type { Choice } from "./walker";
import { inTraffic, PER_STEP, sidewalks } from "./walkways";
import { isWet } from "./waters";

interface Spot {
  lon: number;
  lat: number;
  height: number;
}
/** The streets around a spot, and how many tiles of the city were missing when they were asked for. */
interface Asked {
  lon: number;
  lat: number;
  lacked: number;
  net: Promise<Net | null>;
}

/** Metres around the player for which the streets are known, and how far one walks before that is renewed. */
const KNOWN = 250;
const APART = 70;
/** Metres that the player may arrive away from where they wanted to go. */
const ASIDE = 40;
/** Frames after which it is clear that no more houses come. The first ones are only asked for in a frame. */
const STILL = 8;
/** Milliseconds of work on cars and people before the page may draw again. */
const PIECE = 20;
/** Milliseconds of each frame in which people may look how to get past the houses. Who gets no answer asks again in the next one. */
const LOOKING = 2;
const EARTH = 6.371e6;

/** How busy the roads are at each hour of the day, and the pavements, also where people go out at night. */
const CARS = [0.22, 0.14, 0.1, 0.1, 0.15, 0.3, 0.55, 0.85, 1, 0.92, 0.88, 0.88, 0.85, 0.86, 0.88, 0.92, 0.97, 1, 1, 0.9, 0.78, 0.64, 0.5, 0.34];
const PEOPLE = [0.12, 0.08, 0.05, 0.05, 0.07, 0.15, 0.35, 0.7, 1, 0.75, 0.7, 0.8, 1, 0.95, 0.85, 0.85, 0.9, 1, 1, 0.95, 0.85, 0.7, 0.45, 0.25];
const NIGHTLIFE = [0.6, 0.45, 0.35, 0.3, 0.25, 0.25, 0.3, 0.5, 0.65, 0.6, 0.65, 0.8, 0.95, 0.95, 0.9, 0.9, 0.95, 1, 1.1, 1.15, 1.15, 1.1, 1, 0.8];
const atHour = (list: number[]) => {
  const [i, f] = [Math.floor(shared.hour) % 24, shared.hour % 1];
  return list[i] * (1 - f) + list[(i + 1) % 24] * f;
};

/** West, south, east and north. */
type Box = [number, number, number, number];
/** Around all that stands in a square, and a few metres more: who is outside of it is not stopped by any of that. */
function boxOf({ solids, bars = [] }: Standing): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => {
    box[0] = Math.min(box[0], x - 4);
    box[1] = Math.min(box[1], y - 4);
    box[2] = Math.max(box[2], x + 4);
    box[3] = Math.max(box[3], y + 4);
  };
  for (let i = 0; i < solids.length; i += 4) add(solids[i], solids[i + 1]);
  for (let i = 0; i < bars.length; i += 5) {
    add(bars[i], bars[i + 1]);
    add(bars[i + 2], bars[i + 3]);
  }
  return box;
}

/** Who is about in each kind of place. */
const FOLKS: Record<NonNullable<Place["folks"]> | "usual", Folks> = {
  usual: { office: 24, casual: 42, student: 9, old: 13, child: 5, tourist: 4, worker: 3 },
  offices: { office: 50, casual: 27, student: 3, old: 6, child: 2, tourist: 9, worker: 3 },
  shoppers: { office: 24, casual: 47, student: 5, old: 9, child: 4, tourist: 9, worker: 1, kimono: 1 },
  young: { office: 15, casual: 50, student: 15, old: 3, child: 2, tourist: 13, worker: 2 },
  sights: { office: 2, casual: 39, student: 7, old: 15, child: 9, tourist: 25, worker: 1, kimono: 2 },
  "old town": { office: 3, casual: 36, student: 6, old: 11, child: 5, tourist: 22, worker: 1, kimono: 16 },
};

/** How many metres from the player the houses count for cars and people, when one can see so far. */
const reachFor = (range: number) => Math.min(KNOWN - 40, range * 0.66) + 12;

/** Lets a net of streets count from another spot, so many metres further east, north and up. */
function recount({ lanes, nodes, walls, walks, knots, blocks }: Net, by: P3): void {
  const move = (all: Float32Array | number[], size: number, axes = 3) => {
    for (let i = 0; i < all.length; i += size) for (let k = 0; k < axes; k++) all[i + k] -= by[k];
  };
  for (const { spots } of lanes) move(spots, PER_SPOT);
  for (const { line } of walks) move(line, PER_STEP);
  for (const { at } of nodes) move(at, 3);
  for (const { at } of [...knots, ...blocks]) move(at, 2, 2);
  move(walls, 2, 2);
}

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
  /** Where the player wanted to go. Nets of streets count from there, and then `aside` is how far the player arrived from it. */
  private origin?: Spot;
  private aside: P3 = [0, 0, 0];
  /** The streets there, asked for on the way. */
  private ahead?: Asked;
  /** In how many frames in a row nothing of the city was on its way. */
  private still = 0;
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
  private readonly solids = new Map<string, Standing & { box: Box }>();

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    /** How warmly people dress, from 0 in summer to 1. */
    private readonly cold: () => number,
    private readonly solid: Solid,
    private readonly city: Houses,
    private readonly roofs: Roofs,
  ) {
    this.beams = new Beams(scene);
  }

  /** Builds cars and people, if there are none yet or not as they should be. On the way to a place, `near` is a spot there. */
  prepare(place = this.place, near?: Spot): Promise<void> {
    this.place = place;
    this.origin = near ?? this.origin;
    const last = this.making;
    const next = (async () => {
      await last;
      await Promise.all([this.buildCars(near), this.buildPeople(near)]);
    })().finally(() => {
      if (this.making === next) this.making = undefined;
    });
    return (this.making = next);
  }
  private rested = 0;
  /** Lets the page draw in between, but not after each little thing. */
  private readonly rest = async () => {
    if (performance.now() - this.rested < PIECE) return;
    await new Promise((r) => setTimeout(r));
    this.rested = performance.now();
  };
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
    this.strollers = next && new Strollers(next.people, this.gap, this.stepAside);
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
    const { origin = from } = this;
    const [perLon, perLat] = metresPerDegree(origin.lat);
    this.aside = [(from.lon - origin.lon) * perLon, (from.lat - origin.lat) * perLat, from.height - origin.height];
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
    this.from = this.net = this.origin = this.ahead = undefined;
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
    this.solids.set(name, { ...what, box: boxOf(what) });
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
  private looked = 0;
  private readonly gap: Gap = ([x, y, z, ux, uy], { room, wall }) => {
    if (this.full.people && this.looked > LOOKING) return undefined;
    const start = performance.now();
    const [a, b, c] = this.zero;
    // Towards the road, one may step off the pavement.
    const aside = room + 1;
    const found = this.solid.gap([x + a, y + b, z + c], ux, uy, wall > 0 ? -aside - 0.2 : -aside, wall < 0 ? aside + 0.2 : aside, room);
    this.looked += performance.now() - start;
    return found;
  };

  private readonly stepAside: Aside = (x, y, z) => this.solid.aside(x + this.zero[0], y + this.zero[1], z + this.zero[2], 0.27);

  /** Metres east and north of the spot of arrival, along the ground. */
  private metres(lon: number, lat: number): [number, number] {
    const from = this.from!;
    const [perLon, perLat] = metresPerDegree(from.lat);
    return [(lon - from.lon) * perLon, (lat - from.lat) * perLat];
  }

  /** Asks for the streets around a spot. */
  private ask(lon: number, lat: number, reach: number): Asked {
    const origin = this.origin ?? this.from!;
    const lacked = this.city.missing(lon, lat, reach);
    const net = this.land.net(lon, lat, KNOWN, origin, this.city.wallsAround(lon, lat, reach, origin)).catch((err: unknown) => {
      console.warn("Could not find the streets for cars and people", err);
      return null;
    });
    return { lon, lat, lacked, net };
  }
  /** That takes a while, so on the way to a place it begins as soon as all the houses there have come. */
  private lookAhead(range: number): void {
    const { origin, city } = this;
    this.still = origin && city.calm ? this.still + 1 : 0;
    if (!origin || this.ahead || this.still < STILL) return;
    this.ahead = this.ask(origin.lon, origin.lat, reachFor(range) + ASIDE);
  }
  private async learn(lon: number, lat: number, reach: number): Promise<void> {
    const { trip, aside } = this;
    const built = !this.lacked;
    const asked = this.ahead ?? this.ask(lon, lat, reach);
    this.ahead = undefined;
    this.asking = true;
    this.known = this.metres(asked.lon, asked.lat);
    this.lacked = asked.lacked;
    const net = await asked.net;
    if (trip !== this.trip) return;
    this.asking = false;
    if (!net) return;
    recount(net, aside);
    this.net = net;
    this.traffic?.learn(net);
    this.strollers?.learn(net, built);
  }

  /** To be called for every frame on foot, once the light of the frame is known. */
  update(dt: number, { lon, lat, heading }: { lon: number; lat: number; heading: number }, range: number): void {
    const { from, fleet, traffic, crowd, strollers, beams, player, full } = this;
    if (!from) return this.lookAhead(range);
    this.looked = 0;
    const [x, y] = this.metres(lon, lat);
    if (!this.asking) {
      // Where cars can drive depends on the houses, of which some may have been missing.
      const reach = reachFor(range);
      const now = performance.now();
      let more = false;
      if (this.lacked && now > this.next) {
        this.next = now + 1_000;
        const missing = this.city.missing(lon, lat, reach);
        more = missing < this.lacked && (!missing || this.city.calm);
      }
      if (more || hypot(x - this.known[0], y - this.known[1]) > APART) void this.learn(lon, lat, reach);
    }
    if (!this.net) return;
    const { walls, urban } = this.net;
    if (dt > 0) {
      const [vx, vy] = [(x - player.x) / dt, (y - player.y) / dt];
      const calm = hypot(vx, vy) < 12 ? Math.min(1, dt * 8) : 0;
      Object.assign(player, { x, y, vx: player.vx + (vx - player.vx) * calm, vy: player.vy + (vy - player.vy) * calm });
    }

    const turn = (heading * Math.PI) / 180;
    const [east, north] = [Math.sin(turn), Math.cos(turn)];
    const ahead: Watcher["ahead"] = (u, v) => (u - x) * east + (v - y) * north > 0.3 * hypot(u - x, v - y);
    const seen: Watcher["seen"] = (u, v) => {
      const away = hypot(u - x, v - y);
      // Behind the mist, behind one's back, or behind a house.
      if (away > range * 0.94 || (away > 42 && !ahead(u, v))) return false;
      return away < 5 || !hidden(walls, x, y, u, v);
    };

    if (traffic) {
      const watcher = { x, y, reach: Math.min(KNOWN - 40, range * 0.66), seen, ahead };
      const busy = atHour(CARS) * (1 - 0.35 * shared.flakes - 0.15 * shared.rain);
      if (!full.cars) traffic.fill(busy, watcher);
      full.cars = true;
      traffic.update(dt, shared.time, busy, watcher, strollers ? [player, ...strollers.onRoad] : [player]);
    }
    if (strollers) {
      const { shops = 1 } = this.place;
      const watcher = { x, y, reach: Math.min(120, range * 0.42), seen, ahead };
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
      crowd.update(dt, strollers.people, player, place, this.roofs);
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
  greet(who: number): { folk: Folk; again: boolean } & Voice {
    return { folk: this.crowd!.people[who].folk, again: this.strollers!.greet(who), ...this.voice(who) };
  }
  /** What somebody sounds like. Everyone keeps their own voice. */
  private voice(who: number): Voice {
    const { folk, woman } = this.crowd!.people[who];
    const own = ((who * 7) % 13) / 12;
    return { woman, high: folk === "child" ? 1.2 + 0.06 * own : folk === "old" ? 0.91 + 0.06 * own : 0.94 + 0.11 * own };
  }
  /** Metres east and north of the player to one of the people. */
  wayTo(who: number): { x: number; y: number } {
    const { x, y } = this.strollers!.people[who];
    return { x: x - this.player.x, y: y - this.player.y };
  }

  /** Whether cars drive over the spot where the player is. */
  get onRoad(): boolean {
    return !!this.net && inTraffic(this.net, this.player.x, this.player.y);
  }

  /** What there is to hear on the streets since the last time. */
  listen(): Noise {
    const { net, player: { x, y }, traffic, strollers, crowd } = this;
    const away = (one: { x: number; y: number }) => hypot(one.x - x, one.y - y);
    const within = <T extends { x: number; y: number; out: boolean }>(reach: number, all: T[] = []) => all.flatMap((one, id) => (one.out || away(one) > reach ? [] : [{ one, id, x: one.x - x, y: one.y - y }]));
    const noise: Noise = {
      cars: within(80, traffic?.cars).map(({ one: { heading, speed, size }, id, x, y }) => {
        const [ahead, aside] = [x * Math.cos(heading) + y * Math.sin(heading), y * Math.cos(heading) - x * Math.sin(heading)];
        // It stands right in front of the player.
        const blocked = speed < 0.3 && -ahead > size.length / 2 && -ahead < size.length / 2 + 4.5 && Math.abs(aside) < size.width / 2 + 0.3;
        return { id, x, y, heading, speed, big: size.length > 6, blocked };
      }),
      people: within(30, strollers?.people).map(({ id, x, y }) => ({ id, x, y, talks: strollers!.inCompany(id), ...this.voice(id) })),
      steps: (crowd?.landed ?? []).map(({ who, time }) => ({ ...this.wayTo(who), ago: shared.time - time })),
      busy: net ? atHour(CARS) * (traffic && net.lanes.length ? 0.25 + 0.75 * net.urban : 0.1) : 0,
    };
    if (crowd) crowd.landed = [];
    // At night the lights are quiet, so that people can sleep.
    if (!net || shared.hour < 7 || shared.hour > 21) return noise;
    let near = 45;
    for (const { at, arms } of net.nodes) {
      if (hypot(at[0] - x, at[1] - y) > 70) continue;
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
      if (out || hypot(u - x, v - y) > 9) continue;
      const [a, b] = [(Math.cos(heading) * size.length) / 2, (Math.sin(heading) * size.length) / 2];
      const [c, d] = [(-Math.sin(heading) * size.width) / 2, (Math.cos(heading) * size.width) / 2];
      const [p, q] = [u - x, v - y];
      found.push({ corners: [p + a + c, q + b + d, p - a + c, q - b + d, p - a - c, q - b - d, p + a - c, q + b - d], reach: 0.32 });
    }
    for (const { out, x: u, y: v } of this.strollers?.people ?? []) if (!out && hypot(u - x, v - y) < 3) found.push({ corners: [u - x, v - y], reach: 0.4 });
    for (const { lon: east, lat: north, solids, bars = [], box: [west, south, most, top] } of this.solids.values()) {
      const [p, q] = this.metres(east, north);
      if (x < west + p || x > most + p || y < south + q || y > top + q) continue;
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
