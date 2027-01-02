import { Axis, BoundingSphere, Cartesian3, type CustomShader, Matrix4, Model, PixelDatatype, PixelFormat, Sampler, type Scene, ShadowMode, Texture, TextureMagnificationFilter, TextureMinificationFilter, Transforms } from "cesium";
import type { Span } from "./mesh";
import { drawOnly, joined, type View } from "./parts";
import { OWN_LIGHT } from "./shaders";
import { shared } from "./shared";
import { moves } from "./shadow-maps";
import { hypot } from "./shapes";
import type { Shell } from "./shell";

/** Metres to the edge of what can move around, and how far the player walks before that follows. */
const REACH = 420;
const STEP = 64;

/**
 * Many things that move, drawn as one model. Where they are goes to the graphics chip as a small
 * picture of numbers, with a row for each thing, and the shader puts every corner in its place.
 */
export class Movers {
  readonly values: Float32Array;
  private readonly models: Model[] = [];
  private readonly texture: Texture;
  private readonly home = new Matrix4();
  private readonly from = new Cartesian3();
  private readonly there: boolean[] = [];
  private readonly ball = new BoundingSphere();
  private balls: [up: number, radius: number][] = [];

  constructor(
    private readonly scene: Scene,
    private readonly key: "cars" | "people",
    readonly count: number,
    private readonly texels: number,
    /** Up to how many metres they are drawn in each shape, from the finest on. */
    private readonly fine: [first: number, second: number, third: number],
    /** The shape that is enough for each map of shadows. */
    private readonly cast: number[],
  ) {
    this.values = new Float32Array(count * texels * 4);
    const exact = { minificationFilter: TextureMinificationFilter.NEAREST, magnificationFilter: TextureMagnificationFilter.NEAREST };
    this.texture = new Texture({ context: scene.context, pixelFormat: PixelFormat.RGBA, pixelDatatype: PixelDatatype.FLOAT, flipY: false, sampler: new Sampler(exact), source: this.source });
  }
  private get source() {
    return { width: this.texels, height: this.count, arrayBufferView: this.values };
  }

  /** `balls` are around each thing: how high the middle is, and how far it is from there to the edge. */
  async build(shell: Shell, customShader: CustomShader, balls: [up: number, radius: number][]): Promise<void> {
    this.balls = balls;
    await this.load(shell, customShader, () => true);
  }
  /** Something clear that moves with those that have it at the moment. */
  async cover(shell: Shell, customShader: CustomShader, has: (slot: number) => boolean): Promise<void> {
    await this.load(shell, customShader, has, ShadowMode.DISABLED);
  }

  private async load(shell: Shell, customShader: CustomShader, has: (slot: number) => boolean, shadows = ShadowMode.ENABLED): Promise<void> {
    const { spans } = shell;
    const url = URL.createObjectURL(shell.toFile(REACH, 60));
    try {
      const model = await Model.fromGltfAsync({ url, customShader, shadows, upAxis: Axis.Z, forwardAxis: Axis.X, allowPicking: false, show: false, ...OWN_LIGHT });
      this.models.push(this.scene.primitives.add(model) as Model);
      drawOnly(model, (view) => this.seen(view, model, spans, has));
      moves(model);
      await new Promise<void>((done, fail) => {
        model.readyEvent.addEventListener(() => done());
        model.errorEvent.addEventListener((err: unknown) => fail(err));
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  get ready(): boolean {
    return !!this.models[0]?.ready;
  }
  set show(on: boolean) {
    for (const model of this.models) model.show = on;
  }
  get show(): boolean {
    return !!this.models[0]?.show;
  }
  destroy(): void {
    for (const model of this.models) this.scene.primitives.remove(model);
    if (shared[this.key] === this.texture) shared[this.key] = undefined;
    this.texture.destroy();
  }

  /** The spot that all places are measured from. */
  settle(lon: number, lat: number, height: number): void {
    Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(lon, lat, height), undefined, this.home);
    this.from.x = Infinity;
    this.follow(Cartesian3.ZERO);
  }

  /** Puts thing number `slot` at a spot, until it is taken away again. The other numbers of its row are up to the caller. */
  put(slot: number, x: number, y: number, z: number, heading: number): number {
    const at = slot * this.texels * 4;
    this.there[slot] = true;
    this.values[at] = x - this.from.x;
    this.values[at + 1] = y - this.from.y;
    this.values[at + 2] = z - this.from.z;
    this.values[at + 3] = heading;
    return at + 4;
  }
  take(slot: number): void {
    this.there[slot] = false;
  }

  /** Those that are there and can be seen. From afar and for shadows, the coarser shapes do. */
  private seen({ map, shows }: View, { modelMatrix }: Model, spans: Shell["spans"], has: (slot: number) => boolean): Span[] {
    const { ball, values, fine, cast } = this;
    const eye = this.scene.camera.positionWC;
    const found: Span[] = [];
    for (let slot = 0; slot < this.count; slot++) {
      if (!this.there[slot] || !has(slot)) continue;
      const at = slot * this.texels * 4;
      const [up, radius] = this.balls[slot];
      Matrix4.multiplyByPoint(modelMatrix, Cartesian3.fromElements(values[at], values[at + 1], values[at + 2] + up, ball.center), ball.center);
      ball.radius = radius;
      if (!shows(ball)) continue;
      const far = Cartesian3.distance(ball.center, eye);
      const shape = map === undefined ? +(far > fine[0]) + +(far > fine[1]) + +(far > fine[2]) : cast[map];
      found.push(spans[slot][shape]);
    }
    return joined(found);
  }

  /** To be called before `put` in every frame. Numbers near zero are exact, so places count from near the player. */
  follow({ x, y, z }: { x: number; y: number; z: number }): void {
    const { models, from, home } = this;
    if (!models.length || hypot(x - from.x, y - from.y) < STEP * 1.5) return;
    Cartesian3.fromElements(Math.round(x / STEP) * STEP, Math.round(y / STEP) * STEP, Math.round(z / 8) * 8, from);
    for (const model of models) Matrix4.multiplyByTranslation(home, from, model.modelMatrix);
  }

  send(): void {
    this.texture.copyFrom({ source: this.source });
    shared[this.key] = this.texture;
  }
}
