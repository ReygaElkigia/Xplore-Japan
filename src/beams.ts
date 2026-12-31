import { Cartesian3, Sampler, type Scene, Texture, TextureMagnificationFilter, TextureMinificationFilter } from "cesium";
import { shared } from "./shared";

/** Pixels and metres along each side of the picture, which has the player in the middle. */
const SIZE = 512;
const WIDE = 128;
const SCALE = SIZE / WIDE;

type Shape = (along: number, across: number) => number;
/** A picture in one colour, as strong as `shape` says from 0 to 1 for each spot from the middle, -1 to 1. */
function sprite(w: number, h: number, [r, g, b]: [number, number, number], shape: Shape): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const c = canvas.getContext("2d")!;
  const image = c.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) image.data.set([r, g, b, 255 * Math.min(1, Math.max(0, shape(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2)))], (y * w + x) * 4);
  c.putImageData(image, 0, 0);
  return canvas;
}
const soft = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Metres that the beams of a car reach, and how far they spread. */
const FAR = 22;
const SPREAD = 11;

/**
 * What moving things do to the ground around the player, seen from above and painted anew for each
 * frame: beams of cars in red, their red lamps in green, and the shade below things in blue. The
 * shaders read it in `lampsAt` and `walkedLight`.
 */
export class Beams {
  // The page writes this picture and hands it over, so it should stay in the memory of the computer.
  private readonly c = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE }).getContext("2d", { willReadFrequently: true })!;
  private west = 0;
  private south = 0;
  /** Square roots, because the shader squares what it reads. */
  private readonly beam = sprite(96, 48, [255, 0, 0], (u, v) => {
    const s = (u + 1) / 2;
    // Two lamps, each with its own cone, that melt into one.
    const lamp = (at: number) => {
      const off = (v * SPREAD) / 2 - at * (1 + s * 1.2);
      const wide = 0.5 + s * 3.4;
      return Math.exp(-((off / wide) ** 2) * 1.3);
    };
    return Math.sqrt((lamp(0.62) + lamp(-0.62)) * 0.62 * soft(0, 0.07, s) * (1 - soft(0.35, 1, s)) * (1 - 0.45 * s));
  });
  private readonly tail = sprite(24, 24, [0, 255, 0], (u, v) => Math.sqrt(Math.max(0, 1 - Math.hypot(u, v))) * 0.9);
  private readonly shade = sprite(64, 32, [0, 0, 255], (u, v) => {
    const [dx, dy] = [Math.max(0, Math.abs(u) - 0.74) / 0.26, Math.max(0, Math.abs(v) - 0.55) / 0.45];
    return 0.92 * (1 - soft(0, 1, Math.hypot(dx, dy)));
  });
  private readonly foot = sprite(16, 16, [0, 0, 255], (u, v) => 0.62 * (1 - soft(0.1, 1, Math.hypot(u, v))));
  private texture?: Texture;

  constructor(private readonly scene: Scene) {}

  begin(): void {
    const { x, y } = shared.player;
    // Whole pixels, so that the picture does not crawl over the ground.
    [this.west, this.south] = [x, y].map((v) => Math.round(v * SCALE) / SCALE - WIDE / 2);
    const { c } = this;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "copy";
    c.globalAlpha = 1;
    c.fillStyle = "#000";
    c.fillRect(0, 0, SIZE, SIZE);
    c.globalCompositeOperation = "lighter";
  }

  private near(x: number, y: number, room: number): boolean {
    return x > this.west - room && x < this.west + WIDE + room && y > this.south - room && y < this.south + WIDE + room;
  }

  car(x: number, y: number, heading: number, length: number, width: number, lit: number, brakes: boolean, share: number): void {
    if (!this.near(x, y, FAR + 5)) return;
    const { c } = this;
    const [cos, sin] = [Math.cos(heading) * SCALE, Math.sin(heading) * SCALE];
    c.setTransform(cos, -sin, sin, cos, (x - this.west) * SCALE, SIZE - (y - this.south) * SCALE);
    c.globalAlpha = share;
    c.drawImage(this.shade, -length / 2 - 0.35, -width / 2 - 0.4, length + 0.7, width + 0.8);
    if (shared.night < 0.02) return;
    if (lit > 0) c.drawImage(this.beam, length / 2 - 0.4, -SPREAD / 2, FAR, SPREAD);
    c.globalAlpha = share * (brakes ? 1 : 0.42 * lit);
    if (c.globalAlpha > 0) c.drawImage(this.tail, -length / 2 - 3.1, -width / 2 - 1.1, 4.4, width + 2.2);
  }

  person(x: number, y: number): void {
    if (!this.near(x, y, 1)) return;
    const { c } = this;
    c.setTransform(SCALE, 0, 0, SCALE, (x - this.west) * SCALE, SIZE - (y - this.south) * SCALE);
    c.globalAlpha = 1;
    c.drawImage(this.foot, -0.55, -0.55, 1.1, 1.1);
  }

  send(): void {
    const { c } = this;
    // Outside, the shaders go on with the last pixel.
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    c.strokeStyle = "#000";
    c.lineWidth = 2;
    c.strokeRect(0, 0, SIZE, SIZE);
    if (this.texture) this.texture.copyFrom({ source: c.canvas });
    else {
      const smooth = { minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR };
      this.texture = new Texture({ context: this.scene.context, source: c.canvas, sampler: new Sampler(smooth) });
    }
    shared.beams = this.texture;
    Cartesian3.fromElements(this.west, this.south, 1 / WIDE, shared.beamsAt);
  }

  clear(): void {
    shared.beams = undefined;
  }
}
