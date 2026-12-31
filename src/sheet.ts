import { Sampler, type Scene, Texture, TextureMagnificationFilter, TextureMinificationFilter } from "cesium";
import type { P2, Region } from "./mesh";
import { Pen, randomFrom, release } from "./pen";

/** What a part of a picture is made of, as colours of the mask. */
export const Mark = {
  /** Takes the colour of the thing, such as the paint of a car. */
  tint: "#ff0000",
  glass: "#00ff00",
  /** Gives light, in the colour that it is painted in. */
  lamp: "#0000ff",
  bare: "#000000",
} as const;

/** One picture on the sheet, in centimetres: where it starts, how large it is, and who paints it. */
export interface Piece {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pixels for each centimetre, as a share of what is usual. */
  fine?: number;
  /** To be waited for before it is painted, with the pixels for each centimetre. */
  ready?(scale: number): Promise<void>;
  paint(p: Pen): void;
}
interface Placed {
  piece: Piece;
  left: number;
  top: number;
  w: number;
  h: number;
  scale: number;
}

/** Pixels between two pictures, so that they do not run into each other in the distance. */
const GAP = 4;

/** With little memory, all pictures have half as many pixels in each direction. To be set before the first one is painted. */
export const memory = { little: false };

interface Pixels {
  width: number;
  height: number;
  pixels: Uint8Array<ArrayBuffer>;
}
/** The same picture in the size that is right for this device. */
export function fitting(picture: Pixels): Pixels {
  if (!memory.little) return picture;
  const { width, height, pixels } = picture;
  const [w, h, line] = [width >> 1, height >> 1, width * 4];
  const small = new Uint8Array(w * h * 4);
  for (let y = 0, to = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 4; k++, to++) {
        const from = y * 2 * line + x * 8 + k;
        small[to] = (pixels[from] + pixels[from + 4] + pixels[from + line] + pixels[from + line + 4] + 2) >> 2;
      }
  return { width: w, height: h, pixels: small };
}

/** Many small pictures on one large one, for things that move. */
export class Sheet {
  readonly height: number;
  private readonly placed = new Map<Piece, Placed>();

  constructor(
    pieces: Piece[],
    /** Pixels for each centimetre. */
    scale: number,
    readonly width = 2048,
  ) {
    const all = pieces.map((piece): Placed => {
      const own = scale * (piece.fine ?? 1);
      return { piece, left: 0, top: 0, w: Math.ceil(piece.w * own), h: Math.ceil(piece.h * own), scale: own };
    });
    // The tallest first, in rows.
    let [x, y, row] = [GAP, GAP, 0];
    for (const one of all.sort((a, b) => b.h - a.h)) {
      if (one.w + 2 * GAP > width) throw new Error("Too wide for the sheet");
      if (x + one.w + GAP > width) [x, y, row] = [GAP, y + row + GAP, 0];
      [one.left, one.top] = [x, y];
      x += one.w + GAP;
      row = Math.max(row, one.h);
      this.placed.set(one.piece, one);
    }
    this.height = Math.ceil((y + row + GAP) / 8) * 8;
  }

  /** Where a spot of a picture lies on the sheet, 0 to 1. */
  at(piece: Piece, x: number, y: number): P2 {
    const { left, top, h, scale } = this.placed.get(piece)!;
    return [(left + (x - piece.x) * scale) / this.width, 1 - (top + h - (y - piece.y) * scale) / this.height];
  }
  region(piece: Piece): Region {
    return [...this.at(piece, piece.x, piece.y), ...this.at(piece, piece.x + piece.w, piece.y + piece.h)];
  }

  /** Asks for what others need time to work out. */
  early(): void {
    for (const { piece, scale } of this.placed.values()) void piece.ready?.(scale);
  }

  /**
   * Paints everything. The first texture has the colours, with an alpha of 0 for openings, 0.5 for
   * own colours and 1 for what is tinted. The second one is half as large and says what is glass and
   * what gives light, for those who asked for it.
   */
  async paint(scene: Scene, rest: () => Promise<unknown>, marked = true): Promise<[colors: Texture, marks?: Texture]> {
    const { width, height } = this;
    this.early();
    const colors = new Uint8Array(width * height * 4);
    const marks = new Uint8Array(width * height);
    let seed = 91;
    for (const { piece, left, top, w, h, scale } of this.placed.values()) {
      await piece.ready?.(scale);
      // A little more than the picture, so that its edges are clean.
      const [wide, tall] = [w + GAP, h + GAP];
      const [c, mask] = [0, 1].map(() => {
        const context = Object.assign(document.createElement("canvas"), { width: wide, height: tall }).getContext("2d", { willReadFrequently: true })!;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.setTransform(scale, 0, 0, scale, GAP / 2 - piece.x * scale, GAP / 2 + h + piece.y * scale);
        return context;
      });
      piece.paint(new Pen(c, randomFrom((seed += 137)), mask));
      const [from, about] = [c, mask].map((context) => context.getImageData(0, 0, wide, tall).data);
      for (let y = 0; y < tall; y++) {
        // The graphics chip counts its rows from the bottom.
        let to = (height - 1 - (top - GAP / 2 + y)) * width + left - GAP / 2;
        for (let i = y * wide * 4, end = i + wide * 4; i < end; i += 4, to++) {
          const cover = from[i + 3] / 255;
          colors[to * 4] = from[i] * cover;
          colors[to * 4 + 1] = from[i + 1] * cover;
          colors[to * 4 + 2] = from[i + 2] * cover;
          colors[to * 4 + 3] = cover * (127.5 + about[i] * 0.5);
          // Four bits each for glass and lamps, until they are made smaller below.
          marks[to] = (about[i + 1] >> 4) | (about[i + 2] & 240);
        }
      }
      release(c.canvas, mask.canvas);
      await rest();
    }
    const texture = (picture: Pixels) => {
      const { width, height, pixels } = fitting(picture);
      const sampler = new Sampler({ minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: TextureMagnificationFilter.LINEAR, maximumAnisotropy: 8 });
      const made = new Texture({ context: scene.context, source: { width, height, arrayBufferView: pixels }, flipY: false, sampler });
      made.generateMipmap();
      return made;
    };
    const main = texture({ width, height, pixels: colors });
    if (!marked) return [main];
    const [halfWide, halfTall] = [width / 2, height / 2];
    const small = new Uint8Array(halfWide * halfTall * 4);
    for (let y = 0; y < halfTall; y++)
      for (let x = 0; x < halfWide; x++) {
        const i = y * 2 * width + x * 2;
        const four = [marks[i], marks[i + 1], marks[i + width], marks[i + width + 1]];
        const to = (y * halfWide + x) * 4;
        small[to] = four.reduce((sum, v) => sum + (v & 15), 0) * 4.25;
        small[to + 1] = four.reduce((sum, v) => sum + (v >> 4), 0) * 4.25;
        small[to + 3] = 255;
      }
    return [main, texture({ width: halfWide, height: halfTall, pixels: small })];
  }
}
