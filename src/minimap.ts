import { NAMES, wrap } from "./compass";
import { toMap } from "./map";
import { GSI } from "./map-data";
import { fileFrom } from "./patience";

/** How close the pictures of the map are, and how many of them fit from one side to the other: about 290 metres. */
const LEVEL = 17;
const ACROSS = 1.17;
/** Pictures so far beyond the edge are already asked for, and those further away than this are given up again. */
const AHEAD = 0.4;
const KEPT = 2;
/** Milliseconds until one asks once more for what a long gap in the connection took. */
const AGAIN = 20_000;

/** The streets around the player in the corner of the screen, with north at the top. */
export class Minimap {
  private readonly canvas = document.querySelector<HTMLCanvasElement>("#minimap canvas")!;
  private readonly ctx = this.canvas.getContext("2d", { alpha: false })!;
  private readonly arrow = document.querySelector<SVGElement>("#minimap svg")!;
  private readonly way = document.querySelector<HTMLElement>("#minimap figcaption")!;
  /** By column and row. Nothing for those that are on their way, or that do not exist. */
  private readonly tiles = new Map<string, ImageBitmap | undefined>();
  /** Where the player is, in pictures, and what the left and the upper edge show, in pixels. */
  private at: [x: number, y: number] = [0, 0];
  private edge: [left: number, top: number] = [0, 0];
  /** Which way the arrow points, in degrees, without a leap in the north. */
  private turn = 0;
  private fine = 0;

  constructor() {
    new ResizeObserver(() => this.fit()).observe(this.canvas);
  }

  /** About ten times a second. In between, the browser turns the arrow on. Before a trip, it brings the map of where one goes. */
  show({ lon, lat, heading }: { lon: number; lat: number; heading: number }): void {
    const [x, y] = toMap(lon, lat);
    this.at = [x * 2 ** LEVEL, y * 2 ** LEVEL];
    if (this.fine !== devicePixelRatio) this.fit();
    this.draw();
    this.turn += wrap(heading - this.turn);
    this.arrow.style.transform = `rotate(${this.turn.toFixed(1)}deg)`;
    const way = NAMES[((Math.round(heading / 45) % 8) + 8) % 8];
    if (this.way.textContent !== way) this.way.textContent = way;
  }

  /** As many pixels as the screen has there, so that the names stay sharp. */
  private fit(): void {
    const { canvas } = this;
    this.fine = devicePixelRatio;
    const wide = Math.round(canvas.clientWidth * this.fine);
    if (!wide || wide === canvas.width) return;
    canvas.width = canvas.height = wide;
    this.draw(true);
  }

  /** Paints the map, if it would look any different from the last time. */
  private draw(anew = false): void {
    const { ctx, canvas, at: [x, y] } = this;
    const each = Math.round(canvas.width / ACROSS);
    const [left, top] = [x, y].map((v) => Math.round(v * each - canvas.width / 2));
    if (!anew && left === this.edge[0] && top === this.edge[1]) return;
    this.edge = [left, top];
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#e8ecef";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const reach = ACROSS / 2 + AHEAD;
    for (let i = Math.floor(x - reach); i <= x + reach; i++)
      for (let j = Math.floor(y - reach); j <= y + reach; j++) {
        const tile = this.tile(i, j);
        if (tile) ctx.drawImage(tile, i * each - left, j * each - top, each, each);
      }
  }

  private tile(i: number, j: number): ImageBitmap | undefined {
    const { tiles, at: [x, y] } = this;
    const key = `${i}/${j}`;
    if (tiles.has(key)) return tiles.get(key);
    for (const [old, tile] of tiles) {
      const [a, b] = old.split("/").map(Number);
      if (Math.abs(a + 0.5 - x) < KEPT && Math.abs(b + 0.5 - y) < KEPT) continue;
      tile?.close();
      tiles.delete(old);
    }
    tiles.set(key, undefined);
    void this.bring(key);
  }

  private async bring(key: string): Promise<void> {
    const { tiles } = this;
    try {
      const file = await fileFrom(`${GSI}/pale/${LEVEL}/${key}.png`);
      // Far out at sea there is none, and by now one may be somewhere else.
      if (!file || !tiles.has(key)) return;
      tiles.set(key, await createImageBitmap(file));
    } catch {
      await new Promise((r) => setTimeout(r, AGAIN));
      tiles.delete(key);
    }
    this.draw(true);
  }
}
