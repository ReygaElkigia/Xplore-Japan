import { Sampler, type Scene, Texture, TextureMagnificationFilter, TextureMinificationFilter, WebGLConstants } from "cesium";
import large from "./art/posters.webp";
import small from "./art/posters-small.webp";
import boards from "./art/signs.webp";
import films from "./art/screens.webp";
import { paintFronts } from "./fronts";
import { paintRooms } from "./interiors";
import { paintCounter } from "./counter";
import { fileFrom } from "./patience";
import { release } from "./pen";
import { putAway } from "./portraits";
import { shared } from "./shared";
import { fitting, memory } from "./sheet";
import { paintSigns } from "./signs";

let painted: Promise<void> | undefined;
/** The posters and the signs of shops on their way, and on the graphics chip. */
let sent: Promise<(Blob | undefined)[]> | undefined;
let hung: Promise<void> | undefined;
/** The same for what large screens show. */
let shown: Promise<void> | undefined;
/** Nobody waits for them longer than so many milliseconds. They come later, then. */
const PATIENCE = 9_000;
/** Where they can not be had, as the line dropped for long, one asks again after so many. */
const LATER = 20_000;
const patiently = (work: Promise<void>) => Promise.race([work, new Promise<void>((r) => setTimeout(r, PATIENCE))]);

/** Begins to load the posters and the signs, which are not painted here. */
export const orderPosters = (): Promise<(Blob | undefined)[]> => (sent ??= Promise.all([memory.little ? small : large, boards].map((url) => fileFrom(url))));

/**
 * Paints the pictures that all buildings and streets use: signs, fronts, and shops from the inside.
 * Each goes to the graphics chip once, however many shaders read it.
 */
export async function sharePictures(scene: Scene): Promise<void> {
  hung ??= hangPosters(scene);
  await (painted ??= share(scene));
  await patiently(hung);
  shared.signs ??= fromCanvas(scene, paintSigns());
}

/** What the large screens at famous places show. It is loaded for the first of these places. */
export const shareScreens = (scene: Scene): Promise<void> => patiently((shown ??= hangScreens(scene)));

async function hangScreens(scene: Scene): Promise<void> {
  try {
    const picture = await createImageBitmap((await fileFrom(films))!);
    const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
    canvas.getContext("2d")!.drawImage(picture, 0, 0);
    picture.close();
    shared.screens = fromCanvas(scene, canvas);
  } catch (err) {
    console.warn("Could not load what the large screens show", err);
    setTimeout(() => (shown = hangScreens(scene)), LATER);
  }
}

async function hangPosters(scene: Scene): Promise<void> {
  try {
    const files = await orderPosters();
    const [posters, signs] = await Promise.all(files.map((file) => createImageBitmap(file!)));
    shared.art = withMipmaps(scene, posters, false);
    const bare = shared.signs;
    shared.signs = fromCanvas(scene, paintSigns(signs));
    bare?.destroy();
    for (const picture of [posters, signs]) picture.close();
  } catch (err) {
    console.warn("Could not load the posters and signs", err);
    sent = undefined;
    setTimeout(() => (hung = hangPosters(scene)), LATER);
  }
}

async function share(scene: Scene): Promise<void> {
  const rest = () => new Promise((r) => setTimeout(r));
  shared.grain = grain(scene);
  shared.counter = fromCanvas(scene, paintCounter(), true);
  putAway();
  await rest();
  shared.inside = fromCanvas(scene, await paintRooms(rest));
  const { width, height, pixels } = fitting(await paintFronts(rest));
  shared.fronts = withMipmaps(scene, { width, height, arrayBufferView: pixels }, false);
}

function withMipmaps(scene: Scene, source: HTMLCanvasElement | ImageBitmap | { width: number; height: number; arrayBufferView: Uint8Array }, flipY: boolean, preMultiplyAlpha = false): Texture {
  const sampler = new Sampler({
    minificationFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
    magnificationFilter: TextureMagnificationFilter.LINEAR,
    maximumAnisotropy: 8,
  });
  const texture = new Texture({ context: scene.context, source, flipY, preMultiplyAlpha, sampler });
  texture.generateMipmap();
  return texture;
}

/** With `cut`, parts of it are clear, and its colours are multiplied by how much of them is there. */
function fromCanvas(scene: Scene, canvas: HTMLCanvasElement, cut = false): Texture {
  let source = canvas;
  if (memory.little) {
    source = Object.assign(document.createElement("canvas"), { width: canvas.width / 2, height: canvas.height / 2 });
    source.getContext("2d")!.drawImage(canvas, 0, 0, source.width, source.height);
  }
  const texture = withMipmaps(scene, source, true, cut);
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
