import type { Folk } from "./people";
import { shared } from "./shared";

/** What somebody says: in their language, how that sounds, and what it means. */
export type Saying = [text: string, sounds?: string, means?: string];

const MORNING: Saying = ["おはようございます", "Ohayō gozaimasu", "Good morning"];
const DAY: Saying = ["こんにちは", "Konnichiwa", "Hello"];
const EVENING: Saying = ["こんばんは", "Konbanwa", "Good evening"];

/** What else some of them like to say. */
const OWN: Partial<Record<Folk, Saying[]>> = {
  child: [["バイバイ！", "Baibai!", "Bye-bye!"], ["こんにちは！", "Konnichiwa!", "Hello!"]],
  old: [["お気をつけて", "Oki o tsukete", "Take care on your way"], ["ようこそ", "Yōkoso", "Welcome"]],
  kimono: [["ようこそ", "Yōkoso", "Welcome"], ["ごゆっくりどうぞ", "Goyukkuri dōzo", "Take your time"]],
  worker: [["お疲れさまです", "Otsukaresama desu", "Thank you for your hard work"]],
  tourist: [["Hello! Is it your first time here, too?"], ["Hi! Lovely place, isn't it?"], ["Hello there! Enjoy your walk."]],
};

/** What the weather makes them say. */
function weather(): Saying[] {
  const { rain, flakes, cold, night, cloud } = shared;
  if (flakes > 0.1) return [["雪ですね", "Yuki desu ne", "It is snowing, isn't it?"], ["寒いですね", "Samui desu ne", "Cold, isn't it?"]];
  if (rain > 0.1) return [["よく降りますね", "Yoku furimasu ne", "It keeps raining, doesn't it?"], ["足元にお気をつけて", "Ashimoto ni oki o tsukete", "Mind your step"]];
  if (cold > 0.75) return [["寒いですね", "Samui desu ne", "Cold, isn't it?"]];
  if (cold < 0.08) return [["暑いですね", "Atsui desu ne", "Hot, isn't it?"]];
  return night < 0.2 && cloud < 0.45 ? [["いいお天気ですね", "Ii otenki desu ne", "Lovely weather, isn't it?"]] : [];
}

/** How somebody answers a greeting: mostly by the time of day. `again` is for those who were greeted before. */
export function answerOf(folk: Folk, again: boolean): Saying {
  const usual = shared.hour < 4 || shared.hour >= 17.5 ? EVENING : shared.hour < 10.5 ? MORNING : DAY;
  const others = folk === "tourist" ? OWN.tourist! : [...(OWN[folk] ?? []), ...weather()];
  if (folk !== "tourist" && ((!again && Math.random() < 0.6) || !others.length)) return usual;
  return others[Math.floor(Math.random() * others.length)];
}
