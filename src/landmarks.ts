import { Axis, Cartesian3, Cartographic, Math as CesiumMath, Matrix3, Matrix4, Model, type Scene, Transforms } from "cesium";
import { ATTRACTIONS } from "./attractions";
import { hiroshimaDome, tokyoStation } from "./brick";
import { himejiKeep, himejiPassage, himejiTower, matsueKeep, osakaKeep } from "./castle";
import type { Land } from "./land";
import type { Mesh } from "./mesh";
import { MODEL } from "./model-paint";
import { SENSO_JI } from "./sensoji";
import { paintedShader, setPrecinct } from "./shaders";
import { paintSigns } from "./signs";
import { skytree, televisionTower, tokyoTower } from "./tower";

export interface Building {
  /** Its number in the city data, where it is a plain block. */
  id?: string;
  /** Metres from the middle of the site. */
  east: number;
  north: number;
  make(): Mesh;
  /** Turns the front away from the south, in degrees to the left. */
  turn?: number;
}

export interface Site {
  lon: number;
  lat: number;
  /** The whole site points this many degrees to the right of north. */
  axis?: number;
  buildings: Building[];
  /** Further buildings the city should leave out; `detailed` ones keep their simple version. */
  without?: string[];
  detailed?: string[];
  /** Temple buildings without a model of their own lie within this circle. */
  precinct?: { east: number; north: number; radius: number };
  /** The picture that signs and lanterns take their writing from. */
  sheet(): string;
}

const NORTH = 110_950;
const east = (lat: number) => 111_320 * Math.cos(CesiumMath.toRadians(lat));
/** Beyond this many metres nothing of a site can be seen. */
const NEARBY = 1000;

const SITES: Site[] = [
  SENSO_JI,
  ...ATTRACTIONS,
  { lat: 34.68737, lon: 135.52585, sheet: paintSigns, buildings: [{ id: "bldg_41117eae-5c12-40c2-8d1a-9461b8db7784", east: 0, north: 0.5, make: osakaKeep }] },
  {
    lat: 34.83945,
    lon: 134.6939,
    axis: 10.3,
    sheet: paintSigns,
    without: ["bldg_7b639b68-9776-4747-b144-19cf05cc27b2"],
    // The main keep, and the three smaller ones around the same court.
    buildings: [
      { east: 9.5, north: -11, make: himejiKeep },
      { east: -16.7, north: -4.4, make: () => himejiTower(9, 12) },
      { east: -11.4, north: 20, make: () => himejiTower(10, 12) },
      { east: 14.2, north: 15.6, make: () => himejiTower(8.5, 12) },
      { east: -7, north: -7.4, make: () => himejiPassage(11, 11) },
      { east: -14, north: 8, make: () => himejiPassage(16, 11), turn: 90 },
      { east: 1.4, north: 17.8, make: () => himejiPassage(17, 11) },
      { east: 12.5, north: 5.5, make: () => himejiPassage(12, 11), turn: 90 },
    ],
  },
  { lat: 35.47507, lon: 133.05076, sheet: paintSigns, buildings: [{ id: "bldg_5890b531-a7d9-406f-a4ea-baba60f7eba6", east: 0, north: 8, make: matsueKeep }] },
  { lat: 35.65858, lon: 139.74543, sheet: paintSigns, buildings: [{ id: "bldg_7aff4a51-be8b-405b-abe4-ac489697cbc8", east: 1, north: 1.5, make: tokyoTower, turn: -33.7 }] },
  { lat: 35.71006, lon: 139.8107, sheet: paintSigns, detailed: ["bldg_58ab8c46-8369-49c4-86cf-6912bbc4efe1"], buildings: [{ east: 0, north: 0, make: skytree }] },
  { lat: 35.68124, lon: 139.76612, sheet: paintSigns, buildings: [{ id: "bldg_6af58cef-669e-4aca-bc01-355e870d1ad5", east: -6, north: -8, make: tokyoStation, turn: -105.7 }] },
  { lat: 35.17226, lon: 136.90837, sheet: paintSigns, buildings: [{ id: "bldg_d468ecc1-4e8e-48ea-b505-d2f7caabe02a", east: -3, north: 9, make: () => televisionTower("nagoya") }] },
  { lat: 43.06111, lon: 141.35639, sheet: paintSigns, buildings: [{ id: "bldg_b0ed7abd-582a-429e-9ce4-ef7494211e23", east: 4, north: 1, make: () => televisionTower("sapporo") }] },
  { lat: 34.39548, lon: 132.45357, sheet: paintSigns, buildings: [{ id: "bldg_c2de7a05-7e2c-4631-ab13-df79c938b704", east: 0, north: 0, make: hiroshimaDome }] },
];

const near = (lon: number, lat: number) => SITES.filter((s) => Math.hypot((lon - s.lon) * east(s.lat), (lat - s.lat) * NORTH) < NEARBY);

/** Models of famous buildings that take the place of the blocks in the city data. */
export class Landmarks {
  private models: Model[] = [];
  private visit = 0;

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
  ) {}

  /** Buildings around a point that the city should leave out: altogether, and in their detailed version. */
  static replaced(lon: number, lat: number): [all: Set<string>, detailed: Set<string>] {
    const sites = near(lon, lat);
    const all = sites.flatMap((s) => [...(s.without ?? []), ...s.buildings.flatMap((b) => b.id ?? [])]);
    return [new Set(all), new Set(sites.flatMap((s) => s.detailed ?? []))];
  }

  async enter(lon: number, lat: number): Promise<void> {
    this.exit();
    const { visit } = this;
    await Promise.all(near(lon, lat).map((site) => this.build(site, () => visit !== this.visit)));
  }

  private async build(site: Site, left: () => boolean): Promise<void> {
    const { buildings, precinct, axis = 0 } = site;
    const spots = await this.land.sample(
      [...buildings, precinct ?? { east: 0, north: 0 }].map((b) => Cartographic.fromDegrees(site.lon + b.east / east(site.lat), site.lat + b.north / NORTH)),
    );
    if (left()) return;
    if (precinct) setPrecinct(Cartographic.toCartesian(spots[buildings.length]), precinct.radius);
    const customShader = paintedShader(MODEL, "model(fsInput, gloss)", { u_sheet: site.sheet() });
    await Promise.all(
      buildings.map(async ({ make, turn = 0 }, i) => {
        const url = URL.createObjectURL(make().toFile());
        const frame = Transforms.eastNorthUpToFixedFrame(Cartographic.toCartesian(spots[i]));
        const modelMatrix = Matrix4.multiplyByMatrix3(frame, Matrix3.fromRotationZ(CesiumMath.toRadians(turn - axis)), new Matrix4());
        const model = await Model.fromGltfAsync({ url, modelMatrix, customShader, upAxis: Axis.Z, forwardAxis: Axis.X });
        const release = () => URL.revokeObjectURL(url);
        model.readyEvent.addEventListener(release);
        model.errorEvent.addEventListener(release);
        // The player may have left in the meantime.
        if (left()) model.destroy();
        else this.models.push(this.scene.primitives.add(model));
      }),
    );
  }

  /** True once every model can be drawn. */
  get ready(): boolean {
    return this.models.every((m) => m.ready);
  }

  exit(): void {
    this.visit++;
    for (const model of this.models) this.scene.primitives.remove(model);
    this.models = [];
    setPrecinct(Cartesian3.ZERO, 0);
  }
}
