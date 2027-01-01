import { Cartesian3, type PerspectiveFrustum } from "cesium";
import { Atmosphere } from "./atmosphere";
import { Body } from "./body";
import { Crowd } from "./crowd";
import { Climate } from "./climate";
import { DrawOrder } from "./draw-order";
import { Use } from "./handles";
import { Holding } from "./holding";
import { WalkInput } from "./input";
import { itemOf } from "./items";
import { Lamps } from "./lamps";
import { Landmarks } from "./landmarks";
import { Lens } from "./lens";
import { Life } from "./life";
import { isUnpaved, metresPerDegree } from "./map-data";
import { chooseParts } from "./parts";
import { sharePictures } from "./pictures";
import { Nearby } from "./nearby";
import { type Place, PLACES } from "./places";
import { Quality } from "./quality";
import { Screen } from "./screen";
import { Riverside } from "./riverside";
import type { SettingsMenu } from "./settings";
import { ShaderQueue } from "./shader-queue";
import { GROUND, setArrival, setCityStyle, setGround, shareShaders } from "./shaders";
import { ShadowMaps } from "./shadow-maps";
import { castSunShadows } from "./shadow-shader";
import { shared, shareValues } from "./shared";
import { memory } from "./sheet";
import { Solid } from "./solid";
import { Sound } from "./sound";
import { StampStand } from "./stamp-stand";
import { CityStreamer } from "./streaming";
import { Street } from "./street";
import { Swatches } from "./swatches";
import { prepareTextures } from "./textures";
import { prepareUnpacking } from "./unpacking";
import { Walker } from "./walker";
import { fitter } from "./wall-fitter";
import { nearestWater } from "./waters";
import { Woods } from "./woods";
import { createWorld } from "./world";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface Destination {
  lon: number;
  lat: number;
  heading: number;
  place?: Place;
}
/** What the world does: load a new place, show itself behind a menu, stand still, or let the player walk. */
export type Doing = "travel" | "show" | "pause" | "walk";

export type Stage = Awaited<ReturnType<typeof createStage>>;

/** Everything in 3D: the ground, the city and its streets, the light, and whoever is about, around the player. */
export async function createStage(on: { view: HTMLElement; credits: HTMLElement; stick: HTMLElement }, settings: SettingsMenu, broken: (err: unknown, message?: string) => void) {
  prepareTextures();
  prepareUnpacking();
  shareValues();
  castSunShadows();
  shareShaders();
  memory.little = settings.device.tier === "low";
  Crowd.early();
  const { widget, land } = await createWorld(on.view, on.credits);
  const { scene, camera } = widget;
  const input = new WalkInput(scene.canvas, on.stick);
  let doing: Doing = "travel";
  /** The player stands in a city that is there. */
  let arrived = false;

  // Cesium stops at the first error, and says nothing about one in our own work for a frame. One bad picture is
  // not the end, but a row of them is.
  let bad: number[] = [];
  let over = false;
  const trouble = (err: unknown) => {
    const now = performance.now();
    bad = [...bad.filter((then) => now - then < 10_000), now];
    if (bad.length < 20) return console.error(err);
    over = true;
    widget.useDefaultRenderLoop = false;
    broken(err);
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
  scene.canvas.addEventListener("webglcontextlost", () => broken("The graphics chip was reset", "Your device's graphics chip was reset. Try again to go on from the same spot."));

  const city = await CityStreamer.create(scene);
  const maps = new ShadowMaps(scene, city);
  const atmosphere = new Atmosphere(scene, widget.clock, maps);
  const page = new Screen(widget);
  const quality = new Quality(widget, page, atmosphere, settings);
  new DrawOrder(scene, city);
  const shaders = new ShaderQueue(scene);
  chooseParts(scene);
  const swatches = new Swatches(scene);
  swatches.lay().catch((err: unknown) => console.warn("Could not prepare the shaders early", err));
  const lamps = new Lamps(scene, (lon, lat) => atmosphere.place(lon, lat));
  const street = new Street(scene, land, lamps, city);
  const woods = new Woods(scene, land, city);
  const riverside = new Riverside(scene, land, lamps);
  const landmarks = new Landmarks(scene, land, lamps);
  const solid = new Solid((at, metres) => [...city.around(at, metres), ...landmarks.around(at, metres), ...street.around(at, metres), ...riverside.around(at, metres)], () => city.changes);
  const walker = new Walker(scene, input, solid);
  const body = new Body(scene);
  const holding = new Holding(scene);
  const onEarth = (at: [number, number, number]) => solid.world(at);
  const room = () => walker.room;
  const life = new Life(scene, land, () => atmosphere.daylight.climate.cold(atmosphere.daylight.day), solid, city);
  const nearby = new Nearby();
  const lens = new Lens();
  const sound = new Sound();
  holding.onSound = (name, after) => sound.play(name, { after });
  const stamps = new StampStand(scene, solid, life, lamps, nearby);
  woods.stands = (name, what) => life.stands(name, what);
  street.stands = (name, what) => {
    life.stands(name, what);
    nearby.set(name, what);
  };
  riverside.uses = landmarks.uses = (...what) => nearby.set(...what);
  walker.blocks = () => life.blocks(walker.lon, walker.lat);

  // ---- The settings
  settings.hourNow = () => atmosphere.daylight.hour;
  /** The view that a place asks for by itself, such as one from which you see a tower. */
  let own = 0;
  let clock = "";
  /** Sets the clock, the season and the weather as the settings have them. */
  const outside = () => {
    const { pace, hour, weather, season } = settings.value;
    // Any other change must not turn a running clock back.
    if (clock !== (clock = `${pace} ${hour}`)) atmosphere.daylight.set(pace, hour);
    atmosphere.weather.choose(weather === "auto" ? undefined : weather);
    if (atmosphere.daylight.season === season) return;
    atmosphere.daylight.season = season;
    // Snow that lies there or falls belongs to the season before.
    if (arrived) atmosphere.weather.arrive(atmosphere.daylight);
  };
  /** Trees can be seen further than what stands on the pavements. */
  const furnish = () => {
    street.reach = settings.options.street;
    woods.reach = settings.options.street * 1.5;
    riverside.reach = settings.options.view;
  };
  /** Shows as much of the surroundings as the settings and the place ask for. */
  const see = () => {
    const range = Math.max(own, settings.options.view);
    city.view = range;
    walker.see(range);
    walker.near = holding.near;
    atmosphere.view = range;
    return range;
  };
  /** Makes the cars and people for a place, or for the present one after a change in the settings. */
  const populate = (...[place, near]: Parameters<Life["prepare"]>) => {
    const { cars, people } = settings.options;
    life.amount = { cars, people };
    return life.prepare(place, near);
  };
  let later: ReturnType<typeof setTimeout> | undefined;
  const apply = () => {
    input.speed = settings.value.look;
    input.captures = settings.value.mouse === "move";
    sound.set(settings.value.volume, settings.value.sounds);
    quality.apply();
    see();
    furnish();
    outside();
  };
  settings.changed = () => {
    apply();
    // New cars and people take a moment to make, so that waits until a slider rests.
    clearTimeout(later);
    if (trip) later = setTimeout(() => void populate(), 500);
  };

  // ---- On the way
  /** Shows what gets the shaders ready, as long as nobody sees it. */
  const warm = (on: boolean) => {
    swatches.show(on);
    holding.warm(on);
  };
  let trip = 0; // Goes up with every trip, so that the one before knows to stop.
  let hurry = false;
  /** Something still has to load, and that goes on with every frame. */
  let loading = false;
  apply();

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

  const lookAfter = () => {
    street.update(walker.lon, walker.lat, !arrived);
    woods.update(walker.lon, walker.lat);
    riverside.update(walker.lon, walker.lat);
  };

  /** Once another frame is drawn, or half a second later if there is none. */
  const nextFrame = () =>
    new Promise<void>((go) => {
      const off = scene.postRender.addEventListener(() => {
        off();
        go();
      });
      setTimeout(go, 500);
    });

  /** Waits until everything in view has arrived, while the bar goes from one share to the next. With `turning`, looks to each side in turn, from there on. */
  async function settled(progress: (share: number) => void, from: number, to: number, limit: number, stop: () => boolean, turning?: number): Promise<void> {
    const start = performance.now();
    let most = 1;
    let done = 0;
    let calm = 0;
    // What is needed for a frame is asked for while it is drawn, or in the one after it.
    while (calm < 6 && !stop() && performance.now() - start < limit) {
      await nextFrame();
      if (turning !== undefined && !stop()) walker.face(turning + 90 * Math.floor((performance.now() - start) / 500));
      lookAfter();
      const left = city.pending + (scene.globe.tilesLoaded ? 0 : 3) + [landmarks, street, woods, riverside, life, stamps].filter(({ ready }) => !ready).length + shaders.left;
      most = Math.max(most, left);
      done = Math.max(done, 1 - left / most);
      if (!stop()) progress(from + (to - from) * done);
      calm = left === 0 && city.ready ? calm + 1 : 0;
    }
  }

  /** Brings the player to another place. Gives false when they changed their mind before they were there. */
  async function travel(to: Destination, report: (share: number) => void): Promise<boolean> {
    const mine = ++trip;
    arrived = hurry = false;
    doing = sound.doing = "travel";
    body.show = false;
    holding.lower();
    loading = true;
    run();
    try {
      return await load(to, report, () => mine !== trip);
    } finally {
      if (mine === trip) loading = false;
    }
  }
  async function load({ lon, lat, heading, place }: Destination, report: (share: number) => void, cancelled: () => boolean): Promise<boolean> {
    // Without buildings the view is the attraction, and light enough to show it all.
    own = place?.view ?? (city.hasBuildings(lon, lat) ? 0 : 8_000);
    // Tiles already loaded may hold buildings that a model replaces here.
    city.clear();
    const range = see();
    city.leaveOut(...Landmarks.replaced(lon, lat));
    const shops = place?.shops ?? 1;
    setCityStyle({ shops, timberTo: place?.timber ?? 0 });
    shaders.unseen = maps.restless = true;
    report(0.04);

    camera.setView({ destination: Cartesian3.fromDegrees(lon, lat, 2_000), orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } });
    fitter.enter(lon, lat);
    city.update(lon, lat);
    atmosphere.leave();
    atmosphere.prepare();
    street.clear();
    woods.clear();
    riverside.clear();
    lamps.clear();
    nearby.clear();
    stamps.clear();
    lens.clear();
    landmarks.exit();
    life.leave();
    solid.leave();
    furnish();
    street.style = { old: (place?.timber ?? 0) > 0, shops };
    riverside.old = street.style.old;
    const [spots] = await Promise.all([land.sample(Walker.spotsAround(lon, lat)), sharePictures(scene)]);
    if (cancelled()) return false;
    atmosphere.daylight.climate = new Climate(lon, lat, spots[0].height);
    // All this is made while the city loads. People are dressed for the cold up there.
    const meanwhile = Promise.all([life.choices(lon, lat, spots), landmarks.enter(lon, lat), populate({ folks: place?.folks, shops }, { lon, lat, height: spots[0].height })]);
    // Should it fail, that comes up where it is waited for.
    meanwhile.catch(() => {});
    // One can walk without a body, too.
    const dressed = Promise.all([body.build(), holding.build()]).catch((err: unknown) => console.error(err));
    const stop = () => cancelled() || hurry;

    // First load the city around the exact point, in all directions at once. The ground only
    // comes where one looks, so the view turns round meanwhile.
    walker.place(lon, lat, spots[0].height, heading);
    setArrival(spots[0].height);
    solid.enter(Cartesian3.fromDegrees(lon, lat, spots[0].height));
    // Nobody sees these frames, so they can be small. Which tiles get loaded does not depend on the resolution.
    page.set(0.15);
    await settled(report, 0.15, 0.9, 22_000, stop, heading);
    if (cancelled()) return false;
    const [choices] = await meanwhile;
    await dressed;
    if (cancelled()) return false;
    // Now it is clear which spots have open sky. Look in every direction from
    // there, so that nothing is left to appear once you start walking.
    const exact = place?.exact && place.lat === lat && place.lon === lon;
    walker.placeInOpen(exact ? choices.slice(0, 1) : choices, heading, life.standing(lon, lat));
    walker.faceOpenView();
    const facing = walker.heading;
    atmosphere.enter(camera.positionWC, range, !!place?.view);
    lamps.enter();
    start = { lon: walker.lon, lat: walker.lat, height: walker.height };
    life.enter(start);
    sound.enter(place);
    if (place) void stamps.enter(walker, place);
    await learnGround(walker.lon, walker.lat);
    if (cancelled()) return false;
    // All around once. A phone held upright shows less at a time, and may be turned sideways later.
    const { fov, aspectRatio } = camera.frustum as PerspectiveFrustum;
    const looks = Math.ceil(Math.PI / Math.atan(Math.tan(fov! / 2) * Math.min(1, aspectRatio!)));
    for (let i = 1; i <= looks; i++) {
      walker.face(facing + (i * 360) / looks);
      await settled(report, 0.9 + (0.1 * (i - 1)) / looks, 0.9 + (0.1 * i) / looks, 16_000 / looks, stop);
      if (cancelled()) return false;
    }
    solid.update(camera.positionWC, true);
    life.arrange();
    walker.face(facing);
    walker.tilt(place?.tilt ?? 2);
    quality.reset();
    body.enter(walker.going, walker.groundBelow);
    await settled(report, 1, 1, 4_000, stop);
    if (cancelled()) return false;
    shaders.unseen = maps.restless = false;
    warm(false);
    arrived = true;
    return true;
  }

  // ---- What one hears
  let water: Awaited<ReturnType<typeof nearestWater>>;
  let looked = 0;
  function listen(now: number): void {
    const { lon, lat, heading } = walker;
    const [perLon, perLat] = metresPerDegree(lat);
    const from = (one: { lon: number; lat: number }) => ({ x: (one.lon - lon) * perLon, y: (one.lat - lat) * perLat });
    if (now - looked > 700) {
      looked = now;
      nearestWater(lon, lat, 60).then((found) => (water = found), () => {});
    }
    const { climate, day } = atmosphere.daylight;
    sound.listen(life.listen(), {
      heading, day, climate,
      covered: holding.covered,
      gravel: isUnpaved(lon, lat) && !life.onRoad,
      water: water && { ...from(water), wide: water.wide },
      shops: () => nearby.around(lon, lat, 30).filter(({ use, extra }) => use === Use.shop && extra % 1 <= shared.shops).map(from),
    });
  }

  // ---- One loop for everything that follows the camera
  let last = performance.now();
  let slowTick = 0;
  /** What else wants to know, about ten times a second. */
  let onTick = () => {};
  const everyFrame = () => {
    const now = performance.now();
    const passed = (now - last) / 1000;
    const dt = doing === "pause" ? 0 : Math.min(0.1, passed);
    last = now;
    city.lookAround();
    // After a slow frame one goes on from where one was, instead of leaping ahead.
    if (doing === "walk") {
      const some = Math.min(dt, 0.05);
      walker.update(some);
      const { going } = walker;
      const grip = holding.update(some, going.view, going.pitch, body.gait, room);
      body.update(some, going, walker.groundBelow, onEarth, room, grip);
      if (grip) holding.follow(body.held);
      sound.step(body.gait);
      lens.update(some, holding.covered, going.pitch, body.gait.runs);
      walker.near = holding.near;
      Object.assign(walker.nod, body.nod);
    } else if (doing === "show") walker.sway(dt);
    else if (doing === "travel" && !arrived) warm(true);
    // The light follows the camera, so the camera moves first.
    atmosphere.update(dt);
    lamps.update();
    try {
      life.update(dt, walker, city.range);
    } catch (err) {
      // The streets are worth a walk without cars and people, too.
      console.error(err);
      life.leave();
    }
    if (doing === "walk") quality.update(passed);
    if (doing === "travel" || now - slowTick < 100) return;
    slowTick = now;
    city.update(walker.lon, walker.lat);
    if (Math.hypot((walker.lon - known.lon) * 0.82, walker.lat - known.lat) * 111_000 > 90) void learnGround(walker.lon, walker.lat);
    lookAfter();
    listen(now);
    onTick();
  };
  // The picture can still be drawn when this goes wrong.
  scene.preUpdate.addEventListener(() => {
    try {
      everyFrame();
    } catch (err) {
      trouble(err);
    }
  });
  scene.postRender.addEventListener(() => quality.count());

  let covered = false;
  /** Draws only what somebody can see, or what still has to load. */
  function run(): void {
    widget.useDefaultRenderLoop = doing !== "travel" && !covered && !over;
    quality.calm = doing === "show" || doing === "pause";
    if (loading) void rush();
  }
  let rushing = false;
  /**
   * Goes from frame to frame while something loads. Browsers give a page only one frame per second when
   * nothing on the screen changes, and behind a menu nothing does, so this does not wait for them.
   */
  async function rush(): Promise<void> {
    if (rushing) return;
    rushing = true;
    while (loading && !over) {
      widget.resize();
      widget.render();
      await wait(0);
    }
    rushing = false;
  }
  run();

  if (import.meta.env.DEV)
    Object.assign(window, {
      xplore: { scene, city, street, woods, riverside, lamps, landmarks, life, menu: settings, shared, quality, walker, atmosphere, widget, shaders, solid, input, body, holding, nearby, sound, stamps, travel, fitter, maps, PLACES, itemOf },
    });

  /** One looks through the camera, and not at one's own hands. */
  let bodyless = false;
  const showBody = () => (body.show = doing !== "show" && doing !== "travel" && !bodyless);

  return {
    scene,
    walker,
    holding,
    nearby,
    life,
    sound,
    input,
    canvas: scene.canvas,
    city,
    travel,
    /** Stops waiting for the last details of the way. */
    startNow: () => void (hurry = true),
    get arrived() {
      return arrived;
    },
    /** Says what to do in a city that is there. */
    set doing(next: Exclude<Doing, "travel">) {
      if (!arrived) return;
      doing = sound.doing = next;
      showBody();
      if (next === "show") holding.lower();
      run();
    },
    set bodyless(on: boolean) {
      bodyless = on;
      showBody();
    },
    /** How much closer everything looks, through a camera. */
    set zoom(times: number) {
      walker.zoom = times;
      input.slow = 1 / times;
      see();
    },
    /** Draws one frame with so many times the pixels of the page, for somebody who wants to keep it. */
    picture(sharp: number, keep: (canvas: HTMLCanvasElement) => void): void {
      page.once(sharp, keep);
      last = performance.now();
    },
    /** Something lies over the whole picture. */
    set covered(on: boolean) {
      covered = on;
      run();
    },
    set onTick(told: () => void) {
      onTick = told;
    },
    /** Such as 18:42 Rain. */
    get now() {
      return `${atmosphere.daylight.label} ${atmosphere.weather.label}`;
    },
    /** Signs, shop windows, cars and clothes are the same everywhere, and can be painted before anybody goes anywhere. */
    async paint(): Promise<void> {
      await sharePictures(scene);
      await life.paint();
    },
  };
}
