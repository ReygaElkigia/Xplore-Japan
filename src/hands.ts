import { album } from "./album";
import { Bag, yenText } from "./bag";
import { BagMenu } from "./bag-menu";
import { Fortunes, SLIP } from "./fortunes";
import { answerOf } from "./greetings";
import { Use } from "./handles";
import { icon, setIcon } from "./icons";
import { drinksFor, type Food, isFood, type Item, itemOf, shopOf, TOOLS } from "./items";
import { metresPerDegree } from "./map-data";
import type { Usable } from "./nearby";
import { type Mark, Phone } from "./phone";
import { type Place, PLACES } from "./places";
import type { Take } from "./recordings";
import { hypot } from "./shapes";
import { shared } from "./shared";
import { ShopMenu } from "./shop-menu";
import type { Stage } from "./stage";
import { Viewfinder } from "./viewfinder";

const part = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Milliseconds that one has to look at somebody before one can greet them. */
const PATIENCE = 550;
/** Metres from which on the compass shows the way to the stamp of a place. */
const STAMP_SEEN = 500;
/** The pictogram for each thing on the street that one can use. */
const SIGNS: Record<number, string> = { [Use.drinks]: "drinks", [Use.bin]: "bin", [Use.bench]: "bench", [Use.shop]: "shop", [Use.stamp]: "stamp", [Use.fortune]: "fortune" };

/** What the hands need from the walk around them. */
interface Walk {
  /** Stops it for a window, and goes on after that. */
  hold: () => void;
  goOn: () => void;
  hint: (text: string) => void;
  travel: (to: Place) => void;
  /** Such as "Ginza, Tokyo". */
  where: () => string;
}

/** What the player does with their hands: the bag, what they hold, and what they use on the street. */
export class Hands {
  private readonly bag = new Bag();
  private readonly bagMenu = new BagMenu(this.bag);
  private readonly shop = new ShopMenu(this.bag);
  private readonly fortunes = new Fortunes(this.bag);
  private readonly finder: Viewfinder;
  private readonly phone: Phone;
  /** The camera is no thing in the hand: one looks through it. */
  private item?: Item | Food;
  /** What the F key does now. */
  private offer?: () => void;
  /** Who the player looks at, and since when. */
  private who = -1;
  private since = 0;
  private heard = 0;

  constructor(
    private readonly stage: Stage,
    private readonly walk: Walk,
  ) {
    const { bagMenu, shop } = this;
    this.finder = new Viewfinder(stage);
    this.phone = new Phone(stage.scene);
    bagMenu.held = () => this.item?.id;
    bagMenu.onTake = (item) => this.take(item);
    bagMenu.onTravel = walk.travel;
    bagMenu.onClose = shop.onClose = this.fortunes.onClose = walk.goOn;
    shop.onBuy = (item, machine) => {
      stage.sound.play("coins", { loud: 0.3 });
      if (machine) stage.sound.play("machine", { loud: 0.5, after: 0.75 });
      else {
        this.says("thanks", 0.6);
        this.says("again", 2.7);
      }
      this.take(item, true);
    };
    this.fortunes.onDraw = () => {
      stage.sound.play("shaken", { loud: 0.4 });
      stage.sound.play("paper", { loud: 0.35, after: 1.3 });
    };
    stage.holding.onEnjoy = (item) => this.enjoyed(item);
    stage.input.onUse = () => this.use();
    stage.input.onPinch = (times) => this.finder.closer(times);
    stage.canvas.addEventListener("wheel", ({ deltaY }) => this.finder.closer(1.18 ** -Math.sign(deltaY)), { passive: true });
    part("hand-use").onclick = () => this.use();
    part("hand-away").onclick = () => this.take();
    part("prompt").onclick = () => this.act();
    part("slots").append(
      ...TOOLS.map((tool, i) => {
        const button = Object.assign(document.createElement("button"), { type: "button", title: tool.name, ariaLabel: tool.name, onclick: () => this.take(tool) });
        const key = Object.assign(document.createElement("b"), { textContent: String(i + 1), ariaHidden: "true" });
        button.append(icon(tool.id), key);
        return button;
      }),
    );
    this.show();
  }

  openBag(): void {
    this.walk.hold();
    this.stage.sound.play("zip", { loud: 0.3 });
    this.bagMenu.open();
  }
  get bagOpen(): boolean { return this.bagMenu.isOpen; }
  closeBag(): void { this.bagMenu.close(); }

  /** How many metres to the east and the north the stamp of this place is, if it is not in the book yet. */
  get goal(): { x: number; y: number } | undefined {
    const { lon, lat } = this.stage.walker;
    const stand = this.stage.nearby.around(lon, lat, STAMP_SEEN).find(({ use, extra }) => use === Use.stamp && !this.bag.stamped(PLACES[extra].id));
    if (!stand) return;
    const [perLon, perLat] = metresPerDegree(lat);
    return { x: (stand.lon - lon) * perLon, y: (stand.lat - lat) * perLat };
  }

  /** Something new for every trip. */
  arrive(): void {
    this.bag.fill();
  }
  /** The walk is over for now. */
  rest(): void {
    clearTimeout(this.heard);
    part("speech").hidden = true;
    this.finder.close();
    if (this.item?.id === "camera") this.take();
  }

  /** What a key does here. Returns whether it does anything. */
  key(code: string): boolean {
    const tool = TOOLS[["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(code)];
    if (tool) this.take(tool);
    else if (code === "KeyX") this.take();
    else if (code === "KeyF") this.act();
    else return false;
    return true;
  }

  /** Takes something out of the bag. The same once more puts it back. */
  private take(item?: Item | Food, anyway = false): void {
    if (item && item.id === this.item?.id && !anyway) item = undefined;
    this.item = item;
    const camera = item?.id === "camera";
    if (camera !== this.finder.isOpen) camera ? this.finder.open() : this.finder.close();
    this.stage.holding.take(camera ? undefined : item, item && isFood(item) ? this.bag.left(item) : 1);
    this.show();
  }

  private use(): void {
    const { item } = this;
    if (!item) return;
    if (item.id === "camera") return void this.shoot();
    this.stage.holding.use();
    this.show();
  }

  private async shoot(): Promise<void> {
    const { walk, stage } = this;
    const [where, clock] = [walk.where(), stage.now];
    stage.sound.play("shutter", { loud: 0.4 });
    const picture = await this.finder.shoot();
    if (!picture) return;
    try {
      await album.add({ taken: Date.now(), where, clock, picture });
      walk.hint("Photo saved in your backpack");
    } catch (err) {
      console.error(err);
      walk.hint("Your browser does not let this page keep photos");
    }
  }

  private enjoyed(item: Food): number {
    const left = this.bag.enjoy(item);
    if (!left) {
      this.item = undefined;
      this.show();
    }
    return left;
  }

  /** The line about what is in the hand. */
  private show(): void {
    const { item } = this;
    [...part("slots").children].forEach((slot, i) => (slot.ariaPressed = String(TOOLS[i].id === item?.id)));
    part("hand").hidden = !item;
    if (!item) return;
    part("hand-name").textContent = item.name;
    const does = item.id === "camera" ? "Take a photo" : this.stage.holding.does;
    part("hand-use").firstElementChild!.textContent = does;
  }

  // ---- What stands on the street
  /** Whether that is of any use now. */
  private can({ use, extra }: Usable): boolean {
    if (use === Use.bin) return this.bag.empties > 0;
    // Late at night, some shops are closed.
    if (use === Use.shop) return extra % 1 <= shared.shops;
    return true;
  }
  private wordsFor({ use, extra }: Usable): string {
    const { empties } = this.bag;
    if (use === Use.drinks) return "Buy a drink";
    if (use === Use.bin) return empties > 1 ? `Recycle ${empties} bottles and cans` : "Recycle your empty one";
    if (use === Use.bench) return "Sit down";
    if (use === Use.stamp) return this.bag.stamped(PLACES[extra].id) ? "See your stamp book" : "Stamp your book";
    if (use === Use.fortune) return `Draw a fortune, ${yenText(SLIP)}`;
    return `Shop at the ${shopOf(Math.floor(extra))!.name.toLowerCase()}`;
  }
  private act(): void {
    this.offer?.();
    this.look();
  }
  private useThing(near: Usable): void {
    const { stage, walk, bag } = this;
    if (near.use === Use.bench) stage.walker.sit(near);
    else if (near.use === Use.bin) {
      stage.sound.play("clank", { loud: 0.4 });
      walk.hint(bag.recycle() ? "Thank you for recycling" : "");
    } else if (near.use === Use.stamp) {
      const place = PLACES[near.extra];
      const pressed = !bag.stamped(place.id);
      if (pressed) {
        bag.stamp(place.id);
        // The book has to be open first.
        stage.sound.play("stamp", { loud: 0.6, after: 0.55 });
      }
      walk.hold();
      this.bagMenu.open("stamps", { place, pressed });
    } else if (near.use === Use.fortune) {
      if (bag.yen < SLIP) return walk.hint(`A slip costs ${yenText(SLIP)}. Your purse is filled up again on your next trip.`);
      walk.hold();
      this.fortunes.open();
    } else {
      walk.hold();
      const shop = shopOf(Math.floor(near.extra));
      if (shop) {
        stage.sound.play(shop.slides ? "door" : "shopBell", { loud: 0.25 });
        this.says("welcome", 0.7);
      }
      this.shop.open(near.use === Use.drinks ? { name: "Drinks machine", ja: "自動販売機", goods: drinksFor(shared.cold), machine: true } : { ...shop!, goods: shop!.sells.map((id) => itemOf(id) as Food) });
    }
  }
  /** Whoever works in the shop speaks to the player. */
  private says(words: Take, after: number): void {
    this.stage.sound.play(words, { loud: 0.9, side: 0.15, part: "crowds", after });
  }
  private greet(who: number): void {
    const { life, sound } = this.stage;
    const person = life.greet(who);
    const { voice, saying: [text, sounds, means] } = answerOf(person);
    const speech = part("speech");
    const [own, other] = speech.children as unknown as HTMLElement[];
    own.textContent = text;
    own.lang = sounds ? "ja" : "en";
    other.textContent = sounds ? `${sounds}. ${means}` : "";
    clearTimeout(this.heard);
    // It takes them a moment to turn round.
    const turns = 0.42;
    sound.play(voice, { loud: 0.7, near: life.wayTo(who), half: 5, part: "crowds", rate: person.high, who, after: turns });
    this.heard = window.setTimeout(() => {
      speech.hidden = false;
      this.heard = window.setTimeout(() => (speech.hidden = true), 3_600);
    }, turns * 1000);
  }
  /** Finds what is near, and says what one can do with it. */
  private look(): void {
    const { stage: { walker, nearby, life } } = this;
    const near = walker.sits ? undefined : nearby.find(walker, (one) => this.can(one));
    // Whoever only passes by is no reason to say something.
    const { vx, vy } = walker.going;
    const who = near || hypot(vx, vy) > 0.8 ? -1 : life.facing(walker);
    if (who !== this.who) [this.who, this.since] = [who, performance.now()];
    const greets = who >= 0 && performance.now() - this.since > PATIENCE;
    let [words, sign] = ["", "hello"];
    this.offer = undefined;
    // Through the camera, one only takes photos.
    if (this.finder.isOpen) words = "";
    else if (near) [words, sign, this.offer] = [this.wordsFor(near), SIGNS[near.use], () => this.useThing(near)];
    else if (greets) [words, this.offer] = ["Say hello", () => this.greet(who)];
    else if (walker.sits) [words, sign, this.offer] = ["Stand up", "up", () => walker.standUp()];
    const prompt = part("prompt");
    prompt.hidden = !words;
    if (!words || prompt.lastElementChild!.textContent === words) return;
    prompt.lastElementChild!.textContent = words;
    setIcon(prompt.querySelector("svg")!, sign);
  }

  /** About ten times a second. */
  update(): void {
    const { stage: { walker, now, nearby }, item } = this;
    this.look();
    if (item?.id !== "phone") return;
    const kinds: Partial<Record<number, Mark["kind"]>> = { [Use.drinks]: "drinks", [Use.shop]: "shop", [Use.stamp]: "stamp" };
    // In a city centre there are so many shops that they would hide the streets.
    const close = new Set(nearby.around(walker.lon, walker.lat, 45));
    const marks = nearby.around(walker.lon, walker.lat, 160).flatMap((one): Mark[] => {
      const kind = kinds[one.use];
      return kind && this.can(one) && (kind !== "shop" || close.has(one)) ? [{ kind, lon: one.lon, lat: one.lat }] : [];
    });
    this.phone.show(walker, now, marks);
  }
}
