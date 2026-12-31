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
import { Climate } from "./climate";
import { DrawOrder } from "./draw-order";
import { WalkInput } from "./input";
import { metresPerDegree } from "./map-data";
import { Lamps } from "./lamps";
import { Landmarks } from "./landmarks";
import { Life } from "./life";
import { Markers } from "./markers";
import { Minimap } from "./minimap";
import { setupPanel } from "./panel";
import { chooseParts } from "./parts";
import { sharePictures } from "./pictures";
import { type Place, PLACES } from "./places";
import { shared, shareValues } from "./shared";
import { ShaderQueue } from "./shader-queue";
import { castSunShadows, GROUND, setArrival, setCityStyle, setGround, shareShaders } from "./shaders";
import { memory } from "./sheet";
import { Solid } from "./solid";
import { Street } from "./street";
import { CityStreamer } from "./streaming";
import { Quality } from "./quality";
import { Riverside } from "./riverside";
import { detectDevice, SettingsMenu } from "./settings";
import { Walker } from "./walker";
import { Woods } from "./woods";
import { prepareTextures } from "./textures";
import { prepareUnpacking } from "./unpacking";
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
  prepareUnpacking();
  shareValues();
  castSunShadows();
  shareShaders();
  const { widget, painted, overview, satellite, land } = await createWorld($("view"), $("credits"));
  const { scene, camera } = widget;
  // Cesium stops at the first error, and says nothing about one in our own work for a frame. One bad picture is
  // not the end, but a row of them is.
  let bad: number[] = [];
  const trouble = (err: unknown) => {
    const now = performance.now();
    bad = [...bad.filter((then) => now - then < 10_000), now];
    if (bad.length < 20) return console.error(err);
    widget.useDefaultRenderLoop = false;
    fail(err);
  };
  scene.renderError.removeEventListener(widget._onRenderError);
  scene.renderError.addEventListener((_: unknown, err: unknown) => trouble(err));
  const { render } = widget;
  widget.render = () => {
    try {
      render.call(widget);
    } catch (err) {
      trouble(err);
    }
  };
  scene.canvas.addEventListener("webglcontextlost", () => fail("The graphics chip was reset", "Your device's graphics chip was reset. Try again to go on from the same spot."));
  const city = await CityStreamer.create(scene);
  const input = new WalkInput(scene.canvas, $("stick"));
  const atmosphere = new Atmosphere(scene, widget.clock);
  const menu = new SettingsMenu(detectDevice(scene.canvas), () => {
    quality.apply();
    input.speed = menu.value.look;
    if (here.set) see(here.view);
    furnish();
    outside();
    // New cars and people take a moment to make, so that waits until a slider rests.
    clearTimeout(later);
    if (here.set) later = setTimeout(() => void populate(), 500);
  });
  let later: ReturnType<typeof setTimeout> | undefined;
  menu.hourNow = () => atmosphere.daylight.hour;
  memory.little = menu.device.tier === "low";
  input.speed = menu.value.look;
  /** The view that a place asks for by itself, such as one from which you see a tower. */
  const here = { set: false, view: 0 };
  let clock = "";
  /** Sets the clock, the season and the weather as the settings have them. */
  const outside = () => {
    const { pace, hour, weather, season } = menu.value;
    // Any other change must not turn a running clock back.
    if (clock !== (clock = `${pace} ${hour}`)) atmosphere.daylight.set(pace, hour);
    atmosphere.weather.choose(weather === "auto" ? undefined : weather);
    if (atmosphere.daylight.season === season) return;
    atmosphere.daylight.season = season;
    // Snow that lies there or falls belongs to the season before.
    if (here.set) atmosphere.weather.arrive(atmosphere.daylight);
  };
  outside();
  /** Trees can be seen further than what stands on the pavements. */
  const furnish = () => {
    street.reach = menu.options.street;
    woods.reach = menu.options.street * 1.5;
    riverside.reach = menu.options.view;
  };
  /** Shows as much of the surroundings as the settings and the place ask for. */
  const see = (own: number) => {
    const range = Math.max(own, menu.options.view);
    city.range = Math.min(range, 1_000);
    walker.see(range);
    atmosphere.view = range;
    return range;
  };
  const quality = new Quality(widget, atmosphere, menu);
  const drawOrder = new DrawOrder(scene);
  const shaders = new ShaderQueue(scene);
  chooseParts(scene);
  const lamps = new Lamps(scene, (lon, lat) => atmosphere.place(lon, lat));
  const street = new Street(scene, land, lamps);
  const woods = new Woods(scene, land);
  const riverside = new Riverside(scene, land, lamps);
  const landmarks = new Landmarks(scene, land, lamps);
  const solid = new Solid((at, metres) => [...city.around(at, metres), ...landmarks.around(at, metres), ...street.around(at, metres), ...riverside.around(at, metres)], () => city.changes);
  const walker = new Walker(scene, input, solid);
  const life = new Life(scene, land, () => atmosphere.daylight.climate.cold(atmosphere.daylight.day), solid);
  /** Makes the cars and people for a place, or for the present one after a change in the settings. */
  const populate = (...[place, near]: Parameters<Life["prepare"]>) => {
    const { cars, people } = menu.options;
    life.amount = { cars, people };
    return life.prepare(place, near);
  };
  street.stands = woods.stands = (name, what) => life.stands(name, what);
  walker.blocks = () => life.blocks(walker.lon, walker.lat);
  const minimap = new Minimap($("minimap"), $("compass"));
  const markers = new Markers(scene, $("markers"), (p) => go(p));
  if (import.meta.env.DEV) Object.assign(window, { xplore: { scene, city, street, woods, riverside, lamps, landmarks, life, menu, shared, quality, walker, atmosphere, widget, shaders, solid } });
  let trip = 0; // Goes up with every trip, so a cancelled one knows to stop.

  const mode = () => document.body.dataset.mode as "map" | "travel" | "walk";
  const setMode = (next: "map" | "travel" | "walk") => {
    document.body.dataset.mode = next;
    $("loading").hidden = next !== "travel";
    $("drop").hidden = true;
    input.enabled = next === "walk";
    input.reset();
    shaders.unseen = next === "travel";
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
    woods.clear();
    riverside.clear();
    lamps.clear();
    life.leave();
    solid.leave();
    drawOrder.walking = false;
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
    atmosphere.prepare();
    street.clear();
    woods.clear();
    riverside.clear();
    lamps.clear();
    life.leave();
    furnish();
    street.style = { old: (place?.timber ?? 0) > 0, shops };
    riverside.old = street.style.old;
    const [spots] = await Promise.all([land.sample(Walker.spotsAround(lon, lat)), sharePictures(scene)]);
    if (cancelled()) return;
    atmosphere.daylight.climate = new Climate(lon, lat, spots[0].height);
    // All this is made while the city loads. People are dressed for the cold up there.
    const meanwhile = Promise.all([life.choices(lon, lat, spots), landmarks.enter(lon, lat), populate({ folks: place?.folks, shops }, { lon, lat, height: spots[0].height })]);
    // Should it fail, that comes up where it is waited for.
    meanwhile.catch(() => {});
    let startNow = false;
    $("loading-start").onclick = () => (startNow = true);
    const slow = setTimeout(() => mine === trip && ($("loading-start").hidden = false), 15_000);
    const stop = () => cancelled() || startNow;

    // First load the city around the exact point, in all directions at once. The ground only
    // comes where one looks, so the view turns round meanwhile.
    walker.enter(range);
    drawOrder.walking = true;
    walker.place(lon, lat, spots[0].height, heading);
    setArrival(spots[0].height);
    solid.enter(Cartesian3.fromDegrees(lon, lat, spots[0].height));
    // Nobody sees these frames, so they can be small. Which tiles get loaded does not depend on the resolution.
    widget.resolutionScale = 0.15;
    await settled(0, 0.6, "Loading the city", 22_000, stop, heading);
    // After a cancel the map is back, and must keep its own camera and light.
    if (cancelled()) return clearTimeout(slow);
    const [choices] = await meanwhile;
    if (cancelled()) return clearTimeout(slow);
    // Now it is clear which spots have open sky. Look in every direction from
    // there, so that nothing is left to appear once you start walking.
    const exact = place?.exact && place.lat === lat && place.lon === lon;
    walker.placeInOpen(exact ? choices.slice(0, 1) : choices, heading, life.standing(lon, lat));
    walker.faceOpenView();
    const facing = walker.heading;
    atmosphere.enter(camera.positionWC, range, !!place?.view);
    start = { lon: walker.lon, lat: walker.lat, height: walker.height };
    life.enter(start);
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
    // The first frames ask for what only the full picture needs.
    await wait(300);
    await settled(1, 1, "Adding street detail", 4_000, stop);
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
    const [perLon, perLat] = metresPerDegree(start.lat);
    const east = Math.round((lon - start.lon) * perLon - (cells * step) / 2);
    const north = Math.round((lat - start.lat) * perLat - (cells * step) / 2);
    const points: number[] = [];
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) points.push(start.lon + (east + i * step) / perLon, start.lat + (north + j * step) / perLat);
    const from = start;
    const heights = await land.heights(points).catch(() => null);
    if (heights && from === start) setGround(scene, heights.map((h) => (Number.isNaN(h) ? 0 : h - from.height)), east, north);
  }

  const progress = (share: number, note: string) => {
    $("loading-note").textContent = note;
    $<HTMLProgressElement>("loading-bar").value = share;
  };

  /** Waits until everything in view has arrived, while the bar goes from one share to the next. With `turning`, looks to each side in turn, from there on. */
  async function settled(from: number, to: number, note: string, limit: number, stop: () => boolean, turning?: number): Promise<void> {
    const start = performance.now();
    let most = 1;
    let done = 0;
    let calm = 0;
    while (calm < 4 && !stop() && performance.now() - start < limit) {
      await wait(80);
      if (turning !== undefined && !stop()) walker.face(turning + 90 * Math.floor((performance.now() - start) / 500));
      street.update(walker.lon, walker.lat);
      woods.update(walker.lon, walker.lat);
      riverside.update(walker.lon, walker.lat);
      const left = city.pending + (scene.globe.tilesLoaded ? 0 : 3) + [landmarks, street, woods, riverside, life].filter(({ ready }) => !ready).length + shaders.left;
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
  const everyFrame = () => {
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
    city.lookAround(mode() !== "map");
    if (mode() === "walk") walker.update(dt);
    // The light follows the camera, so the camera moves first.
    atmosphere.update(dt);
    lamps.update();
    if (mode() !== "map") {
      try {
        life.update(dt, walker, city.range);
      } catch (err) {
        // The streets are worth a walk without cars and people, too.
        console.error(err);
        life.leave();
      }
    }
    if (mode() === "walk") {
      quality.update(dt);
      if (now - slowTick > 100) {
        slowTick = now;
        city.update(walker.lon, walker.lat);
        if (Math.hypot((walker.lon - known.lon) * 0.82, walker.lat - known.lat) * 111_000 > 90) void learnGround(walker.lon, walker.lat);
        street.update(walker.lon, walker.lat);
        woods.update(walker.lon, walker.lat);
        riverside.update(walker.lon, walker.lat);
        minimap.draw(walker.lon, walker.lat, walker.heading);
        const now_ = `${atmosphere.daylight.label} ${atmosphere.weather.label}`;
        if ($("clock").textContent !== now_) $("clock").textContent = now_;
      }
    } else if (mode() === "map") {
      markers.update();
      const at = drop && !$("drop").hidden && SceneTransforms.worldToWindowCoordinates(scene, drop.position);
      if (at) {
        const x = CesiumMath.clamp(at.x - 110, 8, innerWidth - 228);
        $("drop").style.transform = `translate(${x}px, ${CesiumMath.clamp(at.y + 12, 8, innerHeight - 140)}px)`;
      }
    }
  };
  // The picture can still be drawn when this goes wrong.
  scene.preUpdate.addEventListener(() => {
    try {
      everyFrame();
    } catch (err) {
      trouble(err);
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

  // Signs, shop windows, cars and clothes are the same everywhere. They are painted while one still
  // looks at the map, for whoever is going to walk.
  await wait(1200);
  await sharePictures(scene);
  await life.paint();
}

function fail(err: unknown, message = "The 3D map stopped working. Check your connection, and that your browser has WebGL turned on."): void {
  // Some errors come back with every frame.
  if (document.getElementById("fatal")) return;
  console.error(err);
  const box = document.createElement("div");
  box.id = "fatal";
  box.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent = message;
  const retry = Object.assign(document.createElement("button"), { className: "button", textContent: "Try again", onclick: () => location.reload() });
  box.append(text, retry);
  document.body.append(box);
}

start().catch(fail);
