import { Cartesian3, type Clock, Material, Matrix4, PixelDatatype, PostProcessStage, PostProcessStageComposite, PostProcessStageSampleMode, Sampler, type Scene, TextureMagnificationFilter, TextureMinificationFilter, Transforms } from "cesium";
import { Daylight } from "./daylight";
import { NOISE, WALKED } from "./ground-light";
import type { Options } from "./settings";
import { GROUND as HEIGHTS, LAMPLIGHT, lookFrom, SKY } from "./shaders";
import { shared } from "./shared";
import { Weather } from "./weather";

/** What is bright enough to shine beyond its own edges. Runs on a quarter of the width and height. */
const BRIGHT = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;
void main() {
  ivec2 size = textureSize(colorTexture, 0);
  ivec2 at = ivec2(v_textureCoordinates * vec2(size)) - 2;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 c = texelFetch(colorTexture, clamp(at + ivec2(i & 3, i >> 2), ivec2(0), size - 1), 0);
    // Lamps are far brighter than a screen can show. They say so in place of how opaque they are.
    float lamp = c.a < 0.47 ? 1.0 - c.a / 0.45 : 0.0;
    sum += c.rgb * (smoothstep(mix(0.94, 0.60, czm_xNight), mix(1.05, 0.98, czm_xNight), max(c.r, max(c.g, c.b))) + 26.0 * lamp);
  }
  out_FragColor = vec4(min(sum / 16.0, vec3(7.0)), 1.0);
}
`;
const blur = (across: boolean) => /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;
void main() {
  vec2 one = ${across ? "vec2(1.0, 0.0)" : "vec2(0.0, 1.0)"} / vec2(textureSize(colorTexture, 0));
  vec3 sum = texture(colorTexture, v_textureCoordinates).rgb * 0.16;
  for (int i = 0; i < 4; i++) {
    float far = float(i) * 2.0 + 1.5;
    float part = i == 0 ? 0.16 : i == 1 ? 0.12 : i == 2 ? 0.09 : 0.05;
    sum += (texture(colorTexture, v_textureCoordinates + one * far).rgb + texture(colorTexture, v_textureCoordinates - one * far).rgb) * part;
  }
  out_FragColor = vec4(sum, 1.0);
}
`;

/** Last step of every frame on foot: sky, air, rain, reflections on wet streets and colour. */
const LOOK = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform sampler2D glowTexture;
uniform float range;
uniform float towers;
uniform float mirrorSteps;
in vec2 v_textureCoordinates;
${SKY}
${LAMPLIGHT}
${NOISE}
// Here directions are east, north and up.
vec3 toLocal(vec3 v) { return vec3(dot(v, czm_xEast), dot(v, czm_xNorth), dot(v, czm_xUp)); }
vec3 sunAt, moonAt;
vec3 screen(vec3 light) { return pow(max(light, 0.0), vec3(0.4545)); }
float metres(float depth) {
  vec2 f = czm_currentFrustum;
  return f.x * f.y / (f.y - depth * (f.y - f.x));
}

float cloudCover(vec2 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 5; i++) { sum += size * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; size *= 0.5; }
  return sum;
}

float starAt(vec3 ray) {
  vec3 q = ray * 150.0, at = floor(q);
  float pick = hash2(at.xy + at.z * 57.0);
  vec3 off = fract(q) - 0.5 - 0.3 * (vec3(fract(pick * 71.0), fract(pick * 133.0), fract(pick * 217.0)) - 0.5);
  return step(0.984, pick) * smoothstep(0.30, 0.0, length(off)) * (0.25 + 0.75 * fract(pick * 977.0));
}

// In linear light. Leaves the sky without its clouds in bare.
vec3 bare;
vec3 skyAt(vec3 ray) {
  float up = max(ray.z, 0.0);
  float toSun = max(dot(ray, sunAt), 0.0);
  vec3 sky = mix(czm_xHorizon, czm_xZenith, pow(up, 0.55));
  float low = pow(1.0 - up, 5.0);
  float side = 0.5 + 0.5 * dot(normalize(ray.xy + 1e-5), normalize(sunAt.xy + 1e-5));
  sky = mix(sky, czm_xGlow, clamp(low * pow(side, 4.0) * 0.55, 0.0, 1.0) * step(sunAt.z, 0.35) * (1.0 - smoothstep(0.12, 0.35, sunAt.z)));
  sky += czm_xGlow * (pow(toSun, 9.0) * 0.16 + pow(toSun, 90.0) * 0.45);
  bare = sky;
  float cloud = 0.0;
  if (up > 0.012) {
    vec2 p = ray.xy / (up + 0.12) * 1.3 + czm_xTime * (0.003 + 0.010 * czm_xWind) * vec2(1.0, 0.3) + 3.0;
    float cover = cloudCover(p);
    float edge = mix(0.68, 0.22, czm_xCloud);
    cloud = smoothstep(edge, edge + 0.15, cover) * smoothstep(0.012, 0.16, up);
    cloud = mix(cloud, 1.0, smoothstep(0.7, 1.0, czm_xCloud) * 0.8);
    float thick = smoothstep(edge + 0.04, edge + 0.42, cloudCover(p + 0.14 * normalize(sunAt.xy + 1e-5)));
    vec3 lit = czm_xSky * 0.62 + czm_xSun * 0.40 * step(-0.02, sunAt.z) + czm_xGlow * (0.10 + 0.55 * pow(toSun, 3.0)) * step(sunAt.z, 0.3);
    vec3 dim = czm_xSky * 0.72 + czm_xGlow * 0.10 * pow(toSun, 3.0);
    vec3 grey = mix(lit, dim, thick) * mix(1.0, 0.62 + 0.38 * smoothstep(0.75, 0.3, cover), smoothstep(0.6, 1.0, czm_xCloud));
    cloud *= 0.93;
    if (czm_xStars > 0.01) sky += starAt(ray) * czm_xStars * vec3(0.8, 0.88, 1.0) * smoothstep(0.03, 0.3, up);
    sky = mix(sky, grey, cloud);
  }
  // The sun, and the moon with its real phase. Both a little larger than life.
  sky += vec3(6.0, 5.0, 3.6) * smoothstep(0.99985, 0.99995, toSun) * (1.0 - cloud) * step(-0.02, sunAt.z);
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
vec3 mirror(vec3 color, float shine, vec3 eye, vec3 rayEC, float away) {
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
  vec3 seen = skyLight(max(dot(way, czm_xUp), 0.02)) * 0.8 + lampsAt(p + vec2(dot(way, czm_xEast), dot(way, czm_xNorth)) * 5.0, 2.0) * 0.40;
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
    // Not in the sky, which is still black here. And wide water is not quite level, but must not find itself.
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
    vec3 there = pow(textureLod(colorTexture, at, 0.0).rgb, vec3(2.2));
    // Lamps are brighter than a screen can show, so their mirror image is still white.
    there *= 1.0 + 1.6 * czm_xNight * smoothstep(0.55, 1.0, max(there.r, max(there.g, there.b)));
    if (exact < 1.0) {
      vec3 wide = vec3(0.0);
      for (int k = -2; k <= 2; k++) wide += textureLod(glowTexture, at + vec2(0.0, float(k) * 0.022), 0.0).rgb;
      there = mix(min(pow(wide * 0.2, vec3(1.6)) * 1.7, 1.6) + there * 0.12, there, exact);
    }
    float inside = smoothstep(0.0, 0.06, at.x) * smoothstep(1.0, 0.94, at.x) * smoothstep(1.0, 0.92, at.y);
    seen = mix(seen, there, inside);
  }
  vec3 base = pow(color, vec3(2.2));
  return screen(mix(base, seen, share));
}

// Drops or flakes on a few cylinders around the camera, nearest first.
float falling(vec3 ray, float away, bool snow) {
  float flat_ = max(length(ray.xy), 0.12), turn = atan(ray.y, ray.x) / 6.28318, sum = 0.0;
  for (int i = 0; i < 4; i++) {
    float layer = float(i), r = snow ? 1.3 + 2.2 * layer : 1.6 + 2.8 * layer;
    float far = r / flat_;
    if (far > away) break;
    float columns = floor(r * 6.28318 / (snow ? 0.34 : 0.13));
    float height = ray.z * far;
    float speed = snow ? 1.15 + 0.2 * layer : 8.5 + layer;
    float tall = snow ? 0.34 : 2.4;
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
      float middle = 0.2 + 0.6 * fract(pick * 31.0), wide = 0.05 + 0.02 * layer;
      sum += step(pick, 0.25 + 0.6 * czm_xRain) * smoothstep(wide, 0.0, abs(f.x - middle)) * smoothstep(0.0, 0.05, f.y) * smoothstep(0.42, 0.12, f.y) * (0.6 - 0.09 * layer);
    }
  }
  return sum * smoothstep(0.98, 0.8, abs(ray.z));
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec2 pixel = 1.0 / czm_viewport.zw;
  vec4 here = texture(colorTexture, uv);
  vec3 color = here.rgb;
  // Sharpens a little, but never beyond the range of the pixels next to it.
  vec3 a = texture(colorTexture, uv + vec2(pixel.x, 0.0)).rgb, b = texture(colorTexture, uv - vec2(pixel.x, 0.0)).rgb;
  vec3 c = texture(colorTexture, uv + vec2(0.0, pixel.y)).rgb, d = texture(colorTexture, uv - vec2(0.0, pixel.y)).rgb;
  vec3 low = min(color, min(min(a, b), min(c, d))), high = max(color, max(max(a, b), max(c, d)));
  color = clamp(color + (color * 4.0 - a - b - c - d) * 0.15, low, high);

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

  // The ground writes how much it shines where others write how opaque they are. Less than half is for lamps.
  float shine = open || here.a < 0.47 ? 0.0 : clamp((1.0 - here.a) * 2.0, 0.0, 1.0);
  if (shine > 0.02 && mirrorSteps > 0.0 && away < range) color = mirror(color, shine, eye, rayEC, away);

  vec3 haze = mix(czm_xHorizon, czm_xGlow, 0.35 * pow(max(dot(ray, sunAt), 0.0), 6.0) * step(-0.12, sunAt.z)) * 0.94;
  // The city ends where the mist is thick, so nothing is seen to appear or vanish.
  // Where one comes for a tower, its top is no further away than its foot.
  float mist = open ? 1.0 : smoothstep(0.40, 0.96, away * mix(1.0, max(sqrt(1.0 - ray.z * ray.z), 0.6), towers) / range);
  if (!open) {
    float air = (1.0 - exp(-max(away - 30.0, 0.0) * 0.0009)) * 0.5 * min(1.0, 2000.0 / range);
    float thick = czm_xFog * 0.030 + czm_xRain * 0.0035 + czm_xFlakes * 0.006;
    air = 1.0 - (1.0 - air) * exp(-away * thick);
    color = mix(color, screen(haze + glow * 0.25 * czm_xNight), air);
  }
  if (mist > 0.0) {
    vec3 sky = skyAt(ray);
    // Towers would look like glass if the clouds behind them were seen too early.
    if (!open) sky = mix(bare, sky, smoothstep(0.55, 1.0, mist));
    float lost = max(czm_xFog, 0.7 * czm_xFlakes);
    if (lost > 0.0) sky = mix(sky, haze, lost * mix(0.75, 1.0, pow(1.0 - max(ray.z, 0.0), 2.0)));
    color = mix(color, screen(sky), mist);
  }
  if (czm_xRain > 0.02) {
    float drops = falling(ray, away, false);
    color += drops * (screen(czm_xHorizon) * 0.34 + 0.03 + glow * 0.8) * min(1.0, 0.4 + czm_xRain);
  }
  if (czm_xFlakes > 0.02) color = mix(color, min(screen(czm_xSky * 1.35) + glow * 0.6, 1.0), min(falling(ray, away, true), 1.0) * 0.9);
  color += glow * mix(0.35, 0.95 + 0.5 * czm_xFog + 0.25 * czm_xRain, czm_xNight) * (1.0 - color * 0.65);

  color = clamp(color, 0.0, 1.0);
  color = mix(color, color * color * (3.0 - 2.0 * color), 0.35);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(grey), color, 1.18 - 0.12 * czm_xRain);
  // Hides the steps in smooth gradients such as the sky.
  color += (hash2(gl_FragCoord.xy + 7.0) - 0.5) / 255.0;
  out_FragColor = vec4(color, 1.0);
}
`;

/**
 * Light, wetness and grain for the ground up close, finer than the painted tiles. The tiles
 * say in their alpha what a spot is made of, see SURFACE in ground.worker.ts.
 */
const GROUND = /* glsl */ `
float surfaceKind = 1.0;
${WALKED}
czm_material czm_getMaterial(czm_materialInput materialInput) { return czm_getDefaultMaterial(materialInput); }
vec2 leaning(ivec2 at) { return texelFetch(czm_xGround, at, 0).ba; }
// A wall of fitted stones along rivers and around castles.
vec3 stoneWall(vec2 p, float high, vec2 face) {
  vec2 q = vec2(abs(face.x) > abs(face.y) ? p.y : p.x, high) / vec2(1.25, 0.66);
  q += 0.55 * vec2(noise2(q * 0.9), noise2(q * 0.9 + 7.0));
  q.x += 0.5 * mod(floor(q.y), 2.0) + 0.6 * hash2(vec2(floor(q.y), 3.0));
  q += 0.22 * vec2(noise2(q * 2.3), noise2(q * 2.3 + 7.0));
  vec2 at = floor(q), f = fract(q);
  float joint = min(min(f.x, 1.0 - f.x) * 1.8, min(f.y, 1.0 - f.y));
  float pick = hash2(at), close = 1.0 - smoothstep(0.3, 0.9, max(fwidth(q.x), fwidth(q.y)));
  float tone = mix(0.86, (0.70 + 0.40 * pick) * mix(0.42, 1.0, smoothstep(0.02, 0.13, joint)), close) * (0.84 + 0.32 * noise2(q * 4.0));
  return mix(vec3(0.66, 0.62, 0.55), vec3(0.58, 0.58, 0.56), step(0.6, fract(pick * 7.3))) * tone * (0.86 + 0.28 * noise2(vec2(q.x * 0.21, q.y * 0.07)));
}
vec4 walkedGround(vec4 painted, vec3 eye, vec3 nEC) {
  // In a second turn over the same piece of land, only what has a photo of its own there counts.
  if (painted.a == 0.0) discard;
  vec2 p = vec2(dot(eye, czm_xEast), dot(eye, czm_xNorth)) + czm_xPlayer.xy;
  float steep = 0.0;
  vec3 flat_ = normalize(cross(dFdx(eye), dFdy(eye)));
  flat_ *= dot(flat_, eye) > 0.0 ? -1.0 : 1.0;
  vec2 face = vec2(dot(flat_, czm_xEast), dot(flat_, czm_xNorth)), way = face;
  // The finest pieces of the terrain are our own, and do not say which way they face.
  vec2 q = (p - czm_xGroundAt.xy) / ${HEIGHTS.step}.0;
  if (min(q.x, q.y) > 0.0 && max(q.x, q.y) < ${HEIGHTS.cells - 1}.0) {
    ivec2 i = ivec2(q);
    vec2 f = fract(q);
    vec2 lean = (mix(mix(leaning(i), leaning(i + ivec2(1, 0)), f.x), mix(leaning(i + ivec2(0, 1)), leaning(i + ivec2(1, 1)), f.x), f.y) * 255.0 - 128.0) / 127.0;
    nEC = normalize(czm_xEast * lean.x + czm_xNorth * lean.y + czm_xUp * sqrt(max(0.05, 1.0 - dot(lean, lean))));
    steep = length(lean);
    way = lean;
    // Next to a wall it knows the height only every few metres.
    if (steep > length(face) + 0.12) {
      nEC = flat_;
      steep = length(face);
    }
  } else {
    // The upright edges of a piece hide gaps, and have to look like the ground they hang from.
    if (dot(nEC, flat_) < 0.8 && dot(flat_, czm_xUp) > 0.25) nEC = flat_;
  }
  float water = 1.0 - smoothstep(0.55, 0.65, surfaceKind);
  float bank = (1.0 - smoothstep(0.70, 0.75, surfaceKind)) * smoothstep(0.20, 0.32, length(face));
  // The pieces of land have upright edges, which hide gaps and show as thin lines. Far away, the ground is too rough to have walls.
  bank *= smoothstep(0.08, 0.14, dot(flat_, czm_xUp)) * (1.0 - smoothstep(260.0, 340.0, length(eye)));
  water *= 1.0 - bank;
  float asphalt = (1.0 - smoothstep(0.83, 0.87, surfaceKind)) * smoothstep(0.70, 0.75, surfaceKind);
  float hard = 1.0 - smoothstep(0.93, 0.97, surfaceKind);
  // Lawns turn to straw in winter.
  float winter = max(1.0 - czm_xSeason.x, 0.35 * czm_xSeason.y);
  float level = dot(painted.rgb, vec3(0.34, 0.50, 0.16));
  painted.rgb = mix(painted.rgb, vec3(1.18, 1.03, 0.68) * level, 0.62 * winter * (1.0 - hard) * smoothstep(0.01, 0.09, painted.g - max(painted.r, painted.b)));
  // Where a car park or a road is cut into a slope, a wall of concrete holds the earth.
  float wall = smoothstep(0.42, 0.55, steep) * asphalt;
  if (wall > 0.0) {
    painted.rgb = mix(painted.rgb, vec3(0.60, 0.59, 0.56) * (0.80 + 0.26 * noise2(p * 0.9) + 0.14 * noise2(p * 7.0)), wall);
    asphalt *= 1.0 - wall;
  }
  if (bank > 0.0) {
    // The lower part is dark from the water.
    painted.rgb = mix(painted.rgb, stoneWall(p, dot(eye, czm_xUp) + czm_xPlayer.z, way) * mix(0.86, 1.0, smoothstep(0.50, 0.65, surfaceKind)), bank);
    nEC = normalize(mix(nEC, flat_, bank));
  }
  if (water > 0.5) nEC = czm_xUp;
  // Grass and low bushes hold the ground on a steep slope.
  float wild = smoothstep(mix(0.17, 0.27, hard), mix(0.30, 0.42, hard), steep + 0.10 * (noise2(p * 0.55) - 0.5)) * (1.0 - water) * (1.0 - asphalt) * (1.0 - wall) * (1.0 - bank);
  if (wild > 0.0) {
    float tuft = noise2(p * 1.7) * 0.5 + noise2(p * 6.1) * 0.3 + noise2(p * 23.0) * 0.2;
    vec3 grass = mix(mix(vec3(0.27, 0.37, 0.16), vec3(0.50, 0.62, 0.32), tuft), mix(vec3(0.40, 0.35, 0.21), vec3(0.72, 0.65, 0.44), tuft), 0.7 * winter);
    painted.rgb = mix(painted.rgb, grass, wild);
    hard *= 1.0 - wild;
  }
  // The painted colours are those of a spring morning.
  vec4 light = walkedLight(pow(painted.rgb, vec3(2.2)) / 1.42, p, eye, nEC, grains(p, asphalt) * (1.0 - water), asphalt, hard, water, 0.0, 0.0);
  return vec4(pow(light.rgb, vec3(0.4545)), light.a);
}
`;

/** Light, sky, air and ground detail for the view on foot. */
export class Atmosphere {
  readonly daylight: Daylight;
  readonly weather = new Weather();
  private readonly east = new Cartesian3(1, 0, 0);
  private readonly north = new Cartesian3(0, 1, 0);
  private readonly up = new Cartesian3(0, 0, 1);
  private readonly origin = new Cartesian3();
  private readonly look: PostProcessStageComposite;
  private readonly ground: Material;
  private range = 240;
  private towers = false;
  private steps = 12;
  private sunShadows: Options["shadows"] = "soft";
  private coming = false;

  constructor(
    private readonly scene: Scene,
    clock: Clock,
  ) {
    this.daylight = new Daylight(scene, clock);
    // Lamps need numbers beyond 1. The glow is dimmer where the graphics chip has none.
    const { halfFloatingPointTexture, colorBufferHalfFloat } = scene.context;
    const pixelDatatype = halfFloatingPointTexture && colorBufferHalfFloat ? PixelDatatype.HALF_FLOAT : PixelDatatype.UNSIGNED_BYTE;
    const small = { textureScale: 0.25, sampleMode: PostProcessStageSampleMode.LINEAR, pixelDatatype };
    const glow = new PostProcessStageComposite({
      name: "xplore_glow",
      stages: [
        new PostProcessStage({ name: "xplore_bright", fragmentShader: BRIGHT, ...small }),
        new PostProcessStage({ name: "xplore_blur_x", fragmentShader: blur(true), ...small }),
        new PostProcessStage({ name: "xplore_blur_y", fragmentShader: blur(false), ...small }),
      ],
    });
    this.look = new PostProcessStageComposite({
      name: "xplore_look",
      inputPreviousStageTexture: false,
      stages: [
        glow,
        new PostProcessStage({
          name: "xplore_air",
          fragmentShader: LOOK,
          uniforms: { glowTexture: "xplore_glow", range: () => this.range, towers: () => (this.towers ? 1 : 0), mirrorSteps: () => (shared.wet > 0.02 || this.water ? this.steps : 0) },
        }),
      ],
    });
    this.look.enabled = false;
    scene.postProcessStages.add(this.look);
    this.ground = new Material({ fabric: { type: "XploreGround", source: GROUND }, translucent: false });

    // No light, no shadows: then there is no need to draw the city once more for them.
    const { shadowMap } = scene;
    const draw = shadowMap.update;
    shadowMap.update = (state) => {
      draw.call(shadowMap, state);
      if (!this.daylight.shadows) shadowMap._outOfView = true;
    };
  }

  /** Whether there is water nearby that mirrors the city. */
  water = true;

  /** On the way to a place: what loads now is made for the light that comes. */
  prepare(): void {
    this.coming = true;
    this.shadows = this.sunShadows;
    const { globe } = this.scene;
    if (globe.material === this.ground) return;
    globe.material = this.ground;
    const { sources } = globe._surfaceShaderSet.baseFragmentShaderSource;
    const last = sources.length - 1;
    // Cesium knows no light on the ground but the sun's, so ours goes in between.
    for (const [from, to] of [
      ["color = alphaBlend(materialColor, color);", "color = walkedGround(color, v_positionEC, normalize(v_normalEC));"],
      ["    float alpha = value.a;", "    if (textureAlpha > 0.0) surfaceKind = value.a;\n    float alpha = 1.0;"],
    ]) {
      if (!sources[last].includes(from)) throw new Error(`Cesium's ground shader changed: ${from}`);
      sources[last] = sources[last].replace(from, to);
    }
  }

  /** Sets everything up around the place where the player arrives. With `towers`, tall things stand out of the mist. */
  enter(at: Cartesian3, range: number, towers: boolean): void {
    this.range = range;
    this.towers = towers;
    const { east, north, up } = this;
    const frame = Transforms.eastNorthUpToFixedFrame(at);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_X, east);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Y, north);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Z, up);
    Cartesian3.clone(at, this.origin);
    this.look.enabled = true;
    this.cover(false);
    this.shadows = this.sunShadows;
    this.weather.arrive(this.daylight);
    this.update(0);
  }

  /** Metres east and north of the spot where the player arrived. */
  place(lon: number, lat: number): [number, number] {
    const away = Cartesian3.subtract(Cartesian3.fromDegrees(lon, lat), this.origin, new Cartesian3());
    return [Cartesian3.dot(away, this.east), Cartesian3.dot(away, this.north)];
  }

  set shadows(kind: Options["shadows"]) {
    this.sunShadows = kind;
    const { shadowMap } = this.scene;
    shadowMap.enabled = kind !== "off" && (this.look.enabled || this.coming);
    const size = kind === "sharp" ? 4096 : 2048;
    if (shadowMap.size !== size) shadowMap.size = size;
  }

  /** How exact the mirror images on wet streets are. 0 for none. */
  set mirrors(steps: number) {
    this.steps = steps;
  }

  /** How far one can see, in metres. */
  set view(range: number) {
    this.range = range;
  }

  /** Cesium's own sky. The look paints over it. */
  private cover(show: boolean): void {
    const { skyBox, skyAtmosphere, sun, moon } = this.scene;
    for (const part of [skyBox, skyAtmosphere, sun, moon]) if (part) part.show = show;
  }

  exit(): void {
    this.look.enabled = this.coming = false;
    this.cover(true);
    this.scene.globe.material = undefined;
    this.scene.shadowMap.enabled = false;
    this.weather.leave();
    this.daylight.morning();
  }

  private readonly moved = new Cartesian3();
  private readonly smooth = new Sampler({ minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR });
  /** To be called for every frame, after the camera has moved. */
  update(dt: number): void {
    if (!this.look.enabled) return;
    const { camera, postProcessStages } = this.scene;
    shared.time = (performance.now() / 1000) % 3600; // A whole number of rounds for the traffic lights.
    this.weather.update(dt);
    this.daylight.update(dt, this.up);
    // Measured from where the player arrived, because numbers the size of the
    // Earth are too coarse for grains of asphalt.
    Cartesian3.subtract(camera.positionWC, this.origin, this.moved);
    Cartesian3.fromElements(Cartesian3.dot(this.moved, this.east), Cartesian3.dot(this.moved, this.north), Cartesian3.dot(this.moved, this.up), shared.player);
    shared.player.z += 1.65;
    const view = camera.viewMatrix;
    Matrix4.multiplyByPointAsVector(view, this.east, shared.east);
    Matrix4.multiplyByPointAsVector(view, this.north, shared.north);
    Matrix4.multiplyByPointAsVector(view, this.up, shared.up);
    lookFrom(view);
    // The glow is a small picture, and would show as blocks without this.
    const glow = postProcessStages.getOutputTexture("xplore_glow");
    if (glow && glow.sampler !== this.smooth) glow.sampler = this.smooth;
  }
}
