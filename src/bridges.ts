import type { Look } from "./spans";

/** Bridges over water that everybody knows. All others are made up from their size and what is around, see shore-plan.ts. */
export interface KnownBridge {
  lon: number;
  lat: number;
  /** It is the one within so many metres of that spot. */
  reach: number;
  look: Look;
  /** Metres between its railings, where the map only knows the class of the road. */
  width?: number;
}
const KNOWN: KnownBridge[] = [
  { lon: 139.556, lat: 35.3237, reach: 60, look: "red" }, // The pond of the shrine in Kamakura
  { lon: 139.7619, lat: 35.6836, reach: 40, look: "wood" }, // Wadakura Bridge at the palace in Tokyo
  { lon: 135.5266, lat: 34.6888, reach: 60, look: "wood" }, // Gokuraku Bridge at Osaka Castle
  { lon: 132.4537, lat: 34.3941, reach: 40, look: "stone" }, // Motoyasu Bridge in Hiroshima
  { lon: 136.6645, lat: 36.5722, reach: 60, look: "stone" }, // Asanogawa Bridge in Kanazawa, on three arches
  { lon: 139.771, lat: 35.6972, reach: 50, look: "stone", width: 36 }, // Mansei Bridge
  { lon: 139.7689, lat: 35.6984, reach: 40, look: "stone" }, // Shohei Bridge
  { lon: 139.7655, lat: 35.6997, reach: 50, look: "stone" }, // Hijiri Bridge, high over the river
  { lon: 139.7705, lat: 35.6861, reach: 30, look: "stone" }, // The old Tokiwa Bridge
  { lon: 139.7985, lat: 35.7104, reach: 110, look: "vault", width: 20 }, // Azuma Bridge, on red arches of steel
  { lon: 139.7977, lat: 35.7081, reach: 110, look: "arch", width: 22 }, // Komagata Bridge, blue, with an arch over the road
  { lon: 139.6334, lat: 35.4526, reach: 75, look: "truss" }, // The old harbour railway in Yokohama, now a promenade
  { lon: 139.6355, lat: 35.4531, reach: 40, look: "truss" },
];
export function knownBridge(lon: number, lat: number): KnownBridge | undefined {
  const perLon = 111_320 * Math.cos((lat * Math.PI) / 180);
  return KNOWN.find((one) => Math.hypot((lon - one.lon) * perLon, (lat - one.lat) * 110_950) < one.reach);
}

/** Bridges of the city data that ours take the place of. They have no street on them, and lie higher than the roads around. */
export const REPLACED = [
  "brid_2b0930d0-1236-49b1-955d-13369ecfe392", // Mansei Bridge
  "brid_c0d43eb7-7e4a-414d-9473-edae7cb6b905", // Shohei Bridge
  "brid_2f1f52e8-f2e4-40e5-a62d-84bd68cb2d22", // The footbridge beside the railway in Akihabara
  "brid_2474f1cf-f415-4223-b81e-09f7f2685dc2", // Izumi Bridge
  "brid_dd760207-b83a-4eb9-b540-6513c13a0d49", // Hijiri Bridge
  "brid_8a67b16d-ab89-491a-a9c5-acbca1e46258", // Ochanomizu Bridge
  "brid_a1d3838d-2ba3-4d84-bebf-1b244cbf3029", // Ichikoku Bridge
  "brid_27c74037-2506-484e-8103-0e67475db171", // Tokiwa Bridge
  "brid_87baff42-0161-4512-b18e-612893d33d88", // Gofuku Bridge
  "brid_8cb630e1-2955-42a5-b8df-3a17f28d6d08", // Komagata Bridge
  "brid_77b23301-d21e-4d50-bb0b-fe82ec3c758c", // Azuma Bridge
  "brid_f8259118-3542-4e82-bf7d-c8b230cc6277", // Kototoi Bridge
  "brid_e136eee0-996f-4038-9c12-b5e447b4edb0", // Gokuraku Bridge
];
