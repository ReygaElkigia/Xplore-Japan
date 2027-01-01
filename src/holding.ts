import { Axis, Cartesian3, Cartesian4, Matrix3, Matrix4, Model, type PerspectiveFrustum, type Scene } from "cesium";
import { type Gait, soft } from "./gait";
import { type Grip, holdOf } from "./grip";
import { clearShader, heldShader } from "./held-shader";
import { type Held, shapeOf } from "./held-shapes";
import { type Food, isDrink, isFood, type Item, itemOf } from "./items";
import type { P3 } from "./mesh";
import { beside, blend, both, clamp, placed, plus, type Pose, REST, turn, unit, Y } from "./pose";
import { OWN_LIGHT } from "./shaders";
import { moves } from "./shadow-maps";
import { shared } from "./shared";
import { cross } from "./shell";
import type { SoundName } from "./sound-makers";

/** Where a thing is, seen from the eyes: x ahead, y to the left and z up. */
interface Spot {
  at: P3;
  /** Where its top and its far side point. */
  up: P3;
  far: P3;
  /** How much of the way up and down it goes along with the eyes. */
  follows: number;
}
const DRINK: Spot = { at: [0.42, -0.165, -0.17], up: [-0.08, 0.1, 0.99], far: [1, -0.12, 0], follows: 0.3 };
const SNACK: Spot = { at: [0.36, -0.13, -0.135], up: [-0.1, 0.12, 0.98], far: [1, -0.2, 0], follows: 0.3 };
const SPOTS: Record<string, Spot> = {
  umbrella: { at: [0.23, -0.17, -0.385], up: [-0.06, 0.12, 0.99], far: [1, 0, 0], follows: 0 },
  // Held like the police do, next to the shoulder, with the light below the hand.
  torch: { at: [0.36, -0.205, -0.15], up: [0.985, 0.09, 0.03], far: [0, 0.2, 1], follows: 0.92 },
  phone: { at: [0.37, -0.105, -0.13], up: [0.3, 0.02, 0.95], far: [0.93, -0.22, -0.3], follows: 0.45 },
  boat: { at: [0.4, -0.1, -0.17], up: [-0.3, 0.03, 0.95], far: [1, 0.1, 0], follows: 0.25 },
  skewer: { ...SNACK, at: [0.37, -0.15, -0.175], up: [-0.2, 0.35, 0.9] },
  cone: { ...SNACK, at: [0.38, -0.135, -0.185] },
};
/** The phone when one looks at it closely. */
const CLOSER: Spot = { at: [0.25, -0.012, -0.012], up: [0.16, 0, 0.98], far: [0.98, -0.02, -0.16], follows: 0.85 };
const spotOf = (item: Item | Food): Spot => SPOTS[isFood(item) ? item.shape : item.id] ?? (isFood(item) && isDrink(item) ? DRINK : SNACK);
const poseAt = ({ at, up, far }: Spot): Pose => {
  const z = unit(up);
  const x = beside(far, z);
  return placed([0, 0, 0], at, x, cross(z, x), z);
};
/** From the middle of the hand to the top of what one drinks from. */
const TOPS: Partial<Record<Food["shape"], number>> = { bottle: 0.09, can: 0.058, cup: 0.066 };
/** At the mouth, just below what one sees. A drink is tipped, more and more as it gets empty. */
function mouth({ shape }: Food, left: number): Pose {
  const top = TOPS[shape];
  if (!top) return poseAt(shape === "boat" ? { at: [0.26, -0.04, -0.13], up: [-0.2, 0, 1], far: [1, 0, 0], follows: 0 } : { at: [0.17, -0.02, -0.105], up: [-0.6, 0.1, 0.8], far: [0.8, 0, 0.6], follows: 0 });
  const tip = 0.35 + 0.35 * (1 - left);
  const out = unit([Math.cos(tip), -0.1, Math.sin(tip)]);
  return poseAt({ at: plus([0.06, -0.01, -0.15 + (0.09 - top) * 0.9], out, top), up: [-out[0], -out[1], -out[2]], far: [0, 0, 1], follows: 0 });
}

/** Seconds to lift something up, and to let the hand sink again. */
const [LIFT, SINK] = [0.5, 0.28];
/** Seconds for a sip or a bite, and when in that time it is taken. */
const [ENJOY, SIP] = [1.7, 0.95];

interface Made {
  item: Item | Food;
  models: Model[];
}

/** What the player holds in the right hand: it comes up, is used, and goes away again. */
export class Holding {
  /** What the player wants in the hand. */
  item?: Item | Food;
  /** The torch is on. */
  lit = true;
  /** The phone is close to the eyes. */
  close = false;
  /** Told when a sip or a bite is taken. Returns how much is left. */
  onEnjoy: (item: Food) => number = () => 0;
  /** Told what one hears of it, and after how many seconds. */
  onSound: (name: SoundName, after?: number) => void = () => {};
  private readonly solid = heldShader();
  private readonly clear = clearShader();
  private readonly made = new Map<string, Promise<Made>>();
  private readonly state = new Cartesian3(1, 0, 0);
  /** What is in the hand, how far it is up, and what else it does. */
  private now?: Made;
  private share = 0;
  private open = 1;
  private opens = false;
  private closer = 0;
  private wet = 0;
  private spin = 0;
  private spins = 0;
  private lamp = 0;
  private enjoys = -1;
  private taken = false;
  private left = 1;
  private lagX = 0;
  private lagY = 0;
  private view?: { yaw: number; pitch: number };
  private readonly turned = new Matrix4();
  private readonly way = new Cartesian3();

  constructor(private readonly scene: Scene) {}

  // ---- Models
  /** The models of something with so much of it left. */
  private make(item: Item | Food, left: number): Promise<Made> {
    const key = `${item.id} ${left}`;
    let made = this.made.get(key);
    if (!made) {
      this.made.set(key, (made = this.load(item, left)));
      made.catch(() => this.made.delete(key));
    }
    return made;
  }
  private async load(item: Item | Food, left: number): Promise<Made> {
    const { solid, clear }: Held = shapeOf(item, left);
    const add = async (mesh: typeof solid, customShader: typeof this.solid) => {
      const url = URL.createObjectURL(mesh.toFile());
      try {
        const model = this.scene.primitives.add(await Model.fromGltfAsync({ url, customShader, upAxis: Axis.Z, forwardAxis: Axis.X, allowPicking: false, show: false, ...OWN_LIGHT })) as Model;
        moves(model, 2, true);
        if (!model.ready) await new Promise<void>((done, failed) => {
          model.readyEvent.addEventListener(() => done());
          model.errorEvent.addEventListener((err: unknown) => failed(err));
        });
        return model;
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    const models = await Promise.all([add(solid, this.solid), ...(clear ? [add(clear, this.clear)] : [])]);
    return { item, models };
  }
  /** Lets go of what is not used any more. The umbrella stays, with the shaders that all the others need, too. */
  private tidy(): void {
    const { item, left } = this;
    for (const [key, made] of this.made) {
      const [id, many] = key.split(" ");
      const next = item && isFood(item) ? left - 1 / item.goes : left;
      if (id === "umbrella" || (id === item?.id && (+many === left || Math.abs(+many - next) < 0.01))) continue;
      this.made.delete(key);
      void made.then(({ models }) => {
        for (const model of models) this.scene.primitives.remove(model);
      });
    }
  }

  /** Makes the first models, once, so that their shaders are ready before anybody takes something out. */
  async build(): Promise<void> {
    this.first ??= (await this.make(itemOf("umbrella"), 1)).models;
  }
  private first?: Model[];
  /** Shows them in front of the camera, for as long as the loading screen covers that. */
  warm(on: boolean): void {
    const { positionWC, directionWC } = this.scene.camera;
    const at = Cartesian3.add(positionWC, Cartesian3.multiplyByScalar(directionWC, 1.5, this.way), this.way);
    for (const model of this.first ?? []) {
      Matrix4.fromTranslation(at, model.modelMatrix);
      model.show = on;
    }
  }

  // ---- What the player does
  /** Takes something into the hand, or puts away what is there. */
  take(item?: Item | Food, left = 1): void {
    this.item = item;
    this.left = left;
    this.close = false;
    if (item) void this.make(item, left).catch(console.error);
  }
  /** Lowers the hand at once, such as for a trip. What one wants in it comes up again afterwards. */
  lower(): void {
    this.share = 0;
    this.hide();
  }
  /** Whether it is up, so that one can use it. */
  get up(): boolean {
    return !!this.item && this.now?.item === this.item && this.share > 0.85 && this.enjoys < 0;
  }
  /** Uses what is in the hand. */
  use(): void {
    const { item } = this;
    if (!item || !this.up) return;
    if (isFood(item)) {
      this.enjoys = 0;
      this.taken = false;
      const fresh = this.left === 1 && (item.shape === "can" || item.shape === "bottle");
      if (fresh) this.onSound(item.shape === "can" ? "canOpens" : "capOpens");
      this.onSound(isDrink(item) ? "sip" : "bite", 0.62);
      const next = this.left - 1 / item.goes;
      if (next > 0.01) void this.make(item, Math.round(next * item.goes) / item.goes).catch(console.error);
    } else if (item.id === "umbrella") this.spins = 1;
    else if (item.id === "torch") {
      this.lit = !this.lit;
      this.onSound("click");
    } else if (item.id === "phone") this.close = !this.close;
  }
  /** What a click does with it. */
  get does(): string {
    const { item } = this;
    if (!item) return "";
    if (isFood(item)) return isDrink(item) ? "Drink" : "Eat";
    return item.id === "umbrella" ? "Spin" : item.id === "torch" ? (this.lit ? "Turn off" : "Turn on") : item.id === "phone" ? (this.close ? "Lower" : "Look closer") : "";
  }
  /** Metres from the eyes to where the picture starts. Something at the mouth is closer than anything else. */
  get near(): number {
    return this.enjoys >= 0 ? 0.08 : 0.15;
  }
  /** 1 below an open umbrella. */
  get covered(): number {
    return this.now?.item.id === "umbrella" ? this.share * this.open : 0;
  }

  // ---- In every frame
  private readonly grip_: Grip = { hold: holdOf("umbrella"), thing: REST, share: 0 };
  /** Says how the arm has to reach for it. `room` gives the metres to a wall ahead. */
  update(dt: number, yaw: number, pitch: number, { phase, speed, stands }: Gait, room: () => number): Grip | undefined {
    // The hand has to go down before something else can come up.
    const same = this.now && this.item === this.now.item;
    if (!same && this.share > 0) this.share = Math.max(0, this.share - dt / SINK);
    if (!same && this.share === 0) this.swap();
    if (this.now && same) this.share = Math.min(1, this.share + dt / LIFT);
    const { now, view } = this;
    this.view = { yaw, pitch };
    this.rest(dt);
    if (!now) return;

    const { item } = now;
    const spot = spotOf(item);
    let thing = poseAt(spot);
    let { follows } = spot;
    if (item.id === "phone") {
      this.closer = clamp(this.closer + (this.close ? dt : -dt) / 0.35);
      const near = soft(0, 1, this.closer);
      thing = blend(thing, poseAt(CLOSER), near);
      follows += (CLOSER.follows - follows) * near;
    }
    if (isFood(item) && this.enjoys >= 0) {
      this.enjoys += dt;
      const t = this.enjoys;
      thing = blend(thing, mouth(item, this.left), soft(0, 0.62, t) * soft(ENJOY, ENJOY - 0.55, t));
      if (t > SIP && !this.taken) {
        this.taken = true;
        const left = this.onEnjoy(item);
        if (left > 0) this.left = left;
        else this.item = undefined;
        if (left > 0) void this.exchange();
      }
      if (t > ENJOY) this.enjoys = -1;
    }
    // It swings with the steps, and comes a little late when one turns.
    if (view && dt > 0) {
      const wide = Math.atan2(Math.sin(yaw - view.yaw), Math.cos(yaw - view.yaw));
      const share = Math.min(1, dt * 9);
      this.lagX += (clamp((wide / dt) * 0.012, -0.03, 0.03) - this.lagX) * share;
      this.lagY += (clamp(((pitch - view.pitch) / dt) * 0.01, -0.02, 0.02) - this.lagY) * share;
    }
    // On a phone held upright, one sees less at the sides.
    thing[7] *= Math.min(1, 0.3 + 0.7 * ((this.scene.camera.frustum as PerspectiveFrustum).aspectRatio ?? 1));
    // Close to a wall one pulls it in.
    const tight = 1 - 0.45 * soft(0.95, 0.5, room());
    const [beat, walks] = [phase * Math.PI * 2, soft(0.1, 1.3, speed) * stands];
    const shift: P3 = [thing[3] * tight, thing[7] - this.lagX + Math.sin(beat) * 0.007 * walks, thing[11] - this.lagY - Math.cos(2 * beat - 0.6) * 0.008 * walks];
    [thing[3], thing[7], thing[11]] = shift;
    thing = both(turn(REST, [0, 0, 0], Y, -pitch * follows), thing);
    Object.assign(this.grip_, { hold: holdOf(item.id, isFood(item) ? item.shape : undefined), thing, share: soft(0, 1, this.share) });
    return this.grip_;
  }

  /** The umbrella opens, dries and spins, and the torch gets bright. */
  private rest(dt: number): void {
    const { state, now } = this;
    const id = now?.item.id;
    const opens = id === "umbrella" && this.item?.id === "umbrella" && this.share > 0.45;
    if (opens !== this.opens) this.onSound((this.opens = opens) ? "opens" : "closes");
    if (id === "umbrella") {
      this.open = clamp(this.open + (opens ? dt / 0.32 : -dt / 0.2));
      this.wet = clamp(this.wet + (shared.rain > 0.03 && this.open > 0.5 ? dt * (0.1 + 0.4 * shared.rain) : -dt * 0.045));
    } else this.wet = Math.max(0, this.wet - dt * 0.045);
    if (this.spins > 0) {
      this.spins = Math.max(0, this.spins - dt / 1.5);
      this.spin += dt * 11 * soft(0, 0.6, this.spins);
    }
    this.lamp += ((id === "torch" && this.lit && this.share > 0.5 ? 1 : 0) - this.lamp) * Math.min(1, dt * 22);
    // It snaps open, a little too far at first.
    const t = this.open;
    const open = id === "umbrella" ? (t < 1 ? 1 - (1 - t) ** 3 : 1) : 1;
    if (state.x === open && state.y === this.lamp && state.z === this.wet) return;
    Cartesian3.fromElements(open, this.lamp, this.wet, state);
    this.solid.setUniform("u_state", state);
    this.clear.setUniform("u_state", state);
  }

  private hide(): void {
    for (const model of this.now?.models ?? []) model.show = false;
    this.now = undefined;
    this.enjoys = -1;
    this.lamp = 0;
    shared.torch.w = 0;
  }
  /** The hand is out of sight: what it had is gone, and the next thing is there as soon as it is made. */
  private swap(): void {
    if (this.now) this.hide();
    const { item, left } = this;
    this.tidy();
    if (!item) return;
    const wanted = this.make(item, left);
    void wanted.then((made) => {
      if (this.item !== item || this.now) return;
      this.now = made;
      this.open = 0;
      this.closer = 0;
      this.spin = 0;
    }, console.error);
  }
  /** There is a bit less of it in the hand. */
  private async exchange(): Promise<void> {
    const { item, left, now } = this;
    if (!item) return;
    const next = await this.make(item, left);
    if (this.now !== now || this.item !== item) return;
    for (const model of now?.models ?? []) model.show = false;
    this.now = next;
    this.tidy();
  }

  /** Puts it to where the hand is, on Earth. */
  follow(held: Matrix4): void {
    const { now, turned, scene } = this;
    if (!now) return;
    for (const model of now.models) {
      Matrix4.clone(held, model.modelMatrix);
      if (now.item.id === "umbrella" && this.spin) Matrix4.multiply(held, Matrix4.fromRotation(Matrix3.fromRotationZ(this.spin), turned), model.modelMatrix);
      model.show = this.share > 0;
    }
    if (now.item.id !== "torch") return;
    // Where the light goes, as the camera sees it.
    const { x, y, z } = Matrix4.multiplyByPointAsVector(scene.camera.viewMatrix, Matrix4.multiplyByPointAsVector(held, Cartesian3.UNIT_Z, this.way), this.way);
    Cartesian4.fromElements(x, y, z, this.lamp, shared.torch);
  }
}
