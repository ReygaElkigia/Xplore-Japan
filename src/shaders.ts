import {
  Cartesian2,
  Cartesian3,
  Cartesian4,
  CustomShader,
  CustomShaderTranslucencyMode,
  GeometryPipelineStage,
  ImageBasedLighting,
  LightingModel,
  Matrix4,
  Sampler,
  type Scene,
  ShadowMapShader,
  Texture,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureUniform,
  UniformType,
  VaryingType,
} from "cesium";
import { FACADE } from "./facade";
import type { Light } from "./mesh";
import { shared } from "./shared";
import { IN_LEAF } from "./street-sheet";
import type { TilesetKind } from "./streaming";

/**
 * For every model and all city tiles. Cesium would work out what light the sky throws on each of them,
 * one by one, and then make all their shaders once more to use that. We have light of our own.
 */
export const OWN_LIGHT = { imageBasedLighting: new ImageBasedLighting({ imageBasedLightingFactor: Cartesian2.ZERO }), environmentMapOptions: { enabled: false } };
OWN_LIGHT.imageBasedLighting.update = () => {};

/** Shared by buildings and the sky: what a direction looks at, in linear light. */
export const SKY = /* glsl */ `
vec3 skyLight(float up) {
  return up > 0.0 ? mix(czm_xHorizon, czm_xZenith, pow(up, 0.55)) : mix(czm_xHorizon * 0.6, czm_xBounce * 0.5, smoothstep(0.0, 0.25, -up));
}
`;

/** Light of the street lamps, shops and signs around. See lamps.ts. */
export const LAMPLIGHT = /* glsl */ `
vec3 lampsAt(vec2 at, float above) {
  if (czm_xNight < 0.01) return vec3(0.0);
  vec3 light = textureLod(czm_xLamps, (at - czm_xLampsAt.xy) * czm_xLampsAt.z, 0.0).rgb;
  // Lamps hang a few metres over the street. Above them it gets dark.
  light *= light * 1.5 * exp(-max(above - 4.5, 0.0) * 0.24);
  // Those of cars are low, and shine along the road.
  vec2 car = textureLod(czm_xBeams, (at - czm_xBeamsAt.xy) * czm_xBeamsAt.z, 0.0).rg;
  car *= car * exp(-max(above - 0.8, 0.0) * 1.3);
  return (light + vec3(1.0, 0.96, 0.86) * 1.7 * car.r + vec3(1.0, 0.05, 0.03) * 0.9 * car.g) * czm_xNight;
}
// Eyes get used to a bright spot at night: snow under a lamp is white, but one still sees its shape.
vec3 usedTo(vec3 light) {
  return light / (1.0 + 0.9 * czm_xNight * max(max(light.r, max(light.g, light.b)) - 0.55, 0.0));
}
`;

/** How much of the sun a surface throws back to the eye: a small white spot on glass and paint, a wide sheen on stone. */
export const SHEEN = /* glsl */ `
float sheen(vec3 n, vec3 toEye, float gloss) {
  vec3 between = normalize(toEye + czm_lightDirectionEC);
  float rough = mix(0.60, 0.11, min(gloss, 1.0)), a = rough * rough;
  float d = pow(max(dot(n, between), 0.0), 2.0) * (a * a - 1.0) + 1.00001, l = max(dot(czm_lightDirectionEC, between), 0.0);
  return 0.04 * a * a / (d * d * max(0.1, l * l) * (a * 4.0 + 2.0)) * min(1.0, 4.0 * max(dot(n, czm_lightDirectionEC), 0.0));
}
`;

const CLOUDY = /* glsl */ `
float hash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
// Two clouds of noise. They come from a picture, which is far quicker than to work them out.
vec2 noise2(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 g = textureLod(czm_xGrain, (i.xy + vec2(37.0, 239.0) * i.z + f.xy + 0.5) / 256.0, 0.0);
  return mix(g.rb, g.ga, f.z);
}
float noise(vec3 p) { return noise2(p).x; }
`;

/**
 * What stands on the street is drawn a little nearer than it is, along the way one looks, so that it
 * looks the same. The land below is a few centimetres off here and there, and would cover it.
 */
export const NEARER = /* glsl */ `
vec3 nearer(vec3 at, float share) {
  // The sun looks at it without perspective, and must see it where it is.
  if (czm_projection[3][3] > 0.5) return at;
  vec3 eye = czm_inverseModelView[3].xyz;
  return mix(at, eye, share * min(1.0, 37.0 / max(distance(at, eye), 1e-3)));
}
`;

/** Heights of the ground around the player, for shops that stand on it, and how it leans for the light. */
export const GROUND = { cells: 160, step: 4 };
const HEIGHTS = /* glsl */ `
// Metres east and north of where the player arrived.
vec2 spotOf(vec3 eye) { return czm_xPlayer.xy + vec2(dot(eye, czm_xEast), dot(eye, czm_xNorth)); }
float whole(ivec2 at) { vec4 texel = texelFetch(czm_xGround, at, 0); return texel.r * 255.0 * 256.0 + texel.g * 255.0; }
// Height of the street, over that where the player arrived.
float groundAt(vec2 at) {
  vec2 q = clamp((at - czm_xGroundAt.xy) / ${GROUND.step}.0, vec2(0.0), vec2(${GROUND.cells - 1.01}));
  ivec2 i = ivec2(q);
  vec2 f = fract(q);
  return mix(mix(whole(i), whole(i + ivec2(1, 0)), f.x), mix(whole(i + ivec2(0, 1)), whole(i + ivec2(1, 1)), f.x), f.y) / 65535.0 * 400.0 - 200.0;
}
`;

/** What a place looks like, the same for every building there. */
export interface CityStyle {
  /** How many shops and signs there are: 0 for none, 1 as usual. */
  shops: number;
  /** Height in metres up to which buildings are of timber and plaster. */
  timberTo: number;
}

/** Surfaces that are not buildings. */
const COLOR: Partial<Record<TilesetKind, string>> = {
  brid: "mix(vec3(0.42, 0.42, 0.40), real, 0.35) * (0.94 + 0.12 * step(0.06, fract(h / 1.2)))",
  frn: "u_shops == 0.0 && HAS_PHOTO > 0 ? castleWall(fsInput.attributes.positionMC, up, n) : HAS_PHOTO > 0 ? real : vec3(0.20, 0.22, 0.24)",
};

/** The dry stone walls around a castle, which the city data has as things in the street. */
const CASTLE_WALL = /* glsl */ `
vec3 castleWall(vec3 p, vec3 up, vec3 n) {
  if (abs(dot(n, up)) > 0.72) return vec3(0.40, 0.37, 0.30) * (0.8 + 0.4 * noise(p * 2.0));
  vec3 across = normalize(cross(up, n));
  vec2 q = vec2(dot(p, across), dot(p, up)) / vec2(1.2, 0.8);
  q.x += 0.5 * mod(floor(q.y), 2.0);
  q += 0.22 * vec2(noise(vec3(q * 1.3, 1.0)), noise(vec3(q * 1.3, 7.0)));
  vec2 at = floor(q), f = fract(q);
  float joint = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
  vec3 rock = vec3(0.42, 0.38, 0.31) * (0.68 + 0.55 * hash(at.x * 3.7 + at.y * 53.0)) * (0.86 + 0.28 * noise(p * 4.0));
  float close = 1.0 - smoothstep(0.25, 0.7, max(fwidth(q.x), fwidth(q.y)));
  return mix(vec3(0.37, 0.34, 0.28), rock * mix(0.35, 1.0, smoothstep(0.02, 0.10, joint)), close);
}
`;

const isBuilding = (kind: TilesetKind) => kind === "base" || kind === "bldg";

interface Surface {
  /** GLSL functions that `color` needs. */
  helpers: string;
  /** GLSL for the colour of a spot, in linear light. */
  color: string;
  /** The model has good normals, also for round shapes. */
  smooth?: boolean;
  /** GLSL for how the surface leans here because of its joints and ribs, in the axes of the model. */
  bend?: string;
  /** GLSL for what is seen in a shiny spot that throws light back along `bounce`. */
  mirror?: string;
  /** One sees through it. */
  clear?: boolean;
}

/** Everything in the city stands in the same light; only the surface differs. */
const source = ({ helpers, color, smooth = false, bend, mirror = "skyLight(dot(bounce, upEC) + 0.05)", clear = false }: Surface) => /* glsl */ `
#ifdef HAS_BASE_COLOR_TEXTURE
#define HAS_PHOTO 1
#else
#define HAS_PHOTO 0
#endif
// How bright this spot stays when the sun does not reach it. See castSunShadows.
float skyShare = 1.0;
// Light that a thing gives off by itself, such as a lamp or a window at night.
vec3 glowing = vec3(0.0);
// How much a lamp dazzles, 0 to 1. Goes to the picture effects in place of how opaque a spot is.
float glare = 0.0;
// How much rain and snow reach this spot.
float weathered = 1.0;
// Leaves are lit like the round crown that they belong to, from both sides, and let some light through.
float leafy = 0.0;
// How much of the snow stays on this leaf: 1 for those on top of a branch, 0 for those below.
float laden = 0.5;
// Metres over the street, where the surface has worked that out.
float overStreet = -99.0;
// How much of what the sun does on a shiny surface can be seen on this one.
float gleam = 1.0;
// How far light spreads inside of this, which makes the edges of shadows on skin soft. Only for things that move.
float spread = 0.0;
${SKY}
${LAMPLIGHT}
${SHEEN}
${HEIGHTS}
${CLOUDY}${helpers}
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 upEC = czm_xUp;
  vec3 toEye = -normalize(fsInput.attributes.positionEC);
  // From the shape itself: the normals in the data are missing on some walls.
  vec3 nEC = normalize(cross(dFdx(fsInput.attributes.positionEC), dFdy(fsInput.attributes.positionEC)));
  if (dot(nEC, toEye) < 0.0) nEC = -nEC;
  // Where the data does have one for the whole wall, that is steadier: a wall can be a kilometre from
  // the origin of its tile, and then the smallest error moves the windows.
  vec3 given = fsInput.attributes.normalEC;
  float agree = dot(given, nEC);
  ${smooth ? "nEC = normalize(given) * (dot(given, toEye) < 0.0 ? -1.0 : 1.0);" : "if (abs(agree) > 0.9 && dot(fwidth(given), vec3(1.0)) < 1e-4) nEC = normalize(given) * sign(agree);"}
  mat3 toModel = transpose(mat3(czm_modelView));
  vec3 up = normalize(toModel * upEC);
  vec3 n = normalize(toModel * nEC);
  // Metres above the street where the player arrived.
  float h = dot(fsInput.attributes.positionEC, upEC) + czm_xPlayer.z;
  float gloss = 0.0;
  vec3 real = material.diffuse;
  vec3 color = ${color};
  ${bend ? `nEC = normalize(nEC + mat3(czm_modelView) * (${bend}));` : ""}

  if (leafy > 0.5) nEC = normalize(given);
  float facing = dot(nEC, upEC);
  // Rain darkens what it falls on, and leaves it shining.
  float open = smoothstep(0.25, 0.85, facing);
  float wet = czm_xWet * weathered * mix(0.30, 1.0, open);
  color *= 1.0 - 0.38 * wet;
  gloss = max(gloss, 0.75 * czm_xWet * weathered * open);
  if (czm_xSnow * weathered > 0.01) {
    vec2 at = spotOf(fsInput.attributes.positionEC);
    // On trees it stays on some of the branches.
    float snow = leafy > 0.5 ? smoothstep(0.46, 0.62, facing * 0.30 + 0.34 * noise(vec3(at, h) * 2.3) + 0.44 * laden) : smoothstep(0.42, 0.72, facing + 0.22 * (noise(vec3(at * 1.4, 3.0)) - 0.5));
    snow *= smoothstep(0.05, 0.4, czm_xSnow * weathered);
    color = mix(color, vec3(0.80, 0.84, 0.90), snow);
    gloss *= 1.0 - snow;
  }
  float sun = max((dot(nEC, czm_lightDirectionEC) + 0.4 * leafy) / (1.0 + 0.4 * leafy), 0.0);
  vec3 soft = mix(czm_xBounce, czm_xSky, 0.5 + 0.5 * facing);
  if (czm_xNight > 0.01) {
    vec2 spot = spotOf(fsInput.attributes.positionEC + nEC * 1.3);
    if (overStreet < -90.0) overStreet = h - groundAt(spot);
    soft += lampsAt(spot, overStreet) * mix(0.42, 0.8, clamp(facing, 0.0, 1.0));
    ${smooth ? "// Floodlights stand on the ground and shine up.\n    soft += u_flood * czm_xNight * (1.0 - 0.45 * facing);" : ""}
  }
  vec3 shade = usedTo(color * soft) + glowing * (1.0 + 0.6 * czm_xNight);
  vec3 light = shade + color * czm_xSun * sun;
  // Leaves between the eye and the sun shine in a fresh green, and blossom in white.
  if (leafy > 0.5) light += color * mix(vec3(1.35, 1.25, 0.45), vec3(0.9), smoothstep(0.5, 0.9, color.b / max(color.g, 1e-3))) * czm_xSun * 0.7 * pow(max(dot(-toEye, czm_lightDirectionEC), 0.0), 3.0);
  if (gloss > 0.01) {
    float fresnel = 0.06 + 0.8 * pow(1.0 - max(dot(nEC, toEye), 0.0), 4.0);
    vec3 bounce = reflect(-toEye, nEC);
    vec3 mirrored = ${mirror} * min(fresnel * gloss, 0.92);
    light += mirrored + czm_xSun * sheen(nEC, toEye, gloss) * gleam;
    shade += mirrored;
  }
  skyShare = clamp(dot(shade, vec3(1.0)) / max(dot(light, vec3(1.0)), 1e-5), 0.0, 1.0);
  // Seen after conversion to screen colours, where equal steps look equal.
  skyShare = pow(skyShare, 0.4545);
  material.diffuse = light * czm_xStore;
#ifdef ALPHA_MODE_MASK
  material.alpha = step(u_alphaCutoff, material.alpha);
#else
  // Photos of walls bring an alpha of their own, but the last step of a frame takes it for a wet street.
  ${clear ? "" : "material.alpha = 1.0;"}
#endif
  if (glare > 0.01) material.alpha = 0.45 * (1.0 - min(glare, 1.0));
}
`;

const cache = new Map<TilesetKind, CustomShader>();
let style: CityStyle = { shops: 1, timberTo: 0 };
let arrival = 0;

const buildings = () => (["base", "bldg"] as const).map((kind) => cache.get(kind)).filter((s): s is CustomShader => !!s && !s.isDestroyed());

/**
 * Takes heights over the spot of arrival, row by row from the south-west corner, which
 * lies `east` and `north` whole metres from that spot.
 */
export function setGround(scene: Scene, heights: Float32Array, east: number, north: number): void {
  const { cells, step } = GROUND;
  const bytes = new Uint8Array(cells * cells * 4);
  heights.forEach((h, i) => {
    const n = Math.max(0, Math.min(65_535, Math.round(((h + 200) / 400) * 65_535)));
    // How the ground leans to the east and north.
    const [x, y] = [i % cells, Math.floor(i / cells)];
    const [a, b] = [Math.max(0, x - 1), Math.min(cells - 1, x + 1)];
    const [c, d] = [Math.max(0, y - 1), Math.min(cells - 1, y + 1)];
    const [east_, north_] = [(heights[y * cells + a] - heights[y * cells + b]) / ((b - a) * step), (heights[c * cells + x] - heights[d * cells + x]) / ((d - c) * step)];
    const long = Math.hypot(east_, north_, 1);
    bytes.set([n >> 8, n & 255, Math.round((east_ / long) * 127 + 128), Math.round((north_ / long) * 127 + 128)], i * 4);
  });
  const source = { width: cells, height: cells, arrayBufferView: bytes };
  if (shared.ground) shared.ground.copyFrom({ source });
  else {
    const exact = { minificationFilter: TextureMinificationFilter.NEAREST, magnificationFilter: TextureMagnificationFilter.NEAREST };
    shared.ground = new Texture({ context: scene.context, source, flipY: false, sampler: new Sampler(exact) });
  }
  Cartesian3.fromElements(east, north, 0, shared.groundAt);
}

const precinct = { at: new Cartesian3(), on: false, seen: new Cartesian4() };

export const sheet = (url: string) => ({
  type: UniformType.SAMPLER_2D,
  value: new TextureUniform({ url, repeat: false, minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, maximumAnisotropy: 8 }),
});

/**
 * A surface for models of our own. `sheet` is a picture of their own in place of the signs, `flood` is
 * light on them at night, `street` is for things that stand on the street.
 */
export function paintedShader(helpers: string, color: string, { sheet: own, flood = [0, 0, 0], street = false }: { sheet?: string; flood?: Light; street?: boolean } = {}): CustomShader {
  const text = source({ helpers, color, smooth: true }).replaceAll("u_sheet", own ? "u_sheet" : "czm_xSigns");
  return new CustomShader({
    lightingModel: LightingModel.UNLIT,
    ...(street && {
      varyings: { v_spot: VaryingType.VEC3, v_own: VaryingType.VEC3 },
      vertexShaderText: /* glsl */ `
        ${NEARER}
        void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
          v_own = vsInput.attributes.positionMC;
          // Leaves and flags move in the wind.
          vec2 stuff = vsInput.attributes.texCoord_1;
          if (stuff.x == 25.0 || stuff.x == 31.0) {
            float gust = czm_xTime * (1.1 + 1.6 * czm_xWind) + dot(v_own.xy, vec2(0.31, 0.23));
            vec3 sway = vec3(sin(gust), cos(gust * 0.83 + 1.0), 0.5 * sin(gust * 2.1)) * 0.6 + vec3(sin(gust * 4.3 + v_own.z * 3.0), sin(gust * 3.7 + v_own.x * 5.0), 0.0) * 0.4;
            v_own += sway * (stuff.x == 25.0 ? 0.03 + 0.16 * czm_xWind : stuff.y * (0.3 + czm_xWind));
          }
          v_spot = (czm_modelView * vec4(v_own, 1.0)).xyz;
          vsOutput.positionMC = nearer(v_own, 0.04);
        }`,
    }),
    uniforms: {
      u_flood: { type: UniformType.VEC3, value: new Cartesian3(...flood) },
      ...(own && { u_sheet: sheet(own) }),
    },
    fragmentShaderText: street ? text.replaceAll("fsInput.attributes.positionEC", "v_spot").replaceAll("fsInput.attributes.positionMC", "v_own") : text,
  });
}

/**
 * A surface for things that move, see movers.ts. `move` is GLSL that puts a corner in its place: it
 * gets `p` and `n`, the corner and its normal as they were drawn, and has to change them. `moves` are
 * functions for that, and `says` are more values that it hands to the surface. `own` are colours that can change.
 */
/** For things that move and are seen from close by. */
export const RAISED = /* glsl */ `
// Leans the surface as if it rose by so many metres, but never steeper than a roof.
vec3 raised(vec3 n, float high) {
  vec3 dx = dFdx(v_spot), dy = dFdy(v_spot);
  vec2 rise = vec2(dFdx(high), dFdy(high)), most = 0.8 * vec2(length(dx), length(dy));
  rise = clamp(rise, -most, most);
  vec3 u = cross(dy, n), v = cross(n, dx);
  float d = dot(dx, u);
  return normalize(abs(d) * n - sign(d) * (rise.x * u + rise.y * v));
}
// Some light goes through the skin and comes out red, most of all where the sun is about to leave it.
vec3 throughSkin(vec3 color, vec3 n) {
  float dusk = dot(n, czm_lightDirectionEC);
  return color * czm_xSun * vec3(0.30, 0.085, 0.04) * smoothstep(-0.45, 0.05, dusk) * smoothstep(0.75, 0.05, dusk);
}
`;

export function movingShader({ move, moves = "", says = {}, own = {}, ...surface }: Omit<Surface, "smooth" | "bend"> & { move: string; moves?: string; says?: Record<string, VaryingType>; own?: Record<string, Light> }): CustomShader {
  return new CustomShader({
    lightingModel: LightingModel.UNLIT,
    translucencyMode: surface.clear ? CustomShaderTranslucencyMode.TRANSLUCENT : CustomShaderTranslucencyMode.INHERIT,
    varyings: { v_spot: VaryingType.VEC3, v_own: VaryingType.VEC3, v_normal: VaryingType.VEC3, v_local: VaryingType.VEC3, ...says },
    uniforms: Object.fromEntries(Object.entries({ u_flood: [0, 0, 0] as Light, ...own }).map(([name, light]) => [name, { type: UniformType.VEC3, value: new Cartesian3(...light) }])),
    vertexShaderText: /* glsl */ `
      ${NEARER}
      vec3 rolled(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
      vec3 leaned(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
      vec3 turned(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
      ${moves}
      void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
        vec3 p = vsInput.attributes.positionMC, n = vsInput.attributes.normalMC;
        ${move}
        // The Earth is round.
        p.z -= dot(p.xy, p.xy) / 12.742e6;
        v_own = p;
        v_normal = mat3(czm_modelView) * n;
        v_spot = (czm_modelView * vec4(p, 1.0)).xyz;
        vsOutput.positionMC = nearer(p, 0.04);
      }`,
    fragmentShaderText: source({ ...surface, smooth: true })
      .replaceAll("spotOf(fsInput.attributes.positionEC) * 1.4", "v_local.xy * 1.4")
      // Close to its surface, or a car would stand in its own beams.
      .replaceAll("nEC * 1.3", "nEC * 0.12")
      .replaceAll("fsInput.attributes.positionEC", "v_spot")
      .replaceAll("fsInput.attributes.positionMC", "v_own")
      .replaceAll("fsInput.attributes.normalEC", "v_normal"),
  });
}

export function shaderFor(kind: TilesetKind): CustomShader {
  let shader = cache.get(kind);
  if (!shader || shader.isDestroyed()) {
    const building = isBuilding(kind);
    shader = new CustomShader({
      lightingModel: LightingModel.UNLIT,
      uniforms: {
        u_shops: { type: UniformType.FLOAT, value: style.shops },
        ...(building && {
          u_timber_to: { type: UniformType.FLOAT, value: style.timberTo },
          u_arrival: { type: UniformType.FLOAT, value: arrival },
          u_precinct: { type: UniformType.VEC4, value: Cartesian4.clone(precinct.seen) },
        }),
      },
      fragmentShaderText: source(
        building
          ? { helpers: CASTLE_WALL + FACADE, color: "facade(fsInput, up, n, h, gloss)", bend: "along * relief.x + up * relief.y", mirror: "opposite(bounce, normalize(cross(cross(upEC, nEC), upEC)), spotOf(fsInput.attributes.positionEC), gloss)" }
          : { helpers: kind === "frn" ? CASTLE_WALL : "", color: COLOR[kind]! },
      ),
    });
    cache.set(kind, shader);
  }
  return shader;
}

export function setCityStyle(next: CityStyle): void {
  style = next;
  for (const shader of cache.values()) if (!shader.isDestroyed()) shader.setUniform("u_shops", next.shops);
  for (const shader of buildings()) shader.setUniform("u_timber_to", next.timberTo);
}

/** How high above the ellipsoid the street lies where the player arrived. Heights in the shaders count from there. */
export function setArrival(height: number): void {
  arrival = height;
  for (const shader of buildings()) shader.setUniform("u_arrival", height);
}

/** The middle of the grounds of a temple, or nothing where there is none. See `TEMPLE`. */
export function setPrecinct(at?: Cartesian3): void {
  precinct.on = !!at;
  if (at) Cartesian3.clone(at, precinct.at);
}

/** Tells the shaders, which work from the camera, where the temple is now. */
export function lookFrom(view: Matrix4): void {
  const { at, on, seen } = precinct;
  if (!on && !seen.w) return;
  const { x, y, z } = Matrix4.multiplyByPoint(view, at, new Cartesian3());
  Cartesian4.fromElements(x, y, z, on ? 1 : 0, seen);
  for (const shader of buildings()) shader.setUniform("u_precinct", seen);
}

/**
 * The files list what they hold (positions, texture coordinates and so on) in random
 * order. Cesium then takes the same shader for a new one, and compiles it up to 24
 * times: half a minute on a first visit, and a hitch at every new street. The plain
 * colours that some files give their buildings do the same, and we do not use them.
 */
export function shareShaders(): void {
  const process = GeometryPipelineStage.process;
  GeometryPipelineStage.process = (resources, primitive, frameState) => {
    primitive.attributes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const own = primitive.material?.metallicRoughness;
    if (own && buildings().some((shader) => shader === resources.model.customShader)) own.baseColorFactor = own.metallicFactor = own.roughnessFactor = undefined;
    process.call(GeometryPipelineStage, resources, primitive, frameState);
  };
}

/** All that a map of shadows needs to know about things on the street: where the cards with leaves and twigs have holes. */
const HOLES = /* glsl */ `
in vec2 v_texCoord_0;
in vec2 v_texCoord_1;
in vec3 v_own;
${CLOUDY}
${IN_LEAF}
void main() {
  float stuff = floor(v_texCoord_1.x + 0.5), extra = v_texCoord_1.y;
  if (stuff == 24.0 || stuff == 25.0) {
    // Leaves come and go as they do in model-paint.ts.
    float leaves = leavesOn(floor(extra));
    if (stuff == 25.0 ? leaves < 0.99 && fract(extra) * 0.7 + 0.3 * noise(v_own * 3.1) >= leaves : twigHidden(extra, v_texCoord_0)) discard;
    // Where the map is too coarse for a leaf, a share of the light gets through.
    float share = 0.26 + 0.40 * hash3(floor(v_own * 60.0));
    if (texture(czm_xSigns, v_texCoord_0).a < mix(0.45, share, smoothstep(0.0012, 0.0050, max(fwidth(v_texCoord_0.x), fwidth(v_texCoord_0.y))))) discard;
  }
  out_FragColor = vec4(1.0);
}
`;

/** Four times as many looks at the map of shadows for skin, so that they also cover four times the area. */
const SOFTLY = /* glsl */ `
float visibility = 0.0;
if (spread > 0.0) {
  vec2 middle = shadowParameters.texCoords;
  shadowParameters.texelStepSize *= spread;
  for (int i = 0; i < 4; i++) {
    shadowParameters.texCoords = middle + shadowParameters.texelStepSize * (vec2(i & 1, i >> 1) * 3.0 - 1.5);
    visibility += 0.25 * czm_shadowVisibility(shadowMap_texture, shadowParameters);
  }
} else visibility = czm_shadowVisibility(shadowMap_texture, shadowParameters);
`;

/**
 * Cesium darkens everything in shadow by one fixed amount, including walls that
 * face away from the sun and were never lit by it. This takes away only the
 * sunlight, and leaves the bluish light from the sky.
 */
export function castSunShadows(): void {
  const cast = ShadowMapShader.createShadowCastFragmentShader;
  ShadowMapShader.createShadowCastFragmentShader = (fs, ...rest) => {
    const result = cast(fs, ...rest);
    // Without this, a tree would throw the shadow of whole cards.
    if (fs.sources.some((s) => s.includes("vec3 model(FragmentInput")) && fs.sources.some((s) => s.includes("v_own"))) result.sources = [HOLES];
    return result;
  };
  const create = ShadowMapShader.createShadowReceiveFragmentShader;
  ShadowMapShader.createShadowReceiveFragmentShader = (fs, map, cast, isTerrain, hasNormal) => {
    const result = create(fs, map, cast, isTerrain, hasNormal);
    const known = result.sources.some((s) => s.includes("float skyShare"));
    const shaded = known ? "skyShare * vec3(0.97, 1.0, 1.05)" : "vec3(0.6)";
    const last = result.sources.length - 1;
    const swap = (from: string, to: string) => {
      if (!result.sources[last].includes(from)) throw new Error(`Cesium's shadows changed: ${from}`);
      result.sources[last] = result.sources[last].replace(from, to);
    };
    swap("out_FragColor.rgb *= visibility;", `out_FragColor.rgb *= mix(${shaded}, vec3(1.0), visibility);`);
    // Things that are drawn nearer than they are, see NEARER.
    if (result.sources.some((s) => s.includes("v_spot"))) swap("vec4(v_positionEC, 1.0)", "vec4(v_spot, 1.0)");
    if (result.sources.some((s) => s.includes("float spread") && s.includes("v_local"))) {
      // Cesium only knows where the sides of moving things looked before these turned.
      swap("normalize(v_normalEC)", "normalize(v_normal) * (dot(v_normal, v_spot) > 0.0 ? -1.0 : 1.0)");
      swap("applyNormalOffset(positionEC, normalEC, nDotL);", "positionEC.xyz += (0.008 + 0.0015 * depth) * (1.3 - nDotL) * normalEC;");
      swap("float visibility = czm_shadowVisibility(shadowMap_texture, shadowParameters);", SOFTLY);
    }
    return result;
  };
}
