import { Cartesian3, Sampler, type Scene, Texture, TextureMagnificationFilter, TextureMinificationFilter } from "cesium";
import { type P2, SEASONAL } from "./mesh";
import { hypot } from "./shapes";
import { shared } from "./shared";

/** Pixels and metres along each side of the picture. */
const SIZE = 512;
const WIDE = 256;
const SCALE = SIZE / WIDE;
/** A new picture when the player is this far from the middle of the last one, in metres. */
const APART = 28;
/** Numbers per lamp, see `Mesh.lamp`. */
export const PER_LAMP = 8;

interface Group {
  lon: number;
  lat: number;
  lamps: ArrayLike<number>;
  /** Turned to the left, in radians. */
  turn: number;
}

/**
 * The lamplight on the streets around, as a picture seen from above. Reading one spot of it
 * is far less work for the graphics chip than adding up hundreds of lamps for every pixel.
 */
export class Lamps {
  private readonly groups = new Map<string, Group>();
  private readonly canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  private readonly spots = new Map<string, HTMLCanvasElement>();
  private changed = true;
  private lights = 0;
  private shops = 0;
  private painted = 0;

  /** `place` gives the metres east and north of where the player arrived. */
  constructor(
    private readonly scene: Scene,
    private readonly place: (lon: number, lat: number) => P2,
  ) {}

  set(key: string, lon: number, lat: number, lamps: ArrayLike<number>, turn = 0): void {
    if (!lamps.length) return;
    this.groups.set(key, { lon, lat, lamps, turn });
    this.changed = true;
  }

  remove(key: string): void {
    this.changed = this.groups.delete(key) || this.changed;
  }

  clear(): void {
    this.groups.clear();
    this.changed = true;
  }

  /** The player has arrived somewhere, so all distances are new. */
  enter(): void {
    this.changed = true;
  }

  /** Paints a new picture when lamps came or went, or the player walked on. */
  update(): void {
    if (shared.night <= 0) return;
    const { x, y } = shared.player;
    const { lampsAt, lights } = shared;
    if (Math.abs(lights.x - this.lights) > 0.1 || Math.abs(shared.shops - this.shops) > 0.01) {
      this.lights = lights.x;
      this.shops = shared.shops;
      this.changed = true;
    }
    const away = hypot(x - lampsAt.x - WIDE / 2, y - lampsAt.y - WIDE / 2);
    const now = performance.now();
    if (!(this.changed && now - this.painted > 400) && away < APART) return;
    this.changed = false;
    this.painted = now;
    const [west, south] = [Math.round(x) - WIDE / 2, Math.round(y) - WIDE / 2];
    const c = this.canvas.getContext("2d")!;
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    c.fillStyle = "#000";
    c.fillRect(0, 0, SIZE, SIZE);
    c.globalCompositeOperation = "lighter";
    for (const { lon, lat, lamps, turn } of this.groups.values()) {
      const [east, north] = this.place(lon, lat);
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      for (let i = 0; i < lamps.length; i += PER_LAMP) {
        if (lamps[i + 7] > this.shops) continue;
        const reach = lamps[i + 5] * SCALE;
        const left = (east + lamps[i] * cos - lamps[i + 1] * sin - west) * SCALE;
        const top = SIZE - (north + lamps[i] * sin + lamps[i + 1] * cos - south) * SCALE;
        if (left < -reach || left > SIZE + reach || top < -reach || top > SIZE + reach) continue;
        const power = lamps[i + 6];
        c.globalAlpha = power < SEASONAL ? Math.min(1, power) : (power - SEASONAL) * lights.x;
        if (!c.globalAlpha) continue;
        c.drawImage(this.spot(lamps[i + 2], lamps[i + 3], lamps[i + 4]), left - reach, top - reach, reach * 2, reach * 2);
      }
    }
    // The shader takes the light to end where the picture does.
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    c.strokeStyle = "#000";
    c.lineWidth = 2;
    c.strokeRect(0, 0, SIZE, SIZE);
    if (shared.lamps) shared.lamps.copyFrom({ source: this.canvas });
    else {
      const smooth = { minificationFilter: TextureMinificationFilter.LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR };
      shared.lamps = new Texture({ context: this.scene.context, source: this.canvas, sampler: new Sampler(smooth) });
    }
    Cartesian3.fromElements(west, south, 1 / WIDE, lampsAt);
  }

  /** The light around one lamp. The shader squares what it reads, so this holds square roots. */
  private spot(r: number, g: number, b: number): HTMLCanvasElement {
    const key = [r, g, b].map((n) => Math.round(Math.sqrt(n) * 16) * 16).join();
    let canvas = this.spots.get(key);
    if (!canvas) {
      const half = 32;
      canvas = Object.assign(document.createElement("canvas"), { width: half * 2, height: half * 2 });
      const c = canvas.getContext("2d")!;
      const fade = c.createRadialGradient(half, half, 0, half, half, half);
      for (let i = 0; i <= 10; i++) {
        const d = (i / 10) * 3;
        const light = (1 + d * d) ** -0.75 - (1 + 9) ** -0.75;
        fade.addColorStop(i / 10, `rgba(${key},${Math.max(0, light / (1 - 10 ** -0.75))})`);
      }
      c.fillStyle = fade;
      c.fillRect(0, 0, half * 2, half * 2);
      this.spots.set(key, canvas);
    }
    return canvas;
  }
}
