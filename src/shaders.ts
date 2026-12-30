import { CustomShader, LightingModel } from "cesium";
import type { TilesetKind } from "./streaming";

/** Colour for surfaces the source data leaves plain white. */
const PLAIN: Record<TilesetKind, string> = {
  base: "facade(fsInput, up, n, h)",
  bldg: "facade(fsInput, up, n, h)",
  brid: "vec3(0.62, 0.62, 0.60)",
  frn: "vec3(0.42, 0.45, 0.47)",
  veg: "mix(vec3(0.22, 0.36, 0.16), material.diffuse, 0.35)",
};

/**
 * The facade photos in the data are already lit, and were taken from the air, so
 * they come out very dark under a second set of lights. This keeps them as they
 * are, lifts the shadows, and adds only a hint of sun so that corners read.
 *
 * Buildings without photos get generic floors and windows for a sense of scale.
 */
const source = (kind: TilesetKind) => /* glsl */ `
float hash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }

vec3 facade(FragmentInput fsInput, vec3 up, vec3 n, float h) {
  float id = float(fsInput.featureIds.featureId_0);
  vec3 wall = mix(vec3(0.70, 0.67, 0.62), vec3(0.60, 0.63, 0.66), hash(id));
  wall *= 0.78 + 0.34 * hash(id + 7.0);
  float roof = abs(dot(n, up));
  if (roof > 0.6) return vec3(0.52, 0.53, 0.53);
  float along = dot(fsInput.attributes.positionMC, normalize(cross(up, n)));
  vec2 cell = vec2(along / (2.2 + 1.6 * hash(id + 3.0)), h / 3.2);
  vec2 blur = fwidth(cell) + 0.01;
  vec2 p = fract(cell);
  vec2 edge = smoothstep(vec2(0.18, 0.28) - blur, vec2(0.18, 0.28) + blur, p)
            * (1.0 - smoothstep(vec2(0.82, 0.80) - blur, vec2(0.82, 0.80) + blur, p));
  // Fades to an even tone in the distance, where windows would only flicker.
  float visible = 1.0 - smoothstep(0.35, 0.9, max(blur.x, blur.y));
  float window = mix(0.33, edge.x * edge.y, visible);
  return mix(wall, vec3(0.20, 0.25, 0.30), window * 0.8);
}

void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 upEC = normalize((czm_view * vec4(normalize(czm_viewerPositionWC), 0.0)).xyz);
  vec3 nEC = normalize(fsInput.attributes.normalEC);
  if (dot(nEC, fsInput.attributes.positionEC) > 0.0) nEC = -nEC;
#ifdef HAS_BASE_COLOR_TEXTURE
  vec3 color = pow(material.diffuse, vec3(0.72)) * 1.08;
#else
  mat3 toModel = transpose(mat3(czm_modelView));
  vec3 up = normalize(toModel * upEC);
  vec3 n = normalize(toModel * nEC);
  float h = dot(fsInput.attributes.positionMC, up);
  vec3 color = ${PLAIN[kind]};
#endif
  float sun = max(dot(nEC, czm_lightDirectionEC), 0.0);
  float sky = 0.5 + 0.5 * dot(nEC, upEC);
  material.diffuse = color * (0.74 + 0.16 * sky + 0.26 * sun);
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
