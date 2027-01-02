import { Cartesian3 } from "cesium";
import { LINKS } from "./bridges";
import type { Link } from "./bridge-fit";
import type { P3 } from "./mesh";
import { fitter } from "./wall-fitter";

/** Kinds of numbers in a file, and how many of them make one value. */
const NUMBERS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const EACH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as const;

interface Primitive {
  extensions?: { KHR_draco_mesh_compression?: { bufferView: number } };
  attributes: Record<string, number>;
  indices: number;
  material?: number;
}
/** The part of a glb file that says what is where. */
interface Contents {
  extensions?: { CESIUM_RTC?: { center: P3 }; EXT_structural_metadata?: { propertyTables?: { count: number; properties: Record<string, { values: number; stringOffsets?: number; stringOffsetType?: string }> }[] } };
  nodes: { translation?: P3 }[];
  meshes: { primitives: Primitive[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: keyof typeof NUMBERS; count: number; type: keyof typeof EACH }[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  materials?: object[];
  textures?: object[];
  images?: object[];
  samplers?: object[];
}

/** What a file says about its contents, and where those begin. */
function contentsOf(file: ArrayBuffer): { contents: Contents; long: number; start: number } {
  const long = new DataView(file).getUint32(12, true);
  return { contents: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, long))) as Contents, long, start: 20 + long + 8 };
}

/** The numbers of all houses that are roofs without walls, by what the city calls them. */
export const openAmong = (kinds: unknown[]): number[] => kinds.flatMap((kind, i) => (String(kind).endsWith("無壁舎") ? [i] : []));
/** The same for a file that keeps those names among its numbers, or nothing if it has none. */
export function openIn(file: ArrayBuffer): number[] | undefined {
  const { contents: { extensions, bufferViews }, start } = contentsOf(file);
  const { count = 0, properties } = extensions?.EXT_structural_metadata?.propertyTables?.[0] ?? {};
  const { values, stringOffsets, stringOffsetType = "UINT32" } = properties?.["bldg:class"] ?? {};
  if (values === undefined || stringOffsets === undefined || stringOffsetType !== "UINT32") return;
  const [letters, ends] = [values, stringOffsets].map((view) => {
    const at = start + (bufferViews[view].byteOffset ?? 0);
    return file.slice(at, at + bufferViews[view].byteLength);
  });
  const [text, offsets] = [new TextDecoder(), new Uint32Array(ends)];
  return openAmong(Array.from({ length: count }, (_, i) => text.decode(new Uint8Array(letters, offsets[i], offsets[i + 1] - offsets[i]))));
}

/** In how many packed pieces a file comes. */
export const piecesOf = ({ meshes }: { meshes: { primitives: Pick<Primitive, "extensions">[] }[] }): number =>
  new Set(meshes.flatMap(({ primitives }) => primitives.flatMap(({ extensions }) => extensions?.KHR_draco_mesh_compression?.bufferView ?? []))).size;

/** Where in the world the origin of a file is. */
export function originOf({ extensions, nodes }: Pick<Contents, "extensions" | "nodes">): Cartesian3 | undefined {
  const { center } = extensions?.CESIUM_RTC ?? {};
  if (center) return Cartesian3.fromArray(center);
  const { translation } = nodes[0];
  // In the files of the city, y is up and the axes are those of the Earth.
  return translation && new Cartesian3(translation[0], -translation[2], translation[1]);
}

/** The ends of bridges that reach nobody in the city data, from the origin of a file, in metres east, north and up. */
function linksFrom(origin: Cartesian3): Link[] {
  return LINKS.map(({ corners, doors }) => ({
    corners: corners.map(([lon, lat, height]) => {
      const away = Cartesian3.subtract(Cartesian3.fromDegrees(lon, lat, height), origin, new Cartesian3());
      return fitter.axes.map((axis) => Cartesian3.dot(axis, away));
    }) as Link["corners"],
    doors,
  }));
}

/**
 * Hands a file with bridges that is not packed to who measures them. All of them come back as a single piece
 * without photos: what they look like in the end is made from scratch, see bridge-fit.ts.
 */
export async function opened(file: ArrayBuffer): Promise<ArrayBuffer> {
  const { contents, long, start } = contentsOf(file);
  const { meshes, nodes, accessors, bufferViews } = contents;
  const all = meshes.flatMap(({ primitives }) => primitives);
  if (meshes.length !== 1 || !all[0] || all.some(({ attributes }) => attributes.POSITION !== all[0].attributes.POSITION)) return file;
  const read = (which: number) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = accessors[which];
    const { byteOffset: from = 0, byteStride } = bufferViews[bufferView];
    const Numbers = NUMBERS[componentType];
    const [each, size] = [EACH[type], Numbers.BYTES_PER_ELEMENT];
    const at = start + from + byteOffset;
    const step = (byteStride ?? each * size) / size;
    // Mostly, everything about a point lies together.
    const all = new Numbers(file.slice(at, at + ((count - 1) * step + each) * size));
    return step === each ? all : new Numbers(count * each).map((_, i) => all[Math.floor(i / each) * step + (i % each)]);
  };
  const { POSITION, _FEATURE_ID_0 } = all[0].attributes;
  const points = read(POSITION) as Float32Array;
  const corners = Uint32Array.from(all.flatMap(({ indices }) => [...read(indices)]));
  const unpacked = { indexArray: { typedArray: corners }, attributeData: { POSITION: { array: points }, _FEATURE_ID_0: _FEATURE_ID_0 === undefined ? undefined : { array: read(_FEATURE_ID_0) as Float32Array } } };
  const origin = originOf({ nodes });
  const { attributeData } = await fitter.measure(unpacked, { links: linksFrom(origin ?? Cartesian3.ZERO), origin });

  meshes[0].primitives = [{ ...all[0], material: undefined }];
  for (const key of ["materials", "textures", "images", "samplers"] as const) contents[key] = undefined;
  const text = new TextEncoder().encode(JSON.stringify(contents));
  const size = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(file.byteLength - long + size).fill(32, 20, 20 + size);
  out.set(new Uint8Array(file, 0, 20));
  out.set(text, 20);
  out.set(new Uint8Array(file, start - 8), 20 + size);
  const view = new DataView(out.buffer);
  view.setUint32(8, out.length, true);
  view.setUint32(12, size, true);
  fitter.moved(attributeData.POSITION!.array.buffer, out.buffer, 20 + size + 8 + (bufferViews[accessors[POSITION].bufferView].byteOffset ?? 0));
  return out.buffer;
}
