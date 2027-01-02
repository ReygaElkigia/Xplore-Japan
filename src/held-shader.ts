import type { CustomShader } from "cesium";
import { CANOPY, RIB, Skin } from "./held-shapes";
import { labels } from "./labels";
import type { Light } from "./mesh";
import { movingShader, RAISED, sheet } from "./shaders";

/**
 * How things in the hand move: u_state says how far the umbrella is open, how bright the torch is, and how wet
 * the umbrella is, each from 0 to 1.
 */
const MOVE = /* glsl */ `
v_local = p;
vec2 stuff = vsInput.attributes.texCoord_1, spot = vsInput.attributes.texCoord_0;
if (floor(stuff.x + 0.5) == ${Skin.drip}.0) {
  // A drop gathers at the end of a rib, and falls.
  float turn = czm_xTime * (0.55 + 0.4 * fract(spot.x * 5.3)) + spot.x * 7.0, t = fract(turn);
  float far = max(t - 0.45, 0.0) * 1.35 / (0.55 + 0.4 * fract(spot.x * 5.3));
  p.z += (spot.y - 1.0) * 0.05 * min(far * 3.0, 1.0) - 4.9 * far * far;
  // Not every time, and not once the umbrella is dry.
  if (u_state.z < 0.15 || u_state.x < 0.9 || fract(sin(floor(turn) * 12.9 + spot.x * 78.2) * 43758.5) > 0.3 + 0.7 * czm_xRain) p = vec3(0.0, 0.0, -9.0);
} else if (stuff.y > 0.5 && u_state.x < 1.0) {
  // What folds up lies along the stick.
  vec2 way = normalize(p.xy + 1e-6);
  vec3 shut = vec3(way * (0.008 + 0.014 * smoothstep(0.0, 0.5, spot.y)), ${CANOPY.top.toFixed(3)} - spot.y);
  float open_ = u_state.x;
  p = mix(shut, p, open_);
  p.xy *= 1.0 + 0.35 * open_ * (1.0 - open_);
  n = normalize(mix(vec3(way, 0.1), n, open_));
}
`;

const SOLID = /* glsl */ `
${RAISED}
float line_(float x, float low, float high) {
  float e = fwidth(abs(x - 0.5)) * 0.75 + 0.001;
  return smoothstep(low - e, low + e, x) * (1.0 - smoothstep(high - e, high + e, x));
}
float close_(float x) { return 1.0 - smoothstep(0.25, 0.7, fwidth(x)); }
vec3 held(FragmentInput fsInput, vec3 toEye, inout vec3 nEC, inout float gloss) {
  float stuff = floor(fsInput.attributes.texCoord_1.x + 0.5), extra = fsInput.attributes.texCoord_1.y;
  vec2 s = fsInput.attributes.texCoord_0;
  vec3 c = pow(fsInput.attributes.color_0.rgb, vec3(2.2)), p = v_local;
  weathered = 0.0;
  switch (int(stuff)) {
    case ${Skin.gloss}: { gloss = 0.6; return c; }
    case ${Skin.metal}: {
      // It shows the sky above and the street below, a little blurred.
      vec3 bounce = reflect(-toEye, nEC);
      float up = dot(bounce, czm_xUp) + 0.22 * (noise(bounce * 3.0) - 0.5);
      gloss = 0.9;
      return c * mix(0.30, 1.35, smoothstep(-0.35, 0.55, up)) * (0.92 + 0.16 * noise(p * vec3(900.0, 900.0, 40.0)));
    }
    case ${Skin.rubber}: {
      // Small diamonds, for a good grip.
      vec2 q = vec2(s.x + s.y, s.x - s.y) * 420.0;
      float shown = close_(q.x), k = max(abs(fract(q.x) - 0.5), abs(fract(q.y) - 0.5));
      nEC = raised(nEC, -0.0005 * smoothstep(0.36, 0.5, k) * shown);
      gloss = 0.22;
      return c * mix(0.9, 1.0 - 0.45 * smoothstep(0.38, 0.5, k), shown);
    }
    case ${Skin.label}: { gloss = 0.45; return pow(texture(u_labels, s, log2(czm_xFine)).rgb, vec3(2.2)); }
    case ${Skin.rice}: {
      // Grains that stick together, with dark gaps between them.
      vec3 q = p * vec3(210.0, 260.0, 170.0);
      q += 1.3 * vec3(noise(p * 130.0), noise(p * 130.0 + 7.0), noise(p * 130.0 + 13.0));
      float near_ = 9.0;
      vec3 at = floor(q);
      for (int i = 0; i < 27; i++) {
        vec3 o = at + vec3(i % 3 - 1, (i / 3) % 3 - 1, i / 9 - 1);
        near_ = min(near_, length((q - o - 0.5 - 0.35 * (vec3(hash3(o), hash3(o + 31.0), hash3(o + 57.0)) - 0.5)) * vec3(1.0, 1.0, 0.72)));
      }
      float grain_ = 1.0 - smoothstep(0.15, 0.85, near_);
      nEC = raised(nEC, 0.0018 * grain_);
      gloss = 0.30;
      glowing = c * czm_xSky * 0.07;
      return c * (0.66 + 0.34 * grain_);
    }
    case ${Skin.seaweed}: {
      float fibre = noise(p * vec3(300.0, 900.0, 260.0)) * 0.6 + noise(p * 1400.0) * 0.4;
      nEC = raised(nEC, 0.0004 * fibre);
      gloss = 0.22;
      return c * (0.55 + 0.9 * fibre);
    }
    case ${Skin.crust}: {
      // Baked: darker where it is high, with fine pores.
      float pores = noise(p * 700.0), cloud = noise(p * 60.0);
      vec3 color = c * (0.80 + 0.22 * cloud + 0.14 * pores);
      float high = 0.0003 * pores;
      gloss = 0.16;
      if (extra > 2.5) {
        // Wafer: a net of ridges.
        vec2 q = vec2(s.x + s.y, s.x - s.y) * 62.0;
        float ridge = max(smoothstep(0.32, 0.46, abs(fract(q.x) - 0.5)), smoothstep(0.32, 0.46, abs(fract(q.y) - 0.5)));
        color *= 0.72 + 0.42 * ridge;
        high += 0.0011 * ridge;
      } else if (extra > 1.5) {
        // A fish: round scales, a line behind its head, an eye and a mouth.
        vec2 q = vec2(p.y, -p.z) / vec2(0.0125, 0.0095);
        q.x += 0.5 * mod(floor(q.y), 2.0);
        float scale = smoothstep(0.62, 0.42, length(vec2(fract(q.x) - 0.5, fract(q.y) * 0.8)));
        float head = p.z - 0.030 + 6.0 * p.y * p.y;
        float body = smoothstep(0.002, -0.002, head) * smoothstep(-0.030, -0.022, p.z);
        float gill = exp(-pow(head / 0.0016, 2.0)), eye = length(vec2(p.y + 0.009, p.z - 0.046));
        float ring = exp(-pow((eye - 0.0052) / 0.0011, 2.0)), mouth = exp(-pow((p.z - 0.0585 - 9.0 * p.y * p.y) / 0.0011, 2.0)) * step(abs(p.y), 0.013);
        color *= 1.0 - 0.30 * body * (1.0 - scale) - 0.45 * max(gill, max(ring, mouth));
        color = mix(color, vec3(0.055, 0.02, 0.012), smoothstep(0.0034, 0.0026, eye));
        high += 0.0009 * body * scale - 0.0010 * max(gill, max(ring, mouth));
      } else if (extra > 0.5) {
        // Melon bread: a crust of sugar, cut into squares.
        vec2 q = vec2(s.x + s.y, s.x - s.y) * 62.0;
        float cut = max(smoothstep(0.40, 0.49, abs(fract(q.x) - 0.5)), smoothstep(0.40, 0.49, abs(fract(q.y) - 0.5)));
        color *= (1.0 - 0.38 * cut) * (0.94 + 0.20 * step(0.82, hash3(floor(p * 1500.0))));
        high -= 0.0012 * cut;
      } else {
        color *= 0.86 + 0.24 * smoothstep(0.02, -0.02, p.x);
        gloss = 0.42;
      }
      nEC = raised(nEC, high);
      return color;
    }
    case ${Skin.cream}: { gloss = 0.38; glowing = c * czm_xSky * 0.10; nEC = raised(nEC, 0.0003 * noise(p * 500.0)); return c * 0.95; }
    case ${Skin.screen}: {
      // Phones shine as bright as the day needs.
      vec3 shown = pow(texture(czm_xScreen, s).rgb, vec3(2.2));
      gloss = 0.35;
      glowing = shown * mix(0.62 * max(czm_xSky.g, 0.3) / 0.67 + 0.22, 0.30, czm_xNight);
      return shown * 0.12;
    }
    case ${Skin.lens}: {
      // The lamp and its mirror, behind glass.
      float r = length(s) / 0.0189;
      gloss = 0.9;
      vec3 cup = c * (0.22 + 0.5 * smoothstep(-0.6, 0.6, dot(reflect(-toEye, nEC), czm_xUp) + 0.4 * sin(r * 16.0)));
      glowing = vec3(1.0, 0.94, 0.80) * u_state.y * (1.6 + 5.0 * exp(-r * r * 7.0));
      glare = u_state.y * exp(-r * r * 2.0);
      return mix(cup, vec3(0.75, 0.62, 0.16), smoothstep(0.26, 0.22, r));
    }
    case ${Skin.dough}: {
      float crumbs = noise(p * 640.0) * 0.6 + noise(p * 1500.0) * 0.4;
      nEC = raised(nEC, (extra > 0.5 ? 0.0005 : 0.00016) * crumbs);
      gloss = extra > 0.5 ? 0.04 : 0.24;
      glowing = c * czm_xSky * 0.06;
      return c * (0.88 + 0.12 * crumbs);
    }
    case ${Skin.paper}: { nEC = raised(nEC, 0.0005 * noise(p * 90.0) + 0.0001 * noise(p * 900.0)); return c * (0.86 + 0.14 * noise(p * vec3(500.0, 500.0, 90.0))); }
    case ${Skin.sauce}: {
      gloss = 0.85;
      if (extra < 0.5) { nEC = raised(nEC, 0.0009 * noise(p * 330.0)); return c * (0.7 + 0.6 * noise(p * 330.0)); }
      // White lines and green powder on top.
      float white = smoothstep(0.74, 0.86, sin(p.x * 480.0 + p.y * 190.0 + 1.5 * noise(p * 90.0))), green = step(0.80, noise(p * 900.0)) * step(0.35, noise(p * 120.0));
      gloss *= 1.0 - 0.7 * max(white, green);
      return mix(mix(c, vec3(0.80, 0.74, 0.56), white), vec3(0.06, 0.15, 0.03), green);
    }
  }
  return c;
}
`;

const CLEAR = /* glsl */ `
// A drop is a small lens: what is below shines at its top, and what is above at its bottom.
vec3 lens_(vec2 at, float up) { return mix(czm_xBounce * 0.10, czm_xSky * 1.15 + 0.03, smoothstep(-0.55, 0.75, at.y * up + 0.35 * at.x)); }
vec3 seeThrough(FragmentInput fsInput, vec3 toEye, inout vec3 nEC, inout float gloss, inout float seen) {
  float stuff = floor(fsInput.attributes.texCoord_1.x + 0.5), extra = fsInput.attributes.texCoord_1.y;
  vec2 s = fsInput.attributes.texCoord_0;
  vec3 c = pow(fsInput.attributes.color_0.rgb, vec3(2.2));
  float flat_ = 1.0 - max(dot(nEC, toEye), 0.0);
  weathered = 0.0;
  if (stuff == ${Skin.drip}.0) {
    seen = 0.62;
    glowing = lens_(vec2(0.0, 1.0 - 2.0 * s.y), 1.0);
    return vec3(0.0);
  }
  if (stuff == ${Skin.bottle}.0) {
    bool full = v_local.z < extra;
    float pale = smoothstep(0.45, 0.75, min(c.r, min(c.g, c.b)));
    gloss = 1.0;
    if (extra < -1.0) { seen = 0.8; return vec3(0.7); }
    if (full) {
      // Tea lets the light through, but not one's view.
      seen = mix(0.90, 0.34, pale) + 0.1 * flat_;
      glowing = c * (czm_xSky * 0.30 + czm_xSun * 0.22 * pow(max(dot(-toEye, czm_lightDirectionEC), 0.0), 2.0));
      return c * 0.75;
    }
    seen = 0.12 + 0.5 * pow(flat_, 2.2) + 0.35 * smoothstep(0.0022, 0.0008, abs(v_local.z - extra - 0.001));
    return vec3(0.75, 0.80, 0.84);
  }
  // The film of the umbrella: the flatter one looks at it, the more it shines. The seam at its edge is thick.
  gloss = 0.75;
  float t = s.x / ${((Math.PI * 2) / CANOPY.ribs).toFixed(4)}, across = s.x * ${(RIB * 1.5).toFixed(3)} * sin(s.y / ${(RIB * 1.5).toFixed(3)});
  float edge = ${RIB.toFixed(4)} * (1.0 - 0.22 * t * (1.0 - t)) - s.y;
  vec3 folds = normalize(nEC + 0.10 * (vec3(noise(vec3(across * 26.0, s.y * 9.0, extra * 90.0)), noise(vec3(across * 24.0, s.y * 8.0, extra * 90.0 + 5.0)), 0.5) - 0.5));
  float spark = pow(max(dot(reflect(-toEye, folds), czm_lightDirectionEC), 0.0), 70.0) + 0.35 * pow(max(dot(-toEye, czm_lightDirectionEC), 0.0), 24.0);
  seen = 0.09 + 0.55 * pow(flat_, 2.4) + min(0.55, spark * dot(czm_xSun, vec3(0.3)));
  glowing = czm_xSun * spark * 0.5;
  seen = max(seen, 0.38 * smoothstep(0.0075, 0.0060, edge) + 0.30 * smoothstep(0.0016, 0.0006, abs(edge - 0.0072)));
  vec3 color = c;
  float wet = u_state.z, panel = floor((extra - 1.0) * 10.0 + 0.5) * 17.0;
  if (wet > 0.02) {
    vec3 shine = vec3(0.0);
    float drop = 0.0;
    // Drops of two sizes that stay where they fell, until others take them along.
    for (int k = 0; k < 2; k++) {
      float size = k == 0 ? 0.0105 : 0.0052;
      vec2 q = vec2(across, s.y) / size + float(k) * 7.7, at = floor(q), f = fract(q) - 0.5;
      float a = hash(dot(at, vec2(12.7, 31.1)) + panel), b = hash(a * 57.0 + at.x);
      float age = fract(czm_xTime * (0.03 + 0.05 * b) + a), r = (0.13 + 0.30 * b * b) * smoothstep(0.0, 0.06, age) * smoothstep(1.0, 0.93, age);
      vec2 off = (f - (vec2(a, b) - 0.5) * 0.45) / max(r, 0.01);
      float here = step(1.0 - 0.75 * wet, hash(b * 91.0 + float(k))) * smoothstep(1.0, 0.82, length(off));
      if (here > drop) { drop = here; shine = lens_(off, -1.0); }
    }
    // Others run down to the edge, and leave a trail of small ones.
    float lane = across / 0.021 + panel, which = floor(lane), a = hash(which * 3.7 + 1.0), way = fract(czm_xTime * (0.10 + 0.22 * a) + a * 7.0);
    float head = way * (${RIB.toFixed(3)} + 0.16) - 0.02, x = (fract(lane) - 0.5) * 0.021 - 0.0035 * sin(s.y * 45.0 + a * 40.0), y = s.y - head;
    if (a < 0.30 + 0.6 * czm_xRain * wet) {
      vec2 off = vec2(x, y * (y > 0.0 ? 1.0 : 0.62)) / 0.0036;
      float here = smoothstep(1.0, 0.82, length(off));
      if (here > drop) { drop = here; shine = lens_(off, -1.0); }
      float trail = step(y, 0.0) * smoothstep(-0.16, -0.01, y);
      vec2 small = vec2(x, (fract(s.y / 0.0085 + a) - 0.5) * 0.0085) / (0.0019 * trail + 1e-5);
      here = smoothstep(1.0, 0.7, length(small)) * step(0.02, trail);
      if (here > drop) { drop = here; shine = lens_(small, -1.0); }
    }
    // Where one lands, a ring spreads for a moment.
    if (czm_xRain * (1.0 - czm_xRoofed) > 0.03) {
      vec2 q = vec2(across, s.y) / 0.034, at = floor(q);
      float a = hash(dot(at, vec2(5.3, 91.7)) + panel), turn = czm_xTime * (1.2 + 1.5 * a) + a * 9.0, age = fract(turn), on = step(hash(floor(turn) * 1.7 + a * 31.0), 0.10 + 0.5 * czm_xRain);
      float far = length(fract(q) - 0.35 - 0.3 * vec2(hash(floor(turn) + a), hash(floor(turn) * 3.1 + a))) * 0.034;
      seen = max(seen, 0.6 * on * smoothstep(0.0022, 0.0, abs(far - 0.055 * age)) * smoothstep(0.22, 0.0, age));
    }
    seen = mix(seen, 0.66, drop);
    glowing = mix(glowing, shine, drop);
    color = mix(color, vec3(0.0), drop);
    gloss *= 1.0 - 0.6 * drop;
  }
  return color * 0.85;
}
`;

/** An umbrella that is open, a torch that is off, and no rain. */
const own: Record<string, Light> = { u_state: [1, 0, 0] };

/** For everything one cannot see through. */
export const heldShader = (): CustomShader => movingShader({ move: MOVE, own, helpers: SOLID, color: "held(fsInput, toEye, nEC, gloss)", more: { u_labels: sheet(labels().toDataURL()) } });
/** For the clear plastic of the umbrella and of bottles. */
export const clearShader = (): CustomShader => movingShader({ move: MOVE, own, helpers: CLEAR, color: "seeThrough(fsInput, toEye, nEC, gloss, material.alpha)", clear: true });
