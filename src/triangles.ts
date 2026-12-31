import { BoundingSphere, Cartesian3, ComponentDatatype, type Matrix4, type Model, type ModelAttribute, type ModelPrimitive, ModelReader, ModelUtility } from "cesium";

/** The numbers of an attribute, with so many for each point. How many points there are is wrong in some of the packed files. */
export function numbers(attribute: ModelAttribute, each: number, points: number): ArrayLike<number> {
  const { buffer, byteOffset = 0, byteStride, componentDatatype, quantization } = attribute;
  const size = byteStride ?? each * ComponentDatatype.getSizeInBytes(quantization?.componentDatatype ?? componentDatatype);
  const count = buffer ? Math.min(points, Math.floor((buffer.sizeInBytes - byteOffset) / size)) : attribute.count;
  return ModelReader.readAttributeAsTypedArray({ ...attribute, count });
}

/** The triangles of a part of a model: x, y and z of each point, the points at their corners, and how many points there are. */
export function trianglesOf(primitive: ModelPrimitive): { points: ArrayLike<number>; corners: ArrayLike<number>; count: number } | undefined {
  const position = ModelUtility.getAttributeBySemantic(primitive, "POSITION");
  // Neither lines nor single points.
  if (!position || !primitive.indices || primitive.primitiveType !== 4) return;
  const corners = ModelReader.readIndicesAsTypedArray(primitive.indices);
  let count = 0;
  for (const corner of corners) if (corner >= count) count = corner + 1;
  return { points: numbers(position, 3, count), corners, count };
}

/** The building that each point of a part belongs to, if the file says so. */
export function ownersOf(primitive: ModelPrimitive, model: Model, count: number): ArrayLike<number> | undefined {
  const set = ModelUtility.getFeatureIdsByLabel(primitive.featureIds, model.featureIdLabel)?.setIndex;
  const owner = set === undefined ? undefined : ModelUtility.getAttributeBySemantic(primitive, "_FEATURE_ID", set);
  return owner && numbers(owner, 1, count);
}

const measured = new WeakSet<object>();

/**
 * Finds out how large each part of a city tile is. The files only say how large the whole tile is, and
 * Cesium draws all of it, in the street and again for each of the four maps that shadows come from.
 * With true sizes, it leaves out what cannot be seen. False when there was nothing left to do.
 *
 * To read a shape back means to wait for the graphics chip, so whoever wants to know more about it gets
 * to `look` at the same time.
 */
export function measureParts(model: Model, look: (primitive: ModelPrimitive, triangles: NonNullable<ReturnType<typeof trianglesOf>>, matrix: Matrix4) => void): boolean {
  let some = false;
  for (const node of model.sceneGraph._runtimeNodes)
    for (const part of node?.runtimePrimitives ?? []) {
      const { drawCommand } = part;
      if (!drawCommand || measured.has(drawCommand)) continue;
      measured.add(drawCommand);
      const found = trianglesOf(part.primitive);
      if (!found) continue;
      some = true;
      const { points } = found;
      const [low, high] = [new Cartesian3(Infinity, Infinity, Infinity), new Cartesian3(-Infinity, -Infinity, -Infinity)];
      const at = new Cartesian3();
      for (let i = 0; i < points.length; i += 3) {
        Cartesian3.fromElements(points[i], points[i + 1], points[i + 2], at);
        Cartesian3.minimumByComponent(low, at, low);
        Cartesian3.maximumByComponent(high, at, high);
      }
      part.boundingSphere = BoundingSphere.fromCornerPoints(low, high);
      // Takes over the new size.
      drawCommand.modelMatrix = drawCommand.modelMatrix;
      for (const { command } of drawCommand._derivedCommands) command.cull = true;
      look(part.primitive, found, drawCommand.modelMatrix);
    }
  return some;
}
