import { BoundingSphere, Cartesian3, ComponentDatatype, type Model, type ModelAttribute, type ModelPrimitive, ModelReader, ModelUtility } from "cesium";
import { HousesInView, type Sight } from "./houses-in-view";
import type { Triangles } from "./mesh";
import { drawOnly } from "./parts";
import { fitter } from "./wall-fitter";

/** The numbers of an attribute as the graphics chip has them, with so many for each point. How many points there are is wrong in some of the packed files. */
function numbers(attribute: ModelAttribute, each: number, points: number): ArrayLike<number> {
  const { buffer, byteOffset = 0, byteStride, componentDatatype, quantization } = attribute;
  const size = byteStride ?? each * ComponentDatatype.getSizeInBytes(quantization?.componentDatatype ?? componentDatatype);
  const count = buffer ? Math.min(points, Math.floor((buffer.sizeInBytes - byteOffset) / size)) : attribute.count;
  return ModelReader.readAttributeAsTypedArray({ ...attribute, count });
}

/** The triangles of models that were made here, each of which has a single part. */
export const ownTriangles = new WeakMap<Model, Triangles>();

/**
 * The triangles of a part of a model, and the building that each point belongs to, if the file says so. Only when
 * nobody here knows them, the graphics chip is asked. To answer, it first finishes everything it was told to draw,
 * which can stop the page for a third of a second.
 */
export function trianglesOf(primitive: ModelPrimitive, model: Model): Triangles | undefined {
  const position = ModelUtility.getAttributeBySemantic(primitive, "POSITION");
  // Neither lines nor single points.
  if (!position || !primitive.indices || primitive.primitiveType !== 4) return;
  const known = ownTriangles.get(model) ?? fitter.of(primitive)?.whole;
  if (known) return known;
  const corners = ModelReader.readIndicesAsTypedArray(primitive.indices);
  let count = 0;
  for (const corner of corners) if (corner >= count) count = corner + 1;
  const set = ModelUtility.getFeatureIdsByLabel(primitive.featureIds, model.featureIdLabel)?.setIndex;
  const owner = set === undefined ? undefined : ModelUtility.getAttributeBySemantic(primitive, "_FEATURE_ID", set);
  return { points: numbers(position, 3, count), corners, owners: owner && numbers(owner, 1, count) };
}

const measured = new WeakSet<object>();

/**
 * Tells Cesium how large each part of a city tile is. The files only say how large the whole tile is, and
 * Cesium draws all of it, in the street and again for each of the four maps that shadows come from.
 * With true sizes, it leaves out what cannot be seen, and of the rest only the houses in view are drawn.
 */
export function measureParts(model: Model, sight: Sight, floors: boolean, hidden?: (owner: number) => boolean): void {
  for (const node of model.sceneGraph._runtimeNodes)
    for (const part of node?.runtimePrimitives ?? []) {
      const { drawCommand } = part;
      if (!drawCommand || measured.has(drawCommand)) continue;
      measured.add(drawCommand);
      const known = fitter.placed(model, part.primitive);
      if (!known) continue;
      const { box } = known;
      part.boundingSphere = BoundingSphere.fromCornerPoints(Cartesian3.fromArray(box), Cartesian3.fromArray(box, 3));
      // Takes over the new size.
      drawCommand.modelMatrix = drawCommand.modelMatrix;
      for (const { command } of drawCommand._derivedCommands) command.cull = true;
      const houses = new HousesInView(known, fitter.axes, sight, floors, hidden);
      drawOnly(drawCommand._derivedCommands[0].command.vertexArray, (view) => houses.choose(view));
    }
}
