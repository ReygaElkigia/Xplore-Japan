import {
  Cartesian2,
  Cartesian3,
  CesiumTerrainProvider,
  CesiumWidget,
  Color,
  Credit,
  DirectionalLight,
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

  const { scene, clock } = widget;
  // Late morning in Japan, so facades are lit and shadows stay short.
  clock.currentTime = JulianDate.fromIso8601("2026-04-10T01:30:00Z");
  clock.shouldAnimate = false;
  scene.globe.baseColor = Color.fromCssColorString("#bebebe");
  scene.globe.depthTestAgainstTerrain = true;
  // Slightly coarser hills in the distance, so the ground nearby arrives sooner.
  scene.globe.maximumScreenSpaceError = 3;
  scene.screenSpaceCameraController.enableCollisionDetection = true;
  scene.screenSpaceCameraController.minimumZoomDistance = 150;
  scene.light = new DirectionalLight({
    direction: Cartesian3.normalize(new Cartesian3(0.62, -0.1, -0.78), new Cartesian3()),
    intensity: 2.2,
  });
  return { widget, streetImagery, overview, satellite };
}
