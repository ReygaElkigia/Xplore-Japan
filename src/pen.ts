import type { Random } from "./random";
import { GOTHIC, MINCHO } from "./typefaces";

export { type Random, randomFrom } from "./random";
export type Point = readonly [number, number];
type Style = string | CanvasGradient;

/** Gives the memory of canvases back that are no longer needed. The browser itself would take its time. */
export const release = (...canvases: HTMLCanvasElement[]): void => canvases.forEach((canvas) => (canvas.width = canvas.height = 0));

/**
 * Draws in centimetres on a canvas whose origin is where a wall meets the floor. X goes right and
 * y up; boxes start at their lower left corner.
 */
export class Pen {
  /** Set while drawing what takes the colour of the building, see fronts.ts. */
  tinted = false;
  /** Colour for the mask while one draws, where there is more to say than that. See sheet.ts. */
  mark?: string;
  private soft = false;

  constructor(
    readonly c: CanvasRenderingContext2D,
    readonly r: Random,
    /** Remembers which parts were tinted: white there, black elsewhere. */
    private readonly mask?: CanvasRenderingContext2D,
  ) {}

  private get marking(): string {
    return this.mark ?? (this.tinted ? "#ffffff" : "#000000");
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.r() * list.length)];
  }
  between(a: number, b: number): number {
    return a + (b - a) * this.r();
  }
  /** Draws only inside a shape. */
  within(points: readonly Point[], draw: () => void): void {
    const path = this.trace(points, true);
    const both = this.mask ? [this.c, this.mask] : [this.c];
    for (const c of both) {
      c.save();
      c.clip(path);
    }
    draw();
    for (const c of both) c.restore();
  }
  /** Light and shadow over what is there already. */
  over(draw: () => void): void {
    this.soft = true;
    draw();
    this.soft = false;
  }

  box(x: number, y: number, w: number, h: number, color: Style): void {
    this.c.fillStyle = color;
    this.c.fillRect(x, -y - h, w, h);
    if (!this.mask || this.soft) return;
    this.mask.fillStyle = this.marking;
    this.mask.fillRect(x, -y - h, w, h);
  }
  /** Colours from the bottom to the top, or from left to right. */
  fade(x: number, y: number, w: number, h: number, colors: readonly string[], across = false): void {
    this.box(x, y, w, h, this.blend(x, y, w, h, colors, across));
  }
  private blend(x: number, y: number, w: number, h: number, colors: readonly string[], across: boolean): CanvasGradient {
    const g = across ? this.c.createLinearGradient(x, 0, x + w, 0) : this.c.createLinearGradient(0, -y, 0, -y - h);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }
  private fill(path: Path2D, color: Style): void {
    this.c.fillStyle = color;
    this.c.fill(path);
    if (!this.mask || this.soft) return;
    this.mask.fillStyle = this.marking;
    this.mask.fill(path);
  }
  round(x: number, y: number, w: number, h: number, radius: number, color: Style): void {
    const path = new Path2D();
    path.roundRect(x, -y - h, w, h, radius);
    this.fill(path, color);
  }
  oval(x: number, y: number, rx: number, ry: number, color: Style): void {
    const path = new Path2D();
    path.ellipse(x, -y, rx, ry, 0, 0, 7);
    this.fill(path, color);
  }
  /** Light around a lamp. */
  shine(x: number, y: number, radius: number, color: string): void {
    const g = this.c.createRadialGradient(x, -y, 0, x, -y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(255,240,200,0)");
    this.c.fillStyle = g;
    this.c.fillRect(x - radius, -y - radius, radius * 2, radius * 2);
  }
  shape(color: Style, ...points: Point[]): void {
    this.fill(this.trace(points, true), color);
  }
  /** A shape that is lit from the left. */
  body(colors: readonly string[], ...points: Point[]): void {
    const xs = points.map(([x]) => x);
    const low = Math.min(...xs);
    this.shape(this.blend(low, 0, Math.max(...xs) - low, 0, colors, true), ...points);
  }
  private trace(points: readonly Point[], closed: boolean): Path2D {
    const path = new Path2D();
    points.forEach(([x, y], i) => (i ? path.lineTo(x, -y) : path.moveTo(x, -y)));
    if (closed) path.closePath();
    return path;
  }
  private stroke(path: Path2D, color: string, wide: number): void {
    this.c.strokeStyle = color;
    this.c.lineWidth = wide;
    this.c.stroke(path);
    if (!this.mask || this.soft) return;
    this.mask.strokeStyle = this.marking;
    this.mask.lineWidth = wide;
    this.mask.stroke(path);
  }
  line(color: string, wide: number, ...points: Point[]): void {
    this.stroke(this.trace(points, false), color, wide);
  }
  ring(color: string, wide: number, x: number, y: number, radius: number): void {
    const path = new Path2D();
    path.arc(x, -y, radius, 0, 7);
    this.stroke(path, color, wide);
  }
  /** Takes everything away inside a shape, so that one sees what lies behind. */
  cut(...points: Point[]): void {
    const path = this.trace(points, true);
    this.c.save();
    this.c.globalCompositeOperation = "destination-out";
    this.c.fillStyle = "#000";
    this.c.fill(path);
    this.c.restore();
  }
  /** The same for a box. */
  hole(x: number, y: number, w: number, h: number): void {
    this.c.clearRect(x, -y - h, w, h);
    this.mask?.clearRect(x, -y - h, w, h);
  }
  write(word: string, x: number, y: number, size: number, color: string, { widest = 1000, font = GOTHIC, weight = 900 } = {}): void {
    this.c.fillStyle = color;
    this.c.font = `${weight} ${size}px ${font}`;
    this.c.fillText(word, x, -y, widest);
    if (!this.mask || !this.mark || this.soft) return;
    this.mask.fillStyle = this.marking;
    this.mask.font = this.c.font;
    this.mask.fillText(word, x, -y, widest);
  }
  /** A picture that was made dot by dot, and what its parts are made of. */
  print(x: number, y: number, w: number, h: number, colors: ImageData, marks: ImageData): void {
    for (const [c, data] of [[this.c, colors], [this.mask, marks]] as const) {
      if (!c) continue;
      const own = Object.assign(document.createElement("canvas"), { width: data.width, height: data.height });
      own.getContext("2d")!.putImageData(data, 0, 0);
      c.drawImage(own, x, -y - h, w, h);
      release(own);
    }
  }
  down(word: string, x: number, top: number, size: number, color: string, font = MINCHO): void {
    [...word].forEach((letter, i) => this.write(letter === "ー" ? "｜" : letter, x, top - (i + 0.5) * size * 1.06, size, color, { font }));
  }
}

export const tone = (hue: number, full: number, light: number) => `hsl(${hue} ${full}% ${light}%)`;
/** Three tones of one colour, lit from the left. */
export const lit = (hue: number, full: number, light: number) => [tone(hue, full, Math.min(96, light + 9)), tone(hue, full, light), tone(hue, full, light * 0.62)];
export const SHADE = "rgba(0,0,0,0.26)";
export const GLEAM = "rgba(255,255,255,0.34)";

/** Leaves on stems above a pot at x and y. */
export function plant(p: Pen, x: number, y: number, tall: number, pot = true): void {
  if (pot) p.body(["#f0ede6", "#cfcac0", "#8d877c"], [x - tall * 0.09, y + tall * 0.21], [x + tall * 0.09, y + tall * 0.21], [x + tall * 0.07, y], [x - tall * 0.07, y]);
  const foot = y + tall * 0.21;
  for (let i = 0; i < 46; i++) {
    const [a, far] = [p.between(0.25, 2.9), p.between(0.35, 1)];
    const [ex, ey] = [x + Math.cos(a) * tall * 0.36 * far, foot + Math.sin(a) * (tall * 0.76) * far];
    p.line("#4a5a32", tall * 0.005, [x, foot], [ex, ey]);
    const turn = a + p.between(-0.6, 0.6);
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
    const [l, w] = [tall * 0.085, tall * 0.034];
    p.shape(tone(p.between(88, 128), 38, p.between(22, 42)), [ex - dx * l, ey - dy * l], [ex - dy * w - dx * l * 0.2, ey + dx * w - dy * l * 0.2], [ex + dx * l, ey + dy * l], [ex + dy * w - dx * l * 0.2, ey - dx * w - dy * l * 0.2]);
  }
}
