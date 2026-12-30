import "@fontsource-variable/overpass";
import "./style.css";
import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Math as CesiumMath,
  sampleTerrainMostDetailed,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  SceneTransforms,
} from "cesium";
import { WalkInput } from "./input";
import { Markers } from "./markers";
import { Minimap } from "./minimap";
import { setupPanel } from "./panel";
import { type Place, PLACES } from "./places";
import { CityStreamer } from "./streaming";
import { AdaptiveQuality } from "./quality";
import { Walker } from "./walker";
import { limitTextureSize } from "./textures";
import { createWorld } from "./world";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const describe = (hasBuildings: boolean) =>
  hasBuildings ? "This area has 3D buildings." : "Terrain and aerial photos only. No 3D buildings here.";

interface Destination {
  lon: number;
  lat: number;
  heading: number;
  place?: Place;
}

async function start(): Promise<void> {
  limitTextureSize();
  const { widget, streetImagery, overview, satellite } = await createWorld($("view"), $("credits"));
  const { scene, camera } = widget;
  const city = await CityStreamer.create(scene);
  const input = new WalkInput(scene.canvas, $("stick"));
  const walker = new Walker(scene, input);
  const quality = new AdaptiveQuality(widget);
  const minimap = new Minimap($("minimap"), $("compass"));
  const markers = new Markers(scene, $("markers"), (p) => go(p));
  if (import.meta.env.DEV) Object.assign(window, { xplore: { scene, city, walker } });
  let trip = 0; // Goes up with every trip, so a cancelled one knows to stop.

  const mode = () => document.body.dataset.mode as "map" | "travel" | "walk";
  const setMode = (next: "map" | "travel" | "walk") => {
    document.body.dataset.mode = next;
    $("loading").hidden = next !== "travel";
    $("drop").hidden = true;
    input.enabled = next === "walk";
    input.reset();
  };

  const viewJapan = (duration: number) => {
    // Leaves room for the panel: beside the map on wide screens, below it on phones.
    const wide = innerWidth > 720;
    camera.flyTo({
      destination: wide ? Cartesian3.fromDegrees(133.5, 36.6, 2_900_000) : Cartesian3.fromDegrees(136.5, 28.5, 4_600_000),
      duration,
    });
  };

  const showMap = (lon?: number, lat?: number) => {
    trip++;
    if (mode() === "walk") walker.exit();
    scene.screenSpaceCameraController.enableInputs = true;
    city.clear();
    setMode("map");
    history.replaceState(null, "", location.pathname + location.search);
    if (lon === undefined || lat === undefined) viewJapan(0);
    else camera.flyTo({ destination: Cartesian3.fromDegrees(lon, lat, 60_000), duration: 1.5 });
  };

  async function go(to: Destination | Place): Promise<void> {
    const place = "id" in to ? to : to.place;
    const { lon, lat, heading } = to;
    const mine = ++trip;
    const cancelled = () => mine !== trip;
    setMode("travel");
    $("loading-title").textContent = place ? `On the way to ${place.name}` : "On the way";
    $("loading-note").textContent = "Finding the ground";
    $("loading-cancel").focus();
    scene.screenSpaceCameraController.enableInputs = false;

    const spots = await sampleTerrainMostDetailed(scene.terrainProvider, Walker.spotsAround(lon, lat), true);
    if (cancelled()) return;
    const groundHeight = spots[0].height;

    city.update(lon, lat);
    $("loading-note").textContent = "Loading the city";
    await new Promise<void>((done) =>
      camera.flyTo({
        destination: Cartesian3.fromDegrees(lon, lat, groundHeight + 350),
        orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 3,
        complete: done,
        cancel: done,
      }),
    );
    await settled(8_000, cancelled);
    if (cancelled()) return;

    // Start on open ground, then wait again for the street-level view to sharpen.
    walker.enter();
    walker.placeInOpen(spots, heading);
    $("loading-note").textContent = "Adding street detail";
    await settled(12_000, cancelled, 25_000);
    if (cancelled()) {
      walker.exit();
      return;
    }

    walker.faceOpenView();

    $("place-name").textContent = place?.name ?? "Your own route";
    $("place-ja").textContent = place?.ja ?? "";
    $("place-about").textContent = place?.about ?? describe(city.hasBuildings(lon, lat));
    $("notice").hidden = city.failures === 0;
    $("notice").textContent = "Some 3D data did not load. Go back to the map and try again.";
    setMode("walk");
    scene.canvas.focus();
  }

  /**
   * Waits until the view has finished loading, or the time is up. The ground may
   * get longer than the city: missing facades are fine, a hole underfoot is not.
   */
  async function settled(limit: number, cancelled: () => boolean, groundLimit = limit): Promise<void> {
    const start = performance.now();
    let calm = 0;
    while (calm < 3 && !cancelled()) {
      await wait(200);
      const elapsed = performance.now() - start;
      const cityDone = city.ready || elapsed > limit;
      const groundDone = scene.globe.tilesLoaded || elapsed > groundLimit;
      calm = cityDone && groundDone ? calm + 1 : 0;
    }
  }

  const travel = (to: Destination | Place) =>
    go(to).catch((err) => {
      console.error(err);
      showMap(to.lon, to.lat);
    });

  // Map: pick a place, or any point.
  setupPanel((matches) => markers.show(matches), travel);
  $("leave").onclick = () => showMap(walker.lon, walker.lat);
  $("loading-cancel").onclick = () => {
    camera.cancelFlight();
    showMap();
  };
  $("zoom-in").onclick = () => camera.zoomIn(camera.positionCartographic.height * 0.4);
  $("zoom-out").onclick = () => camera.zoomOut(camera.positionCartographic.height * 0.6);

  let drop: { lon: number; lat: number; position: Cartesian3 } | null = null;
  new ScreenSpaceEventHandler(scene.canvas).setInputAction(({ position }: { position: Cartesian2 }) => {
    if (mode() !== "map") return;
    const ray = camera.getPickRay(position);
    const hit = ray && scene.globe.pick(ray, scene);
    drop = null;
    if (hit) {
      const c = Cartographic.fromCartesian(hit);
      drop = { lon: CesiumMath.toDegrees(c.longitude), lat: CesiumMath.toDegrees(c.latitude), position: hit };
      $("drop-detail").textContent = describe(city.hasBuildings(drop.lon, drop.lat));
    }
    $("drop").hidden = !drop;
  }, ScreenSpaceEventType.LEFT_CLICK);
  $("drop-go").onclick = () => drop && travel({ lon: drop.lon, lat: drop.lat, heading: 0 });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") $("drop").hidden = true;
  });

  // One loop for everything that follows the camera.
  let last = performance.now();
  let slowTick = 0;
  scene.preUpdate.addEventListener(() => {
    // Fades from the clean basemap to satellite photos on the way down.
    const fade = CesiumMath.clamp((camera.positionCartographic.height - 90_000) / 90_000, 0, 1);
    for (const layer of overview) {
      layer.alpha = fade;
      layer.show = fade > 0;
    }
    // Transparent rather than hidden: Cesium smears the lowest visible layer
    // across the rest of the globe, and that must not be the basemap.
    satellite.alpha = fade < 1 ? 1 : 0;
    streetImagery.show = fade === 0 && mode() !== "map";
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (mode() === "walk") {
      walker.update(dt);
      quality.update(dt);
      if (now - slowTick > 100) {
        slowTick = now;
        city.update(walker.lon, walker.lat);
        minimap.draw(walker.lon, walker.lat, walker.heading);
      }
    } else if (mode() === "map") {
      markers.update();
      const at = drop && !$("drop").hidden && SceneTransforms.worldToWindowCoordinates(scene, drop.position);
      if (at) {
        const x = CesiumMath.clamp(at.x - 110, 8, innerWidth - 228);
        $("drop").style.transform = `translate(${x}px, ${CesiumMath.clamp(at.y + 12, 8, innerHeight - 140)}px)`;
      }
    }
  });

  // The address remembers where you are, so a spot can be reloaded or shared.
  setInterval(() => {
    if (mode() !== "walk") return;
    history.replaceState(null, "", `#${walker.lat.toFixed(6)},${walker.lon.toFixed(6)},${Math.round(walker.heading)}`);
  }, 1500);

  viewJapan(0);
  const [lat, lon, heading] = location.hash.slice(1).split(",").map(Number);
  if (lat > 20 && lat < 46 && lon > 122 && lon < 154) {
    const near = PLACES.find((p) => Math.hypot(p.lat - lat, p.lon - lon) < 0.004);
    void travel({ lat, lon, heading: heading || 0, place: near });
  }
}

start().catch((err) => {
  console.error(err);
  const box = document.createElement("div");
  box.id = "fatal";
  box.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent = "The 3D map could not start. Check your connection, and that your browser has WebGL turned on.";
  const retry = Object.assign(document.createElement("button"), { className: "button", textContent: "Try again", onclick: () => location.reload() });
  box.append(text, retry);
  document.body.append(box);
});
