import { BoundingRectangle, type BoundingSphere, Cartesian3, Cartographic, ClearCommand, type CullingVolume, type DrawCommand, Framebuffer, Intersect, Matrix4, OrthographicOffCenterFrustum, Pass, PassState, PixelDatatype, PixelFormat, Sampler, type Scene, Texture } from "cesium";
import { clamp } from "./pose";
import type { Options } from "./settings";
import { MAPS } from "./shadow-shader";
import { shared } from "./shared";

/** Metres that a map looks up towards the sun, and from there on down. */
const UP = 1_000;
const DEEP = 1_320;
/** Seconds after which each map is drawn again, because something may have changed. */
const LASTS = [1, 1.3, 2, 4];
/** Radians that the sun may go on before the shadows follow, and before they do so at once. */
const TURN = 0.0003;
const TURNS = 0.0007;
/** How many pixels wide each map is. Those of what moves have half of that. */
const SIZES = { off: 0, simple: 1024, soft: 2048, sharp: 4096 };

const moving = new WeakMap<object, { maps: number; close: boolean }>();
/** From now on, the shadow of a model is drawn anew in every frame, in so many of the maps, from the finest on. In the others it holds still, or is missing if it is only there `close` to the player. */
export function moves(model: object, maps = MAPS.length, close = false): void {
  moving.set(model, { maps, close });
}

/** What is drawn at the moment: one of the maps, where 0 is the finest, or else the street. */
export const drawn: { map?: number; volume?: CullingVolume; shows?: (ball: BoundingSphere) => boolean } = {};

/** Whether a ball is in what a camera sees. This is asked for thousands of them in each frame, and Cesium takes several times as long for it. */
export function ballsIn({ planes }: CullingVolume): (ball: BoundingSphere) => boolean {
  return ({ center: { x, y, z }, radius }) => {
    for (const plane of planes) if (plane.x * x + plane.y * y + plane.z * z + plane.w < -radius) return false;
    return true;
  };
}

/** Everything in a volume that throws a shadow and that Cesium leaves out as long as nobody looks there. */
export interface Casters {
  casters(volume: CullingVolume, into: DrawCommand[]): void;
}

/** From -1 and 1, the sides of what a camera sees, to 0 and 1, those of a picture. */
const HALF = Matrix4.multiplyByUniformScale(Matrix4.fromTranslation(new Cartesian3(0.5, 0.5, 0.5)), 0.5, new Matrix4());

/** One of the four maps, with all that Cesium wants to know about a camera. */
class SunMap {
  readonly viewMatrix = new Matrix4();
  readonly inverseViewMatrix = new Matrix4();
  readonly positionWC = new Cartesian3();
  readonly directionWC = new Cartesian3();
  readonly upWC = new Cartesian3();
  readonly rightWC = new Cartesian3();
  readonly positionCartographic = new Cartographic();
  readonly frustum = new OrthographicOffCenterFrustum();
  volume!: CullingVolume;
  /** From a place on Earth to one on the map. */
  readonly onto = new Matrix4();
  /** Where the player was when it was drawn, and when that was. */
  readonly middle = new Cartesian3();
  time = -Infinity;

  constructor(readonly still: PassState, readonly moving: PassState, readonly reach: number) {
    Object.assign(this.frustum, { left: -reach, right: reach, bottom: -reach, top: reach, near: 0.01, far: DEEP });
  }
}

const away = new Cartesian3();
const ray = new Cartesian3();
const up = new Cartesian3();

/**
 * Where the sun does not reach. Cesium draws four maps of that in every frame, and half of the work of the
 * graphics chip goes into them. But houses, trees and poles stand still. So here they are drawn into maps that
 * lie around the player and stay for a while, whichever way one looks. Only what moves is drawn every time.
 */
export class ShadowMaps {
  /** Whether anything throws a shadow that one can see. */
  on = false;
  /** As long as a place loads, the maps change all the time. */
  restless = true;
  private size = -1;
  private maps: SunMap[] = [];
  private readonly origin = new Cartesian3();
  private readonly wipe = new ClearCommand({ depth: 1 });
  /** All maps of what moves. */
  private row!: PassState;

  constructor(private readonly scene: Scene, private readonly city: Casters) {
    const { shadowMap } = scene;
    // Cesium does not know pictures that shaders can only compare with, but it treats them like others if told so.
    const gl = scene.context._gl;
    const { getActiveUniform } = gl;
    gl.getActiveUniform = (program, i) => {
      const { name, size, type } = getActiveUniform.call(gl, program, i)!;
      return { name, size, type: type === gl.SAMPLER_2D_SHADOW ? gl.SAMPLER_2D : type };
    };
    this.quality = "off";
    // Without shadows, everything keeps the shaders it has with them, as new ones take seconds to get ready.
    shadowMap.update = () => {
      // Cesium's own maps are not drawn.
      shadowMap._outOfView = true;
      shadowMap._cascadeSplits[1].w = this.on && this.size ? MAPS[MAPS.length - 1].until : 0;
      const light = Matrix4.multiplyByPointAsVector(scene.camera.viewMatrix, shadowMap._lightCamera.directionWC, shadowMap._lightDirectionEC);
      Cartesian3.negate(Cartesian3.normalize(light, light), light);
    };
    const view = scene._defaultView;
    const collect = view.createPotentiallyVisibleSet;
    view.createPotentiallyVisibleSet = (of) => {
      if (this.on && this.size) this.draw(scene.frameState.commandList);
      collect.call(view, of);
    };
  }

  set quality(kind: Options["shadows"]) {
    const size = SIZES[kind];
    if (this.size === size) return;
    this.size = size;
    const { context, shadowMap } = this.scene;
    for (const texture of [shadowMap._shadowMapTexture, shared.moving]) texture?.destroy();
    for (const pass of [this.row, this.maps[0]?.still]) pass?.framebuffer?.destroy();
    const picture = (width: number, height: number) => {
      const depthStencilTexture = new Texture({ context, width, height, pixelFormat: PixelFormat.DEPTH_STENCIL, pixelDatatype: PixelDatatype.UNSIGNED_INT_24_8, sampler: Sampler.NEAREST });
      const gl = context._gl;
      gl.bindTexture(gl.TEXTURE_2D, depthStencilTexture._texture);
      for (const [name, value] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return { depthStencilTexture, framebuffer: new Framebuffer({ context, depthStencilTexture, destroyAttachments: false }) };
    };
    // Something has to be there also when nothing is looked up in it. What moves has a picture of its own, as
    // the chip has to tidy up a whole picture after each change before it can look into it.
    const wide = 2 * (size || 8);
    const [still, moving] = [picture(wide, wide), picture(wide, wide / 4)];
    shadowMap._shadowMapTexture = still.depthStencilTexture;
    Object.assign(shadowMap._textureSize, { x: wide, y: wide });
    shared.moving = moving.depthStencilTexture;
    const part = ({ framebuffer }: { framebuffer: Framebuffer }, x: number, y: number, w: number, h: number) => {
      const rectangle = new BoundingRectangle(x, y, w, h);
      return Object.assign(new PassState(context), { framebuffer, viewport: rectangle, scissorTest: { enabled: true, rectangle } });
    };
    const half = size / 2;
    this.row = part(moving, 0, 0, wide, half);
    this.maps = MAPS.map(({ reach }, i) => new SunMap(part(still, (i & 1) * size, (i >> 1) * size, size, size), part(moving, i * half, 0, half, half), reach));
  }

  /** The player arrives somewhere else. */
  enter(at: Cartesian3): void {
    Cartesian3.clone(at, this.origin);
    this.renew();
  }
  /** Draws everything again, one map after the other. */
  renew(): void {
    for (const map of this.maps) map.time = -Infinity;
  }

  private draw(commands: DrawCommand[]): void {
    const { scene, maps } = this;
    const { context, camera, shadowMap } = scene;
    const { uniformState } = context;
    const light = shadowMap._lightCamera.directionWC;
    const { positionWC: eye } = camera;
    const now = performance.now() / 1000;
    // At most one of them is drawn at a time, except for those that the player walks out of.
    let next: SunMap | undefined;
    let most = 1;
    for (const [i, map] of maps.entries()) {
      const { until, reach } = MAPS[i];
      const turned = Cartesian3.angleBetween(light, map.directionWC);
      if (map.time < 0 || Cartesian3.distance(eye, map.middle) > (reach - until) * 0.95 || turned > TURNS) this.drawStill(i, eye, light, now, commands);
      else {
        const due = Math.max((now - map.time) / (this.restless ? 1e-3 : LASTS[i]), turned / TURN);
        if (due > most) [next, most] = [map, due];
      }
    }
    if (next) this.drawStill(maps.indexOf(next), eye, light, now, commands);

    this.wipe.execute(context, this.row);
    const falls = this.fallsWhere(eye, light);
    const live = commands.filter(({ owner, castShadows }) => castShadows && owner && moving.has(owner));
    maps.forEach((map, i) => {
      Matrix4.multiply(map.onto, camera.inverseViewMatrix, shadowMap._cascadeMatrices[i]);
      this.fill(i, map.moving, live.filter(({ owner }) => i < moving.get(owner!)!.maps), falls(i));
    });
    uniformState.updateCamera(camera);
  }

  /** For each map, whether a shadow may fall where it counts. Most of what is near the player is in all four, but is only seen in one or two. */
  private fallsWhere(eye: Cartesian3, light: Cartesian3): (map: number) => (ball: BoundingSphere) => boolean {
    this.scene.globe.ellipsoid.geodeticSurfaceNormal(eye, up);
    const steep = Math.max(0.02, -Cartesian3.dot(light, up));
    return (map) => {
      const [from, until] = [map ? MAPS[map - 1].until : 0, MAPS[map].until];
      return ({ center, radius }) => {
        Cartesian3.subtract(center, eye, away);
        // Things stand on the ground, which may go down behind them.
        const long = (Math.max(2 * radius, Cartesian3.dot(away, up) + 1.6 + radius) * 1.25 + 1) / steep;
        const near = Cartesian3.magnitude(away);
        const along = Cartesian3.dot(away, light);
        const end = Math.sqrt(near * near + 2 * along * long + long * long);
        const least = Math.sqrt(Math.max(0, near * near + 2 * along * clamp(-along, 0, long) + clamp(-along, 0, long) ** 2));
        return Math.max(near, end) + radius > from && least - radius < until;
      };
    };
  }

  /** Draws all that stands still around the player into one of the maps. */
  private drawStill(i: number, eye: Cartesian3, light: Cartesian3, now: number, commands: DrawCommand[]): void {
    const map = this.maps[i];
    this.aim(map, eye, light);
    map.time = now;
    const still = commands.filter(({ castShadows, pass, owner }) => {
      const own = owner && moving.get(owner);
      return castShadows && pass === Pass.OPAQUE && !(own && (own.close || i < own.maps));
    });
    this.city.casters(map.volume, still);
    this.wipe.execute(this.scene.context, map.still);
    // Leaves wave in the wind. In a map that stays, they hold still.
    const { time } = shared;
    shared.time = 0;
    this.fill(i, map.still, still);
    shared.time = time;
  }

  /** Lets a map look down with the light at the place where the player is. */
  private aim(map: SunMap, eye: Cartesian3, light: Cartesian3): void {
    const { directionWC, upWC, rightWC, positionWC, viewMatrix, frustum, reach } = map;
    Cartesian3.clone(eye, map.middle);
    Cartesian3.clone(light, directionWC);
    Cartesian3.normalize(Cartesian3.cross(light, Cartesian3.UNIT_Z, rightWC), rightWC);
    Cartesian3.cross(rightWC, light, upWC);
    Cartesian3.subtract(eye, this.origin, away);
    // Its pixels stay where they are on the street. If they went along with the player, all edges would crawl.
    const pixel = (2 * reach) / this.size;
    const snap = (way: Cartesian3) => Math.round(Cartesian3.dot(away, way) / pixel) * pixel;
    Cartesian3.clone(this.origin, positionWC);
    for (const [way, far] of [[rightWC, snap(rightWC)], [upWC, snap(upWC)], [light, Cartesian3.dot(away, light) - UP]] as const) Cartesian3.add(positionWC, Cartesian3.multiplyByScalar(way, far, ray), positionWC);
    Cartographic.fromCartesian(positionWC, undefined, map.positionCartographic);
    Matrix4.computeView(positionWC, directionWC, upWC, rightWC, viewMatrix);
    Matrix4.inverse(viewMatrix, map.inverseViewMatrix);
    map.volume = frustum.computeCullingVolume(positionWC, directionWC, upWC);
    Matrix4.multiply(HALF, Matrix4.multiply(frustum.projectionMatrix, viewMatrix, map.onto), map.onto);
  }

  private fill(i: number, pass: PassState, commands: DrawCommand[], falls: (ball: BoundingSphere) => boolean = () => true): void {
    const { scene } = this;
    const { context } = scene;
    const map = this.maps[i];
    const { volume } = map;
    context.uniformState.updateCamera(map);
    const inside = ballsIn(volume);
    Object.assign(drawn, { map: i, volume, shows: (ball: BoundingSphere) => inside(ball) && falls(ball) });
    for (const command of commands) {
      if (command.cull && volume.computeVisibility(command.boundingVolume as never) === Intersect.OUTSIDE) continue;
      scene.updateDerivedCommands(command);
      context.uniformState.updatePass(command.pass!);
      command.derivedCommands.shadows?.castCommands?.[0].execute(context, pass);
    }
    Object.assign(drawn, { map: undefined, volume: undefined, shows: undefined });
  }
}
