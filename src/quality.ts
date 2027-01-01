import type { CesiumWidget } from "cesium";
import type { Atmosphere } from "./atmosphere";
import type { Screen } from "./screen";
import type { Options, SettingsMenu } from "./settings";

type Level = Pick<Options, "scale" | "samples" | "shadows" | "corners" | "mirrors">;

/** From best to fastest. Resolution goes down first, because that shows the least. */
const LEVELS: Level[] = [
  { scale: 1, samples: 4, shadows: "sharp", corners: 16, mirrors: 20 },
  { scale: 1, samples: 2, shadows: "soft", corners: 10, mirrors: 12 },
  { scale: 0.85, samples: 2, shadows: "soft", corners: 10, mirrors: 12 },
  { scale: 0.75, samples: 2, shadows: "soft", corners: 10, mirrors: 12 },
  { scale: 0.75, samples: 1, shadows: "soft", corners: 10, mirrors: 10 },
  { scale: 0.65, samples: 1, shadows: "soft", corners: 8, mirrors: 10 },
  { scale: 0.6, samples: 1, shadows: "simple", corners: 8, mirrors: 8 },
  { scale: 0.6, samples: 1, shadows: "simple", corners: 0, mirrors: 0 },
  { scale: 0.5, samples: 1, shadows: "off", corners: 0, mirrors: 0 },
];
const FIRST = { ultra: 0, high: 1, medium: 3, low: 7 };

/** Applies the graphics settings. On "Auto" it also adjusts them to how fast frames come. */
export class Quality {
  private average = 1 / 40;
  private since = 0;
  private level: number;
  /** Phones have far more pixels than anyone can see while walking. */
  private readonly full = Math.min(1, 1.5 / devicePixelRatio);
  /** The best level that turned out too slow here, and seconds until it may be tried again. That takes longer each time. */
  private tooSlow = -1;
  private retry = 0;
  private patience = 60;
  /** How many frames in a row took very long. */
  private stalls = 0;
  /** What the screen can show in a second, as far as that is known, and the last gaps between frames in milliseconds. */
  private rate = 60;
  private gaps: number[] = [];
  private last = 0;
  private arrived = false;
  private resting = false;
  private frames = 0;
  private counted = performance.now();
  private readonly counter = document.getElementById("fps")!;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly screen: Screen,
    private readonly atmosphere: Atmosphere,
    private readonly menu: SettingsMenu,
  ) {
    this.level = FIRST[menu.device.tier];
  }

  /** Frames per second to aim for: worse than `low` is too slow, better than `high` leaves room. */
  private get aim(): { low: number; high: number } {
    const { fps } = this.menu.value;
    if (fps === 30) return { low: 25, high: 28.5 };
    const usual = fps === "auto" ? { low: 36, high: 54 } : { low: 48, high: 57 };
    if (fps === 60 || this.rate < 70) return usual;
    // The screen can show more than sixty, so for "Max" the picture only gets sharper than "Medium" if about sixty are left then.
    if (fps === "max") return this.level > FIRST.medium ? usual : { low: this.level < FIRST.medium ? 57 : usual.low, high: Math.min(76, this.rate * 0.94) };
    // Otherwise only full resolution has to leave about fifty.
    return { low: this.level < FIRST.medium - 1 ? 50 : usual.low, high: this.level < FIRST.medium ? 66 : usual.high };
  }

  update(dt: number): void {
    // A hidden or stalled tab says nothing about the graphics chip, unless every frame is that slow.
    this.stalls = dt < 0.1 ? 0 : this.stalls + 1;
    if (dt > 0.6 || (this.stalls && this.stalls < 8)) return;
    this.average += (dt - this.average) * 0.04;
    this.since += dt;
    this.retry -= dt;
    if (this.retry < 0) this.tooSlow = -1;
    if (this.menu.value.graphics !== "auto" || this.since < 1.5) return;
    const { low, high } = this.aim;
    if (this.average > 1 / low && this.level < LEVELS.length - 1) {
      this.tooSlow = this.level;
      this.retry = this.patience *= 1.7;
      this.set(this.level + 1);
      // Fewer pixels do not help a slow processor. So one also sees less far then, and meets fewer people.
      if (this.level === FIRST.low) this.menu.spare();
    } else if (this.average < 1 / high && this.level > this.tooSlow + 1) this.set(this.level - 1);
  }

  /** Called for every frame that is drawn. */
  count(): void {
    this.frames++;
    this.timeScreen(Number(document.timeline.currentTime));
    const now = performance.now();
    if (now - this.counted < 500) return;
    if (!this.counter.hidden) this.counter.textContent = `${Math.round((this.frames * 1000) / (now - this.counted))} FPS`;
    this.frames = 0;
    this.counted = now;
  }

  /** A frame is only made when the screen asks for one. So where some follow each other quickly, it can show at least that many. */
  private timeScreen(now: number): void {
    this.gaps.push(now - this.last);
    this.last = now;
    if (this.gaps.length < 90) return;
    this.rate = Math.max(this.rate, 1000 / this.gaps.sort((a, b) => a - b)[15]);
    this.gaps = [];
  }

  /** Behind a menu, fewer frames will do. */
  set calm(on: boolean) {
    this.resting = on;
    const { fps } = this.menu.value;
    this.widget.targetFrameRate = on ? 30 : fps === 30 || fps === 60 ? fps : (undefined as unknown as number);
    // A frame that comes late on purpose says nothing about the graphics chip.
    this.since = Math.min(this.since, 0);
  }

  /** For the start in a new place. */
  reset(): void {
    this.arrived = true;
    this.average = 1 / 40;
    this.set(this.level);
    // The first moments are always slow, and say little about the rest.
    this.since = -2;
  }

  /** After a change in the settings. */
  apply(): void {
    this.calm = this.resting;
    this.tooSlow = -1;
    if (this.arrived) this.reset();
  }

  private set(level: number): void {
    this.level = level;
    const auto = this.menu.value.graphics === "auto";
    const { scale, samples, shadows, corners, mirrors } = auto ? LEVELS[level] : this.menu.options;
    this.screen.set(this.full, scale);
    if (this.widget.scene.msaaSamples !== samples) this.widget.scene.msaaSamples = samples;
    this.atmosphere.shadows = shadows;
    this.atmosphere.corners = corners;
    this.atmosphere.mirrors = mirrors;
    this.since = 0;
    this.menu.report(auto ? `Now: ${Math.round(scale * 100)}% resolution, shadows ${shadows === "off" ? "off" : "on"}.` : "");
  }
}
