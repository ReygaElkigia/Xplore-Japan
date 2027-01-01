import { album, type Photo } from "./album";
import { type Bag, yenText } from "./bag";
import { card } from "./cards";
import { type Food, type Item, TOOLS } from "./items";
import { LINE, numberOf } from "./line";
import type { Place } from "./places";
import { putAway } from "./portraits";
import { stampOf } from "./stamps";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...inside: (Node | string)[]) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...inside);
  return made;
};
const part = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Such as 31 December 2026. */
const dayText = (day: string | number) => new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", ...(typeof day === "string" && { timeZone: "UTC" }) });

export type Pocket = "things" | "stamps" | "photos";

/** The backpack: things to take out, the stamp book, and the photos. */
export class BagMenu {
  /** The player picked something to take out, or what is in their hand already. */
  onTake: (item: Item | Food) => void = () => {};
  onTravel: (to: Place) => void = () => {};
  onClose: () => void = () => {};
  /** What is in the hand now. */
  held: () => string | undefined = () => undefined;

  private readonly dialog = part<HTMLDialogElement>("bag");
  private readonly form = this.dialog.querySelector("form")!;
  /** The stamps in the book, by place and day. Each takes a moment to make. */
  private readonly stamps = new Map<string, Promise<HTMLCanvasElement>>();
  /** Pictures that the browser keeps for as long as the album is open. */
  private urls: string[] = [];
  private page = 0;

  constructor(private readonly bag: Bag) {
    const { dialog, form } = this;
    form.addEventListener("change", () => this.show());
    dialog.addEventListener("close", () => {
      this.forget();
      putAway();
      this.onClose();
    });
    part("photo-back").onclick = () => this.showPhotos();
  }

  get isOpen(): boolean { return this.dialog.open; }
  close(): void { this.dialog.close(); }

  /** The stamp book opens on a place, whose stamp may just have been pressed into it. */
  open(pocket: Pocket = "things", at?: { place: Place; pressed: boolean }): void {
    if (this.isOpen) return;
    (this.form.elements.namedItem("pocket") as RadioNodeList).value = pocket;
    this.show();
    this.dialog.showModal();
    if (at) this.turnTo(at.place, at.pressed);
    // The first thing in it, so that arrow keys and Enter work at once.
    if (pocket === "things") part("tools").querySelector("button")?.focus({ preventScroll: true });
  }

  private show(): void {
    const pocket = (this.form.elements.namedItem("pocket") as RadioNodeList).value as Pocket;
    for (const name of ["things", "stamps", "photos"]) part(name).hidden = name !== pocket;
    this.forget();
    if (pocket === "things") this.showThings();
    else if (pocket === "stamps") this.showStamps();
    else this.showPhotos();
  }

  private showThings(): void {
    const { bag } = this;
    part("purse").textContent = yenText(bag.yen);
    const held = this.held();
    const take = (item: Item | Food) => () => {
      this.close();
      this.onTake(item);
    };
    part("tools").replaceChildren(...TOOLS.map((item, i) => card({ item, note: item.ja, key: String(i + 1), held: held === item.id, onPick: take(item) })));
    const { food } = bag;
    part("food").replaceChildren(...food.map(({ item, many, left }) => card({ item, many, left, note: left < 1 ? "Opened" : item.ja, held: held === item.id, onPick: take(item) })));
    part("food").hidden = !food.length;
    part("food-empty").hidden = food.length > 0;
    part("empties").hidden = !bag.empties;
    part("empties").textContent = `${bag.empties} empty ${bag.empties > 1 ? "containers" : "container"} to throw away. The bins are next to the drinks machines.`;
  }

  private turnTo(place: Place, pressed: boolean): void {
    const slot = part("stamp-slots").children[LINE.findIndex((stop) => stop.place === place)] as HTMLButtonElement;
    slot.click();
    slot.scrollIntoView({ block: "center" });
    slot.focus({ preventScroll: true });
    for (const one of [slot, part("stamp-info")]) one.classList.toggle("pressed", pressed);
  }

  private showStamps(): void {
    const { bag } = this;
    const got = LINE.filter(({ place }) => bag.stamped(place.id)).length;
    part("stamps-note").textContent = got === LINE.length ? "The book is full. You have been everywhere!" : got ? `${got} of ${LINE.length} stamps` : "Every stop has a stand with its own stamp, close to where you arrive.";
    const info = part("stamp-info");
    info.hidden = true;
    info.classList.remove("pressed");
    const slots = LINE.map((stop) => {
      const { place } = stop;
      const day = bag.stamped(place.id);
      const round = el("span", { className: "round", textContent: numberOf(stop) });
      if (day) {
        const key = place.id + day;
        const stamp = this.stamps.get(key) ?? stampOf(place, day);
        this.stamps.set(key, stamp);
        stamp.then((stamp) => round.replaceChildren(stamp), () => this.stamps.delete(key));
      }
      const button = el("button", { type: "button", className: "slot" }, round, place.name);
      if (day) button.classList.add("full");
      button.onclick = () => {
        for (const slot of slots) slot.setAttribute("aria-pressed", String(slot === button));
        info.hidden = false;
        const large = part("stamp-large");
        large.hidden = !day;
        if (day) void stampOf(place, day).then((stamp) => large.replaceChildren(stamp), console.error);
        part("stamp-text").textContent = `${place.name}, ${place.city}. ${day ? `Stamped on ${dayText(day)}.` : "No stamp yet."}`;
        part("stamp-go").onclick = () => {
          this.close();
          this.onTravel(place);
        };
      };
      return button;
    });
    part("stamp-slots").replaceChildren(...slots);
  }

  private async showPhotos(): Promise<void> {
    const page = ++this.page;
    let photos: Photo[] = [];
    let failed = false;
    try {
      photos = await album.all();
    } catch (err) {
      console.error(err);
      failed = true;
    }
    if (page !== this.page) return;
    this.dropUrls();
    const note = part("photos-note");
    note.hidden = photos.length > 0;
    note.textContent = failed ? "Your browser does not let this page keep photos. That is usual in private windows." : "Photos you take with the camera go in here.";
    part("photo").hidden = true;
    const list = part("photo-list");
    list.hidden = !photos.length;
    list.replaceChildren(
      ...photos.map((photo) => {
        const url = URL.createObjectURL(photo.picture);
        this.urls.push(url);
        const button = el("button", { type: "button", onclick: () => this.showPhoto(photo, url) }, el("img", { src: url, alt: `${photo.where}, ${photo.clock}`, loading: "lazy" }));
        return button;
      }),
    );
  }

  private showPhoto({ id, where, clock, taken }: Photo, url: string): void {
    part("photo-list").hidden = true;
    part("photo").hidden = false;
    Object.assign(part<HTMLImageElement>("photo-large"), { src: url, alt: `Photo of ${where}` });
    part("photo-about").textContent = `${where}. ${clock}. Taken on ${dayText(taken)}.`;
    Object.assign(part<HTMLAnchorElement>("photo-save"), { href: url, download: `xplore-japan-${where.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${id}.jpg` });
    const remove = part<HTMLButtonElement>("photo-delete");
    remove.textContent = "Delete";
    // Once it is gone, nobody can bring it back.
    remove.onclick = () => {
      remove.textContent = "Delete for good?";
      remove.onclick = async () => {
        await album.remove(id).catch(console.error);
        await this.showPhotos();
      };
    };
    part("photo-back").focus();
  }

  private forget(): void {
    this.page++;
    this.dropUrls();
  }
  private dropUrls(): void {
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
  }
}
