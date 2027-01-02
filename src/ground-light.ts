import { ROOFED } from "./roofs";
import { LAMPLIGHT, SHEEN } from "./shaders";

/**
 * Clouds of noise come from a picture. To work them out takes longer for each pixel, and above all
 * for the graphics driver: with dozens of them in it, the shader of the streets took it 20 seconds.
 */
export const NOISE = /* glsl */ `
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise2(vec2 p) {
  vec2 f = fract(p);
  return textureLod(czm_xGrain, (floor(p) + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).r;
}
`;

/** What the painted ground and the streets on it have in common: grain, rain, pools, snow and light. */
export const WALKED = /* glsl */ `
// How bright this spot stays when the sun does not reach it. See castSunShadows.
float skyShare = 1.0;
${NOISE}
${LAMPLIGHT}
${SHEEN}
${ROOFED}
// Asphalt is small stones in tar, light and dark ones. Other ground has finer grains.
// Gives how they lean to the east and north, and how much lighter or darker they are.
vec3 grains(vec2 p, float asphalt) {
  // Grains smaller than a pixel would sparkle, so each size ends where the pixels get larger.
  float foot = max(length(dFdx(p)), length(dFdy(p)));
  float grain = (noise2(p * 0.35) - 0.5) * 0.16 + (noise2(p * 2.6) - 0.5) * 0.10;
  if (foot < 0.09) grain += (noise2(p * 9.0) - 0.5) * 0.24 * (1.0 - smoothstep(0.03, 0.09, foot));
  if (foot < 0.034) grain += (noise2(p * 27.0) - 0.5) * 0.30 * (1.0 - smoothstep(0.010, 0.034, foot));
  vec2 slope = vec2(0.0);
  float near = 1.0 - smoothstep(0.0035, 0.0125, foot), close = 1.0 - smoothstep(0.0010, 0.0030, foot);
  if (near > 0.0) {
    // Every other row is shifted, and no stone has the size of the next one, or they would look like a print.
    vec2 q = p * mix(70.0, 95.0, asphalt) + 0.8 * vec2(noise2(p * 31.0), noise2(p * 31.0 + 19.0));
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 at = floor(q), f = fract(q) - 0.5;
    float pick = hash2(at), wide = 0.34 + 0.24 * fract(pick * 73.0);
    vec2 off = f - 0.5 * (vec2(fract(pick * 17.0), fract(pick * 41.0)) - 0.5);
    float stone = smoothstep(wide, wide * 0.45, length(off));
    grain += ((pick - 0.42 + mix(0.1, 0.7, asphalt) * step(0.94, pick)) * stone * 1.1 - (1.0 - stone) * 0.22) * near * mix(0.5, 0.85, asphalt);
    slope = off * stone * near * mix(0.25, 0.9, asphalt);
    grain += (hash2(floor(p * 420.0)) - 0.5) * 0.35 * close;
  }
  return vec3(slope, grain);
}

// Dust, spills and the dirt of years, more of it along edges. side is how many metres one of them is away.
float grime(vec2 p, float side) {
  float cloud = noise2(p * 2.3) * 0.6 + noise2(p * 11.0) * 0.4;
  float spill = noise2(p * 1.1 + 31.0) * 0.72 + noise2(p * 6.3) * 0.28;
  return 0.75 * smoothstep(0.34, 0.0, side) * smoothstep(0.20, 0.80, cloud) + 0.30 * smoothstep(0.665, 0.70, spill) + 0.18 * smoothstep(0.30, 0.27, spill);
}
const vec3 DIRT = vec3(0.56, 0.52, 0.45);
// Cracks in tar: how open they are, and how much of them somebody has filled. old goes from 0 to 1, and foot is the size of a pixel.
vec2 cracks(vec2 p, float seed, float old, float foot) {
  float field = noise2(p * 0.9 + 3.0) * 0.62 + noise2(p * 2.7) * 0.26 + noise2(p * 9.0) * 0.12;
  float open = smoothstep(0.006 + foot, 0.0, abs(field - 0.52)) * smoothstep(0.88 - 0.34 * old, 0.96 - 0.34 * old, noise2(p * 0.17 + seed * 0.7));
  float filled = smoothstep(0.030 + foot, 0.022, abs(field - 0.44)) * smoothstep(0.86, 0.93, noise2(p * 0.13 + seed * 1.3 + 40.0));
  return vec2(open / (1.0 + foot * 90.0), filled);
}

// Light on the ground, with rain and snow. Low spots are where the rain gathers. The colour
// is linear light, and the alpha says how much it mirrors.
vec4 walkedLight(vec3 color, vec2 p, vec3 eye, vec3 nEC, vec3 grain, float asphalt, float hard, float water, float low, float polish) {
  color *= clamp(1.0 + grain.z, 0.35, 1.9);
  float high = dot(eye, czm_xUp) + czm_xPlayer.z, open = 1.0 - underRoof(vec3(p, high));
  // Water first makes the ground dark, then stands in the hollows.
  float wet = czm_xWet * (1.0 - water) * mix(0.35, 1.0, hard) * open;
  float pool = 0.0;
  if (wet > 0.01 && hard > 0.1) {
    float hollow = noise2(p * 0.42 + 5.0) * 0.6 + noise2(p * 1.35) * 0.28 + noise2(p * 4.6) * 0.12 + low;
    float level = mix(0.80, 0.50, czm_xWet);
    pool = smoothstep(level, level + 0.07, hollow) * smoothstep(0.25, 0.7, czm_xWet * open) * hard;
  }
  color *= mix(1.0, 0.50, wet) * (1.0 - 0.35 * pool);
  if (water > 0.0) color = mix(color, color * vec3(0.30, 0.42, 0.46), water * 0.75);

  // Snow lies thinner where cars and people have been, and earlier up on a mountain.
  float snow = 0.0;
  float lies = open * max(czm_xSnow, 1.15 * clamp((high - czm_xSnowline.x) * czm_xSnowline.y, 0.0, 1.0) * step(200.0, length(eye)));
  if (lies > 0.01) {
    // Far up on a mountain it lies in wide fields.
    float patch_ = mix(noise2(p * 0.8) * 0.5 + noise2(p * 3.7) * 0.3 + noise2(p * 17.0) * 0.2,
      noise2(p * 0.011) * 0.42 + noise2(p * 0.043) * 0.33 + noise2(p * 0.17) * 0.25, smoothstep(150.0, 900.0, length(eye)));
    snow = smoothstep(1.02 - lies * mix(1.35, 0.80, asphalt), 1.18 - lies * mix(1.35, 0.62, asphalt), patch_ + 0.18 + low * 0.5) * (1.0 - water) * (1.0 - 0.7 * wet);
    color = mix(color, vec3(0.62, 0.66, 0.73) * (1.0 + 0.10 * grain.z), snow);
  }

  vec3 n = normalize(nEC + (czm_xEast * grain.x + czm_xNorth * grain.y) * (1.0 - pool) * (1.0 - snow));
  float sun = max(dot(n, czm_lightDirectionEC), 0.0);
  // Walls and people around send back some of the sun, which makes the blue of the sky paler.
  vec3 dome = mix(czm_xSky, vec3(dot(czm_xSky, vec3(0.34, 0.46, 0.20))), 0.42);
  // Little light gets below cars, or between the feet of people.
  float below = textureLod(czm_xBeams, (p - czm_xBeamsAt.xy) * czm_xBeamsAt.z, 0.0).b;
  sun *= 1.0 - below * below;
  vec3 soft = (dome * 0.86 + lampsAt(p, 0.0)) * (1.0 - 0.88 * below) + torchAt(eye, n);
  vec3 shade = usedTo(color * soft);
  vec3 light = shade + color * czm_xSun * sun;
  // Streets shine against a low sun, and wet ones most of all. Concrete does less, and grass and earth hardly.
  light += czm_xSun * sheen(n, -normalize(eye), max(max(0.10 * hard, 0.85 * wet), polish)) * mix(0.12, 1.0, max(hard * mix(0.45, 1.0, max(asphalt, step(0.01, polish))), wet)) * (1.0 - below) * (1.0 - snow);
  skyShare = pow(clamp(dot(shade, vec3(1.0)) / max(dot(light, vec3(1.0)), 1e-5), 0.0, 1.0), 0.4545);
  float shine = max(water, max(wet * 0.52, pool * 0.9)) * (1.0 - snow);
  return vec4(light, 1.0 - 0.5 * shine);
}
`;
