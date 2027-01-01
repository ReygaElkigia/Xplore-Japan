import { type Bag, yenText } from "./bag";
import { card } from "./cards";
import type { Food } from "./items";

const part = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** What a machine or a shop has to sell. */
export interface Offer {
  name: string;
  ja: string;
  goods: Food[];
  machine?: boolean;
}

/** The window in which one buys something. */
export class ShopMenu {
  onBuy: (item: Food, machine: boolean) => void = () => {};
  onClose: () => void = () => {};
  private readonly dialog = part<HTMLDialogElement>("shop");

  constructor(private readonly bag: Bag) {
    this.dialog.addEventListener("close", () => this.onClose());
  }

  open({ name, ja, goods, machine = false }: Offer): void {
    const { bag, dialog } = this;
    part("shop-name").textContent = name;
    part("shop-ja").textContent = ja;
    part("shop-purse").textContent = yenText(bag.yen);
    const poor = goods.some(({ yen }) => yen > bag.yen);
    part("shop-note").hidden = !poor;
    part("goods").replaceChildren(
      ...goods.map((item) =>
        card({
          item,
          note: item.ja,
          yen: item.yen,
          warm: machine ? !!item.hot : undefined,
          refused: item.yen > bag.yen ? "Too much for your purse" : undefined,
          onPick: () => {
            if (!bag.buy(item)) return;
            dialog.close();
            this.onBuy(item, machine);
          },
        }),
      ),
    );
    dialog.showModal();
    part("goods").querySelector("button")?.focus({ preventScroll: true });
  }
}
