import { LINE, numberOf } from "./line";
import { setupPanel } from "./panel";
import type { Place } from "./places";
import { hypot } from "./shapes";
import type { Destination } from "./stage";

const TILE = 256;
/** Zoom levels of the tiles, and how far one can zoom. */
const LEVELS = [5, 18];
const [LEAST, MOST] = [4.4, 18];
/** What one sees of Japan at once, as longitudes and latitudes. */
const JAPAN = [127.2, 45.6, 146, 25.8];
/** From this closeness on, the line between the stops fades: it is no street that one could follow. */
const FADES = 10;
/** Pictures of the map that are kept. */
const KEPT = 420;
const TAU = Math.PI * 2;

/** Where a spot lies on a square map of the world that is 1 wide. */
export function toMap(lon: number, lat: number): [x: number, y: number] {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (2 * TAU)];
}
const toEarth = (x: number, y: number): [lon: number, lat: number] => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

interface Pin {
  place: Place;
  at: [x: number, y: number];
  el: HTMLButtonElement;
  wide: number;
}

/** The map from which one travels: places to pick, and any other spot in Japan. */
export class TravelMap {
  /** The player picked somewhere to go. */
  onTravel: (to: Destination) => void = () => {};
  onClose: () => void = () => {};
  /** Whether the city data has houses at a spot. */
  hasBuildings: (lon: number, lat: number) => boolean = () => true;

  private readonly dialog = document.getElementById("map") as HTMLDialogElement;
  private readonly chart = this.part("chart");
  private readonly canvas = this.chart.querySelector("canvas")!;
  private readonly ctx = this.canvas.getContext("2d")!;
  private readonly you = this.part("you");
  private readonly flag = this.part("flag");
  private readonly card = this.part("spot");
  private readonly pins: Pin[];
  /** Marks a place in the list. */
  private readonly mark: (place?: Place) => void;
  private readonly tiles = new Map<string, HTMLImageElement>();
  /** The middle of what one sees, and how close. */
  private at = { x: 0.88, y: 0.39, zoom: 5 };
  private flight?: { from: { x: number; y: number; zoom: number }; to: { x: number; y: number; zoom: number }; start: number; time: number; hop: number };
  private player?: { x: number; y: number; heading: number };
  private picked?: Destination;
  private size = { wide: 1, tall: 1 };
  /** The buttons that lie over the map. */
  private buttons: DOMRect[] = [];
  private asked = false;

  constructor() {
    const { dialog, canvas, chart } = this;
    this.pins = LINE.map((stop) => {
      const { place, region } = stop;
      const el = document.createElement("button");
      el.type = "button";
      el.style.setProperty("--stop", region.color);
      const number = Object.assign(document.createElement("b"), { textContent: numberOf(stop), ariaHidden: "true" });
      const label = Object.assign(document.createElement("span"), { textContent: place.name });
      el.append(number, label);
      el.onclick = () => this.touch(place);
      el.ondblclick = () => this.onTravel({ ...place, place });
      return { place, at: toMap(place.lon, place.lat), el, wide: 0 };
    });
    this.part("pins").append(...this.pins.map(({ el }) => el));
    this.mark = setupPanel(
      (matches) => {
        for (const { place, el } of this.pins) el.hidden = !matches.includes(place);
        this.draw();
      },
      (place) => this.pick({ ...place, place }, true),
    );
    this.part("map-close").onclick = () => dialog.close();
    dialog.addEventListener("close", () => {
      this.flight = undefined;
      this.onClose();
    });
    this.part("spot-go").onclick = () => this.picked && this.onTravel(this.picked);
    this.part("spot-close").onclick = () => {
      this.pick(undefined);
      canvas.focus({ preventScroll: true });
    };
    this.part("zoom-in").onclick = () => this.zoomBy(1);
    this.part("zoom-out").onclick = () => this.zoomBy(-1);
    this.part("find-me").onclick = () => this.player && this.fly({ ...this.player, zoom: 16 });
    this.part("find-japan").onclick = () => this.fly(this.fitting(JAPAN));
    new ResizeObserver(() => this.resize()).observe(chart);
    this.bind();
  }

  private part(id: string): HTMLElement {
    return document.getElementById(id)!;
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  /** Shows the streets around the player, or all of Japan. */
  open(player?: { lon: number; lat: number; heading: number }): void {
    if (this.isOpen) return;
    this.dialog.showModal();
    this.canvas.focus({ preventScroll: true });
    this.player = undefined;
    if (player) {
      const [x, y] = toMap(player.lon, player.lat);
      this.player = { x, y, heading: player.heading };
    }
    this.you.hidden = this.part("find-me").hidden = !player;
    this.flight = undefined;
    this.pick(undefined);
    this.resize();
    for (const pin of this.pins) pin.wide ||= pin.el.offsetWidth;
    this.at = this.player ? { x: this.player.x, y: this.player.y, zoom: 15.5 } : this.fitting(JAPAN);
    this.draw();
  }

  close(): void {
    if (this.isOpen) this.dialog.close();
  }

  // ---- Picking a spot
  /** Several pins may lie on top of each other. Then one comes closer first. */
  private touch(place: Place): void {
    const scale = TILE * 2 ** this.at.zoom;
    const own = this.pins.find((p) => p.place === place)!;
    const near = this.pins.filter((p) => !p.el.hidden && hypot(p.at[0] - own.at[0], p.at[1] - own.at[1]) * scale < 20);
    if (near.length < 2 || !own.el.classList.contains("dot")) return this.pick({ ...place, place });
    const spots = near.map((p) => [p.place.lon, p.place.lat]);
    const [lons, lats] = [spots.map(([lon]) => lon), spots.map(([, lat]) => lat)];
    this.fly(this.fitting([Math.min(...lons), Math.max(...lats), Math.max(...lons), Math.min(...lats)], 0.5));
  }

  private pick(to: Destination | undefined, come = false): void {
    this.picked = to;
    const { place } = to ?? {};
    for (const pin of this.pins) pin.el.classList.toggle("picked", !!place && pin.place === place);
    this.mark(place);
    this.card.hidden = !to;
    this.flag.hidden = !to || !!place;
    if (to) {
      const picture = this.card.querySelector("img")!;
      picture.hidden = !place;
      if (place) picture.src = `./places/${place.id}.webp`;
      this.part("spot-name").textContent = place?.name ?? "This spot";
      this.part("spot-ja").textContent = place?.ja ?? "";
      this.part("spot-about").textContent = place?.about ?? (this.hasBuildings(to.lon, to.lat) ? "This area has 3D buildings." : "Terrain only. There are no 3D buildings here.");
      this.part("spot-go").textContent = place ? "Travel here" : "Walk here";
      const from = this.player && LINE.reduce((a, b) => (this.far(b.place) < this.far(a.place) ? b : a)).place;
      this.part("ticket-from").textContent = from && from !== place ? `From ${from.name} to` : "";
      this.part("ticket-day").textContent = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Tokyo" });
      if (come) {
        const [x, y] = toMap(to.lon, to.lat);
        const zoom = Math.max(this.at.zoom, 13.5);
        // On a phone, the card lies over the lower part of the map.
        const hidden = this.card.offsetWidth > this.size.wide * 0.7 ? this.size.tall - this.card.offsetTop : 0;
        this.fly({ x, y: y + hidden / 2 / (TILE * 2 ** zoom), zoom });
      }
    }
    this.draw();
  }

  /** How far a place is from the player, as a share of the whole map. */
  private far({ lon, lat }: Place): number {
    const [x, y] = toMap(lon, lat);
    return hypot(x - this.player!.x, y - this.player!.y);
  }

  // ---- Moving about
  /** The view that shows an area as large as possible. */
  private fitting([west, north, east, south]: number[], share = 0.94): { x: number; y: number; zoom: number } {
    const [[x0, y0], [x1, y1]] = [toMap(west, north), toMap(east, south)];
    const { wide, tall } = this.size;
    const zoom = Math.log2(Math.min((wide * share) / TILE / Math.max(1e-7, x1 - x0), (tall * share) / TILE / Math.max(1e-7, y1 - y0)));
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: clamp(zoom, LEAST, 16) };
  }

  private fly(to: { x: number; y: number; zoom: number }): void {
    const from = { ...this.at };
    const { wide } = this.size;
    // Metres would do as well: how many screens it is from here to there.
    const far = (hypot(to.x - from.x, to.y - from.y) * TILE * 2 ** Math.min(from.zoom, to.zoom)) / wide;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hop = far > 1.2 ? Math.min(Math.log2(far), Math.max(0, Math.min(from.zoom, to.zoom) - LEAST)) : 0;
    this.flight = { from, to: { ...to, zoom: clamp(to.zoom, LEAST, MOST) }, start: performance.now(), time: still ? 1 : 420 + 90 * Math.min(9, Math.abs(to.zoom - from.zoom) + hop * 1.6), hop };
    this.draw();
  }

  /** Zooms in or out, around a spot on the screen or the middle. */
  private zoomBy(steps: number, x = this.size.wide / 2, y = this.size.tall / 2): void {
    const from = this.flight?.to ?? this.at;
    this.fly(this.around(from, from.zoom + steps, x, y));
  }
  private around(from: { x: number; y: number; zoom: number }, zoom: number, px: number, py: number): { x: number; y: number; zoom: number } {
    zoom = clamp(zoom, LEAST, MOST);
    const [dx, dy] = [px - this.size.wide / 2, py - this.size.tall / 2];
    const change = 1 / (TILE * 2 ** from.zoom) - 1 / (TILE * 2 ** zoom);
    return { x: from.x + dx * change, y: from.y + dy * change, zoom };
  }
  private shift(dx: number, dy: number): void {
    const scale = TILE * 2 ** this.at.zoom;
    const [[x0, y0], [x1, y1]] = [toMap(120, 48), toMap(156, 20)];
    this.at.x = clamp(this.at.x - dx / scale, x0, x1);
    this.at.y = clamp(this.at.y - dy / scale, y0, y1);
    this.draw();
  }

  private bind(): void {
    const { canvas } = this;
    const held = new Map<number, [x: number, y: number]>();
    let moved = 0;
    const spot = (e: MouseEvent): [number, number] => {
      const box = canvas.getBoundingClientRect();
      return [e.clientX - box.left, e.clientY - box.top];
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      this.flight = undefined;
      if (!held.size) moved = 0;
      held.set(e.pointerId, spot(e));
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      const before = held.get(e.pointerId);
      if (!before) return;
      const now = spot(e);
      moved += hypot(now[0] - before[0], now[1] - before[1]);
      const other = [...held].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        // Two fingers: closer or further, around the one that rests.
        const [a, b] = [before, now].map(([x, y]) => Math.max(20, hypot(x - other[0], y - other[1])));
        this.at = this.around(this.at, this.at.zoom + Math.log2(b / a), other[0], other[1]);
        this.shift((now[0] - before[0]) / 2, (now[1] - before[1]) / 2);
      } else if (moved > 4) this.shift(now[0] - before[0], now[1] - before[1]);
      held.set(e.pointerId, now);
    });
    for (const type of ["pointerup", "pointercancel"] as const)
      canvas.addEventListener(type, (e) => {
        if (!held.delete(e.pointerId) || type === "pointercancel" || moved > 4 || held.size) return;
        const [x, y] = spot(e);
        const scale = TILE * 2 ** this.at.zoom;
        const [lon, lat] = toEarth(this.at.x + (x - this.size.wide / 2) / scale, this.at.y + (y - this.size.tall / 2) / scale);
        this.pick({ lon, lat, heading: 0 });
      });
    canvas.addEventListener("dblclick", (e) => this.zoomBy(1.5, ...spot(e)));
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const lines = e.deltaMode ? e.deltaY * 32 : e.deltaY;
        this.flight = undefined;
        this.at = this.around(this.at, this.at.zoom - clamp(lines, -240, 240) * 0.0032, ...spot(e));
        this.draw();
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (e) => {
      const step = 90;
      const move: Record<string, () => void> = {
        ArrowLeft: () => this.shift(step, 0),
        ArrowRight: () => this.shift(-step, 0),
        ArrowUp: () => this.shift(0, step),
        ArrowDown: () => this.shift(0, -step),
        "+": () => this.zoomBy(1),
        "=": () => this.zoomBy(1),
        "-": () => this.zoomBy(-1),
        // Picks what lies in the middle.
        Enter: () => {
          const [lon, lat] = toEarth(this.at.x, this.at.y);
          this.pick({ lon, lat, heading: 0 });
          this.part("spot-go").focus();
        },
      };
      if (!move[e.key] || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      move[e.key]();
    });
  }

  // ---- Drawing
  private resize(): void {
    const { clientWidth: wide, clientHeight: tall } = this.chart;
    if (!wide || !tall) return;
    this.size = { wide, tall };
    const { x, y } = this.chart.getBoundingClientRect();
    this.buttons = [...this.chart.querySelectorAll("button:is(#chart-tools *, #map-close)")].map((button) => {
      const box = button.getBoundingClientRect();
      return new DOMRect(box.x - x, box.y - y, box.width, box.height);
    });
    const fine = Math.min(2, devicePixelRatio);
    this.canvas.width = Math.round(wide * fine);
    this.canvas.height = Math.round(tall * fine);
    this.draw();
  }

  /** Draws once with the next frame, however often this is called. */
  private draw(): void {
    if (this.asked || !this.isOpen) return;
    this.asked = true;
    requestAnimationFrame(() => {
      this.asked = false;
      if (this.isOpen) this.paint();
    });
  }

  private paint(): void {
    const { flight } = this;
    if (flight) {
      const t = clamp((performance.now() - flight.start) / flight.time, 0, 1);
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      const { from, to, hop } = flight;
      const zoom = from.zoom + (to.zoom - from.zoom) * ease - hop * Math.sin(Math.PI * ease);
      // Zooming around a spot, that spot rests on the screen.
      const [a, b, c] = [from.zoom, to.zoom, zoom].map((z) => 2 ** -z);
      const way = hop || Math.abs(a - b) < a * 1e-4 ? ease : (a - c) / (a - b);
      this.at = { x: from.x + (to.x - from.x) * way, y: from.y + (to.y - from.y) * way, zoom };
      if (t < 1) this.draw();
      else this.flight = undefined;
    }
    this.paintTiles(!!flight && this.flight === flight);
    this.paintLine();
    this.placePins();
  }

  private paintTiles(onTheWay: boolean): void {
    const { ctx, canvas, size } = this;
    const { x, y, zoom } = this.at;
    const fine = canvas.width / size.wide;
    const level = clamp(Math.round(zoom + (fine > 1.4 ? 0.8 : 0.15)), LEVELS[0], LEVELS[1]);
    const count = 2 ** level;
    /** Width of one picture on the screen, in its own pixels. */
    const each = TILE * 2 ** (zoom - level) * fine;
    ctx.fillStyle = "#dfe6ea";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const [left, top] = [x * count - canvas.width / 2 / each, y * count - canvas.height / 2 / each];
    const across = (i: number) => Math.round((i - left) * each);
    const down = (j: number) => Math.round((j - top) * each);
    for (let j = Math.floor(top); down(j) < canvas.height; j++)
      for (let i = Math.floor(left); across(i) < canvas.width; i++) {
        const [px, py, w, h] = [across(i), down(j), across(i + 1) - across(i), down(j + 1) - down(j)];
        // What is there of the levels above fills in until the right picture has come.
        for (let up = 0; up < 6 && level - up >= LEVELS[0]; up++) {
          const part = 2 ** up;
          const picture = this.tile(level - up, Math.floor(i / part), Math.floor(j / part), !up && !onTheWay);
          if (!picture) continue;
          const cut = TILE / part;
          ctx.drawImage(picture, (i % part) * cut, (j % part) * cut, cut, cut, px, py, w, h);
          break;
        }
      }
  }

  /** The line that all stops are on, in the colour of each part of the country. */
  private paintLine(): void {
    const { ctx, canvas, size, pins, at } = this;
    const fine = canvas.width / size.wide;
    const scale = TILE * 2 ** at.zoom * fine;
    ctx.globalAlpha = clamp(FADES + 1 - at.zoom, 0, 1);
    if (!ctx.globalAlpha) return void (ctx.globalAlpha = 1);
    const on = (spot: [number, number]): [number, number] => [(spot[0] - at.x) * scale + canvas.width / 2, (spot[1] - at.y) * scale + canvas.height / 2];
    ctx.lineCap = "round";
    for (const wide of [10, 6])
      for (let i = 1; i < pins.length; i++) {
        ctx.beginPath();
        ctx.moveTo(...on(pins[i - 1].at));
        ctx.lineTo(...on(pins[i].at));
        ctx.lineWidth = wide * fine;
        ctx.strokeStyle = wide > 6 ? "#fff" : LINE[i - 1].region.color;
        ctx.stroke();
      }
    ctx.globalAlpha = 1;
  }

  private tile(z: number, x: number, y: number, ask: boolean): HTMLImageElement | undefined {
    const key = `${z}/${x}/${y}`;
    let picture = this.tiles.get(key);
    if (!picture) {
      if (!ask) return;
      picture = new Image();
      picture.onload = () => this.draw();
      picture.src = `https://cyberjapandata.gsi.go.jp/xyz/pale/${key}.png`;
      this.tiles.set(key, picture);
      // Those that were not needed for the longest time go first.
      for (const [old] of this.tiles) {
        if (this.tiles.size <= KEPT) break;
        this.tiles.delete(old);
      }
    } else if (ask) {
      this.tiles.delete(key);
      this.tiles.set(key, picture);
    }
    return picture.complete && picture.naturalWidth ? picture : undefined;
  }

  /** Puts the names of the places where they belong. Those that would lie over another, or that the map cuts off, become dots. */
  private placePins(): void {
    const { size, at } = this;
    const scale = TILE * 2 ** at.zoom;
    const onScreen = ([x, y]: [number, number]): [number, number] => [(x - at.x) * scale + size.wide / 2, (y - at.y) * scale + size.tall / 2];
    const move = (el: HTMLElement, spot: [number, number]) => {
      const [x, y] = onScreen(spot);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    };
    const taken: [number, number, number][] = [];
    const order = this.pins.filter(({ el }) => !el.hidden).sort((a, b) => Number(b.el.classList.contains("picked")) - Number(a.el.classList.contains("picked")));
    const numbers = order.map(({ at: spot }) => onScreen(spot));
    for (const [i, { el, wide }] of order.entries()) {
      const [x, y] = numbers[i];
      const seen = x > -20 && y > -20 && x < size.wide + 20 && y < size.tall + 20;
      el.style.visibility = seen ? "" : "hidden";
      if (!seen) continue;
      const top = y - 22;
      let left = x - 22;
      // Where the map ends, or below a button, the name goes to the other side of the number, unless others are there.
      const other = x + 22 - wide;
      const fits = (from: number) => from > 0 && from + wide < size.wide && !this.buttons.some((b) => from < b.right && b.left < from + wide && y - 14 < b.bottom && b.top < y + 14);
      let turned = !fits(left) && fits(other) && !numbers.some(([a, b]) => a + 14 > other && a < x - 14 && Math.abs(b - y) < 26);
      if (turned) left = other;
      const clash = left + wide > size.wide || taken.some(([a, b, w]) => left < a + w && a < left + wide && Math.abs(b - top) < 28);
      if (clash) [left, turned] = [x - 22, false];
      el.classList.toggle("dot", clash);
      el.classList.toggle("turned", turned);
      taken.push([left, top, clash ? 30 : wide]);
      el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    }
    if (this.player) {
      move(this.you, [this.player.x, this.player.y]);
      this.you.style.setProperty("--turn", `${this.player.heading}deg`);
    }
    if (this.picked && !this.picked.place) move(this.flag, toMap(this.picked.lon, this.picked.lat));
  }
}
