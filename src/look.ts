import { NOISE } from "./ground-light";
import { ROOFED } from "./roofs";
import { LAMPLIGHT, SKY } from "./shaders";
import { ROOM } from "./shared";

/** The grain of the film. It also hides the steps in smooth gradients such as the sky. Needs `NOISE`. */
export const GRAIN = /* glsl */ `
vec3 grainy(vec3 color) {
  color = clamp(color, 0.0, 1.0);
  return color + (hash2(gl_FragCoord.xy + 7.0 + 61.0 * mod(czm_frameNumber, 16.0)) - 0.5) * mix(0.022, 0.008, dot(color, vec3(0.333)));
}
`;

/** What the picture holds, as light. See `ROOM`. */
const KEPT = /* glsl */ `
vec3 kept(vec3 seen) { return pow(seen, vec3(2.2)) * ${ROOM.toFixed(1)}; }
`;
const METRES = /* glsl */ `
float metres(float depth) {
  vec2 f = czm_currentFrustum;
  return f.x * f.y / (f.y - depth * (f.y - f.x));
}
`;

/** All light that lenses and eyes spread a little, and that of lamps above all. Runs on a quarter of the width and height. */
export const BRIGHT = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;
void main() {
  ivec2 size = textureSize(colorTexture, 0);
  ivec2 at = ivec2(v_textureCoordinates * vec2(size)) - 2;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    ivec2 one = clamp(at + ivec2(i & 3, i >> 2), ivec2(0), size - 1);
    // This has the sky as well, which shines around the edges of roofs and branches.
    vec4 c = texelFetch(colorTexture, one, 0);
    // Lamps are far brighter than the picture can hold. They say so in place of how opaque they are.
    float lamp = c.a < 0.47 ? 1.0 - c.a / 0.45 : 0.0;
    sum += c.rgb * c.rgb * (1.0 + 60.0 * lamp);
  }
  out_FragColor = vec4(min(sum / 16.0 * ${ROOM.toFixed(1)}, vec3(24.0)), 1.0);
}
`;
export const blur = (across: boolean) => /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;
void main() {
  vec2 one = ${across ? "vec2(1.0, 0.0)" : "vec2(0.0, 1.0)"} / vec2(textureSize(colorTexture, 0));
  vec3 sum = texture(colorTexture, v_textureCoordinates).rgb * 0.104;
  // Fades out until nothing is left, or lamps would shine in squares.
  for (int i = 0; i < 6; i++) {
    float far = float(i) * 2.0 + 1.5, part = 0.208 * exp(-0.034 * far * far);
    sum += (texture(colorTexture, v_textureCoordinates + one * far).rgb + texture(colorTexture, v_textureCoordinates - one * far).rgb) * part;
  }
  out_FragColor = vec4(sum, 1.0);
}
`;

/** Metres up to which corners are dark, how far away that is still worked out, and what distances are divided by to be kept. */
const [REACH, FAR] = [1.4, 100];
/**
 * How much light from around gets into corners, below cars and to the foot of walls. Runs on half the width and height,
 * from nothing but how far away everything is. The second number is that distance, for `SOFTEN` and the last step.
 */
export const CORNERS = /* glsl */ `
uniform sampler2D depthTexture;
uniform float tries;
in vec2 v_textureCoordinates;
${METRES}
// How the surface goes on, from what is on both sides. Where one of them is far off, an edge lies between.
vec3 onward(vec3 a, vec3 b) { return abs(a.z) < 0.4 * abs(b.z) - 0.002 ? a : abs(b.z) < 0.4 * abs(a.z) - 0.002 ? b : 0.5 * (a + b); }
// Where something is, as the camera sees it.
vec3 spotAt(vec2 uv) {
  uv = clamp(uv, 0.0, 1.0);
  return vec3((uv * 2.0 - 1.0) / vec2(czm_projection[0][0], czm_projection[1][1]), -1.0) * metres(textureLod(depthTexture, uv, 0.0).r);
}
void main() {
  vec2 size = vec2(textureSize(depthTexture, 0)), one = 1.0 / size;
  vec2 uv = (floor(v_textureCoordinates * size) + 0.5) * one;
  vec3 p = spotAt(uv);
  float far = -p.z, light = 1.0;
  if (tries > 0.0 && far < ${FAR.toFixed(1)}) {
    vec2 x = vec2(one.x, 0.0), y = vec2(0.0, one.y);
    vec3 r = spotAt(uv + x), l = spotAt(uv - x), t = spotAt(uv + y), b = spotAt(uv - y);
    // Cracks as thin as a pixel, as there are between two pieces of ground, are none.
    float closed = min(far, min(max(-r.z, -l.z), max(-t.z, -b.z)));
    p *= closed / far;
    far = closed;
    vec3 n = normalize(cross(onward(r - p, p - l), onward(t - p, p - b)));
    float high = min(${REACH.toFixed(1)} * czm_projection[1][1] * 0.5 / far, 0.24);
    vec2 wide = vec2(czm_projection[0][0] / czm_projection[1][1], 1.0) * high;
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.28318, sum = 0.0;
    for (int i = 0; i < 16; i++) {
      if (float(i) >= tries) break;
      float a = turn + float(i) * 2.39996;
      vec3 v = spotAt(uv + vec2(cos(a), sin(a)) * wide * (float(i) + 0.5) / tries) - p;
      float vv = dot(v, v), f = max(1.0 - vv / ${(REACH * REACH).toFixed(2)}, 0.0);
      sum += f * f * f * max(dot(v, n) - 0.016 - 0.0036 * far, 0.0) / (vv + 0.015);
    }
    light = max(1.0 - sum * ${(REACH * 2.1).toFixed(2)} * mix(0.55, 1.0, smoothstep(1.2, 4.0, far)) / tries, 0.12);
    light = mix(light, 1.0, smoothstep(${(FAR * 0.6).toFixed(1)}, ${FAR.toFixed(1)}, far));
  }
  out_FragColor = vec4(light, tries > 0.0 ? min(far / ${FAR.toFixed(1)}, 1.0) : 1.0, 0.0, 1.0);
}
`;
/** Takes the grain out of that, but not across edges. */
export const SOFTEN = /* glsl */ `
uniform sampler2D colorTexture;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(colorTexture, 0) - 1;
  vec2 here = texelFetch(colorTexture, at, 0).rg;
  if (here.g >= 1.0) { out_FragColor = vec4(here, 0.0, 1.0); return; }
  float sum = 0.0, all = 0.0;
  for (int i = 0; i < 16; i++) {
    vec2 t = texelFetch(colorTexture, clamp(at + ivec2(i & 3, i >> 2) - 2, ivec2(0), last), 0).rg;
    float w = max(1.0 - abs(t.g - here.g) / (0.05 * here.g + 0.001), 0.001);
    sum += t.r * w;
    all += w;
  }
  out_FragColor = vec4(sum / all, here.g, 0.0, 1.0);
}
`;

/** What is right in front of the eyes: drops on the lens, and breath in the cold. */
const LENS = /* glsl */ `
// How far drops bend the view aside, and as the third number how much of the view is behind them.
vec3 dropsAt(vec2 uv) {
  uv.x *= czm_viewport.z / czm_viewport.w;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float many = i == 0 ? 5.0 : 11.0;
    vec2 q = uv * many + float(i) * 7.3, at = floor(q);
    float pick = hash2(at + 3.0), b = fract(pick * 57.31), c = fract(pick * 131.7);
    if (pick > czm_xLens * 0.62) continue;
    // Each comes at once, gets a little smaller, and is wiped away by the next one.
    float age = fract(czm_xTime * (0.05 + 0.06 * b) + c);
    float size = (0.10 + 0.17 * c) * smoothstep(0.0, 0.015, age) * (1.0 - 0.75 * age * age) * smoothstep(1.0, 0.93, age);
    vec2 off = fract(q) - 0.5 - 0.4 * (vec2(b, fract(pick * 311.3)) - 0.5);
    // They hang down a little, and none is quite round.
    off.y *= off.y > 0.0 ? 0.80 : 0.94;
    off.x += 0.22 * off.y * (b - 0.5);
    off *= 1.0 + 0.05 * sin(atan(off.y, off.x) * 2.0 + pick * 40.0);
    float r = length(off) / max(size, 1e-3);
    if (r < 1.0) sum += vec3(-off / many * (1.5 + 2.2 * r * r), 1.0) * smoothstep(1.0, 0.72, r);
  }
  // Now and then one runs down, and leaves a narrow trail.
  vec2 q = uv * vec2(6.0, 1.0), at = floor(q);
  float pick = hash2(at + 11.0), t = czm_xTime * (0.10 + 0.08 * fract(pick * 91.7)) + pick * 7.0;
  if (hash2(vec2(at.x, floor(t))) < czm_xLens * 0.55) {
    float age = fract(t), high = 1.08 - 1.3 * (age + 0.045 * sin(age * 24.0));
    float x = fract(q.x) - 0.5 - 0.22 * sin(uv.y * 9.0 + pick * 30.0) - 0.08 * sin(uv.y * 31.0);
    vec2 off = vec2(x / 6.0, uv.y - high);
    float r = length(off * vec2(1.0, off.y > 0.0 ? 0.6 : 1.0)) / 0.017;
    if (r < 1.0) sum += vec3(-off * 2.6, 1.0) * smoothstep(1.0, 0.7, r);
    else if (off.y > 0.0) sum += vec3(-off.x * 1.6, 0.0, 0.5) * smoothstep(0.0075, 0.003, abs(off.x)) * smoothstep(0.34, 0.0, off.y);
  }
  return sum;
}
// A puff of mist that comes from below, spreads and is gone.
float breathAt(vec2 uv) {
  float age = czm_xBreath;
  vec2 p = (uv - vec2(0.5, 0.02 + 0.20 * age)) * vec2(czm_viewport.z / czm_viewport.w, 1.0);
  float wide = 0.12 + 0.42 * sqrt(age);
  vec2 q = p * 5.0 / (0.4 + age) - vec2(0.0, 2.2 * age);
  float puff = smoothstep(0.10, 0.62, heaps(q) * smoothstep(wide, 0.1 * wide, length(p * vec2(0.8, 1.0))));
  return puff * smoothstep(0.0, 0.12, age) * pow(1.0 - age, 1.5);
}
`;

/** What makes a photo of every frame on foot: sky, air, rain, reflections on wet streets, and how a camera sees all that. */
export const LOOK = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform sampler2D glowTexture;
uniform sampler2D cornerTexture;
uniform float corners;
uniform float range;
uniform float towers;
uniform float mirrorSteps;
uniform vec4 behind;
in vec2 v_textureCoordinates;
${SKY}
${LAMPLIGHT}
${NOISE}
${ROOFED}
${GRAIN}
${KEPT}
${METRES}
// How long the camera exposes. What the picture holds has gone through that already.
#define EXPOSED (czm_xStore * ${ROOM.toFixed(1)})
// Here directions are east, north and up.
vec3 toLocal(vec3 v) { return vec3(dot(v, czm_xEast), dot(v, czm_xNorth), dot(v, czm_xUp)); }
vec3 sunAt, moonAt;

// Heaps of cloud in many sizes.
float heaps(vec2 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 6; i++) { sum += size * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; size *= 0.5; }
  return sum;
}

float starAt(vec3 ray) {
  vec3 q = ray * 150.0, at = floor(q);
  float pick = hash2(at.xy + at.z * 57.0);
  vec3 off = fract(q) - 0.5 - 0.3 * (vec3(fract(pick * 71.0), fract(pick * 133.0), fract(pick * 217.0)) - 0.5);
  return step(0.984, pick) * smoothstep(0.30, 0.0, length(off)) * (0.25 + 0.75 * fract(pick * 977.0));
}

// Leaves the sky without its clouds in bare.
vec3 bare;
vec3 skyAt(vec3 ray) {
  float up = max(ray.z, 0.0);
  float toSun = max(dot(ray, sunAt), 0.0);
  vec2 sunward = normalize(sunAt.xy + 1e-5);
  vec3 sky = mix(czm_xHorizon, czm_xZenith, pow(up, 0.55));
  float low = pow(1.0 - up, 5.0);
  float side = 0.5 + 0.5 * dot(normalize(ray.xy + 1e-5), sunward);
  // Dust and mist over the roofs send back more light than the clear air above.
  sky += czm_xHorizon * 0.22 * pow(1.0 - up, 9.0);
  sky = mix(sky, czm_xGlow, clamp(low * pow(side, 4.0) * 0.55, 0.0, 1.0) * step(sunAt.z, 0.35) * (1.0 - smoothstep(0.12, 0.35, sunAt.z)));
  sky += czm_xGlow * (pow(toSun, 9.0) * 0.30 + pow(toSun, 90.0) * 0.9) + czm_xSun * pow(toSun, 900.0) * 1.5;
  bare = sky;
  float cloud = 0.0;
  if (up > 0.012) {
    vec2 p = ray.xy / (up + 0.11) * 1.25 + czm_xTime * (0.003 + 0.010 * czm_xWind) * vec2(1.0, 0.3) + 3.0;
    // Their edges curl, and they gather in fields with clear sky between.
    p += 0.20 * (vec2(noise2(p * 2.3), noise2(p * 2.3 + 19.0)) - 0.5);
    float cover = heaps(p), edge = mix(0.64, 0.20, czm_xCloud) + 0.20 * (0.5 - noise2(p * 0.37 + 4.0)) * (1.0 - czm_xCloud);
    cloud = smoothstep(edge, edge + 0.17, cover) * smoothstep(0.012, 0.13, up);
    cloud = mix(cloud, 1.0, smoothstep(0.7, 1.0, czm_xCloud) * 0.8);
    // Seen from below they are white where they are thin, and where the sun gets at them from the side.
    float thick = smoothstep(edge + 0.02, edge + 0.40, 0.55 * cover + 0.45 * heaps(p + 0.15 * sunward));
    float day = smoothstep(-0.02, 0.10, sunAt.z);
    vec3 lit = czm_xSky * 0.85 + czm_xSun * 0.52 * day + czm_xGlow * (0.10 + 0.55 * pow(toSun, 3.0)) * step(sunAt.z, 0.3) + czm_xSun * 1.1 * pow(toSun, 20.0) * day;
    vec3 dim = czm_xSky * 0.80 + czm_xSun * 0.07 * day + czm_xGlow * 0.10 * pow(toSun, 3.0);
    vec3 grey = mix(lit, dim, thick) * mix(1.0, 0.62 + 0.38 * smoothstep(0.75, 0.3, cover), smoothstep(0.6, 1.0, czm_xCloud));
    cloud *= 0.95;
    if (czm_xStars > 0.01) sky += starAt(ray) * czm_xStars * vec3(0.8, 0.88, 1.0) * smoothstep(0.03, 0.3, up);
    sky = mix(sky, grey, cloud);
  }
  // The sun, and the moon with its real phase. Both a little larger than life.
  sky += vec3(60.0, 50.0, 36.0) * smoothstep(0.99985, 0.99995, toSun) * (1.0 - cloud) * step(-0.02, sunAt.z);
  float toMoon = dot(ray, moonAt);
  if (toMoon > 0.9998 && czm_xMoon.w > 0.0) {
    vec3 off = (ray - moonAt * toMoon) / 0.0105;
    float r = length(off);
    if (r < 1.0) {
      vec3 n = off - moonAt * sqrt(1.0 - r * r);
      float seas = 0.72 + 0.4 * noise2(off.xy * 2.6 + off.z * 1.7 + 8.0);
      sky += vec3(1.0, 0.94, 0.82) * (0.02 + 1.3 * smoothstep(-0.03, 0.25, dot(n, sunAt))) * seas * czm_xMoon.w * (1.0 - cloud * 0.9) * smoothstep(1.0, 0.94, r);
    }
  }
  sky += vec3(0.25, 0.26, 0.28) * pow(max(toMoon, 0.0), 160.0) * czm_xMoon.w * 0.25 * czm_xNight;
  if (czm_xFlash > 0.05 && up > 0.0) {
    // The stroke itself: a crooked line from the clouds to the roofs, with a side branch.
    float turn = mod(atan(ray.y, ray.x) - czm_xBolt + 9.42478, 6.28318) - 3.14159;
    float crook = (noise2(vec2(up * 16.0, czm_xBolt * 40.0)) - 0.5) * 0.17 + (noise2(vec2(up * 60.0, czm_xBolt * 90.0)) - 0.5) * 0.05;
    float branch = crook + max(0.34 - up, 0.0) * 0.55 * step(up, 0.34);
    float stroke = smoothstep(0.0045, 0.0, abs(turn - crook)) + 0.6 * smoothstep(0.003, 0.0, abs(turn - branch)) * step(0.1, up);
    sky += vec3(2.2, 2.4, 3.0) * (stroke * step(up, 0.62) + 0.10 * exp(-abs(turn - crook) * 9.0)) * czm_xFlash;
  }
  return sky;
}

// How much of something so far away is lost in the air, and how much in the mist in which the city ends.
// That way nothing is seen to appear or vanish. Where one comes for a tower, its top is no further away than its foot.
vec2 lostAt(float away, vec3 ray) {
  float air = (1.0 - exp(-max(away - 20.0, 0.0) * 0.0011)) * 0.5 * min(1.0, 2000.0 / range);
  float thick = czm_xFog * 0.030 + czm_xRain * 0.0035 + czm_xFlakes * 0.006;
  float mist = smoothstep(0.40, 0.96, away * mix(1.0, max(sqrt(1.0 - ray.z * ray.z), 0.6), towers) / range);
  return vec2(1.0 - (1.0 - air) * exp(-away * thick), mist);
}

// The sky with what covers some of a pixel: the edge of a thing that goes on next to it, or else glass or steam.
// Here and wherever else only some pixels need an answer, textures are read with textureLod. On Windows, the other way
// makes the driver work out the whole branch for every pixel, and in this case that was the sky with all its clouds.
vec3 covered(vec3 sky, vec3 color, vec2 uv, vec2 pixel, vec3 ray, float ahead) {
  vec3 more = color - behind.rgb, whole = vec3(0.0);
  if (dot(more, more) < 3e-5) return sky;
  float most = 0.002, away = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 at = uv + pixel * (i < 2 ? vec2(float(i) * 2.0 - 1.0, 0.0) : vec2(0.0, float(i) * 2.0 - 5.0));
    float depth = textureLod(depthTexture, at, 0.0).r;
    if (depth == 1.0) continue;
    vec3 next = textureLod(colorTexture, at, 0.0).rgb - behind.rgb;
    if (dot(next, next) < most) continue;
    most = dot(next, next);
    whole = next;
    away = metres(depth) / ahead;
  }
  if (away == 0.0) {
    vec3 here = kept(color), empty = kept(behind.rgb) + 1e-5;
    // In front of houses, the air also takes some of the glass.
    return mix(sky * min(here / empty, 1.0) + max(here - empty, 0.0), sky, lostAt(60.0, ray).x);
  }
  vec2 lost = lostAt(away, ray);
  return mix(sky, kept(behind.rgb + whole), clamp(dot(more, whole) / most, 0.0, 1.0) * (1.0 - lost.x) * (1.0 - lost.y * lost.y));
}

// Rings that raindrops make on water.
vec2 rings(vec2 p, float size) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = p / size + float(i) * 13.7, at = floor(q);
    float pick = hash2(at + float(i) * 5.0);
    float turn = czm_xTime * 1.5 + pick * 9.0;
    vec2 middle = 0.3 + 0.4 * vec2(hash2(at + floor(turn) * 3.1), hash2(at + 7.7 + floor(turn) * 1.7));
    vec2 off = fract(q) - middle;
    float far = length(off), age = fract(turn);
    sum += off / max(far, 1e-3) * sin((far - age * 0.45) * 34.0) * smoothstep(0.09, 0.0, abs(far - age * 0.45)) * (1.0 - age) * smoothstep(0.0, 0.1, far);
  }
  return sum;
}

vec2 onScreen(vec3 q) {
  vec4 clip = czm_projection * vec4(q, 1.0);
  return clip.w <= 0.0 ? vec2(-1.0) : clip.xy / clip.w * 0.5 + 0.5;
}
// What a wet street or water shows: the picture itself, upside down.
vec3 mirror(vec3 light, float shine, vec3 eye, vec3 rayEC, float away) {
  vec2 p = vec2(dot(eye, czm_xEast), dot(eye, czm_xNorth)) + czm_xPlayer.xy;
  bool water = shine > 0.95;
  float t = czm_xTime;
  vec2 tilt = water
    ? (vec2(noise2(p * 0.8 + t * 0.3), noise2(p * 0.8 + 31.7 - t * 0.27)) - 0.5) * 0.11 + (vec2(noise2(p * 3.3 - t * 0.8), noise2(p * 3.3 + 17.3 + t * 0.7)) - 0.5) * 0.07
    : (vec2(noise2(p * 5.0), noise2(p * 5.0 + 9.1)) - 0.5) * 0.05 * (1.0 - shine);
  if (czm_xRain > 0.02 && away < 11.0) tilt += rings(p, 0.34) * 0.075 * min(czm_xRain * 1.4, 1.0) * smoothstep(0.3, 0.8, shine) * smoothstep(11.0, 3.0, away);
  tilt /= 1.0 + away * 0.06;
  vec3 n = normalize(czm_xUp + czm_xEast * tilt.x + czm_xNorth * tilt.y);
  vec3 way = reflect(rayEC, n);
  // Far away, waves would send it down into the water.
  way = normalize(way + czm_xUp * max(0.012 - dot(way, czm_xUp), 0.0));
  float rise = dot(way, czm_xUp);
  float share = clamp(0.03 + 1.25 * pow(1.0 - max(dot(-rayEC, n), 0.0), 4.2), 0.0, 0.94) * shine;
  vec3 seen = (skyLight(max(dot(way, czm_xUp), 0.02)) + lampsAt(p + vec2(dot(way, czm_xEast), dot(way, czm_xNorth)) * 5.0, 2.0) * 0.40) * EXPOSED;
  // A film of water on stones spreads what it mirrors, a pool does not.
  float exact = smoothstep(0.45, 0.85, shine);
  // Longer steps for what is further away, so that they get as far as the houses.
  float stride = (0.24 + 0.024 * away) * (1.0 + 0.16 * (hash2(gl_FragCoord.xy) - 0.5) * (1.0 - exact)), s = 0.05;
  vec2 at = vec2(-1.0);
  bool found = false, outside = false;
  for (int i = 0; i < 20; i++) {
    if (float(i) >= mirrorSteps) break;
    s += stride;
    vec3 q = eye + way * s;
    at = onScreen(q);
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) { outside = true; break; }
    float there = textureLod(depthTexture, at, 0.0).r, behind = -q.z - metres(there);
    // Not in the sky, which is not painted yet. And wide water is not quite level, but must not find itself.
    if (there < 1.0 && behind > 0.0 && behind < stride * 1.6 + 0.5 && (!water || s * rise > 0.35)) { found = true; break; }
    stride *= 1.34;
  }
  if (found) {
    // Somewhere between this step and the last.
    float low = water ? min(max(s - stride, 0.35 / rise), s) : s - stride, high = s;
    for (int k = 0; k < 4; k++) {
      float mid = 0.5 * (low + high);
      vec3 q = eye + way * mid;
      if (-q.z > metres(textureLod(depthTexture, onScreen(q), 0.0).r)) high = mid; else low = mid;
    }
    at = onScreen(eye + way * high);
  } else if (!outside) {
    // Beyond the last step things are so far away that only the direction counts.
    at = onScreen(eye + way * 400.0);
    found = at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0 && textureLod(depthTexture, at, 0.0).r < 1.0;
  }
  if (found && textureLod(depthTexture, at, 0.0).r < 1.0) {
    vec3 there = kept(textureLod(colorTexture, at, 0.0).rgb);
    if (exact < 1.0) {
      vec3 wide = vec3(0.0);
      for (int k = -2; k <= 2; k++) wide += textureLod(glowTexture, at + vec2(0.0, float(k) * 0.022), 0.0).rgb;
      there = mix(min(wide * 0.2, 3.0) + there * 0.12, there, exact);
    }
    float inside = smoothstep(0.0, 0.06, at.x) * smoothstep(1.0, 0.94, at.x) * smoothstep(1.0, 0.92, at.y);
    seen = mix(seen, there, inside);
  }
  return mix(light, seen, share);
}

// Drops or flakes on a few cylinders around the camera, nearest first.
float falling(vec3 ray, float away, bool snow) {
  float flat_ = max(length(ray.xy), 0.12), turn = atan(ray.y, ray.x) / 6.28318, sum = 0.0;
  for (int i = 0; i < 4; i++) {
    float layer = float(i), r = snow ? 1.3 + 2.2 * layer : 1.6 + 2.8 * layer;
    float far = r / flat_;
    if (far > away) break;
    // From below a roof, one sees it fall outside.
    if (underRoof(czm_xPlayer + ray * far) > 0.5) continue;
    float columns = floor(r * 6.28318 / (snow ? 0.34 : 0.13));
    float height = ray.z * far;
    float speed = snow ? 1.15 + 0.2 * layer : 8.5 + layer;
    float tall = snow ? 0.34 : 1.3;
    vec2 q = vec2(turn * columns, (height + czm_xTime * speed) / tall);
    q.x += (snow ? 0.8 * sin(q.y * 0.9 + layer) : 1.0) * height * czm_xWind * (snow ? 1.2 : 2.2);
    vec2 at = floor(q), f = fract(q);
    at.x = mod(at.x, columns);
    float pick = hash2(at + layer * 91.0);
    if (snow) {
      vec2 off = f - 0.5 - 0.28 * (vec2(fract(pick * 31.0), fract(pick * 87.0)) - 0.5) * 2.0;
      float size = 0.045 + 0.06 * fract(pick * 57.0);
      sum += step(pick, 0.22 + 0.5 * czm_xFlakes) * smoothstep(size, size * 0.3, length(off)) * 0.85;
    } else {
      // As fine as the pixels allow, also right in front of the eyes.
      float middle = 0.2 + 0.6 * fract(pick * 31.0), wide = i == 0 ? 0.026 : 0.05 + 0.02 * layer;
      sum += step(pick, 0.25 + 0.6 * czm_xRain) * smoothstep(wide, 0.0, abs(f.x - middle)) * smoothstep(0.0, 0.05, f.y) * smoothstep(0.42, 0.12, f.y) * (0.52 - 0.07 * layer);
    }
  }
  return sum * smoothstep(0.98, 0.8, abs(ray.z));
}

// How much of the light from around gets here. The small picture is read with care, or edges would have a rim.
float cornerAt(vec2 uv, float away) {
  vec2 q = uv * vec2(textureSize(cornerTexture, 0)) - 0.5, f = fract(q);
  ivec2 at = ivec2(floor(q)), last = textureSize(cornerTexture, 0) - 1;
  float sum = 0.0, all = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    vec2 t = texelFetch(cornerTexture, clamp(at + o, ivec2(0), last), 0).rg, near = mix(1.0 - f, f, vec2(o));
    float w = (near.x * near.y + 0.01) * max(1.0 - abs(t.g * ${FAR.toFixed(1)} - away) / (0.05 * away + 0.05), 0.002);
    sum += t.r * w;
    all += w;
  }
  return sum / all;
}

${LENS}

// How a camera makes a picture of light: dark things keep their shapes, and bright ones turn white slowly.
// This is the middle between two well-known curves: one is soft in the lights, the other deep in the shadows.
vec3 developed(vec3 light) {
  light *= 1.4;
  // Strong colours lose some of their strength in bright light, as on film.
  light = mat3(0.842479, 0.042328, 0.042376, 0.078434, 0.878469, 0.078434, 0.079224, 0.079166, 0.879143) * light;
  vec3 x = clamp((log2(max(light, 1e-6)) + 12.47393) / 16.5, 0.0, 1.0), xx = x * x, xxxx = xx * xx;
  vec3 a = 15.5 * xxxx * xx - 40.14 * xxxx * x + 31.96 * xxxx - 6.868 * xx * x + 0.4298 * xx + 0.1191 * x - 0.00232;
  a = mat3(1.196879, -0.052897, -0.052972, -0.098021, 1.151903, -0.098043, -0.099030, -0.098961, 1.151074) * a;
  vec3 b = light * (2.51 * light + 0.03) / (light * (2.43 * light + 0.59) + 0.14);
  b = mat3(1.196879, -0.052897, -0.052972, -0.098021, 1.151903, -0.098043, -0.099030, -0.098961, 1.151074) * pow(b, vec3(0.4545));
  vec3 color = pow(clamp(0.5 * (a + b), 0.0, 1.0), vec3(1.06));
  return mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.08);
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec3 drops = czm_xLens > 0.01 ? dropsAt(uv) : vec3(0.0);
  uv = clamp(uv + drops.xy, 0.001, 0.999);
  vec2 pixel = 1.0 / czm_viewport.zw;
  vec4 here = texture(colorTexture, uv);
  vec3 color = here.rgb;
  // Sharpens a little, but never beyond the range of the pixels next to it.
  vec3 a = texture(colorTexture, uv + vec2(pixel.x, 0.0)).rgb, b = texture(colorTexture, uv - vec2(pixel.x, 0.0)).rgb;
  vec3 c = texture(colorTexture, uv + vec2(0.0, pixel.y)).rgb, d = texture(colorTexture, uv - vec2(0.0, pixel.y)).rgb;
  vec3 low = min(color, min(min(a, b), min(c, d))), high = max(color, max(max(a, b), max(c, d)));
  vec3 light = kept(clamp(color + (color * 4.0 - a - b - c - d) * 0.15, low, high));

  vec4 far = czm_inverseProjection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 rayEC = normalize(far.xyz / far.w);
  vec3 ray = toLocal(rayEC);
  sunAt = toLocal(czm_sunDirectionEC);
  moonAt = toLocal(czm_moonDirectionEC);
  float depth = texture(depthTexture, uv).r;
  bool open = depth >= 1.0;
  vec3 eye = open ? vec3(0.0) : rayEC * (metres(depth) / -rayEC.z);
  float away = open ? 1e5 : length(eye);
  vec3 glow = texture(glowTexture, uv).rgb;

  if (corners > 0.0 && away < ${FAR.toFixed(1)}) {
    // Where the sun shines, or a lamp is on, little of the light comes from around.
    float strong = smoothstep(0.35, 1.3, max(light.r, max(light.g, light.b)));
    light *= mix(1.0, cornerAt(uv, metres(depth)), corners * (1.0 - 0.75 * strong));
  }

  // The ground writes how much it shines where others write how opaque they are. Less than half is for lamps.
  float shine = open || here.a < 0.47 ? 0.0 : clamp((1.0 - here.a) * 2.0, 0.0, 1.0);
  if (shine > 0.02 && mirrorSteps > 0.0 && away < range) light = mirror(light, shine, eye, rayEC, away);

  vec3 haze = mix(czm_xHorizon, czm_xGlow, 0.35 * pow(max(dot(ray, sunAt), 0.0), 6.0) * step(-0.12, sunAt.z)) * 0.94 * EXPOSED;
  vec2 lost = open ? vec2(0.0, 1.0) : lostAt(away, ray);
  light = mix(light, haze + glow * 0.12 * czm_xNight, lost.x);
  if (lost.y > 0.0) {
    vec3 sky = skyAt(ray);
    // Towers would look like glass if the clouds behind them were seen too early.
    if (!open) sky = mix(bare, sky, smoothstep(0.55, 1.0, lost.y));
    sky *= EXPOSED;
    float thick = max(czm_xFog, 0.7 * czm_xFlakes);
    if (thick > 0.0) sky = mix(sky, haze, thick * mix(0.75, 1.0, pow(1.0 - max(ray.z, 0.0), 2.0)));
    if (open) sky = covered(sky, color, uv, pixel, ray, -rayEC.z);
    light = mix(light, sky, lost.y * lost.y);
  }
  if (czm_xRain > 0.02) light = mix(light, haze * 1.2 + 0.03 + glow * 0.6, min(falling(ray, away, false), 1.0) * 0.5 * min(1.0, 0.4 + czm_xRain));
  if (czm_xFlakes > 0.02) light = mix(light, czm_xSky * 1.35 * EXPOSED + glow * 0.4, min(falling(ray, away, true), 1.0) * 0.9);
  // A lens spreads light, and so does wet air.
  light = mix(light, glow, mix(0.045, 0.07 + 0.10 * czm_xFog + 0.03 * czm_xRain, czm_xNight) + 0.30 * min(drops.z, 1.0));
  if (czm_xBreath > 0.0) light = mix(light, (czm_xSky * 0.9 + czm_xSun * 0.12) * EXPOSED + glow * 0.5, 0.42 * breathAt(v_textureCoordinates));
  // It also lets less of it through to the corners.
  vec2 off = (uv - 0.5) * vec2(1.0, 0.8);
  light *= 1.0 - 0.45 * dot(off, off);

  // At full resolution this is the last step, see screen.ts.
  vec3 picture = developed(light);
  out_FragColor = vec4(czm_xFine < 1.0 ? picture : grainy(picture), 1.0);
}
`;
