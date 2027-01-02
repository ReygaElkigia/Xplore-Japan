import type { Category, Place } from "./places";
import { GOTHIC } from "./typefaces";

/** Pixels along each side. */
const SIZE = 420;
const TAU = Math.PI * 2;
/** Ink pads come in a few colours. */
const INK: Record<Category, string> = { "City life": "#8a2350", "Temples & shrines": "#c22d18", History: "#1d3f86", "Food & nightlife": "#6b2a86", Nature: "#1f6d3a" };

const pictures = new Map<string, Promise<HTMLImageElement>>();
function pictureOf(id: string): Promise<HTMLImageElement> {
  let picture = pictures.get(id);
  if (!picture) {
    const image = new Image();
    image.src = `./places/${id}-small.webp`;
    pictures.set(id, (picture = image.decode().then(() => image)));
  }
  return picture;
}

/** Writes along a circle, with its middle at the top, or at the bottom with the letters upright there. */
function around(c: CanvasRenderingContext2D, text: string, r: number, top: boolean, most: number): void {
  const signs = [...text];
  const wide = signs.map((sign) => c.measureText(sign).width + 1.5);
  const whole = wide.reduce((a, b) => a + b, 0) / r;
  const tight = Math.min(1, most / whole);
  let a = (-whole * tight) / 2;
  signs.forEach((sign, i) => {
    const half = ((wide[i] / r) * tight) / 2;
    a += half;
    c.save();
    c.rotate(top ? a : -a);
    c.translate(0, top ? -r : r);
    c.scale(tight, 1);
    c.fillText(sign, 0, 0);
    c.restore();
    a += half;
  });
}

/** Evens out a square of numbers with those up to `r` away, in each round once along the rows and once along the columns. */
function blurred(from: Float32Array, size: number, r: number, rounds: number): Float32Array {
  for (let k = 0; k < rounds * 2; k++) {
    const to = new Float32Array(from.length);
    const [step, line] = k % 2 ? [size, 1] : [1, size];
    for (let j = 0; j < size; j++) {
      const at = (i: number) => from[j * line + Math.min(size - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < size; i++) {
        to[j * line + i * step] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    from = to;
  }
  return from;
}

/** Turns a photo into what a rubber stamp would print of it: ink where it is darker than around there. */
async function engraved(id: string, r: number): Promise<HTMLCanvasElement> {
  const image = await pictureOf(id);
  // A full book is made stamp by stamp, so that the page never stands still.
  await new Promise((done) => setTimeout(done));
  const size = r * 2;
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  const { naturalWidth: w, naturalHeight: h } = image;
  const side = Math.min(w, h);
  c.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  const { data } = c.getImageData(0, 0, size, size);
  // Not with a filter of the canvas, which Safari lacks.
  const grey = Float32Array.from({ length: size * size }, (_, i) => Math.min(1, Math.max(0, (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 204 - 0.125)));
  const [wide, fine] = [blurred(grey, size, 16, 3), blurred(grey, size, 1, 1)];
  const out = c.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // Dark areas are hatched, the darkest are full.
      const hatch = 0.5 + 0.5 * Math.sin((x + y) * 0.95);
      const ink = (wide[i] - fine[i]) * 4.2 + (0.5 - fine[i]) * 1.15 - 0.1 - hatch * 0.42;
      out.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, ink * 5 + 0.5));
    }
  c.putImageData(out, 0, 0);
  return canvas;
}

/** The stamp of a place, as one gets them at stations and sights all over Japan. `day` is such as 2026-12-31. */
export async function stampOf({ id, name, ja, category }: Place, day: string): Promise<HTMLCanvasElement> {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const c = canvas.getContext("2d")!;
  const half = SIZE / 2;
  const seed = [...id].reduce((n, sign) => (n * 31 + sign.charCodeAt(0)) >>> 0, 7);
  const [outer, inner] = [half - 12, half - 74];
  const print = await engraved(id, inner);
  c.translate(half, half);
  // Nobody holds a stamp quite straight.
  c.rotate((((seed % 100) / 100) * 2 - 1) * 0.14);
  c.save();
  c.beginPath();
  c.arc(0, 0, inner - 3, 0, TAU);
  c.clip();
  c.drawImage(print, -inner, -inner);
  // The day stands on a band across the picture.
  c.clearRect(-inner, inner * 0.52, inner * 2, 50);
  c.restore();
  c.lineWidth = 4;
  for (const y of [inner * 0.52, inner * 0.52 + 50]) {
    const x = Math.sqrt(Math.max(0, inner * inner - y * y));
    c.beginPath();
    c.moveTo(-x, y);
    c.lineTo(x, y);
    c.stroke();
  }
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `800 34px "Overpass Variable", sans-serif`;
  c.fillText(day.replaceAll("-", "."), 0, inner * 0.52 + 28);
  for (const [r, wide] of [[outer, 9], [outer - 11, 3], [inner, 5]]) {
    c.lineWidth = wide;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.stroke();
  }
  const middle = (outer - 13 + inner) / 2;
  c.font = `900 37px ${GOTHIC}`;
  around(c, ja, middle, true, 2.7);
  c.font = `750 30px "Overpass Variable", sans-serif`;
  around(c, name, middle, false, 2.5);
  for (const x of [-1, 1]) {
    c.beginPath();
    c.arc(x * middle, 0, 6, 0, TAU);
    c.fill();
  }
  c.setTransform(1, 0, 0, 1, 0, 0);

  // Colour it all, and take away some of the ink where the rubber did not press well.
  c.globalCompositeOperation = "source-in";
  c.fillStyle = INK[category];
  c.fillRect(0, 0, SIZE, SIZE);
  c.globalCompositeOperation = "destination-out";
  let n = seed;
  const random = () => (n = (n * 48_271) % 2_147_483_647) / 2_147_483_647;
  for (let i = 0; i < 900; i++) {
    c.globalAlpha = 0.25 + random() * 0.6;
    c.beginPath();
    c.arc(random() * SIZE, random() * SIZE, random() ** 3 * 3.4 + 0.4, 0, TAU);
    c.fill();
  }
  const a = random() * TAU;
  const pale = c.createRadialGradient(half + Math.cos(a) * half * 0.9, half + Math.sin(a) * half * 0.9, 0, half + Math.cos(a) * half * 0.9, half + Math.sin(a) * half * 0.9, half * 0.9);
  pale.addColorStop(0, "rgb(0 0 0 / 0.6)");
  pale.addColorStop(1, "rgb(0 0 0 / 0)");
  c.globalAlpha = 1;
  c.fillStyle = pale;
  c.fillRect(0, 0, SIZE, SIZE);
  return canvas;
}
