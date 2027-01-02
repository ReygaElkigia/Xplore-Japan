import { Axis, BoundingSphere, Cartesian3, Cartesian4, Matrix3, Matrix4, Model, type Scene, Transforms } from "cesium";
import type { MadeBody } from "./body.worker";
import { Bone, BONES, FINGERS, handToBody, JOINTS, SIDE, wayToBody } from "./body-shape";
import { bodyShader } from "./body-shader";
import { type Foot, Gait, type Going, soft, wrap } from "./gait";
import type { Grip } from "./grip";
import type { P3, Span } from "./mesh";
import { drawOnly, joined } from "./parts";
import { aimed, back, beside, between, blend, both, clamp, column, dot, hung, mirrored, mix, moved, placed, plus, type Pose, put, REST, turn, unit, X, Y, Z } from "./pose";
import { OWN_LIGHT } from "./shaders";
import { moves } from "./shadow-maps";
import { hypot } from "./shapes";
import { shareList } from "./shared";
import { cross, minus } from "./shell";
import { EYE, LOW } from "./walker";

const onLeft = ([x, y, z]: P3): P3 => [x, -y, z];

const flip = ([x, y, z]: P3): P3 => [-x, -y, -z];

const UPPER = JOINTS.shoulder[2] - JOINTS.elbow[2];
const LOWER = JOINTS.elbow[2] - JOINTS.wrist[2];
const THIGH = JOINTS.hip[2] - JOINTS.knee[2];
const SHIN = JOINTS.knee[2] - JOINTS.ankle[2];

/** How an arm is held, in radians. */
interface Arm {
  forward: number;
  out: number;
  /** How far the forearm points to the middle when the elbow is bent. */
  inward: number;
  elbow: number;
  /** The palm turns to the ground. */
  twist: number;
  /** 0 for a hand at rest, and 1 for a loose fist. */
  fist: number;
}
/** On a seat, the hands lie on the lap. */
const LAP: Arm = { forward: 0.28, out: 0.1, inward: 0.2, elbow: 0.76, twist: 0.95, fist: 0 };

/** How far each finger is bent at its three joints, for a hand at rest and for a fist, and how far it goes aside from where it was modelled. */
const CURL: [rest: P3, fist: P3, aside: number][] = [
  [[0.12, 0.22, 0.28], [0.42, 0.5, 0.65], -0.3],
  [[0.3, 0.42, 0.24], [0.95, 1.2, 0.6], -0.08],
  [[0.38, 0.5, 0.3], [1.1, 1.3, 0.65], 0.0],
  [[0.46, 0.55, 0.32], [1.15, 1.3, 0.65], 0.08],
  [[0.52, 0.55, 0.32], [1.15, 1.25, 0.6], 0.18],
];

/** The parts that one can see of oneself. Each is inside a ball around a spot that goes along with a bone. */
const SEEN: [part: string, bone: number, middle: P3, radius: number][] = [
  ["hands", Bone.hand, [0.02, -0.19, 0.8], 0.19],
  ["sleeves", Bone.upper, JOINTS.elbow, 0.37],
  ["legs", Bone.thigh, JOINTS.knee, 0.55],
  ["shoes", Bone.foot, [0.05, -0.1, 0.05], 0.19],
];
interface Seen {
  span: Span;
  bone: number;
  middle: P3;
  ball: BoundingSphere;
}
/** The whole player. */
const HULL = 1.1;

/** How the bones of an arm lie, seen from the body. */
interface Bones {
  upper: Pose;
  lower: Pose;
  wrist: Pose;
  hand: Pose;
}

/** Where the player looks, on top of where they go. */
export interface Looking extends Going {
  /** Radians up. */
  pitch: number;
  /** Metres that their hips are lower than when standing, as on a seat. */
  low: number;
}

/** What the player sees of themselves: hands, sleeves, legs and shoes, and their shadow on the street. */
export class Body {
  readonly gait = new Gait();
  /** Metres that the head goes to the left and up with each step. */
  readonly nod = { left: 0, up: 0 };
  private readonly rows = Array.from({ length: BONES * 3 }, () => new Cartesian4());
  private model?: Model;
  private seen: Seen[] = [];
  private readonly hull = new BoundingSphere(undefined, HULL);
  private built?: Promise<void>;
  /** Height of the hips over the ground. */
  private high = JOINTS.hip[2];
  private time = 0;
  private down = 0;
  /** Seconds since one began to look at one's hands. */
  private looks = 0;
  private readonly turned = new Matrix4();
  /** Where on Earth the thing in the right hand is. */
  readonly held = new Matrix4();

  constructor(private readonly scene: Scene) {
    shareList("Bones", this.rows);
  }

  /** Makes the model, once. */
  build(): Promise<void> {
    return (this.built ??= this.make());
  }
  private async make(): Promise<void> {
    const worker = new Worker(new URL("./body.worker.ts", import.meta.url), { type: "module" });
    const { file, parts } = await new Promise<MadeBody>((done, failed) => {
      worker.onmessage = ({ data }: MessageEvent<MadeBody>) => done(data);
      worker.onerror = failed;
    }).finally(() => worker.terminate());
    const url = URL.createObjectURL(file);
    try {
      const model = await Model.fromGltfAsync({ url, customShader: bodyShader(), upAxis: Axis.Z, forwardAxis: Axis.X, allowPicking: false, show: false, ...OWN_LIGHT });
      const { trunk, straps, coarse, rough } = parts;
      const part = (span: Span, bone: number, middle: P3, radius: number): Seen => ({ span, bone, middle, ball: new BoundingSphere(undefined, radius) });
      this.seen = SEEN.flatMap(([name, bone, middle, radius]) => {
        const [start, half] = [parts[name][0], parts[name][1] / 2];
        return [part([start, half], bone, middle, radius), part([start + half, half], bone + SIDE, onLeft(middle), radius)];
      });
      this.seen.push(part([trunk[0], trunk[1] + straps[1]], Bone.chest, [-0.02, 0, 1.2], 0.39));
      // Nobody sees their own head, but the sun does.
      drawOnly(model, ({ map, shows }) => (map === undefined ? joined(this.seen.filter(({ ball }) => shows(ball)).map(({ span }) => span)) : shows(this.hull) ? [map ? rough : coarse] : []));
      moves(model, 2, true);
      this.model = this.scene.primitives.add(model) as Model;
      await new Promise<void>((done, failed) => {
        model.readyEvent.addEventListener(() => done());
        model.errorEvent.addEventListener((err: unknown) => failed(err));
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  set show(on: boolean) {
    if (this.model) this.model.show = on;
  }

  /** The player stands somewhere new. */
  enter(going: Looking, ground: (x: number, y: number) => number): void {
    this.gait.enter(going, ground);
    this.high = JOINTS.hip[2];
    this.nod.left = this.nod.up = this.down = this.looks = 0;
  }

  /** `world` gives the place on Earth of a spot in the street net, `room` the metres to the next wall ahead, and `grip` what the right hand holds. */
  update(dt: number, me: Looking, ground: (x: number, y: number) => number, world: (at: P3) => Cartesian3, room: () => number, grip?: Grip): void {
    const { gait, nod } = this;
    gait.update(dt, me, ground);
    this.time += dt;
    const { runs, speed, squat, stands, facing } = gait;
    const beat = gait.phase * Math.PI * 2;
    const walks = soft(0.1, 1.3, speed) * stands;
    // One goes down as a foot lands, and when running until that knee is bent.
    const up = -mix(0.016, 0.034, runs) * walks * Math.cos(2 * beat - mix(0.63, 1.9, runs));
    nod.up = up - 0.6 * squat;
    nod.left = -0.011 * walks * Math.sin(beat - 0.3);
    const down = soft(-0.35, -1.0, me.pitch);
    this.down += (down - this.down) * Math.min(1, dt * 7);
    // Hands that would reach into a wall stay down.
    const sits = clamp(me.low / LOW);
    if (down < 0.1 || walks > 0.3 || sits) this.looks = 0;
    else if (this.looks || room() > 0.75) this.looks += dt;
    if (!this.model?.show) return;

    // ---- The model has its origin on the ground below the eyes, and x to where the hips point.
    const [c, s] = [Math.cos(facing), Math.sin(facing)];
    const inside = (x: number, y: number, z: number): P3 => [(x - me.x) * c + (y - me.y) * s, (y - me.y) * c - (x - me.x) * s, z - me.z];
    const view = wrap(me.view - facing);
    const lean = 0.02 + 0.035 * walks + 0.12 * runs + 0.1 * this.down + 0.9 * squat;
    const counter = walks * mix(0.07, 0.15, runs) * Math.cos(beat);
    const chestTurn = view * 0.88 - counter;
    // The neck stays behind the eyes, further when one looks down.
    const eye = EYE + nod.up - me.low;
    const [back, tilt] = [0.075 + 0.115 * soft(-0.25, -1.35, me.pitch), Math.sin(lean) * (JOINTS.neck[2] - JOINTS.waist[2])];
    const middle: P3 = [-back * Math.cos(view) - tilt * Math.cos(chestTurn), -back * Math.sin(view) - tilt * Math.sin(chestTurn) + nod.left * 1.4, 0];

    // ---- Hips as high as the legs on the ground allow
    const ankles = gait.feet.map((foot) => this.ankleOf(foot, inside));
    const swing = counter * 0.9;
    const hipOf = (side: number): [number, number] => [middle[0] - Math.sin(swing) * side * 0.092, middle[1] + Math.cos(swing) * side * 0.092];
    let high = JOINTS.hip[2] - 0.008 - 0.012 * walks - 0.04 * runs + up - squat - me.low;
    const long = (THIGH + SHIN) * 0.998;
    gait.feet.forEach((foot, i) => {
      if (foot.step !== undefined) return;
      const [hx, hy] = hipOf(foot.side);
      const flat = hypot(ankles[i][0] - hx, ankles[i][1] - hy);
      if (flat < long) high = Math.min(high, ankles[i][2] + Math.sqrt(long * long - flat * flat));
    });
    this.high += (Math.max(0.6 - me.low, high) - this.high) * Math.min(1, dt * 20);
    let pelvis: Pose = [...REST];
    [pelvis[3], pelvis[7], pelvis[11]] = [middle[0], middle[1], this.high - JOINTS.hip[2]];
    pelvis = turn(pelvis, JOINTS.waist, Z, swing);
    pelvis = turn(pelvis, JOINTS.waist, Y, 0.25 * lean);
    this.set(Bone.pelvis, pelvis);
    const chest = turn(turn(pelvis, JOINTS.waist, Z, chestTurn - swing), JOINTS.waist, Y, lean * 0.75);
    this.set(Bone.chest, chest);
    this.set(Bone.head, turn(turn(chest, JOINTS.neck, Z, view - chestTurn), JOINTS.neck, Y, -me.pitch));

    gait.feet.forEach((foot, i) => this.leg(foot, pelvis, ankles[i], wrap(foot.yaw - facing)));
    // Seen by oneself, the arms come up a little, or they would swing just below the picture.
    const raise = -0.17 * soft(-0.6, -0.12, me.pitch) * Math.max(walks, 1 - stands);
    const eyes = turn([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, eye], [0, 0, 0], Z, view);
    const raised = (share: number) => both(turn(REST, [0, 0, eye], [-Math.sin(view), Math.cos(view), 0], raise * share), chest);
    let thing: Pose | undefined;
    for (const side of [-1, 1]) {
      const holds = side < 0 && grip && grip.share > 0 ? grip : undefined;
      const way = this.pose(side, walks, beat);
      for (const key of Object.keys(LAP) as (keyof Arm)[]) way[key] = mix(way[key], LAP[key], sits);
      const arm = this.swung(side, raised(1 - (holds?.share ?? 0)), way);
      if (holds) thing = this.reach(arm, chest, eyes, holds);
      this.arm(side, arm, way.fist, holds);
    }

    const { model } = this;
    Transforms.eastNorthUpToFixedFrame(world([me.x, me.y, me.z]), undefined, model.modelMatrix);
    Matrix4.multiply(model.modelMatrix, Matrix4.fromRotation(Matrix3.fromRotationZ(facing), this.turned), model.modelMatrix);
    if (thing) Matrix4.multiply(model.modelMatrix, Matrix4.fromRowMajorArray([...thing, 0, 0, 0, 1], this.turned), this.held);
    const place = (x: number, y: number, z: number, { center }: BoundingSphere) => Matrix4.multiplyByPoint(model.modelMatrix, Cartesian3.fromElements(x, y, z, center), center);
    place(0, 0, HULL - 0.1, this.hull);
    for (const { bone, middle: [mx, my, mz], ball } of this.seen) {
      const [x, y, z] = [0, 1, 2].map((r) => {
        const row = this.rows[bone * 3 + r];
        return row.x * mx + row.y * my + row.z * mz + row.w;
      });
      place(x, y, z, ball);
    }
  }

  private set(bone: number, m: Pose): void {
    for (let r = 0; r < 3; r++) Cartesian4.fromElements(m[r * 4], m[r * 4 + 1], m[r * 4 + 2], m[r * 4 + 3], this.rows[bone * 3 + r]);
  }

  private ankleOf(foot: Foot, inside: (x: number, y: number, z: number) => P3): P3 {
    const [ahead, high] = foot.ankle;
    return inside(foot.x + Math.cos(foot.yaw) * ahead, foot.y + Math.sin(foot.yaw) * ahead, foot.z + high);
  }

  /** Thigh, shin and foot, so that the ankle is where it should be. */
  private leg(foot: Foot, pelvis: Pose, ankle: P3, yaw: number): void {
    const first = foot.side < 0 ? 0 : SIDE;
    const rest = (joint: P3) => (foot.side < 0 ? joint : onLeft(joint));
    const hip = moved(pelvis, rest(JOINTS.hip));
    let way = minus(ankle, hip);
    const far = clamp(hypot(...way), 0.12, (THIGH + SHIN) * 0.9995);
    way = unit(way);
    ankle = [hip[0] + way[0] * far, hip[1] + way[1] * far, hip[2] + way[2] * far];
    // The knee goes to where hips and toes point.
    const aim = yaw * 0.55 + foot.side * 0.05;
    const front: P3 = [Math.cos(aim), Math.sin(aim), 0.35];
    const k = dot(front, way);
    const out = unit([front[0] - way[0] * k, front[1] - way[1] * k, front[2] - way[2] * k]);
    const along = (THIGH ** 2 - SHIN ** 2 + far ** 2) / (2 * far);
    const bent = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2));
    const knee: P3 = [hip[0] + way[0] * along + out[0] * bent, hip[1] + way[1] * along + out[1] * bent, hip[2] + way[2] * along + out[2] * bent];
    this.set(first + Bone.thigh, hung(rest(JOINTS.hip), hip, knee, out));
    this.set(first + Bone.shin, hung(rest(JOINTS.knee), knee, ankle, out));
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(foot.pitch), Math.sin(foot.pitch)];
    const ahead: P3 = [cy * cp, sy * cp, sp];
    const left: P3 = [-sy, cy, 0];
    const flat = placed(rest(JOINTS.ankle), ankle, ahead, left, cross(ahead, left));
    this.set(first + Bone.foot, flat);
    // The toes stay on the ground while the heel comes up.
    this.set(first + Bone.toes, turn(flat, rest(JOINTS.ball), Y, clamp(foot.pitch, -0.95, 0) * (foot.step === undefined ? 1 : 0.35)));
  }

  /** What an arm does: it swings against the leg of its side, and when one looks down it shows its hand from both sides. */
  private pose(side: number, walks: number, beat: number): Arm {
    const { runs, speed, stands } = this.gait;
    const swing = side * Math.cos(beat);
    const brisk = soft(0.6, 2.4, speed) * walks;
    // The right hand is first.
    const time = this.looks - (side < 0 ? 0 : 0.22);
    const shows = soft(0.1, 1.0, time) * soft(8.2, 7, time) * this.down * (1 - walks) * stands;
    const palm = soft(2.6, 3.7, time) * soft(6.4, 5.4, time);
    const air = 1 - stands;
    const breath = Math.sin(this.time * 1.5 + side * 0.4) * 0.012;
    const by = (still: number, walk: number, run: number, look: number, jump: number) => mix(mix(mix(still, walk, walks), run, runs * stands) + look * shows, jump, air);
    return {
      forward: by(0.05 + breath, mix(0.06, 0.3, brisk) + mix(0.3, 0.6, brisk) * swing, 0.5 + 0.72 * swing, 0.3 + 0.03 * side, 0.55),
      out: by(0.15, 0.14, 0.18, 0, 0.42),
      inward: by(0.2, 0.14, 0.2, mix(0.2, 0.12, palm), 0.2),
      elbow: by(0.36 + breath, mix(0.4, 1.42, brisk) + 0.2 * swing, 1.6 + 0.14 * swing, 1.02 + 0.05 * side + 0.12 * palm, 1.15),
      twist: by(0.15, 0.4, 0.25, mix(0.75, -1.5, palm), 0.5),
      fist: by(0.0, 0.22 * brisk, 0.72, mix(-0.08, 0.1, palm), 0.1),
    };
  }

  /** An arm that hangs from its shoulder, bent and turned as it should be. */
  private swung(side: number, chest: Pose, { forward, out, inward, elbow, twist, fist }: Arm): Bones {
    const { shoulder, wrist } = JOINTS;
    const upper = turn(turn(turn(REST, shoulder, Y, -forward), shoulder, X, -out), shoulder, Z, inward);
    const lower = turn(upper, JOINTS.elbow, Y, -elbow);
    const turned = turn(lower, JOINTS.elbow, Z, twist);
    const hand = turn(turn(turned, wrist, X, 0.1 + 0.12 * fist), wrist, Y, 0.06);
    const at = (m: Pose) => both(chest, side < 0 ? m : mirrored(m));
    return { upper: at(upper), lower: at(lower), wrist: at(turned), hand: at(hand) };
  }

  /** Bends the right arm so that the hand gets to where the thing is, and says where that is then. */
  private reach(arm: Bones, chest: Pose, eyes: Pose, { hold, thing, share }: Grip): Pose {
    const { shoulder, elbow, wrist } = JOINTS;
    const away = cross(hold.fingers, hold.thumb);
    // From the thing to the hand around it.
    const inHand = placed(handToBody(hold.at), [0, 0, 0], hold.thumb, flip(away), flip(hold.fingers));
    let hand = blend(arm.hand, both(both(eyes, thing), inHand), share);
    const from = moved(arm.upper, shoulder);
    const wanted = minus(moved(hand, wrist), from);
    const far = clamp(hypot(...wanted), 0.14, (UPPER + LOWER) * 0.997);
    const way = unit(wanted);
    const to = plus(from, way, far);
    hand = put(hand, plus(column(hand, 3), minus(to, moved(hand, wrist))));
    // The elbow stays below, and a little outside.
    const low = minus(moved(chest, [-0.2, -0.5, -0.8]), moved(chest, [0, 0, 0]));
    const out = beside(between(unit(minus(moved(arm.upper, elbow), from)), unit(low), share), way);
    const along = (UPPER ** 2 - LOWER ** 2 + far ** 2) / (2 * far);
    const bend = plus(plus(from, way, along), out, Math.sqrt(Math.max(0, UPPER ** 2 - along ** 2)));
    arm.upper = hung(shoulder, from, bend, flip(out));
    arm.lower = hung(elbow, bend, to, flip(out));
    // The forearm turns with the hand.
    const [a, b, h, k] = [column(arm.lower, 0), column(arm.lower, 1), column(hand, 0), column(hand, 1)];
    arm.wrist = turn(arm.lower, elbow, Z, Math.atan2(dot(h, b) - dot(k, a), dot(h, a) + dot(k, b)));
    arm.hand = hand;
    return both(hand, back(inHand));
  }

  private arm(side: number, bones: Bones, fist: number, grip?: Grip): void {
    const first = side < 0 ? 0 : SIDE;
    this.set(first + Bone.upper, bones.upper);
    this.set(first + Bone.lower, bones.lower);
    this.set(first + Bone.wrist, bones.wrist);
    this.set(first + Bone.hand, bones.hand);
    const share = grip?.share ?? 0;
    // All fingers are worked out for the right hand.
    const hand = REST;
    const show = (bone: number, m: Pose) => this.set(first + bone, both(bones.hand, side < 0 ? m : mirrored(m)));
    FINGERS.forEach(({ joints, up }, i) => {
      const [rest, closed, aside] = CURL[i];
      const axis = wayToBody(unit(cross(up, minus(joints[3], joints[2]))));
      const lively = Math.sin(this.time * 0.9 + i * 1.7 + side) * 0.025 * (1 - share);
      const bends = grip && i ? grip.hold.bends[i - 1] : rest;
      let bone = turn(hand, handToBody(joints[0]), wayToBody(up), aside * mix(1 + 0.3 * fist, 0.35, share));
      let at = joints[0];
      for (let k = 0; k < 3; k++) {
        bone = turn(bone, handToBody(joints[k]), axis, mix(mix(rest[k], closed[k], fist) + lively, bends[k], share));
        if (grip && !i) {
          // The thumb goes where the thing leaves room for it.
          const straight = minus(joints[k + 1], joints[k]);
          const { ways, nail } = grip.hold;
          const held = aimed(handToBody(joints[k]), wayToBody(unit(straight)), wayToBody(up), handToBody(at), wayToBody(ways[k]), wayToBody(nail));
          at = plus(at, ways[k], hypot(...straight));
          show(Bone.finger + k, blend(bone, held, share));
        } else show(Bone.finger + i * 3 + k, bone);
      }
    });
  }
}
