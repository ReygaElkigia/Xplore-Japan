import { Axis, Cartesian3, Cartographic, Math as CesiumMath, Matrix3, Matrix4, Model, type Scene, Transforms } from "cesium";
import { ATTRACTIONS } from "./attractions";
import { REPLACED } from "./bridges";
import { hiroshimaDome, tokyoStation } from "./brick";
import { himejiKeep, himejiPassage, himejiTower, matsueKeep, osakaKeep } from "./castle";
import type { Lamps } from "./lamps";
import type { Nearby } from "./nearby";
import type { Land } from "./land";
import { type Light, type Mesh, trianglesIn } from "./mesh";
import { MODEL } from "./model-paint";
import { SENSO_JI } from "./sensoji";
import { shareScreens } from "./pictures";
import { OWN_LIGHT, paintedShader, setPrecinct } from "./shaders";
import { hypot } from "./shapes";
import type { Thing } from "./solid";
import { rest } from "./squares";
import { FUJI } from "./station";
import { skytree, televisionTower, tokyoTower } from "./tower";
import { ownTriangles } from "./triangles";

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
  /** The middle of the grounds of a temple. Its other buildings look like part of it. */
  precinct?: { lon: number; lat: number };
  /** Floodlight at night, as red, green and blue. */
  flood?: Light;
  /** The picture that signs and lanterns take their writing from, where it is not the one for all streets: what large screens show, or one of its own. */
  sheet?: "screens" | (() => string);
}

const NORTH = 110_950;
const east = (lat: number) => 111_320 * Math.cos(CesiumMath.toRadians(lat));
/** Beyond this many metres nothing of a site can be seen. */
const NEARBY = 1000;

const CASTLE: Light = [1.05, 0.95, 0.78];
/** The Skytree changes its colour from one evening to the next: blue, purple and orange. */
const TONIGHT = ([[0.35, 0.95, 1.6], [1.0, 0.5, 1.6], [1.5, 0.75, 0.3]] as const)[Math.floor(Date.now() / 86_400_000) % 3];

/** What lights up a building at night also lights the ground at its foot. */
function footlights(mesh: Mesh, flood: Light): void {
  const most = Math.max(...flood);
  const color: Light = [flood[0] / most, flood[1] / most, flood[2] / most];
  const [west, south, east_, north] = mesh.foot;
  const along = (from: number, to: number) => {
    const count = Math.max(1, Math.round((to - from) / 8));
    return Array.from({ length: count }, (_, i) => from + ((i + 0.5) * (to - from)) / count);
  };
  for (const x of along(west, east_)) for (const y of [south - 1.5, north + 1.5]) mesh.lamp(x, y, color, 9, 0.3);
  for (const y of along(south, north)) for (const x of [west - 1.5, east_ + 1.5]) mesh.lamp(x, y, color, 9, 0.3);
}

const SITES: Site[] = [
  SENSO_JI,
  FUJI,
  ...ATTRACTIONS,
  { lat: 34.68737, lon: 135.52585, flood: CASTLE, buildings: [{ id: "bldg_41117eae-5c12-40c2-8d1a-9461b8db7784", east: 0, north: 0.5, make: osakaKeep }] },
  {
    lat: 34.83945,
    lon: 134.6939,
    axis: 10.3,
    flood: CASTLE,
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
  { lat: 35.47507, lon: 133.05076, flood: CASTLE, buildings: [{ id: "bldg_5890b531-a7d9-406f-a4ea-baba60f7eba6", east: 0, north: 8, make: matsueKeep }] },
  { lat: 35.65858, lon: 139.74543, flood: [2.6, 1.35, 0.5], buildings: [{ id: "bldg_7aff4a51-be8b-405b-abe4-ac489697cbc8", east: 1, north: 1.5, make: tokyoTower, turn: -33.7 }] },
  { lat: 35.71006, lon: 139.8107, flood: TONIGHT, detailed: ["bldg_58ab8c46-8369-49c4-86cf-6912bbc4efe1"], buildings: [{ east: 0, north: 0, make: skytree }] },
  { lat: 35.68124, lon: 139.76612, flood: [0.85, 0.52, 0.26], buildings: [{ id: "bldg_6af58cef-669e-4aca-bc01-355e870d1ad5", east: -6, north: -8, make: tokyoStation, turn: -105.7 }] },
  { lat: 35.17226, lon: 136.90837, flood: [0.5, 0.62, 1.1], buildings: [{ id: "bldg_d468ecc1-4e8e-48ea-b505-d2f7caabe02a", east: -3, north: 9, make: () => televisionTower("nagoya") }] },
  { lat: 43.06111, lon: 141.35639, flood: [1.3, 0.62, 0.3], buildings: [{ id: "bldg_b0ed7abd-582a-429e-9ce4-ef7494211e23", east: 4, north: 1, make: () => televisionTower("sapporo") }] },
  { lat: 34.39548, lon: 132.45357, flood: [0.52, 0.42, 0.28], buildings: [{ id: "bldg_c2de7a05-7e2c-4631-ab13-df79c938b704", east: 0, north: 0, make: hiroshimaDome }] },
];

const near = (lon: number, lat: number) => SITES.filter((s) => hypot((lon - s.lon) * east(s.lat), (lat - s.lat) * NORTH) < NEARBY);

/** Models of famous buildings that take the place of the blocks in the city data. */
export class Landmarks {
  private models: Model[] = [];
  private visit = 0;
  /** Told what one can use there. */
  uses: Nearby["set"] = () => {};

  constructor(
    private readonly scene: Scene,
    private readonly land: Land,
    private readonly lamps: Lamps,
  ) {}

  /** Buildings around a point that the city should leave out: altogether, and in their detailed version. */
  static replaced(lon: number, lat: number): [all: Set<string>, detailed: Set<string>] {
    const sites = near(lon, lat);
    const all = sites.flatMap((s) => [...(s.without ?? []), ...s.buildings.flatMap((b) => b.id ?? [])]);
    return [new Set([...REPLACED, ...all]), new Set(sites.flatMap((s) => s.detailed ?? []))];
  }

  async enter(lon: number, lat: number): Promise<void> {
    this.exit();
    const { visit } = this;
    await Promise.all(near(lon, lat).map((site) => this.build(site, () => visit !== this.visit)));
  }

  private async build(site: Site, left: () => boolean): Promise<void> {
    const { buildings, precinct, axis = 0, sheet, flood } = site;
    const shown = sheet === "screens" ? shareScreens(this.scene) : undefined;
    const { lon, lat } = precinct ?? site;
    const spots = await this.land.sample([...buildings.map((b) => Cartographic.fromDegrees(site.lon + b.east / east(site.lat), site.lat + b.north / NORTH)), Cartographic.fromDegrees(lon, lat)]);
    await shown;
    if (left()) return;
    if (precinct) setPrecinct(Cartographic.toCartesian(spots[buildings.length]));
    const customShader = paintedShader(MODEL, "model(fsInput, gloss)", { sheet: typeof sheet === "function" ? sheet() : sheet, flood });
    await Promise.all(
      buildings.map(async ({ make, turn = 0 }, i) => {
        const mesh = make();
        if (flood) footlights(mesh, flood);
        const file = mesh.toFile();
        const url = URL.createObjectURL(file);
        const [name, lon, lat, turned] = [`${site.lat}/${i}`, CesiumMath.toDegrees(spots[i].longitude), CesiumMath.toDegrees(spots[i].latitude), CesiumMath.toRadians(turn - axis)];
        this.lamps.set(name, lon, lat, mesh.lamps, turned);
        if (mesh.handles.length) this.uses(name, { lon, lat, height: spots[i].height, handles: mesh.handles }, turned);
        const frame = Transforms.eastNorthUpToFixedFrame(Cartographic.toCartesian(spots[i]));
        const modelMatrix = Matrix4.multiplyByMatrix3(frame, Matrix3.fromRotationZ(turned), new Matrix4());
        const [model, triangles] = await Promise.all([Model.fromGltfAsync({ url, modelMatrix, customShader, upAxis: Axis.Z, forwardAxis: Axis.X, allowPicking: false, ...OWN_LIGHT }), trianglesIn(file)]);
        const release = () => URL.revokeObjectURL(url);
        model.readyEvent.addEventListener(release);
        model.errorEvent.addEventListener(release);
        // The player may have left in the meantime.
        if (left()) return void model.destroy();
        ownTriangles.set(model, triangles);
        rest(model);
        this.models.push(this.scene.primitives.add(model));
      }),
    );
  }

  /** The models within so many metres of a spot. */
  around(at: Cartesian3, metres: number): Thing[] {
    return this.models.filter((model) => model.ready && Cartesian3.distance(model.boundingSphere.center, at) < model.boundingSphere.radius + metres).map((model) => ({ model }));
  }

  /** True once every model can be drawn. */
  get ready(): boolean {
    return this.models.every((m) => m.ready);
  }

  exit(): void {
    this.visit++;
    for (const model of this.models) this.scene.primitives.remove(model);
    this.models = [];
    setPrecinct();
  }
}
