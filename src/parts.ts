import { BoundingSphere, Cartesian3, type CullingVolume, type DrawCommand, Intersect, Matrix4, type Model, type Scene } from "cesium";
import type { Part, Span } from "./mesh";
import { drawn } from "./shadow-maps";

/** What is being drawn: the street, or one of the four maps that shadows come from, with the nearest one first. */
export interface View {
  map?: number;
  /** What is in there can be seen. */
  volume: CullingVolume;
  shows(ball: BoundingSphere): boolean;
  /** Where the player's eyes are. */
  eye: Cartesian3;
  /** The number of the picture. */
  frame: number;
}

const choices = new WeakMap<object, (view: View) => Span[]>();

/** From now on, of this model only the corners that `choose` returns are drawn. Of a model with several parts, each can have a choice of its own, by its points. */
export function drawOnly(model: Model | DrawCommand["vertexArray"], choose: (view: View) => Span[]): void {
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
  const atOnce = gl.getExtension("WEBGL_multi_draw");
  let spans: Span[] | undefined;
  gl.drawElements = (mode, count, type, offset) => {
    if (!spans) return elements.call(gl, mode, count, type, offset);
    const size = type === gl.UNSIGNED_SHORT ? 2 : 4;
    if (!atOnce || spans.length < 2) for (const [start, some] of spans) elements.call(gl, mode, some, type, start * size);
    else atOnce.multiDrawElementsWEBGL(mode, spans.map(([, some]) => some), 0, type, spans.map(([start]) => start * size), 0, spans.length);
  };
  context.draw = (command: DrawCommand, pass?: object, program = command.shaderProgram, ...rest) => {
    const choose = choices.get(command.vertexArray) ?? (command.owner && choices.get(command.owner));
    if (choose) {
      const { cullingVolume, frameNumber: frame } = scene.frameState;
      const { map, volume = cullingVolume, shows = (ball) => volume.computeVisibility(ball) !== Intersect.OUTSIDE } = drawn;
      spans = choose({ map, volume, shows, eye: scene.camera.positionWC, frame });
    }
    // A shader gets ready as soon as something asks for it, so that it is there when a part comes into view.
    if (spans?.length !== 0 || !program._program) draw.call(context, command, pass, program, ...rest);
    spans = undefined;
  };
}
