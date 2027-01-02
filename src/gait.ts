import { hypot } from "./shapes";

/** Where someone goes, in metres of the street net, with angles in radians to the left of east. */
export interface Going {
  x: number;
  y: number;
  /** Height of the ground below them. */
  z: number;
  vx: number;
  vy: number;
  /** Where they look. */
  view: number;
  /** Nothing below their feet. */
  flies: boolean;
  /** Where a seat looks while they are on it, in radians. */
  seat?: number;
}

const TAU = Math.PI * 2;
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
export const soft = (from: number, to: number, x: number) => ease(clamp((x - from) / (to - from)));
/** An angle from half a turn to the right to half a turn to the left. */
export const wrap = (a: number) => a - TAU * Math.round(a / TAU);

/** From the ankle, the ball of the foot is ahead on the ground, and the heel behind. */
const BALL = 0.135;
const HEEL = 0.06;
export const ANKLE = 0.088;
/** Half the distance between the feet of someone who stands. */
const APART = 0.095;

/** One foot. It stays where it was put down until its next step. */
export class Foot {
  /** The spot below the ankle when the foot lies flat, and which way it points. */
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** Radians that the toes point up. */
  pitch = 0;
  /** How far through its step it is, from 0 to 1, when it is in the air. */
  step?: number;
  /** Metres that it is lifted over the way it goes. */
  private lift = 0;
  private from = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lift: 0 };

  /** `side` is -1 for the right foot and 1 for the left one. */
  constructor(readonly side: number) {}

  /** Where the ankle is, seen from the spot of the foot: ahead of it, and over it. It turns about the heel or the ball. */
  get ankle(): [ahead: number, high: number] {
    const [c, s] = [Math.cos(this.pitch), Math.sin(this.pitch)];
    const pivot = this.pitch >= 0 ? -HEEL : BALL;
    return [pivot - pivot * c - ANKLE * s, -pivot * s + ANKLE * c + this.lift];
  }

  put(x: number, y: number, z: number, yaw: number): void {
    Object.assign(this, { x, y, z, yaw, step: undefined, lift: 0 });
  }
  raise(): void {
    const { x, y, z, yaw, pitch, lift } = this;
    this.from = { x, y, z, yaw, pitch, lift };
    this.step = 0;
  }
  /** On its way to a spot, at a share of its step. `runs` is 0 for a walk, and 1 for a run. */
  swing(t: number, x: number, y: number, z: number, yaw: number, much: number, runs: number, forward: number): void {
    const { from } = this;
    this.step = t;
    const e = ease(t);
    this.x = mix(from.x, x, e);
    this.y = mix(from.y, y, e);
    this.yaw = from.yaw + wrap(yaw - from.yaw) * ease(clamp(t * 1.3));
    // Up first and then ahead, or the toes would go through a kerb.
    this.z = z > from.z ? mix(from.z, z, soft(0, 0.55, t)) : mix(from.z, z, soft(0.45, 1, t));
    const up = Math.sin(Math.PI * t ** 0.82);
    this.lift = from.lift * (1 - e) + up * mix(0.035 + 0.045 * much, 0.36, runs) + 0.03 * Math.abs(z - from.z) * up;
    // The heel comes up behind, the foot swings through flat, and lands on the heel.
    const [kick, land] = [mix(-0.5 * much, -1.25, runs) * Math.max(0.2, forward), mix(0.33 * much, 0.06, runs) * Math.max(0, forward)];
    this.pitch = t < 0.3 ? mix(from.pitch, Math.min(from.pitch, kick), soft(0, 0.3, t)) : mix(Math.min(from.pitch, kick), land, soft(0.3, 0.92, t));
  }
  /** In the air, when the player jumps. */
  hang(dt: number, x: number, y: number, z: number, yaw: number): void {
    const share = 1 - Math.exp(-dt * 11);
    this.step ??= 0;
    this.x += (x - this.x) * share;
    this.y += (y - this.y) * share;
    this.z += (z - this.z) * Math.min(1, share * 2.4);
    this.yaw += wrap(yaw - this.yaw) * share;
    this.pitch += (-0.55 - this.pitch) * share;
    this.lift *= 1 - share;
  }
}

/** The steps of someone who goes wherever they like: where each foot is, and how the body moves with them. */
export class Gait {
  /** Goes from 0 to 1 with every two steps. The right heel comes down at 0, the left one at 0.5. */
  phase = 0;
  /** Which way the hips point. */
  facing = 0;
  readonly feet: [right: Foot, left: Foot] = [new Foot(-1), new Foot(1)];
  /** Metres per second, without jumps from one frame to the next. */
  speed = 0;
  /** 0 when standing or walking slowly, and 1 when running. */
  runs = 0;
  /** How deep the knees give in after a jump, in metres. */
  squat = 0;
  /** 1 on the ground, and 0 in the air. */
  stands = 1;
  private sinks = 0;
  private falls = 0;
  private turns = false;
  private went = false;

  /** Puts both feet on the ground below somebody who stands. */
  enter({ x, y, z, view }: Going, ground: (x: number, y: number) => number): void {
    this.facing = view;
    this.speed = this.runs = this.squat = this.sinks = 0;
    this.went = this.turns = false;
    for (const foot of this.feet) {
      const [a, b] = this.stand(foot, x, y);
      foot.pitch = 0;
      foot.put(a, b, ground(a, b) || z, view + foot.side * 0.12);
    }
  }

  /** Where a foot is when one stands: a little behind the eyes. */
  private stand({ side }: Foot, x: number, y: number, ahead = -0.06): [number, number] {
    const [c, s] = [Math.cos(this.facing), Math.sin(this.facing)];
    const out = side * APART;
    const far = ahead - side * 0.025;
    return [x + c * far - s * out, y + s * far + c * out];
  }

  /** On a seat: the feet stand side by side ahead of it. */
  private rest(dt: number, { x, y }: Going, seat: number, ground: (x: number, y: number) => number): void {
    this.speed = this.runs = 0;
    this.went = this.turns = false;
    this.facing += wrap(seat - this.facing) * (1 - Math.exp(-dt * 9));
    this.feet.forEach((foot, i) => this.settle(dt, foot, this.feet[1 - i], x, y, ground, 0.4));
  }

  update(dt: number, going: Going, ground: (x: number, y: number) => number): void {
    const { x, y, z, vx, vy, view, flies, seat } = going;
    if (seat !== undefined) return this.rest(dt, going, seat, ground);
    const speed = hypot(vx, vy);
    this.speed += (speed - this.speed) * Math.min(1, dt * 12);
    this.runs = soft(3.1, 5.6, this.speed);
    const moves = speed > 0.32 && !flies;
    const way = Math.atan2(vy, vx);

    // ---- The hips turn to where one goes. When standing, the feet stay until one looks far to the side.
    const off = wrap(way - view);
    const back = Math.abs(off) > 1.95;
    const aside = wrap(view - this.facing);
    if (Math.abs(aside) > 0.75) this.turns = true;
    if (Math.abs(aside) < 0.08) this.turns = false;
    const hips = moves ? view + clamp(back ? wrap(off + Math.PI) : off, -1.05, 1.05) : this.turns ? view : this.facing;
    this.facing += wrap(hips - this.facing) * (1 - Math.exp(-dt * 9));
    const twist = wrap(this.facing - view);
    if (Math.abs(twist) > 1.25) this.facing = view + Math.sign(twist) * 1.25;

    // ---- After a jump
    if (flies) this.falls = Math.max(this.falls, 0.01);
    else if (this.falls) {
      this.sinks = 0.9;
      this.falls = 0;
      for (const foot of this.feet) foot.put(foot.x, foot.y, ground(foot.x, foot.y), foot.yaw);
    }
    this.stands += ((flies ? 0 : 1) - this.stands) * Math.min(1, dt * 14);
    this.sinks += (-190 * this.squat - 19 * this.sinks) * dt;
    this.squat = clamp(this.squat + this.sinks * dt, -0.02, 0.16);
    if (flies) {
      this.went = false;
      const [c, s] = [Math.cos(this.facing), Math.sin(this.facing)];
      for (const foot of this.feet) {
        const [a, b] = [-0.02 - foot.side * 0.13, foot.side * 0.1];
        foot.hang(dt, x + c * a - s * b, y + s * a + c * b, z + 0.06 + 0.05 * foot.side, this.facing + foot.side * 0.1);
      }
      return;
    }

    // ---- Steps
    const stride = 0.82 + 0.41 * speed;
    const stance = clamp(0.9 / stride, 0.2, 0.62);
    const much = clamp(0.4 + speed * 0.4, 0.4, 1.1);
    const forward = Math.cos(wrap(way - this.facing));
    if (moves) {
      if (!this.went) {
        // The foot that is further behind goes first.
        const [a, b] = this.feet.map((foot) => (foot.x - x) * vx + (foot.y - y) * vy);
        this.phase = a < b ? stance : stance + 0.5;
      }
      this.phase = (this.phase + (speed * dt) / stride) % 1;
    }
    this.went = moves;
    this.feet.forEach((foot, i) => {
      if (!moves) return this.settle(dt, foot, this.feet[1 - i], x, y, ground);
      const own = (this.phase + i * 0.5) % 1;
      /** Where it comes down, a little ahead of where the body will be by then. */
      const landing = (): [number, number, number, number] => {
        const time = ((own < stance ? -own : 1 - own) * stride) / speed;
        const far = 0.42 * stance * stride;
        const [c, s] = [Math.cos(this.facing), Math.sin(this.facing)];
        const out = foot.side * mix(0.082, 0.05, this.runs);
        const [a, b] = [x + vx * time + (vx / speed) * far - s * out - c * 0.07, y + vy * time + (vy / speed) * far + c * out - s * 0.07];
        return [a, b, ground(a, b), this.facing + foot.side * 0.1];
      };
      if (own < stance) {
        if (foot.step !== undefined) foot.put(...landing());
        const t = own / stance;
        const [strike, push] = [mix(0.33 * much, 0.06, this.runs) * Math.max(0, forward), -mix(0.75, 0.95, this.runs) * much * Math.max(0.15, forward)];
        foot.pitch = t < 0.18 ? strike * (1 - t / 0.18) : t < 0.42 ? 0 : push * ease((t - 0.42) / 0.58);
        // Someone who turns on the spot, or is pushed aside, takes their foot along.
        if (hypot(foot.x - x, foot.y - y) > 0.95) foot.put(...landing());
      } else {
        if (foot.step === undefined) foot.raise();
        foot.swing((own - stance) / (1 - stance), ...landing(), much, this.runs, forward);
      }
    });
  }

  /** Brings a foot to where it belongs when one stands, one after the other. */
  private settle(dt: number, foot: Foot, other: Foot, x: number, y: number, ground: (x: number, y: number) => number, ahead?: number): void {
    const [a, b] = this.stand(foot, x, y, ahead);
    const yaw = this.facing + foot.side * 0.12;
    if (foot.step === undefined) {
      foot.pitch *= Math.exp(-dt * 12);
      const wrong = hypot(foot.x - a, foot.y - b) + 0.22 * Math.abs(wrap(foot.yaw - yaw));
      if (wrong < 0.11 || other.step !== undefined) return;
      foot.raise();
    }
    const t = Math.min(1, foot.step! + dt / 0.27);
    if (t >= 1) {
      foot.pitch = 0;
      foot.put(a, b, ground(a, b), yaw);
    } else foot.swing(t, a, b, ground(a, b), yaw, 0.25, 0, 0.3);
  }
}
