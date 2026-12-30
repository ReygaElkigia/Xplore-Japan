export type Tier = "low" | "medium" | "high" | "ultra";
export interface Options {
  /** Share of the screen's own resolution. */
  scale: number;
  /** Smooth edges: samples per pixel. */
  samples: 1 | 2 | 4;
  shadows: "off" | "soft" | "sharp";
  /** How far you can see, in metres. */
  view: number;
  /** How far poles, signs, trees and cars are drawn, in metres. 0 for none. */
  street: number;
}
export interface Settings {
  graphics: "auto" | Tier | "custom";
  fps: "auto" | 30 | 60 | "max";
  custom: Options;
  showFps: boolean;
  /** Times the normal speed of looking around. */
  look: number;
}

export const PRESETS: Record<Tier, Options> = {
  low: { scale: 0.6, samples: 1, shadows: "off", view: 160, street: 60 },
  medium: { scale: 0.8, samples: 2, shadows: "soft", view: 240, street: 120 },
  high: { scale: 1, samples: 2, shadows: "soft", view: 300, street: 180 },
  ultra: { scale: 1, samples: 4, shadows: "sharp", view: 400, street: 260 },
};
const NAMES: Record<Tier, string> = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra" };

export interface Device {
  tier: Tier;
  /** The graphics chip as people know it, or a general word for the device. */
  name: string;
}

/** Guesses from the graphics chip, memory and kind of device what will run well. */
export function detectDevice(canvas: HTMLCanvasElement): Device {
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const full = String((gl && (info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))) ?? "");
  // Such as "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)".
  const chip = (/^ANGLE \([^,]*, (.*?)(?: \(0x| Direct3D| OpenGL|, )/.exec(full)?.[1] ?? full).replace(/\((?:R|TM)\)/gi, "").replace(/^ANGLE Metal Renderer: /, "").trim();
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
const START: Settings = { graphics: "auto", fps: "auto", custom: PRESETS.medium, showFps: false, look: 1 };

function read(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { ...START, ...saved, custom: { ...START.custom, ...saved.custom } };
  } catch {
    return { ...START };
  }
}

/** Remembers the choices, and runs the window in which they are made. */
export class SettingsMenu {
  value = read();
  private readonly dialog = document.getElementById("settings") as HTMLDialogElement;
  private readonly form = this.dialog.querySelector("form")!;

  constructor(
    readonly device: Device,
    private readonly changed: () => void,
  ) {
    const { dialog, form } = this;
    for (const button of document.querySelectorAll<HTMLElement>(".open-settings")) button.onclick = () => this.open();
    form.addEventListener("input", (e) => this.take(e.target as HTMLInputElement));
    dialog.querySelector<HTMLElement>("#settings-reset")!.onclick = () => this.set({ ...START });
    // A click beside the window closes it too.
    dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
    this.show();
  }

  get options(): Options {
    const { graphics, custom } = this.value;
    return graphics === "custom" ? custom : PRESETS[graphics === "auto" ? this.device.tier : graphics];
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(): void {
    if (this.dialog.open) return;
    document.exitPointerLock();
    this.show();
    this.dialog.showModal();
  }

  /** What automatic graphics settled on, as a line below the choices. */
  report(text: string): void {
    document.getElementById("settings-now")!.textContent = text;
  }

  private set(next: Settings): void {
    this.value = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private windows may refuse. The choice then lasts until the page closes.
    }
    this.show();
    this.changed();
  }

  private take({ name, value, checked }: HTMLInputElement): void {
    const now = this.value;
    if (name === "graphics") this.set({ ...now, graphics: value as Settings["graphics"], custom: this.options });
    else if (name === "fps") this.set({ ...now, fps: value === "30" || value === "60" ? (Number(value) as 30 | 60) : (value as "auto" | "max") });
    else if (name === "showFps") this.set({ ...now, showFps: checked });
    else if (name === "look") this.set({ ...now, look: Number(value) });
    else {
      // Any change to a part makes it your own mix.
      const custom = { ...this.options };
      if (name === "shadows") custom.shadows = value as Options["shadows"];
      else if (name === "samples") custom.samples = Number(value) as Options["samples"];
      else if (name === "scale") custom.scale = Number(value) / 100;
      else if (name === "view" || name === "street") custom[name] = Number(value);
      this.set({ ...now, graphics: "custom", custom });
    }
  }

  /** Makes the window show the current choices. */
  private show(): void {
    const { value, options, device, form } = this;
    const pick = (name: string, to: string) => {
      for (const input of form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) input.checked = input.value === to;
    };
    const fill = (name: string, to: string | number, label?: string) => {
      const field = form.elements.namedItem(name) as HTMLInputElement;
      field.value = String(to);
      if (label !== undefined) field.closest("label")!.querySelector("output")!.textContent = label;
    };
    pick("graphics", value.graphics);
    pick("fps", String(value.fps));
    fill("scale", Math.round(options.scale * 100), `${Math.round(options.scale * 100)}%`);
    fill("view", options.view, `${options.view} m`);
    fill("street", options.street, options.street ? `${options.street} m` : "Off");
    fill("shadows", options.shadows);
    fill("samples", options.samples);
    fill("look", value.look, `${Math.round(value.look * 100)}%`);
    (form.elements.namedItem("showFps") as HTMLInputElement).checked = value.showFps;
    document.getElementById("settings-device")!.textContent = `Auto picks ${NAMES[device.tier]} for ${device.name}, and lowers the detail when it runs slowly.`;
    document.getElementById("fps")!.hidden = !value.showFps;
  }
}
