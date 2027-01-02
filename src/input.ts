import { hypot } from "./shapes";

const MOVE_KEYS: Record<string, [forward: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0],
  KeyS: [-1, 0], ArrowDown: [-1, 0],
  KeyA: [0, -1], KeyD: [0, 1],
};
const TURN_KEYS: Record<string, number> = { ArrowLeft: -1, KeyQ: -1, ArrowRight: 1, KeyE: 1 };

/** Radians for each pixel of a captured mouse, and of a finger or a mouse that drags the view. */
const MOUSE = 0.0022;
const DRAG = 0.0045;
/** Seconds in which most of a turn is done, so that uneven frames do not show as jerks. */
const SOFT = 0.02;

/**
 * Windows now and then reports one false step of a captured mouse, as wide as half the window, and the
 * view jumped to the side. A hand speeds up over several reports. So a step that is far longer than those
 * before it only counts once the next one goes on the same way.
 */
class Steady {
  private usual = 0;
  private last = 0;
  private held: [number, number] | null = null;

  take(x: number, y: number, now: number): [number, number] {
    const size = hypot(x, y);
    if (!size) return [0, 0];
    if (now - this.last > 100) this.reset();
    this.last = now;
    const { held } = this;
    this.held = null;
    if (size > 60 && size > 4 * this.usual + 30) {
      const before = held ? hypot(...held) : 0;
      const same = held && held[0] * x + held[1] * y > 0.7 * size * before && size > 0.4 * before && size < 2.5 * before;
      if (!same) {
        this.held = [x, y];
        return [0, 0];
      }
      this.usual = size;
      return [x + held[0], y + held[1]];
    }
    this.usual += (size - this.usual) * 0.35;
    return [x, y];
  }

  reset(): void {
    this.usual = 0;
    this.held = null;
  }
}

/**
 * Browsers only take a tap for a click while no other finger is down. So with one thumb on the stick, the
 * buttons did nothing for the other one. Here, a button is pressed when any finger is lifted from it.
 */
export function pressWithAnyFinger(area: HTMLElement): void {
  area.addEventListener("touchend", (e) => {
    const button = (e.target as Element).closest("button");
    if (!button) return;
    // The browser would click as well, where it does take it for one.
    if (e.cancelable) e.preventDefault();
    const { clientX, clientY } = e.changedTouches[0];
    if (button.contains(document.elementFromPoint(clientX, clientY))) button.click();
  });
}

/** Collects keyboard, mouse and touch input for walking. */
export class WalkInput {
  enabled = false;
  /** Times the normal speed of looking around. */
  speed = 1;
  /** Slower than that, such as with a camera that looks far. */
  slow = 1;
  /** A click that does not mean anything else. */
  onUse: () => void = () => {};
  /** Two fingers move apart or together: how many times as far apart as before. */
  onPinch: (times: number) => void = () => {};
  /** Whether a click hands the mouse over to looking around. Otherwise one drags the view. */
  captures = true;
  /** The mouse was handed over, or back again by the player: with Esc, or by going to another window. */
  onCapture: (held: boolean) => void = () => {};
  private readonly keys = new Set<string>();
  private readonly steady = new Steady();
  private lookX = 0;
  private lookY = 0;
  private turning = 0;
  private stick: [number, number] = [0, 0];
  private jumpQueued = false;
  /** When the mouse was captured, and whether it is this page that lets go of it. */
  private since = 0;
  private own = false;

  constructor(
    private readonly surface: HTMLElement,
    stickArea: HTMLElement,
  ) {
    addEventListener("keydown", (e) => {
      if (!this.enabled || document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
      const onControl = (e.target as HTMLElement).closest?.("button, a, input, select");
      if (e.code === "Space") {
        if (onControl) return;
        if (!e.repeat) this.jumpQueued = true;
        e.preventDefault();
      } else if (e.code in MOVE_KEYS || e.code in TURN_KEYS) {
        this.keys.add(e.code);
        e.preventDefault();
      } else if (e.key === "Shift") this.keys.add("Shift");
    });
    addEventListener("keyup", (e) => this.keys.delete(e.key === "Shift" ? "Shift" : e.code));
    addEventListener("blur", () => this.keys.clear());
    this.bindLook();
    this.bindStick(stickArea);
  }

  /** Whether the mouse belongs to the page now. */
  get held(): boolean {
    return document.pointerLockElement === this.surface;
  }

  /** Hands the mouse over to looking around. Browsers only allow it after a click or a key. */
  async capture(): Promise<boolean> {
    if (this.held) return true;
    // Without the page asking for plain steps, Windows adds its own acceleration, and the false steps.
    for (const options of [{ unadjustedMovement: true }, undefined])
      try {
        await (this.surface.requestPointerLock as (options?: object) => Promise<void> | void).call(this.surface, options);
        return true;
      } catch {
        // Not known here, or too soon after Esc.
      }
    return false;
  }

  release(): void {
    if (!this.held) return;
    this.own = true;
    document.exitPointerLock();
  }

  reset(): void {
    this.keys.clear();
    this.lookX = this.lookY = this.turning = 0;
    this.stick = [0, 0];
    this.jumpQueued = false;
  }

  /** Movement wish, length 0 to 1. */
  move(): { forward: number; right: number; run: boolean } {
    let [forward, right] = this.stick;
    for (const key of this.keys) {
      const m = MOVE_KEYS[key];
      if (m) {
        forward += m[0];
        right += m[1];
      }
    }
    const length = hypot(forward, right);
    if (length > 1) {
      forward /= length;
      right /= length;
    }
    return { forward, right, run: this.keys.has("Shift") || hypot(...this.stick) > 0.92 };
  }

  /** How far to turn to the right and down in this frame, in radians. */
  takeLook(dt: number): [number, number] {
    let wish = 0;
    for (const key of this.keys) wish += TURN_KEYS[key] ?? 0;
    this.turning += (wish - this.turning) * Math.min(1, dt * 14);
    const share = 1 - Math.exp(-dt / SOFT);
    const [x, y] = [this.lookX * share, this.lookY * share];
    this.lookX -= x;
    this.lookY -= y;
    const speed = this.speed * this.slow;
    return [x * speed + this.turning * 1.7 * dt * this.slow, y * speed];
  }

  takeJump(): boolean {
    const jump = this.jumpQueued;
    this.jumpQueued = false;
    return jump;
  }

  private bindLook(): void {
    const { surface, steady } = this;
    let drag: { id: number; x: number; y: number; moved: number } | null = null;
    /** One more finger. */
    let second: { id: number; x: number; y: number } | null = null;

    surface.addEventListener("pointerdown", (e) => {
      if (!this.enabled || e.button !== 0) return;
      if (drag) {
        if (second || e.pointerType !== "touch") return;
        second = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return surface.setPointerCapture(e.pointerId);
      }
      if (this.held) return this.onUse();
      (document.activeElement as HTMLElement | null)?.blur?.();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener("pointermove", (e) => {
      if (!this.enabled) return;
      if (this.held) {
        // One event may stand for many reports of the mouse. A false one among them must not spoil the rest.
        const parts = e.getCoalescedEvents?.() ?? [];
        const sum = parts.reduce((all, { movementX }) => all + movementX, 0);
        for (const { movementX, movementY, timeStamp } of parts.length && Math.abs(sum - e.movementX) < 2 ? parts : [e]) {
          const [x, y] = steady.take(movementX, movementY, timeStamp);
          // The first report may still tell the way from where the pointer was before.
          if (e.timeStamp - this.since < 120 && hypot(x, y) > 30) continue;
          this.lookX += x * MOUSE;
          this.lookY += y * MOUSE;
        }
      } else if (drag && second && (e.pointerId === drag.id || e.pointerId === second.id)) {
        const before = hypot(drag.x - second.x, drag.y - second.y);
        Object.assign(e.pointerId === drag.id ? drag : second, { x: e.clientX, y: e.clientY });
        this.onPinch(Math.max(1, hypot(drag.x - second.x, drag.y - second.y)) / Math.max(1, before));
      } else if (drag?.id === e.pointerId) {
        // The button may have been let go where this page does not hear of it.
        if (!e.buttons) return void (drag = null);
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        // A finger turns the head the way it goes. A mouse grabs the scene, as in Street View: that follows the pointer.
        const way = e.pointerType === "mouse" ? -DRAG : DRAG;
        this.lookX += dx * way;
        this.lookY += dy * way;
        drag = { ...drag, x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
      }
    });
    const end = (e: PointerEvent) => {
      if (second?.id === e.pointerId) second = null;
      if (drag?.id !== e.pointerId) return;
      const clicked = drag.moved < 5;
      drag = second = null;
      if (e.type !== "pointerup" || !clicked || e.pointerType !== "mouse" || !this.enabled) return;
      if (this.captures) void this.capture();
      else this.onUse();
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) surface.addEventListener(type, end);
    addEventListener("blur", () => (drag = second = null));

    document.addEventListener("pointerlockchange", () => {
      const { held } = this;
      drag = second = null;
      steady.reset();
      this.since = performance.now();
      if (held || !this.own) this.onCapture(held);
      if (!held) this.own = false;
    });
  }

  private bindStick(area: HTMLElement): void {
    const knob = area.firstElementChild as HTMLElement;
    let id: number | null = null;
    const set = (x: number, y: number) => {
      const length = Math.max(1, hypot(x, y));
      this.stick = [-y / length, x / length];
      knob.style.transform = `translate(${(x / length) * 36}px, ${(y / length) * 36}px)`;
    };
    const follow = (e: PointerEvent) => {
      const r = area.getBoundingClientRect();
      set((e.clientX - r.left - r.width / 2) / 44, (e.clientY - r.top - r.height / 2) / 44);
    };
    area.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      area.setPointerCapture(id);
      follow(e);
    });
    area.addEventListener("pointermove", (e) => e.pointerId === id && follow(e));
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      area.addEventListener(type, (e) => {
        if (e.pointerId !== id) return;
        id = null;
        set(0, 0);
      });
  }
}
