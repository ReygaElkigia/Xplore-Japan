import { type Held, shapeOf, Skin } from "./held-shapes";
import type { Food, Item } from "./items";
import { LABELS, labels } from "./labels";
import type { Mesh, P3 } from "./mesh";

/** Pixels along the sides of a picture, and samples per pixel in both directions. */
const SIZE = 224;
/** From where each thing looks best: how far it is turned to the left, tipped towards the eye and to the side, in radians. */
const VIEWS: Record<string, P3> = {
  umbrella: [0.35, 0.42, 0.42],
  torch: [0.5, 0.25, 0.95],
  phone: [0.42, 0.14, 0.1],
  camera: [0.5, 0.26, 0],
  boat: [0.6, 0.72, 0],
  cone: [0.4, 0.2, 0.12],
  skewer: [0.4, 0.2, 0.62],
  riceball: [0.4, 0.12, 0],
  bun: [0.42, 0.16, 0],
  sandwich: [0.62, 0.2, 0],
  fish: [0.35, 0.1, 0.5],
  usual: [0.4, 0.24, 0],
};

const VERTEX = `
attribute vec3 point, normal;
attribute vec2 spot, stuff;
attribute vec3 color;
uniform mat3 turn;
uniform vec4 fit;
const float DEEP = 0.9;
varying vec3 n, c;
varying vec2 s, k;
void main() {
  vec3 p = turn * point;
  n = turn * normal;
  c = color;
  s = spot;
  k = stuff;
  // The eye looks along x. What is nearer has the smaller depth.
  gl_Position = vec4((-p.y - fit.x) * fit.z, (p.z - fit.y) * fit.w, p.x * DEEP, 1.0);
}`;
const FRAGMENT = `
precision highp float;
varying vec3 n, c;
varying vec2 s, k;
uniform sampler2D sheet;
void main() {
  float stuff = floor(k.x + 0.5);
  if (stuff == ${Skin.drip}.0) discard;
  vec3 m = normalize(n);
  if (m.x > 0.0) m = -m;
  vec3 color = pow(c / 255.0, vec3(2.2));
  if (stuff == ${Skin.label}.0) color = pow(texture2D(sheet, s).rgb, vec3(2.2));
  if (stuff == ${Skin.screen}.0) color = pow(texture2D(sheet, mix(vec2(${LABELS.map.slice(0, 2).join()}), vec2(${LABELS.map.slice(2).join()}), s)).rgb, vec3(2.2));
  if (stuff == ${Skin.crust}.0 && k.y > 0.5 && k.y < 1.5) color *= 0.72 + 0.28 * smoothstep(0.0, 0.16, min(abs(fract((s.x + s.y) * 62.0) - 0.5), abs(fract((s.x - s.y) * 62.0) - 0.5)));
  // A window at the upper left, and a white table below.
  float key = max(dot(m, normalize(vec3(-0.62, 0.42, 0.66))), 0.0), fill = max(dot(m, normalize(vec3(-0.7, -0.7, 0.1))), 0.0);
  vec3 light = color * (0.34 + 0.95 * key + 0.24 * fill + 0.16 * max(m.z, 0.0));
  float shiny = stuff == ${Skin.metal}.0 ? 0.75 : stuff == ${Skin.gloss}.0 || stuff == ${Skin.label}.0 || stuff == ${Skin.sauce}.0 || stuff == ${Skin.lens}.0 || stuff == ${Skin.screen}.0 ? 0.5 : stuff == ${Skin.rubber}.0 ? 0.16 : 0.07;
  vec3 half_ = normalize(normalize(vec3(-0.62, 0.42, 0.66)) + vec3(-1.0, 0.0, 0.0));
  light += shiny * pow(max(dot(m, half_), 0.0), 42.0);
  if (stuff == ${Skin.metal}.0) light = mix(light, color * (0.35 + 1.1 * smoothstep(-0.25, 0.55, m.z + 0.3 * m.y)), 0.6);
  float seen = 1.0;
  if (stuff == ${Skin.film}.0) {
    // Bluer than it is, as it lies on a pale card, with a darker hem.
    float hem = smoothstep(0.018, 0.006, abs(s.y - 0.535));
    seen = 0.34 + 0.4 * pow(1.0 - abs(m.x), 2.0) + 0.3 * hem;
    light = mix(mix(vec3(0.1, 0.27, 0.48), vec3(0.42, 0.66, 0.84), key), vec3(0.06, 0.2, 0.4), 0.6 * hem);
  }
  if (stuff == ${Skin.bottle}.0) {
    bool full = s.y < k.y;
    seen = full ? 0.86 : 0.34;
    light = full ? light : mix(vec3(0.62, 0.72, 0.78), vec3(1.0), key);
    light += 0.8 * smoothstep(0.972, 0.99, dot(m, normalize(vec3(-0.72, 0.62, 0.12))));
    seen = clamp(seen + 0.6 * pow(1.0 - abs(m.x), 3.0), 0.0, 1.0);
  }
  gl_FragColor = vec4(pow(clamp(light, 0.0, 1.0), vec3(0.4545)), 1.0) * seen;
}`;

type P2 = [number, number];
const pictures = new Map<string, HTMLCanvasElement>();
let press: ReturnType<typeof setUp> | undefined;

/** A small stage of its own, which draws one thing after the other. */
function setUp() {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const gl = canvas.getContext("webgl", { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return;
  const program = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, labels());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return { canvas, gl, program };
}

/** A picture of a certain size in pixels, of which so many are a metre. What it shows stands on its lower edge. */
interface Frame {
  wide: number;
  tall: number;
  metre: number;
}
/** Without a frame, the thing fills the picture. */
function draw({ solid, clear }: Held, [yaw, tip, side]: P3, frame?: Frame): HTMLCanvasElement {
  const { canvas, gl, program } = (press ??= setUp())!;
  const [width, height] = frame ? [frame.wide, frame.tall] : [SIZE, SIZE];
  Object.assign(canvas, { width, height });
  const [cy, sy, ct, st, cs, ss] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tip), Math.sin(tip), Math.cos(side), Math.sin(side)];
  // First around the upright axis, then the top towards the eye, then to the side.
  const turned = ([x, y, z]: P3): P3 => {
    [x, y] = [x * cy - y * sy, x * sy + y * cy];
    [x, z] = [x * ct - z * st, x * st + z * ct];
    return [x, y * cs - z * ss, y * ss + z * cs];
  };
  const shapes = [solid, ...(clear ? [clear] : [])].map((mesh: Mesh) => mesh.raw);
  const [low, high]: [P2, P2] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (const { points } of shapes)
    for (let i = 0; i < points.length; i += 3) {
      const [, y, z] = turned([points[i], points[i + 1], points[i + 2]]);
      low[0] = Math.min(low[0], -y);
      high[0] = Math.max(high[0], -y);
      low[1] = Math.min(low[1], z);
      high[1] = Math.max(high[1], z);
    }
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const scale = 1.86 / Math.max(high[0] - low[0], high[1] - low[1]);
  const middle = (low[0] + high[0]) / 2;
  if (frame) gl.uniform4f(at("fit"), middle, low[1] + height / 2 / frame.metre, (2 * frame.metre) / width, (2 * frame.metre) / height);
  else gl.uniform4f(at("fit"), middle, (low[1] + high[1]) / 2, scale, scale);
  const [a, b, c] = [turned([1, 0, 0]), turned([0, 1, 0]), turned([0, 0, 1])];
  gl.uniformMatrix3fv(at("turn"), false, [...a, ...b, ...c]);
  shapes.forEach(({ points, normals, spots, stuffs, colors, corners }, i) => {
    // What is clear lets one see what is behind it.
    gl.depthMask(i === 0);
    const buffers = ([["point", 3, points], ["normal", 3, normals], ["spot", 2, spots], ["stuff", 2, stuffs], ["color", 4, colors]] as const).map(([name, size, values]) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
      const place = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, name === "color" ? 3 : size, gl.FLOAT, false, size * 4, 0);
      return buffer;
    });
    const order = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(corners), gl.STATIC_DRAW);
    gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_SHORT, 0);
    for (const buffer of [...buffers, order]) gl.deleteBuffer(buffer);
  });
  gl.depthMask(true);
  const picture = Object.assign(document.createElement("canvas"), { width, height });
  picture.getContext("2d")!.drawImage(canvas, 0, 0);
  return picture;
}
/** Something as it stands on a shelf, seen from the front. */
export const standing = (item: Item, frame: Frame) => draw(shapeOf(item), [0, 0, 0], frame);

/** A picture of something in the bag or on sale, drawn from the shape that it has in the hand with so much of it left. */
export function portrait(item: Item | Food, left = 1): HTMLCanvasElement {
  const key = `${item.id} ${left}`;
  let picture = pictures.get(key);
  if (!picture) pictures.set(key, (picture = draw(shapeOf(item, left), VIEWS[item.id] ?? VIEWS[(item as Food).shape] ?? VIEWS.usual)));
  const copy = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  copy.getContext("2d")!.drawImage(picture, 0, 0);
  return copy;
}
/** Gives back the small stage. Browsers only allow a few of them. */
export function putAway(): void {
  press?.gl.getExtension("WEBGL_lose_context")?.loseContext();
  press = undefined;
}
