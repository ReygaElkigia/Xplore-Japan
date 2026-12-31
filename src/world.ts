import {
  Cartesian2,
  CesiumTerrainProvider,
  CesiumWidget,
  Color,
  Credit,
  DiscardMissingTileImagePolicy,
  ImageryLayer,
  JulianDate,
  Rectangle,
  UrlTemplateImageryProvider,
} from "cesium";
import { PaintedGround } from "./ground";
import { Land } from "./land";

const JAPAN = Rectangle.fromDegrees(122, 20, 154, 46);

const link = (href: string, text: string) =>
  new Credit(`<a href="${href}" target="_blank" rel="noopener">${text}</a>`, true);

export interface World {
  widget: CesiumWidget;
  /** Roads, grass and water painted in the browser, for the view on foot. */
  painted: ImageryLayer;
  /** Clean basemap for the zoomed-out view, where satellite photos are patchy. */
  overview: ImageryLayer[];
  satellite: ImageryLayer;
  land: Land;
}

export async function createWorld(container: HTMLElement, credits: HTMLElement): Promise<World> {
  const gsi = new UrlTemplateImageryProvider({
    url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
    minimumLevel: 2,
    maximumLevel: 18,
    rectangle: JAPAN,
    credit: link("https://maps.gsi.go.jp/development/ichiran.html", "GSI Japan (地理院タイル)"),
  });

  const satellite = new ImageryLayer(gsi);
  const terrainProvider = await CesiumTerrainProvider.fromUrl("https://tile.plateauview.mlit.go.jp/terrain", { requestVertexNormals: true });
  const land = new Land(terrainProvider);
  const widget = new CesiumWidget(container, {
    baseLayer: satellite,
    terrainProvider,
    creditContainer: credits,
    msaaSamples: 2,
    scene3DOnly: true,
    // Blending see-through things in any order takes one more picture, and wipes out what
    // the ground says about how much it mirrors. Nothing here needs it.
    orderIndependentTranslucency: false,
    showRenderLoopErrors: false,
  });

  // Over the mainland the source has blank white tiles instead of sea, so the
  // basemap is drawn in two parts that leave the mainland out.
  const overview = [
    Rectangle.fromDegrees(122.5, 20, 154, 40.9799),
    Rectangle.fromDegrees(135, 40.9799, 154, 46),
  ].map((rectangle) =>
    widget.scene.imageryLayers.addImageryProvider(
      new UrlTemplateImageryProvider({
        url: "https://tile.plateauview.mlit.go.jp/tiles/light-map/{z}/{x}/{y}.png",
        minimumLevel: 5,
        maximumLevel: 12,
        rectangle,
        // The same goes for the open Pacific: skip tiles that match this blank one.
        tileDiscardPolicy: new DiscardMissingTileImagePolicy({
          missingImageUrl: "https://tile.plateauview.mlit.go.jp/tiles/light-map/5/29/12.png",
          pixelsToCheck: [16, 64, 128, 192, 240].flatMap((x) => [16, 64, 128, 192, 240].map((y) => new Cartesian2(x, y))),
        }),
      }),
    ),
  );
  const painted = widget.scene.imageryLayers.addImageryProvider(new PaintedGround(JAPAN));
  painted.show = false;
  widget.creditDisplay.addStaticCredit(link("https://maps.gsi.go.jp/development/ichiran.html", "GSI Japan (地理院タイル)"));
  widget.creditDisplay.addStaticCredit(link("https://www.mlit.go.jp/plateau/", "Project PLATEAU, MLIT (CC BY 4.0)"));

  // Every pixel of the screen, also when Windows scales the desktop to 125%.
  widget.useBrowserRecommendedResolution = false;
  const { scene, clock } = widget;
  // A spring morning in Japan: high enough to reach the streets, low enough for shadows.
  clock.currentTime = JulianDate.fromIso8601("2026-04-10T00:20:00Z");
  clock.shouldAnimate = false;
  scene.globe.baseColor = Color.fromCssColorString("#bebebe");
  scene.globe.depthTestAgainstTerrain = true;
  // While a place loads, the camera may be below a rough piece of ground. To make that darker would take every shader twice.
  scene.globe.undergroundColor = Color.TRANSPARENT;
  // Keeps the ground behind the player, instead of fetching it again on every turn.
  scene.globe.tileCacheSize = 1200;
  scene.screenSpaceCameraController.enableCollisionDetection = true;
  scene.screenSpaceCameraController.minimumZoomDistance = 150;
  // The air on foot has its own look, see atmosphere.ts.
  scene.fog.renderable = false;
  const { shadowMap } = scene;
  shadowMap.enabled = false;
  shadowMap.softShadows = true;
  shadowMap.size = 2048;
  shadowMap.maximumDistance = 140;
  shadowMap.darkness = 0;
  shadowMap.fadingEnabled = false;
  return { widget, painted, overview, satellite, land };
}
