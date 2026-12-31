import {
  Cartesian3,
  Cartographic,
  Matrix4,
  Math as CesiumMath,
  PerspectiveFrustum,
  type Scene,
  Transforms,
} from "cesium";
import type { Looking } from "./body";
import type { WalkInput } from "./input";
import type { Block, Solid } from "./solid";

export const EYE = 1.65;
const BODY_RADIUS = 0.45;
const STEP_UP = 0.65;
/** Nobody walks to where the ground is further down than this a metre ahead, like at the edge of a wall. */
const STEP_DOWN = 1.25;
/** Along such an edge one goes on in the first of these directions that is safe. */
const TURNS = [0, 0.5, -0.5, 1, -1, 1.45, -1.45];
const WALK_SPEED = 2.5;
const RUN_SPEED = 7.5;
/** How quickly one gets up to speed and stops again, per second. */
const EAGER = 11;
/** Metres per second at which one is moved out of the way of something that came too close. */
const GIVE = 1.2;
const JUMP_SPEED = 4.6;
const GRAVITY = 12;

/** A spot where the player could arrive, and whether cars drive there. */
export interface Choice {
  spot: Cartographic;
  busy: boolean;
}

/** First-person walking: gravity, stairs, and walls that stop you. */
export class Walker {
  /** Position of the feet. */
  private readonly feet = new Cartesian3();
  private readonly carto = new Cartographic();
  /** For a look at what lies ahead. */
  private readonly probe = new Cartesian3();
  private readonly spot = new Cartographic();
  private yaw = 0;
  private pitch = 0;
  private fallSpeed = 0;
  /** Height of the ground where the feet last stood. */
  private stood = 0;
  /** How far the head goes to the left and up with each step. */
  nod = { left: 0, up: 0 };
  /** Metres per second to the east and to the north. */
  private pace: [east: number, north: number] = [0, 0];
  /** The same as it turned out: a wall stops the legs, too. */
  private went: [east: number, north: number] = [0, 0];

  /** Cars, people and things on the street that are in the way, in metres from the player. */
  blocks: () => Block[] = () => [];

  constructor(
    private readonly scene: Scene,
    private readonly input: WalkInput,
    private readonly solid: Solid,
  ) {}

  get lon(): number { return CesiumMath.toDegrees(this.carto.longitude); }
  get lat(): number { return CesiumMath.toDegrees(this.carto.latitude); }
  /** Height of the feet. */
  get height(): number { return this.carto.height; }
  get heading(): number { return (((this.yaw * 180) / Math.PI) % 360 + 360) % 360; }

  /** What the body of the player needs to know, in metres of the street net. */
  get going(): Looking {
    const [x, y, z] = this.solid.local(this.feet);
    const [vx, vy] = this.went;
    return { x, y, z, vx, vy, view: Math.PI / 2 - this.yaw, pitch: this.pitch, flies: this.fallSpeed !== 0 };
  }
  /** Metres to the next wall ahead, up to one and a half. */
  get room(): number {
    return this.solid.look(...this.solid.local(this.feet), this.yaw, 1.5);
  }
  /** Height of the ground below a foot that comes down there. */
  readonly groundBelow = (x: number, y: number): number => {
    const z = this.solid.local(this.feet)[2];
    const at = Cartographic.fromCartesian(this.solid.world([x, y, z], this.probe), undefined, this.spot);
    const ground = this.groundAt(at, [x, y, z]);
    // Beside a wall or over an edge the foot stays with the other one.
    return ground === null || Math.abs(ground - this.carto.height) > STEP_UP ? z : z + ground - this.carto.height;
  };

  /** Stands the player at a point, with `height` as the height of the feet. */
  place(lon: number, lat: number, height: number, heading: number): void {
    Cartesian3.fromDegrees(lon, lat, height, undefined, this.feet);
    Cartographic.fromCartesian(this.feet, undefined, this.carto);
    this.yaw = CesiumMath.toRadians(heading);
    this.pitch = 0.04;
    this.fallSpeed = 0;
    this.stood = height;
    this.pace = this.went = [0, 0];
    this.nod = { left: 0, up: 0 };
    this.applyCamera();
  }

  face(heading: number): void {
    this.yaw = CesiumMath.toRadians(heading);
    this.applyCamera();
  }

  /** Looks up by this many degrees. */
  tilt(degrees: number): void {
    this.pitch = CesiumMath.toRadians(degrees);
    this.applyCamera();
  }

  /** Changes how far you can see, in metres. */
  see(range: number): void {
    Object.assign(this.scene.camera.frustum as PerspectiveFrustum, { near: 0.15, far: range * 1.1, fov: CesiumMath.toRadians(72) });
  }

  /** Points around a place, nearest first, that `placeInOpen` can choose from. */
  static spotsAround(lon: number, lat: number): Cartographic[] {
    const metresPerLon = 111_320 * Math.cos(CesiumMath.toRadians(lat));
    return [0, 6, 12, 20, 32, 48].flatMap((radius) =>
      Array.from({ length: radius ? 8 : 1 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return Cartographic.fromDegrees(lon + (Math.sin(a) * radius) / metresPerLon, lat + (Math.cos(a) * radius) / 110_950);
      }),
    );
  }

  /**
   * Stands the player where the first look is a good one: close to the first of these spots, but not in a
   * house, in the way of cars, with their nose against a wall, or right behind a pole or a tree. `things`
   * are what stands on the streets, as metres east and north of the first spot and how thick it is.
   */
  placeInOpen(choices: Choice[], heading: number, things: [x: number, y: number, r: number][]): void {
    const { solid } = this;
    solid.update(this.feet, true);
    /** On top of whatever low floor lies on the ground there. */
    const at = ({ spot }: Choice): [number, number, number] => {
      const [x, y, z] = solid.local(Cartographic.toCartesian(spot));
      return [x, y, Math.max(z, solid.floor(x, y, z + 2.5) ?? z)];
    };
    const [fromX, fromY] = at(choices[0]);
    const yaw = CesiumMath.toRadians(heading);
    const [east, north] = [Math.sin(yaw), Math.cos(yaw)];
    const cost = (choice: Choice): number => {
      const [x, y, z] = at(choice);
      const far = Math.hypot(x - fromX, y - fromY);
      if ((solid.floor(x, y) ?? z) > z + 2.5) return 1000 + far;
      const room = solid.room(x, y, z) - BODY_RADIUS;
      let bad = far * 0.14 + (choice.busy ? 14 : 0) + 4 * Math.max(0, 0.9 - room) + (room < 0.1 ? 100 : 0) + 0.5 * Math.max(0, 10 - solid.look(x, y, z, yaw));
      for (const [u, v, r] of things) {
        const [dx, dy] = [u - x, v - y];
        const far = Math.max(0.3, Math.hypot(dx, dy) - r);
        if (far > 12) continue;
        // How much of the view it covers. Trunks have a crown, and poles carry boxes.
        const covers = Math.min(1.2, (r > 0.25 ? 1.5 : 0.28) / far);
        const aside = Math.abs(Math.atan2(dx * north - dy * east, dx * east + dy * north));
        if (aside < 0.63 + covers) bad += (aside < 0.25 + covers ? 26 : 16) * covers;
        else if (far < 0.7) bad += 3;
      }
      return bad;
    };
    const best = choices.map((choice) => ({ ...choice, bad: cost(choice) })).sort((a, b) => a.bad - b.bad).slice(0, 16);
    for (const one of best) one.bad += 12 * solid.crowded(...at(one), yaw);
    const chosen = best.reduce((a, b) => (b.bad < a.bad ? b : a));
    const { latitude, longitude, height } = Cartographic.fromCartesian(solid.world(at(chosen)));
    this.place(CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude), height, heading);
  }

  /** Turns towards the most open view, if there is a wall right ahead. One looks over railings. */
  faceOpenView(): void {
    const view = (yaw: number) => this.solid.look(...this.solid.local(this.feet), yaw, undefined, 1.8, 1.35);
    if (view(this.yaw) > 8) return;
    const options = Array.from({ length: 16 }, (_, i) => this.yaw + (i * Math.PI) / 8);
    const distances = options.map(view);
    this.yaw = options[distances.indexOf(Math.max(...distances))];
    this.applyCamera();
  }

  /** Looks around slowly from where one stands, behind a menu. */
  sway(dt: number): void {
    this.solid.update(this.feet);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    this.swayed += dt;
    this.yaw += Math.cos(this.swayed * 0.13) * 0.012 * dt;
    this.applyCamera();
  }
  private swayed = 0;

  update(dt: number): void {
    const { input } = this;
    const [lookX, lookY] = input.takeLook(dt);
    this.yaw += lookX;
    this.pitch = CesiumMath.clamp(this.pitch - lookY, -1.45, 1.45);
    this.solid.update(this.feet);

    const { forward, right, run } = input.move();
    const grounded = this.fallSpeed === 0;
    const pace = run ? RUN_SPEED : WALK_SPEED;
    const [ahead, aside] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    // In the air one keeps most of one's speed.
    const share = 1 - Math.exp(-dt * (grounded ? EAGER : 2.5));
    this.pace[0] += ((forward * ahead + right * aside) * pace - this.pace[0]) * share;
    this.pace[1] += ((forward * aside - right * ahead) * pace - this.pace[1]) * share;
    const speed = Math.hypot(...this.pace);
    const [east, north] = speed > 0.04 ? this.move(Math.atan2(...this.pace), speed * dt, dt) : [0, 0];
    this.went = dt ? [east / dt, north / dt] : [0, 0];
    if (input.takeJump() && grounded) this.fallSpeed = -JUMP_SPEED;
    this.applyGravity(dt);
    this.applyCamera();
  }

  /** Goes ahead, or along whatever is in the way. Returns how far that was. */
  private move(direction: number, distance: number, dt: number): [east: number, north: number] {
    const { solid } = this;
    const [x0, y0, z] = solid.local(this.feet);
    const isSafe = (by: number) => !this.falls(x0 + Math.sin(direction + by), y0 + Math.cos(direction + by), z);
    // On top of something small, there is only the way down.
    const turn = TURNS.find(isSafe) ?? (isSafe(Math.PI) ? undefined : 0);
    if (turn === undefined) return [0, 0];
    direction += turn;
    distance *= Math.cos(turn);
    const blocks = this.blocks().map(({ corners, reach }) => ({ corners: corners.map((v, i) => v + (i % 2 ? y0 : x0)), reach }));
    // In small steps, so that nobody gets through a thin wall.
    const parts = Math.max(1, Math.ceil(distance / 0.2));
    let [x, y] = [x0, y0];
    for (let i = 0; i < parts; i++) {
      const next = solid.push(x + (Math.sin(direction) * distance) / parts, y + (Math.cos(direction) * distance) / parts, z, BODY_RADIUS, blocks, [x, y, (GIVE * dt) / parts]);
      if (!next) break;
      [x, y] = next;
    }
    solid.world([x, y, z], this.feet);
    return [x - x0, y - y0];
  }

  /** Height of the ground at a spot, or null when nothing has loaded there. */
  private groundAt(at: Cartographic, [x, y, z]: [number, number, number]): number | null {
    const terrain = this.scene.globe.getHeight(at);
    const floor = this.solid.floor(x, y, z + STEP_UP);
    const height = floor === null ? null : at.height + floor - z;
    return terrain === undefined ? height : Math.max(terrain, height ?? -Infinity);
  }
  /** Whether the ground there is so far down that nobody would take that step. */
  private falls(x: number, y: number, z: number): boolean {
    const at = Cartographic.fromCartesian(this.solid.world([x, y, z], this.probe), undefined, this.spot);
    const ground = this.groundAt(at, [x, y, z]);
    return ground !== null && this.stood - ground > STEP_DOWN;
  }

  private applyGravity(dt: number): void {
    Cartographic.fromCartesian(this.feet, undefined, this.carto);
    const ground = this.groundAt(this.carto, this.solid.local(this.feet));
    if (ground === null) return; // Ground not streamed in yet: hold still.
    const gap = this.carto.height - ground;
    if (this.fallSpeed === 0 && gap < STEP_UP) {
      // Walking: follow the ground smoothly over kerbs, stairs and slopes.
      this.carto.height -= gap * Math.min(1, dt * 14);
      this.stood = ground;
    } else {
      this.fallSpeed += GRAVITY * dt;
      this.carto.height -= this.fallSpeed * dt;
      if (this.fallSpeed > 0 && this.carto.height <= ground) {
        this.carto.height = this.stood = ground;
        this.fallSpeed = 0;
      }
    }
    Cartographic.toCartesian(this.carto, undefined, this.feet);
  }

  private applyCamera(): void {
    const enu = Transforms.eastNorthUpToFixedFrame(this.feet);
    const cosPitch = Math.cos(this.pitch);
    const local = (x: number, y: number, z: number) =>
      Matrix4.multiplyByPointAsVector(enu, new Cartesian3(x, y, z), new Cartesian3());
    const direction = local(Math.sin(this.yaw) * cosPitch, Math.cos(this.yaw) * cosPitch, Math.sin(this.pitch));
    const up = local(-Math.sin(this.yaw) * Math.sin(this.pitch), -Math.cos(this.yaw) * Math.sin(this.pitch), cosPitch);
    const { left, up: high } = matchMedia("(prefers-reduced-motion: reduce)").matches ? { left: 0, up: 0 } : this.nod;
    const eye = Matrix4.multiplyByPoint(enu, new Cartesian3(-Math.cos(this.yaw) * left, Math.sin(this.yaw) * left, EYE + high), new Cartesian3());
    this.scene.camera.setView({ destination: eye, orientation: { direction, up } });
  }
}
