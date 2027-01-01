import { type CustomShader, VaryingType } from "cesium";
import { Bone, Fabric, SIDE } from "./body-shape";
import { movingShader, RAISED } from "./shaders";

/** Every corner follows two bones. */
const MOVE = /* glsl */ `
vec4 hold = vsInput.attributes.hold;
int one = int(hold.x + 0.5) * 3, two = int(hold.y + 0.5) * 3;
vec4 a = mix(czm_xBones[one], czm_xBones[two], hold.z);
vec4 b = mix(czm_xBones[one + 1], czm_xBones[two + 1], hold.z);
vec4 c = mix(czm_xBones[one + 2], czm_xBones[two + 2], hold.z);
vec3 pull = vec3(0.0), shift = vec3(0.0);
if (hold.w > 0.0) {
  int palm = one < ${(3 + SIDE) * 3} ? ${Bone.hand * 3} : ${(Bone.hand + SIDE) * 3};
  shift = vec3(dot(czm_xBones[palm] - a, vec4(p, 1.0)), dot(czm_xBones[palm + 1] - b, vec4(p, 1.0)), dot(czm_xBones[palm + 2] - c, vec4(p, 1.0)));
  pull = vsInput.attributes.pull;
  a = mix(a, czm_xBones[palm], hold.w);
  b = mix(b, czm_xBones[palm + 1], hold.w);
  c = mix(c, czm_xBones[palm + 2], hold.w);
}
vec4 at = vec4(p, 1.0);
v_local = p;
v_seen = vsInput.attributes.look;
v_nail = vsInput.attributes.mark;
p = vec3(dot(a, at), dot(b, at), dot(c, at));
n = normalize(vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)));
// Skin that is pulled from one bone to another turns with that.
pull = vec3(dot(a.xyz, pull), dot(b.xyz, pull), dot(c.xyz, pull));
n = normalize(n * (1.0 + dot(pull, shift)) - pull * dot(shift, n));
`;

const HELPERS = /* glsl */ `
// 1 on a thin line at 0, as long as the line is wide enough to be seen.
float thin(float x, float wide) {
  float soft_ = max(fwidth(x), wide * 0.35);
  return (1.0 - smoothstep(wide * 0.5, wide * 0.5 + soft_, abs(x))) * min(1.0, wide * 1.6 / soft_);
}
// How much of a pattern with that many repeats per metre can still be seen.
float near(float x, float often) { return 1.0 - smoothstep(0.22, 0.55, fwidth(x) * often); }
${RAISED}
vec3 skin(inout vec3 n, inout float gloss, float open) {
  float j = v_nail.x, across = v_nail.y, up = v_nail.z;
  vec2 q = v_seen.xy; // Metres towards the thumb and along the hand
  float back = smoothstep(-0.55, 0.35, up);
  float bend = 0.0;
  // Blood shows through at the tips and the knuckles, and in the palm.
  vec3 color = mix(vec3(0.66, 0.36, 0.255), vec3(0.555, 0.305, 0.195), back);
  float knuckles = exp(-pow(j / 0.16, 2.0)) + 0.8 * exp(-pow((j - 1.0) / 0.17, 2.0)) + 0.6 * exp(-pow((j - 2.0) / 0.2, 2.0));
  color = mix(color, vec3(0.52, 0.235, 0.155), 0.42 * back * knuckles);
  color = mix(color, vec3(0.70, 0.33, 0.24), 0.45 * smoothstep(2.2, 2.9, j) * (1.0 - 0.6 * back));
  vec2 cloud = noise2(vec3(q * 95.0, up * 1.3));
  color *= 0.90 + 0.15 * cloud.x + 0.07 * noise(vec3(q * 420.0, across));
  // Veins on the back of the hand
  float vein = 1.0 - abs(2.0 * noise(vec3(q.x * 62.0 + 3.0 * cloud.y, q.y * 17.0, 2.0)) - 1.0);
  vein = smoothstep(0.88, 0.99, vein) * back * smoothstep(0.35, -0.2, j);
  color = mix(color, vec3(0.36, 0.26, 0.21), 0.22 * vein);
  bend += 0.00035 * vein;
  // Folds over the joints on top, and lines across them below
  float curve = 0.03 * across * across;
  float folds = 0.0;
  for (int k = 0; k < 4; k++) folds += thin(j - 1.0 - (float(k) - 1.5) * 0.075 + curve * (float(k) - 1.5), 0.018) * (k == 1 || k == 2 ? 1.0 : 0.6);
  for (int k = 0; k < 3; k++) folds += 0.7 * thin(j - 2.0 - (float(k) - 1.0) * 0.07 - curve, 0.018);
  folds *= back * smoothstep(1.05, 0.55, abs(across));
  float lines = (thin(j - 0.42, 0.03) + thin(j - 1.0, 0.032) + thin(j - 1.05, 0.024) + thin(j - 2.0, 0.036)) * (1.0 - back);
  // The three long lines of the palm
  float life = length(q - vec2(0.043, 0.028)) - 0.035;
  float head = q.y - 0.071 + 0.32 * (0.028 - q.x) - 2.2 * pow(max(0.028 - q.x, 0.0), 2.0) * 3.0;
  float heart = q.y - 0.0865 + 6.5 * pow(q.x - 0.012, 2.0) + 0.05 * (0.012 - q.x);
  lines += (thin(life, 0.0009) * step(q.x, 0.045) * step(0.006, q.y) + 0.8 * thin(head, 0.0008) * step(-0.026, q.x) * step(q.x, 0.030) + 0.8 * thin(heart, 0.0008) * step(-0.036, q.x) * step(q.x, 0.012)) * (1.0 - back) * step(j, 0.1);
  color *= 1.0 - 0.34 * min(folds, 1.0) - 0.36 * min(lines, 1.0);
  bend -= 0.0003 * (folds + lines);
  gloss = 0.09 + 0.05 * back;
  // The nail
  vec2 u = vec2((j - 2.58) / 0.36, across / 0.72);
  float edge = pow(abs(u.x), 4.0) + pow(abs(u.y), 4.0);
  float nail = smoothstep(1.06, 0.92, edge) * smoothstep(0.1, 0.3, up);
  if (nail > 0.0) {
    vec3 plate = mix(vec3(0.72, 0.43, 0.34), vec3(0.82, 0.62, 0.52), smoothstep(-0.62, -0.9, u.x + 0.25 * u.y * u.y));
    plate = mix(plate, vec3(0.86, 0.80, 0.70), smoothstep(0.70, 0.80, u.x - 0.12 * u.y * u.y));
    color = mix(color, plate, nail);
    gloss = mix(gloss, 0.42, nail);
  }
  color *= 1.0 - 0.30 * exp(-pow((edge - 1.05) / 0.16, 2.0)) * smoothstep(0.0, 0.3, up) * step(2.0, j);
  bend += 0.00025 * nail;
  n = raised(n, bend);
  glowing += throughSkin(color, n) * open;
  return color * mix(vec3(0.42, 0.25, 0.20), vec3(1.0), open);
}

vec3 cloth(inout vec3 n, inout float gloss, vec2 q, float extra) {
  vec3 color = u_coat;
  float bend = 0.0;
  // Woven threads, and how the cloth has faded
  float weave = sin(q.x * 5200.0) * sin(q.y * 5200.0) * near(q.y, 830.0);
  color *= 0.84 + 0.22 * noise(vec3(v_local.xy * 14.0, v_local.z * 9.0)) + 0.10 * noise(v_local * 260.0) + 0.06 * weave;
  float seam = 0.0, stitch = 0.0;
  if (extra > 0.5) {
    // The front: pockets with a zip, the seams of the shoulders and the sides
    float a = abs(q.x);
    float pocket = (a - 0.66) * 0.14 + (q.y - 1.065) * 0.42;
    float inside = step(1.0, q.y) * step(q.y, 1.135);
    seam += thin(pocket, 0.0045) * inside;
    stitch += (thin(pocket - 0.007, 0.0011) + thin(pocket + 0.007, 0.0011)) * inside;
    seam += 0.5 * thin(a - 1.62, 0.014) + 0.5 * thin(q.y - 1.392 + 0.02 * a, 0.0022);
    stitch += thin(q.y - 1.385 + 0.02 * a, 0.001) + thin(a - 0.10, 0.007) * step(0.955, q.y);
  } else {
    seam += 0.5 * thin(q.x - 0.245, 0.0022);
    stitch += thin(q.x - 0.250, 0.0011);
  }
  stitch *= 0.45 + 0.55 * step(0.35, fract((q.x + q.y) * 260.0));
  color *= 1.0 - 0.6 * min(seam, 1.0);
  color = mix(color, u_coat * 1.9 + 0.012, 0.5 * min(stitch, 1.0));
  bend -= 0.0009 * seam;
  // Small creases
  vec2 crease = noise2(vec3(v_local.xy * 46.0, v_local.z * 30.0));
  bend += 0.0011 * abs(2.0 * crease.x - 1.0) + 0.0005 * noise(v_local * 170.0);
  n = raised(n, bend);
  gloss = 0.05;
  return color;
}

vec3 denim(inout vec3 n, inout float gloss, vec2 q) {
  float a = q.x > 3.14159 ? q.x - 6.28318 : q.x;
  vec3 color = vec3(0.030, 0.043, 0.082);
  // Worn at the front of the thighs and knees, and in fine streaks
  float worn = exp(-a * a * 1.1) * (smoothstep(0.42, 0.52, q.y) * smoothstep(0.98, 0.70, q.y));
  float streak = noise(vec3(a * 26.0, q.y * 5.0, 1.0)) * 0.6 + noise(vec3(a * 70.0, q.y * 14.0, 5.0)) * 0.4;
  color = mix(color, vec3(0.115, 0.155, 0.235), clamp(0.10 + 0.55 * worn + 0.38 * (streak - 0.5), 0.0, 1.0));
  color *= 0.80 + 0.40 * noise(v_local * 340.0);
  float twill = sin((a * 0.068 + q.y) * 3100.0) * near(q.y, 500.0);
  color *= 1.0 + 0.16 * twill;
  float side = min(abs(a - 1.5708), abs(a + 1.5708)) * 0.066;
  float seam = thin(side, 0.0022) + 0.8 * thin(q.y - 0.0725, 0.0016);
  float stitch = (thin(side - 0.0042, 0.0011) + thin(q.y - 0.0690, 0.0011)) * step(0.4, fract((q.y + a * 0.066) * 250.0));
  color *= 1.0 - 0.5 * min(seam, 1.0);
  color = mix(color, vec3(0.36, 0.17, 0.05), 0.75 * min(stitch, 1.0));
  // The bottom of the legs has seen some streets.
  color = mix(color, vec3(0.13, 0.12, 0.11), 0.35 * smoothstep(0.11, 0.05, q.y) * noise(v_local * 60.0));
  n = raised(n, 0.0009 * noise(vec3(v_local.xy * 60.0, v_local.z * 42.0)) + 0.00022 * twill - 0.0007 * seam);
  gloss = 0.02;
  return color;
}

vec3 shoe(inout vec3 n, inout float gloss, vec2 q) {
  float u = abs(q.x), x = q.y;
  vec3 color = vec3(0.70, 0.685, 0.64);
  // Suede around the toes and the heel, the tongue below the laces
  float toes = smoothstep(-0.0015, 0.0015, x - 0.139 - 0.024 * u * u + 0.012 * smoothstep(0.75, 1.0, u));
  float heel = smoothstep(0.0015, -0.0015, x + 0.022 + 0.03 * (1.0 - u));
  float tongue = smoothstep(0.42, 0.39, u) * step(x, 0.122);
  color = mix(color, vec3(0.43, 0.42, 0.40), max(toes, heel));
  color = mix(color, vec3(0.56, 0.55, 0.52), tongue);
  color *= 0.93 + 0.14 * noise(vec3(v_local * 230.0));
  float edge = thin(x - 0.139 - 0.024 * u * u + 0.012 * smoothstep(0.75, 1.0, u), 0.0016) + thin(x + 0.022 + 0.03 * (1.0 - u), 0.0016) * step(0.4, u) + thin((u - 0.41) * 0.06, 0.0016) * step(x, 0.122);
  float stitch = thin(x - 0.143 - 0.024 * u * u + 0.012 * smoothstep(0.75, 1.0, u), 0.0009) + thin((u - 0.47) * 0.06, 0.0009) * step(x, 0.12);
  color *= 1.0 - 0.5 * min(edge, 1.0) - 0.22 * min(stitch, 1.0);
  // Dust and scuffs near the ground
  color = mix(color, vec3(0.20, 0.175, 0.14), 0.42 * smoothstep(0.80, 1.0, u) * noise(v_local * vec3(70.0, 70.0, 130.0)));
  n = raised(n, 0.0011 * toes + 0.0011 * heel - 0.0007 * edge + 0.0004 * noise(v_local * 190.0));
  gloss = 0.07 * (1.0 - max(toes, heel));
  return color;
}

vec3 body(FragmentInput fsInput, vec3 toEye, inout vec3 n, inout float gloss) {
  int stuff = int(fsInput.attributes.stuff + 0.5);
  float open = v_seen.z;
  vec2 q = v_seen.xy;
  vec3 color = vec3(0.04);
  if (stuff == ${Fabric.skin}) {
    spread = 1.0;
    return skin(n, gloss, open);
  }
  if (stuff == ${Fabric.cloth}) color = cloth(n, gloss, q, v_seen.w);
  else if (stuff == ${Fabric.denim}) color = denim(n, gloss, q);
  else if (stuff == ${Fabric.shoe}) color = shoe(n, gloss, q);
  else if (stuff == ${Fabric.knit}) {
    float rib = cos(q.x * 1450.0) * near(q.x, 231.0);
    color = u_coat * (0.72 + 0.24 * rib) * (0.86 + 0.28 * noise(v_local * 300.0));
    n = raised(n, 0.0006 * rib);
  } else if (stuff == ${Fabric.rubber}) {
    color = vec3(0.62, 0.60, 0.55) * (0.9 + 0.12 * noise(v_local * 90.0));
    float groove = thin(q.y - 0.0245, 0.0022);
    color *= 1.0 - 0.55 * groove;
    color = mix(color, vec3(0.17, 0.15, 0.125), 0.65 * smoothstep(0.020, 0.002, q.y + 0.012 * noise(v_local * 55.0)));
    gloss = 0.10;
  } else if (stuff == ${Fabric.lace}) color = vec3(0.70, 0.69, 0.66) * (0.86 + 0.14 * sin(q.x * 160.0 + q.y * 3.0));
  else if (stuff == ${Fabric.metal}) {
    // Teeth in the middle, and cloth at both sides
    float middle = 1.0 - smoothstep(0.42, 0.52, abs(q.x));
    float teeth = mix(0.5, step(0.5, fract(q.y * 330.0 + (q.x > 0.0 ? 0.5 : 0.0))), near(q.y, 330.0));
    color = mix(u_coat * 0.62, mix(vec3(0.02), vec3(0.42, 0.41, 0.39), teeth), middle);
    gloss = 0.7 * middle * teeth;
  } else if (stuff == ${Fabric.strap}) {
    float bands = sin(q.x * 1900.0) * near(q.x, 300.0);
    color = vec3(0.020, 0.021, 0.024) * (0.9 + 0.35 * noise(v_local * 280.0) + 0.18 * bands);
    color = mix(color, vec3(0.10), 0.6 * (thin(abs(q.x) - 0.0205, 0.0010) * step(0.4, fract(q.y * 240.0))));
    gloss = 0.05;
  }
  return color * mix(0.30, 1.0, open);
}
`;

/** Skin and clothes of the player. */
export const bodyShader = (): CustomShader =>
  movingShader({
    move: MOVE,
    says: { v_seen: VaryingType.VEC4, v_nail: VaryingType.VEC3 },
    own: { u_coat: [0.035, 0.05, 0.062] },
    helpers: HELPERS,
    color: "body(fsInput, toEye, nEC, gloss)",
  });
