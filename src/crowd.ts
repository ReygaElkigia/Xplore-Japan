import type { Scene } from "cesium";
import { Movers } from "./movers";
import { type Random, randomFrom } from "./pen";
import { BONES, type Folk, makeUp, PEOPLE_PIECES, type Person, Tailor } from "./people";
import { peopleShader, PER_PERSON, plasticShader } from "./people-shader";
import type { Roofs } from "./roofs";
import { hypot } from "./shapes";
import { shared } from "./shared";
import { Sheet } from "./sheet";
import { Shell } from "./shell";

/** How many of each kind there are, in any unit. */
export type Folks = Partial<Record<Folk, number>>;

/** What someone does, as `Crowd.update` needs it. */
export interface Stroller {
  out: boolean;
  x: number;
  y: number;
  z: number;
  /** Radians to the left of east. */
  heading: number;
  /** Metres per second. */
  speed: number;
  doing: "walk" | "wait" | "phone" | "talk";
  /** What they look at: radians to the left of straight ahead, and down. */
  look: number;
  nod: number;
  /** They bow, or wave with a hand, from 0 to 1. */
  bow: number;
  wave: number;
  /** How much of them is there, from 0 to 1. */
  share: number;
}

const sheet = new Sheet(PEOPLE_PIECES, 2.6);

const { hip, knee, ankle } = BONES;
/** Thigh and shin are equally long. From the ankle, the ball of the foot is ahead and the heel behind. */
const BONE = hip - knee;
const BALL = 0.115;
const HEEL = 0.055;
/** From how many metres away one hears steps. */
const HEARD = 9;
/** The share of a step in which the foot is on the ground. */
const STANCE = 0.62;
const TURN = 2 * Math.PI;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const share = (v: number) => v - Math.floor(v);

/** Where an ankle is: metres ahead of the hip, over the ground, and how far the toes point up. */
type Foot = [ahead: number, high: number, up: number];
/** With the foot turned about its heel or its ball. */
function pivot(ahead: number, up: number): Foot {
  const [c, s] = [Math.cos(up), Math.sin(up)];
  if (up >= 0) return [ahead - HEEL + HEEL * c - ankle * s, ankle * c + HEEL * s, up];
  const low = ankle - 0.01;
  return [ahead + BALL - BALL * c - low * s, 0.01 + low * c - BALL * s, up];
}
/** A foot of someone who walks. `t` is 0 when the heel comes down, and 1 when it does so again. */
function stepping(t: number, stride: number, much: number): Foot {
  const first = 0.24 * stride;
  const [strike, push] = [0.34 * much, -1.02 * much];
  if (t < STANCE) return pivot(first - stride * t, t < 0.1 ? strike * (1 - t / 0.1) : t < 0.34 ? 0 : push * ease((t - 0.34) / (STANCE - 0.34)));
  const u = (t - STANCE) / (1 - STANCE);
  const [from, to] = [pivot(first - stride * STANCE, push), pivot(first, strike)];
  // The leg swings through, and slows down before the heel lands.
  const [u2, u3] = [u * u, u * u * u];
  const ahead = (2 * u3 - 3 * u2 + 1) * from[0] + (3 * u2 - 2 * u3) * to[0] + (u3 - u2) * -0.1 * stride + (u3 - 2 * u2 + u) * 0.06 * stride;
  return [ahead, mix(from[1], to[1], u) + 0.034 * much * Math.sin(Math.PI * u), mix(push, strike, ease(u))];
}

/** How the arms are held: forward, out, bent at the elbow, and inwards. */
type Arm = [forward: number, out: number, elbow: number, inwards: number];
const HANGS: Arm = [0.02, 0.07, 0.2, 0.3];

/** What the body of someone does at the moment, so that nothing jumps. */
interface Body {
  phase: number;
  /** 0 when standing, 1 when walking. */
  walks: number;
  left: Arm;
  right: Arm;
  head: [turn: number, nod: number, tilt: number];
  lean: number;
  /** Something of their own, 0 to 1, and which leg they like to stand on. */
  own: number;
  side: number;
  umbrella: boolean;
}

/** The people around the player, all in one model. */
export class Crowd {
  readonly people: Person[] = [];
  /** Who close to the player put a foot down, and when, until somebody has listened. */
  landed: { who: number; time: number }[] = [];
  private readonly movers: Movers;
  private readonly bodies: Body[] = [];

  private constructor(scene: Scene, readonly count: number) {
    this.movers = new Movers(scene, "people", count, PER_PERSON, [7, 20, Infinity], [1, 2, 3, 3]);
  }

  /** Lets another thread begin with the faces, while the first place loads. */
  static early(): void {
    sheet.early();
  }
  static shader = () => peopleShader(sheet);
  private static painted?: Promise<void>;
  /** Faces, hair and clothes, which are the same in every place. */
  static paint(scene: Scene, rest: () => Promise<unknown>): Promise<void> {
    return (Crowd.painted ??= sheet.paint(scene, rest, false).then(([skin]) => void (shared.peopleSkin = skin)));
  }

  /** Paints and builds everybody. `rest` lets the page draw in between. */
  static async make(scene: Scene, count: number, folks: Folks, cold: number, rest: () => Promise<unknown>, seed = 77): Promise<Crowd> {
    await Crowd.paint(scene, rest);
    const crowd = new Crowd(scene, count);
    const random = randomFrom(seed);
    const [shell, film] = [new Shell(), new Shell()];
    const tailor = new Tailor(shell, film, sheet);
    for (const [slot, folk] of deal(random, folks, count).entries()) {
      const person = makeUp(random, folk, cold);
      crowd.people.push(person);
      tailor.make(slot, person);
      const own = random();
      crowd.bodies.push({ phase: random(), walks: 0, left: [...HANGS], right: [...HANGS], head: [0, 0, 0], lean: 0, own, side: random() < 0.5 ? 1 : -1, umbrella: false });
      const at = (slot * PER_PERSON + 7) * 4;
      const wide = (person.woman && folk !== "child" ? 0.147 : 0.168) * person.broad;
      crowd.movers.values.set([person.tall / BONES.tall, 0, own, wide], at);
      if (slot % 6 === 5) await rest();
    }
    // Room for an umbrella.
    await crowd.movers.build(shell, Crowd.shader(), crowd.people.map(() => [1.05, 1.4]));
    if (crowd.people.some(({ umbrella }) => umbrella.clear)) await crowd.movers.cover(film, plasticShader(), (slot) => crowd.bodies[slot].umbrella && crowd.people[slot].umbrella.clear);
    return crowd;
  }

  get ready(): boolean {
    return this.movers.ready;
  }
  set show(on: boolean) {
    this.movers.show = on;
  }
  destroy(): void {
    this.movers.destroy();
  }
  settle(lon: number, lat: number, height: number): void {
    this.movers.settle(lon, lat, height);
  }

  /** Shows everybody where they are now, except for somebody right in front of the eyes of the player. `place` turns metres of the street net into those of the shaders. */
  update(dt: number, strollers: Stroller[], player: { x: number; y: number }, place: (x: number, y: number, z: number) => [number, number, number], roofs: Roofs): void {
    const { movers, bodies } = this;
    const { values } = movers;
    movers.follow(shared.player);
    for (let slot = 0; slot < this.count; slot++) {
      const one = strollers[slot];
      if (!one || one.out || one.share <= 0) {
        movers.take(slot);
        continue;
      }
      const spot = place(one.x, one.y, one.z);
      const at = movers.put(slot, ...spot, one.heading);
      const [body, away] = [bodies[slot], hypot(one.x - player.x, one.y - player.y)];
      const last = body.phase;
      this.move(dt, one, body, at, slot, roofs.over(...spot));
      if (away < HEARD && body.walks > 0.5 && Math.floor(2 * body.phase) !== Math.floor(2 * last) && this.landed.length < 40) this.landed.push({ who: slot, time: shared.time });
      values[at + 23] = one.share * clamp((away - 0.24) / 0.16, 0, 1);
    }
    movers.send();
  }

  private move(dt: number, one: Stroller, body: Body, at: number, slot: number, roofed: boolean): void {
    const { values } = this.movers;
    const person = this.people[slot];
    const { own, side } = body;
    const { time } = shared;
    const speed = one.speed / (person.tall / BONES.tall);
    const gown = person.folk === "kimono";
    // Who hurries makes quicker steps, but not longer ones.
    const stride = Math.min(1.5, 0.55 + 0.6 * speed) * (gown ? 0.72 : 1);
    body.phase = share(body.phase + (speed * dt) / stride);
    body.walks += (clamp((speed - 0.06) / 0.4, 0, 1) - body.walks) * Math.min(1, dt * 7);
    const { walks } = body;
    const much = clamp(0.35 + speed * 0.5, 0.35, 1.1) * (gown ? 0.62 : 1);
    const [t, u] = [body.phase, share(body.phase + 0.5)];

    // Everybody opens the umbrella a little sooner or later, and in snow only some do.
    const falls = Math.max(shared.rain, own < 0.55 ? shared.flakes * 0.8 : 0);
    body.umbrella = !roofed && person.folk !== "worker" && falls > (body.umbrella ? 0.08 : 0.16 + 0.2 * own);
    const phone = one.doing === "phone" && !body.umbrella;

    // ---- Legs. Who stands has the weight on one leg, and shifts it now and then.
    const shift = Math.sin(time * (0.16 + 0.1 * own) + own * 40);
    const rests = ease(clamp(0.5 + 1.6 * shift, 0, 1)) * 2 - 1;
    const feet = [t, u].map((when, i): Foot => {
      const s = i ? -1 : 1;
      const free = Math.max(0, -s * rests);
      const [ahead, high, up] = stepping(when, stride, much);
      return [mix(0.015 * s * side + 0.05 * free, ahead, walks), mix(ankle, high, walks), up * walks];
    });
    let high = hip - mix(0.006, 0.026 + 0.015 * Math.cos(2 * TURN * (t - 0.06)), walks);
    for (const [ahead, z] of feet) high = Math.min(high, z + Math.sqrt((2 * BONE * 0.997) ** 2 - ahead * ahead));
    const sway = mix(0.022 * rests, 0.017 * Math.sin(TURN * (t - 0.06)), walks);
    feet.forEach(([ahead, z, up], i) => {
      const s = i ? -1 : 1;
      const long = Math.min(2 * BONE * 0.9995, hypot(ahead, high - z));
      const bend = Math.acos(clamp((long * long) / (2 * BONE * BONE) - 1, -1, 1));
      // Feet come down closer to the middle than the hips are wide.
      values.set([Math.atan2(ahead, high - z) + bend / 2, bend, up, s * mix(0.012, gown ? -0.06 : -0.048, walks)], at + 4 + i * 4);
    });

    // ---- Trunk
    const swing = Math.cos(TURN * (u - 0.03));
    const amount = clamp(speed / 1.3, 0, 1.25) * walks;
    body.lean += ((phone ? 0.05 : 0.015) + 0.035 * amount + (person.folk === "old" ? 0.12 : 0) + 0.46 * one.bow - body.lean) * Math.min(1, dt * (one.bow ? 5.5 : 4));
    values[at] = high - hip;
    values[at + 1] = sway;
    values[at + 2] = body.lean + 0.006 * Math.sin(time * 1.5 + own * 30);
    values[at + 3] = -0.1 * amount * swing;

    // ---- Arms
    const bagged = person.bag?.kind === "brief" || person.bag?.kind === "tote";
    const arm = (s: number): Arm => {
      const forward = s > 0 ? swing : -swing;
      if (s < 0 && body.umbrella) return [0.4 + 0.02 * swing * amount, 0.1, 1.68, 0.36];
      if (s < 0 && phone) return [0.34, 0.08, 1.78, 0.5];
      const bag = s > 0 && bagged;
      if (one.wave && s > 0 !== bagged) return [0.62, 0.5, 2.02, -0.25 + 0.34 * Math.sin(time * 9.5)];
      // In a bow, the hands stay at the seams.
      if (one.bow && !bag) return [0.05, 0.045, 0.12, 0.2];
      if (one.doing === "talk" && !bag) {
        // Hands speak, too, but not all the time.
        const says = Math.max(0, Math.sin(time * 0.55 + own * 50 + s)) * Math.max(0, Math.sin(time * 0.21 + own * 20));
        return [0.05 + 0.35 * says, 0.1 + 0.1 * says, 0.25 + 1.15 * says + 0.25 * says * Math.sin(time * 4.2 + s), 0.3 + 0.3 * says];
      }
      const free = bag ? 0.3 : gown ? 0.35 : 1;
      return [0.04 + 0.36 * amount * forward * free, bag ? 0.05 : 0.07, bag ? 0.06 : gown ? 0.75 : 0.2 + (0.12 + 0.22 * Math.max(0, forward)) * amount, gown ? 0.7 : 0.3];
    };
    // An arm that just swings needs no easing. One that lifts something does.
    const quick = Math.min(1, dt * 9);
    [body.left, body.right].forEach((now, i) => {
      const to = arm(i ? -1 : 1);
      for (let k = 0; k < 4; k++) now[k] += (to[k] - now[k]) * quick;
      values.set(now, at + 12 + i * 4);
    });

    // ---- Head
    const glance = one.doing === "walk" ? 0.12 * Math.sin(time * 0.4 + own * 60) : 0.3 * Math.sin(time * 0.31 + own * 60) * Math.sin(time * 0.17 + own * 9);
    const says = one.doing === "talk" ? 0.07 * Math.max(0, Math.sin(time * 2.3 + own * 11)) : 0;
    const to = [phone ? 0.05 : clamp(one.look + glance, -1.15, 1.15), (phone ? 0.46 : 0.02) + one.nod + 0.16 * one.bow + says, 0.04 * Math.sin(time * 0.37 + own * 33)];
    for (let k = 0; k < 3; k++) body.head[k] += (to[k] - body.head[k]) * Math.min(1, dt * 4.5);
    values.set(body.head, at + 20);
    values[at + 25] = (body.umbrella ? 1 : 0) + (phone ? 2 : 0);
  }
}

/** As many of each kind as their shares say, in random order. */
function deal(random: Random, folks: Folks, count: number): Folk[] {
  const all = Object.entries(folks) as [Folk, number][];
  const total = all.reduce((sum, [, much]) => sum + much, 0);
  const cards = all.flatMap(([folk, much]) => Array.from({ length: Math.round((much / total) * count) }, () => folk));
  while (cards.length < count) cards.push("casual");
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards.slice(0, count);
}
