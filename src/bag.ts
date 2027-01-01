import { type Food, isDrink, isFood, itemOf } from "./items";
import { PLACES } from "./places";

/** Pocket money for a trip, in yen. */
export const POCKET = 3_000;
const KEY = "xplore-bag";

interface Kept {
  yen: number;
  /** How many there are of each food and drink. */
  food: Record<string, number>;
  /** How much is left of the one that is open, from 1 to 0. */
  open: Record<string, number>;
  /** Bottles, cans and cups for the recycling bin. */
  empties: number;
  /** The day on which one got the stamp of a place, such as 2026-12-31. */
  stamps: Record<string, string>;
}

const count = (n: unknown, most: number) => (Number.isFinite(n) ? Math.min(most, Math.max(0, Math.round(n as number))) : 0);

/** What the player carries, in the browser's memory. */
export class Bag {
  private kept: Kept = { yen: POCKET, food: {}, open: {}, empties: 0, stamps: {} };
  /** Told whenever something in it is not what it was. */
  changed: () => void = () => {};

  constructor() {
    try {
      const { yen, food = {}, open = {}, empties, stamps = {} } = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Kept>;
      if (yen === undefined) return;
      // Nothing that this version does not know.
      const known = Object.entries(food).filter(([id, n]) => itemOf(id) && isFood(itemOf(id)) && count(n, 99));
      this.kept = {
        yen: count(yen, 99_999),
        food: Object.fromEntries(known.map(([id, n]) => [id, count(n, 99)])),
        open: Object.fromEntries(known.filter(([id]) => open[id] > 0 && open[id] < 1).map(([id]) => [id, open[id]])),
        empties: count(empties, 99),
        stamps: Object.fromEntries(Object.entries(stamps).filter(([id, day]) => PLACES.some((place) => place.id === id) && typeof day === "string")),
      };
    } catch {
      // Then one starts with an empty bag.
    }
  }

  get yen(): number { return this.kept.yen; }
  get empties(): number { return this.kept.empties; }
  /** Food and drinks, and how much is left of each. */
  get food(): { item: Food; many: number; left: number }[] {
    const { food, open } = this.kept;
    return Object.entries(food).map(([id, many]) => ({ item: itemOf(id) as Food, many, left: open[id] ?? 1 }));
  }
  /** How much is left of the one that is open. */
  left({ id }: Food): number {
    return this.kept.open[id] ?? 1;
  }
  /** When one got the stamp of a place, if one did. */
  stamped(place: string): string | undefined {
    return this.kept.stamps[place];
  }

  /** Every trip begins with some money. */
  fill(): void {
    if (this.kept.yen < POCKET) this.save({ yen: POCKET });
  }
  /** Gives false when there is not enough money. */
  pay(yen: number): boolean {
    if (yen > this.kept.yen) return false;
    this.save({ yen: this.kept.yen - yen });
    return true;
  }
  buy({ id, yen }: Food): boolean {
    if (!this.pay(yen)) return false;
    const { food } = this.kept;
    this.save({ food: { ...food, [id]: (food[id] ?? 0) + 1 } });
    return true;
  }
  /** One more sip or bite. Returns how much is left then. */
  enjoy(item: Food): number {
    const { id, goes } = item;
    const { food, open, empties } = this.kept;
    const left = Math.round((this.left(item) - 1 / goes) * goes) / goes;
    const { [id]: _, ...others } = open;
    if (left > 0) this.save({ open: { ...open, [id]: left } });
    else {
      const { [id]: many, ...rest } = food;
      this.save({ open: others, food: many > 1 ? { ...food, [id]: many - 1 } : rest, empties: empties + (isDrink(item) ? 1 : 0) });
    }
    return left;
  }
  /** Leaves all empty bottles in the bin, and says how many those were. */
  recycle(): number {
    const { empties } = this.kept;
    if (empties) this.save({ empties: 0 });
    return empties;
  }
  /** Stamps the book, with the day as it is in Japan. */
  stamp(place: string): void {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
    this.save({ stamps: { ...this.kept.stamps, [place]: day } });
  }

  private save(change: Partial<Kept>): void {
    this.kept = { ...this.kept, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.kept));
    } catch {
      // Private windows may refuse. The bag then lasts until the page closes.
    }
    this.changed();
  }
}
export const yenText = (yen: number) => `¥${yen.toLocaleString("en")}`;
