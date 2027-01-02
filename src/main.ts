// Before anything else, as some parts make their workers at once.
import "./patient-worker";
import { Board } from "./board";
import { Compass } from "./compass";
import { FullScreen } from "./full-screen";
import { Hands } from "./hands";
import { setIcon } from "./icons";
import { pressWithAnyFinger } from "./input";
import { TravelMap } from "./map";
import { Minimap } from "./minimap";
import { type Place, PLACES } from "./places";
import { Progress } from "./progress";
import { detectDevice, SettingsMenu } from "./settings";
import { hypot } from "./shapes";
import { createStage, type Destination, type Stage } from "./stage";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const each = (selector: string, todo: () => void) => {
  for (const button of document.querySelectorAll<HTMLElement>(selector)) button.onclick = todo;
};

/** Where the player was last, in the browser's memory. */
const SPOT = "xplore-spot";
/** Metres between two spots, roughly. */
const between = (a: Destination | Place, b: Destination | Place) => hypot(a.lat - b.lat, (a.lon - b.lon) * 0.82) * 111_000;
const nearest = (to: Destination) => to.place ?? PLACES.reduce((a, b) => (between(b, to) < between(a, to) ? b : a));

/** A spot written as "lat,lon,heading", if it is one in Japan. */
function parse(text: string | null): Destination | undefined {
  const [lat, lon, heading] = (text ?? "").split(",").map(Number);
  if (!(lat > 20 && lat < 46 && lon > 122 && lon < 154)) return;
  const spot = { lat, lon, heading: heading % 360 || 0 };
  return { ...spot, place: PLACES.find((place) => between(place, spot) < 420) };
}
/** Where one starts to walk: at the spot in the address, where one was last, or in the best-known place. */
function firstStop(): Destination {
  let last: string | null = null;
  try {
    last = localStorage.getItem(SPOT);
  } catch {
    // Private windows may refuse.
  }
  return parse(location.hash.slice(1)) ?? parse(last) ?? { ...PLACES[0], place: PLACES[0] };
}
/** What a sign says about a spot: "Ginza", or "3 km from Ginza"; and whether it is at that place. */
function signOf(to: Destination): [name: string, near: Place, exact: boolean] {
  const near = nearest(to);
  return to.place ? [near.name, near, true] : [`${Math.max(1, Math.round(between(near, to) / 1000))} km from ${near.name}`, near, false];
}
/** The same in one line, such as "Ginza, Tokyo". */
function nameOf(to: Destination): string {
  const [name, { city }, exact] = signOf(to);
  return exact && name !== city ? `${name}, ${city}` : name;
}

async function start(): Promise<void> {
  const settings = new SettingsMenu(detectDevice());
  const map = new TravelMap();
  const minimap = new Minimap();
  const pauseMenu = $<HTMLDialogElement>("pause");
  const { body } = document;
  const mode = () => body.dataset.mode as "opening" | "title" | "travel" | "walk";
  /** Where one starts to walk, or goes on. */
  let next = firstStop();
  /** Where the world is on its way to, and where it got to. */
  let coming: Destination | undefined;
  let there: Destination | undefined;
  let since = 0;
  let stage: Stage | undefined;
  let hands: Hands | undefined;

  const setMode = (to: "title" | "travel" | "walk") => {
    body.dataset.mode = to;
    if (stage) {
      stage.input.reset();
      stage.input.enabled = to === "walk";
      if (to !== "walk") stage.input.release();
    }
  };

  // ---- On the way
  /** Says everywhere how far the place is. */
  const progress = new Progress((share, stuck) => {
    const percent = Math.round(share * 100);
    titleBoard.done = share;
    $("loading-share").textContent = $("play-note").textContent = `Loading ${percent}%`;
    $("loading-share").setAttribute("aria-valuenow", String(percent));
    // After a while, nobody has to wait any longer.
    const early = performance.now() - since < 15_000;
    $("loading-back").hidden = early;
    $("loading-start").hidden = early || stuck || mode() === "opening";
    $("loading-again").hidden = !stuck;
    const note = stuck ? "This takes longer than usual. Check your connection." : "";
    // Otherwise screen readers would say it over and over.
    if ($("loading-note").textContent !== note) $("loading-note").textContent = note;
  });
  /** Puts the photo of a place behind the title, as soon as all of it is there. */
  const hang = async (place?: Place) => {
    const picture = new Image();
    if (place) {
      picture.src = `./places/${place.id}.webp`;
      await picture.decode().catch(() => {});
    }
    if (next.place === place) $("backdrop").style.backgroundImage = place ? `url("${picture.src}")` : "none";
  };
  /** Shows on the title where one will be next. */
  const announce = () => {
    const [name, near, exact] = signOf(next);
    titleBoard.show(name, near, exact);
    void hang(exact ? near : undefined);
  };

  /** Gets a place ready, behind the title or the loading screen. */
  async function load(to: Destination): Promise<void> {
    clearTimeout(chosen);
    coming = next = to;
    delete body.dataset.live;
    announce();
    minimap.show(to);
    $("title-note").textContent = "";
    // At first, some of the way is already done: the code is there.
    const from = mode() === "opening" ? 0.12 : 0;
    if (from) progress.done = from;
    else {
      since = performance.now();
      progress.start();
    }
    try {
      const world = await ready;
      const onWay = (share: number) => {
        if (coming === to) progress.done = from + (1 - from) * share;
      };
      const arrived = coming === to && (await world.travel(to, onWay));
      if (arrived) there = to;
      if (!arrived || coming !== to) return;
      coming = undefined;
      progress.finish();
      if (mode() === "travel") walk(true);
      else if (mode() === "opening") showTitle();
      else show();
    } catch (err) {
      if (coming !== to) return;
      console.error(err);
      coming = undefined;
      progress.stop();
      $("play-note").textContent = "";
      setMode("title");
      $("play").focus({ preventScroll: true });
      $("title-note").textContent = `Could not load ${nameOf(to)}. Check your connection, then press Start walking again.`;
    }
  }

  const travel = (to: Destination) => {
    fill();
    hands?.rest();
    setMode("travel");
    pauseMenu.close();
    map.close();
    void load(to);
  };

  // ---- The title
  /** Picks another start, from the arrows on the sign. It loads once one rests on it, unless every megabyte counts. */
  let chosen = 0;
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  const titleBoard = new Board($("title-board"), (place) => {
    clearTimeout(chosen);
    next = { ...place, place };
    coming = undefined;
    delete body.dataset.live;
    announce();
    progress.stop();
    titleBoard.done = 0;
    $("title-note").textContent = $("play-note").textContent = "";
    if (connection?.saveData) return;
    $("play-note").textContent = "Loading 0%";
    chosen = window.setTimeout(() => void load(next), 900);
  });
  const arrivalBoard = new Board($("arrival-board"));
  const pauseBoard = new Board($("pause-board"));

  /** Lets the menu look out on the place where the walk starts. */
  const show = () => {
    if (!stage?.arrived || there !== next) return;
    stage.doing = "show";
    body.dataset.live = "";
    titleBoard.done = 1;
    $("title-note").textContent = $("play-note").textContent = "";
  };
  const showTitle = () => {
    setMode("title");
    show();
    $("play").focus({ preventScroll: true });
  };
  $("play").onclick = () => {
    fill();
    if (stage?.arrived && there === next) return walk(true);
    setMode("travel");
    if (coming !== next) void load(next);
  };
  $("loading-back").onclick = showTitle;
  $("loading-start").onclick = () => stage?.startNow();

  /** The time in the city, such as 18:42, and how the weather is once one is there. */
  const tell = () => {
    if (!stage) return;
    const now = stage.arrived ? stage.now : stage.now.slice(0, 5);
    if ($("clock").textContent === now) return;
    $("clock").textContent = $("title-clock").textContent = now;
    const [hour, minute] = now.slice(0, 5).split(":").map(Number);
    $("hour-hand").setAttribute("transform", `rotate(${hour * 30 + minute / 2})`);
    $("minute-hand").setAttribute("transform", `rotate(${minute * 6})`);
    $("station-clock").hidden = false;
  };

  // ---- On foot
  const walk = (fresh = false) => {
    if (!stage) return;
    setMode("walk");
    stage.doing = "walk";
    if (fresh) {
      hands?.arrive();
      const { place, lon, lat } = next;
      arrivalBoard.show(...signOf(next));
      $("place-about").textContent = place?.about ?? (stage.city.hasBuildings(lon, lat) ? "This area has 3D buildings." : "Terrain only. There are no 3D buildings here.");
      $("notice").hidden = stage.city.failures === 0;
      $("notice").textContent = "Some 3D data did not load. Travel here once more to try again.";
      const { classList } = $("hud");
      classList.remove("fresh");
      void $("hud").offsetWidth;
      classList.add("fresh");
    }
    stage.canvas.focus({ preventScroll: true });
    void grab();
    // Some phones only turn by hand.
    if (fresh && !full.possible && matchMedia("(pointer: coarse) and (orientation: portrait)").matches) hint("Turn your phone sideways to see more");
  };
  $("arrival").onanimationend = () => $("hud").classList.remove("fresh");

  let hinted = 0;
  const hint = (text: string) => {
    clearTimeout(hinted);
    $("hint").textContent = text;
    $("hint").hidden = !text;
    if (text) hinted = window.setTimeout(() => hint(""), 7_000);
  };
  /** Hands the mouse over to looking around. */
  const grab = async () => {
    if (!stage || !matchMedia("(pointer: fine)").matches) return;
    const { input } = stage;
    const walking = () => mode() === "walk" && input.enabled && !document.querySelector("dialog[open]");
    if (!input.captures) return hint("Hold the mouse button and drag to look around");
    if (await input.capture()) return hint("");
    hint("Click to look around");
    // Browsers refuse for a moment after Esc.
    await wait(1_400);
    if (walking() && !input.held && (await input.capture())) hint("");
  };

  // ---- Full screen
  const full = new FullScreen();
  /** Fills the screen with a walk that starts or goes on, for those who want that. */
  const fill = () => {
    if (settings.value.full) void full.enter();
  };
  full.onChange = (on, own) => {
    for (const sign of document.querySelectorAll(".full-screen")) {
      sign.ariaPressed = String(on);
      setIcon(sign.querySelector("svg")!, on ? "small" : "full");
    }
    if (!on && !own) pause();
  };
  each(".full-screen", () => {
    if (!full.possible) return $<HTMLDialogElement>("home-screen").showModal();
    settings.set({ full: !full.on });
    void (full.on ? full.leave() : full.enter());
  });
  for (const sign of document.querySelectorAll<HTMLElement>(".full-screen")) sign.hidden = full.given;
  $("settings-full").hidden = full.given || !full.possible;

  // ---- Menus over the walk
  /** Stops the walk, without letting go of the place. */
  const hold = () => {
    if (!stage) return;
    stage.doing = "pause";
    stage.input.reset();
    stage.input.enabled = false;
    stage.input.release();
    hint("");
  };
  const pause = () => {
    if (mode() !== "walk" || document.querySelector("dialog[open]")) return;
    hold();
    pauseBoard.show(...signOf(here()));
    pauseMenu.showModal();
  };
  const goOn = () => {
    if (mode() === "walk" && !document.querySelector("dialog[open]")) walk();
  };
  pauseMenu.addEventListener("close", goOn);
  $("resume").onclick = () => {
    fill();
    pauseMenu.close();
  };
  $("open-pause").onclick = pause;
  $("leave").onclick = () => {
    next = there = here();
    announce();
    hands?.rest();
    showTitle();
    pauseMenu.close();
  };
  /** Where the player stands. */
  const here = (): Destination => {
    const { lat, lon, heading } = stage!.walker;
    return parse([lat, lon, heading].join())!;
  };

  const openMap = () => {
    const walking = mode() === "walk";
    if (walking) hold();
    if (stage) {
      stage.covered = true;
      stage.sound.play("unfold", { loud: 0.25 });
    }
    map.open(walking ? stage?.walker : undefined);
  };
  map.onClose = () => {
    if (stage) stage.covered = false;
    goOn();
  };
  map.onTravel = travel;
  $("open-bag").onclick = () => hands?.openBag();
  pressWithAnyFinger($("hud"));
  each(".open-map", openMap);
  each(".open-settings", () => settings.open());
  each(".open-controls", () => $<HTMLDialogElement>("controls").showModal());
  each(".open-sources", () => $<HTMLDialogElement>("sources").showModal());
  // A click beside a window closes it, too.
  for (const window of document.querySelectorAll<HTMLDialogElement>("dialog.window")) window.addEventListener("click", (e) => e.target === window && window.close());
  // Whatever one presses on a sign or in a window can be heard.
  addEventListener("click", ({ target }) => (target as Element).closest("#title button, #pause button, #loading button, .window :is(button, input), #map button") && stage?.sound.play("click", { loud: 0.12 }));

  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const signs = (e.target as HTMLElement).closest?.(".signs");
    if (signs && e.key.startsWith("Arrow")) {
      // From one sign to the next, and around at the end.
      const buttons = [...signs.querySelectorAll("button")];
      const at = buttons.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1);
      buttons.at(at % buttons.length)!.focus();
      return e.preventDefault();
    }
    const typing = (e.target as HTMLElement).closest?.("input, select");
    if (e.code === "KeyM" && map.isOpen && !typing) return map.close();
    if (e.code === "KeyB" && hands?.bagOpen) return hands.closeBag();
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      if (mode() !== "walk") return void full.leave();
      // The same key would close the menu again.
      e.preventDefault();
      pause();
    } else if (mode() === "opening" || mode() === "travel") return;
    else if (e.code === "KeyM") openMap();
    else if (mode() !== "walk") return;
    else if (e.code === "KeyB") hands?.openBag();
    else hands?.key(e.code);
  });

  // ---- And off it goes
  const ready = createStage({ view: $("view"), credits: $("credits"), stick: $("stick") }, settings, fail);
  ready.catch(fail);
  // From here on, the page no longer counts by itself.
  const page = window as unknown as { counting: number };
  clearInterval(page.counting);
  page.counting = 0;
  progress.start(Number($("loading-share").getAttribute("aria-valuenow")) / 100);
  announce();
  stage = await ready;
  const world = stage;
  map.hasBuildings = (lon, lat) => world.city.hasBuildings(lon, lat);
  hands = new Hands(world, { hold, goOn, hint, travel: (place) => travel({ ...place, place }), where: () => nameOf(here()) });
  if (import.meta.env.DEV) Object.assign((window as unknown as { xplore: object }).xplore, { go: travel, hands, minimap });
  world.input.enabled = false;
  world.input.onCapture = (held) => {
    if (held) hint("");
    // Esc, or another window: the player let go of the mouse.
    else pause();
  };
  const compass = new Compass();
  world.onTick = () => {
    tell();
    if (mode() !== "walk") return;
    hands?.update();
    compass.show(world.walker.heading, hands?.goal);
    minimap.show(world.walker);
  };
  tell();

  setInterval(() => {
    tell();
    if (mode() !== "walk") return;
    // The address remembers where you are, so a spot can be reloaded or shared.
    const { lat, lon, heading } = world.walker;
    const spot = `${lat.toFixed(6)},${lon.toFixed(6)},${Math.round(heading)}`;
    if (location.hash.slice(1) !== spot) history.replaceState(null, "", `#${spot}`);
    try {
      localStorage.setItem(SPOT, spot);
    } catch {
      // Then the next visit starts somewhere else.
    }
  }, 1500);

  if (coming) return;
  // The menu comes once there is something to see behind it, unless every megabyte counts.
  if (!connection?.saveData) return void load(next);
  progress.stop();
  titleBoard.done = 0;
  $("play-note").textContent = "";
  showTitle();
  await world.paint();
}

function fail(err: unknown, message = "The 3D world stopped working. Check your connection, and that your browser has WebGL turned on."): void {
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
  // Above a menu that is open, too.
  for (const window of document.querySelectorAll("dialog")) window.close();
  document.body.append(box);
  retry.focus();
}

start().catch(fail);
