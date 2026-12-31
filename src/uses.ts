import { type Cesium3DTileFeature, Color } from "cesium";
import { castleAt, inTemple } from "./map-data";

/** What buildings are for in the city data, and the numbers by which facade.ts knows that. */
const USES: Record<string, number> = {
  住宅: 1,
  店舗等併用住宅: 2,
  作業所併用住宅: 3,
  共同住宅: 4,
  店舗等併用共同住宅: 5,
  業務施設: 6,
  商業施設: 7,
  商業系複合施設: 7,
  宿泊施設: 8,
  官公庁施設: 9,
  文教厚生施設: 9,
  防衛施設: 9,
  運輸倉庫施設: 10,
  工場: 10,
  供給処理施設: 10,
  農林漁業用施設: 10,
};
/** The number for turrets, gates and halls of a castle. The data knows them as public buildings, or not at all. */
const TURRET = 11;
/** That for halls, gates and walls of Senso-ji. The data knows some of them as public buildings and the small ones not at all. */
const TEMPLE_HALL = 12;
const WOODEN = "木造・土蔵造";
/** Square metres on the ground from which a building counts as a large one. */
const LARGE = 1_600;

/**
 * Tells the shader of the walls what the city knows about a building: what it is for, how high its
 * floors are, and whether it is a large one. For those of a castle, it also tells how high above the
 * ellipsoid the walls end; detailed versions have a roof on top of that. All of it travels in the colour
 * that Cesium keeps for each building, so the tiles must not be tinted with it, see `load` in streaming.ts.
 */
export function describeBuilding(feature: Cesium3DTileFeature, detailed: boolean): void {
  const number = (name: string) => Number(feature.getProperty(name)) || 0;
  const usage = feature.getProperty("bldg:usage") as string;
  let use = USES[usage] ?? 0;
  const [height, floors] = [number("bldg:measuredHeight"), number("bldg:storeysAboveGround")];
  const [west, south, east, north] = [number("_xmin"), number("_ymin"), number("_xmax"), number("_ymax")];
  const large = (east - west) * 91_000 * (north - south) * 111_000 > LARGE;
  // Without the shops below and the edge of the roof above. Some numbers are nonsense.
  const each = floors > 1 && floors < 70 ? (height - 4.6) / (floors - 1) : 0;
  const storey = each > 2.5 && each < 6 ? Math.min(5, Math.max(2.75, each)) : 0;
  let top = 0;
  const middle = [(west + east) / 2, (south + north) / 2] as const;
  if (inTemple(...middle) && (use === 0 || usage === "文教厚生施設")) use = TEMPLE_HALL;
  if (use === 0 || use === 9) {
    const castle = castleAt(...middle);
    // Shrines and tea houses are of wood, and what has a name of its own there is a museum.
    if (castle && number("_zmax") && !feature.getProperty("gml:name") && feature.getProperty("uro:BuildingDetailAttribute_uro:buildingStructureType") !== WOODEN) {
      use = TURRET;
      top = number("_zmax") + castle.sea - (detailed ? 2.2 : 0);
    }
  }
  const byte = (n: number) => (Math.min(255, Math.max(0, Math.round(n))) + 0.5) / 256;
  feature.color = new Color(byte(use + (large ? 16 : 0)), byte(storey * 50), byte(top), 1);
}
