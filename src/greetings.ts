import type { Folk } from "./people";
import type { Take } from "./recordings";
import { shared } from "./shared";
import type { Voice } from "./sound";

/** What somebody says: in their language, how that sounds, and what it means. */
type Saying = [text: string, sounds?: string, means?: string];
/** What was recorded, and the same words to read. */
type Spoken = [voice: Take, ...saying: Saying];
/** What a woman and what a man says. */
type Pair = [hers: Spoken, his: Spoken];
const both = (hers: Take, his: Take, ...saying: Saying): Pair => [[hers, ...saying], [his, ...saying]];

const MORNING = both("morningW", "morningM", "おはようございます", "Ohayō gozaimasu", "Good morning");
const DAY = both("dayW", "dayM", "こんにちは", "Konnichiwa", "Hello");
const EVENING = both("eveningW", "eveningM", "こんばんは", "Konbanwa", "Good evening");
/** To those who were greeted before. */
const AGAIN: Pair[] = [
  [["laterW", "じゃあ、また", "Jā, mata", "See you"], ["laterM", "では、また", "Dewa mata", "See you"]],
  [["domoW", "どうも", "Dōmo", "Hi again"], ["laterM", "では、また", "Dewa mata", "See you"]],
];
const ENGLISH: Pair[] = [both("helloW", "helloM", "Hello!"), [["heyW", "Hey!"], ["hiM", "Hi!"]]];

/** What some of them like to say after that. Nobody recorded these words, so they are only to be read. */
const OWN: Partial<Record<Folk, Saying[]>> = {
  old: [["お気をつけて", "Oki o tsukete", "Take care on your way"], ["ようこそ", "Yōkoso", "Welcome"]],
  kimono: [["ようこそ", "Yōkoso", "Welcome"], ["ごゆっくりどうぞ", "Goyukkuri dōzo", "Take your time"]],
  worker: [["お疲れさまです", "Otsukaresama desu", "Thank you for your hard work"]],
  tourist: [["Is it your first time here, too?"], ["Lovely place, isn't it?"], ["Enjoy your walk."]],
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

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** How somebody answers a greeting: what one hears, and what one reads. `again` is for those who were greeted before. */
export function answerOf({ folk, woman, again }: Pick<Voice, "woman"> & { folk: Folk; again: boolean }): { voice: Take; saying: Saying } {
  const { hour } = shared;
  const own = (pair: Pair) => pair[woman ? 0 : 1];
  const english = folk === "tourist";
  if (again && !english) {
    const [voice, ...saying] = own(pick(AGAIN));
    return { voice, saying };
  }
  const [voice, text, sounds, means] = own(english ? pick(ENGLISH) : hour < 4 || hour >= 17.5 ? EVENING : hour < 10.5 ? MORNING : DAY);
  const more = english ? OWN.tourist! : [...(OWN[folk] ?? []), ...weather()];
  // Children are shy.
  if (!more.length || folk === "child" || Math.random() < 0.4) return { voice, saying: [text, sounds, means] };
  const [further, its, meant] = pick(more);
  return { voice, saying: english ? [`${text} ${further}`] : [`${text}。${further}`, `${sounds}. ${its}`, `${means}. ${meant}`] };
}
