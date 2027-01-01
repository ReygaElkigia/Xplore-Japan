import { type Place, PLACES } from "./places";

/** A part of the country, and the colour that its stretch of the line has on every sign. */
export interface Region {
  name: string;
  ja: string;
  color: string;
}
/** A place as a station. */
export interface Stop {
  place: Place;
  number: number;
  region: Region;
}

const STRETCHES: [region: Region, places: string[]][] = [
  [{ name: "Hokkaido & Tohoku", ja: "北海道・東北", color: "#2367b1" }, ["sapporo-odori", "sendai-jozenji"]],
  [{ name: "Kanto", ja: "関東", color: "#137a3e" }, ["skytree", "senso-ji", "akihabara", "tokyo-station", "ginza", "tokyo-tower", "shibuya-crossing", "shinjuku-kabukicho", "minato-mirai", "kamakura"]],
  [{ name: "Chubu", ja: "中部", color: "#7a4fb0" }, ["mount-fuji", "nagoya-sakae", "kanazawa-higashi"]],
  [{ name: "Kansai", ja: "関西", color: "#c4311f" }, ["gion", "kiyomizu-zaka", "umeda", "osaka-castle", "dotonbori", "himeji-castle"]],
  [{ name: "Chugoku", ja: "中国", color: "#a84f08" }, ["matsue-castle", "hiroshima-peace"]],
  [{ name: "Kyushu & Okinawa", ja: "九州・沖縄", color: "#007486" }, ["fukuoka-tenjin", "kokusai-dori"]],
];

/** All places are stops of one line through Japan, from north to south. */
export const LINE: Stop[] = STRETCHES.flatMap(([region, ids]) => ids.map((id) => ({ place: PLACES.find((place) => place.id === id)!, region }))).map((stop, i) => ({ ...stop, number: i + 1 }));

export const stopOf = (place: Place): Stop => LINE.find((stop) => stop.place === place)!;
/** So many stops further, or back. After the last one comes the first one again. */
export const further = ({ number }: Stop, by: number): Stop => LINE.at((number - 1 + by) % LINE.length)!;
/** Such as 09. */
export const numberOf = ({ number }: Stop): string => String(number).padStart(2, "0");
