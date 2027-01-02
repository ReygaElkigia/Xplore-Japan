import { CHILLY } from "./items";
import { CELL, LINE_UP } from "./counter";
import { SIGNAL } from "./signals";
import { IN_LEAF, NEEDLES } from "./street-sheet";

/** Colours and patterns of our own models, by the numbers in `Stuff`. The sheet holds pictures and writing. */
export const MODEL = /* glsl */ `
${SIGNAL}${IN_LEAF}float line(float x, float low, float high) {
  // Where a pattern begins again, x jumps from 1 to 0, but its way to the middle does not.
  float e = fwidth(abs(x - 0.5)) * 0.75 + 0.001;
  return smoothstep(low - e, low + e, x) * (1.0 - smoothstep(high - e, high + e, x));
}
// 1 up close, 0 where a pattern of this size would only flicker.
float near(float x) { return 1.0 - smoothstep(0.25, 0.7, fwidth(x)); }

// Writing and pictures from the sheet, as light.
vec3 printed(vec2 s) { return pow(texture(u_sheet, s, log2(czm_xFine)).rgb, vec3(2.2)); }

// Small lamps, one in every square of so many metres, at places that the numbers of the square decide.
// Gives how much of one is at q, and in at_ where it is. Farther away there are fewer and larger ones, so
// that none is lost between the pixels, and together they give as much light as from near by.
float lampOn(vec2 q, float apart, float far, out vec2 at_) {
  float fewer = exp2(max(0.0, ceil(log2(far / 19.0))));
  apart *= fewer;
  vec2 cell = floor(q / apart);
  float a = hash(cell.x * 1.31 + cell.y * 37.7), b = hash(cell.x * 5.17 + cell.y * 11.9);
  at_ = (cell + 0.2 + 0.6 * vec2(a, b)) * apart;
  float r = max(0.017, far * 0.0009);
  return smoothstep(r * 1.35, r * 0.65, distance(q, at_));
}

vec3 model(FragmentInput fsInput, inout float gloss) {
  vec2 s = fsInput.attributes.texCoord_0;
  float stuff = floor(fsInput.attributes.texCoord_1.x + 0.5);
  float extra = fsInput.attributes.texCoord_1.y;
  vec3 p = fsInput.attributes.positionMC;
  vec3 c = pow(fsInput.attributes.color_0.rgb, vec3(2.2));
  vec3 worn = c * (0.90 + 0.14 * noise(p * 1.3) + 0.06 * noise(p * 9.0));

  // Not one "if" after the other: that takes the graphics driver almost three times as long to get ready.
  switch (int(stuff)) {
    case 1: {
      // Round tiles over flat ones, running down the roof.
      vec2 q = vec2(s.x / 0.34, s.y / 0.42);
      float t = fract(q.x);
      float rounded = t < 0.44 ? 0.72 + 0.62 * sin(t / 0.44 * 3.1416) : 0.50 + 0.22 * abs(t - 0.72) / 0.28;
      float step_ = 0.80 + 0.20 * smoothstep(0.0, 0.22, fract(q.y));
      float piece = 0.93 + 0.14 * hash(floor(q.x) * 3.1 + floor(q.y) * 17.0);
      gloss = 0.12;
      return worn * mix(0.84, rounded * mix(1.0, step_ * piece, near(q.y)), near(q.x));
    }
    case 2: {
      // Rafters under the eaves, with yellow ends.
      float q = s.x / 0.42;
      float bar = line(fract(q), 0.22, 0.78);
      vec3 wood = s.y < 0.14 ? vec3(0.80, 0.52, 0.07) : c;
      return mix(mix(vec3(0.42, 0.36, 0.28), c, 0.5), mix(c * 0.32, wood, bar), near(q));
    }
    case 3: {
      float q = s.x / 0.17;
      float bar = line(fract(q), 0.25, 0.75);
      return mix(c * 0.62, mix(vec3(0.02, 0.022, 0.02), c, bar), near(q));
    }
    case 4: return printed(s);
    case 5: {
      vec2 q = s / vec2(1.2, 0.6);
      q.x += 0.5 * mod(floor(q.y), 2.0);
      float slab = line(fract(q.x), 0.012, 0.988) * line(fract(q.y), 0.025, 0.975);
      return worn * mix(0.95, mix(0.62, 0.92 + 0.14 * hash(floor(q.x) + floor(q.y) * 31.0), slab), near(q.y));
    }
    case 6: { gloss = 0.7; return worn; }
    case 7: {
      // The round ends of the tiles along the edge of a roof.
      vec2 q = vec2(fract(s.x / 0.34) - 0.22, (s.y - 0.13) / 0.34);
      float e = fwidth(s.x / 0.34) + 0.01;
      float disc = 1.0 - smoothstep(0.24 - e, 0.24 + e, length(q));
      return mix(c * 0.75, mix(c * 0.45, c * 1.35, disc), near(s.x / 0.34));
    }
    case 8: {
      // Boxes, bags and souvenirs on display.
      vec2 q = s / vec2(0.24, 0.19);
      vec2 at = floor(q);
      float pick = hash(at.x * 5.3 + at.y * 91.7 + floor(p.x + p.y) * 0.37);
      vec3 box = pick < 0.2 ? vec3(0.60, 0.05, 0.04) : pick < 0.38 ? vec3(0.78, 0.66, 0.42) : pick < 0.52 ? vec3(0.80, 0.36, 0.05)
               : pick < 0.64 ? vec3(0.07, 0.17, 0.36) : pick < 0.76 ? vec3(0.09, 0.26, 0.13) : pick < 0.9 ? vec3(0.82, 0.79, 0.72) : vec3(0.52, 0.16, 0.30);
      // Both fade to what they are on average, long before they would flicker.
      float shown = min(near(q.x * 1.6), near(q.y * 1.6)), fine = min(near(q.x * 3.0), near(q.y * 3.0));
      float label = mix(0.14, line(fract(q.x), 0.28, 0.72) * line(fract(q.y), 0.30, 0.62), fine);
      box = mix(box, pick < 0.52 ? vec3(0.85, 0.80, 0.66) : vec3(0.70, 0.12, 0.07), label * step(0.35, fract(pick * 7.0)));
      float gap = line(fract(q.x), 0.05, 0.95) * line(fract(q.y), 0.03, 0.90);
      // On show under small lamps.
      glowing = mix(vec3(0.38, 0.27, 0.17), box * gap, shown) * 0.55 * czm_xNight;
      return mix(vec3(0.38, 0.27, 0.17), mix(vec3(0.10, 0.06, 0.04), box, gap), shown) * 1.15;
    }
    case 9: {
      vec3 paper = printed(s);
      glowing = paper * vec3(1.05, 0.72, 0.42) * 1.3 * czm_xNight;
      // Paper lanterns, with a little light coming through.
      float rib = p.z * extra;
      float fold = 0.80 + 0.26 * sin(fract(rib) * 3.1416);
      return paper * mix(0.97, fold, near(rib)) * 1.22;
    }
    case 10: {
      vec2 q = s / vec2(1.05, 1.15);
      float frame = line(fract(q.x), 0.07, 0.93) * line(fract(q.y), 0.06, 0.94);
      float inner = line(fract(q.x), 0.12, 0.88) * line(fract(q.y), 0.11, 0.89);
      return worn * mix(0.88, mix(1.0, mix(0.55, 0.86, inner), frame), near(q.x));
    }
    case 11: {
      float q = s.y / 0.09;
      return worn * mix(0.9, 0.72 + 0.34 * fract(q), near(q));
    }
    case 12: {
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
    case 13: {
      // Weathered boards, one over the other.
      float q = s.y / 0.32;
      float post = line(fract(s.x / 0.95), 0.0, 0.06);
      return worn * mix(0.85, mix(0.55, 1.1, smoothstep(0.0, 0.25, fract(q))) * (0.85 + 0.3 * hash(floor(q))) * (1.0 + 0.5 * post), near(q));
    }
    case 14: {
      vec2 q = s / vec2(0.44, 0.15);
      q.x += 0.5 * mod(floor(q.y), 2.0);
      float brick = line(fract(q.x), 0.03, 0.97) * line(fract(q.y), 0.08, 0.92);
      vec3 clay = c * (0.80 + 0.36 * hash(floor(q.x) * 1.7 + floor(q.y) * 31.0));
      return mix(c * 0.96, mix(vec3(0.42, 0.36, 0.31), clay, brick), near(q.y)) * (0.92 + 0.12 * noise(p * 0.8));
    }
    case 15: {
      vec2 q = s / vec2(0.5, 0.32);
      q.x += 0.5 * mod(floor(q.y), 2.0);
      float piece = 0.80 + 0.35 * hash(floor(q.x) * 1.3 + floor(q.y) * 57.0);
      gloss = 0.15;
      return c * mix(0.95, piece * mix(0.6, 1.0, smoothstep(0.0, 0.2, fract(q.y))), near(q.y));
    }
    case 16: {
      // Panes in white frames. One pane is as wide and high as the picture coordinates say.
      vec2 f = fract(s);
      float glass = line(f.x, 0.06, 0.94) * line(f.y, 0.05, 0.95);
      gloss = glass * 0.9;
      float on = step(hash(floor(s.x) * 3.7 + floor(s.y) * 19.1 + extra), czm_xOffices * 0.8);
      glowing = vec3(1.0, 0.80, 0.52) * (0.30 + 0.35 * f.y) * glass * on * czm_xNight * near(max(s.x, s.y));
      vec3 behind = mix(vec3(0.05, 0.08, 0.12), vec3(0.11, 0.17, 0.23), f.y);
      return mix(c * 0.7, mix(c, behind, glass), near(max(s.x, s.y)));
    }
    case 17: {
      // Leaves or blossom: light and dark tufts.
      float tuft = noise(p * 3.1) * 0.6 + noise(p * 9.0) * 0.4;
      // Gaps between the twigs, as long as they are large enough to see.
      float fine = noise(p * 7.3) * 0.6 + noise(p * 17.0) * 0.4;
      if (fine < 0.40 * near(p.z * 7.0)) discard;
      return c * (0.55 + 0.95 * tuft);
    }
    case 23: {
      // Thinner than a pixel in the distance, where they would break up into dots.
      if (length(fsInput.attributes.positionEC) > 34.0 + 30.0 * hash(floor(p.x * 0.05) + floor(p.y * 0.05) * 7.0)) discard;
      return c;
    }
    case 24: {
      if (twigHidden(extra, s)) discard;
      // The clear parts are black, so the colour has to be divided by how much of it there is.
      vec4 t = texture(u_sheet, s);
      // Far away, twigs and spokes are finer than a pixel: then only some of them stay, more where they are dense.
      float grain_ = textureLod(czm_xGrain, s * vec2(5.0, 7.5), 0.0).r, far = length(fsInput.attributes.positionEC);
      bool open_ = t.a < mix(0.5, 0.10 + 0.8 * grain_, smoothstep(9.0, 26.0, far));
      if (extra > 0.5 && dot(czm_xLights, vec3(1.0)) > 0.01) {
        // The picture of the twigs is a quarter of the sheet wide and a seventh high, and hangs on a card this large.
        vec2 metres = vec2(4.0, 10.5) * (extra - 1.0) * 16.0, at_;
        float on = lampOn(s * metres, 0.21, far, at_);
        if (on > 0.0) on *= step(0.22, textureLod(u_sheet, at_ / metres, 2.0).a);
        if (open_ && on < 0.4) discard;
        glowing = czm_xLights * (on * (0.75 + 0.5 * hash(at_.x * 7.0 + at_.y * 3.0)) + 0.35 * c);
        glare = on * 0.35 * exp(-far * 0.03);
        return open_ ? c : c * pow(t.rgb / max(t.a, 0.01), vec3(2.2));
      }
      if (open_) discard;
      return c * pow(t.rgb / t.a, vec3(2.2));
    }
    case 25: {
      float kind = floor(extra), own = fract(extra), leaves = leavesOn(kind), bloom = kind == 1.0 ? czm_xSeason.z : 0.0;
      float falls = step(1.0, kind) * step(kind, 4.0);
      // Leaves come and go in tufts.
      if (leaves < 0.99 && own * 0.7 + 0.3 * noise(p * 3.1) >= leaves) discard;
      leafy = 1.0;
      vec4 t = texture(u_sheet, bloom > own ? s + vec2(0.25, 0.0) : s);
      // Fewer gaps far away, where they get lost between the pixels.
      vec3 eye = fsInput.attributes.positionEC;
      float far = length(eye), least = mix(0.5, own == 0.5 ? 0.34 : 0.24, smoothstep(6.0, 45.0, far));
      // Cards that are seen from the edge would look like streaks. Fronds and far cedars have no others behind them.
      if (own != 0.5) least += 0.9 * smoothstep(0.34, 0.12, abs(dot(normalize(cross(dFdx(eye), dFdy(eye))), eye)) / far);
      if (t.a < least) discard;
      float tone = t.r / t.a;
      laden = smoothstep(0.25, 0.85, tone);
      // Pale in front, and a deeper pink where the light has come through other petals.
      if (bloom > own) return mix(vec3(0.38, 0.185, 0.235), vec3(0.82, 0.665, 0.695), smoothstep(0.34, 0.92, tone)) * (0.50 + 0.70 * c.g / 0.25);
      vec3 leaf = c;
      // Cedars far away are made of layers: light at the tips of their branches, and dark below the next layer.
      if (own == 0.5 && s.x < ${NEEDLES[2]}) {
        laden = smoothstep(0.74, 0.12, (s.y - ${NEEDLES[1]}) / ${NEEDLES[3] - NEEDLES[1]});
        leaf *= mix(0.30, 1.35, laden);
      }
      if (kind == 2.0) leaf = mix(leaf, vec3(0.72, 0.44, 0.022), czm_xSeason.y);
      else if (kind == 3.0) leaf = mix(leaf, mix(vec3(0.42, 0.10, 0.018), vec3(0.55, 0.26, 0.03), fract(own * 7.0)), czm_xSeason.y);
      else if (kind == 1.0) leaf = mix(leaf, vec3(0.46, 0.12, 0.03), czm_xSeason.y);
      else if (kind == 4.0) leaf = mix(leaf, mix(vec3(0.56, 0.028, 0.012), vec3(0.72, 0.17, 0.018), fract(own * 5.0)), czm_xSeason.y);
      // Fresh green in spring.
      leaf = mix(leaf, leaf * vec3(1.35, 1.45, 0.75), (1.0 - czm_xSeason.y) * (1.0 - czm_xSeason.x) * falls);
      if (kind > 4.0 && kind < 8.0) {
        // Flowers are red in the picture. Out of season they look like leaves.
        float flower = smoothstep(0.10, 0.40, (t.r - t.b) / t.a);
        float share = kind == 5.0 ? czm_xFlowers.x : kind == 6.0 ? czm_xFlowers.y : czm_xFlowers.z;
        leaf *= 0.20 + 1.30 * pow(mix(tone, t.g / t.a, flower), 2.0);
        if (flower == 0.0 || own > 0.9 * share) return leaf;
        float which = hash(floor(p.x * 0.3) + floor(p.y * 0.3) * 17.0);
        vec3 petal = kind == 5.0 ? (which < 0.55 ? vec3(0.52, 0.012, 0.03) : which < 0.8 ? vec3(0.70, 0.17, 0.27) : vec3(0.72, 0.68, 0.64))
                   : kind == 6.0 ? (which < 0.45 ? vec3(0.62, 0.045, 0.28) : which < 0.75 ? vec3(0.74, 0.24, 0.42) : vec3(0.75, 0.72, 0.70))
                   : (which < 0.5 ? vec3(0.17, 0.27, 0.68) : which < 0.8 ? vec3(0.34, 0.20, 0.62) : vec3(0.64, 0.27, 0.45));
        petal = mix(petal * (0.25 + 1.05 * tone * tone), vec3(0.75, 0.48, 0.05), smoothstep(0.95, 0.99, tone));
        return mix(leaf, petal, flower);
      }
      return leaf * (0.20 + 1.30 * tone * tone);
    }
    case 26: {
      // Bark, torn open along the trunk.
      float crack = noise(vec3(p.xy * 26.0, p.z * 5.0)) * 0.6 + noise(vec3(p.xy * 60.0, p.z * 11.0)) * 0.4;
      if (extra > 0.5 && s.y > 0.7 && dot(czm_xLights, vec3(1.0)) > 0.01) {
        // The wires go around the trunk.
        vec2 at_;
        float far = length(fsInput.attributes.positionEC), on = lampOn(s, 0.12, far, at_);
        glowing = czm_xLights * (on * 1.1 + 1.6 * c);
        glare = on * 0.35 * exp(-far * 0.03);
      }
      return c * (0.45 + 0.95 * crack) * mix(vec3(1.0), vec3(0.75, 0.95, 0.70), 0.5 * smoothstep(0.55, 0.8, noise(p * 2.0)));
    }
    case 27: {
      // Galvanised steel, dull and a little cloudy. It rusts where the extra number says so.
      gloss = 0.16;
      vec3 steel = c * (0.84 + 0.26 * noise(p * 11.0) + 0.08 * noise(p * vec3(70.0, 70.0, 9.0)));
      float rust = smoothstep(0.62, 0.78, noise(p * vec3(9.0, 9.0, 3.0)) * 0.6 + noise(p * 23.0) * 0.4) * extra;
      return mix(steel, vec3(0.20, 0.075, 0.028), rust);
    }
    case 28: {
      // Concrete from a mould: pores, a seam, streaks where the rain runs down, dirt near the ground.
      float pores = noise(p * 31.0) * 0.5 + noise(p * 9.0) * 0.5;
      float streak = noise(vec3(p.xy * 21.0, p.z * 0.7));
      vec3 stone = c * (0.80 + 0.30 * pores) * (0.84 + 0.24 * streak);
      return stone * mix(0.72, 1.0, smoothstep(0.0, 0.9, s.y + 0.3 * pores));
    }
    case 29: {
      // A round mirror shows the street behind you, small and bent.
      vec2 q = s;
      float down = q.y + 0.22 * dot(q, q);
      gloss = 0.55;
      vec3 seen = mix(vec3(0.11, 0.11, 0.115), vec3(0.20, 0.19, 0.18), smoothstep(-0.55, 0.0, down));
      seen = mix(seen, mix(vec3(0.23, 0.21, 0.19), vec3(0.12, 0.13, 0.15), step(0.5, noise(vec3(q * 9.0, 2.0)))), step(0.0, down) * step(down, 0.34));
      return mix(seen, czm_xHorizon * 1.1, smoothstep(0.30, 0.42, down + 0.12 * abs(q.x)));
    }
    case 30: {
      // Bottles and cans in rows behind glass, a hand's width deep. Below each is its price, and a button.
      vec2 metres = vec2(${CELL.wide.toFixed(4)}, ${CELL.tall.toFixed(4)}), sx = dFdx(s), sy = dFdy(s);
      vec3 px = dFdx(p), py = dFdy(p), look = p - czm_inverseModelView[3].xyz;
      vec2 along = vec2(dot(look, px * sy.y - py * sx.y), dot(look, py * sx.x - px * sy.x)) / ((sx.x * sy.y - sx.y * sy.x) * metres);
      // How far one looks to the side and up for each metre behind the glass, in drinks and rows.
      vec2 slant = along / metres / sqrt(max(dot(look, look) - dot(along, along), 0.01 * dot(look, look)));
      vec2 q = s + 0.045 * slant, r = s + 0.13 * slant;
      const float LOW = ${LINE_UP.below.toFixed(4)};
      vec2 to = vec2(1.0 / ${LINE_UP.all}.0, ${LINE_UP.tall.toFixed(4)}), dx = sx * to, dy = sy * to;
      float row = floor(s.y);
      // Two of each next to each other. In the cold months, the lowest row is warm.
      bool front = fract(s.y) < LOW, warm = mod(row, 3.0) < 0.5 && czm_xCold > ${CHILLY};
      float pair = floor((front ? s.x : q.x) * 0.5), own = floor(hash(row * 7.1 + 3.0) * 16.0);
      float which = warm ? ${LINE_UP.cold}.0 + mod(pair + own, ${LINE_UP.warm}.0) : mod(pair * 3.0 + own, ${LINE_UP.cold}.0);
      vec2 f = front ? fract(s) : vec2(fract(q.x), q.y - row);
      vec4 thing = textureGrad(czm_xCounter, vec2((which + clamp(f.x, 0.02, 0.98)) * to.x, 1.0 - to.y + clamp(f.y, 0.0, 0.99) * to.y), dx, dy);
      thing.rgb = pow(thing.rgb / max(thing.a, 0.01), vec3(2.2));
      vec3 seen = thing.rgb;
      if (!front) {
        // A white wall behind, with a lamp under each shelf.
        float up = r.y - row;
        vec3 wall = vec3(0.70, 0.76, 0.80) * (0.55 + 0.5 * smoothstep(0.2, 1.0, up));
        if (up > 1.0) wall = vec3(1.15);
        else if (up < LOW) wall = vec3(0.42, 0.45, 0.48) * smoothstep(-0.35, LOW, up);
        // Where the drink stands, and the soft shade that it throws.
        float shade = exp(-pow((f.x - 0.5) / 0.36, 2.0)) * smoothstep(0.9, 0.3, up);
        seen = mix(wall * (1.0 - 0.38 * shade), thing.rgb * (0.86 + 0.3 * smoothstep(LOW, 1.0, f.y)), f.y > LOW && f.y < 1.0 ? thing.a : 0.0);
      }
      seen = mix(vec3(0.40, 0.42, 0.44), seen, near(s.x * 0.6));
      glowing = seen * mix(0.10, 0.95, czm_xNight);
      gloss = front ? 0.25 : 0.55;
      return seen * mix(0.95, 0.25, czm_xNight);
    }
    case 31: return printed(s) * (0.86 + 0.2 * noise(vec3(p.xy * 6.0, p.z * 2.0)));
    case 32: {
      // Lamps of a traffic light: rows of small diodes behind clear plastic, or a man in front of black.
      float which = mod(floor(extra), 8.0), on = lampOn(extra), man = 1.0;
      vec3 lit = which < 0.5 ? vec3(0.02, 0.85, 0.50) : which < 1.5 ? vec3(1.0, 0.52, 0.02) : which < 2.5 ? vec3(1.0, 0.055, 0.03) : which < 3.5 ? vec3(0.03, 0.80, 0.55) : vec3(1.0, 0.07, 0.03);
      vec2 q = s * 11.0;
      float diode = mix(0.72, smoothstep(0.55, 0.15, length(fract(q) - 0.5)) * 1.3, near(max(q.x, q.y)));
      if (which > 2.5) { man = smoothstep(0.35, 0.65, texture(u_sheet, s).a); diode = 0.9; }
      else if (length(s) > 1.0) discard;
      gloss = 0.5;
      glowing = lit * on * man * diode * 1.25;
      glare = on * man * mix(0.05, which > 2.5 ? 0.12 : 0.42, czm_xNight);
      return mix(vec3(0.016) + 0.03 * lit * man, lit * 0.3 * man, on);
    }
    case 33: {
      // A clock with the time of the app: hands on a white face, or four digits of seven bars each.
      float minutes = floor(czm_xHour * 60.0 + 0.01);
      if (extra > 0.5) {
        float r = length(s), turn = atan(s.x, s.y) / 6.28319;
        if (r > 1.0) discard;
        float black = step(0.95, r) + step(0.78, r) * step(r, 0.90) * step(abs(fract(turn * 12.0 + 0.5) - 0.5), 0.09);
        vec2 a = minutes * vec2(0.00872665, 0.1047198);
        vec2 up = s.x * sin(a) + s.y * cos(a), off = abs(s.x * cos(a) - s.y * sin(a));
        black += step(off.x, 0.065) * step(-0.14, up.x) * step(up.x, 0.52) + step(off.y, 0.042) * step(-0.18, up.y) * step(up.y, 0.80);
        vec3 face = mix(vec3(0.86, 0.83, 0.74), vec3(0.02), min(1.0, black));
        glowing = face * 0.8 * czm_xNight;
        return face * mix(1.1, 0.3, czm_xNight);
      }
      float place = floor(clamp(s.x / 2.95 + 2.0, 0.0, 3.0)), h = floor(minutes / 60.0), m = mod(minutes, 60.0);
      float digit = place < 0.5 ? floor(h / 10.0) : place < 1.5 ? mod(h, 10.0) : place < 2.5 ? floor(m / 10.0) : mod(m, 10.0);
      float bars = digit < 0.5 ? 125.0 : digit < 1.5 ? 24.0 : digit < 2.5 ? 79.0 : digit < 3.5 ? 31.0 : digit < 4.5 ? 58.0 : digit < 5.5 ? 55.0 : digit < 6.5 ? 119.0 : digit < 7.5 ? 25.0 : digit < 8.5 ? 127.0 : 63.0;
      vec2 q = s - vec2(place < 0.5 ? -4.6 : place < 1.5 ? -1.9 : place < 2.5 ? 1.9 : 4.6, 0.0);
      float bar = -1.0;
      if (abs(q.x) < 0.72) bar = abs(q.y - 2.1) < 0.24 ? 0.0 : abs(q.y) < 0.24 ? 1.0 : abs(q.y + 2.1) < 0.24 ? 2.0 : -1.0;
      else if (abs(q.x) < 1.12 && abs(q.y) < 2.1) bar = (q.x > 0.0 ? 3.0 : 5.0) + step(q.y, 0.0);
      float lit = bar < 0.0 ? 0.0 : mod(floor(bars / exp2(bar)), 2.0);
      lit = max(lit, step(abs(s.x), 0.24) * step(abs(abs(s.y) - 1.0), 0.24));
      glowing = c * lit * 1.3 * czm_xNight;
      glare = 0.2 * lit * czm_xNight;
      return mix(vec3(0.018), c * 1.5, lit);
    }
    case 34: {
      if (extra > 0.5) return worn * mix(0.93, mix(0.74, 1.12, smoothstep(0.42, 0.28, length(fract(s / 0.06) - 0.5))), near(s.x / 0.06));
      // Where the look goes from the opening on: across, along and up. The hole is as wide as its paint says.
      vec2 size = fsInput.attributes.color_0.rg * vec2(6.0, 16.0);
      vec3 px = dFdx(p), py = dFdy(p), look = p - czm_inverseModelView[3].xyz;
      vec2 sx = dFdx(s), sy = dFdy(s);
      vec3 way = vec3(vec2(dot(look, px * sy.y - py * sx.y), dot(look, py * sx.x - px * sy.x)) / (sx.x * sy.y - sx.y * sy.x), min(look.z, -0.01));
      // The stairs lead down 0.56 m for each metre, to a floor at 4.6 m. How far along the look they are, a wall beside them, and the end of the way below.
      float fall = way.z + 0.56 * way.y;
      float ground = min(fall < -1e-4 ? -0.56 * s.y / fall : 1e6, -4.6 / way.z);
      float side = (0.5 * size.x - s.x * sign(way.x)) / max(abs(way.x), 1e-4);
      float end = way.y > 0.0 ? (13.5 - s.y) / way.y : 1e6;
      // The street goes on behind the opening, with a ceiling below it that slopes like the stairs.
      float edge = way.y > 0.0 ? (size.y - s.y) / way.y : 1e6, above = 1e6;
      if (edge * way.z > -0.35) above = edge;
      else if (fall > 1e-4) {
        above = (0.56 * (size.y - s.y) - 0.35) / fall;
        if (above * way.z < -2.0) above = 1e6;
      }
      float far = min(min(ground, side), min(end, above));
      vec3 at_ = vec3(s, 0.0) + way * far;
      float rise = at_.z + min(0.56 * at_.y, 4.6), lamp = 0.0;
      vec3 seen;
      if (far == ground) {
        // Every step has a dark edge that does not slip.
        float step_ = at_.y / 0.30;
        seen = vec3(0.30, 0.295, 0.28) * (0.92 + 0.16 * noise(vec3(at_.xy * 7.0, 3.0)));
        if (at_.z > -4.5) seen *= mix(0.86, mix(0.30, 1.0, smoothstep(0.10, 0.17, fract(step_))) * (0.88 + 0.16 * fract(step_)), near(step_));
      } else if (far == side) {
        // Cream tiles with a blue band, and a rail to hold on to.
        vec2 q = vec2(at_.y / 0.30, at_.z / 0.15);
        seen = vec3(0.60, 0.575, 0.50) * mix(0.96, mix(0.74, 1.0, line(fract(q.x), 0.03, 0.97) * line(fract(q.y), 0.05, 0.95)), near(q.y));
        seen = mix(seen, vec3(0.03, 0.12, 0.42), line(rise, 1.35, 1.5));
        seen = mix(seen, vec3(0.62), line(rise, 0.82, 0.88)) * (1.0 - 0.45 * line(rise, 0.74, 0.82));
      } else if (far == above) {
        lamp = far == edge ? 0.0 : line(abs(at_.x), -1.0, 0.09);
        seen = mix(vec3(0.55), vec3(1.0), lamp);
      } else seen = mix(vec3(0.50, 0.48, 0.42), vec3(0.75, 0.50, 0.12), line(abs(at_.x), -1.0, 0.7) * line(rise, 0.9, 1.9));
      // The sky reaches the upper steps. Below there are lamps, day and night.
      float open_ = exp(0.85 * at_.z);
      glowing = seen * vec3(1.0, 0.965, 0.88) * mix(0.30, 0.55, czm_xNight) * (1.0 - 0.75 * open_) * (1.0 + 2.2 * lamp);
      weathered = 0.0;
      return seen * open_ * (1.0 - 0.8 * czm_xNight);
    }
    case 18: {
      glowing = c * 1.5 * czm_xNight;
      glare = 0.30 * czm_xNight;
      return c * mix(1.7, 0.3, czm_xNight);
    }
    case 35: {
      // Painted wood. The grain shows through the paint, which is worn off along a few cracks.
      vec2 q = s + hash(floor(p.x * 0.7) + floor(p.y * 0.7) * 13.0) * 9.0;
      float grain_ = 0.6 * noise(vec3(q.x * 42.0, q.y * 1.3, 1.0)) + 0.4 * noise(vec3(q.x * 110.0, q.y * 3.0, 5.0));
      float crack = smoothstep(0.74, 0.90, noise(vec3(q.x * 24.0, q.y * 0.8, 9.0)));
      gloss = 0.16;
      return worn * mix(1.0, (0.84 + 0.30 * grain_) * (1.0 - 0.55 * crack), near(q.x * 42.0));
    }
    case 19: { gloss = 0.8; return c; }
    case 20: {
      // A video screen. Its own pictures, extra of them below each other, and the lying ones from art.ts take turns.
      vec2 at = fract(s * vec2(3.0, 8.0)), dx = dFdx(s) * czm_xFine, dy = dFdy(s) * czm_xFine;
      float program = floor(s.x * 3.0) * 2.0 + floor(s.y * 2.0), turn = czm_xTime / 7.0 + program * 0.31;
      // A new picture comes in from the left.
      float shown = floor(turn) - step(smoothstep(0.0, 0.07, fract(turn)), at.x), pair = floor(shown / 2.0), photo = mod(pair * 3.0 + program, 7.0);
      vec2 dots = s * vec2(1536.0, 2048.0) / 3.0;
      float led = 1.0 - 0.18 * near(dots.x) * step(0.7, max(fract(dots.x), fract(dots.y)));
      vec3 shown_ = (mod(shown, 2.0) < 0.5 ? textureGrad(u_sheet, vec2(s.x, s.y - mod(pair, extra) * 0.125), dx, dy)
        : textureGrad(czm_xArt, vec2((mod(photo, 4.0) + at.x) * 0.25, 0.75 + (floor(photo / 4.0) + 1.0 - at.y) * 0.125), dx, dy)).rgb;
      shown_ = pow(shown_, vec3(2.0)) * led;
      glowing = shown_ * 1.15 * czm_xNight;
      return shown_ * mix(1.55, 0.2, czm_xNight);
    }
    case 36:
    case 37: {
      vec3 shown = pow((stuff < 36.5 ? texture(czm_xCounter, s, log2(czm_xFine)) : texture(czm_xArt, s, log2(czm_xFine))).rgb, vec3(2.2));
      // Cloth neither shines nor glows, but some light comes through.
      if (extra < 0.0) { glowing = shown * czm_xSky * 0.12; return shown; }
      glowing = shown * extra * czm_xNight;
      // Prints are dull: the sun would make dark ones pale.
      if (stuff < 36.5) gloss = 0.35;
      return shown * mix(1.0, 1.0 - 0.7 * min(extra, 1.0), czm_xNight);
    }
    case 21: { gloss = 1.0; return c * 0.35; }
    case 22: {
      // Signs of shops are lit as long as these are open.
      vec3 shown = printed(s);
      glowing = shown * 0.95 * czm_xNight * step(extra, czm_xShops);
      return shown * mix(1.35, 0.25, czm_xNight);
    }
  }
  return worn;
}
`;
