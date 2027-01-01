import { further, numberOf, type Stop, stopOf } from "./line";
import type { Place } from "./places";

/**
 * The sign with the name of a station, as on every platform in Japan. The line below the name leads to the stops
 * before and after. Where one can choose, those are buttons.
 */
export class Board {
  private readonly one: <T extends HTMLElement>(name: string) => T;

  constructor(
    private readonly el: HTMLElement,
    private readonly onPick?: (to: Place) => void,
  ) {
    el.append(document.querySelector<HTMLTemplateElement>("#board")!.content.cloneNode(true));
    this.one = (name) => el.querySelector(`.${name}`)!;
  }

  /** Shows a place, or a spot somewhere near one. */
  show(name: string, near: Place, exact = true): void {
    const stop = stopOf(near);
    this.el.style.setProperty("--stop", stop.region.color);
    this.one("badge").hidden = !exact;
    this.one("badge").lastElementChild!.textContent = numberOf(stop);
    this.one("board-ja").textContent = exact ? near.ja : "";
    this.one("board-name").textContent = name;
    this.one("board-city").textContent = exact && near.city !== name ? near.city : "";
    this.beside("before", further(stop, -1));
    this.beside("after", exact ? further(stop, 1) : stop);
  }

  /** The line lights up while the place gets ready: from 0 to 1. */
  set done(share: number) {
    this.el.style.setProperty("--done", String(share));
  }

  private beside(side: "before" | "after", stop: Stop): void {
    const el = this.one<HTMLButtonElement>(side);
    const [number, name] = el.querySelectorAll("b, span");
    number.textContent = numberOf(stop);
    name.textContent = stop.place.name;
    el.style.setProperty("--stop", stop.region.color);
    el.disabled = !this.onPick;
    el.onclick = () => this.onPick?.(stop.place);
  }
}
