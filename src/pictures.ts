import { Sampler, type Scene, Texture, TextureMagnificationFilter, TextureMinificationFilter, WebGLConstants } from "cesium";
import { paintFronts } from "./fronts";
import { paintRooms } from "./interiors";
import { release } from "./pen";
import { shared } from "./shared";
import { fitting, memory } from "./sheet";
import { paintSigns } from "./signs";

let painted: Promise<void> | undefined;

/**
 * Paints the pictures that all buildings and streets use: signs, fronts, and shops from the inside.
 * Each goes to the graphics chip once, however many shaders read it.
 */
export const sharePictures = (scene: Scene): Promise<void> => (painted ??= share(scene));

async function share(scene: Scene): Promise<void> {
  const rest = () => new Promise((r) => setTimeout(r));
  shared.grain = grain(scene);
  shared.signs = fromCanvas(scene, paintSigns());
  await rest();
  shared.inside = fromCanvas(scene, await paintRooms(rest));
  const { width, height, pixels } = fitting(await paintFronts(rest));
  shared.fronts = withMipmaps(scene, { width, height, arrayBufferView: pixels }, false);
}

function withMipmaps(scene: Scene, source: HTMLCanvasElement | { width: number; height: number; arrayBufferView: Uint8Array }, flipY: boolean): Texture {
  const sampler = new Sampler({
    minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
    magnificationFilter: TextureMagnificationFilter.LINEAR,
    maximumAnisotropy: 8,
  });
  const texture = new Texture({ context: scene.context, source, flipY, sampler });
  texture.generateMipmap();
  return texture;
}

function fromCanvas(scene: Scene, canvas: HTMLCanvasElement): Texture {
  let source = canvas;
  if (memory.little) {
    source = Object.assign(document.createElement("canvas"), { width: canvas.width / 2, height: canvas.height / 2 });
    source.getContext("2d")!.drawImage(canvas, 0, 0, source.width, source.height);
  }
  const texture = withMipmaps(scene, source, true);
  release(canvas, source);
  return texture;
}

/** Two pictures of plain noise, each with its next layer beside it, see noise2 in shaders.ts. */
function grain(scene: Scene): Texture {
  const size = 256;
  const random = Uint8Array.from({ length: size * size * 2 }, () => Math.random() * 256);
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const here = y * size + x;
      const next = ((y + 239) % size) * size + ((x + 37) % size);
      pixels.set([random[here], random[next], random[size * size + here], random[size * size + next]], here * 4);
    }
  const sampler = new Sampler({
    wrapS: WebGLConstants.REPEAT,
    wrapT: WebGLConstants.REPEAT,
    minificationFilter: TextureMinificationFilter.LINEAR,
    magnificationFilter: TextureMagnificationFilter.LINEAR,
  });
  return new Texture({ context: scene.context, source: { width: size, height: size, arrayBufferView: pixels }, flipY: false, sampler });
}
