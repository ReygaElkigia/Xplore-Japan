import { ALL_NIGHT, BAY, BEFORE, CORNER, DEEPER, DICE, GROUND, HAS_SHOPS, inSteps, OLD, OLD_FORM, ROOM, SHOP_FORM, SHOP_OF, STEP, STRIP, Throw, USE } from "./bays";
import { BARS, CANOPY } from "./canopy-look";
import { FRONT_PIECES } from "./fronts";
import { TEMPLE } from "./map-data";
import { SHEET } from "./street-sheet";
import { AWAY, EAST } from "./wall-fit";

/** For each of the wide signs in signs.ts: the room behind it. */
const INSIDE = [3, 3, 4, 1, 3, 11, 4, 3, 3, 3, 7, 11, 5, 1, 0, 2, 6, 6, 9, 7, 3, 3, 2, 10, 8, 8, 8, 8, 8, 8, 8, 8];
/** A number as shaders want it. */
const real = (n: number) => n.toFixed(4);
/** So many pixels as a share of the height of the sheet. */
const part = (pixels: number) => (pixels / SHEET.height).toFixed(7);
/**
 * GLSL that finds `pick` in such a list. The numbers are packed into four whole ones, eight each: to
 * read from a list of constants takes some graphics chips longer than all the rest of a building.
 */
const bySign = (list: number[]) => {
  const words = [0, 8, 16, 24].map((from) => `${list.slice(from, from + 8).reduce((sum, n, k) => sum + n * 16 ** k, 0)}u`);
  return `int(((pick < 8 ? ${words[0]} : pick < 16 ? ${words[1]} : pick < 24 ? ${words[2]} : ${words[3]}) >> uint(4 * (pick & 7))) & 15u)`;
};

/**
 * Buildings painted like those in a game. The shape is real, and so is the colour of the walls
 * where the data has photos. Cladding, windows, shops and signs are made up, in the ways Japanese
 * buildings have them: the photos were taken from aircraft and are a blur from the pavement.
 *
 * All sizes are in metres. Patterns smaller than a pixel turn into their average, so nothing flickers.
 *
 * Shops, signs and windows are laid out from one end of a wall to the other and from the street to the
 * roof, so that none is cut off. How large each wall is comes from wall-fit.ts, and the rules are those of bays.ts.
 *
 * Graphics chips take long to prepare a program like this one. So whatever needs many steps stands
 * here once, and the choice between houses, flats, offices and shops only sets its numbers.
 */
const [cos, sin] = [Math.cos, Math.sin].map((of) => of((TEMPLE.turn * Math.PI) / 180).toFixed(5));

export const FACADE = /* glsl */ `
${FRONT_PIECES}
${DICE}
// How the wall leans here, along it and up: joints and ribs that catch the light.
vec2 relief = vec2(0.0);
vec3 along = vec3(0.0);

// One where p lies between low and high, with edges as sharp as the screen allows.
float box(vec2 p, vec2 low, vec2 high, vec2 soft) {
  vec2 e = smoothstep(low - soft, low + soft, p) * (1.0 - smoothstep(high - soft, high + soft, p));
  return e.x * e.y;
}
// 1 where a pattern of this size shows, 0 where it would only flicker. foot is the size of a pixel.
float shows(float size, float foot) { return 1.0 - smoothstep(0.22, 0.75, foot / size); }
vec3 linear(vec3 seen) { return pow(seen, vec3(2.2)); }
${BARS}
${CANOPY}

vec3 palette(float pick) {
  if (u_timber_to > 0.0) return pick < 0.40 ? vec3(0.64, 0.56, 0.42) : pick < 0.62 ? vec3(0.50, 0.40, 0.27) : pick < 0.82 ? vec3(0.70, 0.68, 0.62) : vec3(0.58, 0.44, 0.30);
  return pick < 0.17 ? vec3(0.60, 0.555, 0.47) : pick < 0.34 ? vec3(0.62, 0.62, 0.60) : pick < 0.44 ? vec3(0.34, 0.185, 0.125)
       : pick < 0.60 ? vec3(0.72, 0.715, 0.69) : pick < 0.68 ? vec3(0.27, 0.285, 0.30) : pick < 0.79 ? vec3(0.50, 0.425, 0.335)
       : pick < 0.90 ? vec3(0.42, 0.43, 0.42) : pick < 0.95 ? vec3(0.155, 0.158, 0.165) : vec3(0.52, 0.40, 0.33);
}

// right and down tell how p moves from one pixel to the next. over is how high above the street this is.
vec3 roof(vec3 real, vec3 p, vec3 right, vec3 down_, vec3 up, vec3 n, bool level, float over, float id) {
  // Flat: waterproof sheets in panels, with puddle marks. Pitched: rows of glazed tiles.
  // Old houses all have tiles, also those that are only a block in the data.
  bool old = u_timber_to > 0.0, sheets = level && !(old && over < u_timber_to + 4.0);
  vec3 b = level ? normalize(cross(up, abs(up.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0))) : normalize(up - n * dot(up, n));
  vec3 a = cross(n, b);
  vec2 size = sheets ? vec2(2.4) : vec2(0.30, 0.27);
  vec2 q = vec2(dot(p, a), dot(p, b)) / size;
  vec2 blur = (abs(vec2(dot(right, a), dot(right, b))) + abs(vec2(dot(down_, a), dot(down_, b)))) / size;
  vec2 f = fract(q), at = floor(q);
  float one = hash(at.x * 1.7 + at.y * 43.0), cloud = noise(p * (sheets ? 0.5 : 0.7));
  if (sheets) return mix(vec3(0.36, 0.38, 0.37), real, 0.35) * mix(0.8, 1.0, box(f, vec2(0.02), vec2(0.98), blur + 0.002)) * (0.84 + 0.12 * one + 0.22 * cloud);
  float seen = 1.0 - smoothstep(0.25, 0.8, max(blur.x, blur.y));
  // The S-shape of the tiles: a wide hollow and a round ridge.
  float ridge = smoothstep(0.62, 0.80, f.x) * smoothstep(1.0, 0.86, f.x);
  float tile = (0.55 + 0.45 * smoothstep(0.0, 0.16, f.y)) * (0.72 + 0.62 * ridge + 0.10 * sin(f.x * 6.28)) * (0.86 + 0.28 * one);
  float pick = hash(id + 5.0);
  // Whole old towns are grey, with a brown roof here and there.
  if (old) return mix(pick < 0.93 ? vec3(0.105, 0.112, 0.124) * (0.80 + 0.75 * fract(pick * 13.0)) : vec3(0.165, 0.090, 0.060), real, 0.12) * mix(1.0, tile, seen) * (0.80 + 0.4 * cloud);
  vec3 clay = pick < 0.62 ? vec3(0.150, 0.165, 0.185) : pick < 0.76 ? vec3(0.27, 0.125, 0.075) : pick < 0.88 ? vec3(0.13, 0.20, 0.26) : vec3(0.21, 0.205, 0.19);
  return mix(clay, real, 0.22) * mix(1.0, tile, seen) * (0.80 + 0.4 * cloud);
}

// What the walls are clad with. Everything is rows of pieces with joints between them: small glazed
// tiles, bricks, plates of stone, concrete from its mould, plaster, siding, ribbed metal.
// s is metres along the wall and up, foot the size of a pixel there.
vec3 cladding(vec2 s, vec3 base, float id, float kind, vec2 px, float foot, out float shine) {
  vec2 size = kind < 0.30 ? vec2(0.100, 0.050) : kind < 0.38 ? vec2(0.232, 0.065) : kind < 0.50 ? vec2(0.60, 0.30) : kind < 0.60 ? vec2(1.80, 0.90) : kind < 0.76 ? vec2(7.2, 3.3) : kind < 0.90 ? vec2(0.42, 0.1517) : vec2(0.0909, 2.73);
  // Half a joint, how dark it is, how much the pieces differ, how round their edges are, and the grain.
  vec4 make = kind < 0.38 ? vec4(0.0040, 0.60, 0.26, 0.55) : kind < 0.50 ? vec4(0.0028, 0.62, 0.22, 0.55) : kind < 0.60 ? vec4(0.0035, 0.36, 0.20, 0.35) : kind < 0.76 ? vec4(0.0065, 0.34, 0.0, 0.30) : kind < 0.90 ? vec4(0.0045, 0.48, 0.30, 0.70) : vec4(0.0110, 0.30, 0.0, 1.0);
  float grain = kind < 0.38 ? 0.04 : kind < 0.60 ? 0.16 : kind < 0.76 ? 0.34 : kind < 0.90 ? 0.24 : 0.02;
  shine = kind < 0.38 ? 0.24 : kind < 0.50 ? 0.32 : kind < 0.90 ? 0.04 : 0.30;
  if (kind >= 0.50 && kind < 0.60) base = mix(vec3(0.35, 0.345, 0.325), base, 0.18);
  if (kind >= 0.90) base = mix(base, vec3(0.30, 0.31, 0.32), 0.45);

  vec2 q = s / size;
  float row = floor(q.y);
  q.x += kind >= 0.76 && kind < 0.90 ? hash(row + id) * 4.0 : kind > 0.16 && kind < 0.44 ? 0.5 * mod(row, 2.0) : 0.0;
  vec2 f = fract(q) * size;
  float one = hash(floor(q.x) * 3.1 + row * 17.3 + id), least = min(size.x, size.y);
  float seen = shows(least, foot), close = 1.0 - smoothstep(0.002, 0.007, foot);
  float fine = kind < 0.60 ? 60.0 : kind < 0.76 ? 85.0 : 24.0;
  vec2 sand = noise2(vec3(s * fine, id)) - 0.5;
  // From close by, one sees that each grain is made of smaller ones.
  if (foot < 0.0018) sand = mix(sand, 0.45 * sand + 0.70 * (noise2(vec3(s * fine * 3.7, id)) - 0.5), smoothstep(0.0018, 0.0008, foot));
  vec3 c = base * (0.88 + 0.22 * noise(vec3(s * vec2(0.45, 0.30), id))) * (1.0 + grain * sand.x * shows(0.02, foot));
  // A few pieces in each wall are clearly lighter or darker.
  c *= 1.0 + make.z * (one - 0.5 + (one > 0.93 ? 0.6 : 0.0) - (one < 0.06 ? 0.7 : 0.0)) * max(seen, 0.35 * shows(least * 4.0, foot));
  float body = box(f, vec2(make.x), size - make.x, px * 0.6 + 0.0006);
  float joints = make.y * mix(2.0 * make.x * (1.0 / size.x + 1.0 / size.y), (1.0 - body) * min(1.0, 3.0 * make.x / foot), seen);
  c *= 1.0 - joints;
  float edge = kind < 0.90 ? 0.006 : 0.014;
  relief += (smoothstep(make.x + edge, make.x, f) - smoothstep(size - make.x - edge, size - make.x, f)) * -make.w * close;
  relief += (sand * grain * 2.2 + (kind < 0.38 ? (vec2(hash(one * 91.0), hash(one * 57.0)) - 0.5) * 0.07 : vec2(0.0))) * close;
  if (kind >= 0.50 && kind < 0.60) {
    // The holes of the bolts that held the mould.
    vec2 cone = (fract(s / vec2(0.60, 0.45)) - 0.5) * vec2(0.60, 0.45);
    float d = length(cone);
    c *= 1.0 - 0.55 * smoothstep(0.017, 0.012, d) * shows(0.03, foot);
  }
  return c;
}

// A piece from the sheet of fronts, at runs from 0 to 1: its colour as on the screen, weakened by its openings.
vec4 piece(int which, vec2 at, vec2 right, vec2 down) {
  vec4 lies = placeOf(which);
  vec2 fine = lies.zw * czm_xFine;
  return textureGrad(czm_xFronts, lies.xy + clamp(at * lies.zw, PIECE_EDGE, lies.zw - PIECE_EDGE), right * fine, down * fine);
}

// What the city knows about a building, see uses.ts: what it is for or 0, metres from floor to floor or 0, whether
// it is a large one, whether it has shops, how high the walls of a castle end above the ellipsoid, and a number
// that is the same for all versions of it.
struct Told { int use; float storey; bool large; bool shops; float top; float id; };
const int TURRET = ${USE.turret}, TEMPLE_HALL = ${USE.temple};
Told toldOf(float id) {
#ifdef HAS_SELECTED_FEATURE_ID
  uvec3 told = uvec3(textureLod(model_batchTexture, computeSt(id), 0.0).rgb * 255.0 + 0.5);
  int use = int(told.r & 15u);
  // White is what nobody has described yet.
  if (use < 15) return Told(use, float(told.g) / 50.0, (told.r & 16u) > 0u, (told.r & 32u) > 0u, float(told.b), float((told.r >> 6) * 256u + told.b));
#endif
  // The houses that we built where the data lacks them.
  return Told(0, 0.0, false, ${HAS_SHOPS}, 0.0, id);
}

// A turret or gate of a castle: white plaster, windows with thick bars, and small holes to shoot from. The
// data often counts the stone wall that one stands on as a part of it. under is in metres from the top,
// and tall how high all of it is on this side.
vec3 turret(vec3 p, vec2 s, vec3 up, vec3 n, float under, float tall, float id, vec2 px, float foot) {
  float street = tall - under;
  if (tall > 8.5 ? under > 5.9 : street < 0.42) return castleWall(p, up, n);
  bool low = tall < 4.6;
  float bay = floor(s.x / 2.6), x = s.x - (bay + 0.5) * 2.6, pick = low ? 0.60 + 0.40 * hash(bay * 1.3 + id) : hash(bay * 1.3 + id);
  vec3 c = vec3(0.70, 0.695, 0.665) * (0.86 + 0.20 * noise(vec3(s * vec2(0.7, 0.3), id))), dark = vec3(0.055, 0.050, 0.046);
  // Where rain runs down, and where it splashes up from the ground.
  c *= 1.0 - 0.24 * smoothstep(0.24, 0.6, noise(vec3(s.x * 6.0, s.y * 0.22, id)) * noise(vec3(s.x * 1.1, 3.0, id + 5.0)));
  c *= mix(0.80, 1.0, smoothstep(0.42, 1.1, street));
  // Beams under the plaster.
  float beams = box(vec2(under), vec2(1.70), vec2(1.92), px.yy) + box(vec2(under), vec2(3.95), vec2(4.17), px.yy);
  c *= 1.0 + 0.07 * beams;
  c *= 1.0 - 0.34 * (box(vec2(under), vec2(1.92), vec2(1.99), px.yy) + box(vec2(under), vec2(4.17), vec2(4.24), px.yy)) * shows(0.07, foot);
  if (pick < 0.60) {
    vec2 w = vec2(x, under);
    float open = box(w, vec2(-0.62, 2.35), vec2(0.62, 3.50), px), frame = box(w, vec2(-0.74, 2.23), vec2(0.74, 3.62), px) - open;
    float bar = mix(0.52, smoothstep(0.20, 0.28, abs(fract((x + 0.62) / 0.248) - 0.5)), shows(0.24, foot));
    c = mix(c * (1.0 + 0.08 * frame), dark, open * (1.0 - bar));
    c *= 1.0 - 0.4 * box(w, vec2(-0.74, 3.62), vec2(0.74, 3.70), px) * shows(0.08, foot);
  } else {
    // In low walls at the height of someone who kneels behind them.
    vec2 q = vec2(x, low ? 1.25 - street : under - 3.1);
    float hole = pick < 0.73 ? length(q) - 0.11 : pick < 0.87 ? max(abs(q.x) * 0.87 - 0.5 * q.y, q.y) - 0.09 : max(abs(q.x) - 0.08, abs(q.y) - 0.19);
    c = mix(c, dark, smoothstep(px.x, -px.x, hole) * shows(0.22, foot));
  }
  // In the shade of the eaves.
  return c * mix(0.62, 1.0, smoothstep(-0.2, 0.9, under));
}
// Metres east and north, packed into one number.
vec2 beyond(int away) { return vec2(away & 255, away >> 8) * ${real(AWAY)} - ${real(128 * AWAY)}; }
const int OFFICE = 0, BANDS = 1, GLASS = 2, STORE = 3, PUBLIC = 4, SHED = 5, FLATS = 6, HOUSE = 7, HOTEL = 8;

// Rooms by the signs over them, see interiors.ts for both the numbers and the pictures, and the fronts that go with them.
int insideOf(int pick) { return ${bySign(INSIDE)}; }
int frontOf(int pick) { return ${bySign(SHOP_OF)}; }
// The wall at the back, or what stands in front of it. at runs from 0 to 1, right and up; px is the size of a pixel there.
vec4 interior(int which, vec2 at, vec2 px, float tall, float top) {
  at = clamp(at, vec2(0.003, 0.005), vec2(0.997, 0.995));
  vec2 uv = vec2((float(which % 3) + at.x) / 3.0, 1.0 - (float(which / 3) + top + (1.0 - at.y) * tall) * 0.25);
  px *= czm_xFine;
  return textureGrad(czm_xInside, uv, vec2(px.x / 3.0, 0.0), vec2(0.0, px.y * tall * 0.25));
}

// What one sees through a window: a room as its own lamps light it. w is the spot on the glass in
// metres, size the width and height of the room, d the way the eye looks. Without a picture it is
// an office or, with home at 1, a flat.
vec3 room(vec2 w, vec2 size, vec3 d, int which, float home, float seed, vec2 px) {
  float deep = 2.4 + 1.6 * hash(seed + 1.0) + (which < 0 ? 2.4 * (1.0 - home) : 0.0);
  d.xy += vec2(lessThan(abs(d.xy), vec2(1e-3))) * 2e-3;
  vec2 far_ = (step(vec2(0.0), d.xy) * size - w) / d.xy;
  float toBack = deep / d.z, t = min(toBack, min(far_.x, far_.y));
  vec3 at = vec3(w, 0.0) + d * t;
  bool dusky = which == 3 || which == 4 || which == 8;
  // The grain of the picture grows with the way the eye goes.
  vec2 grain = px * (1.0 + t * 0.35);
  // The wall at the back, or one at the side.
  vec2 spot = (t == toBack ? at.xy : vec2(0.4 * hash(seed) * size.x + at.z, at.y)) / size;
  float part = floor(at.x / 0.9), shelf = step(0.45, hash(part * 3.1 + seed * 13.0)) * step(at.y, 1.1 + 0.9 * hash(part + seed));
  vec3 color = mix(mix(vec3(0.50, 0.53, 0.55), vec3(0.58, 0.54, 0.47), home), vec3(0.20, 0.15, 0.12) + 0.16 * hash(part + 3.0), shelf);
  if (which >= 0) color = linear(interior(which, spot, grain / size, 0.625, 0.0).rgb) * (t == toBack ? 1.0 : 0.8);
  if (t == far_.y) {
    bool over = d.y > 0.0;
    vec2 cell = over ? (home > 0.5 ? vec2(3.6, 3.4) : vec2(1.5, 1.25)) : dusky || home > 0.5 ? vec2(1.8, 0.14) : vec2(0.45);
    vec2 q = at.xz / cell, f = abs(fract(q) - 0.5) * cell;
    if (over) {
      // Long tubes, spotlights, or one round lamp.
      float r = home > 0.5 ? 0.24 : dusky ? 0.065 : 0.012;
      float lamp = smoothstep(r + 0.03, r - 0.005, length(max(f - (home > 0.5 || dusky ? vec2(0.0) : vec2(0.50, 0.11)), 0.0)));
      color = mix(dusky ? vec3(0.16, 0.11, 0.075) : vec3(0.66), vec3(2.8), lamp);
    } else color = (dusky || home > 0.5 ? vec3(0.21, 0.13, 0.075) : vec3(0.44, 0.43, 0.41)) * (0.9 + 0.2 * hash(floor(q.x) + 7.0 * floor(q.y)));
  }
  // Tables, racks and guests stand in front of that wall.
  float mid = deep * 0.36 / d.z;
  vec2 m = w + d.xy * mid;
  if (which >= 0 && mid < t && m.x > 0.0 && m.x < size.x && m.y > 0.0 && m.y < 1.76) {
    vec2 low = vec2(size.x, 1.77);
    vec4 stands = interior(which, m / low, px * (1.0 + mid * 0.35) / low, 0.375, 0.625);
    float is = smoothstep(0.35, 0.65, stands.a);
    color = mix(color, linear(stands.rgb / max(stands.a, 0.02)) * 0.92, is);
    at.z = mix(at.z, deep * 0.36, is);
  }
  vec3 bulb = home > 0.5 ? mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.94, 0.84), step(0.45, hash(seed * 91.0))) : dusky ? vec3(1.0, 0.80, 0.55) : vec3(1.0, 0.99, 0.95);
  return color * bulb * max(1.12 - 0.13 * at.z, 0.35);
}

// To the right on the grounds of the temple, and straight ahead there.
vec3 templeSide() { return czm_xEast * ${cos} - czm_xNorth * ${sin}; }
vec3 templeAhead() { return czm_xEast * ${sin} + czm_xNorth * ${cos}; }

// What a window mirrors: the houses across the street with the light that they are in, and the sky over them. out_ is
// the way out of the wall, and spot where the window is, seen from above.
vec3 opposite(vec3 bounce, vec3 out_, vec2 spot, float gloss) {
  vec3 q = vec3(dot(bounce, czm_xEast), dot(bounce, czm_xNorth), dot(bounce, czm_xUp));
  vec3 sky = skyLight(q.z + 0.05);
  if (gloss < 0.4) return sky;
  vec2 way = vec2(dot(out_, czm_xEast), dot(out_, czm_xNorth));
  float far = 15.0 / max(dot(q.xy, way), 0.12), high = max(overStreet, 0.0) + q.z * far;
  float s = dot(spot + q.xy * far, vec2(-way.y, way.x)) / 9.0, house = floor(s), pick = hash(house * 3.7 + floor(dot(spot, way) / 7.0) * 13.0);
  bool old = u_timber_to > 0.0;
  float top = old ? 6.0 + 3.0 * pick : 7.0 + 26.0 * pick * pick, blur = 0.02 * far;
  // Clouds, soft as in a pane that is not quite flat.
  sky += czm_xSun * 0.30 * smoothstep(mix(0.62, 0.30, czm_xCloud), 0.80, noise(vec3(q.xy / (max(q.z, 0.0) + 0.25) * 1.6, 5.0)));
  if (high > top + blur) return sky;
  // Rows of windows, and shops below.
  vec2 cell = vec2(fract(s) * 9.0 / 1.8, high / 3.2), f = abs(fract(cell) - 0.5);
  float pane = smoothstep(0.36, 0.28, f.x) * smoothstep(0.34, 0.26, f.y) * step(3.2, high);
  float lit = step(hash(floor(cell.x) * 7.0 + floor(cell.y) * 31.0 + house), high < 3.4 ? czm_xShops : 0.4 * czm_xOffices);
  vec3 wall = palette(fract(pick * 7.3)) * mix(1.0, 0.22, pane) * (high < 3.2 ? 0.45 : 1.0);
  // They look at us, so the sun reaches them when this side is in the shade.
  vec3 light = mix(czm_xBounce, czm_xSky, 0.5) + czm_xSun * max(dot(-out_, czm_lightDirectionEC), 0.0) * smoothstep(2.0, 9.0, high) * 0.9;
  vec3 seen = wall * light + vec3(0.95, 0.78, 0.52) * lit * (high < 3.2 ? 0.8 : pane * 0.6) * czm_xNight;
  return mix(seen, sky, smoothstep(top - blur, top + blur, high));
}

// Gives cloth another colour, and leaves alone what is grey or brown.
vec3 dyed(vec3 c, float pick) {
  float full = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  vec3 other = pick < 0.28 ? c : pick < 0.52 ? c.gbr : pick < 0.76 ? c.brg : vec3(dot(c, vec3(0.45)));
  return mix(c, mix(other, vec3(dot(c, vec3(0.38))), 0.35), smoothstep(0.13, 0.24, full));
}

vec3 facade(FragmentInput fsInput, vec3 up, vec3 n, float h, inout float gloss) {
  vec3 p = fsInput.attributes.positionMC;
  Told told = toldOf(float(fsInput.featureIds.featureId_0));
  float id = told.id;
  // Temple buildings: red timber, white plaster and green windows.
  bool temple = u_precinct.w > 0.0 && told.use == TEMPLE_HALL;
  if (temple) {
    // Measured from the middle of the temple, so that small errors stay small.
    p = fsInput.attributes.positionEC - u_precinct.xyz;
    n = normalize(cross(dFdx(p), dFdy(p)));
    up = normalize(mat3(czm_modelView) * up);
    // In the files, these walls do not quite point where they face. Steps of 15 degrees do.
    if (abs(dot(n, up)) < 0.5) {
      float a = floor(atan(dot(n, templeAhead()), dot(n, templeSide())) * 3.8197 + 0.5) / 3.8197;
      n = templeSide() * cos(a) + templeAhead() * sin(a);
    }
    told = Told(0, 0.0, false, false, 0.0, 0.0);
    id = 0.0;
  }
  float flatness = abs(dot(n, up));
  vec3 across = flatness > 0.99 ? vec3(1, 0, 0) : normalize(cross(up, n));
  along = temple ? across * mat3(czm_modelView) : across;
  vec2 s = vec2(dot(p, across), h);
  // How things move from one pixel to the next. Asked here once: inside a branch that costs a fortune.
  vec2 dx = dFdx(s), dy = dFdy(s);
  vec3 right = dFdx(p), down = dFdy(p);

  // The wall that this spot is on, see wall-fit.ts: how far it is from the left end, how long the wall is, and from
  // where to where one sees it, all in steps. Marks say whether a shop fits in there, and whether other houses cover the
  // rest. The first number also tells whether the wall runs from east to west.
  vec4 fit = fsInput.attributes.fit_a, lies = fsInput.attributes.fit_b * ${STEP};
  ivec3 ends = ivec3(fit.yzw + 0.5), marks = ends >> 15;
  ends &= 32767;
  // The shops that go on around its corners, how far it is beyond those, and whether it goes on above its top.
  vec4 joined = fsInput.attributes.fit_c;
  float second = floor(joined.y * 0.5 + 0.2);
  // The feet of walls were moved down, see DEEPER in bays.ts.
  float deeper = (joined.y - 2.0 * second) * ${DEEPER}.0;
  lies.y += deeper;
  ivec4 turns = ivec4(vec4(joined.x, second, joined.zw) + 0.5);
  bool slants = turns.x > 32767;
  turns.x &= 32767;
  // What is no wall at all may be a part of an open roof.
  vec2 laid = fwidth(lies.xy);
  if (ends.x == 0 && turns.x > 0) return canopy(turns.x, lies.xy, lies.z, laid, p, id, gloss);
  lies.x += deeper;
  bool fitted = ends.x > 0 && !temple;
  bool eastern = fit.x > ${EAST - 1500}.0;
  vec3 gone = vec3(eastern ? fit.x - ${EAST}.0 : fit.x, dFdx(fit.x), dFdy(fit.x)) * ${STEP};
  float long_ = float(ends.x) * ${STEP};
  if (fitted) {
    // Some walls are turned inside out in the data.
    if (gone.y * dx.x + gone.z * dy.x < 0.0) {
      gone = vec3(long_, 0.0, 0.0) - gone;
      ends.yz = ends.x - ends.zy;
      marks.yz = marks.zy;
      turns = turns.yxwz;
    }
    s.x = gone.x;
    dx.x = gone.y;
    dy.x = gone.z;
  }
  vec2 px = (abs(dx) + abs(dy)) * 0.75 + 0.0006;
  float foot = max(px.x, px.y);

  vec3 base = palette(hash(id + 7.0)), real = base;
#ifdef HAS_BASE_COLOR_TEXTURE
  // One colour from the photo for each stretch of wall: real colours, crisp edges.
  vec2 uv = TEXCOORD_BASE_COLOR;
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  float det = dx.x * dy.y - dx.y * dy.x;
  vec2 block = vec2(fitted ? long_ / max(1.0, floor(long_ / 13.0 + 0.5)) : 13.0, 9.9), to = (floor(s / block) + 0.5) * block - s;
  vec2 shift = abs(det) < 1e-9 || flatness > 0.6 ? vec2(0.0) : (ux * (to.x * dy.y - to.y * dy.x) + uy * (to.y * dx.x - to.x * dx.y)) / det;
  shift = length(shift) > 0.10 ? vec2(0.0) : shift;
  vec3 photo = linear(textureLod(u_baseColorTexture, uv + shift, 2.0).rgb);
  // Seen from the air, everything has a veil of blue.
  photo = max(photo * vec3(1.12, 1.0, 0.80) - vec3(0.004, 0.007, 0.012), 0.002);
  float lum = max(dot(photo, vec3(0.2126, 0.7152, 0.0722)), 0.004);
  // Shadows and haze of the day of the photo go, the tint stays.
  real = clamp(mix(vec3(1.0), photo / lum, 0.95), 0.45, 1.7) * clamp(pow(lum, 0.6) * 0.95, 0.17, 0.70);
  base = mix(base, real, 0.42);
#endif
  if (flatness > 0.5) {
    bool level = flatness > 0.97 && !temple;
    gloss = level ? 0.0 : 0.14;
    float over = level ? h - groundAt(spotOf(fsInput.attributes.positionEC)) : 0.0;
    return roof(temple ? vec3(0.17, 0.19, 0.23) : real, p, right, down, up, n, level, over, id);
  }

  // The large buildings around a castle are new.
  bool old = u_timber_to > 0.0 && !(u_shops == 0.0 && told.large);
  // The stretch of wall from one corner or neighbour to the next, and the bays in it.
  bool before = fitted && s.x < float(ends.y) * ${STEP}, after = fitted && s.x > float(ends.z) * ${STEP}, covered = before && marks.y > 0 || after && marks.z > 0;
  bool shops = told.shops && !old && !temple, shop = shops && marks.x > 0 && !before && !after;
  int each_ = old ? ${inSteps(BAY.old)} : shop ? ${inSteps(BAY.shop)} : ${inSteps(BAY.plain)};
  ivec2 reach = before ? ivec2(0, ends.y) : after ? ends.zx : ends.yz;
  int bays = max(1, (reach.y - reach.x + each_ / 2) / each_);
  vec2 stretch = vec2(reach) * ${STEP};
  if (!fitted) stretch = (floor(s.x / ${BAY.plain}) + vec2(0.0, 1.0)) * ${BAY.plain};
  float wide = max((stretch.y - stretch.x) / float(bays), 0.05), part = clamp(floor((s.x - stretch.x) / wide), 0.0, float(bays - 1)), left = stretch.x + part * wide;
  // The house, the wall and the bay in whole numbers, for the dice. A shop at a corner goes on around it.
  int corner = before || after || !(shop || old) ? 0 : part < 0.5 && turns.x > 0 ? turns.x : part > float(bays) - 1.5 ? turns.y : 0;
  uint house = uint(id + 0.5), place = (uint(ends.x + 25) / 50u * 2u + (eastern ? 1u : 0u)) * 256u, bay = corner > 0 ? ${CORNER}u + uint(corner) : place + uint(part);
  // Height over the street: at the front of the building, which all its floors go by, at this bay, and right here. Each
  // bay keeps one level, so on a hill the shops step down like real ones.
  vec2 spot_ = spotOf(fsInput.attributes.positionEC);
  float over = h - groundAt(spot_ + (fitted ? lies.zw : vec2(0.0))), street = over, here = over, falls = 0.0;
  if (h > -30.0 && h < 45.0) {
    mat3 toEye_ = temple ? mat3(1.0) : mat3(czm_modelView);
    vec3 way = toEye_ * across, off = toEye_ * n;
    vec2 along_ = vec2(dot(way, czm_xEast), dot(way, czm_xNorth)) * wide, aside = along_ * ${real(BEFORE.aside)};
    vec2 start = spotOf(fsInput.attributes.positionEC + way * (left - s.x)), middle = start + 0.5 * along_ + vec2(dot(off, czm_xEast), dot(off, czm_xNorth)) * ${real(BEFORE.out)};
    vec3 levels = vec3(groundAt(middle - aside), groundAt(middle), groundAt(middle + aside));
    float level = max(levels.x, max(levels.y, levels.z)), x = (s.x - left - 0.5 * wide) / (${real(BEFORE.aside)} * wide);
    // At a corner, the shop has the same floor on both walls.
    vec2 around = along_ * (${real(BEFORE.out)} / wide);
    if (corner > 0 && part < 0.5 && turns.x > 0) level = max(level, max(groundAt(start - around), groundAt(start + beyond(turns.z))));
    if (corner > 0 && part > float(bays) - 1.5 && turns.y > 0) level = max(level, max(groundAt(start + along_ + around), groundAt(start + along_ + beyond(turns.w))));
    falls = level - min(levels.x, min(levels.y, levels.z));
    street = h - level;
    here = h - mix(levels.y, x < 0.0 ? levels.x : levels.z, abs(x));
  }
  // How far up this wall goes, and the building. There may be no room for a door.
  float top = fitted ? street + lies.y : 1e4, tall = fitted ? over + lies.x : 1e4;
  bool room_ = falls < ${real(ROOM.falls)} && top > ${real(ROOM.high)};
  overStreet = here;
  // The way the eye looks, along the wall and into it, for things that lie deeper than the wall.
  vec3 eye = normalize(temple ? fsInput.attributes.positionEC : transpose(mat3(czm_modelView)) * fsInput.attributes.positionEC);
  vec3 into = vec3(dot(eye, across), dot(eye, up), max(-dot(eye, n), 0.12));

  // ---- What is here: which piece of a front, how large it is, and where on it this spot lies.
  int front = -1, behind = -1, inside = -1;
  vec2 size = vec2(wide, 3.55), m = vec2(s.x - left, max(street, 0.0));
  // How many metres wide the piece was painted, and by how much it may be squeezed and stretched.
  vec3 form = vec3(3.6, 0.80, 1.20);
  // How deep the second piece lies, whether somebody lives here, whether the lamps are on.
  float deep = 0.05, home = 0.0, on = 0.0;
  // How much of the room shows by day, and how its paper lanterns and curtains shine at night.
  float byDay = 0.12, lanterns = 0.0, papered = 0.0, cloth = 0.0;
  // Colour and cladding of the wall, and how light its timber is.
  vec3 own = base;
  float which = float(place) * 0.0012, clad = hash(id + 61.0), seed = corner > 0 ? id + float(corner) * 1.7 : part * 1.9 + id + which, timber = 1.0;
  // Glass towers have a coat on their panes that throws back more light.
  float coated = 1.0;
  if (told.use == TURRET) {
    if (fitted) s.x *= 2.6 * max(1.0, floor(long_ / 2.6 + 0.5)) / long_;
    float under = told.top - u_arrival - h;
    return turret(p, s, up, n, under, under + street, id, px, foot);
  }
  if (old) told = Told(0, 0.0, false, false, 0.0, id);
  int use = told.use;
  float style = hash(id + 11.0) * (old ? 0.52 : 1.0), other = hash(id + 41.0);
  int is = style < 0.30 ? OFFICE : style < 0.52 ? FLATS : style < 0.70 ? BANDS : style < 0.80 ? GLASS : HOUSE;
  // Over shops there are offices and glass more often than flats.
  if (use == 0) is = shops && is == FLATS && other < 0.75 ? (other < 0.38 ? OFFICE : BANDS) : is;
  else is = use < 4 ? HOUSE : use < 6 ? FLATS : use == 8 ? HOTEL : use == 9 ? (style < 0.6 ? PUBLIC : BANDS) : use == 10 ? SHED : use == 7 && told.large ? STORE : style < 0.48 ? OFFICE : style < 0.80 ? BANDS : GLASS;
  if (is == STORE) own = base = mix(base, vec3(0.62, 0.60, 0.56), 0.55);
  if (is == SHED) own = base = mix(base, vec3(0.50, 0.53, 0.54), 0.50);
  float pick = floor(dice(house, bay, ${Throw.Shop}) * 25.0), opened = step(${ALL_NIGHT.map((sign) => `pick == ${sign}.0`).join(" || ")} ? 0.0 : dice(house, bay, ${Throw.Open}), czm_xShops);
  if (pick > 23.5) pick = 31.0;
  bool eaves = old && !temple && street >= u_timber_to - 0.30 && street < u_timber_to;
  // How high the front of a shop is, and the sign over it. Below a low roof there is less room for both.
  bool board = shop && room_ && top > 3.35;
  float squeezed = board ? min(1.0, (top - 0.06) / 3.95) : min(1.0, (top - 0.06) / 2.90), lintel = 2.90 * squeezed, shopTo = board ? 3.95 * squeezed : lintel;
  // Tall signs hang one over the other in a strip of their own, at the left end of some walls.
  bool upright = false;
  float number = 0.0;

  if (temple) {
    front = TEMPLE_BAY;
    size = vec2(2.61, 4.69);
    m = vec2(mod(s.x, size.x), street);
    // Above it plaster, with a beam now and then as on a gable.
    float above = mod(street - size.y, 1.7);
    if (street > size.y) m.y = size.y * (above > 1.53 ? 0.738 + (above - 1.53) / size.y : 0.63 + above * 0.05);
    own = vec3(0.80, 0.76, 0.68);
    clad = 0.70;
  } else if (eaves) {
    own = vec3(0.13, 0.145, 0.165);
  } else if (old && street < u_timber_to) {
    // Old towns are timber up to the second floor, which is often a low one. What stands above is newer.
    float kind = dice(house, bay, ${Throw.Old}), lower = min(3.55, top - 0.04), rest = min(top - 0.04, u_timber_to - 0.30) - 3.55;
    float each = rest / max(1.0, ceil(rest / 3.2)), storey = max(-1.0, floor((street - 3.55) / max(each, 0.1)));
    clad = 0.70;
    timber = 0.75 + 0.6 * hash(id + 3.0);
    home = 1.0;
    papered = 1.0 + step(0.35, hash(seed + 5.0));
    on = smoothstep(0.0, 0.03, czm_xHomes + 0.12 - hash(seed * 5.9 + storey));
    form = vec3(${OLD_FORM.map(real).join()});
    if (street < 3.55) {
      size.y = lower;
      front = u_shops > 0.0 && kind < ${OLD.tavern} ? CURTAIN_DOOR : kind < ${OLD.lattice} ? CURTAIN_DOOR + 1 : kind < ${OLD.lattice} + ${OLD.shop} * u_shops ? OLD_SHOP : CURTAIN_DOOR + 3;
      lanterns = 0.55;
      if (front == OLD_SHOP) { inside = 8; papered = 0.0; byDay = 0.42; on = 1.0; }
      if (lower < 2.5 || !room_) front = -1;
    } else if (each > 0.85) {
      size.y = each;
      m.y = street - 3.55 - storey * each;
      front = SLITS + int(hash(id + 9.0 + storey) * 7.99);
    }
    if (covered || wide < 1.6) front = -1;
  } else if (shop && street < shopTo) {
    // Shops: a front as wide as the sign above it, and a strip of wall between them. Closed ones pull down a shutter.
    own = palette(hash(seed + 12.0)) * 0.8;
    clad = hash(seed + 14.0) * 0.5;
    size = vec2(wide - 0.18, lintel);
    m.x -= 0.09;
    form = vec3(${SHOP_FORM.map(real).join()});
    if (street < lintel && room_) front = opened > 0.5 ? SHOP_AUTO + frontOf(int(pick)) : SHUTTER_GREY + int(hash(seed + 33.0) * 1.99);
    inside = insideOf(int(pick));
    on = opened;
    byDay = 0.60;
    lanterns = front >= SHOP_AUTO + 2 ? 0.50 : 0.12;
  } else {
    float kind = dice(house, bay, ${Throw.Ground});
    bool ground = !shop && !old && street < 3.05;
    // From the ceiling of the ground floor to the edge of the roof, all floors are as high as each other.
    float first = shops ? 3.95 : old ? u_timber_to : 3.05;
    float each = told.storey > 0.0 ? told.storey : is == STORE || is == SHED ? 4.4 : is < FLATS ? 3.5 : 3.05;
    float rest = tall - first - 0.45;
    each = clamp(rest / max(1.0, floor(rest / each + 0.5)), 0.66 * each, 1.3 * each);
    if (shop && top > ${STRIP.from}.0 && dice(house, 0u, ${Throw.Strips}) < 0.55 * u_shops) {
      // Long walls have several such strips.
      int many = max(1, (reach.y - reach.x + ${inSteps(STRIP.every) >> 1}) / ${inSteps(STRIP.every)});
      float share = (stretch.y - stretch.x) / float(many), nth = clamp(floor((s.x - stretch.x) / share), 0.0, float(many - 1));
      number = dice(house, place + uint(nth), ${Throw.Strip});
      stretch = stretch.x + (nth + vec2(0.0, 1.0)) * share;
      if (share > ${STRIP.room}.0 && number < 0.75) {
        upright = s.x < stretch.x + ${STRIP.wide};
        stretch = upright ? stretch.x + vec2(0.0, ${STRIP.wide}) : stretch + vec2(${STRIP.wide}, 0.0);
      }
    }
    float cells = max(1.0, floor((stretch.y - stretch.x) / (3.6 * (0.88 + 0.26 * dice(house, 0u, ${Throw.Cell}))) + 0.5));
    size = ground ? vec2(wide, 3.05) : vec2((stretch.y - stretch.x) / cells, each);
    vec2 cell = vec2((s.x - stretch.x) / size.x, (over - first) / each), at = ground ? vec2(part, -1.0) : vec2(clamp(floor(cell.x), 0.0, cells - 1.0), floor(cell.y));
    if (!ground) m = (cell - at) * size;
    // No window is cut off by the roof, or by what is below it.
    float starts = street - m.y;
    bool bare = covered || size.x < 1.7 || (ground ? top < 2.9 || !room_ : starts + each > top - 0.08 || starts < (shop ? shopTo : old ? u_timber_to : 3.05) - 0.15);
    float one = hash(at.x * 7.1 + at.y * 13.7 + id + which), type = hash(id + 71.0);
    bool dry = czm_xWet + czm_xSnow < 0.1;
    seed = one * 40.0 + id;
    // Houses have siding or plaster, office towers tiles or stone.
    clad = is == HOUSE ? 0.60 + 0.40 * clad : is == SHED ? 0.95 : is == STORE ? 0.70 : is == PUBLIC ? 0.52 + 0.22 * clad : clad * (is == OFFICE ? 0.62 : 0.76);
    cloth = 1.0;
    if (bare) {
    } else if (ground && is == SHED) {
      // Gates for lorries, and bare walls between them.
      size.y = 2.90;
      front = kind < 0.45 && street < 2.90 ? SHUTTER_GREY : kind > 0.86 ? LOBBY + 2 : -1;
      form = vec3(4.6, 0.78, 1.15);
      cloth = 0.0;
    } else if (ground && kind < ${GROUND.bicycles}) {
      // No shops: an entrance, a garage, meters and pipes, bicycles.
      front = LOBBY + (kind < ${GROUND.entrance} ? 0 : kind < ${GROUND.garage} ? 1 : kind < ${GROUND.pipes} ? 2 : 3);
      form = vec3(4.6, 0.78, 1.15);
      inside = 9;
      on = 1.0;
      byDay = 0.42;
      cloth = 0.0;
      own *= 0.86;
    } else if (ground && kind < ${GROUND.posters}) {
      cloth = 0.0;
    } else if (is == OFFICE) {
      int i = int(type * 3.99);
      front = OFFICE_WIDE + i;
      behind = i < 2 ? BEHIND_WIDE + i : BEHIND_BAND;
      deep = i == 3 ? 0.32 : 0.16;
    } else if (is == STORE) {
      // Plates of stone with a strip of glass now and then, restaurants behind the lower windows, and news
      // of a sale on a cloth. Cars are parked on the upper floors, or there are machines.
      float column = mod(at.x + floor(type * 9.0), 10.0);
      front = at.y < 1.5 && other < 0.7 ? STORE_GLASS : column == 4.0 && at.y == 3.0 ? STORE_WALL + 2 : mod(column, 5.0) < 0.5 ? STORE_WALL + 1 : at.y > 4.5 && other > 0.55 ? STORE_WALL + 3 : STORE_WALL;
      deep = 0.10;
      form.yz = vec2(0.4, 2.0);
    } else if (is == HOTEL) {
      front = type < 0.55 ? OFFICE_WIDE + 1 : HOTEL_TALL;
      behind = type < 0.55 ? BEHIND_WIDE + 1 : -1;
      deep = 0.16;
      home = 1.0;
    } else if (is == PUBLIC) {
      front = SCHOOL_WIDE;
    } else if (is == SHED) {
      front = type < 0.7 ? SHED_GLASS : -1;
    } else if (is == FLATS) {
      // Flats: sliding doors a good metre behind the railing. Washing and bedding on dry days.
      front = FLAT_BARS + int(type * 2.99);
      if (front == FLAT_BARS && fract(one * 47.0) < 0.14 && dry && czm_xNight < 0.5) front = FLAT_BARS + 3;
      behind = FLAT_COOLER + (dry && fract(one * 31.0) < 0.36 ? 1 : one < 0.5 ? 0 : 2);
      deep = 1.20;
      home = 1.0;
      form.yz = vec2(0.7, 1.5);
    } else if (is == BANDS) {
      front = BAND_PLAIN + int(type * 1.99);
      behind = BEHIND_BAND;
      deep = 0.10;
      form.yz = vec2(0.4, 2.0);
    } else if (is == GLASS) {
      front = GLASS_WALL;
      relief = (vec2(hash(floor(m.x / 0.9) + at.x * 4.0 + at.y * 31.0), hash(at.x * 5.0 + at.y * 3.0 + floor(m.x / 0.9))) - 0.5) * 0.030;
      coated = 1.9;
      form.yz = vec2(0.4, 2.0);
    } else {
      int i = int(one * 4.99);
      front = HOUSE_WIDE + i;
      behind = i == 0 || i == 3 ? BEHIND_HOUSE : BEHIND_SMALL;
      deep = 0.08;
      home = 1.0;
    }
    if (cloth > 0.5) {
      // Offices are lit a few windows at a time, homes one by one.
      float mine = hash((home > 0.5 ? at.x * 5.9 : floor(at.x / 3.0) * 3.3) + at.y * 17.9 + id * 1.7);
      on = smoothstep(0.0, 0.03, (home > 0.5 ? czm_xHomes : czm_xOffices) - mine);
      // Restaurants, schools and salons on the floors over the shops.
      if (home < 0.5 && at.y < 3.0 && fract(mine * 13.0) < 0.5 * u_shops) inside = mine < 0.4 ? 3 : mine < 0.6 ? 5 : mine < 0.8 ? 10 : 2;
    }
  }
  // On the lower side of a hill, a base of concrete or stone reaches down from the floor to the street.
  if (fitted && !temple && street < 0.0) {
    front = -1;
    own = old ? vec3(0.30, 0.285, 0.26) : vec3(0.36, 0.355, 0.34);
    clad = old ? 0.45 : 0.55;
  }
  // Where there is less room, the sides of a piece are left out. Where there is more, bare wall is next to it.
  float shown = 1.0;
  if (front >= 0 && !temple) {
    float fits = form.x * clamp(size.x / form.x, form.y, form.z), from = max(0.0, 0.5 * (fits - size.x));
    m.x += 0.5 * (fits - size.x);
    shown = fits > size.x + 0.01 || shop && street < shopTo || fits < size.x - 0.01 ? box(vec2(m.x), vec2(from), vec2(fits - from), px.xx) : 1.0;
    size.x = fits;
    if (shown <= 0.0) front = -1;
  }

  // ---- The wall itself, and the front on it
  float mine = 0.05;
  vec3 wall = own * 0.94;
  if (foot < 0.5) wall = cladding(s, own, id, clad, px, foot, mine);
  vec3 color = wall, shine_ = vec3(0.0);
  float glass = 0.0, plain = 1.0;
  if (front >= 0) {
    vec2 gx = dx / size, gy = dy / size, w = m + into.xy / into.z * deep;
    vec4 f = piece(front, m / size, gx, gy);
    if (front == FLAT_BARS + 3) f.rgb = dyed(f.rgb, hash(seed * 5.7));
    // Shutters are green, blue, brown or white.
    float coat = hash(seed + 71.0);
    if (front == SHUTTER_GREY + 1 && m.x < 3.2) f.rgb = coat < 0.3 ? f.rgb : coat < 0.55 ? f.rbg : coat < 0.8 ? f.gbr : f.ggg * 1.25;
    float cover = min(1.0, f.a * 2.0), tint = max(0.0, f.a * 2.0 - 1.0);
    vec3 paint = f.rgb / max(cover, 0.02);
    // Grey metal is grey, brown or white, depending on the building.
    float cool = paint.b - paint.r, metal = smoothstep(0.0, 0.016, cool) * (1.0 - smoothstep(0.05, 0.08, cool)) * (1.0 - papered);
    float alloy = hash(id + 5.5), dye = hash(seed * 3.3 + 8.0);
    // The blue curtains over doors come in brown, green and red as well.
    if (papered > 0.5 && cool > 0.10) paint = dye < 0.45 ? paint : dye < 0.65 ? paint.brg * vec3(0.95, 0.80, 0.85) : dye < 0.82 ? paint.rbg * vec3(0.9, 0.72, 0.9) : paint.bgr * vec3(0.72, 1.0, 1.0);
    paint = linear(paint) * mix(vec3(timber), 2.0 * wall, tint);
    paint *= mix(vec3(1.0), alloy < 0.42 ? vec3(1.0) : alloy < 0.72 ? vec3(0.24, 0.20, 0.17) : vec3(1.25, 1.24, 1.20), clamp(metal, 0.0, 1.0) * (1.0 - tint));
    float open = 1.0 - cover;
    plain = tint * cover;
    vec3 back = vec3(0.0), lit = vec3(0.0);
    float shut = 0.0;
    if (open > 0.01) {
      if (behind >= 0) {
        vec4 b = piece(behind, w / size, gx, gy);
        if (deep > 1.0) b.rgb = dyed(b.rgb, hash(seed * 3.3));
        shut = min(1.0, b.a * 2.0);
        back = linear(b.rgb / max(shut, 0.02)) * mix(vec3(1.0), 2.0 * own, max(0.0, b.a * 2.0 - 1.0));
      }
      vec3 seen, lamps;
      if (papered > 0.5) {
        // Paper with the light of the room behind it, or a dark room.
        vec3 paper = vec3(0.76, 0.66, 0.48);
        seen = papered > 1.5 ? paper * 0.46 : vec3(0.050, 0.038, 0.030);
        lamps = papered > 1.5 ? paper * vec3(0.74, 0.52, 0.30) : vec3(0.30, 0.18, 0.075);
      } else {
        vec2 space = vec2(size.x, 2.95), spot = clamp(w - vec2(0.0, cloth * 0.12), vec2(0.02), space - 0.02);
        lamps = room(spot, space, into, inside, home, seed, px);
        seen = lamps * byDay;
        lamps *= 0.66;
        if (cloth > 0.5) {
          // Blinds in offices, nets and heavier curtains in homes.
          float x = w.x / size.x, wave = 0.5 + 0.5 * sin(w.x * 46.0 + 3.0 * sin(w.x * 7.0 + seed)) * shows(0.14, foot);
          float drawn = hash(seed * 23.0), fall = 2.86 - 1.9 * pow(hash(seed * 17.0), 1.6);
          float slat = mix(0.6, smoothstep(0.15, 0.45, fract(w.y / 0.025)), shows(0.025, foot));
          float blind = step(hash(seed * 7.0), 0.6) * smoothstep(fall - 0.02, fall, w.y);
          float drape = max(step(x, 0.16 + 0.34 * drawn), step(0.84 - 0.30 * fract(drawn * 7.0), x));
          float net = 0.70 * step(fract(drawn * 13.0), 0.75);
          vec3 dye = mix(vec3(0.60, 0.55, 0.46), vec3(fract(drawn * 31.0), fract(drawn * 37.0), fract(drawn * 41.0)) * 0.55 + 0.12, 0.45);
          vec3 fabric = home > 0.5 ? mix(vec3(0.42, 0.425, 0.42), dye * 0.55, drape) * (0.76 + 0.26 * wave) : vec3(0.40, 0.40, 0.385) * (0.55 + 0.6 * slat);
          float hides = home > 0.5 ? max(drape, net) : blind;
          seen = mix(seen, fabric * 0.92, hides);
          lamps = mix(lamps, fabric * (home > 0.5 ? vec3(0.95, 0.78, 0.55) : vec3(0.34)), hides);
        }
      }
      lit = lamps * on * (1.0 - shut);
      // The lamps of a flat shine on its balcony.
      lit += back * shut * on * home * vec3(0.30, 0.24, 0.16) * step(1.0, deep);
      back = mix(seen, back, shut);
      glass = open * (1.0 - shut) * (papered > 0.5 ? 0.0 : 0.85);
    }
    // By day one sees less of the room than of the street in the glass.
    color = mix(back * mix(1.0, 0.66 + 0.34 * czm_xNight, step(0.3, byDay)), paint, cover);
    shine_ = lit * open + paint * (cover - plain) * lanterns * on * smoothstep(1.35, 1.8, m.y);
    relief *= behind < 0 && cloth > 0.5 ? 1.0 : plain;
    // No two panes hang quite straight, which bends what they mirror.
    float leaf = floor(w.x / size.x * 2.0) + 9.0 * seed;
    relief += (vec2(hash(leaf), hash(leaf + 7.7)) - 0.5) * 0.030 * open;
    mine *= plain;
    // In the distance the pattern becomes an even tone, where it would only flicker.
    float blurred = smoothstep(0.35, 0.9, max(px.x / size.x, px.y / size.y));
    color = mix(color, mix(own * 0.92, vec3(0.10, 0.13, 0.16), is == STORE || is == SHED ? 0.08 : 0.34), blurred);
    color = mix(wall, color, shown);
    shine_ *= shown;
    glass *= shown;
    plain = mix(1.0, plain, shown);
  }
  gloss = max(glass * coated, mine);
  // Rain leaves darker streaks on bare walls, and runs down from the edge of every floor. What it does not wash turns brown.
  float streaks = noise(vec3(s.x * 6.0, h * 0.22, id)) * noise(vec3(s.x * 1.1, 3.0, id + 5.0)), age = hash(id + 77.0);
  vec2 run = noise2(vec3(s.x * 9.0, (h - m.y) * 3.1, id));
  float drips = m.y < size.y ? smoothstep(0.48, 0.80, run.x) * exp((m.y - size.y) * (0.6 + 2.4 * run.y)) : 0.0;
  color *= 1.0 - (0.26 * smoothstep(0.26, 0.6, streaks) + (0.14 + 0.34 * age) * drips) * plain;
  color *= mix(vec3(1.0), vec3(0.80, 0.75, 0.66), (0.25 + 0.6 * age) * smoothstep(0.42, 0.78, noise(vec3(s * vec2(0.16, 0.11), id + 9.0))) * plain);

  // A cap of metal keeps the rain out of the edge of a flat roof.
  if (fitted && !old && !slants && is != HOUSE) {
    color = mix(color, vec3(0.30, 0.31, 0.32), box(lies.yy, vec2(0.0), vec2(0.14), px.yy) * shows(0.14, foot));
    color *= 1.0 - 0.30 * smoothstep(0.46, 0.14, lies.y) * step(0.14, lies.y) * shows(0.3, foot);
  }

  // ---- Signs: a lit box over each shop, and tall ones in their strips
  board = board && street > lintel && street < shopTo;
  float nth = floor((over - 4.35) / 5.4);
  upright = upright && street - over > -0.35 && nth >= 0.0 && nth < min(3.0, floor((over + lies.y - 4.4) / 5.4));
  if (board || upright) {
    vec2 w = vec2(board ? s.x - left : s.x - stretch.x, board ? street : over - nth * 5.4);
    // A short board is also lower, so that its letters keep their shape. A long one has bare ends.
    float spans = board ? wide - 0.3 : 1.3, art = min(spans, 4.9), tall_ = board ? 0.82 * squeezed * min(1.0, spans / 3.2) : 5.0;
    vec2 low = board ? vec2(0.15, 3.42 * squeezed - 0.5 * tall_) : vec2(0.10, 4.5), high = low + vec2(spans, tall_);
    // At a corner of the house, its frame goes on around that.
    vec2 rim = board ? vec2(part < 0.5 && turns.x > 0 ? 1.0 : 0.03, part > float(bays) - 1.5 && turns.y > 0 ? 1.0 : 0.03) : vec2(0.03);
    float frame = box(w, low - vec2(rim.x, 0.03), high + vec2(rim.y, 0.03), px), face = box(w, low, high, px);
    // Where it is on the sheet, see signs.ts.
    float at = board ? pick : floor(fract(number * 13.7 + nth * 0.37) * 23.99), columns = board ? 4.0 : 16.0;
    vec2 cell = board ? vec2(0.25, ${part(128)}) : vec2(0.0625, ${part(512)});
    vec2 spot = clamp((w - low - vec2(0.5 * (spans - art), 0.0)) / vec2(art, tall_), 0.013, 0.987);
    vec2 sheet = vec2((mod(at, columns) + spot.x) * cell.x, (board ? 1.0 : ${part(SHEET.height - 1024)}) - (floor(at / columns) + 1.0 - spot.y) * cell.y);
    vec2 scale = cell / vec2(art, tall_) * czm_xFine;
    vec3 letters = linear(textureGrad(czm_xSigns, sheet, dx * scale, dy * scale).rgb);
    color = mix(mix(color, vec3(0.09), frame), letters * 1.05, face);
    // Tubes behind the face make it a little uneven.
    shine_ = mix(shine_ * (1.0 - frame), letters * 0.84 * (0.86 + 0.18 * cos((spot.y - 0.5) * 3.0)), face * (board ? max(opened, step(0.6, dice(house, bay, ${Throw.Late}))) : 1.0));
    gloss = mix(gloss, 0.25, frame);
    relief *= 1.0 - frame;
  }
  // What shines by itself needs no lamp in front of it.
  color *= 1.0 - 0.7 * czm_xNight * clamp(dot(shine_, vec3(3.0)), 0.0, 1.0);
  glowing = shine_ * czm_xNight;

  if (eaves) return own * (0.8 + 0.4 * noise(p * 2.0));
  // Dirt splashes up where the wall meets the street.
  return color * mix(vec3(0.58, 0.55, 0.49), vec3(1.0), smoothstep(-0.05, 0.16 + 0.5 * run.x * run.y + 0.12 * age, here));
}
`;
