import type { Food, Item } from "./items";
import { yenText } from "./bag";
import { portrait } from "./portraits";

interface Card {
  item: Item | Food;
  /** A line below the name. */
  note?: string;
  /** How much of it is left, which shows in the picture. */
  left?: number;
  /** The key that takes it out. */
  key?: string;
  /** How many there are, if that is more than one. */
  many?: number;
  /** It is in the hand. */
  held?: boolean;
  /** What it costs, and for a drinks machine whether it comes out warm. */
  yen?: number;
  warm?: boolean;
  /** Why one cannot have it. */
  refused?: string;
  onPick: () => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>) => Object.assign(document.createElement(tag), props);

/** A button with a picture of something: from the bag, or on sale. */
export function card({ item, note, left = 1, key, many = 1, held, yen, warm, refused, onPick }: Card): HTMLButtonElement {
  const button = el("button", { type: "button", className: "card", title: item.about });
  const picture = portrait(item, left);
  picture.setAttribute("aria-hidden", "true");
  button.append(picture, el("strong", { textContent: item.name }));
  const line = refused ?? (held ? "In your hand" : note);
  if (line) button.append(el("small", { textContent: line }));
  if (yen) {
    const price = el("span", { className: "price" });
    // As it is written on the machines: cold, or warm.
    if (warm !== undefined) price.append(el("small", { className: warm ? "warm" : "", textContent: warm ? "あったか〜い Hot" : "つめた〜い Cold" }));
    price.append(yenText(yen));
    button.append(price);
  }
  if (held !== undefined) button.setAttribute("aria-pressed", String(held));
  if (refused) button.setAttribute("aria-disabled", "true");
  if (key) {
    const cap = el("kbd", { textContent: key });
    cap.setAttribute("aria-hidden", "true");
    button.setAttribute("aria-keyshortcuts", key);
    button.append(cap);
  }
  if (many > 1) button.append(el("b", { className: "many", textContent: `×${many}` }));
  button.onclick = () => refused || onPick();
  return button;
}
