import {
  Cartesian3,
  Cartographic,
  Matrix4,
  Math as CesiumMath,
  PerspectiveFrustum,
  Ray,
  type Scene,
  Transforms,
} from "cesium";
import type { WalkInput } from "./input";

export const EYE = 1.65;
const BODY_RADIUS = 0.45;
const STEP_UP = 0.65;
const WALK_SPEED = 3;
const RUN_SPEED = 9;
const JUMP_SPEED = 4.6;
const GRAVITY = 12;

// Public at runtime, but missing from Cesium's type definitions.
type RayScene = Scene & { pickFromRay(ray: Ray, exclude?: object[], width?: number): { position?: Cartesian3 } | undefined };

interface Probe {
  direction: Cartesian3;
  free: number;
  expires: number;
}

/** Straight ahead first, then sliding further and further along the obstacle. */
const TURNS = [0, 0.6, -0.6, 1.2, -1.2];

/** First-person walking: gravity, stairs, and walls that stop you. */
export class Walker {
  /** Position of the feet. */
  private readonly feet = new Cartesian3();
  private readonly carto = new Cartographic();
  private yaw = 0;
  private pitch = 0;
  private fallSpeed = 0;
  private bob = 0;
  private savedFrustum: { near: number; far: number; fov: number } | null = null;

  // A ray cast redraws part of the city and takes about 10 ms on a laptop, so
  // there is at most one per frame and the answers are kept for a moment.
  private canCast = true;
  /** Height of the bridge, step or floor last seen underfoot, if any. */
  private floor: number | null = null;
  private floorAge = Infinity;
  private walkedSinceFloor = Infinity;
  /** Free distance ahead, for each direction tried in `tryMove`. */
  private readonly probes: (Probe | undefined)[] = [];
  private time = 0;

  constructor(
    private readonly scene: Scene,
    private readonly input: WalkInput,
  ) {}

  get lon(): number { return CesiumMath.toDegrees(this.carto.longitude); }
  get lat(): number { return CesiumMath.toDegrees(this.carto.latitude); }
  /** Height of the feet. */
  get height(): number { return this.carto.height; }
  get heading(): number { return (((this.yaw * 180) / Math.PI) % 360 + 360) % 360; }

  /** Stands the player at a point, with `height` as the height of the feet. */
  place(lon: number, lat: number, height: number, heading: number): void {
    Cartesian3.fromDegrees(lon, lat, height, undefined, this.feet);
    Cartographic.fromCartesian(this.feet, undefined, this.carto);
    this.yaw = CesiumMath.toRadians(heading);
    this.pitch = 0.04;
    this.fallSpeed = 0;
    this.floor = null;
    this.floorAge = Infinity;
    this.probes.length = 0;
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

  /** `range` is how far you can see, in metres. */
  enter(range: number): void {
    const frustum = this.scene.camera.frustum as PerspectiveFrustum;
    this.savedFrustum = { near: frustum.near, far: frustum.far, fov: frustum.fov! };
    frustum.near = 0.15;
    frustum.far = range * 1.1;
    frustum.fov = CesiumMath.toRadians(72);
    this.scene.screenSpaceCameraController.enableInputs = false;
    // Meant for the map: it would lift the camera to the minimum zoom distance.
    this.scene.screenSpaceCameraController.enableCollisionDetection = false;
  }

  /** Changes how far you can see. */
  see(range: number): void {
    if (this.savedFrustum) (this.scene.camera.frustum as PerspectiveFrustum).far = range * 1.1;
  }

  exit(): void {
    if (this.savedFrustum) Object.assign(this.scene.camera.frustum, this.savedFrustum);
    this.savedFrustum = null;
    this.scene.screenSpaceCameraController.enableInputs = true;
    this.scene.screenSpaceCameraController.enableCollisionDetection = true;
  }

  /** Points around a place, nearest first, that `firstOpen` can choose from. */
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
   * Stands the player at the first spot with open sky and some room around it,
   * so nobody starts inside a building or with their nose against a wall.
   */
  placeInOpen(spots: Cartographic[], heading: number): void {
    const stand = (spot: Cartographic) =>
      this.place(CesiumMath.toDegrees(spot.longitude), CesiumMath.toDegrees(spot.latitude), spot.height, heading);
    const outside = spots.filter((spot) => {
      const roof = this.cityBelow(Cartesian3.fromRadians(spot.longitude, spot.latitude, spot.height + 400));
      return roof === null || roof < spot.height + 2.5;
    });
    // Take the first roomy spot. In narrow streets there is none: then the least
    // tight one nearby will do, rather than something a block away.
    let best = outside[0] ?? spots[0];
    let bestRoom = 0;
    for (const spot of outside.filter((o) => spots.indexOf(o) < 25)) {
      stand(spot);
      const room = Math.min(...[0, 1, 2, 3, 4, 5].map((i) => this.freeDistance(this.enuDirection((i * Math.PI) / 3))));
      if (room > bestRoom) [best, bestRoom] = [spot, room];
      if (room > 2.5) break;
    }
    stand(best);
  }

  /** Turns towards the most open view, if there is a wall right ahead. */
  faceOpenView(): void {
    const view = (yaw: number) => this.freeDistance(this.enuDirection(yaw));
    if (view(this.yaw) > 8) return;
    const options = Array.from({ length: 16 }, (_, i) => this.yaw + (i * Math.PI) / 8);
    const distances = options.map(view);
    this.yaw = options[distances.indexOf(Math.max(...distances))];
    this.applyCamera();
  }

  update(dt: number): void {
    const { input } = this;
    this.time += dt;
    this.canCast = true;
    const [lookX, lookY] = input.takeLook();
    this.yaw += lookX + input.turn() * 1.7 * dt;
    this.pitch = CesiumMath.clamp(this.pitch - lookY, -1.45, 1.45);

    const { forward, right, run } = input.move();
    const wish = Math.hypot(forward, right);
    const grounded = this.fallSpeed === 0;
    if (wish > 0.05) {
      const direction = this.yaw + Math.atan2(right, forward);
      const distance = wish * (run ? RUN_SPEED : WALK_SPEED) * dt;
      if (this.tryMove(direction, distance) && grounded) this.bob += distance;
    }
    if (input.takeJump() && grounded) this.fallSpeed = -JUMP_SPEED;
    this.applyGravity(dt);
    this.applyCamera();
  }

  /** Moves ahead, or slides along whatever is in the way. */
  private tryMove(direction: number, distance: number): boolean {
    for (const [i, turn] of TURNS.entries()) {
      const step = distance * Math.cos(turn);
      const heading = this.enuDirection(direction + turn);
      let probe = this.probes[i];
      if (!probe || probe.expires < this.time || Cartesian3.dot(probe.direction, heading) < 0.998) {
        if (!this.canCast) return false; // Look that way in the next frame.
        probe = this.probes[i] = { direction: heading, free: this.freeDistance(heading) - Math.abs(turn) * 0.4, expires: this.time + 0.4 };
      }
      if (probe.free <= step) continue;
      Cartesian3.add(this.feet, Cartesian3.multiplyByScalar(heading, step, new Cartesian3()), this.feet);
      this.walkedSinceFloor += step;
      // What was seen from the old position is now nearer, or not known any more.
      for (const other of this.probes) if (other) other.free -= step;
      return true;
    }
    return false;
  }

  private freeDistance(direction: Cartesian3): number {
    this.canCast = false;
    // Just above the tallest step we can climb, so kerbs and stairs don't block.
    const origin = this.above(STEP_UP + 0.15);
    const hit = this.cast(new Ray(origin, direction));
    return hit ? Cartesian3.distance(origin, hit) - BODY_RADIUS : 1000;
  }

  /** Height of the ground underfoot, or null when nothing has loaded there. */
  private groundHeight(dt: number): number | null {
    this.floorAge += dt;
    const due = this.walkedSinceFloor > 0.5 || this.floorAge > 0.5;
    if (due && (this.canCast || this.walkedSinceFloor > 1.2)) {
      this.canCast = false;
      this.floor = this.cityBelow(this.above(STEP_UP));
      this.floorAge = 0;
      this.walkedSinceFloor = 0;
    }
    const terrain = this.scene.globe.getHeight(this.carto);
    if (terrain === undefined) return this.floor;
    return Math.max(terrain, this.floor ?? -Infinity);
  }

  private applyGravity(dt: number): void {
    Cartographic.fromCartesian(this.feet, undefined, this.carto);
    const ground = this.groundHeight(dt);
    if (ground === null) return; // Ground not streamed in yet: hold still.
    const gap = this.carto.height - ground;
    if (this.fallSpeed === 0 && gap < STEP_UP) {
      // Walking: follow the ground smoothly over kerbs, stairs and slopes.
      this.carto.height -= gap * Math.min(1, dt * 14);
    } else {
      this.fallSpeed += GRAVITY * dt;
      this.carto.height -= this.fallSpeed * dt;
      if (this.fallSpeed > 0 && this.carto.height <= ground) {
        this.carto.height = ground;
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
    const sway = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.sin(this.bob * 3.2) * 0.025;
    this.scene.camera.setView({ destination: this.above(EYE + sway), orientation: { direction, up } });
  }

  private above(metres: number): Cartesian3 {
    const up = this.scene.globe.ellipsoid.geodeticSurfaceNormal(this.feet, new Cartesian3());
    return Cartesian3.add(this.feet, Cartesian3.multiplyByScalar(up, metres, up), new Cartesian3());
  }

  private enuDirection(yaw: number): Cartesian3 {
    const enu = Transforms.eastNorthUpToFixedFrame(this.feet);
    return Matrix4.multiplyByPointAsVector(enu, new Cartesian3(Math.sin(yaw), Math.cos(yaw), 0), new Cartesian3());
  }

  private cast(ray: Ray): Cartesian3 | null {
    return (this.scene as RayScene).pickFromRay(ray, [], 0.1)?.position ?? null;
  }

  /** Height of the first bridge, step or roof under a point. Rays don't hit terrain. */
  private cityBelow(origin: Cartesian3): number | null {
    const up = this.scene.globe.ellipsoid.geodeticSurfaceNormal(origin, new Cartesian3());
    const hit = this.cast(new Ray(origin, Cartesian3.negate(up, up)));
    return hit && Cartographic.fromCartesian(hit).height;
  }
}
