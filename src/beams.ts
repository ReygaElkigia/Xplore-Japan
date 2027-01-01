import { BlendingState, BoundingRectangle, Buffer, BufferUsage, Cartesian3, ClearCommand, Color, ComponentDatatype, DrawCommand, Framebuffer, PassState, PrimitiveType, RenderState, Sampler, type Scene, ShaderProgram, Texture, TextureMagnificationFilter, TextureMinificationFilter, VertexArray } from "cesium";
import { shared } from "./shared";

/** Pixels and metres along each side of the picture, which has the player in the middle. */
const SIZE = 512;
const WIDE = 128;
const SCALE = SIZE / WIDE;
/** Metres that the beams of a car reach, and how far they spread. */
const FAR = 22;
const SPREAD = 11;

/** What is painted: the shade below a person and below a car, its beams, and the light of its red lamps. */
const [FOOT, SHADE, BEAM, TAIL] = [0, 1, 2, 3];
/** The most of them in a picture, and the numbers that each has: where its middle is, half of its length and width, which way it points, how strong it is, and what it is. */
const MOST = 640;
const NUMBERS = 8;

const PLACE = /* glsl */ `
in vec2 corner;
in vec4 spot;
in vec4 look;
out vec2 v_at;
flat out vec2 v_look;
void main() {
  v_at = corner;
  v_look = look.zw;
  vec2 p = corner * spot.zw;
  gl_Position = vec4((spot.xy + vec2(p.x * look.x - p.y * look.y, p.x * look.y + p.y * look.x)) * ${(2 / WIDE).toFixed(6)}, 0.0, 1.0);
}`;
/** Beams are stored as square roots, because the shaders square what they read. */
const PAINT = /* glsl */ `
in vec2 v_at;
flat in vec2 v_look;
// One of the two lamps of a car. Each has its own cone.
float lamp(float side, float s) {
  float off = v_at.y * ${(SPREAD / 2).toFixed(1)} - side * (1.0 + s * 1.2), wide = 0.5 + s * 3.4;
  return exp(-off * off / (wide * wide) * 1.3);
}
void main() {
  vec3 light = vec3(0.0);
  float away = length(v_at), s = v_at.x * 0.5 + 0.5;
  if (v_look.y < 0.5) light.b = 0.62 * (1.0 - smoothstep(0.1, 1.0, away));
  else if (v_look.y < 1.5) light.b = 0.92 * (1.0 - smoothstep(0.0, 1.0, length(max(abs(v_at) - vec2(0.74, 0.55), 0.0) / vec2(0.26, 0.45))));
  else if (v_look.y < 2.5) light.r = sqrt((lamp(0.62, s) + lamp(-0.62, s)) * 0.62 * smoothstep(0.0, 0.07, s) * (1.0 - smoothstep(0.35, 1.0, s)) * (1.0 - 0.45 * s));
  else light.g = 0.9 * sqrt(max(0.0, 1.0 - away));
  out_FragColor = vec4(light, v_look.x);
}`;

/**
 * What moving things do to the ground around the player, seen from above and painted anew for each
 * frame: beams of cars in red, their red lamps in green, and the shade below things in blue. The
 * shaders read it in `lampsAt` and `walkedLight`.
 */
export class Beams {
  private readonly all = new Float32Array(MOST * NUMBERS);
  private count = 0;
  private x = 0;
  private y = 0;
  private brush?: ReturnType<Beams["make"]>;

  constructor(private readonly scene: Scene) {}

  private make() {
    const { context } = this.scene;
    const numbers = (typedArray: Float32Array, usage: number) => Buffer.createVertexBuffer({ context, typedArray, usage });
    const float = { componentDatatype: ComponentDatatype.FLOAT };
    const [corners, things] = [numbers(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), BufferUsage.STATIC_DRAW), numbers(this.all, BufferUsage.STREAM_DRAW)];
    const ofEach = { ...float, vertexBuffer: things, componentsPerAttribute: 4, strideInBytes: NUMBERS * 4, instanceDivisor: 1 };
    const smooth = { minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR };
    const texture = new Texture({ context, width: SIZE, height: SIZE, sampler: new Sampler(smooth) });
    const command = new DrawCommand({
      owner: this,
      vertexArray: new VertexArray({ context, attributes: [{ ...float, index: 0, vertexBuffer: corners, componentsPerAttribute: 2 }, { ...ofEach, index: 1 }, { ...ofEach, index: 2, offsetInBytes: 16 }] }),
      shaderProgram: ShaderProgram.fromCache({ context, vertexShaderSource: PLACE, fragmentShaderSource: PAINT, attributeLocations: { corner: 0, spot: 1, look: 2 } }),
      renderState: RenderState.fromCache({ blending: BlendingState.ADDITIVE_BLEND }),
      primitiveType: PrimitiveType.TRIANGLE_STRIP,
    });
    const pass = Object.assign(new PassState(context), {
      framebuffer: new Framebuffer({ context, colorTextures: [texture], destroyAttachments: false }),
      viewport: new BoundingRectangle(0, 0, SIZE, SIZE),
      // Outside, the shaders go on with the last pixel. So that one stays black.
      scissorTest: { enabled: true, rectangle: new BoundingRectangle(1, 1, SIZE - 2, SIZE - 2) },
    });
    return { texture, things, command, pass, wipe: new ClearCommand({ color: Color.BLACK }) };
  }

  begin(): void {
    // Whole pixels, so that the picture does not crawl over the ground.
    [this.x, this.y] = [shared.player.x, shared.player.y].map((v) => Math.round(v * SCALE) / SCALE);
    this.count = 0;
  }

  /** `ahead` is how many metres its middle is in front of that of the thing. */
  private add(x: number, y: number, cos: number, sin: number, ahead: number, long: number, wide: number, strong: number, what: number): void {
    const [east, north] = [x + cos * ahead - this.x, y + sin * ahead - this.y];
    const reach = WIDE / 2 + Math.max(long, wide) * 1.5;
    if (Math.abs(east) > reach || Math.abs(north) > reach || this.count === MOST) return;
    const { all } = this;
    const at = this.count++ * NUMBERS;
    all[at] = east;
    all[at + 1] = north;
    all[at + 2] = long;
    all[at + 3] = wide;
    all[at + 4] = cos;
    all[at + 5] = sin;
    all[at + 6] = strong;
    all[at + 7] = what;
  }

  car(x: number, y: number, heading: number, length: number, width: number, lit: number, brakes: boolean, share: number): void {
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    this.add(x, y, cos, sin, 0, length / 2 + 0.35, width / 2 + 0.4, share, SHADE);
    if (shared.night < 0.02) return;
    if (lit > 0) this.add(x, y, cos, sin, (length + FAR) / 2 - 0.4, FAR / 2, SPREAD / 2, share, BEAM);
    if (lit > 0 || brakes) this.add(x, y, cos, sin, -length / 2 - 0.9, 2.2, width / 2 + 1.1, share * (brakes ? 1 : 0.42 * lit), TAIL);
  }

  person(x: number, y: number): void {
    this.add(x, y, 1, 0, 0, 0.55, 0.55, 1, FOOT);
  }

  send(): void {
    const { context } = this.scene;
    const { texture, things, command, pass, wipe } = (this.brush ??= this.make());
    wipe.execute(context, pass);
    if (this.count) {
      things.copyFromArrayView(this.all.subarray(0, this.count * NUMBERS));
      command.instanceCount = this.count;
      command.execute(context, pass);
    }
    shared.beams = texture;
    Cartesian3.fromElements(this.x - WIDE / 2, this.y - WIDE / 2, 1 / WIDE, shared.beamsAt);
  }

  clear(): void {
    shared.beams = undefined;
  }
}
