import { canopy, hazeOf } from "./crowns";
import { walkOf } from "./avenue";
import { castleAt, GSI, isUnpaved, isWild, latOf, lengthOf, lonOf, lots, MAP, mapTile, metresPerUnit, NO_GRASS, NO_SAND, pavementOf, piece, type Point, remember, type Road, stones, stoneStreets, xOf, yOf } from "./map-data";
import { fileFrom } from "./patience";
import { hypot } from "./shapes";
import { damsOf, isDeep, isDrain, LEDGE, SLOPE, watersOf } from "./waters";

/**
 * Paints the ground in the style of a game: asphalt with road markings, pavements,
 * grass, sand and water. Where the roads run and how wide they are comes from the
 * official vector map; where it is green or sandy comes from aerial photos.
 */
export interface GroundRequest {
  id: number;
  x: number;
  y: number;
  level: number;
}
export interface GroundReply {
  id: number;
  image?: ImageBitmap;
}

const SIZE = 512;
const PHOTO = 18;
/** The finest level, where a pixel of a material is one of the picture. */
const SHARPEST = 20;

// ---- Materials ------------------------------------------------------------

/** Repeatable random numbers, so that every tile of the ground looks the same. */
function random(seed: number): () => number {
  return () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return seed / 4_294_967_296;
  };
}

type Paint = (c: OffscreenCanvasRenderingContext2D, r: () => number) => void;

/** Keeps pictures away from the graphics chip, which has the city to draw. To wait for it takes far longer than to paint. */
const QUICK = { willReadFrequently: true } as const;

/** One swatch is 31 metres wide and joins up with itself on all sides. */
function swatch(seed: number, base: string, paint: Paint): OffscreenCanvas {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const c = canvas.getContext("2d", QUICK)!;
  c.fillStyle = base;
  c.fillRect(0, 0, SIZE, SIZE);
  paint(c, random(seed));
  return canvas;
}

/** Safari has no filters for a canvas. */
const FILTERS = "filter" in OffscreenCanvasRenderingContext2D.prototype;
/** Draws a square part of a picture without clear spots all over a canvas, blurred by so many pixels. */
function drawSoft(on: OffscreenCanvasRenderingContext2D, image: ImageBitmap | OffscreenCanvas, by: number, [x, y, part] = [0, 0, image.width], saturate = 1): void {
  const { width } = on.canvas;
  // Made small first, it is even when drawn large again. With filters that only has to save time, as wide ones are slow.
  const size = FILTERS ? width / 2 ** Math.max(0, Math.floor(Math.log2(by / 4))) : Math.max(1, Math.round(width / (by * 1.6)));
  const small = new OffscreenCanvas(size, size).getContext("2d", QUICK)!;
  small.imageSmoothingQuality = "high";
  small.drawImage(image, x, y, part, part, 0, 0, size, size);
  if (FILTERS) {
    // Over the sharp one, because towards its edges a blurred picture gets clear.
    small.filter = `blur(${(by * size) / width}px) saturate(${saturate})`;
    small.drawImage(image, x, y, part, part, 0, 0, size, size);
  } else on.imageSmoothingQuality = "high";
  on.drawImage(small.canvas, 0, 0, size, size, 0, 0, width, width);
}

/** Draws something at (x, y), and again on the other side where it crosses an edge. */
function wrapped(c: OffscreenCanvasRenderingContext2D, x: number, y: number, reach: number, draw: () => void): void {
  for (const dx of [-SIZE, 0, SIZE])
    for (const dy of [-SIZE, 0, SIZE]) {
      if (x + dx < -reach || x + dx > SIZE + reach || y + dy < -reach || y + dy > SIZE + reach) continue;
      c.save();
      c.translate(x + dx, y + dy);
      draw();
      c.restore();
    }
}

const blobs = (colors: string[], count: number, size: number): Paint => (c, r) => {
  for (let i = 0; i < count; i++) {
    const color = colors[Math.floor(r() * colors.length)];
    const radius = size * (0.5 + r());
    const stretch = 0.6 + r() * 0.8;
    const turn = r() * 3.1;
    wrapped(c, r() * SIZE, r() * SIZE, radius * 1.5, () => {
      c.fillStyle = color;
      c.rotate(turn);
      c.beginPath();
      c.ellipse(0, 0, radius, radius * stretch, 0, 0, 7);
      c.fill();
    });
  }
};

const tiles = (w: number, h: number, colors: string[], joint: string, offset = 0.5): Paint => (c, r) => {
  c.fillStyle = joint;
  c.fillRect(0, 0, SIZE, SIZE);
  for (let y = 0, row = 0; y < SIZE; y += h, row++)
    for (let x = 0; x < SIZE; x += w) {
      c.fillStyle = colors[Math.floor(r() * colors.length)];
      const left = x + (row % 2) * w * offset;
      c.fillRect(left, y, w - 1, h - 1);
      if (left + w > SIZE) c.fillRect(left - SIZE, y, w - 1, h - 1);
    }
};

const swatches = {
  asphalt: swatch(1, "#4c4c4e", (c, r) => {
    blobs(["#48484a", "#515153", "#4a4a4c"], 60, 34)(c, r);
    blobs(["#525254", "#464648", "#555557"], 5000, 0.9)(c, r);
  }),
  plaza: swatch(2, "#a59d90", (c, r) => {
    // Concrete in large fields, with stains.
    tiles(32, 32, ["#a79f92", "#a29a8d", "#aca496", "#9d9588"], "#928a7d", 0)(c, r);
    blobs(["#968e8130", "#b5ada028", "#8a827622"], 420, 9)(c, r);
    blobs(["#8f877a55", "#b8b0a350"], 2600, 1.2)(c, r);
  }),
  pavement: swatch(3, "#c9b8a4", tiles(8, 4, ["#cdbca8", "#c4b29d", "#d3c4b1", "#bda994"], "#ab9a87")),
  grass: swatch(4, "#6b9150", (c, r) => {
    blobs(["#658b4b", "#719856", "#688e4d", "#769d5b"], 110, 30)(c, r);
    for (let i = 0; i < 9000; i++) {
      const lean = (r() - 0.5) * 4;
      const color = ["#5b8042", "#7da562", "#52763b", "#88af6c"][Math.floor(r() * 4)];
      wrapped(c, r() * SIZE, r() * SIZE, 6, () => {
        c.strokeStyle = color;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(lean, -4);
        c.stroke();
      });
    }
    blobs(["#e9e6cf", "#e3cd6b"], 40, 0.8)(c, r);
  }),
  sand: swatch(5, "#c8b492", (c, r) => {
    blobs(["#c2ae8b", "#cebb9a", "#c5b18e"], 110, 30)(c, r);
    blobs(["#b09c7a", "#d9c9ab", "#a08d6d"], 2600, 1.1)(c, r);
  }),
  water: swatch(6, "#41727a", blobs(["#3d6d75", "#467880", "#3f7074"], 90, 32)),
  // The bottom of a drain: wet concrete with moss and leaves.
  drain: swatch(13, "#3c403a", (c, r) => {
    blobs(["#363a34", "#42473d", "#3a4434"], 300, 12)(c, r);
    blobs(["#55573f", "#2b2e2a", "#6a6346"], 2200, 1.4)(c, r);
  }),
  path: swatch(9, "#c2b49c", (c, r) => {
    blobs(["#bdae95", "#c8baa3", "#b9ab93"], 110, 30)(c, r);
    blobs(["#a99b84", "#d6cab4", "#9c8f79"], 3200, 1)(c, r);
  }),
  stone: swatch(10, "#a9a59d", tiles(24, 12, ["#aeaaa2", "#a39f97", "#b7b3ab", "#9b978f", "#a8a196"], "#85817a")),
  slabs: swatch(8, "#cfcac0", tiles(32, 16, ["#d3cec4", "#cac5ba", "#d8d3ca", "#c4beb3"], "#a39d92")),
  // Under trees: earth, moss, old leaves and small twigs.
  soil: swatch(12, "#6f6a4b", (c, r) => {
    blobs(["#75704f", "#5f6b41", "#6a6348"], 150, 26)(c, r);
    blobs(["#6d7a45", "#5a673b", "#7b8650"], 700, 5)(c, r);
    blobs(["#8d7647", "#a08250", "#7a5f3c", "#59492f", "#94844f"], 3600, 1.7)(c, r);
    for (let i = 0; i < 700; i++) {
      const long = 3 + r() * 9;
      const turn = r() * 3.1;
      wrapped(c, r() * SIZE, r() * SIZE, 14, () => {
        c.strokeStyle = r() < 0.5 ? "#4d402c" : "#8b7a58";
        c.rotate(turn);
        c.beginPath();
        c.moveTo(-long / 2, 0);
        c.lineTo(long / 2, 0);
        c.stroke();
      });
    }
  }),
  ballast: swatch(7, "#8c8379", blobs(["#7b7269", "#9b9288", "#6d655d", "#a79e93"], 9000, 1.6)),
};
type Material = keyof typeof swatches;

// ---- Greens and sand from aerial photos -----------------------------------

/** What lies over the plain ground, in this order. Each has one colour of `Photo.open`. */
const OPEN = ["sand", "grass", "soil"] as const;

interface Photo {
  image: ImageBitmap;
  /** How much each spot looks like sand, as red, like grass, as green, and like the earth under trees, as blue: above one half where it is that. */
  open: OffscreenCanvas;
  /** Which of these there are at all. */
  has: boolean[];
}

/** Where trees stand, as red. Works on the sharp photo, because leaves are uneven. */
function woodsOn(image: ImageBitmap, n: number): Uint8ClampedArray | null {
  const canvas = new OffscreenCanvas(n, n);
  const c = canvas.getContext("2d", QUICK)!;
  c.drawImage(image, 0, 0, n, n);
  const { leafy, pink } = canopy(c.getImageData(0, 0, n, n).data, n);
  const out = new ImageData(n, n);
  let some = false;
  for (let i = 0; i < n * n; i++) {
    const much = Math.max(leafy[i], pink[i]);
    out.data[i * 4] = Math.min(255, 40 + much * 210);
    out.data[i * 4 + 3] = 255;
    some ||= much > 0.45;
  }
  if (!some) return null;
  c.putImageData(out, 0, 0);
  const soft = new OffscreenCanvas(n, n).getContext("2d", QUICK)!;
  drawSoft(soft, canvas, 2.5);
  return soft.getImageData(0, 0, n, n).data;
}

async function readPhoto(z: number, x: number, y: number): Promise<Photo | null> {
  const file = await fileFrom(`${GSI}/seamlessphoto/${z}/${x}/${y}.jpg`);
  if (!file) return null;
  const image = await createImageBitmap(file);
  const n = 256;
  const small = new OffscreenCanvas(n, n).getContext("2d", QUICK)!;
  // Blurred, so that single trees and cars don't become specks of their own.
  drawSoft(small, image, 2.5);
  const seen = small.getImageData(0, 0, n, n);
  const { data } = seen;
  const [hr, hg, hb] = hazeOf(data);
  const woods = z === PHOTO ? woodsOn(image, n) : null;
  let [sand, grass] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i] - hr, data[i + 1] - hg, data[i + 2] - hb];
    data[i] = 128 + (r - b - 26) * 5 + Math.min(0, r - g + 2) * 12 + Math.min(0, r - 85) * 2;
    data[i + 1] = 128 + (g - Math.max(r, b) - 3) * 9 + (g - b - 6) * 2;
    data[i + 2] = woods ? woods[i] : 0;
    if (data[i] > sand) sand = data[i];
    if (data[i + 1] > grass) grass = data[i + 1];
  }
  small.putImageData(seen, 0, 0);
  return { image, open: small.canvas, has: [sand >= 132, grass >= 132, !!woods] };
}

const photoTile = remember(40, readPhoto);

// ---- Painting -------------------------------------------------------------

/**
 * What a spot is made of goes into the alpha of the picture, for how it looks up close and
 * when it is wet. Neighbours blend into each other, so the numbers lie in a sensible order.
 */
const SURFACE = { rough: 255, hard: 230, asphalt: 204, bank: 166, water: 128 };
type Surface = keyof typeof SURFACE;
const MADE_OF: Record<Material, Surface> = { plaza: "hard", sand: "rough", grass: "rough", water: "water", drain: "hard", path: "rough", soil: "rough", stone: "hard", pavement: "hard", asphalt: "asphalt", slabs: "hard", ballast: "rough" };
const grey = (surface: Surface) => `rgb(${SURFACE[surface]} ${SURFACE[surface]} ${SURFACE[surface]})`;

/** Up to this level, the photos are from satellites. */
const SPACE = 13;
/** The photo of a tile far away. On Mount Fuji it is always one from a plane, as those from space have other colours. */
async function farPhoto(level: number, x: number, y: number): Promise<CanvasImageSource | null> {
  const parts = 2 ** (SPACE + 1 - level);
  const units = 2 ** (MAP - level);
  if (parts < 2 || parts > 4 || !isWild(lonOf((x + 0.5) * units), latOf((y + 0.5) * units))) return (await photoTile(level, x, y))?.image ?? null;
  const c = new OffscreenCanvas(SIZE, SIZE).getContext("2d", QUICK)!;
  const size = SIZE / parts;
  await Promise.all(
    Array.from({ length: parts * parts }, async (_, i) => {
      const [a, b] = [i % parts, Math.floor(i / parts)];
      const photo = await photoTile(SPACE + 1, x * parts + a, y * parts + b).catch(() => null);
      if (photo) c.drawImage(photo.image, a * size, b * size, size, size);
    }),
  );
  return c.canvas;
}

/** Takes the haze out of a photo, and gives it the stronger colours of the painted ground. */
function clearUp(c: OffscreenCanvasRenderingContext2D): void {
  const seen = c.getImageData(0, 0, SIZE, SIZE);
  const { data } = seen;
  for (let i = 0; i < data.length; i += 4) {
    const r = (data[i] - 14) * 1.28;
    const g = (data[i + 1] - 22) * 1.28;
    const b = (data[i + 2] - 30) * 1.28;
    const grey = 0.3 * r + 0.59 * g + 0.11 * b;
    // Nothing on the ground is blue but water, only the shade is.
    const most = Math.max(r, g) * 0.97;
    data[i] = grey + (r - grey) * 1.35;
    data[i + 1] = grey + (g - grey) * 1.35;
    data[i + 2] = grey + ((b > most ? most + (b - most) * 0.25 : b) - grey) * 1.35;
  }
  c.putImageData(seen, 0, 0);
}

/** The pixels of a material at some level, up to where they begin again. */
interface Carpet {
  size: number;
  pixels: Uint8ClampedArray;
}
const carpets = new Map<string, Carpet>();
function carpet(name: Material, level: number): Carpet {
  const key = `${name} ${level}`;
  const known = carpets.get(key);
  if (known) return known;
  const scale = 2 ** (level - SHARPEST);
  const size = SIZE * scale;
  const c = new OffscreenCanvas(size, size).getContext("2d", QUICK)!;
  const pattern = c.createPattern(swatches[name], "repeat")!;
  pattern.setTransform(new DOMMatrix().scale(scale));
  c.fillStyle = pattern;
  c.fillRect(0, 0, size, size);
  const made = { size, pixels: c.getImageData(0, 0, size, size).data };
  carpets.set(key, made);
  return made;
}

/** Sand, grass and earth over the plain ground, where the photo has them. Gives the picture, and a second one of what everything is made of. */
function coverGround(seen: Uint8ClampedArray, has: boolean[], plain: Material, level: number): [picture: ImageData, made: ImageData] {
  const [picture, made] = [new ImageData(SIZE, SIZE), new ImageData(SIZE, SIZE)];
  const [colors, surfaces] = [picture.data, made.data];
  const { size, pixels } = carpet(plain, level);
  const over = OPEN.map((name) => carpet(name, level).pixels);
  const hard = SURFACE[MADE_OF[plain]];
  // Most of a city is bare, and that goes much faster with all colours of a pixel in one number.
  const [spots, whole, below, kinds] = [seen, colors, pixels, surfaces].map(({ buffer }) => new Uint32Array(buffer));
  const open = has.reduce((bits, there, k) => bits | (there ? 128 << (8 * k) : 0), 0);
  const kind = (255 << 24) | (hard * 0x010101);
  const last = size - 1;
  for (let y = 0, i = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++, i++) {
      const at = (y & last) * size + (x & last);
      whole[i] = below[at];
      kinds[i] = kind;
      if (!(spots[i] & open)) continue;
      for (let k = 0; k < 3; k++) {
        const much = has[k] ? Math.min(1, (seen[i * 4 + k] - 128) * (14 / 255)) : 0;
        if (much <= 0) continue;
        for (let c = 0; c < 3; c++) {
          colors[i * 4 + c] += (over[k][at * 4 + c] - colors[i * 4 + c]) * much;
          surfaces[i * 4 + c] += (SURFACE.rough - surfaces[i * 4 + c]) * much;
        }
      }
    }
  return [picture, made];
}

async function paint({ x, y, level }: GroundRequest): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const c = canvas.getContext("2d", QUICK)!;
  if (level < MAP) {
    // Far away: the photo itself.
    c.fillStyle = "#8fa08a";
    c.fillRect(0, 0, SIZE, SIZE);
    const seen = await farPhoto(level, x, y);
    if (seen) {
      c.drawImage(seen, 0, 0, SIZE, SIZE);
      clearUp(c);
    }
    return createImageBitmap(canvas, { imageOrientation: "flipY" });
  }

  const zoom = Math.min(level, PHOTO);
  const shrink = 2 ** (level - zoom);
  const photo = await photoTile(zoom, Math.floor(x / shrink), Math.floor(y / shrink));
  const part = 256 / shrink;
  const from: [x: number, y: number, part: number] = [(x % shrink) * part, (y % shrink) * part, part];
  const drawPhoto = (on: OffscreenCanvasRenderingContext2D, image: CanvasImageSource) => on.drawImage(image, ...from, part, 0, 0, SIZE, SIZE);

  const units = 2 ** (MAP - level);
  const left = x * units;
  const top = y * units;
  const metre = 1 / metresPerUnit(top);
  const pixels = SIZE / units;
  const px = (metres: number) => metres * metre * pixels;
  const pattern = (name: Material) => {
    const p = c.createPattern(swatches[name], "repeat")!;
    p.setTransform(new DOMMatrix().scale(2 ** (level - SHARPEST)));
    return p;
  };
  const fill = Object.fromEntries((Object.keys(swatches) as Material[]).map((name) => [name, pattern(name)])) as Record<Material, CanvasPattern>;
  const bare = isUnpaved(lonOf(left + units / 2), latOf(top + units / 2));
  // The second picture, of what everything is made of.
  const made = new OffscreenCanvas(SIZE, SIZE).getContext("2d", QUICK)!;
  const surfaceOf = (style: string | CanvasPattern): Surface | undefined => (Object.keys(fill) as Material[]).filter((name) => fill[name] === style).map((name) => MADE_OF[name])[0];

  if (!photo?.has.includes(true)) {
    c.fillStyle = bare ? fill.path : fill.plaza;
    made.fillStyle = grey(bare ? "rough" : "hard");
    for (const on of [c, made]) on.fillRect(0, 0, SIZE, SIZE);
  } else {
    const open = new OffscreenCanvas(SIZE, SIZE).getContext("2d", QUICK)!;
    open.imageSmoothingQuality = "high";
    drawPhoto(open, photo.open);
    // Black takes all of it away, and the other colour only the sand.
    open.globalCompositeOperation = "multiply";
    for (const [spots, color] of [[NO_GRASS, "#000"], [NO_SAND, "#0ff"]] as const)
      for (const [lon, lat, radius] of spots) {
        open.fillStyle = color;
        open.beginPath();
        open.arc((xOf(lon) - left) * pixels, (yOf(lat) - top) * pixels, px(radius), 0, 7);
        open.fill();
      }
    const [picture, surfaces] = coverGround(open.getImageData(0, 0, SIZE, SIZE).data, photo.has, bare ? "path" : "plaza", level);
    c.putImageData(picture, 0, 0);
    made.putImageData(surfaces, 0, 0);
  }
  if (photo) {
    // The colours of the real place, over the brightness of the painted material.
    c.globalCompositeOperation = "color";
    c.globalAlpha = 0.3;
    drawSoft(c, photo.image, px(2.5), from, 1.4);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  if (photo && isWild(lonOf(left + units / 2), latOf(top + units / 2))) {
    // Ash, rock and woods on a mountain have the colours of the photo. The painted ground gives them grain.
    const seen = new OffscreenCanvas(SIZE, SIZE).getContext("2d", QUICK)!;
    seen.imageSmoothingQuality = "high";
    drawPhoto(seen, photo.image);
    clearUp(seen);
    c.globalAlpha = level > PHOTO ? 0.62 : 0.8;
    c.drawImage(seen.canvas, 0, 0);
    c.globalAlpha = 1;
  }

  // Roads are up to 60 metres wide, so those of the next map tile can reach in here.
  const reach = 32 * metre;
  const near: Point[] = [];
  for (let tx = Math.floor(left - reach); tx <= Math.floor(left + units + reach); tx++) for (let ty = Math.floor(top - reach); ty <= Math.floor(top + units + reach); ty++) near.push([tx, ty]);
  const maps = await Promise.all(near.map(([tx, ty]) => mapTile(MAP, tx, ty)));

  const trace = (points: Point[], on = c) => points.forEach(([a, b], i) => (i ? on.lineTo((a - left) * pixels, (b - top) * pixels) : on.moveTo((a - left) * pixels, (b - top) * pixels)));
  const close = (points: Point[], margin: number) => {
    let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [a, b] of points) [w, n, e, s] = [Math.min(w, a), Math.min(n, b), Math.max(e, a), Math.max(s, b)];
    return e > left - margin && w < left + units + margin && s > top - margin && n < top + units + margin;
  };

  for (const lot of lots) {
    if (!close(lot.ring, 0)) continue;
    c.fillStyle = fill.asphalt;
    made.fillStyle = grey("asphalt");
    for (const on of [c, made]) {
      on.beginPath();
      for (const ring of [lot.ring, ...lot.islands]) {
        trace(ring, on);
        on.closePath();
      }
      on.fill("evenodd");
    }
    c.strokeStyle = "#a8a49a";
    c.lineWidth = px(0.3);
    for (const island of lot.islands) {
      c.fillStyle = fill.grass;
      c.beginPath();
      trace(island);
      c.closePath();
      c.fill();
      c.stroke();
    }
  }
  const waters = maps.flatMap((map, i) => watersOf(map, ...near[i]).map((water) => ({ ...water, drain: isDrain(water), deep: isDeep(water) })));
  const mark = (points: Point[], surface: Surface, width: number, cap: CanvasLineCap = "butt") => {
    made.strokeStyle = grey(surface);
    made.lineWidth = px(width);
    made.lineCap = cap;
    made.lineJoin = "round";
    made.beginPath();
    trace(points, made);
    made.stroke();
  };
  const along = (shore: Point[][], style: string | CanvasPattern, width: number) => {
    c.strokeStyle = style;
    c.lineWidth = px(width);
    c.lineCap = "round";
    c.beginPath();
    for (const edge of shore) trace(edge);
    c.stroke();
    c.lineCap = "butt";
  };
  const paintBanks = () => {
    // Where the land goes down to the water stands a wall of stones, see atmosphere.ts.
    for (const { shore, deep, rings } of waters) {
      if (!deep) continue;
      const castle = castleAt(lonOf(rings[0][0][0]), latOf(rings[0][0][1]));
      const width = 2 * (LEDGE + (castle ? SLOPE.most : SLOPE.least) + 0.5);
      along(shore, "#bdb8ab", width);
      along(shore, fill.stone, width - 0.9);
      for (const edge of shore) mark(edge, "bank", width, "round");
    }
  };
  const paintWater = (some = waters) => {
    // Kerbs of stone on both sides, wider ones around ponds and along rivers.
    for (const { shore, drain } of some) if (!drain) along(shore, "#75716a", 1.42);
    for (const { shore, drain } of some) along(shore, drain ? "#a8a49a" : "#c6c2b7", drain ? 0.42 : 1.2);
    for (const { rings, shore, seams, drain } of some) {
      c.fillStyle = drain ? fill.drain : fill.water;
      made.fillStyle = grey(drain ? "hard" : "water");
      for (const on of [c, made]) {
        on.beginPath();
        for (const ring of rings) {
          trace(ring, on);
          on.closePath();
        }
        on.fill("evenodd");
      }
      if (drain) continue;
      // Or the ground would shine through where two waters meet.
      along(seams, fill.water, 0.5);
      for (const edge of seams) mark(edge, "water", 0.5);
      // The water lies a little lower, in the shade of the kerb.
      c.save();
      c.clip("evenodd");
      along(shore, "rgb(10 24 28 / 0.55)", 0.7);
      c.restore();
    }
  };
  paintBanks();
  paintWater();

  const line = (points: Point[], style: string | CanvasPattern, width: number, dash: number[] = []) => {
    if (points.length < 2) return;
    c.strokeStyle = style;
    c.lineWidth = px(width);
    c.setLineDash(dash.map(px));
    c.beginPath();
    trace(points);
    c.stroke();
    const surface = surfaceOf(style);
    if (surface) mark(points, surface, width);
  };
  // Before the roads, so that those lead across the tracks.
  const rails = maps.flatMap((m) => m.rails).filter((r) => close(r.points, 8 * metre));
  for (const { points, tracks } of rails) line(points, fill.ballast, tracks * 4);
  for (const { points, tracks } of rails)
    for (const middle of tracks === 1 ? [0] : [-1.9, 1.9]) {
      line(piece(points, 0, Infinity, middle * metre), "#6a5a4b", 2.3, [0.25, 0.4]);
      for (const side of [-0.55, 0.55]) line(piece(points, 0, Infinity, (middle + side) * metre), "#c9ccd1", 0.1);
    }
  c.setLineDash([]);

  const junctions = maps.flatMap((m) => m.junctions);
  const roads = maps.flatMap((m) => m.roads).filter((r) => !r.deck && close(r.points, (r.width / 2 + 1) * metre));
  roads.sort((a, b) => a.width - b.width);
  c.lineJoin = "round";
  const isPath = (r: Road) => r.kind === "path" || r.kind === "stairs";
  const isStone = (r: Road) => !isPath(r) && r.width < 9 && stoneStreets(r.points[0]);
  const paths = roads.filter((r) => isPath(r) && !r.unseen);
  const old = roads.filter(isStone);
  const streets = roads.filter((r) => !isPath(r) && !isStone(r));
  /** All roads get one layer before any gets the next, so they join at junctions. */
  const layer = (style: string | CanvasPattern, width: (road: Road) => number, among = streets) => {
    c.strokeStyle = style;
    c.lineCap = "round";
    const surface = surfaceOf(style);
    for (const road of among) {
      const w = width(road);
      if (w <= 0) continue;
      // The round end of a wide street would come out on the other side of a narrow one.
      const ends = [road.points[0], road.points.at(-1)!].flatMap((at, end) => (road.past?.[end] && close([at], w * metre) ? [{ at, past: road.past[end] }] : []));
      if (ends.length) for (const on of [c, made]) on.save();
      for (const { at: [x, y], past: [from, to] } of ends)
        for (const on of [c, made]) {
          const [u, v] = [(x - left) * pixels, (y - top) * pixels];
          on.beginPath();
          on.rect(0, 0, SIZE, SIZE);
          on.moveTo(u, v);
          on.arc(u, v, px(w / 2 + 1), -to, -from);
          on.closePath();
          on.clip("evenodd");
        }
      c.lineWidth = px(w);
      c.beginPath();
      trace(road.points);
      c.stroke();
      if (surface) mark(road.points, surface, w, "round");
      if (ends.length) for (const on of [c, made]) on.restore();
    }
  };
  const paved = (use: (width: number, pavement: number) => number) => (road: Road) => {
    const pavement = pavementOf(road);
    return pavement ? use(road.width, pavement) : 0;
  };
  const drive = (road: Road) => road.width - 2 * pavementOf(road);
  // Ways over a square of light stone are of slabs, all others of earth.
  const isLaid = ({ points }: Road) => NO_SAND.some(([lon, lat, radius]) => hypot(points[0][0] - xOf(lon), points[0][1] - yOf(lat)) < radius * metre);
  const laid = paths.filter(isLaid);
  layer("#a5997f", (r) => (isLaid(r) ? 0 : r.width + 0.3), paths);
  layer(fill.path, (r) => (isLaid(r) ? 0 : r.width), paths);
  layer("#a8a49a", (r) => r.width + 0.3, laid);
  layer(fill.slabs, (r) => r.width, laid);
  // Steps lie across the way, forty centimetres deep.
  for (const { kind, points, width } of paths)
    if (kind === "stairs") {
      line(points, "#bcb7ac", width);
      line(points, "#8f8a80", width, [0.08, 0.32]);
    }
  c.setLineDash([]);
  layer("#8d8981", (r) => r.width + 0.3, old);
  layer(fill.stone, (r) => r.width, old);
  layer(fill.pavement, paved((w) => w));
  // The yellow guiding strip for blind people along every Japanese pavement.
  layer("#e9bf3a", paved((w, p) => (p >= 2 ? w - p + 0.35 : 0)));
  layer(fill.pavement, paved((w, p) => (p >= 2 ? w - p - 0.35 : 0)));
  layer("#dcdad3", (r) => drive(r) + 0.4);
  layer(fill.asphalt, drive);
  layer("#eceae4", (r) => (drive(r) >= 4.5 ? drive(r) - 0.7 : 0));
  layer(fill.asphalt, (r) => (drive(r) >= 4.5 ? drive(r) - 1.0 : 0));

  c.lineCap = "butt";
  for (const road of streets) {
    const width = drive(road);
    const length = lengthOf(road.points) / metre;
    const free = (i: 0 | 1) => road.trim[i] + (road.crossing[i] ? 6 : 0);
    const [from, to] = [free(0), length - free(1)];
    if (to - from > 4) {
      const stretch = (shift: number, a = from, b = to) => piece(road.points, a * metre, b * metre, shift * metre);
      const inner = road.middle ? road.middle + 0.3 : 0;
      const [side, lanes] = [width / 2 - inner, Math.max(1, Math.floor((width / 2 - (road.middle ?? 0)) / 3.1))];
      if (inner) for (const s of [-1, 1]) line(stretch(s * (inner - 0.08)), "#f1efe9", 0.15);
      else if (width >= 5.5) line(stretch(0), width >= 9 ? "#f0c445" : "#f1efe9", width >= 9 ? 0.2 : 0.15, width >= 9 ? [] : [5, 5]);
      for (let i = 1; i < lanes; i++) for (const s of [-1, 1]) line(stretch(s * (inner + (i * side) / lanes)), "#f1efe9", 0.15, [5, 5]);
      // Traffic keeps left, so the stop line is on the left half.
      if (width >= 5.5 && road.crossing[1]) line(stretch(-inner - side / 2, to - 0.45, to), "#f1efe9", side - 0.6);
      if (width >= 5.5 && road.crossing[0]) line(stretch(inner + side / 2, from, from + 0.45), "#f1efe9", side - 0.6);
    }
    for (const i of [0, 1] as const) {
      if (!road.crossing[i] || length < road.trim[0] + road.trim[1] + 5) continue;
      const start = i ? length - road.trim[1] - 4 : road.trim[0];
      // Bars run along the road, half a metre wide and half a metre apart.
      for (let s = -width / 2 + 0.75; s < width / 2 - 0.4; s += 1) line(piece(road.points, start * metre, (start + 4) * metre, s * metre), "#f4f2ec", 0.5);
    }
    if (road.middle) {
      // The walk between both directions.
      const [a, b] = walkOf(road, length, junctions).map((s) => s * metre);
      if (b > a) for (const [style, w] of [["#dcdad3", 0], [fill.pavement, 0.36]] as const) line(piece(road.points, a, b), style, (road.middle - w / 2) * 2);
    }
  }

  // Water goes over the edges and the round ends of streets. Only those that cross it on a dam stay.
  const open = waters.filter(({ drain, rings }) => !drain && close(rings[0], 0));
  if (open.length && roads.length) {
    for (const on of [c, made]) on.save();
    for (const { points, width } of maps.flatMap((map, i) => damsOf(map, ...near[i])).filter((road) => close(road.points, (road.width / 2 + 1) * metre))) {
      const [one, other] = [-1, 1].map((side) => piece(points, 0, Infinity, side * (width / 2 + 0.2) * metre));
      for (const on of [c, made]) {
        on.beginPath();
        on.rect(0, 0, SIZE, SIZE);
        trace([...one, ...other.reverse()], on);
        on.closePath();
        on.clip("evenodd");
      }
    }
    paintWater(open);
    for (const on of [c, made]) on.restore();
  }

  for (const { material, corners } of stones) {
    if (!close(corners, 0)) continue;
    c.fillStyle = fill[material];
    made.fillStyle = grey(MADE_OF[material]);
    for (const on of [c, made]) {
      on.beginPath();
      trace(corners, on);
      on.fill();
    }
  }

  // Streets that go on over a bridge of ours do not reach into the water.
  const decks = maps.flatMap((m) => m.roads).filter((r) => r.deck && close(r.points, (r.width / 2 + 4) * metre));
  if (decks.length) {
    for (const on of [c, made]) {
      on.save();
      on.beginPath();
      for (const { points, width } of decks)
        for (const [x, y] of [points[0], points.at(-1)!]) {
          const [u, v] = [(x - left) * pixels, (y - top) * pixels];
          on.moveTo(u + px(width / 2 + 2), v);
          on.arc(u, v, px(width / 2 + 2), 0, 7);
        }
      on.clip();
    }
    paintBanks();
    paintWater();
    for (const on of [c, made]) on.restore();
  }

  const picture = c.getImageData(0, 0, SIZE, SIZE);
  const { data } = picture;
  const surfaces = made.getImageData(0, 0, SIZE, SIZE).data;
  for (let i = 0; i < data.length; i += 4) data[i + 3] = surfaces[i];
  return createImageBitmap(picture, { imageOrientation: "flipY", premultiplyAlpha: "none" });
}

self.onmessage = async ({ data }: MessageEvent<GroundRequest>) => {
  const image = await paint(data).catch(() => undefined);
  const reply: GroundReply = { id: data.id, image };
  self.postMessage(reply, { transfer: image ? [image] : [] });
};
