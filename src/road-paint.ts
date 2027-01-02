import { CustomShader, LightingModel, VaryingType } from "cesium";
import { WALKED } from "./ground-light";
import { release } from "./pen";
import { NEARER, sheet } from "./shaders";
import { hypot } from "./shapes";
import { GOTHIC } from "./typefaces";

/**
 * Streets up close: tar with patches and cracks, worn markings, gutters with grates, kerb stones,
 * paving blocks and cast covers. Patterns are worked out from metres, so they stay sharp at any
 * distance. What needs writing or ornament comes from a sheet. The kinds are those in road-plan.ts.
 */
const STREET = /* glsl */ `
${WALKED}
vec2 p;
float range;
// How the surface leans along the road and to its left, how low it lies where water gathers, whether it
// is tar, how smooth it is, how much paint covers the grain, and how many leaves may lie there.
vec2 lean = vec2(0.0);
float low = 0.0, tarred = 0.0, polish = 0.0, painted_ = 0.0, leaves = 0.0;
// Where in a block a spot lies, from 0 to 1, and how many metres from its edge.
vec2 inBlock = vec2(0.5);
float rim = 1.0;

// The share of a pixel that lies between low_ and high. e is how much x changes from one pixel to the next.
float band(float x, float low_, float high, float e) { return clamp((x - low_) / e + 0.5, 0.0, 1.0) - clamp((x - high) / e + 0.5, 0.0, 1.0); }
// Stripes that take up the first part of every whole number.
float stripes(float x, float wide, float e) {
  vec2 q = vec2(x - 0.5 * e, x + 0.5 * e);
  vec2 sum = floor(q) * wide + min(fract(q), wide);
  return (sum.y - sum.x) / e;
}
// 1 where a pattern is large enough to see, 0 where it would only flicker.
float fine(float e) { return 1.0 - smoothstep(0.35, 0.9, e); }

vec3 concrete(vec2 at, float tone) {
  float cloud = noise2(at * 1.7) * 0.5 + noise2(at * 7.0) * 0.3 + noise2(at * 31.0) * 0.2;
  return vec3(0.33, 0.308, 0.268) * tone * (0.72 + 0.56 * cloud);
}

// Tar on the road: old and new, with patches where it was opened, and cracks.
vec3 tar(vec2 road, float seed, float wide, vec2 e) {
  tarred = 1.0;
  float age = hash2(vec2(seed, 3.0));
  float cloud = noise2(p * 0.11 + seed) * 0.6 + noise2(p * 0.53) * 0.4;
  vec3 color = mix(vec3(0.058, 0.060, 0.065), vec3(0.102, 0.100, 0.097), clamp(age * 0.75 + (cloud - 0.5) * 0.35, 0.0, 1.0));
  // Pipes were laid here.
  float cell = floor(road.x / 15.0), pick = hash2(vec2(cell, seed + 17.0));
  if (pick < 0.42) {
    vec2 size = vec2(1.8 + 9.0 * fract(pick * 37.0), 0.8 + 0.9 * fract(pick * 91.0));
    vec2 from = vec2(cell * 15.0 + 1.0 + (13.0 - size.x) * fract(pick * 13.0), (wide * 2.0 - size.y - 2.0) * fract(pick * 53.0) - wide + 1.0);
    vec2 q = road - from;
    float inside = band(q.x, 0.0, size.x, e.x) * band(q.y, 0.0, size.y, e.y);
    float core = band(q.x, 0.035, size.x - 0.035, e.x) * band(q.y, 0.035, size.y - 0.035, e.y);
    color = mix(color, color * (fract(pick * 71.0) < 0.6 ? 0.58 : 1.42), inside);
    // Black filler along its edge.
    color = mix(color, vec3(0.020), (inside - core) * 0.8);
  }
  if (range < 26.0) {
    vec2 crack = cracks(p, seed, age, max(e.x, e.y) * 0.7) * (1.0 - smoothstep(12.0, 26.0, range));
    color = mix(color * (1.0 - 0.55 * crack.x), vec3(0.017, 0.017, 0.019), crack.y * 0.9);
    polish = crack.y * 0.5;
  }
  return color;
}

// Paint on tar wears off the highest stones first.
float wear(float seed) {
  float much = 0.05 + 0.42 * hash2(vec2(seed, 29.0));
  float spots = noise2(p * 23.0) * 0.45 + noise2(p * 61.0) * 0.25 + noise2(p * 2.1) * 0.30;
  return 1.0 - smoothstep(0.74 - much * 0.5, 0.92 - much * 0.36, spots) * mix(0.55, 0.92, 1.0 - smoothstep(6.0, 30.0, range));
}
const vec3 WHITE = vec3(0.64, 0.64, 0.62), YELLOW = vec3(0.66, 0.33, 0.025), BLUE = vec3(0.022, 0.105, 0.33);

// A steel grate with its frame. q runs from 0 to size, in metres.
vec3 grate(vec2 q, vec2 size, vec2 e, vec3 around) {
  float all = band(q.x, 0.0, size.x, e.x) * band(q.y, 0.0, size.y, e.y);
  float hole = band(q.x, 0.025, size.x - 0.025, e.x) * band(q.y, 0.025, size.y - 0.025, e.y);
  float bars = stripes(q.x / 0.034, 0.36, e.x / 0.034);
  bars = max(bars, stripes(q.y / 0.105, 0.10, e.y / 0.105));
  vec3 steel = vec3(0.21, 0.205, 0.195) * (0.7 + 0.5 * noise2(p * 19.0));
  steel = mix(steel, vec3(0.17, 0.08, 0.035), 0.55 * smoothstep(0.52, 0.75, noise2(p * 5.0 + 7.0)));
  return mix(around, mix(steel, vec3(0.006), hole * (1.0 - bars)), all);
}

// middle is half of a walk between both directions, or 0. color is that of the tar, and worn is how much paint is left on it.
vec3 street(vec3 color, float worn, vec2 road, float seed, float wide, int has, float whole, float middle, vec2 e) {
  float s = road.x, v = road.y, a = abs(v), edge = wide - a, back = whole - s;
  bool sides = (has & 512) != 0;
  // Tyres polish two tracks in every lane, and oil drips between them.
  float first = middle > 0.0 ? middle + 0.3 : 0.0, b = a - first;
  float usable = wide - first - (sides ? 0.7 : 0.3), lanes = max(1.0, floor((wide - middle) / 3.1));
  float lane = (has & 128) != 0 ? usable / lanes : usable * 2.0;
  float out_ = (has & 128) != 0 ? (fract(b / lane) - 0.5) * lane : v;
  float track = exp(-pow((abs(out_) - 0.78) / 0.24, 2.0));
  color *= 1.0 + 0.16 * track * (0.5 + noise2(vec2(s * 0.21, v * 3.0)));
  color *= 1.0 - 0.26 * exp(-out_ * out_ / 0.05) * smoothstep(0.35, 0.8, noise2(vec2(s * 0.7, seed)));

  float start = (has & 1) != 0 ? 6.0 : 0.0, stop = (has & 2) != 0 ? 6.0 : 0.0;
  float free = band(s, start, whole - stop, e.x);
  float white = 0.0, yellow = 0.0, blue = 0.0;
  if (sides) white = band(edge, 0.56, 0.71, e.y) * free;
  if (middle > 0.0) white = max(white, band(a, middle + 0.15, middle + 0.3, e.y) * free);
  else if ((has & 256) != 0 && hash2(vec2(seed, 8.0)) < 0.62) yellow = band(v, -0.1, 0.1, e.y) * free;
  else if ((has & 256) != 0) white = max(white, band(v, -0.1, 0.1, e.y) * free);
  else if ((has & 128) != 0) white = max(white, band(v, -0.075, 0.075, e.y) * stripes((s - start) / 10.0, 0.5, e.x / 10.0) * free);
  if ((has & 128) != 0 && lanes > 1.0) {
    float n = floor(b / lane + 0.5);
    if (n > 0.5 && n < lanes - 0.5) white = max(white, band(b - n * lane, -0.075, 0.075, e.y) * stripes((s - start) / 10.0, 0.5, e.x / 10.0) * free);
  }
  // Traffic keeps left, so who comes to the end drives left of the middle.
  float inner = (has & 128) != 0 ? max(0.12, first) : -wide * 0.35;
  if ((has & 8) != 0) white = max(white, band(back, stop + 0.35, stop + 0.80, e.x) * band(v, inner, wide - 0.62, e.y));
  if ((has & 4) != 0) white = max(white, band(s, start + 0.35, start + 0.80, e.x) * band(-v, inner, wide - 0.62, e.y));
  float bars = stripes((v + wide - 0.12) / 0.95, 0.474, e.y / 0.95) * band(edge, 0.56, 1e4, e.y);
  if ((has & 1) != 0) white = max(white, band(s, 0.4, 4.0, e.x) * bars);
  if ((has & 2) != 0) white = max(white, band(back, 0.4, 4.0, e.x) * bars);
  if ((has & 64) != 0) {
    // Blue arrows that show cyclists where to ride.
    float u = abs(edge - 1.18), t = mod((v > 0.0 ? s : -s) + u * 0.95, 9.0);
    blue = band(u, -1.0, 0.36, e.y) * band(t, 0.0, 0.78, e.x + e.y) * free;
  }
  color = mix(color, BLUE, blue * worn);
  color = mix(color, YELLOW, yellow * worn);
  color = mix(color, WHITE, white * worn);
  painted_ = 0.6 * max(white, max(yellow, blue)) * worn;

  low = 0.34 * smoothstep(1.5, 0.2, edge);
  if (middle > 0.0) color *= 1.0 - 0.4 * smoothstep(0.16, 0.0, a - middle);
  float dirt = noise2(vec2(s * 1.9, v * 9.0)) * 0.6 + noise2(p * 13.0) * 0.4;
  if ((has & 16) != 0) {
    // A gutter of concrete along the kerb, with a drain every twenty metres.
    float on = band(edge, -9.0, 0.5, e.y);
    if (on > 0.0) {
      vec3 stone = concrete(p, 0.86 + 0.2 * hash2(vec2(floor(s / 0.6), seed)));
      stone *= 1.0 - 0.6 * stripes(s / 0.6, 0.012, e.x / 0.6);
      float cell = floor(s / 21.0), u = s - (cell + 0.5) * 21.0;
      if (abs(u) < 0.5) stone = grate(vec2(u + 0.25, edge - 0.03), vec2(0.5, 0.4), e, stone);
      color = mix(color, stone, on);
      color *= 1.0 - 0.6 * band(edge, 0.485, 0.515, e.y);
      tarred = 1.0 - on;
      // Dust and leaves end up at the kerb.
      color = mix(color, vec3(0.075, 0.062, 0.042), smoothstep(0.26, 0.0, edge) * smoothstep(0.30, 0.72, dirt) * 0.8);
      color *= 1.0 - 0.45 * smoothstep(0.09, 0.0, edge);
    }
  } else if ((has & 32) != 0) {
    // A ditch under concrete lids with a hole for the fingers. Some lids are steel grates.
    float on = band(edge, 0.03, 0.45, e.y);
    if (on > 0.0) {
      float n = floor(s / 0.5), u = fract(s / 0.5) * 0.5, one = hash2(vec2(n * (v > 0.0 ? 1.0 : 3.0), seed + 2.0));
      vec3 lid = concrete(p, 0.72 + 0.42 * one);
      float gap = stripes(s / 0.5 + 0.012, 0.024, e.x / 0.5);
      float hold = band(abs(edge - 0.24), -1.0, 0.055, e.y) * stripes(s / 0.5 + 0.06, 0.12, e.x / 0.5);
      lid = mix(lid, vec3(0.008), max(gap, hold) * 0.92);
      if (hash2(vec2(floor(n / 2.0) * (v > 0.0 ? 1.0 : 3.0), seed + 5.0)) < 0.07) lid = grate(vec2(mod(s, 1.0), edge - 0.03), vec2(1.0, 0.42), e, lid);
      else lean.x += (smoothstep(0.03, 0.0, u) - smoothstep(0.47, 0.5, u)) * 0.5 * fine(e.x / 0.1);
      color = mix(color, lid, on);
      tarred = 1.0 - on;
      // Moss in the shade of the walls.
      color = mix(color, vec3(0.055, 0.075, 0.030), smoothstep(0.55, 0.8, dirt) * smoothstep(0.30, 0.03, edge) * 0.65);
    }
    color *= 1.0 - 0.7 * max(band(edge, 0.445, 0.465, e.y), band(edge, 0.015, 0.035, e.y));
    color = mix(color, concrete(p, 0.9), band(edge, -9.0, 0.02, e.y));
  } else {
    color = mix(color, vec3(0.085, 0.082, 0.060), smoothstep(0.34, 0.02, edge) * smoothstep(0.25, 0.75, dirt));
  }
  return color;
}

// Blocks with joints between them: 0 in a joint, 1 on a block. Leaves the number of the block in \`at\`.
float blocks(vec2 q, vec2 size, float shift, float gap, vec2 e, out vec2 at) {
  vec2 unit = q / size, f = e / size;
  unit.x += shift * mod(floor(unit.y), 2.0);
  at = floor(unit);
  inBlock = fract(unit);
  vec2 u = inBlock * size, off = min(u - gap, size - u);
  rim = min(off.x, off.y);
  if (range < 9.0) {
    // Their edges are a little rounded.
    vec2 round_ = smoothstep(0.012, 0.002, u - gap) - smoothstep(size - 0.012, size - 0.002, u);
    lean -= round_ * 0.55 * (1.0 - smoothstep(4.0, 9.0, range));
  }
  return (1.0 - stripes(unit.x, gap / size.x, f.x)) * (1.0 - stripes(unit.y, gap / size.y, f.y));
}

// Yellow blocks that lead blind people: bars along the way, dots where to stop.
vec3 tactile(vec2 q, float dots, vec2 e, vec3 color) {
  vec2 at;
  float block = blocks(q, vec2(0.3), 0.0, 0.004, e, at);
  // Shoes wear the colour off, and some blocks are newer than others.
  float used = noise2(p * 2.7 + 9.0) * 0.55 + noise2(p * 29.0) * 0.45, one = hash2(at);
  vec3 yellow = vec3(0.64, 0.39, 0.045) * (0.72 + 0.36 * one) * (0.80 + 0.34 * noise2(p * 9.0));
  yellow = mix(yellow, vec3(0.30, 0.265, 0.19), (0.25 + 0.4 * one) * smoothstep(0.42, 0.74, used));
  float seen = fine(max(e.x, e.y) / 0.06);
  if (dots > 0.5) {
    vec2 f = (fract(q / 0.06) - 0.5) * 0.06;
    float r = length(f);
    float side = smoothstep(0.006, 0.010, r) * smoothstep(0.017, 0.012, r) * seen;
    lean += f / max(r, 1e-4) * side * 1.1;
    yellow *= 1.0 + (0.18 * smoothstep(0.012, 0.008, r) - 0.10) * seen;
  } else {
    float f = (fract(q.y / 0.075) - 0.5) * 0.075, ends = smoothstep(0.0, 0.02, min(fract(q.x / 0.3), 1.0 - fract(q.x / 0.3)) * 0.3 - 0.01);
    lean.y += sign(f) * smoothstep(0.009, 0.013, abs(f)) * smoothstep(0.021, 0.016, abs(f)) * ends * seen * 1.1;
    yellow *= 1.0 + (0.18 * smoothstep(0.014, 0.010, abs(f)) * ends - 0.10) * seen;
  }
  return mix(color * 0.5, yellow, block);
}

// What trees have dropped: petals after the blossom, and leaves in autumn. much is the share of the ground that they cover at most.
vec3 fallen(vec3 color, float much) {
  // Once the trees are bare, most of it is swept away.
  float season = max(czm_xSeason.z, czm_xSeason.y * (0.12 + 0.68 * smoothstep(0.0, 0.4, czm_xSeason.x)));
  if (season < 0.02 || range > 40.0) return color;
  float size = czm_xSeason.z > 0.02 ? 0.035 : 0.075;
  vec2 q = p / size, cell = floor(q);
  float pick = hash2(cell + 3.0);
  vec2 at = fract(q) - 0.5 - 0.42 * (vec2(hash2(cell + 11.0), hash2(cell + 23.0)) - 0.5);
  float turn = pick * 40.0;
  at = vec2(at.x * cos(turn) - at.y * sin(turn), at.x * sin(turn) + at.y * cos(turn));
  float leaf = smoothstep(0.30, 0.22, length(at * vec2(1.0, 1.7)));
  float where = smoothstep(0.30, 0.75, noise2(p * 0.9)) * 0.75 + 0.25;
  float on = mix(leaf * step(pick, much * where * season * 3.0), much * where * season * 0.5, smoothstep(6.0, 18.0, range));
  vec3 dropped = czm_xSeason.z > 0.02 ? vec3(0.72, 0.52, 0.56) : mix(vec3(0.30, 0.10, 0.025), vec3(0.42, 0.24, 0.05), fract(pick * 71.0));
  return mix(color, dropped, on * (range > 40.0 ? 0.0 : 1.0));
}

// v is metres from the kerb. under is the colour of tar, for those that have it.
vec3 paving(vec3 under, vec2 q, float seed, float look, float tone, vec2 e) {
  float dirt = noise2(p * 0.7) * 0.6 + noise2(p * 3.1) * 0.4, on = 1.0;
  vec3 color;
  vec2 at = vec2(0.0), size = look < 0.5 ? vec2(0.2, 0.1) : look < 1.5 ? vec2(0.3) : vec2(0.6, 0.3);
  if (look < 2.5) on = blocks(q, size, look < 1.5 && look > 0.5 && tone > 1.5 ? 0.0 : 0.5, look < 0.5 ? 0.004 : look < 1.5 ? 0.006 : 0.005, e, at);
  float pick = hash2(at + seed);
  if (look < 0.5) {
    // Small blocks, mixed from three colours.
    vec3 main_ = tone < 0.5 ? vec3(0.36, 0.25, 0.17) : tone < 1.5 ? vec3(0.34, 0.33, 0.30) : vec3(0.33, 0.17, 0.115);
    vec3 other = tone < 0.5 ? vec3(0.44, 0.35, 0.25) : tone < 1.5 ? vec3(0.23, 0.225, 0.215) : vec3(0.42, 0.29, 0.21);
    vec3 mixed = pick < 0.55 ? main_ : pick < 0.85 ? other : main_ * 0.7;
    mixed *= 0.86 + 0.28 * fract(pick * 17.0);
    color = mix(main_ * 0.6 + other * 0.4, mixed, fine(max(e.x / 0.2, e.y / 0.1)));
    color *= mix(0.42, 1.0, on);
  } else if (look < 1.5) {
    // Slabs of concrete.
    color = concrete(p, 0.98) * mix(1.0, 0.82 + 0.34 * pick, fine(max(e.x, e.y) / 0.3)) * mix(0.45, 1.0, on);
  } else if (look < 2.5) {
    // Large plates of granite, polished in the grandest streets.
    vec3 stone = mix(vec3(0.40, 0.385, 0.36), vec3(0.27, 0.262, 0.25), step(0.72, pick)) * (0.88 + 0.2 * fract(pick * 23.0));
    stone *= 0.90 + 0.22 * hash2(floor(p * 260.0)) * (1.0 - smoothstep(2.0, 7.0, range)) + 0.06 * noise2(p * 40.0);
    color = mix(vec3(0.36, 0.348, 0.325), stone, fine(max(e.x / 0.6, e.y / 0.3))) * mix(0.5, 1.0, on);
    polish = 0.25;
  } else if (look < 3.5) {
    color = under * 1.12;
    tarred = 0.75;
  } else {
    // Light gravel in resin, in long fields with a thin joint.
    color = mix(vec3(0.40, 0.335, 0.25), vec3(0.47, 0.41, 0.325), noise2(p * 0.35 + seed)) * (0.90 + 0.20 * noise2(p * 34.0));
    color *= 1.0 - 0.45 * max(stripes(q.x / 5.0, 0.0018, e.x / 5.0), stripes(q.y / 2.6 + 0.0009, 0.0035, e.y / 2.6));
    tarred = 0.35;
    leaves = 0.35;
  }
  if (look < 2.5) {
    // No block lies quite as the next one does, and dirt stays at the joints. A few are broken.
    float seen = fine(max(e.x / size.x, e.y / size.y));
    lean += (vec2(hash2(at + seed + 3.0), hash2(at + seed + 9.0)) - 0.5) * 0.05 * seen;
    color *= 1.0 - 0.36 * smoothstep(0.050, 0.0, rim) * smoothstep(0.30, 0.75, dirt) * seen;
    if (look > 0.5 && pick > 0.955 && range < 14.0) {
      float turn = pick * 900.0, wobble = (noise2(p * 13.0) - 0.5) * 0.10 + (noise2(p * 47.0) - 0.5) * 0.02;
      float away = abs(dot((inBlock - 0.5) * size, vec2(cos(turn), sin(turn))) + wobble), foot = max(e.x, e.y);
      color *= 1.0 - 0.62 * smoothstep(0.0025 + foot, 0.0, away) * 0.003 / (0.003 + foot);
    }
  }
  // Chewing gum, spills and shoes.
  float gum = hash2(floor(p * 3.3));
  if (range < 9.0 && gum > 0.93) color *= 1.0 - 0.45 * smoothstep(0.022, 0.012, length(fract(p * 3.3) - 0.3 - 0.4 * vec2(fract(gum * 91.0), fract(gum * 37.0))) / 3.3);
  return color * (0.80 + 0.36 * dirt);
}

vec3 stones(vec2 road, float seed, float wide, int has, vec2 e) {
  float edge = wide - abs(road.y);
  bool tiled = (has & 1) != 0;
  vec2 at;
  vec3 color;
  float laid = blocks(road, tiled ? vec2(0.3) : vec2(0.62, 0.31), tiled ? 0.0 : 0.5, tiled ? 0.005 : 0.009, e, at), pick = hash2(at + seed);
  if (tiled) {
    // Streets of a shopping quarter: tiles in light and dark fields.
    float field = mod(floor(road.x / 2.4) + floor((road.y + wide) / 2.4), 2.0), frame = max(step(mod(at.x, 8.0), 0.5), step(mod(at.y + 200.0, 8.0), 0.5));
    vec3 tile = mix(vec3(0.36, 0.315, 0.27), vec3(0.29, 0.275, 0.26), field);
    tile = mix(tile, vec3(0.155, 0.148, 0.145), frame);
    color = tile * mix(1.0, 0.82 + 0.36 * pick, fine(max(e.x, e.y) / 0.3)) * mix(0.5, 1.0, laid);
    polish = 0.12;
  } else {
    // Hewn slabs of granite, none like the other.
    vec3 stone = mix(vec3(0.30, 0.285, 0.255), vec3(0.235, 0.232, 0.225), fract(pick * 7.0)) * (0.74 + 0.5 * pick);
    float rough = noise2(p * 14.0 + pick * 40.0) * 0.6 + noise2(p * 37.0) * 0.4;
    stone *= 0.80 + 0.40 * rough;
    lean += (vec2(noise2(p * 9.0 + pick * 30.0), noise2(p * 9.0 + 50.0)) - 0.5) * 0.5 * (1.0 - smoothstep(3.0, 14.0, range));
    color = mix(vec3(0.25, 0.24, 0.222), stone, fine(max(e.x / 0.62, e.y / 0.31))) * mix(0.34, 1.0, laid);
    polish = 0.06;
  }
  low = 0.26 * smoothstep(0.9, 0.2, edge);
  // The drain at the side: a ditch under long stones with a slit.
  float on = band(edge, 0.04, 0.40, e.y);
  if (on > 0.0) {
    float n = floor(road.x / 0.9);
    vec3 lid = vec3(0.225, 0.22, 0.21) * (0.75 + 0.5 * hash2(vec2(n, seed))) * (0.8 + 0.4 * noise2(p * 11.0));
    lid *= 1.0 - 0.9 * stripes(road.x / 0.9, 0.012, e.x / 0.9);
    lid = mix(lid, vec3(0.006), band(edge, 0.20, 0.232, e.y) * stripes(road.x / 0.15, 0.62, e.x / 0.15));
    color = mix(color, lid, on);
  }
  return color * (1.0 - 0.6 * max(band(edge, 0.395, 0.41, e.y), band(edge, 0.02, 0.04, e.y))) * (0.86 + 0.26 * noise2(p * 0.6));
}

vec3 kerb(float s, float seed, float face, int has) {
  float e = max(fwidth(s), 1e-4), n = floor(s / 0.6), one = hash2(vec2(n, seed));
  vec3 color = concrete(p + vec2(0.0, face * 3.0), 1.06 + 0.24 * one);
  // Yellow ones forbid stopping.
  if ((has & 1) == 0 && hash2(vec2(seed, 13.0)) < 0.10) color = mix(color, YELLOW, 0.75 * smoothstep(0.75, 0.35, noise2(p * 17.0) * 0.7 + 0.3 * noise2(p * 3.0)));
  color *= 1.0 - 0.72 * stripes(s / 0.6, 0.016, e / 0.6);
  // Tyres leave black marks on some.
  if (face > 0.5 && face < 1.5) color *= 0.80 - 0.35 * smoothstep(0.55, 0.8, noise2(vec2(s * 0.5, seed)));
  return color;
}

// A low wall of hewn stones, all of about the same height. q is metres along it and up.
vec3 masonry(vec2 q, float seed, vec2 e) {
  vec2 at;
  float shift = noise2(vec2(floor(q.y / 0.215) * 7.3, seed)) * 0.9;
  float on = blocks(vec2(q.x + shift, q.y), vec2(0.44, 0.215), 0.5, 0.011, e, at);
  float pick = hash2(at + seed), rough = noise2(vec2(q.x * 21.0, q.y * 21.0) + pick * 50.0) * 0.6 + noise2(q * 63.0) * 0.4;
  vec3 stone = mix(vec3(0.27, 0.235, 0.18), vec3(0.21, 0.205, 0.185), fract(pick * 7.0)) * (0.72 + 0.5 * pick) * (0.72 + 0.56 * rough);
  vec3 color = mix(vec3(0.225, 0.21, 0.175), stone, fine(max(e.x / 0.44, e.y / 0.215))) * mix(0.38, 1.0, on);
  lean = vec2(lean.x, 0.0);
  // Moss grows from below, and the rain runs down.
  color = mix(color, vec3(0.075, 0.095, 0.035), 0.75 * smoothstep(0.34, 0.02, q.y) * smoothstep(0.35, 0.7, noise2(vec2(q.x * 2.3, q.y * 4.0) + seed)));
  return color * (0.80 + 0.30 * noise2(vec2(q.x * 3.1, seed)));
}

// A bed below trees: earth, moss and low green.
vec3 earth(float seed) {
  float a = noise2(p * 2.3 + seed) * 0.6 + noise2(p * 7.0) * 0.4, b = noise2(p * 29.0);
  vec3 color = vec3(0.105, 0.075, 0.048) * (0.55 + 0.9 * b);
  color = mix(color, vec3(0.085, 0.125, 0.040) * (0.5 + b), smoothstep(0.42, 0.60, a));
  lean += (vec2(b, noise2(p * 29.0 + 31.0)) - 0.5) * 0.7 * (1.0 - smoothstep(3.0, 12.0, range));
  leaves = 0.7;
  return color;
}

// around is the colour of what it lies in.
vec3 cover(vec3 around, vec2 uv, bool pavement) {
  vec3 seen = texture(u_sheet, uv).rgb;
  float one = 1.0 / 2048.0, seenAs = 1.0 - smoothstep(6.0, 18.0, range);
  vec2 rise = vec2(texture(u_sheet, uv + vec2(0.0, one)).r - texture(u_sheet, uv - vec2(0.0, one)).r, texture(u_sheet, uv - vec2(one, 0.0)).r - texture(u_sheet, uv + vec2(one, 0.0)).r);
  float rust = noise2(p * 6.0) * 0.6 + noise2(p * 23.0) * 0.4;
  float shine = 0.0;
  vec3 color;
  if (pavement) color = mix(around * 0.9, vec3(0.30, 0.295, 0.28) * (0.8 + 0.3 * rust), seen.r);
  else {
    // Cast iron: black in the hollows, worn bright on top.
    color = mix(mix(vec3(0.028, 0.026, 0.025), vec3(0.11, 0.052, 0.024), smoothstep(0.45, 0.85, rust)), vec3(0.165, 0.155, 0.145) * (0.75 + 0.5 * rust), seen.r);
    color = mix(color, YELLOW, seen.g * smoothstep(0.80, 0.45, rust));
    shine = 0.45 * seen.r;
  }
  lean -= rise * 1.5 * seenAs * seen.b;
  polish = mix(polish, shine, seen.b);
  tarred *= 1.0 - seen.b;
  return mix(around * mix(0.6, 1.0, smoothstep(0.5, 0.0, seen.b)), color, seen.b);
}
`;

const MAIN = /* glsl */ `
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec2 uv = fsInput.attributes.texCoord_0, size = fsInput.attributes.texCoord_2, more = fsInput.attributes.texCoord_3;
  float kind = floor(fsInput.attributes.texCoord_1.x + 0.5), seed = floor(fsInput.attributes.texCoord_1.y + 0.5);
  range = length(v_spot);
  p = vec2(dot(v_spot, czm_xEast), dot(v_spot, czm_xNorth)) + czm_xPlayer.xy;
  // The way along the road, seen from above.
  vec2 px = dFdx(p), py = dFdy(p), ux = dFdx(uv), uy = dFdy(uv);
  float det = ux.x * uy.y - ux.y * uy.x;
  vec2 along = (px * uy.y - py * ux.y) * sign(det);
  along = dot(along, along) > 1e-16 ? normalize(along) : vec2(1.0, 0.0);
  vec2 e = max(fwidth(uv), vec2(1e-4)), es = max(fwidth(size), vec2(1e-4));
  int has = int(size.y + 0.5);
  // Tar and paint are worked out here for whoever needs them. Each further place for that would make
  // the shader longer, and the graphics driver slower to get it ready.
  bool paved = kind == 1.0 || kind == 7.0, word = kind == 5.0, lid = kind == 6.0, small = word || lid;
  float look = mod(more.y + 0.01, 10.0), worn = 0.0;
  vec3 color = vec3(0.0);
  if (kind == 0.0 || kind == 4.0 || word || (lid && more.y < 0.5) || (paved && look > 2.5 && look < 3.5))
    color = tar(small ? size : uv, paved ? seed + 5.0 : seed, small ? more.x : kind == 0.0 ? size.x : kind == 4.0 ? 7.0 : 1.0, small ? es : e);
  // Where the real markings are known, they lie on top, see survey.ts.
  if (kind == 8.0 || word || (kind == 0.0 && (has & 1024) == 0)) worn = wear(seed);
  if (kind == 0.0) color = street(color, worn, uv, seed, size.x, has, more.x, more.y, e);
  else if (paved) {
    vec2 q = vec2(uv.x, abs(uv.y));
    color = paving(color, q, seed, look, floor(more.y / 10.0 + 0.01), e);
    // Along the kerb and the houses nobody walks.
    if (range < 40.0) color *= mix(vec3(1.0), DIRT, grime(p, kind == 1.0 ? min(q.y, size.x - q.y) : 9.0) * (1.0 - smoothstep(22.0, 40.0, range)));
    if (kind == 1.0 && size.x > 1.7) {
      // The strip runs down the middle, and stops where one crosses the street.
      float middle = floor(size.x * 0.5 / 0.3) * 0.3;
      float dots = max((has & 1) != 0 ? band(uv.x, -9.0, 0.6, e.x) : 0.0, (has & 2) != 0 ? band(more.x - uv.x, -9.0, 0.6, e.x) : 0.0);
      float strip = max(band(q.y, middle, middle + 0.3, e.y), dots * band(q.y, 0.0, middle + 0.3, e.y));
      if (strip > 0.0) {
        vec2 was = lean;
        lean = vec2(0.0);
        vec3 yellow = tactile(vec2(uv.x, q.y - middle + 9.0), step(0.5, dots), e, color);
        lean = mix(was, lean, strip);
        color = mix(color, yellow, strip);
        polish = mix(polish, 0.1, strip);
      }
    }
    lean.y *= uv.y < 0.0 ? -1.0 : 1.0;
  }
  else if (kind == 2.0) {
    color = stones(uv, seed, size.x, has, e);
    if (range < 40.0) color *= mix(vec3(1.0), DIRT, grime(p, size.x - abs(uv.y)) * (1.0 - smoothstep(22.0, 40.0, range)));
  }
  else if (kind == 3.0) color = kerb(uv.x, seed, floor(size.x + 0.5), has);
  else if (kind == 9.0) color = masonry(uv, seed, e);
  else if (kind == 10.0) color = earth(seed);
  else if (word) {
    float mask = texture(u_sheet, uv).r, soft = max(fwidth(mask), 0.08);
    float on = smoothstep(0.5 - soft, 0.5 + soft, mask) * worn;
    color = mix(color, more.y > 0.5 ? YELLOW : WHITE, on);
    painted_ = 0.6 * on;
  }
  else if (kind == 8.0) {
    // Up close the tar below shows where the paint is gone.
    if (worn < 0.42 * (1.0 - smoothstep(9.0, 24.0, range))) discard;
    color = mix(vec3(0.095, 0.094, 0.092), more.y > 0.5 ? YELLOW : WHITE, worn);
    painted_ = 0.6 * worn;
    tarred = 1.0;
  }
  else if (lid) color = cover(more.y > 0.5 ? concrete(p, 0.8) : color, uv, more.y > 0.5);
  if (leaves > 0.0) color = fallen(color, leaves);
  vec3 grain = grains(p, tarred);
  grain *= mix(0.62, 1.0, tarred) * (1.0 - painted_);
  grain.xy += along * lean.x + vec2(-along.y, along.x) * lean.y;
  vec4 light = walkedLight(color, p, v_spot, normalize(fsInput.attributes.normalEC), grain, tarred, 1.0, 0.0, low, polish);
  material.diffuse = light.rgb * czm_xStore;
  material.alpha = light.a;
}
`;

let shader: CustomShader | undefined;
export function roadShader(): CustomShader {
  if (!shader || shader.isDestroyed())
    shader = new CustomShader({
      lightingModel: LightingModel.UNLIT,
      uniforms: { u_sheet: sheet(paintRoads()) },
      varyings: { v_spot: VaryingType.VEC3 },
      vertexShaderText: /* glsl */ `
        ${NEARER}
        void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
          vec3 at = vsInput.attributes.positionMC;
          v_spot = (czm_modelView * vec4(at, 1.0)).xyz;
          // Words and covers lie on the tar.
          float kind = vsInput.attributes.texCoord_1.x;
          vsOutput.positionMC = nearer(at, kind > 4.5 && kind != 7.0 && kind < 8.5 ? 0.047 : 0.04);
        }`,
      fragmentShaderText: STREET + MAIN,
    });
  return shader;
}

// ---- The sheet ------------------------------------------------------------

const SIZE = 2048;
let painted: string | undefined;
/** Words and arrows on the road above, covers below. Red is paint, or how high the metal stands; green is paint on metal; blue is where the cover is. */
const paintRoads = (): string => (painted ??= paintSheet());

type Draw = CanvasRenderingContext2D;
/** Fills a box with one letter, whatever its own shape. */
function fit(c: Draw, letter: string, x: number, y: number, w: number, h: number, weight = 900): void {
  c.save();
  c.font = `${weight} 300px ${GOTHIC}`;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const m = c.measureText(letter);
  const [wide, tall] = [m.actualBoundingBoxLeft + m.actualBoundingBoxRight || 1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent || 1];
  c.translate(x, y);
  c.scale(w / wide, h / tall);
  c.fillText(letter, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
  c.restore();
}
const shape = (c: Draw, points: [number, number][]) => {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
};

function paintSheet(): string {
  // One canvas for each colour, put together at the end.
  const [high, paint, inside] = [0, 1, 2].map(() => {
    const c = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE }).getContext("2d", { willReadFrequently: true })!;
    c.fillStyle = "#000";
    c.fillRect(0, 0, SIZE, SIZE);
    c.fillStyle = c.strokeStyle = "#fff";
    return c;
  });

  // Words and arrows, 256 by 512 each.
  const word = (n: number, draw: (c: Draw) => void) => {
    high.save();
    high.translate((n % 8) * 256, Math.floor(n / 8) * 512);
    draw(high);
    high.restore();
  };
  ["止", "ま", "れ", "2", "3", "4", "0"].forEach((letter, n) => word(n, (c) => fit(c, letter, 14, 16, 228, 480)));
  word(7, (c) => shape(c, [[106, 500], [106, 190], [40, 190], [128, 14], [216, 190], [150, 190], [150, 500]]));
  const turn = (c: Draw) => {
    shape(c, [[14, 176], [118, 66], [118, 286]]);
    c.lineWidth = 46;
    c.beginPath();
    c.moveTo(110, 176);
    c.quadraticCurveTo(196, 176, 196, 280);
    c.lineTo(196, 500);
    c.stroke();
  };
  word(8, turn);
  word(9, (c) => {
    c.translate(256, 0);
    c.scale(-1, 1);
    turn(c);
  });
  word(10, (c) => {
    shape(c, [[128, 8], [248, 256], [128, 504], [8, 256]]);
    c.fillStyle = "#000";
    shape(c, [[128, 96], [206, 256], [128, 416], [50, 256]]);
    c.fillStyle = "#fff";
  });
  word(11, (c) => {
    c.lineWidth = 15;
    c.lineCap = c.lineJoin = "round";
    for (const x of [62, 194]) {
      c.beginPath();
      c.ellipse(x, 318, 46, 92, 0, 0, 7);
      c.stroke();
    }
    c.beginPath();
    for (const [i, [x, y]] of ([[62, 318], [102, 180], [172, 180], [122, 318], [62, 318]] as const).entries()) i ? c.lineTo(x, y) : c.moveTo(x, y);
    c.moveTo(122, 318);
    c.lineTo(92, 140);
    c.moveTo(74, 140);
    c.lineTo(112, 140);
    c.moveTo(194, 318);
    c.lineTo(164, 122);
    c.lineTo(196, 112);
    c.stroke();
  });

  // Covers, 512 by 512 each.
  const cover = (n: number, draw: () => void) => {
    for (const c of [high, paint, inside]) {
      c.save();
      c.translate((n % 4) * 512 + 256, 1024 + Math.floor(n / 4) * 512 + 256);
    }
    draw();
    for (const c of [high, paint, inside]) c.restore();
  };
  const disc = (c: Draw, r: number, x = 0, y = 0) => {
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
  };
  const dark = (draw: () => void) => {
    high.fillStyle = high.strokeStyle = "#000";
    draw();
    high.fillStyle = high.strokeStyle = "#fff";
  };
  const ring = (r: number, wide: number, dash: number[] = [], shift = 0) => {
    high.lineWidth = wide;
    high.setLineDash(dash);
    high.lineDashOffset = shift;
    high.beginPath();
    high.arc(0, 0, r, 0, 2 * Math.PI);
    high.stroke();
    high.setLineDash([]);
  };
  /** Round, with a frame, a gap around the lid and two holes to lift it. */
  const lid = (ornament: () => void, name: string) => {
    disc(inside, 252);
    ring(243, 16);
    ring(219, 12);
    ornament();
    dark(() => {
      for (const side of [-1, 1]) high.fillRect(side * 186 - 13, -26, 26, 52);
    });
    if (!name) return;
    dark(() => high.fillRect(-18 * name.length - 14, 96, 36 * name.length + 28, 56));
    high.strokeStyle = "#fff";
    high.lineWidth = 5;
    high.strokeRect(-18 * name.length - 9, 101, 36 * name.length + 18, 46);
    [...name].forEach((letter, i) => fit(high, letter, -18 * name.length + 36 * i + 3, 108, 30, 32, 700));
  };
  cover(0, () =>
    lid(() => {
      // Rings of blocks.
      for (let k = 0; k < 6; k++) {
        const r = 32 + k * 30;
        const count = Math.round((2 * Math.PI * r) / 40);
        const part = (2 * Math.PI * r) / count;
        ring(r, 20, [part - 11, 11], (k % 2) * part * 0.5);
      }
    }, "おすい"),
  );
  cover(1, () =>
    lid(() => {
      high.save();
      high.beginPath();
      high.arc(0, 0, 206, 0, 7);
      high.clip();
      for (let i = -6; i <= 6; i++)
        for (let j = -6; j <= 6; j++) {
          // Short bars, turned from one to the next.
          high.save();
          high.translate(i * 40, j * 40);
          high.rotate(((i + j) % 2 ? 1 : -1) * (Math.PI / 4));
          high.fillRect(-17, -5, 34, 10);
          high.restore();
        }
      high.restore();
    }, "うすい"),
  );
  cover(2, () =>
    lid(() => {
      // Cherry blossoms on the water.
      high.save();
      high.beginPath();
      high.arc(0, 0, 206, 0, 7);
      high.clip();
      high.lineWidth = 6;
      for (let y = -200; y <= 200; y += 26) {
        high.beginPath();
        for (let x = -210; x <= 210; x += 10) high.lineTo(x, y + Math.sin(x * 0.05 + y) * 7);
        high.stroke();
      }
      const blossom = (x: number, y: number, r: number, turn_: number) => {
        high.save();
        high.translate(x, y);
        high.rotate(turn_);
        dark(() => disc(high, r * 1.14));
        for (let k = 0; k < 5; k++) {
          high.save();
          high.rotate((k * 2 * Math.PI) / 5);
          high.beginPath();
          high.moveTo(0, -r * 0.12);
          high.bezierCurveTo(-r * 0.62, -r * 0.45, -r * 0.45, -r, -r * 0.13, -r);
          high.lineTo(0, -r * 0.82);
          high.lineTo(r * 0.13, -r);
          high.bezierCurveTo(r * 0.45, -r, r * 0.62, -r * 0.45, 0, -r * 0.12);
          high.fill();
          dark(() => high.fillRect(-2, -r * 0.6, 4, r * 0.42));
          high.restore();
        }
        high.restore();
      };
      blossom(0, -28, 92, 0);
      for (let k = 0; k < 6; k++) blossom(Math.cos(k * 1.047 + 0.52) * 158, Math.sin(k * 1.047 + 0.52) * 158, 46, k);
      high.restore();
    }, "下水道"),
  );
  cover(3, () =>
    lid(() => {
      for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) if (hypot(i, j) * 22 < 198) disc(high, 7.5, i * 22, j * 22);
    }, "電気"),
  );
  const plate = (frame: number) => {
    inside.fillRect(-254, -254, 508, 508);
    high.lineWidth = 12;
    high.strokeRect(-254 + frame, -254 + frame, 508 - 2 * frame, 508 - 2 * frame);
  };
  cover(4, () => {
    // For the fire brigade: yellow all around.
    plate(54);
    paint.fillRect(-254, -254, 508, 508);
    paint.fillStyle = "#000";
    paint.fillRect(-196, -196, 392, 392);
    paint.fillStyle = "#fff";
    for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) if (Math.abs(j) > 3) high.fillRect(i * 21 - 7, j * 21 - 7, 14, 14);
    ["消", "火", "栓"].forEach((letter, i) => fit(high, letter, -170 + i * 118, -56, 104, 112));
    dark(() => [-150, 124].forEach((x) => high.fillRect(x, 168, 26, 14)));
  });
  cover(5, () => {
    disc(inside, 252);
    ring(238, 24);
    ring(196, 16);
    ["仕", "切", "弁"].forEach((letter, i) => fit(high, letter, -138 + i * 95, -52, 86, 104));
  });
  cover(6, () => {
    plate(16);
    high.lineWidth = 7;
    high.strokeRect(-222, -222, 444, 444);
    for (const x of [-190, 158]) for (const y of [-196, 176]) high.fillRect(x, y, 32, 20);
    disc(high, 34);
    dark(() => fit(high, "電", -20, -20, 40, 40, 700));
  });
  cover(7, () => {
    disc(inside, 252);
    ring(234, 30);
    for (let k = 0; k < 8; k++) disc(high, 18, Math.cos(k * 0.785) * 160, Math.sin(k * 0.785) * 160);
    ["ガ", "ス"].forEach((letter, i) => fit(high, letter, -100 + i * 104, -54, 94, 108));
  });

  const data = [high, paint, inside].map((c) => c.getImageData(0, 0, SIZE, SIZE).data);
  const out = new ImageData(SIZE, SIZE);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = data[0][i];
    out.data[i + 1] = data[1][i];
    out.data[i + 2] = data[2][i];
    out.data[i + 3] = 255;
  }
  high.putImageData(out, 0, 0);
  const picture = high.canvas.toDataURL("image/png");
  release(high.canvas, paint.canvas, inside.canvas);
  return picture;
}
