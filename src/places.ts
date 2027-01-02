export const CATEGORIES = ["City life", "Temples & shrines", "History", "Food & nightlife", "Nature"] as const;
export const SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;

export type Category = (typeof CATEGORIES)[number];
export type Season = (typeof SEASONS)[number];

export interface Place {
  id: string;
  name: string;
  ja: string;
  city: string;
  category: Category;
  seasons: Season[];
  about: string;
  lat: number;
  lon: number;
  /** Compass direction the visitor faces on arrival, in degrees. */
  heading: number;
  /** The visitor arrives right there, and not on a more open spot close by. */
  exact?: boolean;
  /** How far you can see, in metres, where the usual distance would hide the landmark. */
  view?: number;
  /** For old towns: height in metres up to which houses are of timber and plaster. */
  timber?: number;
  /** For castles: the middle of the grounds, how far those reach, and how high the sea lies there over the ellipsoid, in metres. */
  castle?: { lat: number; lon: number; reach: number; sea: number };
  /** How far the visitor looks up on arrival, in degrees, to see something tall. */
  tilt?: number;
  /** How many shops and signs there are: 0 for none, 1 as usual, 2 for places known for them. */
  shops?: number;
  /** What else one hears there: the bell of a temple, black kites by the sea, trains on their bridges, or the bamboo that knocks on a stone in the gardens of old houses. */
  hears?: ("bell" | "kites" | "trains" | "garden")[];
  /** Who goes there. */
  folks?: "offices" | "shoppers" | "young" | "sights" | "old town";
}

const all: Season[] = [...SEASONS];

/** Ordered by importance: when map labels collide, the earlier place keeps its label. */
export const PLACES: Place[] = [
  { id: "shibuya-crossing", name: "Shibuya Crossing", ja: "渋谷スクランブル交差点", city: "Tokyo", category: "City life", seasons: all, about: "The scramble crossing outside Shibuya Station, ringed by screens and department stores.", lat: 35.65925, lon: 139.70064, heading: 322, exact: true, tilt: 5, shops: 2, folks: "young", hears: ["trains"] },
  { id: "osaka-castle", name: "Osaka Castle", ja: "大阪城", city: "Osaka", category: "History", seasons: ["Spring", "Autumn"], about: "A white and gold keep above wide moats and plum and cherry trees.", lat: 34.6862, lon: 135.52588, heading: 0, tilt: 11, timber: 7, castle: { lat: 34.68638, lon: 135.52522, reach: 390, sea: 37.4 }, shops: 0, folks: "sights" },
  { id: "dotonbori", name: "Dotonbori", ja: "道頓堀", city: "Osaka", category: "Food & nightlife", seasons: all, about: "Osaka's canal-side food street, known for takoyaki and giant signboards.", lat: 34.66865, lon: 135.5023, heading: 270, tilt: 5, shops: 2, folks: "young" },
  { id: "gion", name: "Gion", ja: "祇園", city: "Kyoto", category: "History", seasons: ["Spring", "Autumn"], about: "Kyoto's old entertainment district, with wooden tea houses along Hanamikoji Street.", lat: 35.00356, lon: 135.77504, heading: 181, tilt: 3, view: 300, timber: 7, folks: "old town", hears: ["bell", "garden"] },
  { id: "sapporo-odori", name: "Odori Park", ja: "大通公園", city: "Sapporo", category: "Nature", seasons: ["Summer", "Winter"], about: "A long green strip through central Sapporo that hosts the Snow Festival in February.", lat: 43.06065, lon: 141.3538, heading: 90, view: 450, tilt: 5, folks: "shoppers" },
  { id: "hiroshima-peace", name: "Peace Memorial Park", ja: "平和記念公園", city: "Hiroshima", category: "History", seasons: ["Spring", "Summer"], about: "The riverside park and preserved dome that remember the 1945 bombing.", lat: 34.394977, lon: 132.452816, heading: 50, exact: true, tilt: 5, shops: 0.4, folks: "sights" },
  { id: "fukuoka-tenjin", name: "Tenjin", ja: "天神", city: "Fukuoka", category: "City life", seasons: all, about: "Kyushu's busiest shopping district, with food stalls appearing at dusk.", lat: 33.5911, lon: 130.3990, heading: 0, folks: "shoppers", hears: ["trains"] },
  { id: "kokusai-dori", name: "Kokusai Street", ja: "国際通り", city: "Naha", category: "Food & nightlife", seasons: ["Spring", "Summer"], about: "Naha's main street, lined with Okinawan food and craft shops.", lat: 26.214349, lon: 127.682621, heading: 66, exact: true, tilt: 2, folks: "sights" },
  { id: "sendai-jozenji", name: "Jozenji Avenue", ja: "定禅寺通", city: "Sendai", category: "Nature", seasons: ["Summer", "Winter"], about: "A zelkova-lined avenue that glows with lights every December.", lat: 38.265568, lon: 140.868257, heading: 257 },
  { id: "kanazawa-higashi", name: "Higashi Chaya", ja: "ひがし茶屋街", city: "Kanazawa", category: "History", seasons: ["Autumn", "Winter"], about: "Wooden teahouses from the Edo period near the Asano River.", lat: 36.572588, lon: 136.666477, heading: 104, exact: true, timber: 7, folks: "old town", hears: ["garden"] },
  { id: "nagoya-sakae", name: "Sakae", ja: "栄", city: "Nagoya", category: "City life", seasons: all, about: "Nagoya's downtown, beside the TV tower and Hisaya Odori Park.", lat: 35.1709, lon: 136.9084, heading: 0, view: 350, tilt: 12, folks: "shoppers" },
  { id: "matsue-castle", name: "Matsue Castle", ja: "松江城", city: "Matsue", category: "History", seasons: ["Spring", "Autumn"], about: "One of the few castles in Japan with its original wooden keep.", lat: 35.47477, lon: 133.05042, heading: 39, tilt: 10, timber: 7, castle: { lat: 35.47469, lon: 133.05118, reach: 185, sea: 34.9 }, shops: 0, folks: "sights" },
  { id: "senso-ji", name: "Senso-ji", ja: "浅草寺", city: "Tokyo", category: "Temples & shrines", seasons: ["Spring", "Winter"], about: "Tokyo's oldest temple, reached through the shops of Nakamise Street.", lat: 35.7134, lon: 139.79662, heading: 0, folks: "old town", hears: ["bell"] },
  { id: "kiyomizu-zaka", name: "Kiyomizu-zaka", ja: "清水坂", city: "Kyoto", category: "Temples & shrines", seasons: ["Spring", "Autumn"], about: "The sloping street of shops that climbs to Kiyomizu-dera temple.", lat: 34.99551, lon: 135.7828, heading: 280, timber: 7, folks: "old town", hears: ["bell", "garden"] },
  { id: "minato-mirai", name: "Minato Mirai", ja: "みなとみらい", city: "Yokohama", category: "City life", seasons: ["Summer", "Winter"], about: "Yokohama's waterfront, with Landmark Tower and the red-brick warehouses.", lat: 35.45235, lon: 139.6327, heading: 337, view: 520, tilt: 14, folks: "shoppers", hears: ["kites"] },
  { id: "shinjuku-kabukicho", name: "Kabukicho", ja: "歌舞伎町", city: "Tokyo", category: "Food & nightlife", seasons: all, about: "Shinjuku's neon nightlife district, north of Yasukuni Street.", lat: 35.693816, lon: 139.701021, heading: 16, exact: true, tilt: 7, shops: 2, folks: "young", hears: ["trains"] },
  { id: "tokyo-station", name: "Tokyo Station", ja: "東京駅", city: "Tokyo", category: "History", seasons: all, about: "The red-brick Marunouchi station building from 1914.", lat: 35.6817, lon: 139.764, heading: 106, view: 350, tilt: 5, shops: 0.2, folks: "offices", hears: ["trains"] },
  { id: "akihabara", name: "Akihabara", ja: "秋葉原", city: "Tokyo", category: "City life", seasons: all, about: "Electronics, anime and arcade shops along Chuo Street.", lat: 35.6997, lon: 139.7712, heading: 0, tilt: 9, shops: 2, folks: "young", hears: ["trains"] },
  { id: "tokyo-tower", name: "Tokyo Tower", ja: "東京タワー", city: "Tokyo", category: "City life", seasons: ["Spring", "Winter"], about: "The orange lattice tower that has stood over Minato since 1958.", lat: 35.6573, lon: 139.7466, heading: 315, view: 500, tilt: 30, folks: "sights" },
  { id: "skytree", name: "Tokyo Skytree", ja: "東京スカイツリー", city: "Tokyo", category: "City life", seasons: ["Summer", "Winter"], about: "At 634 metres, the tallest structure in Japan.", lat: 35.70885, lon: 139.8156, heading: 290, view: 900, tilt: 22, folks: "sights", hears: ["trains"] },
  { id: "ginza", name: "Ginza", ja: "銀座", city: "Tokyo", category: "City life", seasons: all, about: "Flagship stores around the clock tower at Ginza 4-chome.", lat: 35.67106, lon: 139.76495, heading: 10, tilt: 18, folks: "shoppers", hears: ["trains"] },
  { id: "umeda", name: "Umeda", ja: "梅田", city: "Osaka", category: "City life", seasons: all, about: "Skyscrapers and department stores around Osaka Station.", lat: 34.7008, lon: 135.4968, heading: 0, folks: "offices", hears: ["trains"] },
  { id: "himeji-castle", name: "Himeji Castle", ja: "姫路城", city: "Himeji", category: "History", seasons: ["Spring", "Autumn"], about: "The white hilltop castle, a World Heritage Site.", lat: 34.8377, lon: 134.6931, heading: 22, exact: true, view: 500, tilt: 10, timber: 7, castle: { lat: 34.83936, lon: 134.69346, reach: 235, sea: 36.9 }, shops: 0, folks: "sights" },
  { id: "kamakura", name: "Kamakura", ja: "鎌倉", city: "Kamakura", category: "Temples & shrines", seasons: ["Spring", "Summer"], about: "Wakamiya Avenue, leading to Tsurugaoka Hachimangu Shrine.", lat: 35.323162, lon: 139.554643, heading: 27, exact: true, timber: 7, folks: "old town", hears: ["bell", "kites", "trains"] },
  { id: "mount-fuji", name: "Mount Fuji", ja: "富士山", city: "Yamanashi", category: "Nature", seasons: ["Summer"], about: "The 5th Station at 2,305 metres, where the road ends and the climb to the top begins.", lat: 35.39431, lon: 138.73299, heading: 172, tilt: 10, view: 30_000, folks: "sights" },
];
