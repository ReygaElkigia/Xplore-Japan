import { Canopy } from "./carving";

/** GLSL for patterns that come back after so many metres. They turn into their average before they could flicker. */
export const BARS = /* glsl */ `
// How much of a spot lies on bars so wide that come back after so many metres. One pixel covers w metres.
float bars(float x, float every, float wide, float w) {
  float f = max(w, 1e-4) / every, share = wide / every, a = x / every - 0.5 * f, b = a + f;
  return clamp((floor(b) * share + min(fract(b), share) - floor(a) * share - min(fract(a), share)) / f, 0.0, 1.0);
}
// 1 below an edge and 0 beyond it.
float under(float x, float edge, float w) { return clamp(0.5 + (edge - x) / max(w, 1e-4), 0.0, 1.0); }
`;

/** What roofs without walls and passages through houses look like, in GLSL. See canopies.ts and passages.ts. */
export const CANOPY = /* glsl */ `
// at is metres along and across a ceiling, or along a wall and down from its top, and tall is how high that is over the
// street. One pixel covers w metres.
vec3 canopy(int what, vec2 at, float tall, vec2 w, vec3 p, float id, inout float gloss) {
  bool old = u_timber_to > 0.0;
  float soiled = 0.86 + 0.18 * noise(p * 0.8) + 0.08 * noise(p * 7.0), pick = hash(id + 3.0);
  vec3 coat = soiled * (old ? vec3(0.19, 0.125, 0.080) : tall > 5.6 || pick < 0.40 ? vec3(0.60, 0.61, 0.60) : pick < 0.70 ? vec3(0.40, 0.42, 0.43) : pick < 0.85 ? vec3(0.23, 0.18, 0.14) : vec3(0.20, 0.31, 0.26));
  gloss = 0.12;
  if (what == ${Canopy.Post}) return coat * (0.90 - 0.25 * bars(at.y + 0.05, 3.0, 0.05, w.y));
  if (what == ${Canopy.Edge}) {
    // Sheets of metal, with a gutter over them and a lip below.
    float band = clamp(tall * 0.085, 0.2, 0.9), lips = max(under(at.y, 0.25 * band, w.y), under(band - at.y, 0.12 * band, w.y));
    return coat * mix(0.84, 1.0, lips) * (1.0 - 0.35 * bars(at.x, 1.5, 0.014, w.x)) * (1.0 - 0.45 * under(abs(at.y - 0.25 * band), 0.008, w.y));
  }
  // No rain falls in there.
  weathered = 0.0;
  if (what == ${Canopy.Wall}) {
    float up = tall - at.y, foot = 1.0 - 0.35 * exp(-3.0 * up);
    if (old) {
      // Plaster between posts, over boards.
      float post = max(bars(at.x + 0.06, 1.82, 0.12, w.x), under(abs(up - 0.95), 0.06, w.y)), low = under(up, 0.95, w.y);
      return mix(mix(vec3(0.46, 0.39, 0.29), coat * (1.0 - 0.45 * bars(at.x, 0.20, 0.010, w.x)), low), coat * 0.85, post) * soiled * foot;
    }
    // Tiles up to the height of the shoulders, painted concrete above them.
    float tiled = under(up, 1.5, w.y), line = under(abs(up - 1.5), 0.04, w.y);
    vec3 tile = mix(vec3(0.34, 0.25, 0.19), vec3(0.42, 0.43, 0.42), step(0.5, pick)) * (1.0 - 0.28 * max(bars(at.x, 0.30, 0.008, w.x), bars(up, 0.10, 0.008, w.y)));
    vec3 plain = vec3(0.56, 0.55, 0.53) * (1.0 - 0.22 * bars(at.x, 3.6, 0.02, w.x));
    gloss = mix(0.08, 0.35, tiled);
    return mix(mix(plain, tile, tiled), vec3(0.30), line) * soiled * foot;
  }
  if (what == ${Canopy.Glass}) {
    // Panes as white as milk between bars of steel, and a lamp wherever two beams meet.
    vec2 q = (fract(at / vec2(4.8, 3.6) + 0.5) - 0.5) * vec2(4.8, 3.6);
    float beam = max(bars(at.x + 0.15, 4.8, 0.30, w.x), bars(at.y + 0.10, 3.6, 0.20, w.y));
    float bar = max(beam, max(bars(at.x + 0.025, 1.2, 0.05, w.x), bars(at.y + 0.02, 0.9, 0.04, w.y))), pane = (1.0 - bar) * soiled;
    float far = length(q), lamp = under(far, 0.20, max(w.x, w.y));
    glowing = pane * vec3(0.84, 0.87, 0.86) * (czm_xSky * 0.60 + czm_xSun * 0.17) + vec3(1.0, 0.91, 0.76) * czm_xNight * (2.4 * lamp + pane * 0.16 * exp(-0.9 * far));
    return mix(mix(vec3(0.42, 0.43, 0.43), coat, bar), vec3(0.7), lamp);
  }
  if (what == ${Canopy.Metal}) {
    // Ribbed sheets on beams, or boards on rafters, with long tubes of light.
    float beam = max(bars(at.x, 2.4, 0.12, w.x), bars(at.y, 3.0, 0.14, w.y)), rib = old ? bars(at.y, 0.18, 0.012, w.y) : bars(at.y, 0.25, 0.07, w.y);
    vec2 q = abs(fract(at / vec2(4.8, 3.0) + vec2(0.25, 0.48)) - 0.5) * vec2(4.8, 3.0);
    float tube = under(q.x, 0.60, w.x) * under(q.y, 0.035, w.y), holder = under(q.x, 0.64, w.x) * under(q.y, 0.10, w.y);
    glowing = tube * vec3(0.96, 1.0, 0.97) * mix(0.25, 2.2, czm_xNight);
    return mix(mix((old ? coat * 1.15 : vec3(0.50, 0.51, 0.51) * soiled) * (1.0 - (old ? 0.5 : 0.18) * rib), coat * 0.75, beam), vec3(0.62), holder);
  }
  if (old) {
    // The floor above rests on beams.
    glowing = vec3(0.0);
    return coat * (1.0 - 0.45 * bars(at.x, 0.24, 0.012, w.x)) * (1.0 - 0.35 * bars(at.x, 0.91, 0.12, w.x));
  }
  // Boards of plaster with small lamps in them.
  vec2 q = (fract(at / 2.7) - 0.5) * 2.7;
  float lamp = under(length(q), 0.075, max(w.x, w.y));
  glowing = lamp * vec3(1.0, 0.90, 0.74) * mix(0.25, 2.4, czm_xNight);
  return vec3(0.58, 0.57, 0.55) * soiled * (1.0 - 0.30 * max(bars(at.x, 1.8, 0.012, w.x), bars(at.y, 0.9, 0.012, w.y)));
}
`;
