import { Buffer, BufferUsage, Cartesian3, ComponentDatatype, Matrix4, type Model, type ModelAttribute, type ModelPrimitive, ModelReader, ModelUtility, type PartToDraw, Transforms, type VertexBuffer } from "cesium";
import type { Front, Kind } from "./bays";
import type { Link, Rebuilt } from "./bridge-fit";
import { buffersOf, type Given } from "./carving";
import type { P3, Triangles } from "./mesh";
import type { Known, OpenReply, OpenRequest } from "./opening.worker";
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
  turns: Uint16Array<ArrayBuffer>;
  buffers?: [along: VertexBuffer, around: VertexBuffer, turns: VertexBuffer];
  /** And those of a bridge that was built anew. */
  more?: VertexBuffer[];
  /** Where the origin of the part is, once its file is open: in the world, and in metres east, north and up of where the trip began. */
  origin?: Cartesian3;
  at?: P3;
  /** It holds houses, whose neighbours matter. */
  houses?: boolean;
  /** All of its shape, as it was unpacked. Of houses, what lies near the ground is enough. */
  whole?: Triangles;
  /** What is over the street: bridges, see `coversOf`, or open roofs, and which houses those belong to. */
  covers?: Float32Array;
  covering?: Uint32Array;
  /** How to draw a bridge. */
  rebuilt?: Omit<Rebuilt, "solid">;
  /** How many corners there are, where that is not what the file says. */
  many?: number;
}

/** The ways east, north and up at some spot. */
const axesAt = (spot: Cartesian3): Cartesian3[] => {
  const world = Matrix4.toArray(Transforms.eastNorthUpToFixedFrame(spot));
  return [0, 4, 8].map((i) => Cartesian3.fromArray(world, i));
};
const seenFrom = (spot: Cartesian3, axes: Cartesian3[], at: Cartesian3) => axes.map((axis) => Cartesian3.dot(axis, at) - Cartesian3.dot(axis, spot)) as P3;

export type Placed = Measured & Required<Pick<Measured, "origin" | "at">>;

/** What a worker says to whom it was asked by. */
type Answer<What extends string> = (FitReply | OpenReply) & { what: What };

/** Hands the shapes of the city to two workers while they are being unpacked, one after the other, and what those find out to the shader. */
class WallFitter {
  private readonly opener = new Worker(new URL("./opening.worker.ts", import.meta.url), { type: "module" });
  private readonly worker = new Worker(new URL("./wall-fit.worker.ts", import.meta.url), { type: "module" });
  private readonly waiting = new Map<number, (reply: FitReply | OpenReply) => void>();
  private readonly parts = new Map<number, Measured>();
  /** Parts and their shapes by the numbers of their points, and parts by the buffer that those went into. */
  private readonly byPoints = new WeakMap<object, [Measured, Triangles, at: number]>();
  private readonly byBuffer = new WeakMap<object, Measured>();
  private next = 0;
  private handed = 0;
  private settled = 0;
  /** Where the trip began, at the height of the ellipsoid, and the ways east, north and up there. */
  private middle = Cartesian3.fromDegrees(0, 0);
  axes = axesAt(this.middle);

  constructor() {
    const answer = (reply: (FitReply | OpenReply) & { id: number }) => {
      this.waiting.get(reply.id)?.(reply);
      this.waiting.delete(reply.id);
    };
    this.opener.onmessage = ({ data }: MessageEvent<OpenReply>) => answer(data);
    this.worker.onmessage = ({ data }: MessageEvent<FitReply>) => {
      if (data.what === "fitted") {
        this.settled = data.placed;
        for (const { id, along, turns } of data.parts) {
          const part = this.parts.get(id);
          if (!part) continue;
          Object.assign(part, { along, turns });
          part.buffers?.[0].copyFromArrayView(along);
          part.buffers?.[2].copyFromArrayView(turns);
        }
      } else answer(data);
    };
    const { createVertexBuffer } = Buffer;
    Buffer.createVertexBuffer = (options) => {
      const buffer = createVertexBuffer.call(Buffer, options);
      const { typedArray } = options;
      const [part, shape, at] = (typedArray && this.byPoints.get(typedArray.buffer)) ?? [];
      if (part && at === typedArray!.byteOffset) this.follow(part, shape!, buffer);
      return buffer;
    };
  }

  private post(request: FitRequest): void {
    this.worker.postMessage(request);
  }
  /** Asks a worker, and waits for what it says to that. */
  private ask<What extends string>(worker: Worker, request: (FitRequest | OpenRequest) & { id: number }, transfer: Transferable[] = []): Promise<Answer<What>> {
    return new Promise((resolve) => {
      this.waiting.set(request.id, resolve as (reply: FitReply | OpenReply) => void);
      worker.postMessage(request, transfer);
    });
  }

  /** From now on, the city is one around this spot. */
  enter(lon: number, lat: number): void {
    this.middle = Cartesian3.fromDegrees(lon, lat);
    this.axes = axesAt(this.middle);
    // In the files of the city, y is up and the axes are those of the Earth.
    const [east, north, up] = this.axes.map(({ x, y, z }): P3 => [x, z, -y]);
    const axes = { east, north, up };
    this.opener.postMessage({ what: "enter", axes, lon, lat } satisfies OpenRequest);
    this.post({ what: "enter", axes });
  }

  /**
   * To be called with every piece of a file that was unpacked, before anybody else gets to see it. `origin` is where in
   * the world its file begins, `eyes` is where the player is, and `links` are the pieces that bridges lack.
   */
  async measure(unpacked: Unpacked, { origin, eyes, links, ...more }: Pick<Known, "roofs" | "file"> & { origin?: Cartesian3; eyes?: Cartesian3; links?: Link[] } = {}): Promise<Unpacked> {
    const { indexArray, attributeData } = unpacked;
    const [position, normal, paint, owner] = [attributeData.POSITION, attributeData.NORMAL, attributeData.TEXCOORD_0 ?? attributeData.COLOR_0, attributeData._BATCHID ?? attributeData._FEATURE_ID_0];
    if (!position || !indexArray || !(position.array instanceof Float32Array)) return unpacked;
    const id = this.next++;
    const exact = (numbers?: { array: Numbers }) => (numbers?.array instanceof Float32Array ? numbers.array : undefined);
    const [points, normals, paints, owners] = [position.array, exact(normal), exact(paint), owner?.array];
    // To open houses takes more points, and those need all that the others have.
    const known = Object.values(attributeData).every((numbers) => !numbers || numbers === owner || (exact(numbers) && [position, normal, paint].includes(numbers)));
    const shape: Given = { points, corners: indexArray.typedArray, normals, paints, owners };
    const place = { at: origin && known ? seenFrom(this.middle, this.axes, origin) : undefined, eyes: eyes && seenFrom(this.middle, this.axes, eyes) };
    const opened = await this.ask<"opened">(this.opener, { what: "open", id, ...shape, ...more, ...place, bridge: !!links }, buffersOf(shape));
    const reply = await this.ask<"measured" | "failed">(this.worker, { ...opened, what: "measure", links }, buffersOf(opened, opened.carved));
    // They went to the workers and back, without being copied.
    position.array = reply.points;
    indexArray.typedArray = reply.corners;
    if (normal && reply.normals) normal.array = reply.normals;
    if (paint && reply.paints) paint.array = reply.paints;
    if (owner) owner.array = reply.owners as Numbers;
    if (reply.what === "failed") return unpacked;
    const { along, around, turns, low, uprights, whose, plots, box, stretches, sizes, bridge, open } = reply;
    const part: Measured = { id, along, around, turns, low, uprights, whose, plots, box, stretches, sizes, ...bridge, ...(open && { covers: open.covers, covering: open.whose, many: reply.corners.length }) };
    this.parts.set(id, part);
    this.byPoints.set(reply.points.buffer, [part, bridge?.rebuilt?.solid ?? reply, 0]);
    return unpacked;
  }

  /** Says that the points of a shape will come from somewhere else: a file, and how many bytes into it they begin. */
  moved(points: ArrayBufferLike, file: ArrayBuffer, at: number): void {
    const known = this.byPoints.get(points);
    if (known) this.byPoints.set(file, [known[0], known[1], at]);
  }

  /** Forgets a part together with its shape. */
  private follow(part: Measured, { points, corners, owners }: Triangles, buffer: VertexBuffer): void {
    part.whole = { points, corners, owners };
    this.byBuffer.set(buffer, part);
    const { destroy } = buffer;
    buffer.destroy = () => {
      for (const own of [...(part.buffers ?? []), ...(part.more ?? [])]) own.destroy();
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
  attach(resources: PartToDraw, primitive: ModelPrimitive, context: object): void {
    const part = this.of(primitive);
    if (part?.many && primitive.indices) resources.count = primitive.indices.count = part.many;
    if (primitive.attributes.some(({ name }) => name === "_FIT_A")) return;
    part && (part.buffers ??= [part.along, part.around, part.turns].map((typedArray) => {
      const buffer = Buffer.createVertexBuffer({ context, typedArray, usage: BufferUsage.STATIC_DRAW });
      buffer.vertexArrayDestroyable = false;
      return buffer;
    }) as Measured["buffers"]);
    ["_FIT_A", "_FIT_B", "_FIT_C"].forEach((name, i) =>
      primitive.attributes.push({ name, type: "VEC4", componentDatatype: i === 1 ? ComponentDatatype.SHORT : ComponentDatatype.UNSIGNED_SHORT, normalized: false, count: (part?.along.length ?? 0) / 4, byteOffset: 0, buffer: part?.buffers?.[i], constant: [0, 0, 0, 0] } satisfies ModelAttribute),
    );
  }

  /** Draws a bridge as it was built anew, in place of what its file has. */
  rebuild(resources: PartToDraw, primitive: ModelPrimitive, context: object): void {
    if (!primitive.attributes.some(({ name }) => name === "_SPAN")) {
      const part = this.of(primitive);
      const { rebuilt } = part ?? {};
      if (!part || !rebuilt) {
        primitive.attributes.push({ name: "_SPAN", type: "VEC4", componentDatatype: ComponentDatatype.FLOAT, normalized: false, count: 0, constant: [0, 0, 0, 0] });
        return;
      }
      const numbers = (name: string, type: string, typedArray: Float32Array, semantic?: string, setIndex?: number): ModelAttribute => {
        const buffer = Buffer.createVertexBuffer({ context, typedArray, usage: BufferUsage.STATIC_DRAW });
        buffer.vertexArrayDestroyable = false;
        return { name, semantic, setIndex, type, componentDatatype: ComponentDatatype.FLOAT, normalized: false, count: rebuilt.owners.length, byteOffset: 0, buffer };
      };
      const owner = ModelUtility.getAttributeBySemantic(primitive, "_FEATURE_ID", 0);
      const position = numbers("POSITION", "VEC3", rebuilt.points, "POSITION");
      primitive.attributes = [position, numbers("NORMAL", "VEC3", rebuilt.normals, "NORMAL"), numbers("_SPAN", "VEC4", rebuilt.looks), ...(owner ? [numbers(owner.name, "SCALAR", rebuilt.owners, "_FEATURE_ID", 0)] : [])];
      const corners = Buffer.createIndexBuffer({ context, typedArray: rebuilt.corners, usage: BufferUsage.STATIC_DRAW, indexDatatype: ComponentDatatype.UNSIGNED_INT });
      corners.vertexArrayDestroyable = false;
      primitive.indices = { indexDatatype: ComponentDatatype.UNSIGNED_INT, count: rebuilt.corners.length, buffer: corners };
      // Its paint and concrete are ours, and photos would need a place on each of them.
      const paint = primitive.material?.metallicRoughness;
      if (paint) paint.baseColorTexture = undefined;
      part.more = [...primitive.attributes.map(({ buffer }) => buffer!), corners];
      part.rebuilt = undefined;
      this.byBuffer.set(position.buffer!, part);
    }
    resources.indices = primitive.indices;
    resources.count = primitive.indices!.count;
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
    return (await this.ask<"fronts">(this.worker, { what: "fronts", id, at, turn: this.from(lon, lat).turn, metres })).fronts;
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
