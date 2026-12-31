import { BoundingSphere, Cartesian3, type DrawCommand, Intersect, Matrix4, type Model, type Scene } from "cesium";
import type { Part, Span } from "./mesh";

/** What is being drawn: the street, or one of the four maps that shadows come from, with the nearest one first. */
export interface View {
  map?: number;
  shows(ball: BoundingSphere): boolean;
}

const choices = new WeakMap<object, (view: View) => Span[]>();

/** From now on, of this model only the corners that `choose` returns are drawn. */
export function drawOnly(model: Model, choose: (view: View) => Span[]): void {
  choices.set(model, choose);
}

/** Of a model that stands still, only the parts that can be seen are drawn, and of those only the ones that `wanted` names. */
export function drawParts(model: Model, parts: Part[], wanted: (part: Part) => boolean = () => true): void {
  const balls = parts.map(({ ball: [x, y, z, radius] }) => new BoundingSphere(Matrix4.multiplyByPoint(model.modelMatrix, new Cartesian3(x, y, z), new Cartesian3()), radius));
  drawOnly(model, (view) => joined(parts.filter((part, i) => wanted(part) && view.shows(balls[i])).map(({ span }) => span)));
}

/** Makes one span out of those that follow each other. */
export function joined(spans: Span[]): Span[] {
  const all: Span[] = [];
  for (const [start, count] of spans) {
    const last = all[all.length - 1];
    if (last && last[0] + last[1] === start) last[1] += count;
    else all.push([start, count]);
  }
  return all;
}

/**
 * Cesium draws a model as a whole or not at all. Most of a street, or of a crowd, is behind the
 * player, and hardly any of it throws a shadow in front of their feet.
 */
export function chooseParts(scene: Scene): void {
  const { context } = scene;
  const gl = context._gl;
  const [draw, elements] = [context.draw, gl.drawElements];
  let spans: Span[] | undefined;
  gl.drawElements = (mode, count, type, offset) => {
    if (!spans) return elements.call(gl, mode, count, type, offset);
    for (const [start, some] of spans) elements.call(gl, mode, some, type, start * 4);
  };
  context.draw = (command: DrawCommand, pass?: object, ...rest) => {
    const choose = command.owner && choices.get(command.owner);
    if (choose) {
      const maps = scene.shadowMap._passes;
      const map = maps.findIndex(({ passState }) => passState === pass);
      const { cullingVolume } = maps[map] ?? scene.frameState;
      spans = choose({ map: map < 0 ? undefined : map, shows: (ball) => cullingVolume.computeVisibility(ball) !== Intersect.OUTSIDE });
    }
    draw.call(context, command, pass, ...rest);
    spans = undefined;
  };
}
