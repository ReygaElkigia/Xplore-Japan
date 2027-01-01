import type { Food, Item } from "./items";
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
  /** Why one cannot have it. */
  refused?: string;
  onPick: () => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>) => Object.assign(document.createElement(tag), props);

/** A button with a picture of something: from the bag, or on sale. */
export function card({ item, note, left = 1, key, many = 1, held, refused, onPick }: Card): HTMLButtonElement {
  const button = el("button", { type: "button", className: "card", title: item.about });
  const picture = portrait(item, left);
  picture.setAttribute("aria-hidden", "true");
  button.append(picture, el("strong", { textContent: item.name }), el("small", { textContent: refused ?? (held ? "In your hand" : (note ?? "")) }));
  if (held !== undefined) button.setAttribute("aria-pressed", String(held));
  if (refused) button.setAttribute("aria-disabled", "true");
  if (key) {
    const cap = el("kbd", { textContent: key });
    cap.setAttribute("aria-hidden", "true");
    button.setAttribute("aria-keyshortcuts", key);
    button.append(cap);
  }
  if (many > 1) button.append(el("b", { textContent: `×${many}` }));
  button.onclick = () => refused || onPick();
  return button;
}
