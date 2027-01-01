import { Buffer, BufferUsage, Cartesian3, ComponentDatatype, Matrix4, type Model, type ModelAttribute, type ModelPrimitive, ModelReader, ModelUtility, Transforms, type VertexBuffer } from "cesium";
import type { Front, Kind } from "./bays";
import type { P3, Triangles } from "./mesh";
import type { Part } from "./wall-fit";
import type { FitReply, FitRequest } from "./wall-fit.worker";

type Numbers = Float32Array | Uint16Array | Uint32Array;
/** What the worker of Cesium makes of a packed model. */
export interface Unpacked {
  indexArray: { typedArray: Uint16Array | Uint32Array };
  attributeData: Record<string, { array: Numbers } | undefined>;
}
/** A part of a city file whose walls are measured, see wall-fit.ts. */
export interface Measured extends Pick<Part, "low" | "uprights" | "whose" | "plots" | "box" | "stretches" | "sizes"> {
  id: number;
  /** The numbers for the shader: here, and once they are on the graphics chip. */
  along: Uint16Array<ArrayBuffer>;
  around: Int16Array<ArrayBuffer>;
  buffers?: [along: VertexBuffer, around: VertexBuffer];
  /** Where the origin of the part is, once its file is open: in the world, and in metres east, north and up of where the trip began. */
  origin?: Cartesian3;
  at?: P3;
  /** It holds houses, whose neighbours matter. */
  houses?: boolean;
  /** All of its shape, as it was unpacked. Of houses, what lies near the ground is enough. */
  whole?: Triangles;
}

/** The ways east, north and up at some spot. */
const axesAt = (spot: Cartesian3): Cartesian3[] => {
  const world = Matrix4.toArray(Transforms.eastNorthUpToFixedFrame(spot));
  return [0, 4, 8].map((i) => Cartesian3.fromArray(world, i));
};
const seenFrom = (spot: Cartesian3, axes: Cartesian3[], at: Cartesian3) => axes.map((axis) => Cartesian3.dot(axis, at) - Cartesian3.dot(axis, spot)) as P3;

export type Placed = Measured & Required<Pick<Measured, "origin" | "at">>;

/** Hands the shapes of the city to a worker while they are being unpacked, and what that finds out to the shader. */
class WallFitter {
  private readonly worker = new Worker(new URL("./wall-fit.worker.ts", import.meta.url), { type: "module" });
  private readonly waiting = new Map<number, (reply: FitReply) => void>();
  private readonly parts = new Map<number, Measured>();
  /** Parts and their shapes by the numbers of their points, and parts by the buffer that those went into. */
  private readonly byPoints = new WeakMap<object, [Measured, Triangles]>();
  private readonly byBuffer = new WeakMap<object, Measured>();
  private next = 0;
  private handed = 0;
  private settled = 0;
  /** Where the trip began, at the height of the ellipsoid, and the ways east, north and up there. */
  private middle = Cartesian3.fromDegrees(0, 0);
  axes = axesAt(this.middle);

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<FitReply>) => {
      if (data.what === "fitted") {
        this.settled = data.placed;
        for (const { id, along } of data.parts) {
          const part = this.parts.get(id);
          if (!part) continue;
          part.along = along;
          part.buffers?.[0].copyFromArrayView(along);
        }
      } else {
        this.waiting.get(data.id)?.(data);
        this.waiting.delete(data.id);
      }
    };
    const { createVertexBuffer } = Buffer;
    Buffer.createVertexBuffer = (options) => {
      const buffer = createVertexBuffer.call(Buffer, options);
      const known = options.typedArray && this.byPoints.get(options.typedArray.buffer);
      if (known) this.follow(...known, buffer);
      return buffer;
    };
  }

  private post(request: FitRequest, transfer: Transferable[] = []): void {
    this.worker.postMessage(request, transfer);
  }

  /** From now on, the city is one around this spot. */
  enter(lon: number, lat: number): void {
    this.middle = Cartesian3.fromDegrees(lon, lat);
    this.axes = axesAt(this.middle);
    // In the files of the city, y is up and the axes are those of the Earth.
    const [east, north, up] = this.axes.map(({ x, y, z }): P3 => [x, z, -y]);
    this.post({ what: "enter", axes: { east, north, up } });
  }

  /** To be called with every model that was unpacked, before anybody else gets to see it. */
  async measure(unpacked: Unpacked): Promise<Unpacked> {
    const { indexArray, attributeData } = unpacked;
    const [position, normal, owner] = [attributeData.POSITION, attributeData.NORMAL, attributeData._BATCHID ?? attributeData._FEATURE_ID_0];
    if (!position || !indexArray || !(position.array instanceof Float32Array)) return unpacked;
    const id = this.next++;
    const [points, normals, owners] = [position.array, normal?.array instanceof Float32Array ? normal.array : undefined, owner?.array];
    const reply = await new Promise<FitReply>((resolve) => {
      this.waiting.set(id, resolve);
      const lists = [points, indexArray.typedArray, normals, owners].filter((list) => list !== undefined);
      this.post({ what: "measure", id, points, corners: indexArray.typedArray, normals, owners }, lists.map((list) => list.buffer as ArrayBuffer));
    });
    if (reply.what === "fitted" || reply.what === "fronts") return unpacked;
    // They went to the worker and back, without being copied.
    position.array = reply.points;
    indexArray.typedArray = reply.corners;
    if (normal && reply.normals) normal.array = reply.normals;
    if (owner) owner.array = reply.owners as Numbers;
    if (reply.what === "failed") return unpacked;
    const { along, around, low, uprights, whose, plots, box, stretches, sizes } = reply;
    const part: Measured = { id, along, around, low, uprights, whose, plots, box, stretches, sizes };
    this.parts.set(id, part);
    this.byPoints.set(reply.points.buffer, [part, reply]);
    return unpacked;
  }

  /** Forgets a part together with its shape. */
  private follow(part: Measured, { points, corners, owners }: Triangles, buffer: VertexBuffer): void {
    part.whole = { points, corners, owners };
    this.byBuffer.set(buffer, part);
    const { destroy } = buffer;
    buffer.destroy = () => {
      for (const own of part.buffers ?? []) own.destroy();
      this.parts.delete(part.id);
      this.post({ what: "forget", id: part.id });
      return destroy.call(buffer);
    };
  }

  /** What is known about a part of a model, if it belongs to the city. */
  of(primitive: Pick<ModelPrimitive, "attributes">): Measured | undefined {
    const buffer = ModelUtility.getAttributeBySemantic(primitive, "POSITION")?.buffer;
    return buffer && this.byBuffer.get(buffer);
  }

  /** Gives a part of a model the numbers that the shader of the walls needs. */
  attach(primitive: Pick<ModelPrimitive, "attributes">, context: object): void {
    if (primitive.attributes.some(({ name }) => name === "_FIT_A")) return;
    const part = this.of(primitive);
    part && (part.buffers ??= [part.along, part.around].map((typedArray) => {
      const buffer = Buffer.createVertexBuffer({ context, typedArray, usage: BufferUsage.STATIC_DRAW });
      buffer.vertexArrayDestroyable = false;
      return buffer;
    }) as Measured["buffers"]);
    ["_FIT_A", "_FIT_B"].forEach((name, i) =>
      primitive.attributes.push({ name, type: "VEC4", componentDatatype: i ? ComponentDatatype.SHORT : ComponentDatatype.UNSIGNED_SHORT, normalized: false, count: (part?.along.length ?? 0) / 4, byteOffset: 0, buffer: part?.buffers?.[i], constant: [0, 0, 0, 0] } satisfies ModelAttribute),
    );
  }

  /** The parts of a model that were measured, and where they are. */
  within(model: Model): Placed[] {
    const found: Measured[] = [];
    ModelReader.forEachPrimitive(model, {}, (_, primitive, [{ transform }]) => {
      const part = this.of(primitive);
      if (!part) return;
      found.push(part);
      if (part.origin) return;
      const [x, y, z] = [12, 13, 14].map((k) => (transform as unknown as number[])[k]);
      part.origin = new Cartesian3(x, y, z);
      part.at = seenFrom(this.middle, this.axes, part.origin);
    });
    return found as Placed[];
  }

  /**
   * For who is somewhere else than where the trip began: what to multiply the measured east, north and up by to get
   * those there, and where an origin is from there. The Earth is round, so a few streets on, up is another way.
   */
  from(lon: number, lat: number): { turn: number[]; placeOf: (origin: Cartesian3) => P3 } {
    const spot = Cartesian3.fromDegrees(lon, lat);
    const axes = axesAt(spot);
    return { turn: axes.flatMap((axis) => this.axes.map((own) => Cartesian3.dot(axis, own))), placeOf: (origin) => seenFrom(spot, axes, origin) };
  }

  /** The walls at the street within so many metres of a spot, in metres east and north of it. */
  async fronts(lon: number, lat: number, metres: number): Promise<Front[]> {
    const id = this.next++;
    const at = seenFrom(this.middle, this.axes, Cartesian3.fromDegrees(lon, lat));
    const reply = await new Promise<FitReply>((resolve) => {
      this.waiting.set(id, resolve);
      this.post({ what: "fronts", id, at, turn: this.from(lon, lat).turn, metres });
    });
    return reply.what === "fronts" ? reply.fronts : [];
  }

  /** What is known about one part of a model, once it is clear where that is. */
  placed(model: Model, primitive: Pick<ModelPrimitive, "attributes">): Placed | undefined {
    const part = this.of(primitive);
    if (part && !part.origin) this.within(model);
    return part?.origin && (part as Placed);
  }

  /** Tells the worker where the houses of a model stand, and about each of them what it is called and what kind it is. */
  place(model: Model, names: string[], kinds: Kind[], worth: number): void {
    const parts = this.within(model);
    for (const part of parts) {
      if (part.houses) continue;
      part.houses = true;
      part.whole = undefined;
      this.handed++;
      this.post({ what: "place", id: part.id, file: parts[0].id, at: part.at, names, kinds, worth });
    }
  }

  /** Whether some walls still have to be fitted. */
  get busy(): boolean {
    return this.settled < this.handed;
  }
}

export const fitter = new WallFitter();
