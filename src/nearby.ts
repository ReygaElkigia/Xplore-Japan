import { HANDLE, Use } from "./handles";
import { metresPerDegree } from "./map-data";
import { hypot } from "./shapes";

/** Something that one can use, and where it is. */
export interface Usable {
  use: number;
  lon: number;
  lat: number;
  height: number;
  /** Where its front looks, in radians to the right of north. */
  faces: number;
  /** One more number about it, see handles.ts. */
  extra: number;
}
/** What a model has of them: see `Mesh.handle`. */
interface Told {
  lon: number;
  lat: number;
  height: number;
  handles: number[];
}

/** From how many metres away one can use each of them. */
const REACH: Record<number, number> = { [Use.drinks]: 1.8, [Use.bin]: 1.6, [Use.bench]: 1.7, [Use.shop]: 2.3, [Use.stamp]: 2, [Use.fortune]: 2 };
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Everything around the player that one can use. */
export class Nearby {
  private readonly all = new Map<string, Usable[]>();

  /** Says what there is in one part of the city, whose model is turned to the left by so many radians. */
  set(name: string, { lon, lat, height, handles }: Told, turn = 0): void {
    const [perLon, perLat] = metresPerDegree(lat);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    this.all.set(
      name,
      Array.from({ length: handles.length / HANDLE }, (_, i) => {
        const [use, x, y, z, way, extra] = handles.slice(i * HANDLE, (i + 1) * HANDLE);
        return { use, lon: lon + (x * c - y * s) / perLon, lat: lat + (x * s + y * c) / perLat, height: height + z, faces: Math.PI - way - turn, extra };
      }),
    );
  }
  clear(): void {
    this.all.clear();
  }

  /** What somebody has in front of them and can use, if `can` agrees. */
  find({ lon, lat, height, heading }: { lon: number; lat: number; height: number; heading: number }, can: (one: Usable) => boolean): Usable | undefined {
    const [perLon, perLat] = metresPerDegree(lat);
    let [best, least]: [Usable | undefined, number] = [undefined, Infinity];
    for (const list of this.all.values())
      for (const one of list) {
        const [x, y] = [(one.lon - lon) * perLon, (one.lat - lat) * perLat];
        const far = hypot(x, y);
        if (far > REACH[one.use] || Math.abs(one.height - height) > 1.2) continue;
        const aside = Math.abs(wrap(Math.atan2(x, y) - (heading * Math.PI) / 180));
        // Nobody can use it from behind, or without a look at it.
        const behind = x * Math.sin(one.faces) + y * Math.cos(one.faces) > 0.15 * far;
        if (far > 0.6 && (behind || aside > 0.85)) continue;
        const cost = far + 1.2 * aside;
        if (cost < least && can(one)) [best, least] = [one, cost];
      }
    return best;
  }

  /** All of these within so many metres, for a map. */
  around(lon: number, lat: number, metres: number): Usable[] {
    const [perLon, perLat] = metresPerDegree(lat);
    return [...this.all.values()].flatMap((list) => list.filter((one) => hypot((one.lon - lon) * perLon, (one.lat - lat) * perLat) < metres));
  }
}
