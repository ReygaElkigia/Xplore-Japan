const ZOOM = 17;
const TILE = 256;
const SCALE = 1.2;

const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** A small north-up street map with the player in the middle. */
export class Minimap {
  private readonly tiles = new Map<string, HTMLImageElement>();
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(
    root: HTMLElement,
    private readonly compass: HTMLElement,
  ) {
    this.canvas = root.querySelector("canvas")!;
    this.ctx = this.canvas.getContext("2d")!;
  }

  draw(lon: number, lat: number, heading: number): void {
    const { ctx, canvas } = this;
    const n = 2 ** ZOOM;
    const s = Math.sin((lat * Math.PI) / 180);
    const x = ((lon + 180) / 360) * n;
    const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    const size = TILE * SCALE;
    const half = canvas.width / 2;
    const reach = half / size;

    ctx.fillStyle = "#e8ecef";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let tx = Math.floor(x - reach); tx <= Math.floor(x + reach); tx++)
      for (let ty = Math.floor(y - reach); ty <= Math.floor(y + reach); ty++) {
        const img = this.tile(tx, ty);
        if (img.complete && img.naturalWidth) ctx.drawImage(img, half + (tx - x) * size, half + (ty - y) * size, size, size);
      }

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate((heading * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(14, 16);
    ctx.lineTo(0, 8);
    ctx.lineTo(-14, 16);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.fillStyle = "#0a4a9e";
    ctx.fill();
    ctx.restore();

    this.compass.textContent = POINTS[Math.round(heading / 45) % 8];
  }

  private tile(x: number, y: number): HTMLImageElement {
    const key = `${x}/${y}`;
    let img = this.tiles.get(key);
    if (!img) {
      img = new Image();
      img.src = `https://cyberjapandata.gsi.go.jp/xyz/pale/${ZOOM}/${key}.png`;
      this.tiles.set(key, img);
      if (this.tiles.size > 80) this.tiles.delete(this.tiles.keys().next().value!);
    }
    return img;
  }
}
