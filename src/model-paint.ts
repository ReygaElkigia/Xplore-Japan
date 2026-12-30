/** Colours and patterns of our own models, by the numbers in `Stuff`. The sheet holds pictures and writing. */
export const MODEL = /* glsl */ `
float line(float x, float low, float high) {
  float e = fwidth(x) * 0.75 + 0.001;
  return smoothstep(low - e, low + e, x) * (1.0 - smoothstep(high - e, high + e, x));
}
// 1 up close, 0 where a pattern of this size would only flicker.
float near(float x) { return 1.0 - smoothstep(0.25, 0.7, fwidth(x)); }

vec3 model(FragmentInput fsInput, inout float gloss) {
  vec2 s = fsInput.attributes.texCoord_0;
  float stuff = floor(fsInput.attributes.texCoord_1.x + 0.5);
  float extra = fsInput.attributes.texCoord_1.y;
  vec3 p = fsInput.attributes.positionMC;
  vec3 c = pow(fsInput.attributes.color_0.rgb, vec3(2.2));
  vec3 worn = c * (0.90 + 0.14 * noise(p * 1.3) + 0.06 * noise(p * 9.0));

  if (stuff == 1.0) {
    // Round tiles over flat ones, running down the roof.
    vec2 q = vec2(s.x / 0.34, s.y / 0.42);
    float t = fract(q.x);
    float rounded = t < 0.44 ? 0.72 + 0.62 * sin(t / 0.44 * 3.1416) : 0.50 + 0.22 * abs(t - 0.72) / 0.28;
    float step_ = 0.80 + 0.20 * smoothstep(0.0, 0.22, fract(q.y));
    float piece = 0.93 + 0.14 * hash(floor(q.x) * 3.1 + floor(q.y) * 17.0);
    gloss = 0.12;
    return worn * mix(0.84, rounded * mix(1.0, step_ * piece, near(q.y)), near(q.x));
  }
  if (stuff == 2.0) {
    // Rafters under the eaves, with yellow ends.
    float q = s.x / 0.42;
    float bar = line(fract(q), 0.22, 0.78);
    vec3 wood = s.y < 0.14 ? vec3(0.80, 0.52, 0.07) : c;
    return mix(mix(vec3(0.42, 0.36, 0.28), c, 0.5), mix(c * 0.32, wood, bar), near(q));
  }
  if (stuff == 3.0) {
    float q = s.x / 0.17;
    float bar = line(fract(q), 0.25, 0.75);
    return mix(c * 0.62, mix(vec3(0.02, 0.022, 0.02), c, bar), near(q));
  }
  if (stuff == 4.0) return pow(texture(u_sheet, s).rgb, vec3(2.2));
  if (stuff == 5.0) {
    vec2 q = s / vec2(1.2, 0.6);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    float slab = line(fract(q.x), 0.012, 0.988) * line(fract(q.y), 0.025, 0.975);
    return worn * mix(0.95, mix(0.62, 0.92 + 0.14 * hash(floor(q.x) + floor(q.y) * 31.0), slab), near(q.y));
  }
  if (stuff == 6.0) { gloss = 0.7; return worn; }
  if (stuff == 7.0) {
    // The round ends of the tiles along the edge of a roof.
    vec2 q = vec2(fract(s.x / 0.34) - 0.22, (s.y - 0.13) / 0.34);
    float e = fwidth(s.x / 0.34) + 0.01;
    float disc = 1.0 - smoothstep(0.24 - e, 0.24 + e, length(q));
    return mix(c * 0.75, mix(c * 0.45, c * 1.35, disc), near(s.x / 0.34));
  }
  if (stuff == 8.0) {
    // Boxes, bags and souvenirs on display.
    vec2 q = s / vec2(0.24, 0.19);
    vec2 at = floor(q);
    float pick = hash(at.x * 5.3 + at.y * 91.7 + floor(p.x + p.y) * 0.37);
    vec3 box = pick < 0.2 ? vec3(0.60, 0.05, 0.04) : pick < 0.38 ? vec3(0.78, 0.66, 0.42) : pick < 0.52 ? vec3(0.80, 0.36, 0.05)
             : pick < 0.64 ? vec3(0.07, 0.17, 0.36) : pick < 0.76 ? vec3(0.09, 0.26, 0.13) : pick < 0.9 ? vec3(0.82, 0.79, 0.72) : vec3(0.52, 0.16, 0.30);
    float label = line(fract(q.x), 0.28, 0.72) * line(fract(q.y), 0.30, 0.62);
    box = mix(box, pick < 0.52 ? vec3(0.85, 0.80, 0.66) : vec3(0.70, 0.12, 0.07), label * step(0.35, fract(pick * 7.0)));
    float gap = line(fract(q.x), 0.05, 0.95) * line(fract(q.y), 0.03, 0.90);
    return mix(vec3(0.38, 0.27, 0.17), mix(vec3(0.10, 0.06, 0.04), box, gap), near(q.x)) * 1.15;
  }
  if (stuff == 9.0) {
    // Paper lanterns, with a little light coming through.
    float rib = p.z * extra;
    float fold = 0.80 + 0.26 * sin(fract(rib) * 3.1416);
    return pow(texture(u_sheet, s).rgb, vec3(2.2)) * mix(0.97, fold, near(rib)) * 1.22;
  }
  if (stuff == 10.0) {
    vec2 q = s / vec2(1.05, 1.15);
    float frame = line(fract(q.x), 0.07, 0.93) * line(fract(q.y), 0.06, 0.94);
    float inner = line(fract(q.x), 0.12, 0.88) * line(fract(q.y), 0.11, 0.89);
    return worn * mix(0.88, mix(1.0, mix(0.55, 0.86, inner), frame), near(q.x));
  }
  if (stuff == 11.0) {
    float q = s.y / 0.09;
    return worn * mix(0.9, 0.72 + 0.34 * fract(q), near(q));
  }
  if (stuff == 12.0) {
    // Dry stone walls: blocks of all sizes, fitted without mortar.
    vec2 q = s / vec2(1.25, 0.85);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    q += 0.22 * vec2(noise(vec3(q * 1.3, 1.0)), noise(vec3(q * 1.3, 7.0)));
    vec2 at = floor(q), f = fract(q);
    float shade = 0.72 + 0.5 * hash(at.x * 3.7 + at.y * 53.0);
    float joint = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    float gap = smoothstep(0.02, 0.10, joint);
    vec3 rock = c * shade * (0.86 + 0.28 * noise(p * 4.0));
    rock = mix(rock, rock * vec3(1.1, 1.0, 0.85), hash(at.x + at.y * 9.0));
    return mix(c * 0.9, rock * mix(0.35, 1.0, gap), near(q.y));
  }
  if (stuff == 13.0) {
    // Weathered boards, one over the other.
    float q = s.y / 0.32;
    float post = line(fract(s.x / 0.95), 0.0, 0.06);
    return worn * mix(0.85, mix(0.55, 1.1, smoothstep(0.0, 0.25, fract(q))) * (0.85 + 0.3 * hash(floor(q))) * (1.0 + 0.5 * post), near(q));
  }
  if (stuff == 14.0) {
    vec2 q = s / vec2(0.44, 0.15);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    float brick = line(fract(q.x), 0.03, 0.97) * line(fract(q.y), 0.08, 0.92);
    vec3 clay = c * (0.80 + 0.36 * hash(floor(q.x) * 1.7 + floor(q.y) * 31.0));
    return mix(c * 0.96, mix(vec3(0.42, 0.36, 0.31), clay, brick), near(q.y)) * (0.92 + 0.12 * noise(p * 0.8));
  }
  if (stuff == 15.0) {
    vec2 q = s / vec2(0.5, 0.32);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    float piece = 0.80 + 0.35 * hash(floor(q.x) * 1.3 + floor(q.y) * 57.0);
    gloss = 0.15;
    return c * mix(0.95, piece * mix(0.6, 1.0, smoothstep(0.0, 0.2, fract(q.y))), near(q.y));
  }
  if (stuff == 16.0) {
    // Panes in white frames. One pane is as wide and high as the picture coordinates say.
    vec2 f = fract(s);
    float glass = line(f.x, 0.06, 0.94) * line(f.y, 0.05, 0.95);
    gloss = glass * 0.9;
    vec3 behind = mix(vec3(0.05, 0.08, 0.12), vec3(0.11, 0.17, 0.23), f.y);
    return mix(c * 0.7, mix(c, behind, glass), near(max(s.x, s.y)));
  }
  if (stuff == 17.0) {
    // Leaves or blossom: light and dark tufts.
    float tuft = noise(p * 3.1) * 0.6 + noise(p * 9.0) * 0.4;
    // Gaps between the twigs, as long as they are large enough to see.
    float fine = noise(p * 7.3) * 0.6 + noise(p * 17.0) * 0.4;
    if (fine < 0.40 * near(p.z * 7.0)) discard;
    return c * (0.55 + 0.95 * tuft);
  }
  if (stuff == 23.0) {
    // Thinner than a pixel in the distance, where they would break up into dots.
    if (length(fsInput.attributes.positionEC) > 34.0 + 30.0 * hash(floor(p.x * 0.05) + floor(p.y * 0.05) * 7.0)) discard;
    return c;
  }
  if (stuff == 18.0) return c * 1.7;
  if (stuff == 19.0) { gloss = 0.8; return c; }
  if (stuff == 20.0) {
    // A video screen: extra pictures below each other, one after the other.
    float turn = czm_frameNumber / 420.0 + floor(s.x * 4.0) * 0.37 + floor(s.y * 2.0) * 0.61;
    float shown = floor(turn), wipe = smoothstep(0.0, 0.07, fract(turn));
    float which = mod(shown + step(wipe, fract(s.x * 4.0)) * (extra - 1.0), extra);
    vec2 at = vec2(s.x, s.y - which * 0.125);
    vec2 dots = s * vec2(2048.0, 2048.0) / 3.0;
    float led = 1.0 - 0.18 * near(dots.x) * step(0.7, max(fract(dots.x), fract(dots.y)));
    return pow(textureGrad(u_sheet, at, dFdx(s), dFdy(s)).rgb, vec3(2.0)) * 1.55 * led;
  }
  if (stuff == 21.0) { gloss = 1.0; return c * 0.35; }
  if (stuff == 22.0) return pow(texture(u_sheet, s).rgb, vec3(2.2)) * 1.35;
  return worn;
}
`;
