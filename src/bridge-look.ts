import { PAINTS, SURFACE } from "./bridge-fit";
import { BARS } from "./canopy-look";

const { deck, tread, riser, side, column, glass, below, pipe, dots, doors } = SURFACE;

/**
 * What bridges look like, in GLSL. Every point brings along what its surface is, in which paint, and up to three lengths
 * in metres: along a wall, below its top and over its foot; along and across a floor; or back from the edge of a step,
 * along it and how deep it is. See bridge-fit.ts.
 */
export const BRIDGE = /* glsl */ `
// How the surface leans because of its ribs, in the axes of the model.
vec3 ribs = vec3(0.0);
${BARS}
vec3 paintOf(int k) {
  return k == 0 ? vec3(0.45, 0.47, 0.47) : k == 1 ? vec3(0.52, 0.47, 0.37) : k == 2 ? vec3(0.32, 0.42, 0.49) : k == 3 ? vec3(0.35, 0.45, 0.38) : k == 4 ? vec3(0.26, 0.20, 0.15) : k == 5 ? vec3(0.56, 0.57, 0.56) : vec3(0.41, 0.40, 0.37);
}
// Tiles of rubber or stone that one does not slip on
vec3 pavedIn(int k) { return k == 1 || k == 4 ? vec3(0.33, 0.20, 0.15) : k == 2 || k == 3 ? vec3(0.23, 0.29, 0.25) : vec3(0.37, 0.36, 0.34); }

vec3 bridge(FragmentInput fsInput, vec3 up, vec3 n, vec3 real, inout float gloss) {
  vec4 span = fsInput.attributes.span;
  vec3 w = fwidth(span.yzw);
  int what = int(span.x), coat = int(fract(span.x) * 16.0);
  vec3 p = fsInput.attributes.positionMC;
  vec2 spot = spotOf(fsInput.attributes.positionEC), wide = fwidth(spot);
  float h = dot(fsInput.attributes.positionEC, czm_xUp) + czm_xPlayer.z, tall = fwidth(h);
  float s = span.y, far = smoothstep(0.02, 0.10, max(w.x, w.y));
  float dirt = noise(p * 0.8), fine = noise(p * 9.0);
  float soiled = 0.84 + 0.20 * dirt + 0.08 * fine;
  // Water runs down from the edges and leaves dark lines.
  float runs = smoothstep(0.50, 0.85, noise(vec3(s * 4.0, 5.0, span.w * 0.35 + 2.0)));
  bool steel = coat < ${PAINTS};
  vec3 paint = paintOf(coat), floored = pavedIn(coat);

  if (what == 0) {
    // Files with shapes of their own for all of that. They lie along no edge, so joints go by the height or by the map.
    float level = dot(n, up);
    float slabs = max(bars(spot.x, 0.6, 0.012, wide.x), bars(spot.y, 0.6, 0.012, wide.y));
    if (level > 0.9) return vec3(0.36, 0.35, 0.33) * (1.0 - 0.30 * slabs) * soiled;
    vec3 white = mix(vec3(0.48, 0.49, 0.48), real, 0.25) * soiled;
    if (level < -0.5) return white * 0.74 * (1.0 - 0.20 * max(bars(spot.x, 2.4, 0.05, wide.x), bars(spot.y, 2.4, 0.05, wide.y))) * (1.0 - 0.20 * smoothstep(0.5, 0.8, dirt));
    float stains = smoothstep(0.50, 0.85, noise(vec3(spot * 3.0, h * 0.3)));
    return white * (1.0 - 0.24 * bars(h, 1.2, 0.02, tall)) * (1.0 - 0.18 * stains);
  }
  if (what == ${deck}) {
    if (!steel) return vec3(0.20, 0.20, 0.195) * (0.75 + 0.35 * dirt + 0.25 * fine);
    vec2 tile = floor(span.yz / 0.3);
    vec3 stone = floored * (1.0 + 0.16 * (1.0 - far) * (hash(tile.x * 3.7 + tile.y * 51.3) - 0.5));
    return stone * (1.0 - 0.38 * max(bars(s, 0.3, 0.007, w.x), bars(span.z, 0.3, 0.007, w.y))) * soiled;
  }
  if (what == ${tread}) {
    vec3 stone = floored * 0.95 * soiled;
    // The edge is of rubber with grooves, yellow for eyes that see badly.
    float edge = under(s, 0.055, w.x);
    vec3 rubber = (coat % 2 == 0 ? vec3(0.56, 0.39, 0.05) : vec3(0.10, 0.10, 0.10)) * (1.0 - 0.45 * bars(s, 0.014, 0.005, w.x)) * (0.8 + 0.3 * dirt);
    return mix(stone, rubber, edge) * (1.0 - 0.40 * under(span.w - s, 0.05, max(w.x, 0.05)));
  }
  if (what == ${riser}) return mix(floored * 0.62, paint * 0.6, 0.4) * soiled * (0.72 + 0.28 * under(-span.z, -0.03, max(w.y, 0.05)));
  if (what == ${pipe}) { gloss = 0.55; return vec3(0.40, 0.41, 0.42); }
  if (what == ${dots}) {
    vec2 q = (fract(span.yz / 0.06) - 0.5) * 0.06;
    float dome = smoothstep(0.019, 0.011, length(q)) * (1.0 - far);
    return vec3(0.60, 0.41, 0.03) * (0.86 + 0.20 * dome) * (1.0 - 0.35 * bars(s, 0.3, 0.005, w.x)) * soiled;
  }
  if (what == ${doors}) {
    float frame = max(max(bars(s + 0.03, 0.95, 0.06, w.x), under(s, 0.05, w.x)), max(under(span.w - s, 0.05, w.x), max(under(span.z, 0.10, w.y), under(abs(span.z - 2.15), 0.035, w.y))));
    gloss = mix(0.85, 0.4, frame);
    // A lit hall behind the glass
    glowing += (1.0 - frame) * vec3(1.0, 0.90, 0.74) * (0.10 + 0.26 * smoothstep(0.0, 2.6, span.z)) * (0.8 + 0.4 * noise(vec3(s * 1.3, span.z * 0.8, 4.0)));
    return mix(vec3(0.05, 0.06, 0.06), vec3(0.30, 0.31, 0.32), frame);
  }
  vec3 along = normalize(cross(up, n) + vec3(1e-5));
  if (what == ${glass}) {
    // Lifts and halls
    float frame = max(max(bars(s, 1.25, 0.06, w.x), bars(span.w, 2.6, 0.12, w.z)), max(under(span.z, 0.45, w.y), under(span.w, 0.5, w.z)));
    gloss = mix(0.9, 0.3, frame);
    glowing += (1.0 - frame) * vec3(0.80, 0.90, 1.0) * 0.16 * czm_xNight;
    return mix(vec3(0.07, 0.095, 0.10), paint * soiled, frame);
  }
  if (what == ${below}) {
    if (!steel) return paint * 0.82 * soiled * (1.0 - 0.22 * bars(s, 3.0, 0.03, w.x)) * (1.0 - 0.16 * smoothstep(0.55, 0.8, dirt));
    return paint * 0.74 * soiled * (1.0 - 0.34 * bars(s, 2.4, 0.16, w.x)) * (1.0 - 0.16 * bars(span.z, 0.45, 0.05, w.y));
  }
  if (!steel) {
    // Concrete with the marks of its boards, and black streaks from the top
    float marks = max(bars(s, 1.8, 0.015, w.x), bars(span.w, 0.9, 0.012, w.z));
    return paint * soiled * (1.0 - 0.14 * marks) * (1.0 - 0.34 * runs * exp(-span.z * 0.5)) * (1.0 - 0.45 * bars(s, 24.0, 0.05, w.x));
  }
  vec3 coatOf = paint * soiled;
  if (what == ${column}) return coatOf * (1.0 - 0.18 * bars(span.w, 3.0, 0.02, w.z)) * (0.80 + 0.20 * smoothstep(0.0, 1.5, span.w)) * (1.0 - 0.16 * runs);
  if (what == ${side}) {
    // A railing of pressed steel sheets between posts, and the edge of the deck below it
    float railing = under(span.z, 1.05, w.y), rib = (1.0 - far) * (1.0 - bars(s + 0.10, 1.5, 0.20, w.x));
    float turn = s * ${(Math.PI * 2) / 0.15};
    ribs = along * 0.34 * sin(turn) * rib * railing * (1.0 - under(span.z, 0.10, w.y)) * (1.0 - under(1.05 - span.z, 0.10, w.y));
    float frame = max(bars(s + 0.03, 1.5, 0.06, w.x), max(under(span.z, 0.07, w.y), under(abs(span.z - 1.0), 0.05, w.y)));
    vec3 sheet = coatOf * (1.0 - 0.10 * (0.5 + 0.5 * cos(turn)) * rib) * (1.0 + 0.10 * frame);
    vec3 beam = coatOf * 0.93 * (1.0 - 0.22 * bars(s, 1.5, 0.025, w.x)) * (1.0 - 0.20 * under(abs(span.w - 0.05), 0.012, w.z));
    vec3 rust = vec3(0.20, 0.10, 0.05);
    gloss = 0.16;
    return mix(mix(beam, sheet, railing), rust, 0.28 * smoothstep(0.62, 0.9, noise(vec3(s * 2.0, 9.0, span.w * 0.6))) * under(span.w, 0.5, 0.5)) * (1.0 - 0.18 * runs);
  }
  return coatOf;
}
`;
