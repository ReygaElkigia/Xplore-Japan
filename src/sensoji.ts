import { Axis, Cartesian3, Cartographic, Math as CesiumMath, Matrix3, Matrix4, Model, sampleTerrainMostDetailed, type Scene, Transforms } from "cesium";
import type { Mesh } from "./mesh";
import { paintedShader, setPrecinct } from "./shaders";
import { burner, hall, hozomon, kaminarimon, pagoda, shops } from "./temple";
import { paintSheet, TEMPLE } from "./temple-paint";

/** All positions are metres east and north of this point, on the way to the temple. */
const CENTRE = { lon: 139.79662, lat: 35.7134 };
const EAST = 111_320 * Math.cos(CesiumMath.toRadians(CENTRE.lat));
const NORTH = 110_950;
/** The temple and its street point this many degrees to the right of north. */
const AXIS = 4.68;

interface Building {
  /** Its number in the city data, where it is a plain block. */
  id: string;
  east: number;
  north: number;
  make(): Mesh;
  /** Turns the front away from the street gate, in degrees to the left. */
  turn?: number;
}

const row = (id: string, east: number, north: number, width: number, length: number, side: "west" | "east"): Building => ({
  id,
  east,
  north,
  make: () => shops(length, width, Math.abs(Math.round(east * 3 + north))),
  turn: side === "west" ? 90 : -90,
});

const BUILDINGS: Building[] = [
  { id: "bldg_aeed40a6-9d73-4c2f-80bf-f31f7c6e3fe6", east: -22.3, north: -251.1, make: kaminarimon },
  { id: "bldg_8760bd58-39ef-476c-997c-773ba8e3018a", east: 3.1, north: 59.4, make: hozomon },
  { id: "bldg_89e579d5-6c3b-41ec-b0f4-8050d8f6e4ed", east: 11.2, north: 146.8, make: hall },
  { id: "bldg_b9141e64-a2c8-4da1-97a6-e427459a44dc", east: -53.3, north: 77.8, make: pagoda },
  { id: "bldg_65082499-c308-4e7f-9f73-bb102121388d", east: 7, north: 104.7, make: burner },
  row("bldg_363fd884-ced6-46ef-adbe-1501ea2c58ac", -25.8, -224, 7, 27.8, "west"),
  row("bldg_69849f9f-4bf3-45e6-8797-cd687a5bfaf1", -23, -190.7, 7, 32, "west"),
  row("bldg_bd4ce172-9161-443d-b6af-9fa11a37d8e1", -20.2, -156.1, 7, 30.2, "west"),
  row("bldg_43bd378a-0885-4023-a1d7-d2d4a8dd744b", -17.6, -123.6, 7, 27.6, "west"),
  row("bldg_34bbfd61-a37c-413d-b041-de018ddc6a90", -14.5, -85.9, 7, 39.9, "west"),
  row("bldg_549a9a72-e5bd-4ea5-bd20-eb322ce86210", -14.4, -225.7, 6.8, 26.4, "east"),
  row("bldg_7ff1d6e8-33c7-466b-94f9-58440fa75db9", -11.7, -194, 6.8, 33.6, "east"),
  row("bldg_0007dbb2-c5bb-4828-8bee-39a1d99cfae7", -8.7, -157.3, 6.8, 31.4, "east"),
  row("bldg_181c497a-7d68-42e6-bce3-e62e02e8920e", -6.1, -125.6, 6.8, 29.1, "east"),
  row("bldg_85b764aa-9cc4-4b42-bbd1-2d667dd11833", -3.2, -87.2, 6.8, 39.6, "east"),
  row("bldg_5b2fd84a-0181-4f45-88c7-61c3955dee9b", 1.7, -43.6, 4.6, 26.5, "east"),
  row("bldg_7e20c875-c8d4-49c2-a6e2-8cef92f57ee4", 3.6, -20.4, 4.6, 16.8, "east"),
  row("bldg_76c269cf-88fe-4640-b443-2762c7e3e7a5", 5.5, 3, 4.6, 26.5, "east"),
];
/** Temple buildings without a model of their own lie within this circle. */
const PRECINCT = { east: -12, north: 110, radius: 95 };
/** Beyond this many metres nothing of the temple can be seen. */
const NEARBY = 900;

const point = (east: number, north: number) => Cartographic.fromDegrees(CENTRE.lon + east / EAST, CENTRE.lat + north / NORTH);

/** Models of Senso-ji that take the place of the blocks in the city data. */
export class SensoJi {
  /** Buildings the city should leave out. */
  static readonly replaced: ReadonlySet<string> = new Set(BUILDINGS.map((b) => b.id));
  private models: Model[] = [];
  private visit = 0;

  constructor(private readonly scene: Scene) {}

  static isNear(lon: number, lat: number): boolean {
    return Math.hypot((lon - CENTRE.lon) * EAST, (lat - CENTRE.lat) * NORTH) < NEARBY;
  }

  async enter(): Promise<void> {
    this.exit();
    const visit = ++this.visit;
    const spots = await sampleTerrainMostDetailed(this.scene.terrainProvider, [...BUILDINGS, PRECINCT].map((b) => point(b.east, b.north)), true);
    if (visit !== this.visit) return;
    const middle = spots.pop()!;
    setPrecinct(Cartographic.toCartesian(middle), PRECINCT.radius);
    const customShader = paintedShader(TEMPLE, "temple(fsInput, gloss)", { u_sheet: paintSheet() });
    await Promise.all(
      BUILDINGS.map(async ({ make, turn = 0 }, i) => {
        const url = URL.createObjectURL(make().toFile());
        const frame = Transforms.eastNorthUpToFixedFrame(Cartographic.toCartesian(spots[i]));
        const modelMatrix = Matrix4.multiplyByMatrix3(frame, Matrix3.fromRotationZ(CesiumMath.toRadians(turn - AXIS)), new Matrix4());
        const model = await Model.fromGltfAsync({ url, modelMatrix, customShader, upAxis: Axis.Z, forwardAxis: Axis.X });
        const release = () => URL.revokeObjectURL(url);
        model.readyEvent.addEventListener(release);
        model.errorEvent.addEventListener(release);
        // The player may have left in the meantime.
        if (visit !== this.visit) model.destroy();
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
