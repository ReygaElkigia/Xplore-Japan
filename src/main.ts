import "@fontsource-variable/overpass";
import "./style.css";
import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Math as CesiumMath,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  SceneTransforms,
} from "cesium";
import { Atmosphere } from "./atmosphere";
import { WalkInput } from "./input";
import { Landmarks } from "./landmarks";
import { Markers } from "./markers";
import { Minimap } from "./minimap";
import { setupPanel } from "./panel";
import { type Place, PLACES } from "./places";
import { castSunShadows, GROUND, setCityStyle, setGround, shareShaders } from "./shaders";
import { Street } from "./street";
import { CityStreamer } from "./streaming";
import { Quality } from "./quality";
import { detectDevice, SettingsMenu } from "./settings";
import { Walker } from "./walker";
import { prepareTextures } from "./textures";
import { createWorld } from "./world";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const describe = (hasBuildings: boolean) =>
  hasBuildings ? "This area has 3D buildings." : "Terrain only. No 3D buildings here.";

interface Destination {
  lon: number;
  lat: number;
  heading: number;
  place?: Place;
}

async function start(): Promise<void> {
  prepareTextures();
  castSunShadows();
  shareShaders();
  const { widget, painted, overview, satellite, land } = await createWorld($("view"), $("credits"));
  const { scene, camera } = widget;
  // Without this the picture would just freeze.
  scene.renderError.addEventListener((_: unknown, err: unknown) => fail(err));
  const city = await CityStreamer.create(scene);
  land.leaveBridges(city.bridges);
  const input = new WalkInput(scene.canvas, $("stick"));
  const walker = new Walker(scene, input);
  const atmosphere = new Atmosphere(scene);
  const menu = new SettingsMenu(detectDevice(scene.canvas), () => {
    quality.apply();
    input.speed = menu.value.look;
    if (here.set) see(here.view);
    street.reach = menu.options.street;
  });
  input.speed = menu.value.look;
  /** The view that a place asks for by itself, such as one from which you see a tower. */
  const here = { set: false, view: 0 };
  /** Shows as much of the surroundings as the settings and the place ask for. */
  const see = (own: number) => {
    const range = Math.max(own, menu.options.view);
    city.range = Math.min(range, 1_000);
    walker.see(range);
    atmosphere.view = range;
    return range;
  };
  const quality = new Quality(widget, atmosphere, menu);
  const street = new Street(scene, land);
  const landmarks = new Landmarks(scene, land);
  const minimap = new Minimap($("minimap"), $("compass"));
  const markers = new Markers(scene, $("markers"), (p) => go(p));
  if (import.meta.env.DEV) Object.assign(window, { xplore: { scene, city, street, landmarks, menu, quality, walker, atmosphere, widget } });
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
    here.set = false;
    street.clear();
    walker.exit();
    atmosphere.exit();
    quality.sharp();
    scene.screenSpaceCameraController.enableInputs = true;
    city.clear();
    landmarks.exit();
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
    // Without buildings the view is the attraction, and light enough to show it all.
    Object.assign(here, { set: true, view: place?.view ?? (city.hasBuildings(lon, lat) ? 0 : 8_000) });
    const range = Math.max(here.view, menu.options.view);
    // Tiles already loaded may hold buildings that a model replaces here.
    city.clear();
    city.range = Math.min(range, 1_000);
    city.leaveOut(...Landmarks.replaced(lon, lat));
    const shops = place?.shops ?? 1;
    setCityStyle({ shops, timberTo: place?.timber ?? 0 });
    setMode("travel");
    $("loading-title").textContent = place ? `On the way to ${place.name}` : "On the way";
    $("loading-ja").textContent = place?.ja ?? "";
    $("loading-start").hidden = true;
    progress(0, "Finding the ground");
    $("loading-cancel").focus();
    scene.screenSpaceCameraController.enableInputs = false;

    // Leave the map at once, so that it stops asking for tiles of all Japan.
    camera.cancelFlight();
    camera.setView({ destination: Cartesian3.fromDegrees(lon, lat, 2_000), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } });
    city.update(lon, lat);
    street.clear();
    street.reach = menu.options.street;
    street.style = { old: (place?.timber ?? 0) > 0, shops, lamps: !city.has("frn", lon, lat), trees: !city.has("veg", lon, lat) };
    const [spots] = await Promise.all([
      land.sample(Walker.spotsAround(lon, lat)),
      landmarks.enter(lon, lat),
    ]);
    if (cancelled()) return;
    let startNow = false;
    $("loading-start").onclick = () => (startNow = true);
    const slow = setTimeout(() => mine === trip && ($("loading-start").hidden = false), 15_000);
    const stop = () => cancelled() || startNow;

    // First load the city around the exact point, in all directions at once.
    walker.enter(range);
    walker.place(lon, lat, spots[0].height, heading);
    // Nobody sees these frames, so they can be small. Which tiles get loaded does not depend on the resolution.
    widget.resolutionScale = 0.15;
    await settled(0, 0.6, "Loading the city", 22_000, stop);
    // After a cancel the map is back, and must keep its own camera and light.
    if (cancelled()) return clearTimeout(slow);
    // Now it is clear which spots have open sky. Look in every direction from
    // there, so that nothing is left to appear once you start walking.
    walker.placeInOpen(spots, heading);
    walker.faceOpenView();
    const facing = walker.heading;
    atmosphere.enter(camera.positionWC, range);
    start = { lon: walker.lon, lat: walker.lat, height: walker.height };
    await learnGround(walker.lon, walker.lat);
    if (cancelled()) return clearTimeout(slow);
    for (let i = 1; i <= 4; i++) {
      walker.face(facing + i * 90);
      await settled(0.5 + i * 0.1, 0.6 + i * 0.1, "Adding street detail", 4_000, stop);
      if (cancelled()) return clearTimeout(slow);
    }
    walker.face(facing);
    walker.tilt(place?.tilt ?? 2);
    clearTimeout(slow);
    if (cancelled()) return;
    quality.reset();
    // The first frames compile the shaders for the full picture.
    await wait(400);
    if (cancelled()) return;

    $("place-name").textContent = place?.name ?? "Your own route";
    $("place-ja").textContent = place?.ja ?? "";
    $("place-about").textContent = place?.about ?? describe(city.hasBuildings(lon, lat));
    $("notice").hidden = city.failures === 0;
    $("notice").textContent = "Some 3D data did not load. Go back to the map and try again.";
    setMode("walk");
    scene.canvas.focus();
  }

  /** Where the shaders know the height of the ground, seen from the spot of arrival. */
  let start = { lon: 0, lat: 0, height: 0 };
  let known = { lon: 0, lat: 0 };
  async function learnGround(lon: number, lat: number): Promise<void> {
    known = { lon, lat };
    const { cells, step } = GROUND;
    const [perLon, perLat] = [111_320 * Math.cos(CesiumMath.toRadians(start.lat)), 110_950];
    const east = Math.round((lon - start.lon) * perLon - (cells * step) / 2);
    const north = Math.round((lat - start.lat) * perLat - (cells * step) / 2);
    const points: number[] = [];
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) points.push(start.lon + (east + i * step) / perLon, start.lat + (north + j * step) / perLat);
    const from = start;
    const heights = await land.heights(points).catch(() => null);
    if (heights && from === start) setGround(heights.map((h) => (Number.isNaN(h) ? 0 : h - from.height)), east, north);
  }

  const progress = (share: number, note: string) => {
    $("loading-note").textContent = note;
    $<HTMLProgressElement>("loading-bar").value = share;
  };

  /** Waits until everything in view has arrived, while the bar goes from one share to the next. */
  async function settled(from: number, to: number, note: string, limit: number, stop: () => boolean): Promise<void> {
    const start = performance.now();
    let most = 1;
    let done = 0;
    let calm = 0;
    while (calm < 4 && !stop() && performance.now() - start < limit) {
      await wait(80);
      street.update(walker.lon, walker.lat);
      const left = city.pending + (scene.globe.tilesLoaded ? 0 : 3) + (landmarks.ready ? 0 : 1) + (street.ready ? 0 : 1);
      most = Math.max(most, left);
      done = Math.max(done, 1 - left / most);
      if (!stop()) progress(from + (to - from) * done, note);
      calm = left === 0 && city.ready ? calm + 1 : 0;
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
    if (e.code === "KeyO" && mode() === "walk" && !e.ctrlKey && !e.metaKey && !e.altKey) menu.open();
  });

  quality.sharp();
  quality.apply();
  scene.postRender.addEventListener(() => quality.count());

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
    painted.show = mode() !== "map";
    satellite.show = mode() === "map";
    // The painted tiles are twice as fine as photos, so coarser ground will do.
    scene.globe.maximumScreenSpaceError = mode() === "map" ? 2 : 4;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    atmosphere.update();
    city.lookAround(mode() !== "map");
    if (mode() === "walk") {
      walker.update(dt);
      quality.update(dt);
      if (now - slowTick > 100) {
        slowTick = now;
        city.update(walker.lon, walker.lat);
        if (Math.hypot((walker.lon - known.lon) * 0.82, walker.lat - known.lat) * 111_000 > 90) void learnGround(walker.lon, walker.lat);
        street.update(walker.lon, walker.lat);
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

function fail(err: unknown): void {
  console.error(err);
  if (document.getElementById("fatal")) return;
  const box = document.createElement("div");
  box.id = "fatal";
  box.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent = "The 3D map stopped working. Check your connection, and that your browser has WebGL turned on.";
  const retry = Object.assign(document.createElement("button"), { className: "button", textContent: "Try again", onclick: () => location.reload() });
  box.append(text, retry);
  document.body.append(box);
}

start().catch(fail);
