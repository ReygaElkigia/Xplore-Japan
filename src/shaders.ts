import { CustomShader, LightingModel, ShadowMapShader } from "cesium";
import type { TilesetKind } from "./streaming";

/** Shared by buildings and the sky: what a direction looks at, in linear light. */
export const SKY = /* glsl */ `
vec3 skyLight(float up) {
  vec3 horizon = vec3(0.62, 0.72, 0.82), zenith = vec3(0.16, 0.34, 0.68), ground = vec3(0.20, 0.19, 0.18);
  return up > 0.0 ? mix(horizon, zenith, pow(up, 0.55)) : mix(horizon * 0.6, ground, smoothstep(0.0, 0.25, -up));
}
`;

/** Colour for surfaces the source data leaves plain white. */
const PLAIN: Record<TilesetKind, string> = {
  base: "facade(fsInput, up, n, h, gloss)",
  bldg: "facade(fsInput, up, n, h, gloss)",
  brid: "vec3(0.36, 0.36, 0.34)",
  frn: "vec3(0.20, 0.22, 0.24)",
  veg: "mix(vec3(0.06, 0.13, 0.04), material.diffuse * 0.4, 0.35)",
};

/**
 * Sun and sky light on the city. The facade photos were taken from the air on a
 * hazy day, so they are first brought back to the colour of the wall itself.
 *
 * Buildings without photos get generic floors and windows for a sense of scale.
 */
const source = (kind: TilesetKind) => /* glsl */ `
// How bright this spot stays when the sun does not reach it. See castSunShadows.
float skyShare = 1.0;
${SKY}
float hash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

vec3 facade(FragmentInput fsInput, vec3 up, vec3 n, float h, inout float gloss) {
  float id = float(fsInput.featureIds.featureId_0);
  float style = hash(id + 11.0);
  vec3 wall = style < 0.35 ? vec3(0.50, 0.47, 0.41) : style < 0.6 ? vec3(0.42, 0.43, 0.44) : style < 0.8 ? vec3(0.62, 0.60, 0.56) : vec3(0.36, 0.27, 0.21);
  wall *= 0.8 + 0.35 * hash(id + 7.0);
  if (abs(dot(n, up)) > 0.6) return vec3(0.24, 0.25, 0.25);
  float along = dot(fsInput.attributes.positionMC, normalize(cross(up, n)));
  vec2 cell = vec2(along / (1.8 + 1.8 * hash(id + 3.0)), h / 3.2);
  vec2 blur = fwidth(cell) + 0.004;
  vec2 p = fract(cell);
  vec2 low = vec2(0.14, 0.26), high = vec2(0.86, 0.82);
  vec2 edge = smoothstep(low - blur, low + blur, p) * (1.0 - smoothstep(high - blur, high + blur, p));
  // The middle bar of a sliding window, and the shaded recess under its top edge.
  float bar = 1.0 - smoothstep(0.012, 0.012 + blur.x, abs(p.x - 0.5));
  float recess = smoothstep(high.y - 0.10 - blur.y, high.y - blur.y, p.y);
  float slab = 1.0 - smoothstep(0.03, 0.03 + blur.y, p.y);
  // Fades to an even tone in the distance, where windows would only flicker.
  float visible = 1.0 - smoothstep(0.3, 0.9, max(blur.x, blur.y));
  float window = mix(0.36, edge.x * edge.y * (1.0 - bar), visible);
  float room = hash(floor(cell.x) * 7.1 + floor(cell.y) * 13.7 + id);
  vec3 glass = mix(vec3(0.03, 0.04, 0.05), vec3(0.34, 0.31, 0.26), step(0.72, room) * 0.7) * (1.0 - 0.6 * recess);
  gloss = window * 0.9;
  return mix(wall * (1.0 - 0.22 * slab * visible), glass, window);
}

void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 upEC = normalize((czm_view * vec4(normalize(czm_viewerPositionWC), 0.0)).xyz);
  vec3 toEye = -normalize(fsInput.attributes.positionEC);
  vec3 nEC = normalize(fsInput.attributes.normalEC);
  if (dot(nEC, toEye) < 0.0) nEC = -nEC;
  mat3 toModel = transpose(mat3(czm_modelView));
  vec3 up = normalize(toModel * upEC);
  vec3 n = normalize(toModel * nEC);
  float distance = length(fsInput.attributes.positionEC);
  float gloss = 0.0;
#ifdef HAS_BASE_COLOR_TEXTURE
  vec3 photo = material.diffuse;
  float grey = dot(photo, vec3(0.2126, 0.7152, 0.0722));
  // Takes the haze out: blue-grey light that lies over dark parts and dulls colours.
  photo = max(mix(vec3(grey), photo, 1.45) - vec3(0.010, 0.014, 0.022), 0.0);
  vec3 color = pow(photo, vec3(0.80)) * 0.92;
  // Glass is what is dark in a photo of a wall.
  gloss = ${kind === "bldg" ? "(1.0 - smoothstep(0.03, 0.16, grey)) * (1.0 - smoothstep(0.3, 0.6, abs(dot(n, up)))) * 0.4" : "0.0"};
#else
  float h = dot(fsInput.attributes.positionMC, up);
  vec3 color = ${PLAIN[kind]};
#endif
  // Fine grain of concrete and plaster, which the photos are too coarse to show.
  float near = 1.0 - smoothstep(12.0, 45.0, distance);
  if (near > 0.0) {
    vec3 q = fsInput.attributes.positionMC;
    color *= 1.0 + near * (0.16 * (noise(q * 9.0) - 0.5) + 0.20 * (noise(q * 47.0) - 0.5) * (1.0 - smoothstep(4.0, 16.0, distance)));
  }

  float facing = dot(nEC, upEC);
  float sun = max(dot(nEC, czm_lightDirectionEC), 0.0);
  vec3 fromSky = mix(vec3(0.34, 0.32, 0.29), vec3(0.56, 0.62, 0.72), 0.5 + 0.5 * facing);
  vec3 fromSun = vec3(1.55, 1.40, 1.17) * sun;
  vec3 light = color * (fromSky + fromSun);
  vec3 shade = color * fromSky;
  if (gloss > 0.01) {
    float fresnel = 0.05 + ${kind === "bldg" ? "0.55" : "0.95"} * pow(1.0 - max(dot(nEC, toEye), 0.0), 5.0);
    vec3 bounce = reflect(-toEye, nEC);
    vec3 mirrored = skyLight(dot(bounce, upEC) + 0.05) * fresnel * gloss;
    float glint = pow(max(dot(bounce, czm_lightDirectionEC), 0.0), 220.0) * 3.0 * gloss * step(0.001, sun);
    light = light + mirrored + glint;
    shade = shade + mirrored;
  }
  skyShare = clamp(dot(shade, vec3(1.0)) / max(dot(light, vec3(1.0)), 1e-4), 0.0, 1.0);
  // Seen after conversion to screen colours, where equal steps look equal.
  skyShare = pow(skyShare, 0.4545);
  material.diffuse = light;
}
`;

const cache = new Map<TilesetKind, CustomShader>();

export function shaderFor(kind: TilesetKind): CustomShader {
  let shader = cache.get(kind);
  if (!shader || shader.isDestroyed()) {
    shader = new CustomShader({ lightingModel: LightingModel.UNLIT, fragmentShaderText: source(kind) });
    cache.set(kind, shader);
  }
  return shader;
}

/**
 * Cesium darkens everything in shadow by one fixed amount, including walls that
 * face away from the sun and were never lit by it. This takes away only the
 * sunlight, and leaves the bluish light from the sky.
 */
export function castSunShadows(): void {
  const create = ShadowMapShader.createShadowReceiveFragmentShader;
  ShadowMapShader.createShadowReceiveFragmentShader = (fs, map, cast, isTerrain, hasNormal) => {
    const result = create(fs, map, cast, isTerrain, hasNormal);
    const known = result.sources.some((s) => s.includes("float skyShare"));
    const shaded = isTerrain ? "vec3(0.56, 0.60, 0.67)" : known ? "skyShare * vec3(0.97, 1.0, 1.05)" : "vec3(0.6)";
    const last = result.sources.length - 1;
    result.sources[last] = result.sources[last].replace(
      "out_FragColor.rgb *= visibility;",
      `out_FragColor.rgb *= mix(${shaded}, vec3(1.0), visibility);`,
    );
    return result;
  };
}
