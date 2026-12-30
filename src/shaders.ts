import {
  Cartesian3,
  Cartesian4,
  CustomShader,
  GeometryPipelineStage,
  LightingModel,
  Matrix4,
  ShadowMapShader,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureUniform,
  UniformType,
} from "cesium";
import { paintSigns } from "./signs";
import type { TilesetKind } from "./streaming";

/** Shared by buildings and the sky: what a direction looks at, in linear light. */
export const SKY = /* glsl */ `
vec3 skyLight(float up) {
  vec3 horizon = vec3(0.62, 0.72, 0.82), zenith = vec3(0.16, 0.34, 0.68), ground = vec3(0.20, 0.19, 0.18);
  return up > 0.0 ? mix(horizon, zenith, pow(up, 0.55)) : mix(horizon * 0.6, ground, smoothstep(0.0, 0.25, -up));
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
  veg: "mix(vec3(0.10, 0.25, 0.05), vec3(0.19, 0.38, 0.08), step(0.5, noise(fsInput.attributes.positionMC * 1.7))) * (0.75 + 0.5 * noise(fsInput.attributes.positionMC * 5.0))",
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

/**
 * Buildings painted like those in a game. The shape is real, and so is the colour
 * of the walls where the data has photos. Windows, shops and signs are made up:
 * the photos were taken from aircraft and are a blur from the pavement.
 */
const FACADE = /* glsl */ `
#define GROUND_CELLS 160
#define GROUND_STEP 4.0
// One where p lies between low and high, with edges as sharp as the screen allows.
float box(vec2 p, vec2 low, vec2 high, vec2 soft) {
  vec2 e = smoothstep(low - soft, low + soft, p) * (1.0 - smoothstep(high - soft, high + soft, p));
  return e.x * e.y;
}

vec3 palette(float pick) {
  // White plaster around castles.
  if (u_shops == 0.0) return vec3(0.80, 0.79, 0.74) * (0.9 + 0.12 * pick);
  if (u_timber_to > 0.0) return pick < 0.45 ? vec3(0.72, 0.66, 0.54) : pick < 0.7 ? vec3(0.33, 0.20, 0.11) : pick < 0.88 ? vec3(0.55, 0.42, 0.28) : vec3(0.76, 0.74, 0.69);
  return pick < 0.18 ? vec3(0.76, 0.72, 0.63) : pick < 0.34 ? vec3(0.62, 0.64, 0.66) : pick < 0.48 ? vec3(0.55, 0.24, 0.15)
       : pick < 0.60 ? vec3(0.80, 0.79, 0.76) : pick < 0.70 ? vec3(0.31, 0.39, 0.46) : pick < 0.80 ? vec3(0.68, 0.49, 0.31)
       : pick < 0.90 ? vec3(0.40, 0.47, 0.41) : vec3(0.24, 0.25, 0.28);
}

vec3 roof(vec3 real, vec3 p, vec3 up, vec3 n, float flatness, float id) {
  if (flatness > 0.97) {
    // Flat: gravel in panels, a little of the real colour.
    vec3 side = normalize(cross(up, abs(up.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)));
    vec2 q = vec2(dot(p, side), dot(p, cross(up, side))) / 2.4;
    vec2 soft = fwidth(q) + 0.002;
    float panel = box(fract(q), vec2(0.03), vec2(0.97), soft);
    return mix(vec3(0.40, 0.42, 0.42), real, 0.35) * mix(0.8, 1.0, panel) * (0.94 + 0.12 * hash(floor(q.x) + 57.0 * floor(q.y)));
  }
  // Pitched: rows of tiles.
  vec3 down = normalize(up - n * dot(up, n));
  vec2 q = vec2(dot(p, cross(n, down)) / 0.32, dot(p, down) / 0.36);
  float blur = max(fwidth(q.x), fwidth(q.y));
  float row = fract(q.y), wave = abs(fract(q.x) - 0.5) * 2.0;
  float tile = mix(1.0, (0.72 + 0.28 * smoothstep(0.0, 0.25, row)) * (0.78 + 0.3 * wave), 1.0 - smoothstep(0.25, 0.8, blur));
  float pick = hash(id + 5.0);
  vec3 clay = pick < 0.6 ? vec3(0.17, 0.20, 0.24) : pick < 0.8 ? vec3(0.36, 0.15, 0.09) : vec3(0.16, 0.25, 0.32);
  return mix(clay, real, 0.25) * tile;
}

// Height of the street, over that where the player arrived. The first row of the picture
// after the heights says where the picture lies. See setGround.
float whole(vec4 texel) { return (texel.r * 255.0 * 256.0 + texel.g * 255.0); }
float groundAt(vec2 at) {
  vec2 corner = vec2(whole(texelFetch(u_ground, ivec2(0, GROUND_CELLS), 0)), whole(texelFetch(u_ground, ivec2(1, GROUND_CELLS), 0))) - 32768.0;
  vec2 q = clamp((at - corner) / GROUND_STEP, vec2(0.0), vec2(float(GROUND_CELLS) - 1.01));
  ivec2 i = ivec2(q);
  vec2 f = fract(q);
  float low = mix(whole(texelFetch(u_ground, i, 0)), whole(texelFetch(u_ground, i + ivec2(1, 0), 0)), f.x);
  float high = mix(whole(texelFetch(u_ground, i + ivec2(0, 1), 0)), whole(texelFetch(u_ground, i + ivec2(1, 1), 0)), f.x);
  return mix(low, high, f.y) / 65535.0 * 400.0 - 200.0;
}

vec3 goods(vec2 s, float seed) {
  // Every shop has a colour of its own.
  vec3 own = vec3(0.35) + 0.5 * vec3(hash(seed + 21.0), hash(seed + 22.0), hash(seed + 23.0));
  vec2 q = s / vec2(0.26, 0.42);
  vec2 at = floor(q);
  float pick = hash(at.x * 5.3 + at.y * 91.7 + seed);
  vec3 item = pick < 0.18 ? vec3(0.65, 0.07, 0.05) : pick < 0.34 ? vec3(0.80, 0.62, 0.20) : pick < 0.48 ? vec3(0.08, 0.22, 0.50)
            : pick < 0.62 ? vec3(0.08, 0.36, 0.18) : pick < 0.82 ? vec3(0.80, 0.78, 0.72) : vec3(0.62, 0.20, 0.42);
  vec2 e = fwidth(q) + 0.001;
  float gap = box(fract(q), vec2(0.06, 0.12), vec2(0.94, 0.55 + 0.35 * fract(pick * 7.0)), e);
  return mix(mix(vec3(0.20, 0.15, 0.11), mix(item, own * (0.5 + 0.6 * fract(pick * 13.0)), 0.45), gap), mix(vec3(0.40, 0.33, 0.27), own * 0.7, 0.3), smoothstep(0.35, 0.9, max(e.x, e.y)));
}

// What one sees through a shop window: a lit room with shelves. w is the spot on the glass in
// metres, size the width and height of the room, d the way the eye looks: right, up, in.
vec3 room(vec2 w, vec2 size, vec3 d, float seed) {
  float deep = 2.2 + 2.0 * hash(seed + 1.0);
  float toSide = d.x > 0.0 ? (size.x - w.x) / d.x : -w.x / min(d.x, -1e-4);
  float toEnd = d.y > 0.0 ? (size.y - w.y) / d.y : -w.y / min(d.y, -1e-4);
  float toBack = deep / d.z;
  float t = min(toBack, min(toSide, toEnd));
  vec3 at = vec3(w, 0.0) + d * t;
  float warm = hash(seed + 2.0);
  vec3 lamp = warm < 0.6 ? vec3(1.0, 0.83, 0.58) : vec3(0.95, 0.98, 1.0);
  vec3 color;
  if (t == toEnd) {
    color = d.y > 0.0 ? mix(vec3(0.62), vec3(2.6), box(fract(vec2(at.x / 1.6, at.z / 1.3)), vec2(0.2, 0.36), vec2(0.8, 0.64), vec2(0.03))) : vec3(0.36, 0.31, 0.26) * (0.85 + 0.15 * step(0.5, fract(at.x * 1.2)));
  } else {
    vec2 s = t == toBack ? at.xy : at.zy;
    if (hash(seed + 5.0) < 0.4) {
      // A place to eat: panelled walls with menus on strips of paper, and a counter.
      color = vec3(0.42, 0.26, 0.14) * (0.8 + 0.2 * step(0.06, fract(s.x / 0.9)));
      float strip = box(vec2(fract(s.x / 0.34), s.y), vec2(0.2, 1.75), vec2(0.8, 2.35), vec2(0.04, 0.02));
      color = mix(color, vec3(0.85, 0.80, 0.66), strip * step(0.25, hash(floor(s.x / 0.34) + seed)));
      if (s.y < 1.0) color = vec3(0.24, 0.13, 0.07) * (1.0 + 0.4 * step(0.92, s.y));
    } else color = s.y < 2.0 ? goods(s, seed) : vec3(0.62, 0.56, 0.48);
  }
  return color * lamp * (1.15 - 0.16 * at.z) * 0.9;
}

vec3 facade(FragmentInput fsInput, vec3 up, vec3 n, float h, inout float gloss) {
  bool old = u_timber_to > 0.0;
  vec3 p = fsInput.attributes.positionMC;
  float id = float(fsInput.featureIds.featureId_0);
  // Temple buildings: red timber, white plaster and green windows up to the roof.
  bool temple = distance(fsInput.attributes.positionEC, u_precinct.xyz) < u_precinct.w;
  old = old || temple;
  if (temple) {
    // Measured from the middle of the temple, so that small errors stay small.
    vec3 q = fsInput.attributes.positionEC;
    p = q - u_precinct.xyz;
    n = normalize(cross(dFdx(q), dFdy(q)));
    n *= dot(n, q) > 0.0 ? -1.0 : 1.0;
    up = normalize(mat3(czm_modelView) * up);
  }
  float flatness = abs(dot(n, up));
  vec3 base = palette(hash(id + 7.0));
  vec3 across = flatness > 0.99 ? vec3(1, 0, 0) : normalize(cross(up, n));
  vec2 s = vec2(dot(p, across), h);
  float style = hash(id + 11.0);
  float storey = 3.3;
  float bay = old ? 1.8 : 2.6 + 1.6 * hash(id + 3.0);
  vec2 size = vec2(bay, storey);
#ifdef HAS_BASE_COLOR_TEXTURE
  // One colour from the photo for each stretch of wall: real colours, crisp edges.
  vec2 uv = TEXCOORD_BASE_COLOR;
  vec2 sx = dFdx(s), sy = dFdy(s), ux = dFdx(uv), uy = dFdy(uv);
  float det = sx.x * sy.y - sx.y * sy.x;
  vec2 block = vec2(bay * 2.0, storey * 2.0);
  vec2 to = (floor(s / block) + 0.5) * block - s;
  vec2 shift = abs(det) < 1e-9 || flatness > 0.6 ? vec2(0.0) : (ux * (to.x * sy.y - to.y * sy.x) + uy * (to.y * sx.x - to.x * sx.y)) / det;
  shift = length(shift) > 0.08 ? vec2(0.0) : shift;
  vec3 seen = pow(textureLod(u_baseColorTexture, uv + shift, 1.0).rgb, vec3(2.2));
  // Seen from the air, everything has a veil of blue.
  seen = max(seen * vec3(1.10, 1.0, 0.84) - vec3(0.004, 0.007, 0.012), 0.002);
  float lum = max(dot(seen, vec3(0.2126, 0.7152, 0.0722)), 0.004);
  // Shadows and haze of the day of the photo go, the tint stays.
  vec3 tint = clamp(mix(vec3(1.0), seen / lum, 1.35), 0.25, 2.2);
  vec3 real = tint * clamp(pow(lum, 0.6) * 0.95, 0.17, 0.72);
  base = mix(base, real, 0.7);
#else
  vec3 real = base;
#endif
  if (temple) {
    base = vec3(0.80, 0.76, 0.68);
    if (flatness > 0.5) return roof(vec3(0.17, 0.19, 0.23), p, up, n, min(flatness, 0.96), 0.0);
  }
  if (flatness > 0.5) return roof(real, p, up, n, flatness, id);

  // Height over the street right in front. Each shop keeps one level, so on a hill they step down
  // like real ones.
  float wide = 4.6;
  float shop = floor(s.x / wide);
  float street = h;
  if (!temple && h > -30.0 && h < 45.0) {
    mat3 toEyeSpace = mat3(czm_modelView);
    vec3 e = fsInput.attributes.positionEC + toEyeSpace * (across * ((shop + 0.5) * wide - s.x) + n * 1.5);
    street = h - groundAt(u_player.xy + vec2(dot(e, u_east), dot(e, u_north)));
  }
  if (old) s.y = street;
  // The way the eye looks, along the wall and into it, for things that lie deeper than the wall.
  vec3 eye = normalize(transpose(mat3(czm_modelView)) * fsInput.attributes.positionEC);
  vec3 into = vec3(dot(eye, across), dot(eye, up), max(-dot(eye, n), 0.12));

  vec2 cell = s / size;
  vec2 soft = fwidth(cell) * 0.75 + 0.0015;
  vec2 q = fract(cell), at = floor(cell);
  // In the distance the pattern becomes an even tone, where it would only flicker.
  float seenAs = 1.0 - smoothstep(0.35, 0.9, max(soft.x, soft.y));
  float lit = hash(at.x * 7.1 + at.y * 13.7 + id);
  // Where one looks through to, 22 centimetres behind the wall.
  vec2 deep = q + into.xy / into.z * 0.22 / size;
  vec3 pane = mix(vec3(0.045, 0.085, 0.13), vec3(0.10, 0.18, 0.25), smoothstep(0.2, 0.9, deep.y));
  // Curtains, and lamps that are on inside.
  pane = lit > 0.86 ? vec3(0.62, 0.50, 0.30) : lit > 0.62 ? mix(pane, vec3(0.46, 0.45, 0.42) * (0.85 + 0.2 * step(0.5, fract(deep.x * 9.0))), step(deep.x, 0.5) * 0.8) : pane;
  vec3 wall = base;
  float glass = 0.0;

  // Old towns are timber up to the second floor. What stands above is newer.
  bool timber = temple || street < u_timber_to;
  if (old) style *= 0.58;
  if (timber) {
    // Timber frame with plaster between, and lattice windows.
    float post = 1.0 - box(q, vec2(0.05, 0.05), vec2(0.95, 0.95), soft);
    float open = box(q, vec2(0.16, 0.30), vec2(0.84, 0.80), soft) * step(0.3, lit);
    float bars = soft.x * 14.0;
    float slat = mix(smoothstep(0.25 - bars, 0.25 + bars, abs(fract(q.x * 14.0) - 0.5)), 0.5, smoothstep(0.2, 0.6, bars));
    wall = mix(wall, temple ? vec3(0.55, 0.055, 0.02) : vec3(0.13, 0.075, 0.04), post * 0.9);
    wall = mix(wall, temple ? mix(vec3(0.02), vec3(0.05, 0.21, 0.12), slat) : mix(vec3(0.10, 0.06, 0.035), vec3(0.74, 0.60, 0.38), slat), open);
    wall = mix(base * 0.72, wall, seenAs);
  } else if (style < 0.36) {
    // Offices: framed windows with a sill.
    float frame = box(q, vec2(0.13, 0.24), vec2(0.87, 0.84), soft);
    float hole = box(q, vec2(0.16, 0.27), vec2(0.84, 0.81), soft);
    glass = hole * box(deep, vec2(0.16, 0.27), vec2(0.84, 0.81), soft) * (1.0 - box(deep, vec2(0.484, 0.0), vec2(0.516, 1.0), soft));
    float sill = box(q, vec2(0.10, 0.19), vec2(0.90, 0.24), soft);
    float joint = 1.0 - box(q, vec2(0.006, 0.012), vec2(0.994, 0.988), soft);
    wall = mix(wall, base * 0.72, joint * 0.8);
    wall = mix(wall, min(base * 1.35, 0.9), max(sill, frame));
    // The sides of the opening, darkest under its top.
    wall = mix(wall, base * mix(0.75, 0.38, smoothstep(0.5, 0.8, q.y)), hole);
  } else if (style < 0.58) {
    // Flats: balconies with a railing, and a dark recess with sliding doors.
    float recess = box(q, vec2(0.0, 0.36), vec2(1.0, 0.93), soft);
    // The doors stand a metre and a bit behind the railing.
    vec2 door = q + into.xy / into.z * 1.2 / size;
    door.x = fract(door.x);
    glass = recess * box(door, vec2(0.12, 0.02), vec2(0.88, 0.80), soft) * (1.0 - box(door, vec2(0.485, 0.0), vec2(0.515, 1.0), soft));
    float divide = 1.0 - box(q, vec2(0.025, -1.0), vec2(0.975, 2.0), soft);
    float rail = box(q, vec2(0.0, 0.31), vec2(1.0, 0.36), soft);
    wall = mix(wall, base * 0.42, recess);
    wall = mix(wall, min(base * 1.4, 0.92), max(rail, divide * recess));
    wall *= mix(1.0, 0.8, box(q, vec2(0.0, 0.0), vec2(1.0, 0.03), soft));
  } else if (style < 0.80) {
    // Bands of windows around the building.
    float bars = 1.0 - box(vec2(fract(cell.x * 2.0), 0.5), vec2(0.03, 0.0), vec2(0.97, 1.0), vec2(soft.x * 2.0, 0.01));
    float band = box(q, vec2(-1.0, 0.33), vec2(2.0, 0.86), soft);
    glass = band * (1.0 - bars) * smoothstep(0.86 + soft.y, 0.86 - soft.y, deep.y);
    wall = mix(wall, min(base * 1.3, 0.9), box(q, vec2(-1.0, 0.27), vec2(2.0, 0.33), soft));
    wall = mix(wall, vec3(0.12), band * bars);
  } else {
    // A glass front in a metal grid.
    float grid = box(q, vec2(0.02, 0.016), vec2(0.98, 0.984), soft);
    float panel = box(q, vec2(-1.0, 0.0), vec2(2.0, 0.22), soft);
    glass = grid * (1.0 - panel * 0.75);
    pane = mix(pane, base * 0.6, 0.45);
    wall = mix(vec3(0.42, 0.45, 0.48), base * 0.8, panel);
  }
  if (temple) return wall;
  if (timber) wall = mix(wall, vec3(0.15, 0.17, 0.20), step(u_timber_to - 0.45, street));
  else {
    pane *= 0.75 + 0.25 * smoothstep(0.80, 0.70, q.y);
    wall = mix(mix(base, pane, 0.38), mix(wall, pane, glass), seenAs);
    gloss = mix(0.35, glass, seenAs);
  }

  // Street level: shop windows with a sign above them.
  float shops = (old ? 0.45 : 0.8) * u_shops;
  if (street > -1.5 && street < 3.95 && hash(id + 19.0) < shops) {
    float kind = hash(shop * 3.7 + id);
    float seed = shop * 1.3 + id;
    vec2 w = vec2(fract(s.x / wide), street);
    vec2 edge = vec2(fwidth(s.x) / wide, fwidth(h)) * 0.75 + 0.001;
    float close = 1.0 - smoothstep(0.02, 0.07, edge.x);
    vec3 frame = old ? vec3(0.10, 0.055, 0.03) : hash(seed + 4.0) < 0.5 ? vec3(0.14, 0.14, 0.15) : hash(seed + 4.0) < 0.75 ? vec3(0.60, 0.60, 0.58) : vec3(0.27, 0.13, 0.07);
    vec3 front = old ? mix(base * 0.7, frame, 0.6) : mix(base * 0.6, vec3(0.16), 0.3);
    float base_ = old ? 0.5 : 0.18;
    float opening = box(w, vec2(0.05, base_), vec2(0.95, 2.75), edge);
    // Two panes and a sliding door in the middle.
    float bars = 1.0 - box(vec2(fract(w.x * 4.0), 0.5), vec2(0.022, 0.0), vec2(0.978, 1.0), vec2(edge.x * 4.0, 0.01));
    bars = max(bars, box(w, vec2(0.0, 2.18), vec2(1.0, 2.26), edge));
    vec3 inside = room(vec2(w.x * wide, max(street, 0.05)), vec2(wide, 2.75), into, seed);
    inside = mix(vec3(0.58, 0.44, 0.30), inside, close);
    if (old) {
      // Sliding lattice doors with paper behind them.
      float q_ = fract(s.x * 7.0), eb = fwidth(s.x * 7.0);
      float lattice = smoothstep(0.30 - eb, 0.30 + eb, abs(q_ - 0.5));
      inside = kind < 0.55 ? mix(frame, vec3(0.80, 0.66, 0.44), mix(1.0 - lattice, 0.55, smoothstep(0.3, 1.0, eb))) : inside;
    }
    front = mix(front, mix(inside, frame, bars * mix(0.5, 1.0, close)), opening);
    gloss = opening * (old ? 0.1 : 0.7);
    // Curtains over the door of places to eat.
    float cloth = kind < 0.34 ? box(w, vec2(0.27, 1.75), vec2(0.73, 2.45), edge) : 0.0;
    if (cloth > 0.0) {
      vec3 dye = kind < 0.12 ? vec3(0.05, 0.10, 0.26) : kind < 0.24 ? vec3(0.55, 0.05, 0.03) : vec3(0.74, 0.68, 0.55);
      float slit = box(vec2(fract((w.x - 0.27) / 0.115), 0.5), vec2(0.03, 0.0), vec2(0.97, 1.0), vec2(edge.x / 0.115, 0.01));
      float ring = length((vec2(fract((w.x - 0.27) / 0.115) - 0.5, 0.0)) * vec2(0.53, 0.0) + vec2(0.0, street - 2.08));
      dye = mix(dye, kind < 0.24 ? vec3(0.85, 0.80, 0.70) : vec3(0.15, 0.10, 0.08), 1.0 - smoothstep(0.13, 0.15, ring));
      front = mix(front, dye * (0.86 + 0.14 * sin(s.x * 16.0)), cloth * slit);
      gloss *= 1.0 - cloth;
    }
    float sign = box(w, vec2(0.03, 2.95), vec2(0.97, 3.88), edge);
    vec2 on = clamp(vec2((w.x - 0.03) / 0.94, (street - 2.95) / 0.93), 0.012, 0.988);
    float pick = old ? 24.0 + floor(hash(seed + 9.0) * 7.99) : floor(hash(seed + 9.0) * 23.99);
    vec2 sheet = vec2((mod(pick, 4.0) + on.x) * 0.25, 1.0 - (floor(pick / 4.0) + 1.0 - on.y) * 0.0625);
    vec2 scale = vec2(0.25 / 0.94 / wide, 0.0625 / 0.93);
    vec3 board = pow(textureGrad(u_signs, sheet, vec2(dFdx(s.x), dFdx(h)) * scale, vec2(dFdy(s.x), dFdy(h)) * scale).rgb, vec3(2.2));
    // Lit from inside, as most of them are.
    front = mix(front, board * (old ? 0.95 : 1.12), sign);
    front *= 1.0 - 0.45 * box(w, vec2(0.0, 2.75), vec2(1.0, 2.95), edge);
    // Striped awnings on some.
    if (!old && hash(shop + id * 1.7) > 0.72) {
      float awning = box(w, vec2(0.02, 2.35), vec2(0.98, 2.95), edge);
      vec3 stripe = mix(vec3(0.86, 0.84, 0.78), kind < 0.5 ? vec3(0.62, 0.07, 0.05) : vec3(0.05, 0.28, 0.20), step(0.5, fract(w.x * 7.0)));
      front = mix(front, stripe * (0.7 + 0.5 * (street - 2.35)), awning);
      gloss *= 1.0 - awning;
    }
    return front * mix(0.6, 1.0, smoothstep(0.0, 0.25, street));
  }
  // Tall signs at the edge of some bays, over the shops.
  if (!old && street > 4.4 && street < 9.6 && hash(id + 23.0) < 0.55 * u_shops) {
    float apart = wide * 2.0;
    vec2 w = vec2(fract(s.x / apart) * apart, street);
    float number = hash(floor(s.x / apart) + id * 2.3);
    float board = box(w, vec2(0.05, 4.5), vec2(1.35, 9.5), vec2(fwidth(s.x), fwidth(h)) * 0.75 + 0.001);
    if (number < 0.6 && board > 0.0) {
      vec2 on = clamp(vec2((w.x - 0.05) / 1.3, (street - 4.5) / 5.0), 0.015, 0.985);
      vec2 scale = vec2(0.0625 / 1.3, 0.05);
      float pick = floor(number / 0.6 * 23.99);
      vec2 sheet = vec2((mod(pick, 16.0) + on.x) * 0.0625, 0.5 - (floor(pick / 16.0) + 1.0 - on.y) * 0.25);
      wall = mix(wall, pow(textureGrad(u_signs, sheet, vec2(dFdx(s.x), dFdx(h)) * scale, vec2(dFdy(s.x), dFdy(h)) * scale).rgb, vec3(2.2)) * 1.1, board);
      gloss *= 1.0 - board;
    }
  }
  // Rain leaves darker streaks below the roof and the sills.
  wall *= 0.93 + 0.09 * noise(vec3(s.x * 0.9, s.y * 0.12, id));
  // A darker plinth where the wall meets the street.
  return wall * mix(0.72, 1.0, smoothstep(0.35, 0.37, street));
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
}

/** Everything in the city stands in the same light; only the surface differs. */
const source = ({ helpers, color, smooth = false }: Surface) => /* glsl */ `
#ifdef HAS_BASE_COLOR_TEXTURE
#define HAS_PHOTO 1
#else
#define HAS_PHOTO 0
#endif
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
${helpers}
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 upEC = normalize((czm_view * vec4(normalize(czm_viewerPositionWC), 0.0)).xyz);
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
  float h = dot(fsInput.attributes.positionEC, upEC) + u_eye;
  float gloss = 0.0;
  vec3 real = material.diffuse;
  vec3 color = ${color};

  float facing = dot(nEC, upEC);
  float sun = max(dot(nEC, czm_lightDirectionEC), 0.0);
  vec3 fromSky = mix(vec3(0.40, 0.38, 0.35), vec3(0.60, 0.67, 0.78), 0.5 + 0.5 * facing);
  vec3 light = color * (fromSky + vec3(1.42, 1.28, 1.05) * sun);
  vec3 shade = color * fromSky;
  if (gloss > 0.01) {
    float fresnel = 0.06 + 0.8 * pow(1.0 - max(dot(nEC, toEye), 0.0), 4.0);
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
let style: CityStyle = { shops: 1, timberTo: 0 };
let signs: string | undefined;

/** Heights of the ground around the player, for shops that stand on it. */
export const GROUND = { cells: 160, step: 4 };
const flat = () => groundPicture(new Float32Array(GROUND.cells ** 2), 0, 0);
function groundPicture(heights: Float32Array, east: number, north: number): TextureUniform {
  const { cells } = GROUND;
  const typedArray = new Uint8Array(cells * (cells + 1) * 4).fill(255);
  const put = (i: number, value: number) => {
    const n = Math.max(0, Math.min(65_535, Math.round(value)));
    typedArray[i * 4] = n >> 8;
    typedArray[i * 4 + 1] = n & 255;
  };
  heights.forEach((h, i) => put(i, ((h + 200) / 400) * 65_535));
  put(cells * cells, east + 32_768);
  put(cells * cells + 1, north + 32_768);
  const nearest = { minificationFilter: TextureMinificationFilter.NEAREST, magnificationFilter: TextureMagnificationFilter.NEAREST };
  return new TextureUniform({ typedArray, width: cells, height: cells + 1, repeat: false, ...nearest });
}
let ground: TextureUniform | undefined;
const compass = { east: new Cartesian3(), north: new Cartesian3(), player: new Cartesian3() };
const buildings = () => (["base", "bldg"] as const).map((kind) => cache.get(kind)).filter((s): s is CustomShader => !!s && !s.isDestroyed());

/**
 * Takes heights over the spot of arrival, row by row from the south-west corner, which
 * lies `east` and `north` whole metres from that spot.
 */
export function setGround(heights: Float32Array, east: number, north: number): void {
  ground = groundPicture(heights, east, north);
  for (const shader of buildings()) shader.setUniform("u_ground", ground);
}

/** Tells the shaders which way is east and north from the camera, and where the player is. */
export function setCompass(view: Matrix4, east: Cartesian3, north: Cartesian3, moved: Cartesian3): void {
  Matrix4.multiplyByPointAsVector(view, east, compass.east);
  Matrix4.multiplyByPointAsVector(view, north, compass.north);
  compass.player.x = Cartesian3.dot(moved, east);
  compass.player.y = Cartesian3.dot(moved, north);
  for (const shader of buildings()) {
    shader.setUniform("u_east", compass.east);
    shader.setUniform("u_north", compass.north);
    shader.setUniform("u_player", compass.player);
  }
}
const precinct = { at: new Cartesian3(), radius: 0, seen: new Cartesian4() };

const sheet = (url: string) => ({
  type: UniformType.SAMPLER_2D,
  value: new TextureUniform({ url, repeat: false, minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, maximumAnisotropy: 8 }),
});

/** A surface for models of our own. `sheets` are pictures by the name they have in the GLSL. */
export function paintedShader(helpers: string, color: string, sheets: Record<string, string>): CustomShader {
  return new CustomShader({
    lightingModel: LightingModel.UNLIT,
    uniforms: {
      u_eye: { type: UniformType.FLOAT, value: 0 },
      ...Object.fromEntries(Object.entries(sheets).map(([name, url]) => [name, sheet(url)])),
    },
    fragmentShaderText: source({ helpers, color, smooth: true }),
  });
}

export function shaderFor(kind: TilesetKind): CustomShader {
  let shader = cache.get(kind);
  if (!shader || shader.isDestroyed()) {
    const building = isBuilding(kind);
    signs ??= paintSigns();
    shader = new CustomShader({
      lightingModel: LightingModel.UNLIT,
      uniforms: {
        u_eye: { type: UniformType.FLOAT, value: 0 },
        u_shops: { type: UniformType.FLOAT, value: style.shops },
        ...(building && {
          u_timber_to: { type: UniformType.FLOAT, value: style.timberTo },
          u_precinct: { type: UniformType.VEC4, value: Cartesian4.clone(precinct.seen) },
          u_signs: sheet(signs),
          u_ground: { type: UniformType.SAMPLER_2D, value: (ground ??= flat()) },
          u_east: { type: UniformType.VEC3, value: Cartesian3.clone(compass.east) },
          u_north: { type: UniformType.VEC3, value: Cartesian3.clone(compass.north) },
          u_player: { type: UniformType.VEC3, value: Cartesian3.clone(compass.player) },
        }),
      },
      fragmentShaderText: source(
        building
          ? { helpers: FACADE, color: "facade(fsInput, up, n, h, gloss)" }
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

/** Buildings around this point belong to a temple. A radius of 0 is for everywhere else. */
export function setPrecinct(at: Cartesian3, radius: number): void {
  Cartesian3.clone(at, precinct.at);
  precinct.radius = radius;
}

/** Tells the shaders, which work from the camera, where the temple is now. */
export function lookFrom(view: Matrix4): void {
  const { at, radius, seen } = precinct;
  if (radius === 0 && seen.w === 0) return;
  const { x, y, z } = Matrix4.multiplyByPoint(view, at, new Cartesian3());
  Cartesian4.fromElements(x, y, z, radius, seen);
  for (const shader of buildings()) shader.setUniform("u_precinct", seen);
}

/** Height of the camera above the street where the player arrived, in metres. */
export function setEyeHeight(metres: number): void {
  for (const shader of cache.values()) if (!shader.isDestroyed()) shader.setUniform("u_eye", metres);
}

/**
 * The files list what they hold (positions, texture coordinates and so on) in random
 * order. Cesium then takes the same shader for a new one, and compiles it up to 24
 * times: half a minute on a first visit, and a hitch at every new street.
 */
export function shareShaders(): void {
  const process = GeometryPipelineStage.process;
  GeometryPipelineStage.process = (resources, primitive, frameState) => {
    primitive.attributes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    process.call(GeometryPipelineStage, resources, primitive, frameState);
  };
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
    const shaded = isTerrain ? "vec3(0.56, 0.60, 0.70)" : known ? "skyShare * vec3(0.97, 1.0, 1.05)" : "vec3(0.6)";
    const last = result.sources.length - 1;
    result.sources[last] = result.sources[last].replace(
      "out_FragColor.rgb *= visibility;",
      `out_FragColor.rgb *= mix(${shaded}, vec3(1.0), visibility);`,
    );
    return result;
  };
}
