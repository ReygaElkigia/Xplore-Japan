import { Cartesian3, type Clock, Material, Matrix4, PixelDatatype, PostProcessStage, PostProcessStageComposite, PostProcessStageSampleMode, Sampler, type Scene, TextureMagnificationFilter, TextureMinificationFilter, Transforms } from "cesium";
import { Daylight } from "./daylight";
import { WALKED } from "./ground-light";
import { HIGHEST } from "./ground-nodes";
import { blur, BRIGHT, CORNERS, LOOK, SOFTEN } from "./look";
import type { Options } from "./settings";
import type { ShadowMaps } from "./shadow-maps";
import { lookFrom } from "./shaders";
import { shared } from "./shared";
import { Weather } from "./weather";

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Light, wetness and grain for the ground up close, finer than the painted tiles. The tiles
 * say in their alpha what a spot is made of, see SURFACE in ground.worker.ts.
 */
const GROUND = /* glsl */ `
float surfaceKind = 1.0;
${WALKED}
czm_material czm_getMaterial(czm_materialInput materialInput) { return czm_getDefaultMaterial(materialInput); }
// Height of the street at a node, over that where the player arrived.
float heightOf(vec4 node) { return dot(floor(node.rg * 255.0 + 0.5), vec2(256.0, 1.0)) * ${(2 * HIGHEST) / 65_535} - ${HIGHEST}.0; }
// A wall of fitted stones along rivers and around castles.
vec3 stoneWall(vec2 p, float high, vec2 face) {
  vec2 q = vec2(abs(face.x) > abs(face.y) ? p.y : p.x, high) / vec2(1.25, 0.66);
  q += 0.55 * vec2(noise2(q * 0.9), noise2(q * 0.9 + 7.0));
  q.x += 0.5 * mod(floor(q.y), 2.0) + 0.6 * hash2(vec2(floor(q.y), 3.0));
  q += 0.22 * vec2(noise2(q * 2.3), noise2(q * 2.3 + 7.0));
  vec2 at = floor(q), f = fract(q);
  float joint = min(min(f.x, 1.0 - f.x) * 1.8, min(f.y, 1.0 - f.y));
  float pick = hash2(at), close = 1.0 - smoothstep(0.3, 0.9, max(fwidth(q.x), fwidth(q.y)));
  float tone = mix(0.86, (0.70 + 0.40 * pick) * mix(0.42, 1.0, smoothstep(0.02, 0.13, joint)), close) * (0.84 + 0.32 * noise2(q * 4.0));
  return mix(vec3(0.66, 0.62, 0.55), vec3(0.58, 0.58, 0.56), step(0.6, fract(pick * 7.3))) * tone * (0.86 + 0.28 * noise2(vec2(q.x * 0.21, q.y * 0.07)));
}
// Grass in tufts, with shade between them. Here and there one sees the earth. tall is how much longer than wide the blades are, foot how much a pixel covers.
vec3 tufts(vec2 q, float tall, float winter, float foot) {
  float blades = noise2(q * vec2(9.0, 9.0 / tall)) * 0.45 + noise2(q * vec2(27.0, 27.0 / tall)) * 0.55;
  float tuft = noise2(q * 0.8) * 0.28 + noise2(q * 2.9) * 0.34 + 0.38 * mix(blades, 0.5, smoothstep(0.03, 0.12, foot));
  tuft = clamp(0.5 + 2.4 * (tuft - 0.5), 0.0, 1.0);
  float dry = 0.7 * max(winter, 0.6 * smoothstep(0.50, 0.72, noise2(q * 0.17) * 0.6 + noise2(q * 0.7) * 0.4));
  vec3 grass = mix(mix(vec3(0.17, 0.22, 0.10), vec3(0.46, 0.51, 0.27), tuft), mix(vec3(0.30, 0.26, 0.16), vec3(0.62, 0.56, 0.39), tuft), dry);
  return mix(grass, vec3(0.33, 0.27, 0.21) * (0.6 + 0.6 * tuft), 0.8 * smoothstep(0.58, 0.68, noise2(q * 0.33 + 9.0) * 0.5 + noise2(q * 1.6) * 0.3 + noise2(q * 6.1) * 0.2));
}
// On a steep slope, which takes little room on the map, it is measured upright. Otherwise it would be drawn out.
vec3 slopeGrass(vec2 p, float high, vec2 face, float winter, float foot) {
  float upright = smoothstep(0.62, 0.74, length(face));
  vec3 flat_ = upright < 1.0 ? tufts(p, 1.0, winter, foot) : vec3(0.0);
  return upright > 0.0 ? mix(flat_, tufts(vec2(abs(face.x) > abs(face.y) ? p.y : p.x, high), 3.0, winter, max(foot, fwidth(high))), upright) : flat_;
}
// As on so many slopes in Japan: a lattice of concrete holds the earth, and grass grows in its squares.
vec3 lattice(vec2 p, float high, vec2 face, vec3 grass) {
  vec2 q = vec2(abs(face.x) > abs(face.y) ? p.y : p.x, high * 1.3) / 2.2, f = 0.5 - abs(fract(q) - 0.5), e = fwidth(q) + 0.002;
  float beam = 1.0 - smoothstep(0.075 - max(e.x, e.y), 0.075 + max(e.x, e.y), min(f.x, f.y));
  // The upper beam throws its shade on the grass below it.
  grass *= mix(0.62, 1.0, smoothstep(0.07, 0.24, 1.0 - fract(q.y)));
  float cloud = noise2(p * 0.9) * 0.5 + noise2(vec2(q.x * 9.0, q.y * 1.3)) * 0.5;
  return mix(grass, vec3(0.50, 0.49, 0.45) * (0.68 + 0.50 * cloud), beam);
}
// Where the ground of a town makes a step, concrete blocks hold it. They stand on their corners, and water has left its traces.
vec3 blockWall(vec2 p, float high, vec2 face) {
  float side = abs(face.x) > abs(face.y) ? p.y : p.x;
  vec2 q = vec2(side + high * 1.15, high * 1.15 - side) / 0.44, f = 0.5 - abs(fract(q) - 0.5), e = fwidth(q) + 0.002;
  float wide = max(e.x, e.y), joint = smoothstep(0.02, 0.02 + max(0.04, wide), min(f.x, f.y));
  float tone = mix(0.88, (0.84 + 0.24 * hash2(floor(q))) * mix(0.60, 1.0, joint), 1.0 - smoothstep(0.25, 0.8, wide));
  return vec3(0.48, 0.47, 0.44) * tone * (0.66 + 0.26 * noise2(p * 0.7) + 0.24 * noise2(vec2(side * 2.3, high * 0.3)));
}
vec4 walkedGround(vec4 painted, vec3 eye, vec3 nEC) {
  // In a second turn over the same piece of land, only what has a photo of its own there counts.
  if (painted.a == 0.0) discard;
  vec2 p = vec2(dot(eye, czm_xEast), dot(eye, czm_xNorth)) + czm_xPlayer.xy;
  float steep = 0.0, high = dot(eye, czm_xUp) + czm_xPlayer.z;
  vec3 flat_ = normalize(cross(dFdx(eye), dFdy(eye)));
  flat_ *= dot(flat_, eye) > 0.0 ? -1.0 : 1.0;
  // How much this spot leans to the east and north, and how much the land does for some metres around.
  vec2 face = vec2(dot(flat_, czm_xEast), dot(flat_, czm_xNorth)), way = face;
  // The finest pieces of the terrain are our own, and do not say which way they face.
  vec2 q = (p - czm_xGroundAt.xy) * czm_xGroundAt.zw;
  if (min(q.x, q.y) > 0.0 && all(lessThan(q, vec2(textureSize(czm_xGround, 0) - 1)))) {
    ivec2 i = ivec2(q);
    vec2 f = fract(q);
    vec4 a = texelFetch(czm_xGround, i, 0), b = texelFetch(czm_xGround, i + ivec2(1, 0), 0), c = texelFetch(czm_xGround, i + ivec2(0, 1), 0), d = texelFetch(czm_xGround, i + ivec2(1, 1), 0);
    vec2 lean = (mix(mix(a.ba, b.ba, f.x), mix(c.ba, d.ba, f.x), f.y) * 255.0 - 128.0) / 127.0;
    nEC = normalize(czm_xEast * lean.x + czm_xNorth * lean.y + czm_xUp * sqrt(max(0.05, 1.0 - dot(lean, lean))));
    steep = length(lean);
    way = lean;
    // Where two pieces meet, there are upright edges that hide gaps, and triangles as thin as a hair that lean anyhow.
    // In the sun they would be bright lines. Only a street over water is higher than the ground, and where that is
    // level, the edge of such a street must not become a wall.
    bool upper = f.y > f.x;
    float low = heightOf(a), side = heightOf(upper ? c : b), top = heightOf(d);
    if (length(face) > 0.03 && abs(low + (side - low) * max(f.x, f.y) + (top - side) * min(f.x, f.y) - high) < 0.06) {
      face = -(upper ? vec2(top - side, side - low) : vec2(side - low, top - side)) * czm_xGroundAt.zw;
      flat_ = normalize(czm_xUp + czm_xEast * face.x + czm_xNorth * face.y);
      face /= length(vec3(face, 1.0));
    }
    // Next to a wall it knows the height only every few metres.
    if (steep > length(face) + 0.12) {
      nEC = flat_;
      steep = length(face);
    }
  } else {
    if (dot(nEC, flat_) < 0.8 && dot(flat_, czm_xUp) > 0.25) nEC = flat_;
  }
  float water = 1.0 - smoothstep(0.55, 0.65, surfaceKind);
  float bank = (1.0 - smoothstep(0.70, 0.75, surfaceKind)) * smoothstep(0.20, 0.32, length(face));
  // The pieces of land have upright edges, which hide gaps and show as thin lines. Far away, the ground is too rough to have walls.
  bank *= smoothstep(0.08, 0.14, dot(flat_, czm_xUp)) * (1.0 - smoothstep(260.0, 340.0, length(eye)));
  water *= 1.0 - bank;
  float asphalt = (1.0 - smoothstep(0.83, 0.87, surfaceKind)) * smoothstep(0.70, 0.75, surfaceKind);
  float hard = 1.0 - smoothstep(0.93, 0.97, surfaceKind);
  // Lawns turn to straw in winter.
  float winter = max(1.0 - czm_xSeason.x, 0.35 * czm_xSeason.y);
  float level = dot(painted.rgb, vec3(0.34, 0.50, 0.16)), lawn = (1.0 - hard) * smoothstep(0.01, 0.09, painted.g - max(painted.r, painted.b));
  float foot = max(length(dFdx(p)), length(dFdy(p)));
  if (lawn > 0.0) {
    // Real lawns are never of one green: some of it is dry, and the ground shows here and there.
    float dry = smoothstep(0.35, 0.80, noise2(p * 0.21) * 0.5 + noise2(p * 0.9) * 0.3 + noise2(p * 4.7) * 0.2);
    painted.rgb = mix(painted.rgb, mix(vec3(0.94, 1.08, 0.60), vec3(1.10, 1.00, 0.66), dry) * level * 0.92, 0.7 * lawn);
    painted.rgb = mix(painted.rgb, vec3(1.18, 1.03, 0.68) * level, 0.62 * winter * lawn);
  }
  // Where a car park or a road is cut into a slope.
  float wall = smoothstep(0.42, 0.55, steep) * asphalt;
  if (wall > 0.0) {
    painted.rgb = mix(painted.rgb, lattice(p, high, way, slopeGrass(p, high, face, winter, foot)), wall);
    asphalt *= 1.0 - wall;
  }
  if (bank > 0.0) {
    // The lower part is dark from the water.
    painted.rgb = mix(painted.rgb, stoneWall(p, high, way) * mix(0.86, 1.0, smoothstep(0.50, 0.65, surfaceKind)), bank);
    nEC = normalize(mix(nEC, flat_, bank));
  }
  if (water > 0.5) nEC = czm_xUp;
  // That is for steps of a few metres. Nobody walls up a hill.
  float blocks = smoothstep(0.46, 0.52, length(face)) * (1.0 - smoothstep(0.50, 0.60, length(way))) * smoothstep(0.08, 0.14, dot(flat_, czm_xUp)) * hard * (1.0 - water) * (1.0 - wall) * (1.0 - bank);
  if (blocks > 0.0) {
    painted.rgb = mix(painted.rgb, blockWall(p, high, face), blocks);
    nEC = normalize(mix(nEC, flat_, blocks));
    asphalt *= 1.0 - blocks;
  }
  // Grass and low bushes hold the ground on a steep slope, also on one that is only a few metres long.
  steep = max(steep, 0.8 * length(face));
  float wild = smoothstep(mix(0.17, 0.22, hard), mix(0.30, 0.34, hard), steep + 0.10 * (noise2(p * 0.55) - 0.5)) * (1.0 - water) * (1.0 - asphalt) * (1.0 - wall) * (1.0 - bank) * (1.0 - blocks);
  if (wild > 0.0) {
    painted.rgb = mix(painted.rgb, slopeGrass(p, high, face, winter, foot), wild);
    hard *= 1.0 - wild;
  }
  // The painted colours are those of a spring morning. Concrete that is as light as that would be white in the
  // sun, even more so on uneven land, and asphalt is painted darker than that of the streets.
  float uneven = max(steep, length(way));
  vec3 color = pow(painted.rgb, vec3(2.2)) / 1.42 * (1.0 - (0.34 + 0.16 * smoothstep(0.05, 0.20, uneven) * (1.0 - blocks)) * hard * (1.0 - asphalt) * (1.0 - water) * (1.0 - bank)) * (1.0 + 0.5 * asphalt);
  float near = (1.0 - smoothstep(14.0, 34.0, length(eye))) * hard * (1.0 - water) * (1.0 - bank);
  if (near > 0.0) {
    vec2 crack = cracks(p, 7.0, 0.45, foot) * near * mix(0.4, 1.0, asphalt);
    color = mix(color * (1.0 - 0.55 * crack.x), vec3(0.017, 0.017, 0.019), crack.y * asphalt * 0.9);
    color *= mix(vec3(1.0), DIRT, grime(p, 9.0) * near * (1.0 - asphalt));
  }
  // Nobody walks on a slope and polishes it. There are no puddles on it either.
  hard *= 1.0 - 0.8 * max(blocks, smoothstep(0.10, 0.30, uneven));
  vec4 light = walkedLight(color, p, eye, nEC, grains(p, asphalt) * (1.0 - water), asphalt, hard, water, 0.0, 0.0);
  return vec4(pow(light.rgb * czm_xStore, vec3(0.4545)), light.a);
}
`;

/** Light, sky, air and ground detail for the view on foot. */
export class Atmosphere {
  readonly daylight: Daylight;
  readonly weather = new Weather();
  private readonly east = new Cartesian3(1, 0, 0);
  private readonly north = new Cartesian3(0, 1, 0);
  private readonly up = new Cartesian3(0, 0, 1);
  private readonly origin = new Cartesian3();
  private readonly ground: Material;
  private range = 240;
  private towers = false;
  private steps = 12;
  /** How many spots around a pixel are looked at to find dark corners. 0 for none. */
  private tries = 0;
  private sunShadows: Options["shadows"] = "soft";
  private coming = false;
  /** Somebody sees the picture. On the way, only its effects are drawn already, so that their shaders get ready. */
  private seen = false;

  constructor(
    private readonly scene: Scene,
    clock: Clock,
    private readonly maps: ShadowMaps,
  ) {
    this.daylight = new Daylight(scene, clock);
    // Lamps need numbers beyond 1. The glow is dimmer where the graphics chip has none.
    const { halfFloatingPointTexture, colorBufferHalfFloat } = scene.context;
    const pixelDatatype = halfFloatingPointTexture && colorBufferHalfFloat ? PixelDatatype.HALF_FLOAT : PixelDatatype.UNSIGNED_BYTE;
    const small = { textureScale: 0.25, sampleMode: PostProcessStageSampleMode.LINEAR, pixelDatatype };
    const glow = new PostProcessStageComposite({
      name: "xplore_glow",
      stages: [
        new PostProcessStage({ name: "xplore_bright", fragmentShader: BRIGHT, ...small }),
        new PostProcessStage({ name: "xplore_blur_x", fragmentShader: blur(true), ...small }),
        new PostProcessStage({ name: "xplore_blur_y", fragmentShader: blur(false), ...small }),
      ],
    });
    const middle = { textureScale: 0.5, pixelDatatype };
    const corners = new PostProcessStageComposite({
      name: "xplore_corners",
      stages: [
        new PostProcessStage({ name: "xplore_corners_found", fragmentShader: CORNERS, uniforms: { tries: () => this.tries }, ...middle }),
        new PostProcessStage({ name: "xplore_corners_soft", fragmentShader: SOFTEN, ...middle }),
      ],
    });
    const look = new PostProcessStageComposite({
      name: "xplore_look",
      inputPreviousStageTexture: false,
      stages: [
        corners,
        glow,
        new PostProcessStage({
          name: "xplore_air",
          fragmentShader: LOOK,
          uniforms: {
            glowTexture: "xplore_glow",
            cornerTexture: "xplore_corners",
            corners: () => (this.tries ? 1 : 0),
            range: () => this.range,
            towers: () => (this.towers ? 1 : 0),
            mirrorSteps: () => (shared.wet > 0.02 || this.water ? this.steps : 0),
            behind: () => scene.backgroundColor,
          },
        }),
      ],
    });
    scene.postProcessStages.add(look);
    // The look paints its own sky.
    for (const part of [scene.skyBox, scene.skyAtmosphere, scene.sun, scene.moon]) if (part) part.show = false;
    this.ground = new Material({ fabric: { type: "XploreGround", source: GROUND }, translucent: false });
  }

  /** Whether there is water nearby that mirrors the city. */
  water = true;

  /** On the way to a place: what loads now is made for the light that comes. */
  prepare(): void {
    this.coming = true;
    this.shadows = this.sunShadows;
    const { globe } = this.scene;
    if (globe.material === this.ground) return;
    globe.material = this.ground;
    const { sources } = globe._surfaceShaderSet.baseFragmentShaderSource;
    const last = sources.length - 1;
    // Cesium knows no light on the ground but the sun's, so ours goes in between.
    for (const [from, to] of [
      ["color = alphaBlend(materialColor, color);", "color = walkedGround(color, v_positionEC, normalize(v_normalEC));"],
      ["    float alpha = value.a;", "    if (textureAlpha > 0.0) surfaceKind = value.a;\n    float alpha = 1.0;"],
    ]) {
      if (!sources[last].includes(from)) throw new Error(`Cesium's ground shader changed: ${from}`);
      sources[last] = sources[last].replace(from, to);
    }
  }

  /** Sets everything up around the place where the player arrives. With `towers`, tall things stand out of the mist. */
  enter(at: Cartesian3, range: number, towers: boolean): void {
    this.range = range;
    this.towers = towers;
    const { east, north, up } = this;
    const frame = Transforms.eastNorthUpToFixedFrame(at);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_X, east);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Y, north);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Z, up);
    Cartesian3.clone(at, this.origin);
    this.seen = true;
    this.maps.enter(at);
    this.shadows = this.sunShadows;
    this.weather.arrive(this.daylight);
    this.update(0);
  }

  /** Metres east and north of the spot where the player arrived. */
  place(lon: number, lat: number): [number, number] {
    const away = Cartesian3.subtract(Cartesian3.fromDegrees(lon, lat), this.origin, new Cartesian3());
    return [Cartesian3.dot(away, this.east), Cartesian3.dot(away, this.north)];
  }

  set shadows(kind: Options["shadows"]) {
    this.sunShadows = kind;
    this.scene.shadowMap.enabled = this.seen || this.coming;
    this.maps.quality = kind;
  }

  /** How exact the mirror images on wet streets are. 0 for none. */
  set mirrors(steps: number) {
    this.steps = steps;
  }

  /** How exactly corners are found that get little light. 0 for none. */
  set corners(tries: number) {
    this.tries = tries;
  }

  /** How far one can see, in metres. */
  set view(range: number) {
    this.range = range;
  }

  /** Nobody sees what is drawn on the way to another place. */
  leave(): void {
    this.seen = false;
  }

  /** The sky is painted last. Until then its colour has to be there already, or roofs and branches would have dark edges. */
  private fillSky(): void {
    const { camera, backgroundColor } = this.scene;
    const { horizon, zenith, sky, sun, store, cloud, fog, flakes } = shared;
    const high = clamp(Cartesian3.dot(camera.directionWC, this.up) + 0.2, 0.1, 1) ** 0.55;
    const [clouds, lost] = [0.8 * clamp(cloud / 0.75), 0.85 * Math.max(fog, 0.7 * flakes)];
    for (const [to, k] of [["red", "x"], ["green", "y"], ["blue", "z"]] as const) {
      const clear = mix(horizon[k], zenith[k], high);
      const light = mix(mix(clear, sky[k] * 0.83 + sun[k] * 0.3, clouds), horizon[k] * 0.94, lost);
      // As exact as the picture can keep it, see `KEPT`.
      backgroundColor[to] = Math.round(255 * clamp(light * store) ** (1 / 2.2)) / 255;
    }
  }

  private readonly moved = new Cartesian3();
  private readonly smooth = new Sampler({ minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR });
  /** To be called for every frame, after the camera has moved. */
  update(dt: number): void {
    if (!this.seen) return;
    const { camera, postProcessStages } = this.scene;
    shared.time = (shared.time + dt) % 3600; // A whole number of rounds for the traffic lights.
    this.weather.update(dt);
    this.daylight.update(dt, this.up);
    this.maps.on = this.daylight.shadows;
    // Measured from where the player arrived, because numbers the size of the
    // Earth are too coarse for grains of asphalt.
    Cartesian3.subtract(camera.positionWC, this.origin, this.moved);
    Cartesian3.fromElements(Cartesian3.dot(this.moved, this.east), Cartesian3.dot(this.moved, this.north), Cartesian3.dot(this.moved, this.up), shared.player);
    shared.player.z += 1.65;
    const view = camera.viewMatrix;
    Matrix4.multiplyByPointAsVector(view, this.east, shared.east);
    Matrix4.multiplyByPointAsVector(view, this.north, shared.north);
    Matrix4.multiplyByPointAsVector(view, this.up, shared.up);
    lookFrom(view);
    this.fillSky();
    // The glow is a small picture, and would show as blocks without this.
    const glow = postProcessStages.getOutputTexture("xplore_glow");
    if (glow && glow.sampler !== this.smooth) glow.sampler = this.smooth;
  }
}
