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

const JAPAN = Rectangle.fromDegrees(122, 20, 154, 46);

const link = (href: string, text: string) =>
  new Credit(`<a href="${href}" target="_blank" rel="noopener">${text}</a>`, true);

export interface World {
  widget: CesiumWidget;
  /** High-resolution aerial photos, only worth loading at street level. */
  streetImagery: ImageryLayer;
  /** Clean basemap for the zoomed-out view, where satellite photos are patchy. */
  overview: ImageryLayer[];
  satellite: ImageryLayer;
}

export async function createWorld(container: HTMLElement, credits: HTMLElement): Promise<World> {
  const gsi = new UrlTemplateImageryProvider({
    url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
    minimumLevel: 2,
    maximumLevel: 18,
    rectangle: JAPAN,
    credit: link("https://maps.gsi.go.jp/development/ichiran.html", "GSI Japan (地理院タイル)"),
  });
  const ortho = new UrlTemplateImageryProvider({
    url: "https://tile.plateauview.mlit.go.jp/tiles/ortho-all/{z}/{x}/{y}.webp",
    maximumLevel: 20,
    rectangle: JAPAN,
    credit: link("https://www.mlit.go.jp/plateau/", "Project PLATEAU, MLIT (CC BY 4.0)"),
  });

  const satellite = new ImageryLayer(gsi);
  const widget = new CesiumWidget(container, {
    baseLayer: satellite,
    terrainProvider: await CesiumTerrainProvider.fromUrl("https://tile.plateauview.mlit.go.jp/terrain", {
      requestVertexNormals: true,
    }),
    creditContainer: credits,
    msaaSamples: 2,
    scene3DOnly: true,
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
  const streetImagery = widget.scene.imageryLayers.addImageryProvider(ortho);
  streetImagery.show = false;
  // The Kyoto photos in this set are infrared, with red trees. Use GSI's there.
  streetImagery.cutoutRectangle = Rectangle.fromDegrees(135.55, 34.87, 135.88, 35.33);

  // Every pixel of the screen, also when Windows scales the desktop to 125%.
  widget.useBrowserRecommendedResolution = false;
  const { scene, clock } = widget;
  // A spring morning in Japan: high enough to reach the streets, low enough for shadows.
  clock.currentTime = JulianDate.fromIso8601("2026-04-10T00:20:00Z");
  clock.shouldAnimate = false;
  scene.globe.baseColor = Color.fromCssColorString("#bebebe");
  scene.globe.depthTestAgainstTerrain = true;
  // Keeps the ground behind the player, instead of fetching it again on every turn.
  scene.globe.tileCacheSize = 1200;
  scene.screenSpaceCameraController.enableCollisionDetection = true;
  scene.screenSpaceCameraController.minimumZoomDistance = 150;
  // The air on foot has its own look, see atmosphere.ts.
  scene.fog.renderable = false;
  // Still used to draw the ground coarser far away, where haze hides it.
  scene.fog.density = 0.003;
  scene.fog.screenSpaceErrorFactor = 6;
  const { shadowMap } = scene;
  shadowMap.enabled = false;
  shadowMap.softShadows = true;
  shadowMap.size = 2048;
  shadowMap.maximumDistance = 220;
  shadowMap.darkness = 0;
  shadowMap.fadingEnabled = false;
  return { widget, streetImagery, overview, satellite };
}
