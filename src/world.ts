import { CesiumTerrainProvider, CesiumWidget, Color, Credit, type ImageryLayer, Rectangle, Resource } from "cesium";
import { PaintedGround } from "./ground";
import { Land } from "./land";
import { patiently } from "./patience";

const JAPAN = Rectangle.fromDegrees(122, 20, 154, 46);

export const GSI = { href: "https://maps.gsi.go.jp/development/ichiran.html", text: "GSI Japan (地理院タイル)" };
export const PLATEAU = { href: "https://www.mlit.go.jp/plateau/", text: "Project PLATEAU, MLIT (CC BY 4.0)" };
const credit = ({ href, text }: typeof GSI) => new Credit(`<a href="${href}" target="_blank" rel="noopener">${text}</a>`, true);

/** What Cesium asks for comes through here, too. */
const { _Implementations: ways } = Resource;
const { loadWithXhr } = ways;
ways.loadWithXhr = (...request) => patiently(() => loadWithXhr(...request) as XMLHttpRequest | undefined);

export interface World {
  widget: CesiumWidget;
  /** Roads, grass and water painted in the browser. */
  painted: ImageryLayer;
  land: Land;
}

export async function createWorld(container: HTMLElement, credits: HTMLElement): Promise<World> {
  const terrainProvider = await CesiumTerrainProvider.fromUrl("https://tile.plateauview.mlit.go.jp/terrain", { requestVertexNormals: true });
  const land = new Land(terrainProvider);
  const widget = new CesiumWidget(container, {
    baseLayer: false,
    terrainProvider,
    creditContainer: credits,
    msaaSamples: 2,
    // All is drawn into pictures of their own, and only the finished one onto the page. If that had smooth edges and
    // depths as well, they would take a tenth of the time of the chip and a lot of its memory, and nobody would see it.
    contextOptions: { webgl: { alpha: false, antialias: false, depth: false, stencil: false } },
    scene3DOnly: true,
    // Blending see-through things in any order takes one more picture, and wipes out what
    // the ground says about how much it mirrors. Nothing here needs it.
    orderIndependentTranslucency: false,
    showRenderLoopErrors: false,
  });
  const { scene, clock } = widget;
  const painted = scene.imageryLayers.addImageryProvider(new PaintedGround(JAPAN));
  for (const source of [GSI, PLATEAU]) widget.creditDisplay.addStaticCredit(credit(source));

  // Every pixel of the screen, also when Windows scales the desktop to 125%.
  widget.useBrowserRecommendedResolution = false;
  clock.shouldAnimate = false;
  const { globe, screenSpaceCameraController: controls } = scene;
  globe.baseColor = Color.fromCssColorString("#bebebe");
  globe.depthTestAgainstTerrain = true;
  // The painted tiles are twice as fine as photos, so coarser ground will do.
  globe.maximumScreenSpaceError = 4;
  // While a place loads, the camera may be below a rough piece of ground. To make that darker would take every shader twice.
  globe.undergroundColor = Color.TRANSPARENT;
  // Keeps the ground behind the player, instead of fetching it again on every turn.
  globe.tileCacheSize = 1200;
  // The player moves the camera, and nothing else does. Nothing comes from Cesium's own kinds of data either.
  controls.enableInputs = controls.enableCollisionDetection = false;
  Object.assign(controls, { update: () => {} });
  widget.dataSourceDisplay.update = () => true;
  // The air has its own look, see atmosphere.ts.
  scene.fog.renderable = false;
  return { widget, painted, land };
}
