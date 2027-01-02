import { Cartesian3, Matrix4, type Model, type Scene } from "cesium";
import { Crowd } from "./crowd";
import { Fleet } from "./fleet";
import { toGlb } from "./mesh";
import { stand } from "./squares";
import { houseLook, roadLook, thingShader } from "./street";

const ahead = new Cartesian3();
/**
 * Shows models right in front of the camera, for as long as the loading screen covers that. Graphics drivers
 * take long to prepare a shader, and only hear of it when something is drawn with it.
 */
export function present({ camera }: Scene, models: Model[], on: boolean): void {
  const { positionWC, directionWC } = camera;
  Cartesian3.add(positionWC, Cartesian3.multiplyByScalar(directionWC, 1.5, ahead), ahead);
  for (const model of models) {
    Matrix4.fromTranslation(ahead, model.modelMatrix);
    model.show = on;
  }
}

const numbers = (size: 1 | 2 | 3 | 4): [typeof size, Float32Array<ArrayBuffer>] => [size, new Float32Array(3 * size)];
/** A speck with this for each of its corners. It has to be what the real models have, or they would get another shader. */
const speck = (more: Parameters<typeof toGlb>[0]) => toGlb({ POSITION: [3, new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0])], NORMAL: numbers(3), ...more }, [0, 1, 2]);
const DRAWN = { TEXCOORD_0: numbers(2), TEXCOORD_1: numbers(2) };
const PAINTED = { ...DRAWN, COLOR_0: [4, new Uint8Array(12)] as [4, Uint8Array<ArrayBuffer>] };
const MOVING = { ...PAINTED, _PART: numbers(2), _JOINT: numbers(3) };

/**
 * A speck of each surface that most of the picture is made of. With these, the graphics driver starts on their
 * shaders as soon as the page opens, and not only when the first house or car is there.
 */
export class Swatches {
  private models: Model[] = [];

  constructor(private readonly scene: Scene) {}

  async lay(): Promise<void> {
    const all = [
      { file: speck({ _FEATURE_ID_0: numbers(1), _FIT_A: numbers(4), _FIT_B: numbers(4), _FIT_C: numbers(4) }), look: houseLook() },
      { file: speck(PAINTED), look: { customShader: thingShader() } },
      { file: speck({ ...DRAWN, TEXCOORD_2: numbers(2), TEXCOORD_3: numbers(2) }), look: roadLook() },
      { file: speck(MOVING), look: { customShader: Fleet.shader() } },
      { file: speck(MOVING), look: { customShader: Crowd.shader() } },
    ];
    const models = await Promise.all(all.map(({ file, look }) => stand(this.scene, { file, lon: 0, lat: 0, height: 0 }, look, () => false)));
    this.models = models.filter((model) => !!model);
  }

  /** To be called for every frame on the way to a place, and once at its end. They stay, so that nothing has to be prepared twice. */
  show(on: boolean): void {
    present(this.scene, this.models, on);
  }
}
