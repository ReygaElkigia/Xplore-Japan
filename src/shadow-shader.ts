import { ShadowMapShader } from "cesium";
import { CANOPY, RIB, Skin } from "./held-shapes";
import { CLOUDY } from "./shaders";
import { IN_LEAF } from "./street-sheet";

/**
 * The maps of shadows, from the finest to the one that shows most: up to how many metres from the
 * player each of them counts, and how far it reaches from its middle. The player can walk as far as
 * the difference before a map has to be drawn again.
 */
export const MAPS = [
  { until: 5, reach: 6.3 },
  { until: 15, reach: 18 },
  { until: 46, reach: 53 },
  { until: 140, reach: 154 },
];

/** All that a map of shadows needs to know about things on the street: where the cards with leaves and twigs have holes. */
const HOLES = /* glsl */ `
in vec2 v_texCoord_0;
in vec2 v_texCoord_1;
in vec3 v_own;
uniform sampler2D u_sheet;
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
    if (texture(u_sheet, v_texCoord_0).a < mix(0.45, share, smoothstep(0.0012, 0.0050, max(fwidth(v_texCoord_0.x), fwidth(v_texCoord_0.y))))) discard;
  }
  out_FragColor = vec4(1.0);
}
`;

/** Clear plastic takes a quarter of the light away: every fourth pixel of the map, which the filter below makes even. The umbrella also has ribs and a thick edge. */
const FILM = /* glsl */ `
in vec2 v_texCoord_0;
in vec2 v_texCoord_1;
void main() {
  float stuff = floor(v_texCoord_1.x + 0.5), down = v_texCoord_0.y;
  if (stuff == ${Skin.drip}.0) discard;
  float t = v_texCoord_0.x / ${((Math.PI * 2) / CANOPY.ribs).toFixed(4)}, pixel = fwidth(down);
  float edge = min(min(t, 1.0 - t) * down * 0.8, ${RIB.toFixed(4)} * (1.0 - 0.22 * t * (1.0 - t)) - down);
  if ((stuff != ${Skin.film}.0 || edge > 0.6 * pixel) && any(equal(ivec2(gl_FragCoord.xy) & 1, ivec2(1)))) discard;
  out_FragColor = vec4(1.0);
}
`;

/** How much of the sun gets to a spot, from 0 to 1. */
const SUNNY = /* glsl */ `
uniform mat4 shadowMap_cascadeMatrices[4];
uniform vec4 shadowMap_cascadeSplits[2];
// At each of these spots, the chip compares four pixels itself and mixes the answers. That makes for a smooth edge, however few pixels a map has.
float sunPast(highp sampler2DShadow map, vec2 at, float depth, vec2 texel) {
  #define LIT(x, y) textureLod(map, vec3(at + texel * vec2(x, y), depth), 0.0)
  return 0.25 * (LIT(-0.9, -0.3) + LIT(0.3, -0.9) + LIT(0.9, 0.3) + LIT(-0.3, 0.9));
}
// The four maps of what stands still are two by two in one picture. Those of what moves are half as large, and side by side in another.
float sunAt(vec2 at, int map, float depth, vec2 texel) {
  float still = sunPast(shadowMap_texture, (at + vec2(map & 1, map >> 1)) * 0.5, depth, texel);
  return still == 0.0 ? 0.0 : min(still, sunPast(czm_xMoving, vec2((at.x + float(map)) * 0.25, at.y), depth, texel * vec2(1.0, 4.0)));
}
`;
const [FIRST, SECOND, THIRD, LAST] = MAPS.map(({ until }) => until.toFixed(1));
/** `spread` is for skin: it asks four times, so that the edges of shadows are soft there. */
const receive = (spread: boolean) => /* glsl */ `
    float away = length(positionEC.xyz);
    // Beyond the last map, or when nothing throws a shadow.
    if (away > shadowMap_cascadeSplits[1].w) return;
    int map = int(away > ${FIRST}) + int(away > ${SECOND}) + int(away > ${THIRD});
    float nDotL = clamp(dot(normalEC, shadowMap_lightDirectionEC), 0.0, 1.0);
    applyNormalOffset(positionEC, normalEC, nDotL);
    vec3 spot = (shadowMap_cascadeMatrices[map] * positionEC).xyz;
    float near = spot.z - shadowParameters.depthBias;
    vec2 texel = shadowParameters.texelStepSize;
    float visibility = 0.0;
    ${spread ? `if (spread > 0.0) {
      // From the middle of a map to its side, in pixels of that map.
      vec2 apart = texel * spread * 2.0;
      for (int i = 0; i < 4; i++) visibility += 0.25 * sunAt(spot.xy + apart * (vec2(i & 1, i >> 1) * 3.0 - 1.5), map, near, texel * spread);
    } else ` : ""}visibility = sunAt(spot.xy, map, near, texel);
    #ifdef USE_NORMAL_SHADING
    visibility *= clamp(nDotL / shadowParameters.normalShadingSmooth, 0.0, 1.0);
    #endif
    visibility = mix(visibility, 1.0, clamp((away / ${LAST} - 0.8) * 5.0, 0.0, 1.0));
`;

/**
 * Cesium darkens everything in shadow by one fixed amount, including walls that
 * face away from the sun and were never lit by it. This takes away only the
 * sunlight, and leaves the bluish light from the sky. It also reads our own maps, see shadow-maps.ts.
 */
export function castSunShadows(): void {
  const cast = ShadowMapShader.createShadowCastFragmentShader;
  ShadowMapShader.createShadowCastFragmentShader = (fs, ...rest) => {
    const result = cast(fs, ...rest);
    // Without this, a tree would throw the shadow of whole cards.
    if (fs.sources.some((s) => s.includes("vec3 model(FragmentInput")) && fs.sources.some((s) => s.includes("v_own"))) result.sources = [HOLES];
    if (fs.sources.some((s) => s.includes("vec3 seeThrough("))) result.sources = [FILM];
    return result;
  };
  const create = ShadowMapShader.createShadowReceiveFragmentShader;
  ShadowMapShader.createShadowReceiveFragmentShader = (fs, map, cast, isTerrain, hasNormal) => {
    const result = create(fs, map, cast, isTerrain, hasNormal);
    const known = result.sources.some((s) => s.includes("float skyShare"));
    const shaded = known ? "skyShare * vec3(0.97, 1.0, 1.05)" : "vec3(0.6)";
    const last = result.sources.length - 1;
    const swap = (from: string, to: string, until = from) => {
      const text = result.sources[last];
      const [start, end] = [text.indexOf(from), text.indexOf(until)];
      if (start < 0 || end < start) throw new Error(`Cesium's shadows changed: ${from}`);
      result.sources[last] = text.slice(0, start) + to + text.slice(end + until.length);
    };
    const moves = result.sources.some((s) => s.includes("float spread") && s.includes("v_local"));
    swap("uniform sampler2D shadowMap_texture;", `uniform highp sampler2DShadow shadowMap_texture;${SUNNY}`);
    swap("float maxDepth = shadowMap_cascadeSplits[1].w;", receive(moves), "visibility = mix(visibility, 1.0, fade);");
    swap("out_FragColor.rgb *= visibility;", `out_FragColor.rgb *= mix(${shaded}, vec3(1.0), visibility);`);
    // Things that are drawn nearer than they are, see NEARER.
    if (result.sources.some((s) => s.includes("v_spot"))) swap("vec4(v_positionEC, 1.0)", "vec4(v_spot, 1.0)");
    if (moves) {
      // Cesium only knows where the sides of moving things looked before these turned.
      swap("normalize(v_normalEC)", "normalize(v_normal) * (dot(v_normal, v_spot) > 0.0 ? -1.0 : 1.0)");
      swap("applyNormalOffset(positionEC, normalEC, nDotL);", "positionEC.xyz += (0.008 + 0.0015 * depth) * (1.3 - nDotL) * normalEC;");
    }
    return result;
  };
}
