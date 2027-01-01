import type { Pace, Season } from "./daylight";
import { isPart, type Part } from "./sound-desk";
import { type Kind, KINDS } from "./weather";

export type Tier = "low" | "medium" | "high" | "ultra";
export interface Options {
  /** Share of the screen's own resolution. */
  scale: number;
  /** Smooth edges: samples per pixel. */
  samples: 1 | 2 | 4;
  shadows: "off" | "simple" | "soft" | "sharp";
  /** How often to look around each spot to find how dark corners are. 0 to leave them as they are. */
  corners: number;
  /** Steps to find what a wet street mirrors. 0 for no mirror images. */
  mirrors: number;
  /** How far you can see, in metres. */
  view: number;
  /** How far poles, signs, trees and bicycles are drawn, in metres. 0 for none. */
  street: number;
  /** How many cars and people there can be around you at once. */
  cars: number;
  people: number;
}
export interface Settings {
  graphics: "auto" | Tier | "custom";
  fps: "auto" | 30 | 60 | "max";
  custom: Options;
  showFps: boolean;
  /** Whether a walk fills the screen, and is sideways on phones. */
  full: boolean;
  /** Whether one looks around with the mouse alone, or by dragging the view. */
  mouse: "move" | "drag";
  /** Times the normal speed of looking around. */
  look: number;
  /** How loud everything is, and each part of it, from 0 to 1. */
  volume: number;
  sounds: Record<Part, number>;
  pace: Pace;
  /** Hour of the day, for clocks that do not follow the one in Japan. */
  hour: number;
  weather: "auto" | Kind;
  season: Season;
}

export const PRESETS: Record<Tier, Options> = {
  low: { scale: 0.6, samples: 1, shadows: "simple", corners: 0, mirrors: 0, view: 160, street: 60, cars: 14, people: 50 },
  medium: { scale: 0.75, samples: 2, shadows: "soft", corners: 10, mirrors: 12, view: 240, street: 120, cars: 26, people: 140 },
  high: { scale: 1, samples: 2, shadows: "soft", corners: 10, mirrors: 12, view: 300, street: 180, cars: 40, people: 240 },
  ultra: { scale: 1, samples: 4, shadows: "sharp", corners: 16, mirrors: 20, view: 400, street: 260, cars: 64, people: 340 },
};
const NAMES: Record<Tier, string> = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra" };

export interface Device {
  tier: Tier;
  /** The graphics chip as people know it, or a general word for the device. */
  name: string;
}

/** Guesses from the graphics chip, memory and kind of device what will run well. */
export function detectDevice(): Device {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const full = String((gl && (info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))) ?? "");
  // Such as "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)".
  const chip = (/^ANGLE \([^,]*, (.*?)(?: \(0x| Direct3D| OpenGL|, )/.exec(full)?.[1] ?? full).replace(/\((?:R|TM)\)/gi, "").replace(/^ANGLE Metal Renderer: /, "").trim();
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  const { deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number };
  const cores = navigator.hardwareConcurrency || 4;
  const phone = matchMedia("(pointer: coarse)").matches;
  let tier: Tier = "medium";
  if (/swiftshader|llvmpipe|software|basic render/i.test(full)) tier = "low";
  else if (phone) tier = /apple|adreno.*[78]\d\d|mali-g7[1-9]\d|immortalis|xclipse/i.test(full) && cores >= 6 ? "medium" : "low";
  else if (/rtx|radeon rx [6-9]\d{3}|\barc\b.*[ab][5-7]\d\d|apple m\d+ (pro|max|ultra)/i.test(full)) tier = /rtx.*(3|4|5)0[789]0|rx [679][89]\d\d|(max|ultra)/i.test(full) ? "ultra" : "high";
  else if (/gtx|quadro|radeon (rx|pro)|apple m\d|\barc\b/i.test(full)) tier = "high";
  else if (/iris|radeon|geforce/i.test(full)) tier = "medium";
  else if (/intel|mali|adreno|powervr/i.test(full)) tier = "low";
  if (deviceMemory <= 4 || cores <= 2) tier = "low";
  return { tier, name: chip || (phone ? "this phone" : "this computer") };
}

const KEY = "xplore-settings";
const START: Settings = { graphics: "auto", fps: "auto", custom: PRESETS.medium, showFps: false, full: matchMedia("(pointer: coarse)").matches, mouse: "move", look: 1, volume: 0.7, sounds: { streets: 1, crowds: 1, own: 1 }, pace: "japan", hour: 17, weather: "auto", season: "auto" };

function read(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { ...START, ...saved, custom: { ...START.custom, ...saved.custom }, sounds: { ...START.sounds, ...saved.sounds } };
  } catch {
    return { ...START };
  }
}

/** Remembers the choices, and runs the window in which they are made. */
export class SettingsMenu {
  value = read();
  /** The hour on the clock outside, 0 to 24. */
  hourNow = () => this.value.hour;
  /** Told after every change. */
  changed = () => {};
  private readonly dialog = document.getElementById("settings") as HTMLDialogElement;
  private readonly form = this.dialog.querySelector("form")!;

  constructor(readonly device: Device) {
    const { dialog, form } = this;
    form.addEventListener("input", (e) => this.take(e.target as HTMLInputElement));
    dialog.querySelector<HTMLElement>("#settings-reset")!.onclick = () => this.set(START);
    const weather = form.elements.namedItem("weather") as HTMLSelectElement;
    for (const [value, name] of [["auto", "Changing"], ...Object.entries(KINDS)]) weather.add(new Option(name, value));
    // A click beside the window closes it too.
    dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
    this.show();
  }

  get options(): Options {
    const { graphics, custom } = this.value;
    return graphics === "custom" ? custom : PRESETS[graphics === "auto" ? this.device.tier : graphics];
  }

  open(): void {
    if (this.dialog.open) return;
    this.show();
    this.dialog.showModal();
    const timer = setInterval(() => (this.dialog.open ? this.showHour() : clearInterval(timer)), 500);
  }

  /** From now on, the device counts as a slow one. */
  spare(): void {
    if (this.device.tier === "low") return;
    this.device.tier = "low";
    this.changed();
    this.show();
  }

  /** What automatic graphics settled on, as a line below the choices. */
  report(text: string): void {
    document.getElementById("settings-now")!.textContent = text;
  }

  set(some: Partial<Settings>): void {
    this.value = { ...this.value, ...some };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      // Private windows may refuse. The choice then lasts until the page closes.
    }
    // First the change, because the window shows the hour that follows from it.
    this.changed();
    this.show();
  }

  private take({ name, value, checked }: HTMLInputElement): void {
    const now = this.value;
    if (name === "page") for (const page of this.form.querySelectorAll("section")) page.hidden = page.dataset.page !== value;
    else if (name === "graphics") this.set({ graphics: value as Settings["graphics"], custom: this.options });
    else if (name === "fps") this.set({ fps: value === "30" || value === "60" ? (Number(value) as 30 | 60) : (value as "auto" | "max") });
    else if (name === "showFps") this.set({ showFps: checked });
    else if (name === "full") this.set({ full: checked });
    else if (name === "mouse") this.set({ mouse: value as Settings["mouse"] });
    else if (name === "look") this.set({ look: Number(value) });
    else if (name === "volume") this.set({ volume: Number(value) / 100 });
    else if (isPart(name)) this.set({ sounds: { ...now.sounds, [name]: Number(value) / 100 } });
    else if (name === "pace") this.set({ pace: value as Pace, hour: this.hourNow() });
    // Who picks an hour does not want the clock in Japan.
    else if (name === "hour") this.set({ hour: Number(value), pace: now.pace === "japan" ? "still" : now.pace });
    else if (name === "weather") this.set({ weather: value as Settings["weather"] });
    else if (name === "season") this.set({ season: value as Season });
    else {
      // Any change to a part makes it your own mix.
      const custom = { ...this.options };
      if (name === "shadows") custom.shadows = value as Options["shadows"];
      else if (name === "corners" || name === "mirrors") custom[name] = Number(value);
      else if (name === "samples") custom.samples = Number(value) as Options["samples"];
      else if (name === "scale") custom.scale = Number(value) / 100;
      else if (name === "view" || name === "street" || name === "cars" || name === "people") custom[name] = Number(value);
      this.set({ graphics: "custom", custom });
    }
  }

  private readonly fill = (name: string, to: string | number, label?: string) => {
    const field = this.form.elements.namedItem(name) as HTMLInputElement;
    field.value = String(to);
    if (label !== undefined) field.closest("label")!.querySelector("output")!.textContent = label;
  };

  /** Only a fixed time of day is still the one that was chosen. */
  private showHour(): void {
    const hour = this.value.pace === "still" ? this.value.hour : this.hourNow();
    this.fill("hour", hour, `${Math.floor(hour)}:${String(Math.floor((hour % 1) * 60 + 0.01)).padStart(2, "0")}`);
  }

  /** Makes the window show the current choices. */
  private show(): void {
    const { value, options, device, form } = this;
    const pick = (name: string, to: string) => {
      for (const input of form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) input.checked = input.value === to;
    };
    const fill = this.fill;
    pick("graphics", value.graphics);
    pick("fps", String(value.fps));
    pick("pace", value.pace);
    pick("mouse", value.mouse);
    this.showHour();
    fill("weather", value.weather);
    fill("season", value.season);
    document.getElementById("settings-time")!.textContent = { japan: "Follows the clock in Japan, from sunrise to night.", fast: "A whole day passes in 24 minutes.", still: "It stays the same time of day." }[value.pace];
    fill("scale", Math.round(options.scale * 100), `${Math.round(options.scale * 100)}%`);
    fill("view", options.view, `${options.view} m`);
    fill("street", options.street, options.street ? `${options.street} m` : "Off");
    fill("cars", options.cars, options.cars ? `Up to ${options.cars}` : "Off");
    fill("people", options.people, options.people ? `Up to ${options.people}` : "Off");
    fill("shadows", options.shadows);
    fill("samples", options.samples);
    fill("corners", options.corners);
    fill("mirrors", options.mirrors);
    for (const [name, loud] of Object.entries({ volume: value.volume, ...value.sounds })) fill(name, Math.round(loud * 100), loud ? `${Math.round(loud * 100)}%` : "Off");
    fill("look", value.look, `${Math.round(value.look * 100)}%`);
    (form.elements.namedItem("showFps") as HTMLInputElement).checked = value.showFps;
    (form.elements.namedItem("full") as HTMLInputElement).checked = value.full;
    document.getElementById("settings-device")!.textContent = `Auto picks ${NAMES[device.tier]} for ${device.name}, and lowers the detail when it runs slowly.`;
    document.getElementById("settings-chip")!.hidden = !/intel/i.test(device.name) || !navigator.userAgent.includes("Windows");
    document.getElementById("fps")!.hidden = !value.showFps;
  }
}
