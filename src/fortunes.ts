import { type Bag, yenText } from "./bag";

/** What a slip costs, in yen. */
export const SLIP = 100;

/** From the best to the worst: how it is called, how many of a hundred slips say so, and which of the lines below go with it. */
const GRADES = [
  { ja: "大吉", en: "Great blessing", many: 18, luck: 0, verses: ["The clouds open, and the moon shines on every road.", "A boat with full sails finds its harbour by itself."] },
  { ja: "中吉", en: "Middle blessing", many: 14, luck: 0, verses: ["Plum trees flower first where the wind is calm.", "One more hill, and the sea lies before you."] },
  { ja: "小吉", en: "Small blessing", many: 14, luck: 1, verses: ["A small lamp is enough for a narrow lane.", "Rain at noon makes the evening air sweet."] },
  { ja: "吉", en: "Blessing", many: 26, luck: 1, verses: ["The river goes slowly, and still it arrives.", "Who sweeps the path will find it clear."] },
  { ja: "末吉", en: "Blessing to come", many: 12, luck: 2, verses: ["The seed sleeps under the snow. Give it time.", "The bridge is long, so do not run."] },
  { ja: "凶", en: "Bad luck", many: 16, luck: 2, verses: ["Mist covers the pass today. Tomorrow it will lift.", "The net is torn. Mend it before you go out to sea."] },
];

/** What a slip speaks about, with lines for much luck, for some, and for little of it. */
const TOPICS: [ja: string, en: string, lines: [string[], string[], string[]]][] = [
  ["願望", "Wishes", [["They come true, and soon.", "Ask, and somebody will help."], ["Half of them come true.", "They take a little longer."], ["Not this month. Do not give up.", "Wish for less, and it will come."]]],
  ["旅行", "Travel", [["Good in every direction.", "Go far. Good people wait there."], ["Good, if you leave early.", "Short trips go well."], ["Look twice at the timetable.", "Take an umbrella."]]],
  ["健康", "Health", [["You will feel light and strong.", "Any illness soon passes."], ["Sleep well, and all is well.", "Walk a little every day."], ["Rest before you are tired.", "Warm soup will help."]]],
  ["失物", "Lost things", [["You find it in a high place.", "Somebody brings it to you."], ["It is closer than you think.", "It turns up late."], ["It is hard to find. Ask at the station.", "Look below, not above."]]],
  ["学問", "Studies", [["Your work bears fruit.", "Trust what you have learnt."], ["Begin with the hard part.", "Steady work leads to success."], ["Put the phone away.", "Read it once more from the start."]]],
  ["待人", "Somebody you wait for", [["They come with good news.", "They are on their way."], ["They come, but late.", "A letter comes first."], ["They do not come. Go to them.", "Be patient."]]],
];

const part = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const DIGITS = "〇一二三四五六七八九";
/** 23 as 二十三. */
const kanji = (n: number) => {
  const [tens, ones] = [Math.floor(n / 10), n % 10];
  return `${tens > 1 ? DIGITS[tens] : ""}${tens ? "十" : ""}${ones ? DIGITS[ones] : ""}`;
};

/** A slip of paper that tells one's fortune, as they are drawn at temples. */
export class Fortunes {
  onClose: () => void = () => {};
  /** Told when a slip is drawn. */
  onDraw: () => void = () => {};
  private readonly dialog = part<HTMLDialogElement>("fortune");

  constructor(private readonly bag: Bag) {
    this.dialog.addEventListener("close", () => this.onClose());
    part("fortune-again").onclick = () => this.draw();
  }

  /** Pays for a slip and shows it. Gives false when there is not enough money. */
  open(): boolean {
    if (!this.draw()) return false;
    this.dialog.showModal();
    return true;
  }

  private draw(): boolean {
    if (!this.bag.pay(SLIP)) return false;
    let n = Math.random() * 100;
    const { ja, en, luck, verses } = GRADES.find(({ many }) => (n -= many) < 0) ?? GRADES[3];
    const number = 1 + Math.floor(Math.random() * 99);
    part("fortune-number").textContent = `第${kanji(number)}番`;
    part("fortune-ja").textContent = ja;
    part("fortune-en").textContent = en;
    part("fortune-verse").textContent = pick(verses);
    part("fortune-lines").replaceChildren(
      ...TOPICS.map(([sign, topic, lines]) => {
        const row = document.createElement("div");
        const [name, text] = [document.createElement("dt"), document.createElement("dd")];
        const own = Object.assign(document.createElement("span"), { lang: "ja", ariaHidden: "true", textContent: sign });
        name.append(own, topic);
        text.textContent = pick(lines[luck]);
        row.append(name, text);
        return row;
      }),
    );
    // Nobody takes bad luck home.
    part("fortune-leave").textContent = luck === 2 ? "Tie it to the strings" : "Keep it";
    const again = part<HTMLButtonElement>("fortune-again");
    again.textContent = `Draw another, ${yenText(SLIP)}`;
    again.disabled = this.bag.yen < SLIP;
    const slip = part("slip");
    slip.classList.remove("fresh");
    void slip.offsetWidth;
    slip.classList.add("fresh");
    this.onDraw();
    return true;
  }
}
