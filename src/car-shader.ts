import { type CustomShader, VaryingType } from "cesium";
import { movingShader } from "./shaders";

/** Texels for each car in the picture of numbers, see `Fleet.write` in fleet.ts. */
export const PER_CAR = 6;

/** Puts a corner of a car where the car is: wheels turn and steer, the body dips when it brakes. */
const MOVE = /* glsl */ `
int slot = int(vsInput.attributes.part.x + 0.5);
float kind = vsInput.attributes.part.y;
vec4 at = texelFetch(czm_xCars, ivec2(0, slot), 0);
// How steep the road is, how far the front wheels and all wheels are turned, and the speed.
vec4 way = texelFetch(czm_xCars, ivec2(1, slot), 0);
// Lamps, dip and lean, and how much of the car is there.
vec4 mood = texelFetch(czm_xCars, ivec2(2, slot), 0);
v_local = p;
v_hub = vec2(0.0);
if (kind > 0.5) {
  vec3 joint = vsInput.attributes.joint;
  p = rolled(p - joint, way.z);
  n = rolled(n, way.z);
  if (kind > 1.5) { p = turned(p, way.y); n = turned(n, way.y); }
  p += joint;
  float hub = vsInput.attributes.texCoord_1.y;
  v_hub = vec2(mod(hub, 1024.0), floor(hub / 1024.0)) / 1024.0;
} else {
  p.z -= 0.45;
  p = leaned(rolled(p, mood.y), mood.z);
  n = leaned(rolled(n, mood.y), mood.z);
  p.z += 0.45;
}
vec3 eye = czm_inverseModelView[3].xyz - at.xyz;
v_eye = rolled(turned(eye, -at.w), way.x);
v_state = vec4(float(slot), mood.x, way.w, mood.w);
p = turned(rolled(p, -way.x), at.w) + at.xyz;
n = turned(rolled(n, -way.x), at.w);
if (mood.w <= 0.0) p = vec3(0.0, 0.0, -500.0);
`;

const HELPERS = /* glsl */ `
vec3 inCity(vec3 way) { return vec3(dot(way, czm_xEast), dot(way, czm_xNorth), dot(way, czm_xUp)); }
// What stands around a car, as its paint shows it: the road, houses, and the sky between the roofs.
// Seen from another spot, other houses are there, so the picture runs over the car as it drives.
vec3 around(vec3 wayEC, vec2 spot) {
  vec3 q = inCity(wayEC);
  float flat_ = max(length(q.xy), 1e-3);
  vec2 side = q.xy / flat_;
  float rise = q.z / flat_;
  vec2 wall = spot + side * 9.0;
  vec2 rough = noise2(vec3(wall * 0.13, 2.0));
  float roof = 0.40 + 1.0 * rough.x;
  vec3 light = mix(czm_xBounce, czm_xSky, 0.45);
  float high = 1.4 + rise * 9.0;
  float along = dot(wall, vec2(0.61, 0.79)) + 3.0 * atan(side.y, side.x);
  vec3 house = mix(vec3(0.42, 0.39, 0.35), vec3(0.17, 0.18, 0.20), rough.y) * light;
  // Floors and windows.
  float pane = smoothstep(0.30, 0.42, abs(fract(high / 3.1) - 0.5)) + 0.6 * smoothstep(0.30, 0.42, abs(fract(along * 0.5) - 0.5));
  house *= 0.62 + 0.5 * min(pane, 1.0);
  if (czm_xNight > 0.01) {
    float lit = step(hash(floor(high / 3.1) * 17.0 + floor(along * 0.5) * 3.7), 0.10 + 0.35 * max(czm_xShops, czm_xOffices)) * (1.0 - min(pane, 1.0));
    house += vec3(0.95, 0.78, 0.50) * lit * 0.55 * czm_xNight + lampsAt(spot + side * 5.0, max(high, 0.0)) * 0.34;
  }
  vec3 road = vec3(0.085, 0.085, 0.09) * czm_xSky * 1.3 + lampsAt(spot + side * 1.6, 0.0) * 0.07;
  vec3 sky = skyLight(q.z + 0.03);
  return mix(mix(road, house, smoothstep(-0.16, 0.04, rise)), sky, smoothstep(roof - 0.10, roof + 0.10, rise));
}

float ball(vec3 from, vec3 way, vec3 at, vec3 size) {
  vec3 o = (from - at) / size, d = way / size;
  float a = dot(d, d), b = dot(o, d), k = b * b - a * (dot(o, o) - 1.0);
  return k < 0.0 ? 1e3 : (-b - sqrt(k)) / a;
}
float block(vec3 from, vec3 way, vec3 at, vec3 size) {
  vec3 one = (at - size - from) / way, two = (at + size - from) / way;
  vec3 a = min(one, two), b = max(one, two);
  float near = max(a.x, max(a.y, a.z)), far = min(b.x, min(b.y, b.z));
  return near < far && near > 0.0 ? near : 1e3;
}
// A limb from one spot to another. Gives how far away, and in k how far along it.
float limb(vec3 from, vec3 way, vec3 a, vec3 b, float r, out float k) {
  vec3 ab = b - a, o = from - a;
  float bb = dot(ab, ab), bw = dot(ab, way), bo = dot(ab, o), ow = dot(o, way);
  float p = bb - bw * bw, q = bb * ow - bo * bw, h = q * q - p * (bb * dot(o, o) - bo * bo - r * r * bb);
  k = 0.0;
  if (h < 0.0) return 1e3;
  float t = (-q - sqrt(h)) / p;
  k = (bo + t * bw) / bb;
  if (k > 0.0 && k < 1.0) return t;
  // The round ends
  o = k > 0.0 ? from - b : o;
  k = clamp(k, 0.0, 1.0);
  ow = dot(o, way);
  h = ow * ow - dot(o, o) + r * r;
  return h < 0.0 ? 1e3 : -ow - sqrt(h);
}
// Someone who sits in the car, from the head down, with both hands on the wheel or in the lap. Gives how far away, and the colour.
void sitter(vec3 from, vec3 way, vec3 head, float pick, bool drives, inout float near, inout vec3 seen) {
  // Nothing of them is further than this from the middle of the chest.
  vec3 o = from - head + vec3(-0.12, 0.0, 0.3);
  float along = dot(o, way);
  if (dot(o, o) - along * along > 0.32) return;
  float cloth = fract(pick * 7.31), k;
  vec3 worn = cloth < 0.35 ? vec3(0.62, 0.64, 0.66) : cloth < 0.6 ? vec3(0.03, 0.035, 0.05) : cloth < 0.8 ? vec3(0.07, 0.11, 0.24) : vec3(0.34, 0.20, 0.14);
  float t = ball(from, way, head - vec3(0.02, 0.0, 0.40), vec3(0.125, 0.195, 0.285));
  if (t > 0.0 && t < near) {
    near = t;
    vec3 q = from + way * t - head;
    seen = worn * (0.55 + 0.45 * smoothstep(-0.7, -0.2, q.z)) * (0.8 + 0.2 * smoothstep(-0.08, 0.10, q.x));
    // A collar, and the belt across the chest
    if (q.z > -0.185) seen *= 0.6;
    if (q.x > 0.0 && abs(q.z + 0.36 + 0.95 * q.y * sign(head.y)) < 0.036) seen = vec3(0.022);
  }
  vec3 bare = vec3(0.56, 0.36, 0.25);
  t = limb(from, way, head - vec3(0.012, 0.0, 0.05), head - vec3(0.03, 0.0, 0.17), 0.052, k);
  if (t > 0.0 && t < near) { near = t; seen = bare * 0.6; }
  for (float s = -1.0; s < 2.0; s += 2.0) {
    vec3 elbow = head + (drives ? vec3(0.10, s * 0.255, -0.47) : vec3(0.02, s * 0.24, -0.50));
    vec3 hand = head + (drives ? vec3(0.375, s * 0.15, -0.36) : vec3(0.22, s * 0.07, -0.56));
    t = limb(from, way, head + vec3(-0.03, s * 0.17, -0.225), elbow, 0.053, k);
    if (t > 0.0 && t < near) { near = t; seen = worn * (0.92 - 0.3 * k); }
    t = limb(from, way, elbow, hand, 0.042, k);
    if (t > 0.0 && t < near) { near = t; seen = k > 0.82 ? bare * 0.9 : worn * 0.8; }
  }
  t = ball(from, way, head, vec3(0.098, 0.082, 0.122));
  if (t > 0.0 && t < near) {
    near = t;
    vec3 q = (from + way * t - head) / vec3(0.098, 0.082, 0.122);
    float hair = smoothstep(-0.05, 0.05, q.z * 0.75 - q.x * 0.85 - 0.12 + 0.35 * step(0.86, abs(q.y)) * step(-0.25, q.z));
    // Eyes, brows, a nose and a mouth.
    vec2 face = vec2(abs(q.y), q.z);
    float eye = smoothstep(1.0, 0.7, length((face - vec2(0.36, 0.06)) / vec2(0.15, 0.075)));
    float brow = smoothstep(1.0, 0.6, length((face - vec2(0.37, 0.24)) / vec2(0.21, 0.045)));
    float mouth = smoothstep(1.0, 0.5, length((face - vec2(0.0, -0.44)) / vec2(0.24, 0.05)));
    vec3 skin = bare * (1.0 - 0.75 * max(eye, brow * 0.8)) * mix(vec3(1.0), vec3(0.72, 0.42, 0.42), mouth) * (0.82 + 0.18 * smoothstep(0.30, 0.0, abs(q.y)));
    // Many wear a mask.
    if (fract(pick * 17.3) < 0.3 && q.z < -0.08) skin = vec3(0.66, 0.68, 0.70) * (1.0 - 0.12 * step(0.5, fract(q.z * 6.0)));
    seen = mix(skin, mix(vec3(0.018, 0.014, 0.012), vec3(0.16, 0.09, 0.05), step(0.8, fract(pick * 3.7))), hair);
  }
}

// The inside of a car, looked at through a window. The car's own axes: forward, left, up.
vec3 cabin(vec3 from, vec3 eye, int slot, vec3 wayEC, vec2 spot) {
  vec4 room = texelFetch(czm_xCars, ivec2(4, slot), 0); // front, back, half its width, roof
  vec4 more = texelFetch(czm_xCars, ivec2(5, slot), 0); // height of the doors, seat of the driver, something random, 1 for a bus, 2 for a truck
  vec3 way = normalize(from - eye);
  way += vec3(1e-4);
  bool bus = more.w == 1.0;
  float pick = more.z;
  vec3 light = mix(czm_xBounce, czm_xSky, 0.6) * 0.42 + lampsAt(spot, 1.0) * 0.20 + (bus ? vec3(0.62, 0.64, 0.58) * czm_xNight : vec3(0.0));
  vec3 low = vec3(room.y, -room.z, bus ? 0.4 : 0.3), high = vec3(room.x, room.z, room.w);
  vec3 one = (low - from) / way, two = (high - from) / way, last = max(one, two);
  float out_ = min(last.x, min(last.y, last.z));
  vec3 hit = from + way * out_;
  // Behind it all: another window, or the lining.
  float rim = more.x + 0.03;
  bool open = hit.z > rim && hit.z < room.w - 0.07 && (last.x > out_ + 1e-3 ? abs(fract(hit.x * 0.9 + 0.2) - 0.5) < 0.45 : abs(hit.y) < room.z - 0.10 && (more.w != 2.0 || way.x > 0.0));
  vec3 seen = open ? vec3(0.0) : (hit.z >= room.w - 0.07 ? vec3(0.40, 0.39, 0.37) : hit.z > rim ? vec3(0.10) : vec3(0.055, 0.056, 0.06)) * (hit.z < 0.5 ? 0.4 : 1.0);
  float near = out_;
  if (bus) {
    // Two rows of seats, as upright pictures along the bus.
    for (int i = 0; i < 2; i++) {
      float y = i == 0 ? sign(from.y - 0.001) * 0.72 : -sign(from.y - 0.001) * 0.72;
      float t = (y - from.y) / way.y;
      if (t <= 0.0 || t >= near) continue;
      vec3 q = from + way * t;
      float cell = floor(q.x / 0.86), x = fract(q.x / 0.86) * 0.86 - 0.43, z = q.z - 1.30;
      if (q.x > room.x - 1.4 || q.x < room.y + 0.3) continue;
      float who = hash(cell * 3.1 + y * 17.0 + pick * 91.0);
      vec2 head = (vec2(x - 0.05, z - 0.42)) / vec2(0.095, 0.12), body = (vec2(x - 0.03, z + 0.02)) / vec2(0.15, 0.34);
      if (who < 0.55 && dot(head, head) < 1.0) { near = t; seen = head.y * 0.8 - head.x > 0.0 ? vec3(0.02, 0.016, 0.014) : vec3(0.56, 0.37, 0.26); }
      else if (who < 0.55 && dot(body, body) < 1.0) { near = t; seen = mix(vec3(0.05, 0.06, 0.09), vec3(0.45, 0.42, 0.40), fract(who * 37.0)); }
      else if (abs(x + 0.19) < 0.055 && z < 0.26 || z < -0.32) { near = t; seen = mix(vec3(0.06, 0.13, 0.30), vec3(0.05, 0.20, 0.16), step(0.5, fract(pick * 5.0))) * (0.8 + 0.4 * step(0.18, z)); }
    }
    // Rails and straps to hold on to.
    float t = (sign(from.y) * 0.32 - from.y) / way.y;
    if (t > 0.0 && t < near) {
      vec3 q = from + way * t;
      float x = fract(q.x / 0.42) * 0.42 - 0.21;
      float ring = abs(length(vec2(x, q.z - 1.98)) - 0.055);
      if (abs(q.z - 2.24) < 0.016 || abs(x) < 0.012 && q.z > 2.03 && q.z < 2.24 || ring < 0.012) { near = t; seen = vec3(0.62, 0.60, 0.52); }
    }
  }
  float top = room.w - (bus ? 0.62 : 0.23);
  vec3 driver = vec3(more.y, bus ? -0.55 : -0.36, top);
  float t;
  for (int i = 0; i < (bus ? 1 : 2); i++) {
    float y = i == 0 ? driver.y : -driver.y;
    t = min(block(from, way, vec3(more.y - 0.24, y, top - 0.50), vec3(0.055, 0.235, 0.37)), block(from, way, vec3(more.y - 0.225, y, top - 0.015), vec3(0.045, 0.125, 0.085)));
    if (t < near) { near = t; seen = vec3(0.060, 0.058, 0.062) * (0.7 + 0.6 * smoothstep(-0.9, 0.1, (from + way * t).z - top)); }
  }
  sitter(from, way, driver, pick, true, near, seen);
  if (!bus && fract(pick * 11.7) < 0.42) sitter(from, way, vec3(driver.x - 0.01, -driver.y, top - 0.05), fract(pick * 5.3), false, near, seen);
  if (more.w == 0.0) {
    // The bench at the back, sometimes with someone on it.
    float back = max(room.y + 0.25, more.y - 1.15);
    t = block(from, way, vec3(back, 0.0, top - 0.46), vec3(0.07, room.z * 0.88, 0.36));
    if (t < near) { near = t; seen = vec3(0.060, 0.058, 0.062); }
    if (fract(pick * 23.1) < 0.3) sitter(from, way, vec3(back + 0.18, pick < 0.5 ? 0.33 : -0.33, top - 0.04), fract(pick * 9.1), false, near, seen);
  }
  // The wheel and what is under the windscreen.
  t = (driver.x + 0.40 - 0.35 * (from.z - top + 0.42) - from.x) / (way.x + 0.35 * way.z);
  if (t > 0.0 && t < near) {
    vec3 q = from + way * t;
    float r = length(vec2(q.y - driver.y, (q.z - top + 0.42) * 1.06));
    if (abs(r - 0.18) < 0.017 || r < 0.05) { near = t; seen = vec3(0.025); }
  }
  t = block(from, way, vec3(room.x - 0.12, 0.0, more.x - 0.18), vec3(0.24, room.z, 0.17));
  if (t < near) { near = t; seen = vec3(0.030, 0.031, 0.034); }
  vec3 color = seen * light;
  if (open && near == out_) color = around(wayEC, spot) * 0.62;
  return color;
}

// Paint is linear light, 0 to 1.
vec3 car(FragmentInput fsInput, vec3 toEye, vec3 nEC, inout float gloss) {
  float stuff = floor(fsInput.attributes.texCoord_1.x + 0.5);
  vec2 uv = fsInput.attributes.texCoord_0;
  vec2 dx = dFdx(uv) * czm_xFine, dy = dFdy(uv) * czm_xFine;
  vec3 paint = pow(fsInput.attributes.color_0.rgb, vec3(2.2));
  int slot = int(v_state.x + 0.5);
  int lamps = int(v_state.y + 0.5);
  if (v_state.w < 0.99 && hash(dot(gl_FragCoord.xy, vec2(0.7, 91.3))) > v_state.w) discard;
  float away = length(v_spot);
  vec2 spot = spotOf(v_spot);
  // Nearly black below, where the car shades itself.
  float low = 0.45 + 0.55 * smoothstep(0.10, 0.55, v_local.z);
  if (stuff == 2.0) { gloss = 0.10; return paint * low; }
  if (stuff == 6.0) { gloss = 3.2; return paint * 0.30; }
  // Flakes of metal in the paint: brightest where one looks straight at it.
  float flake = 0.72 + 0.40 * pow(max(dot(nEC, toEye), 0.0), 1.6);
  if (stuff == 1.0) { gloss = 1.7; return paint * low * flake; }
  if (stuff == 3.0) {
    // A wheel that turns fast is a smear.
    vec4 t = textureGrad(czm_xCarSkin, uv, dx, dy);
    float smear = smoothstep(1.5, 5.0, abs(v_state.z));
    if (smear > 0.0) {
      vec2 off = uv - v_hub;
      off.y *= u_tall;
      vec4 sum = vec4(0.0);
      for (int i = 1; i < 6; i++) {
        float a = float(i) * 0.21 * smear;
        vec2 q = vec2(off.x * cos(a) - off.y * sin(a), off.x * sin(a) + off.y * cos(a));
        sum += textureGrad(czm_xCarSkin, v_hub + vec2(q.x, q.y / u_tall), dx, dy);
      }
      t = (t + sum) / 6.0;
    }
    gloss = 0.55;
    return pow(t.rgb, vec3(2.2)) * 0.8;
  }
  vec4 t = textureGrad(czm_xCarSkin, uv, dx, dy);
  float cover = min(t.a * 2.0, 1.0);
  if (cover < 0.5) discard;
  float tint = clamp(t.a * 2.0 - 1.0, 0.0, 1.0);
  vec3 color = pow(t.rgb / cover, vec3(2.2));
  if (stuff == 5.0) {
    gloss = 0.5;
    glowing += color * mix(0.75, 1.5, czm_xNight);
    return color * 0.3;
  }
  vec2 marks = textureGrad(czm_xCarMarks, uv, dx, dy).rg;
  color = mix(color, color * 2.0 * paint * flake, tint);
  gloss = mix(0.25, mix(1.7, 1.1, marks.r), max(tint, marks.r));
  color *= mix(low, 1.0, marks.r);
  if (marks.r > 0.5 && t.r < 0.09 && t.g < 0.10) {
    // A window. From far away one sees no more than something dark.
    vec3 inside = vec3(0.012);
    if (away < 46.0) inside = mix(cabin(v_local, v_eye, slot, -toEye, spot), vec3(0.012), smoothstep(30.0, 46.0, away));
    vec4 more = texelFetch(czm_xCars, ivec2(3, slot), 0);
    // Families like dark windows behind the driver.
    if (v_local.x < more.x) inside *= more.y;
    glowing += inside * 0.85;
    gloss = 1.35;
    return vec3(0.004);
  }
  if (marks.g > 0.05) {
    bool red = color.r > 3.0 * color.g, amber = !red && color.r > 3.0 * color.b;
    float on = 0.0;
    if (red) on = (lamps & 1) != 0 ? 2.6 : (lamps & 8) != 0 ? 0.50 : 0.0;
    else if (amber) on = (lamps & (v_local.y > 0.0 ? 2 : 4)) != 0 && fract(czm_xTime * 1.45 + float(slot) * 0.37) < 0.55 ? 2.4 : 0.0;
    else on = (lamps & 8) != 0 ? 3.4 : 0.0;
    // From the side a lamp is no more than a glimmer. Far away it is a spark, smaller than a pixel.
    on *= (0.35 + 0.65 * pow(max(dot(nEC, toEye), 0.0), 1.5)) * (1.0 + 0.05 * min(away, 160.0));
    glowing += (red ? vec3(1.0, 0.035, 0.03) : amber ? vec3(1.0, 0.36, 0.03) : vec3(1.0, 0.95, 0.86)) * on * marks.g;
    glare = marks.g * min(on, 3.0) * mix(0.03, red ? 0.12 : amber ? 0.13 : 0.30, czm_xNight);
  } else if (marks.r > 0.5 && (lamps & 8) != 0 && color.r < 1.6 * color.b) glowing += vec3(1.0, 0.95, 0.86) * 0.5 * pow(max(dot(nEC, toEye), 0.0), 2.0); // The mirrors around it.
  return color;
}
`;

/** `tall` is the height of the sheet of pictures as a share of its width. */
export const carShader = (tall: number): CustomShader =>
  movingShader({
    move: MOVE,
    says: { v_hub: VaryingType.VEC2, v_eye: VaryingType.VEC3, v_state: VaryingType.VEC4 },
    helpers: HELPERS.replaceAll("u_tall", tall.toFixed(6)),
    color: "car(fsInput, toEye, nEC, gloss)",
    mirror: "around(bounce, spotOf(fsInput.attributes.positionEC))",
  });
