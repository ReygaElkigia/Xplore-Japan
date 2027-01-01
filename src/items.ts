import type { FoodShape } from "./held-shapes";

/** Something that fits into the bag. */
export interface Item {
  id: string;
  name: string;
  ja: string;
  about: string;
}
/** What shops and machines sell. */
export interface Food extends Item {
  yen: number;
  shape: FoodShape;
  /** What is in it, or its skin; and its lid or its filling. */
  colors: [string, string];
  /** In how many goes it is gone. */
  goes: number;
  /** Sold warm, so it steams. */
  hot?: boolean;
}

/** What one always has. The first key takes the first one out, and so on. */
export const TOOLS = [
  { id: "umbrella", name: "Umbrella", ja: "傘", about: "Clear plastic, like half of all umbrellas here." },
  { id: "camera", name: "Camera", ja: "カメラ", about: "Your photos go into the album." },
  { id: "torch", name: "Torch", ja: "懐中電灯", about: "Lights up dark lanes at night." },
  { id: "phone", name: "Phone", ja: "スマホ", about: "Shows the streets around you as you walk." },
] as const satisfies Item[];

export const FOODS: Food[] = [
  { id: "green-tea", name: "Green tea", ja: "緑茶", about: "Without sugar, the most common drink here.", yen: 160, shape: "bottle", colors: ["#a8a83c", "#f2f4ee"], goes: 5 },
  { id: "barley-tea", name: "Barley tea", ja: "麦茶", about: "What families drink all summer.", yen: 150, shape: "bottle", colors: ["#9a5a1e", "#f2f4ee"], goes: 5 },
  { id: "water", name: "Spring water", ja: "天然水", about: "From the mountains.", yen: 120, shape: "bottle", colors: ["#dcecf4", "#4a90d0"], goes: 5 },
  { id: "milk-tea", name: "Milk tea", ja: "ミルクティー", about: "Black tea, sweet and mild.", yen: 170, shape: "bottle", colors: ["#c9986c", "#f4ead8"], goes: 5 },
  { id: "mandarin", name: "Mandarin juice", ja: "みかんジュース", about: "Pressed from winter mandarins.", yen: 170, shape: "bottle", colors: ["#f08c1a", "#f6a020"], goes: 5 },
  { id: "hot-lemon", name: "Hot lemon", ja: "ホットレモン", about: "With honey, for cold hands.", yen: 160, shape: "bottle", colors: ["#eed45a", "#f0902a"], goes: 5, hot: true },
  { id: "melon-soda", name: "Melon soda", ja: "メロンソーダ", about: "Bright green, and very sweet.", yen: 140, shape: "can", colors: ["#2fae5a", "#c8ccd0"], goes: 4 },
  { id: "cola", name: "Cola", ja: "コーラ", about: "Cold and full of bubbles.", yen: 150, shape: "can", colors: ["#b81c24", "#c8ccd0"], goes: 4 },
  { id: "coffee", name: "Canned coffee", ja: "缶コーヒー", about: "What office workers run on.", yen: 140, shape: "can", colors: ["#3a2418", "#d0b070"], goes: 4, hot: true },
  { id: "corn-soup", name: "Corn soup", ja: "コーンスープ", about: "Soup from a can, warm in the hand.", yen: 150, shape: "can", colors: ["#f0c030", "#d0b070"], goes: 4, hot: true },
  { id: "bean-soup", name: "Sweet bean soup", ja: "おしるこ", about: "Red beans, for cold days.", yen: 140, shape: "can", colors: ["#7a2030", "#d0b070"], goes: 4, hot: true },
  { id: "latte", name: "Caffè latte", ja: "カフェラテ", about: "To go, in a paper cup.", yen: 420, shape: "cup", colors: ["#8a5a38", "#ffffff"], goes: 5, hot: true },
  { id: "matcha-latte", name: "Matcha latte", ja: "抹茶ラテ", about: "Powdered green tea with milk.", yen: 480, shape: "cup", colors: ["#6f8f3c", "#ffffff"], goes: 5, hot: true },
  { id: "rice-ball", name: "Rice ball", ja: "おにぎり", about: "With salmon, wrapped in seaweed.", yen: 160, shape: "riceball", colors: ["#f0f0ea", "#1c2a1e"], goes: 4 },
  { id: "egg-sandwich", name: "Egg sandwich", ja: "たまごサンド", about: "Soft white bread, creamy egg.", yen: 280, shape: "sandwich", colors: ["#f6f2e6", "#f6ce58"], goes: 4 },
  { id: "steamed-bun", name: "Steamed bun", ja: "肉まん", about: "Filled with pork, straight from the steamer.", yen: 190, shape: "bun", colors: ["#f2ece0", "#a86a44"], goes: 4, hot: true },
  { id: "melon-bread", name: "Melon bread", ja: "メロンパン", about: "Named after its crust. There is no melon in it.", yen: 190, shape: "bun", colors: ["#e6c878", "#f6eed8"], goes: 4 },
  { id: "bean-bun", name: "Red bean bun", ja: "あんパン", about: "Sweet beans in soft bread.", yen: 180, shape: "bun", colors: ["#b4702c", "#4a201c"], goes: 4 },
  { id: "takoyaki", name: "Takoyaki", ja: "たこ焼き", about: "Six balls of batter with octopus. Very hot inside.", yen: 550, shape: "boat", colors: ["#c4803e", "#4a2212"], goes: 6, hot: true },
  { id: "taiyaki", name: "Taiyaki", ja: "たい焼き", about: "A fish made of waffle, full of sweet beans.", yen: 220, shape: "fish", colors: ["#ce8e48", "#3e1a18"], goes: 4, hot: true },
  { id: "dango", name: "Dango", ja: "三色団子", about: "Three rice dumplings in the colours of spring.", yen: 200, shape: "skewer", colors: ["#f29eac", "#84a854"], goes: 3 },
  { id: "soft-cream", name: "Soft ice cream", ja: "ソフトクリーム", about: "Vanilla from Hokkaido.", yen: 400, shape: "cone", colors: ["#f8f0dc", "#d69e58"], goes: 5 },
  { id: "matcha-cream", name: "Matcha ice cream", ja: "抹茶ソフト", about: "A little bitter, and very green.", yen: 450, shape: "cone", colors: ["#86a04a", "#d69e58"], goes: 5 },
];

const ALL: ReadonlyMap<string, Item | Food> = new Map([...TOOLS, ...FOODS].map((item) => [item.id, item]));
export const itemOf = (id: string) => ALL.get(id)!;
export const isFood = (item: Item | Food): item is Food => "yen" in item;
/** Whether one drinks it. */
export const isDrink = ({ shape }: Food) => shape === "bottle" || shape === "can" || shape === "cup";

/** From how cold it is on, drinks machines have warm ones, too: as in `shared.cold`. */
export const CHILLY = 0.35;
/** What a drinks machine has in it. See LINE_UP in counter.ts for how that looks. */
export const drinksFor = (cold: number): Food[] =>
  ["green-tea", "barley-tea", "water", "milk-tea", "mandarin", "melon-soda", "cola", "coffee", ...(cold > CHILLY ? ["hot-lemon", "corn-soup", "bean-soup"] : [])].map((id) => itemOf(id) as Food);

/** The sign of the open shops in old towns. */
export const SWEETS = 31;
/** Shops where one can get something to take along, by the number of their sign. See signs.ts. */
const SHOPS: Partial<Record<number, { name: string; ja: string; sells: string[]; slides?: boolean }>> = {
  2: { name: "Café", ja: "カフェ", sells: ["latte", "matcha-latte", "egg-sandwich", "soft-cream"] },
  6: { name: "Bakery", ja: "ベーカリー", sells: ["melon-bread", "bean-bun", "egg-sandwich", "latte"] },
  14: { name: "Convenience store", ja: "コンビニ", sells: ["rice-ball", "egg-sandwich", "steamed-bun", "green-tea", "water", "melon-bread"], slides: true },
  21: { name: "Takoyaki stand", ja: "たこ焼き", sells: ["takoyaki", "taiyaki", "cola", "green-tea"] },
  [SWEETS]: { name: "Sweet shop", ja: "甘味処", sells: ["dango", "taiyaki", "matcha-cream", "matcha-latte", "green-tea"] },
};
export const shopOf = (sign: number) => SHOPS[sign];
