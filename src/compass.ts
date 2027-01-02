import { hypot } from "./shapes";

const part = (id: string) => document.getElementById(id)!;
/** Pixels for each degree, see #compass in style.css. */
const WIDE = 2;
export const NAMES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
/** Degrees that one sees to each side. */
const SIDE = 74;
export const wrap = (a: number) => a - 360 * Math.round(a / 360);

/** The strip at the top of the screen: which way one looks, and where the stamp of this place is. */
export class Compass {
  private readonly tape = part("compass-tape");
  private readonly goal = part("compass-goal");
  /** The last heading, in degrees, without a leap in the north. */
  private at = 0;

  constructor() {
    // Three times around, so that there is always more to both sides.
    for (let i = -8; i < 16; i++) {
      const el = document.createElement("span");
      el.textContent = NAMES[(i + 8) % 8];
      el.style.left = `${i * 45 * WIDE}px`;
      this.tape.append(el);
    }
  }

  /** About ten times a second. In between, the browser moves it on. */
  show(heading: number, goal?: { x: number; y: number }): void {
    let at = this.at + wrap(heading - this.at);
    const turns = Math.floor(at / 360);
    // Whoever turns all the way round goes on where the strip looks the same.
    if (turns) {
      at -= 360 * turns;
      this.tape.style.transition = "none";
      this.move(this.at - 360 * turns);
      void this.tape.offsetWidth;
      this.tape.style.transition = "";
    }
    this.at = at;
    this.move(at);
    this.goal.hidden = !goal;
    if (!goal) return;
    const aside = wrap((Math.atan2(goal.x, goal.y) * 180) / Math.PI - heading);
    this.goal.style.transform = `translateX(${Math.max(-SIDE, Math.min(SIDE, aside)) * WIDE}px)`;
    this.goal.lastElementChild!.textContent = `${Math.max(1, Math.round(hypot(goal.x, goal.y)))} m`;
  }
  private move(at: number): void {
    this.tape.style.transform = `translateX(${(-at * WIDE).toFixed(1)}px)`;
  }
}
