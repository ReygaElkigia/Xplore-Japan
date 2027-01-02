import { type Scene, Sampler, Texture, TextureMagnificationFilter, TextureMinificationFilter } from "cesium";
import { SCREEN } from "./held-shapes";
import { stopOf } from "./line";
import { type Place, PLACES } from "./places";
import { hypot } from "./shapes";
import { shared } from "./shared";
import { GOTHIC } from "./typefaces";

const WIDE = 352;
const TALL = Math.round((WIDE * SCREEN.tall) / SCREEN.wide);
/** Tiles of the map: how close they are, and how large each is drawn. */
const LEVEL = 17;
const TILE = 256 * 1.3;
const FONT = `"Overpass Variable", ${GOTHIC}`;
const TAU = Math.PI * 2;

/** Something that the map shows: where one can buy something, get a stamp, or sit down. */
export interface Mark {
  kind: "drinks" | "shop" | "stamp";
  lon: number;
  lat: number;
}
const MARKS: Record<Mark["kind"], [color: string, sign: string]> = { drinks: ["#0a6fd0", "飲"], shop: ["#d9730d", "店"], stamp: ["#c22d18", "印"] };

/** What the phone in the player's hand shows: the streets around, with north at the top as names are written there. */
export class Phone {
  private readonly canvas = Object.assign(document.createElement("canvas"), { width: WIDE, height: TALL });
  private readonly c = this.canvas.getContext("2d")!;
  private readonly tiles = new Map<string, HTMLImageElement>();
  private last = 0;

  constructor(private readonly scene: Scene) {}

  /** Draws it again, a few times a second. */
  show({ lon, lat, heading }: { lon: number; lat: number; heading: number }, now: string, marks: Mark[]): void {
    const time = performance.now();
    if (time - this.last < 300) return;
    this.last = time;
    this.draw(lon, lat, (heading * Math.PI) / 180, now, marks);
    const source = this.canvas;
    if (shared.screen) shared.screen.copyFrom({ source });
    else {
      const sampler = new Sampler({ minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 });
      shared.screen = new Texture({ context: this.scene.context, source, sampler });
    }
    shared.screen.generateMipmap();
  }

  /** Where a spot lies on the map, in tiles. */
  private at(lon: number, lat: number): [x: number, y: number] {
    const s = Math.sin((lat * Math.PI) / 180);
    const all = 2 ** LEVEL;
    return [((lon + 180) / 360) * all, (0.5 - Math.log((1 + s) / (1 - s)) / (2 * TAU)) * all];
  }

  private tile(x: number, y: number): HTMLImageElement {
    const url = `https://cyberjapandata.gsi.go.jp/xyz/std/${LEVEL}/${x}/${y}.png`;
    let tile = this.tiles.get(url);
    if (!tile) {
      tile = Object.assign(new Image(), { crossOrigin: "anonymous", src: url });
      this.tiles.set(url, tile);
      if (this.tiles.size > 60) this.tiles.delete(this.tiles.keys().next().value!);
    }
    return tile;
  }

  private draw(lon: number, lat: number, turn: number, now: string, marks: Mark[]): void {
    const { c } = this;
    const [x, y] = this.at(lon, lat);
    const [midX, midY] = [WIDE / 2, TALL * 0.6];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#e8ebe6";
    c.fillRect(0, 0, WIDE, TALL);
    c.translate(midX, midY);
    const [wide, high] = [WIDE / 2 / TILE, midY / TILE];
    for (let i = Math.floor(x - wide); i <= x + wide; i++)
      for (let j = Math.floor(y - high); j <= y + high; j++) {
        const tile = this.tile(i, j);
        // Half a pixel more, or lines show between them.
        if (tile.complete && tile.naturalWidth) c.drawImage(tile, (i - x) * TILE, (j - y) * TILE, TILE + 0.6, TILE + 0.6);
      }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const { kind, lon: a, lat: b } of marks) {
      const [u, v] = this.at(a, b);
      const [px, py] = [midX + (u - x) * TILE, midY + (v - y) * TILE];
      if (px < -16 || px > WIDE + 16 || py < 60 || py > TALL + 16) continue;
      const [color, sign] = MARKS[kind];
      const r = kind === "stamp" ? 19 : 13;
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(px, py, r + 3, 0, TAU);
      c.fill();
      c.fillStyle = color;
      c.beginPath();
      c.arc(px, py, r, 0, TAU);
      c.fill();
      c.fillStyle = "#fff";
      c.font = `900 ${r * 1.15}px ${GOTHIC}`;
      c.fillText(sign, px, py + 1);
    }
    this.me(midX, midY, turn);
    this.words(lon, lat, now);
  }

  private me(x: number, y: number, turn: number): void {
    const { c } = this;
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    // What one sees
    const beam = c.createRadialGradient(0, 0, 8, 0, 0, 92);
    beam.addColorStop(0, "rgb(10 74 158 / 0.45)");
    beam.addColorStop(1, "rgb(10 74 158 / 0)");
    c.fillStyle = beam;
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 92, -TAU / 4 - 0.55, -TAU / 4 + 0.55);
    c.fill();
    c.fillStyle = "#0a4a9e";
    c.strokeStyle = "#fff";
    c.lineWidth = 6;
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(0, -24);
    c.lineTo(18, 19);
    c.lineTo(0, 9);
    c.lineTo(-18, 19);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }

  private words(lon: number, lat: number, now: string): void {
    const { c } = this;
    const metres = (place: Place) => hypot(place.lat - lat, (place.lon - lon) * Math.cos((lat * Math.PI) / 180)) * 111_000;
    const near = PLACES.reduce((a, b) => (metres(b) < metres(a) ? b : a));
    const far = metres(near);
    c.fillStyle = "#18222d";
    c.fillRect(0, 0, WIDE, 104);
    c.fillStyle = stopOf(near).region.color;
    c.fillRect(0, 104, WIDE, 8);
    c.fillStyle = "#fff";
    c.textAlign = "left";
    c.font = `650 19px ${FONT}`;
    c.fillText(now, 26, 24);
    c.font = `750 27px ${FONT}`;
    c.fillText(near.name, 26, 60, WIDE - 52);
    c.font = `500 17px ${FONT}`;
    c.fillText(far < 420 ? `${near.ja} ${near.city}` : `${far < 1000 ? `${Math.round(far / 10) * 10} m` : `${(far / 1000).toFixed(1)} km`} away`, 26, 86, WIDE - 52);
  }
}
