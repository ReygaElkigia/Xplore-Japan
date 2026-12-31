import { LAMPLIGHT } from "./shaders";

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
    vec2 q = p * mix(70.0, 95.0, asphalt), at = floor(q), f = fract(q) - 0.5;
    float pick = hash2(at);
    vec2 off = f - 0.35 * (vec2(fract(pick * 17.0), fract(pick * 41.0)) - 0.5);
    float stone = smoothstep(0.46, 0.20, length(off));
    grain += ((pick - 0.42) * stone * 1.1 - (1.0 - stone) * 0.22) * near * mix(0.35, 0.85, asphalt);
    slope = off * stone * near * mix(0.25, 0.9, asphalt);
    grain += (hash2(floor(p * 420.0)) - 0.5) * 0.35 * close;
  }
  return vec3(slope, grain);
}

// Light on the ground, with rain and snow. Low spots are where the rain gathers. The colour
// is linear light, and the alpha says how much it mirrors.
vec4 walkedLight(vec3 color, vec2 p, vec3 eye, vec3 nEC, vec3 grain, float asphalt, float hard, float water, float low, float polish) {
  color *= clamp(1.0 + grain.z, 0.35, 1.9);
  // Water first makes the ground dark, then stands in the hollows.
  float wet = czm_xWet * (1.0 - water) * mix(0.35, 1.0, hard);
  float pool = 0.0;
  if (wet > 0.01 && hard > 0.1) {
    float hollow = noise2(p * 0.42 + 5.0) * 0.6 + noise2(p * 1.35) * 0.28 + noise2(p * 4.6) * 0.12 + low;
    float level = mix(0.80, 0.50, czm_xWet);
    pool = smoothstep(level, level + 0.07, hollow) * smoothstep(0.25, 0.7, czm_xWet) * hard;
  }
  color *= mix(1.0, 0.50, wet) * (1.0 - 0.35 * pool);
  if (water > 0.0) color = mix(color, color * vec3(0.30, 0.42, 0.46), water * 0.75);

  // Snow lies thinner where cars and people have been, and earlier up on a mountain.
  float snow = 0.0;
  float lies = max(czm_xSnow, 1.15 * clamp((dot(eye, czm_xUp) + czm_xPlayer.z - czm_xSnowline.x) * czm_xSnowline.y, 0.0, 1.0) * step(200.0, length(eye)));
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
  vec3 soft = (dome * 0.86 + lampsAt(p, 0.0)) * (1.0 - 0.88 * below);
  vec3 shade = usedTo(color * soft);
  vec3 light = shade + color * czm_xSun * sun;
  // Small stones and wet ground glint against a low sun.
  float near = 1.0 - smoothstep(3.0, 13.0, length(eye));
  float glint = pow(max(dot(reflect(normalize(eye), n), czm_lightDirectionEC), 0.0), mix(14.0, 120.0, max(wet, polish)));
  light += czm_xSun * glint * (0.04 * near + 0.5 * wet + 0.35 * polish) * step(0.001, sun);
  skyShare = pow(clamp(dot(shade, vec3(1.0)) / max(dot(light, vec3(1.0)), 1e-5), 0.0, 1.0), 0.4545);
  float shine = max(water, max(wet * 0.52, pool * 0.9)) * (1.0 - snow);
  return vec4(light, 1.0 - 0.5 * shine);
}
`;
