import { type CustomShader, VaryingType } from "cesium";
import { CHIN, LEANS, STEEP } from "./face";
import { BONES, Limb, Stuff } from "./people";
import { FACES } from "./people-sheet";
import { movingShader, RAISED } from "./shaders";
import type { Sheet } from "./sheet";

/** Texels for each person in the picture of numbers, see `Crowd.update` in crowd.ts. */
export const PER_PERSON = 8;
const { hip, knee, ankle, shoulder, elbow } = BONES;
const num = (v: number) => v.toFixed(4);

/** Bends bodies. The skin near a joint turns a little with it, so that it stays closed. */
const MOVES = /* glsl */ `
// Swings what hangs below a joint forward.
void bend(inout vec3 p, inout vec3 n, vec3 joint, float a) { p = rolled(p - joint, -a) + joint; n = rolled(n, -a); }

void legged(inout vec3 p, inout vec3 n, float y, vec4 a) {
  float z = p.z;
  float foot = smoothstep(${num(ankle + 0.045)}, ${num(ankle - 0.015)}, z);
  if (foot > 0.0) {
    // The toes stay on the ground while the heel goes up.
    bend(p, n, vec3(0.115, y, 0.01), max(-a.z, 0.0) * 0.9 * smoothstep(0.085, 0.135, p.x));
    bend(p, n, vec3(0.0, y, ${num(ankle)}), (a.z - a.x + a.y) * foot);
  }
  bend(p, n, vec3(0.0, y, ${num(knee)}), -a.y * smoothstep(${num(knee + 0.065)}, ${num(knee - 0.065)}, z));
  float whole = smoothstep(${num(hip + 0.05)}, ${num(hip - 0.07)}, z);
  p = leaned(p - vec3(0.0, y, ${num(hip)}), a.w * whole) + vec3(0.0, y, ${num(hip)});
  bend(p, n, vec3(0.0, y, ${num(hip)}), a.x * whole);
}

// s is 1 for the left arm and -1 for the right one. The angles are forward, out, at the elbow, and inwards.
void armed(inout vec3 p, inout vec3 n, vec3 joint, float s, vec4 a) {
  float z = p.z;
  vec3 half_ = vec3(0.0, joint.y + s * 0.0198, ${num(elbow)});
  bend(p, n, half_, a.z * smoothstep(${num(elbow + 0.05)}, ${num(elbow - 0.05)}, z));
  float inwards = -s * a.w * smoothstep(${num(elbow + 0.13)}, ${num(elbow - 0.03)}, z);
  p = turned(p - half_, inwards) + half_;
  n = turned(n, inwards);
  p = leaned(p - joint, s * a.y) + joint;
  n = leaned(n, s * a.y);
  bend(p, n, joint, a.x);
}

// The right hand closes around the handle of an umbrella, or turns up its palm below a phone. y is how far out the shoulder is.
void hold(inout vec3 p, inout vec3 n, float y, bool phone) {
  vec3 m = vec3(0.0, -y - 0.055 * (${num(shoulder)} - p.z), 0.0);
  if (phone) {
    float a = -1.35 * smoothstep(0.98, 0.84, p.z);
    p = turned(p - m, a) + m;
    n = turned(n, a);
    return;
  }
  for (int i = 0; i < 2; i++) {
    m.z = i == 0 ? 0.717 : 0.752;
    float a = (i == 0 ? 1.45 : 1.3) * smoothstep(m.z + 0.006, m.z - 0.006, i == 0 ? p.z : v_local.z);
    p = leaned(p - m, a) + m;
    n = leaned(n, a);
  }
}

// How far a leg goes forward and up at some height. A thigh that is lifted also gets deeper there: side is 1 for its front, and -1 for its back.
vec2 strides(vec4 a, float z, float side) {
  float upper = ${num(hip)} - max(z, ${num(knee)}), lower = ${num(knee)} - min(z, ${num(knee)}), b = a.x - a.y;
  return vec2(upper * sin(a.x) + lower * sin(b) + side * 0.1 * (1.0 / cos(a.x) - 1.0), ${num(hip)} - upper * cos(a.x) - lower * cos(b) - z);
}
`;

const MOVE = /* glsl */ `
int slot = int(vsInput.attributes.part.x + 0.5);
int limb = int(vsInput.attributes.part.y + 0.5);
vec3 joint = vsInput.attributes.joint;
vec4 at = texelFetch(czm_xPeople, ivec2(0, slot), 0);
// How far the hips are up and to the left, how the body leans and turns.
vec4 trunk = texelFetch(czm_xPeople, ivec2(1, slot), 0);
// Where the head looks, and how much of someone is there.
vec4 head = texelFetch(czm_xPeople, ivec2(6, slot), 0);
// How tall, what is in the hands, something random, and how broad the shoulders are.
vec4 me = texelFetch(czm_xPeople, ivec2(7, slot), 0);
int holds = int(me.y + 0.5);
v_local = p;
v_state = vec4(head.w, me.z, float(holds), float(limb));
float z = p.z, high = 1.0, leans = 1.0;
bool gone = head.w <= 0.0;
if (limb == ${Limb.leftLeg} || limb == ${Limb.rightLeg}) {
  legged(p, n, joint.y, texelFetch(czm_xPeople, ivec2(limb, slot), 0));
  high = leans = 0.0;
} else if (limb == ${Limb.trunk}) {
  high = smoothstep(0.92, 1.28, z);
  leans = smoothstep(0.86, 1.12, z);
  float low = 1.0 - smoothstep(0.84, 0.97, z);
  if (low > 0.0) {
    // Skirts and coats lie around both legs: in front on the one ahead, behind on the other.
    float side = clamp(p.x / 0.08, -1.0, 1.0);
    vec2 left = strides(texelFetch(czm_xPeople, ivec2(${Limb.leftLeg}, slot), 0), z, side), right = strides(texelFetch(czm_xPeople, ivec2(${Limb.rightLeg}, slot), 0), z, side);
    bool first = left.x > right.x;
    vec2 cloth = mix(first ? right : left, first ? left : right, smoothstep(-0.08, 0.08, p.x));
    cloth = mix(cloth, p.y > 0.0 ? left : right, 0.6 * smoothstep(0.03, 0.15, abs(p.y)));
    p.xz += cloth * vec2(0.96, 0.7) * low;
  }
} else if (limb == ${Limb.head}) {
  float w = smoothstep(1.375, 1.465, z);
  p = turned(leaned(rolled(p - joint, head.y * w), head.z * w), head.x * w) + joint;
  n = turned(leaned(rolled(n, head.y * w), head.z * w), head.x * w);
} else if (limb == ${Limb.leftArm} || limb == ${Limb.rightArm}) {
  if (limb == ${Limb.rightArm} && holds > 0) hold(p, n, me.w, holds == 2);
  armed(p, n, joint, limb == ${Limb.leftArm} ? 1.0 : -1.0, texelFetch(czm_xPeople, ivec2(limb, slot), 0));
} else {
  // Something in a hand.
  bool left = limb == ${Limb.leftHand};
  float s = left ? 1.0 : -1.0;
  vec4 a = texelFetch(czm_xPeople, ivec2(left ? ${Limb.leftArm} : ${Limb.rightArm}, slot), 0);
  vec3 hand = joint, none = vec3(0.0, 0.0, 1.0);
  armed(hand, none, vec3(0.0, s * me.w, ${num(shoulder)}), s, a);
  p -= joint;
  if (left) { p = rolled(p, 0.35 * a.x); n = rolled(n, 0.35 * a.x); }
  p += hand;
  gone = gone || limb == ${Limb.umbrella} && (holds & 1) == 0 || limb == ${Limb.phone} && (holds & 2) == 0;
}
p.z -= 0.92;
p = rolled(p, trunk.z * leans);
n = rolled(n, trunk.z * leans);
p.z += 0.92;
// The hips turn against the shoulders.
float turn = trunk.w * (limb == ${Limb.leftLeg} || limb == ${Limb.rightLeg} ? -0.45 * smoothstep(0.3, 0.88, z) : mix(-0.45, 1.0, high));
p = turned(p, turn);
n = turned(n, turn + at.w);
p.y += trunk.y * smoothstep(0.05, 0.85, z);
p.z += trunk.x;
p = turned(p * me.x, at.w) + at.xyz;
if (gone) p = vec3(0.0, 0.0, -500.0);
`;

/** `beside` is how far the picture that says how a face leans is from its colours, and `metres` how large the sheet is. */
const helpers = (beside: number, metres: [number, number]) => /* glsl */ `
${RAISED}
// Leans the surface by slopes from a picture, to the left and up. q is the spot in that picture, in metres.
vec3 leaning(vec3 n, vec2 q, vec2 slope) {
  vec3 dx = dFdx(v_spot), dy = dFdy(v_spot);
  vec2 qx = dFdx(q), qy = dFdy(q);
  vec3 u = cross(dy, n), v = cross(n, dx);
  float d = dot(dx, u);
  if (abs(d) < 1e-14) return n;
  return normalize(n - ((u * qx.x + v * qy.x) * slope.x + (u * qx.y + v * qy.y) * slope.y) / d);
}
// The pictures without steps between their dots, for when these are larger than those of the screen.
vec4 smoothly(vec2 uv) {
  vec2 size = vec2(textureSize(czm_xPeopleSkin, 0)), p = uv * size - 0.5, f = fract(p);
  p -= f;
  vec2 g = 1.0 - f, a = g * g * g / 6.0, d = f * f * f / 6.0;
  vec2 b = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f), c = 1.0 - a - b - d;
  vec2 one = a + b, two = c + d;
  vec4 at = (p.xxyy + vec4(b.x / one.x - 0.5, d.x / two.x + 1.5, b.y / one.y - 0.5, d.y / two.y + 1.5)) / size.xxyy;
  return one.y * (one.x * textureLod(czm_xPeopleSkin, at.xz, 0.0) + two.x * textureLod(czm_xPeopleSkin, at.yz, 0.0))
    + two.y * (one.x * textureLod(czm_xPeopleSkin, at.xw, 0.0) + two.x * textureLod(czm_xPeopleSkin, at.yw, 0.0));
}
vec3 person(FragmentInput fsInput, vec3 toEye, inout vec3 nEC, inout float gloss) {
  int stuff = int(fsInput.attributes.texCoord_1.x + 0.5), limb = int(v_state.w + 0.5);
  vec2 uv = fsInput.attributes.texCoord_0;
  vec2 dots = uv * vec2(textureSize(czm_xPeopleSkin, 0));
  vec4 t = texture(czm_xPeopleSkin, uv, log2(czm_xFine));
  if (stuff == ${Stuff.Cloth} && max(length(dFdx(dots)), length(dFdy(dots))) < 0.8) t = smoothly(uv);
  if (v_state.x < 0.99 && hash(dot(gl_FragCoord.xy, vec2(0.7, 91.3))) > v_state.x) discard;
  vec3 paint = pow(fsInput.attributes.color_0.rgb, vec3(2.2));
  bool phone = (int(v_state.z + 0.5) & 2) != 0;
  // Who has an umbrella stays dry.
  weathered = stuff == ${Stuff.Umbrella} ? 1.0 : (int(v_state.z + 0.5) & 1) != 0 ? 0.0 : 0.22;
  if (stuff == ${Stuff.Screen}) {
    // Messages, pictures and a map, depending on who holds it.
    vec2 cell = floor(uv * vec2(9.0, 3.0));
    float line = fract(uv.x * 9.0 - czm_xTime * 0.09 * step(0.5, v_state.y));
    vec3 seen = mix(vec3(0.80, 0.86, 0.92), vec3(0.22, 0.42, 0.62) + 0.4 * vec3(hash(cell.x + v_state.y * 97.0), hash(cell.x * 3.1 + 5.0), hash(cell.x * 7.7 + 1.0)), step(0.25, line) * step(line, 0.8) * step(0.5, hash(cell.x * 1.7 + cell.y + v_state.y * 31.0)));
    glowing = seen * mix(0.42, 0.95, czm_xNight);
    gloss = 0.6;
    return vec3(0.02);
  }
  float cover = min(t.a * 2.0, 1.0), straight = max(dot(nEC, toEye), 0.0);
  if (cover < 0.5) discard;
  vec3 color = pow(t.rgb / cover, vec3(2.2));
  color = mix(color, color * 2.0 * paint, clamp(t.a * 2.0 - 1.0, 0.0, 1.0));
  // Where the legs come out of the clothes, hardly any light gets in.
  if (limb == ${Limb.leftLeg} || limb == ${Limb.rightLeg}) color *= mix(1.0, 0.5, smoothstep(0.50, 0.84, v_local.z));
  // What only shows from a few steps away.
  float close = 1.0 - smoothstep(3.5, 9.0, length(v_spot));
  if (stuff == ${Stuff.Skin}) {
    gloss = 0.14;
    spread = 1.5 * step(length(v_spot), 5.0);
    if (fsInput.attributes.texCoord_1.y > 0.5) {
      vec4 says = textureGrad(czm_xPeopleSkin, uv + vec2(${num(beside)}, 0.0), dFdx(uv), dFdy(uv));
      // Everybody blinks now and then.
      bool shut = says.a > 0.75 && fract(czm_xTime * (0.16 + 0.1 * v_state.y) + v_state.y * 7.0) < 0.03;
      if (shut) color = paint * vec3(0.72, 0.58, 0.54);
      else nEC = leaning(nEC, uv * vec2(${metres.map((v) => v.toFixed(3)).join(", ")}), (says.xy * 2.0 - 1.0) * ${STEEP.toFixed(2)});
      gloss = shut ? 0.2 : 0.7 * says.z;
    }
    if (close > 0.0) {
      vec2 cloud = noise2(v_local * 95.0);
      color *= mix(1.0, 0.90 + 0.14 * cloud.x + 0.08 * noise(v_local * 420.0), close);
      gloss += 0.10 * cloud.y * close;
      nEC = raised(nEC, 0.0003 * cloud.x * close);
    }
    glowing += throughSkin(color, nEC);
    // A screen shines on the face above it.
    if (phone && limb == ${Limb.head}) glowing += color * vec3(0.55, 0.68, 0.85) * 0.34 * czm_xNight * smoothstep(0.02, 0.09, v_local.x);
    return color;
  }
  if (stuff == ${Stuff.Hair}) {
    // Locks have their own colour as far as their edge.
    color = pow(t.rgb / cover, vec3(2.2)) * 2.0 * paint;
    // Strands shine across their length, so the light lies on them as a ring.
    float strands = noise(vec3(dots * vec2(0.7, 0.03), v_state.y * 40.0));
    vec3 down = normalize(nEC * dot(nEC, czm_xUp) - czm_xUp + vec3(1e-3));
    float across = dot(down, normalize(toEye + czm_xUp * 1.1));
    if (close > 0.0) strands = mix(strands, strands * 0.5 + 0.55 * noise(vec3(dots * vec2(2.9, 0.07), v_state.y * 40.0)), close);
    float ring = pow(max(1.0 - across * across, 0.0), 10.0) * (0.15 + 1.5 * strands * strands);
    glowing += (czm_xSky * 0.075 + color * czm_xSky * 1.2) * ring;
    // The sun shines on single strands.
    gloss = 0.14;
    gleam = 1.4 * strands * strands * strands;
    return color * (0.55 + 0.85 * strands);
  }
  if (stuff == ${Stuff.Leather}) { gloss = 0.7; return color; }
  if (stuff == ${Stuff.Umbrella}) {
    gloss = 0.35;
    // Light comes through the cloth.
    if (dot(nEC, czm_xUp) < 0.0) glowing += color * (czm_xSky * 0.42 + czm_xSun * 0.12);
    return color;
  }
  if (close > 0.0) {
    // The folds that are painted, small creases, and threads.
    vec2 crease = noise2(vec3(v_local.xy * 46.0, v_local.z * 30.0));
    float thread = noise(v_local * 260.0);
    color *= mix(1.0, 0.86 + 0.20 * noise(v_local * 14.0) + 0.09 * thread, close);
    // Not where another cloth begins, whose colour says nothing about its folds.
    nEC = raised(nEC, close * (0.03 * t.g / cover * step(0.75, t.a) * step(fwidth(t.a), 0.06) + 0.0014 * abs(2.0 * crease.x - 1.0) + 0.0004 * thread));
  }
  // Wet cloth is dark, but does not shine.
  gleam = 0.0;
  // Fibres catch the light at the edge.
  return color * (1.0 + 0.55 * pow(1.0 - straight, 3.0));
}
`;

/** The clear plastic of umbrellas in the rain. */
const PLASTIC = /* glsl */ `
vec3 plastic(FragmentInput fsInput, vec3 toEye, vec3 nEC, inout float gloss, inout float seen) {
  if (v_state.x < 0.99 && hash(dot(gl_FragCoord.xy, vec2(0.7, 91.3))) > v_state.x) discard;
  weathered = 0.0;
  gloss = 0.9;
  // The flatter one looks at it, the more it mirrors. Its edge is thick.
  float up = fsInput.attributes.texCoord_0.y;
  seen = 0.10 + 0.50 * pow(1.0 - max(dot(nEC, toEye), 0.0), 2.5);
  seen = mix(seen, 0.7, smoothstep(0.5 + fwidth(up), 0.5, up));
  // It is full of drops, each a small lens: dark on one side and bright on the other.
  vec2 p = v_local.xy * 95.0, cell = floor(p), at = fract(p) - 0.5;
  float a = hash(dot(cell, vec2(12.7, 31.1))), b = hash(a * 57.0 + cell.x), size = 0.12 + 0.34 * b * b;
  at = (at - (vec2(a, b) - 0.5) * (1.0 - 2.0 * size)) / size;
  float close = 1.0 - smoothstep(2.0, 6.0, length(v_spot));
  float drop = step(0.35, hash(b * 91.0)) * smoothstep(1.0, 0.7, length(at)) * close;
  float bright = smoothstep(-0.5, 0.6, at.x + 0.5 * at.y);
  seen = mix(seen + 0.08 * (1.0 - close), 0.75, drop);
  return mix(vec3(0.72, 0.77, 0.80), mix(vec3(0.08), vec3(1.0), bright), drop);
}
`;
export const plasticShader = (): CustomShader => movingShader({ move: MOVE, moves: MOVES, says: { v_state: VaryingType.VEC4 }, helpers: PLASTIC, color: "plastic(fsInput, toEye, nEC, gloss, material.alpha)", clear: true });

export function peopleShader(sheet: Sheet): CustomShader {
  const { piece } = FACES.man[0];
  const [[x, y], [beside], [, up]] = [sheet.at(piece, 0, CHIN), sheet.at(piece, LEANS, CHIN), sheet.at(piece, 0, CHIN + 1)];
  return movingShader({
    move: MOVE,
    moves: MOVES,
    says: { v_state: VaryingType.VEC4 },
    helpers: helpers(beside - x, [LEANS / 100 / (beside - x), 0.01 / (up - y)]),
    color: "person(fsInput, toEye, nEC, gloss)",
  });
}
