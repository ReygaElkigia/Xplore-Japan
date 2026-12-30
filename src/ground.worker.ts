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
/** Level of the vector map tiles, and the unit for all coordinates in here. */
const MAP = 16;
const PHOTO = 18;
const GSI = "https://cyberjapandata.gsi.go.jp/xyz";

type Point = [number, number];
interface Road {
  points: Point[];
  /** Metres, pavements included. */
  width: number;
  /** Length in metres to keep free of markings at the start and the end. */
  trim: [number, number];
  crossing: [boolean, boolean];
}
interface MapTile {
  roads: Road[];
  water: Point[][][];
  rails: { points: Point[]; tracks: number }[];
}

// ---- Reading vector tiles -------------------------------------------------

type Field = [number, number | Uint8Array];

function varints(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let p = 0; p < b.length; ) {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = b[p++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    out.push(value);
  }
  return out;
}

function fields(b: Uint8Array): Field[] {
  let p = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = b[p++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte & 128);
    return value;
  };
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Field[] = [];
  while (p < b.length) {
    const key = varint();
    const type = key & 7;
    const field = Math.floor(key / 8);
    if (type === 0) out.push([field, varint()]);
    else if (type === 2) {
      const length = varint();
      out.push([field, b.subarray(p, p + length)]);
      p += length;
    } else {
      out.push([field, type === 5 ? view.getFloat32(p, true) : view.getFloat64(p, true)]);
      p += type === 5 ? 4 : 8;
    }
  }
  return out;
}

const text = new TextDecoder();
const all = (list: Field[], n: number) => list.filter(([f]) => f === n).map(([, v]) => v);

/** Lines or rings of one feature, in map tile units. */
function geometry(commands: number[], extent: number, tx: number, ty: number): Point[][] {
  const parts: Point[][] = [];
  let x = 0;
  let y = 0;
  const signed = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
  for (let i = 0; i < commands.length; ) {
    const command = commands[i] & 7;
    const count = commands[i++] >> 3;
    if (command === 7) continue;
    for (let k = 0; k < count; k++) {
      x += signed(commands[i++]);
      y += signed(commands[i++]);
      if (command === 1) parts.push([]);
      parts[parts.length - 1].push([tx + x / extent, ty + y / extent]);
    }
  }
  return parts;
}

const metresPerUnit = (y: number) => (40_075_017 / 2 ** MAP) / Math.cosh(Math.PI * (1 - (2 * y) / 2 ** MAP));

async function readMap(tx: number, ty: number): Promise<MapTile> {
  const tile: MapTile = { roads: [], water: [], rails: [] };
  const res = await fetch(`${GSI}/optimal_bvmap-v1/${MAP}/${tx}/${ty}.pbf`);
  if (!res.ok) return tile; // Open sea and mountains have none.
  for (const layer of all(fields(new Uint8Array(await res.arrayBuffer())), 3) as Uint8Array[]) {
    const parts = fields(layer);
    const name = text.decode(all(parts, 1)[0] as Uint8Array);
    if (name !== "RdCL" && name !== "WA" && name !== "RailCL") continue;
    const keys = (all(parts, 3) as Uint8Array[]).map((k) => text.decode(k));
    const values = (all(parts, 4) as Uint8Array[]).map((v) => {
      const value = fields(v)[0]?.[1];
      return value instanceof Uint8Array ? text.decode(value) : value;
    });
    const extent = (all(parts, 5)[0] as number) ?? 4096;
    for (const feature of all(parts, 2) as Uint8Array[]) {
      const f = fields(feature);
      const shape = geometry(varints(all(f, 4)[0] as Uint8Array), extent, tx, ty);
      const tags = varints((all(f, 2)[0] as Uint8Array) ?? new Uint8Array());
      const tag = (key: string) => {
        for (let i = 0; i < tags.length; i += 2) if (keys[tags[i]] === key) return values[tags[i + 1]];
      };
      if (name === "WA") tile.water.push(shape);
      else if (name === "RailCL") {
        // Only railways at street level: most in the cities run above or below it.
        const open = tag("vt_railstate") === "通常部" && !tag("vt_lvorder") && String(tag("vt_rtcode")).startsWith("JR");
        if (open) for (const points of shape) tile.rails.push({ points, tracks: tag("vt_sngldbl") === "単線" ? 1 : 2 });
      }
      else {
        // Elevated roads are part of the 3D data, so the ground stays clear below.
        if (Number(tag("vt_lvorder") ?? 0) > 0) continue;
        const width = Math.min(60, Math.max(2.4, Number(tag("vt_width") ?? 400) / 100));
        for (const points of shape) if (points.length > 1) tile.roads.push({ points, width, trim: [0, 0], crossing: [false, false] });
      }
    }
  }
  // Where three or more roads meet, markings stop and wide roads get a crossing.
  const at = ([x, y]: Point) => `${Math.round(x * 4096)},${Math.round(y * 4096)}`;
  const nodes = new Map<string, Road[]>();
  for (const road of tile.roads)
    for (const end of [road.points[0], road.points[road.points.length - 1]]) nodes.set(at(end), [...(nodes.get(at(end)) ?? []), road]);
  for (const road of tile.roads)
    for (const i of [0, 1] as const) {
      const meeting = nodes.get(at(i ? road.points[road.points.length - 1] : road.points[0]))!;
      if (meeting.length < 3) continue;
      const widest = Math.max(...meeting.filter((r) => r !== road).map((r) => r.width));
      road.trim[i] = widest / 2 + 0.5;
      road.crossing[i] = road.width >= 9 && widest >= 5;
    }
  return tile;
}

// ---- Materials ------------------------------------------------------------

/** Repeatable random numbers, so that every tile of the ground looks the same. */
function random(seed: number): () => number {
  return () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return seed / 4_294_967_296;
  };
}

type Paint = (c: OffscreenCanvasRenderingContext2D, r: () => number) => void;

/** One swatch is 31 metres wide and joins up with itself on all sides. */
function swatch(seed: number, base: string, paint: Paint): OffscreenCanvas {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const c = canvas.getContext("2d")!;
  c.fillStyle = base;
  c.fillRect(0, 0, SIZE, SIZE);
  paint(c, random(seed));
  return canvas;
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
  asphalt: swatch(1, "#5c6068", (c, r) => {
    blobs(["#575b63", "#61656d", "#595d66"], 60, 34)(c, r);
    blobs(["#6b6f77", "#50545c", "#747880"], 5000, 0.9)(c, r);
  }),
  plaza: swatch(2, "#b9b4aa", tiles(16, 16, ["#bdb8ae", "#b6b1a7", "#c3beb4", "#b1aca3"], "#a09b92", 0)),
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
  sand: swatch(5, "#cdb58a", (c, r) => {
    blobs(["#c8af83", "#d2bb91", "#cab287"], 110, 30)(c, r);
    blobs(["#b89e72", "#dcc8a2", "#a88f66"], 2600, 1.1)(c, r);
  }),
  water: swatch(6, "#3f8fb5", (c, r) => {
    blobs(["#3a88ae", "#4597bd"], 90, 32)(c, r);
    c.lineCap = "round";
    for (let i = 0; i < 260; i++) {
      const length = 6 + r() * 16;
      wrapped(c, r() * SIZE, r() * SIZE, 24, () => {
        c.strokeStyle = "rgba(214, 240, 248, 0.5)";
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-length / 2, 0);
        c.quadraticCurveTo(0, -4, length / 2, 0);
        c.stroke();
      });
    }
  }),
  slabs: swatch(8, "#cfcac0", tiles(32, 16, ["#d3cec4", "#cac5ba", "#d8d3ca", "#c4beb3"], "#a39d92")),
  ballast: swatch(7, "#8c8379", blobs(["#7b7269", "#9b9288", "#6d655d", "#a79e93"], 9000, 1.6)),
};
type Material = keyof typeof swatches;

// ---- Greens and sand from aerial photos -----------------------------------

interface Photo {
  image: ImageBitmap;
  /** Alpha above one half where the material lies. Null when there is none. */
  masks: { grass: OffscreenCanvas | null; sand: OffscreenCanvas | null };
}

async function readPhoto(z: number, x: number, y: number): Promise<Photo | null> {
  const res = await fetch(`${GSI}/seamlessphoto/${z}/${x}/${y}.jpg`);
  if (!res.ok) return null;
  const image = await createImageBitmap(await res.blob());
  const n = 256;
  const small = new OffscreenCanvas(n, n).getContext("2d", { willReadFrequently: true })!;
  // Blurred, so that single trees and cars don't become specks of their own.
  small.filter = "blur(2.5px)";
  small.drawImage(image, 0, 0, n, n);
  const { data } = small.getImageData(0, 0, n, n);
  const mask = (score: (r: number, g: number, b: number) => number) => {
    const out = new ImageData(n, n);
    let most = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = Math.max(0, Math.min(255, 128 + score(data[i], data[i + 1], data[i + 2])));
      out.data[i + 3] = a;
      if (a > most) most = a;
    }
    if (most < 132) return null;
    const canvas = new OffscreenCanvas(n, n);
    canvas.getContext("2d")!.putImageData(out, 0, 0);
    return canvas;
  };
  return {
    image,
    masks: {
      grass: mask((r, g, b) => (g - Math.max(r, b) - 4) * 9 + (g - b - 6) * 2),
      sand: mask((r, g, b) => (r - b - 26) * 5 + Math.min(0, r - g + 2) * 12 + Math.min(0, r - 95) * 2),
    },
  };
}

/** Keeps what was fetched last, because neighbouring tiles share it. */
function remember<T>(limit: number, make: (z: number, x: number, y: number) => Promise<T>) {
  const kept = new Map<string, Promise<T>>();
  return (z: number, x: number, y: number): Promise<T> => {
    const key = `${z}/${x}/${y}`;
    let value = kept.get(key);
    if (value) kept.delete(key);
    else {
      value = make(z, x, y);
      value.catch(() => kept.delete(key));
    }
    kept.set(key, value);
    if (kept.size > limit) kept.delete(kept.keys().next().value!);
    return value;
  };
}
const mapTile = remember(40, (_, x, y) => readMap(x, y));
const photoTile = remember(40, readPhoto);

/**
 * Where people walk on stone, but the map has roads for cars: Senso-ji and the street
 * of shops in front of it. Corners are metres to the right of its axis and along it,
 * from the point the axis is measured from. See sensoji.ts.
 */
const PAVED = {
  lon: 139.796398,
  lat: 35.711374,
  turn: 4.68,
  areas: [
    { material: "plaza", corners: [[-38, 262], [44, 262], [44, 428], [-38, 428]] },
    { material: "plaza", corners: [[-9, -38], [9, -38], [9, 262], [-9, 262]] },
    { material: "slabs", corners: [[-4.4, -38], [4.4, -38], [4.4, 348], [-4.4, 348]] },
  ] as { material: Material; corners: Point[] }[],
};
/** Those areas in map units. */
const stones = (() => {
  const x = ((PAVED.lon + 180) / 360) * 2 ** MAP;
  const y = ((1 - Math.asinh(Math.tan((PAVED.lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** MAP;
  const metre = 1 / metresPerUnit(y);
  const [cos, sin] = [Math.cos((PAVED.turn * Math.PI) / 180), Math.sin((PAVED.turn * Math.PI) / 180)];
  return PAVED.areas.map(({ material, corners }) => ({
    material,
    corners: corners.map(([a, b]): Point => [x + (a * cos + b * sin) * metre, y - (b * cos - a * sin) * metre]),
  }));
})();

// ---- Painting -------------------------------------------------------------

/** The part of a line between two distances from its start, `shift` to its right. */
function piece(points: Point[], from: number, to: number, shift = 0): Point[] {
  const out: Point[] = [];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) continue;
    const a = Math.max(0, (from - walked) / length);
    const b = Math.min(1, (to - walked) / length);
    if (a < b) {
      const sx = (-(by - ay) / length) * shift;
      const sy = ((bx - ax) / length) * shift;
      out.push([ax + (bx - ax) * a + sx, ay + (by - ay) * a + sy], [ax + (bx - ax) * b + sx, ay + (by - ay) * b + sy]);
    }
    walked += length;
  }
  return out;
}
const lengthOf = (points: Point[]) => points.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);

const pavementOf = (width: number) => (width >= 13 ? 3 : width >= 9 ? 2 : width >= 7.5 ? 1.5 : 0);

async function paint({ x, y, level }: GroundRequest): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const c = canvas.getContext("2d")!;
  const zoom = Math.min(level, PHOTO);
  const shrink = 2 ** (level - zoom);
  const photo = await photoTile(zoom, Math.floor(x / shrink), Math.floor(y / shrink));
  const part = 256 / shrink;
  const drawPhoto = (on: OffscreenCanvasRenderingContext2D, image: CanvasImageSource) =>
    on.drawImage(image, (x % shrink) * part, (y % shrink) * part, part, part, 0, 0, SIZE, SIZE);

  if (level < MAP) {
    // Far away: the photo itself, with the stronger colours of the painted ground.
    c.fillStyle = "#8fa08a";
    c.fillRect(0, 0, SIZE, SIZE);
    c.filter = "saturate(1.5) brightness(1.2)";
    if (photo) drawPhoto(c, photo.image);
    return createImageBitmap(canvas, { imageOrientation: "flipY" });
  }

  const units = 2 ** (MAP - level);
  const left = x * units;
  const top = y * units;
  const metre = 1 / metresPerUnit(top);
  const pixels = SIZE / units;
  const px = (metres: number) => metres * metre * pixels;
  const pattern = (name: Material) => {
    const p = c.createPattern(swatches[name], "repeat")!;
    p.setTransform(new DOMMatrix().scale(2 ** (level - 20)));
    return p;
  };
  const fill = Object.fromEntries((Object.keys(swatches) as Material[]).map((name) => [name, pattern(name)])) as Record<Material, CanvasPattern>;
  c.fillStyle = fill.plaza;
  c.fillRect(0, 0, SIZE, SIZE);

  for (const name of ["sand", "grass"] as const) {
    const mask = photo?.masks[name];
    if (!mask) continue;
    const layer = new OffscreenCanvas(SIZE, SIZE).getContext("2d", { willReadFrequently: true })!;
    layer.imageSmoothingQuality = "high";
    drawPhoto(layer, mask);
    const pixelsOf = layer.getImageData(0, 0, SIZE, SIZE);
    const { data } = pixelsOf;
    for (let i = 3; i < data.length; i += 4) data[i] = Math.max(0, Math.min(255, (data[i] - 128) * 14));
    layer.putImageData(pixelsOf, 0, 0);
    layer.globalCompositeOperation = "source-in";
    const p = layer.createPattern(swatches[name], "repeat")!;
    p.setTransform(new DOMMatrix().scale(2 ** (level - 20)));
    layer.fillStyle = p;
    layer.fillRect(0, 0, SIZE, SIZE);
    c.drawImage(layer.canvas, 0, 0);
  }
  if (photo) {
    // The colours of the real place, over the brightness of the painted material.
    c.globalCompositeOperation = "color";
    c.globalAlpha = 0.3;
    c.filter = `blur(${px(2.5)}px) saturate(1.4)`;
    drawPhoto(c, photo.image);
    c.filter = "none";
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  // Roads are up to 60 metres wide, so those of the next map tile can reach in here.
  const reach = 32 * metre;
  const near: Promise<MapTile>[] = [];
  for (let tx = Math.floor(left - reach); tx <= Math.floor(left + units + reach); tx++)
    for (let ty = Math.floor(top - reach); ty <= Math.floor(top + units + reach); ty++) near.push(mapTile(MAP, tx, ty));
  const maps = await Promise.all(near);

  const trace = (points: Point[]) => points.forEach(([a, b], i) => (i ? c.lineTo((a - left) * pixels, (b - top) * pixels) : c.moveTo((a - left) * pixels, (b - top) * pixels)));
  const close = (points: Point[], margin: number) => {
    let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [a, b] of points) [w, n, e, s] = [Math.min(w, a), Math.min(n, b), Math.max(e, a), Math.max(s, b)];
    return e > left - margin && w < left + units + margin && s > top - margin && n < top + units + margin;
  };

  c.fillStyle = fill.water;
  c.strokeStyle = "#d8d4ca";
  c.lineWidth = px(0.5);
  for (const { water } of maps)
    for (const rings of water) {
      c.beginPath();
      for (const ring of rings) {
        trace(ring);
        c.closePath();
      }
      c.fill("evenodd");
    }

  const line = (points: Point[], style: string | CanvasPattern, width: number, dash: number[] = []) => {
    if (points.length < 2) return;
    c.strokeStyle = style;
    c.lineWidth = px(width);
    c.setLineDash(dash.map(px));
    c.beginPath();
    trace(points);
    c.stroke();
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

  const roads = maps.flatMap((m) => m.roads).filter((r) => close(r.points, (r.width / 2 + 1) * metre));
  roads.sort((a, b) => a.width - b.width);
  c.lineJoin = "round";
  /** All roads get one layer before any gets the next, so they join at junctions. */
  const layer = (style: string | CanvasPattern, width: (road: Road) => number) => {
    c.strokeStyle = style;
    c.lineCap = "round";
    for (const road of roads) {
      const w = width(road);
      if (w <= 0) continue;
      c.lineWidth = px(w);
      c.beginPath();
      trace(road.points);
      c.stroke();
    }
  };
  const paved = (use: (width: number, pavement: number) => number) => (road: Road) => {
    const pavement = pavementOf(road.width);
    return pavement ? use(road.width, pavement) : 0;
  };
  const drive = (road: Road) => road.width - 2 * pavementOf(road.width);
  layer(fill.pavement, paved((w) => w));
  // The yellow guiding strip for blind people along every Japanese pavement.
  layer("#e9bf3a", paved((w, p) => (p >= 2 ? w - p + 0.35 : 0)));
  layer(fill.pavement, paved((w, p) => (p >= 2 ? w - p - 0.35 : 0)));
  layer("#dcdad3", (r) => drive(r) + 0.4);
  layer(fill.asphalt, drive);
  layer("#eceae4", (r) => (drive(r) >= 4.5 ? drive(r) - 0.7 : 0));
  layer(fill.asphalt, (r) => (drive(r) >= 4.5 ? drive(r) - 1.0 : 0));

  c.lineCap = "butt";
  for (const road of roads) {
    const width = drive(road);
    const length = lengthOf(road.points) / metre;
    const free = (i: 0 | 1) => road.trim[i] + (road.crossing[i] ? 6 : 0);
    const [from, to] = [free(0), length - free(1)];
    if (to - from > 4) {
      const stretch = (shift: number, a = from, b = to) => piece(road.points, a * metre, b * metre, shift * metre);
      const lanes = Math.max(1, Math.floor(width / 2 / 3.1));
      if (width >= 5.5) line(stretch(0), width >= 9 ? "#f0c445" : "#f1efe9", width >= 9 ? 0.2 : 0.15, width >= 9 ? [] : [5, 5]);
      for (let i = 1; i < lanes; i++) for (const side of [-1, 1]) line(stretch((side * i * width) / 2 / lanes), "#f1efe9", 0.15, [5, 5]);
      // Traffic keeps left, so the stop line is on the left half.
      if (width >= 5.5 && road.crossing[1]) line(stretch(-width / 4, to - 0.45, to), "#f1efe9", width / 2 - 0.6);
      if (width >= 5.5 && road.crossing[0]) line(stretch(width / 4, from, from + 0.45), "#f1efe9", width / 2 - 0.6);
    }
    for (const i of [0, 1] as const) {
      if (!road.crossing[i] || length < road.trim[0] + road.trim[1] + 5) continue;
      const start = i ? length - road.trim[1] - 4 : road.trim[0];
      // Bars run along the road, half a metre wide and half a metre apart.
      for (let s = -width / 2 + 0.75; s < width / 2 - 0.4; s += 1) line(piece(road.points, start * metre, (start + 4) * metre, s * metre), "#f4f2ec", 0.5);
    }
  }

  for (const { material, corners } of stones) {
    if (!close(corners, 0)) continue;
    c.fillStyle = fill[material];
    c.beginPath();
    trace(corners);
    c.fill();
  }

  return createImageBitmap(canvas, { imageOrientation: "flipY" });
}

self.onmessage = async ({ data }: MessageEvent<GroundRequest>) => {
  const image = await paint(data).catch(() => undefined);
  const reply: GroundReply = { id: data.id, image };
  self.postMessage(reply, { transfer: image ? [image] : [] });
};
