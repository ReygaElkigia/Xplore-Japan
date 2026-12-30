const MOVE_KEYS: Record<string, [forward: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0],
  KeyS: [-1, 0], ArrowDown: [-1, 0],
  KeyA: [0, -1], KeyD: [0, 1],
};
const TURN_KEYS: Record<string, number> = { ArrowLeft: -1, KeyQ: -1, ArrowRight: 1, KeyE: 1 };

/** Collects keyboard, mouse and touch input for walking. */
export class WalkInput {
  enabled = false;
  /** Times the normal speed of looking around. */
  speed = 1;
  private readonly keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private stick: [number, number] = [0, 0];
  private jumpQueued = false;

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

  reset(): void {
    this.keys.clear();
    this.lookX = this.lookY = 0;
    this.stick = [0, 0];
    this.jumpQueued = false;
    if (document.pointerLockElement === this.surface) document.exitPointerLock();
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
    const length = Math.hypot(forward, right);
    if (length > 1) {
      forward /= length;
      right /= length;
    }
    return { forward, right, run: this.keys.has("Shift") || Math.hypot(...this.stick) > 0.92 };
  }

  turn(): number {
    let t = 0;
    for (const key of this.keys) t += TURN_KEYS[key] ?? 0;
    return t;
  }

  takeLook(): [number, number] {
    const look: [number, number] = [this.lookX * this.speed, this.lookY * this.speed];
    this.lookX = this.lookY = 0;
    return look;
  }

  takeJump(): boolean {
    const jump = this.jumpQueued;
    this.jumpQueued = false;
    return jump;
  }

  private bindLook(): void {
    const { surface } = this;
    let drag: { id: number; x: number; y: number; moved: number } | null = null;

    surface.addEventListener("pointerdown", (e) => {
      if (!this.enabled || drag) return;
      (document.activeElement as HTMLElement | null)?.blur?.();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener("pointermove", (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement === surface) {
        this.lookX += e.movementX * 0.0022;
        this.lookY += e.movementY * 0.0022;
      } else if (drag?.id === e.pointerId) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        // Dragging grabs the scene, as in Street View: it follows the pointer.
        this.lookX -= dx * 0.0045;
        this.lookY -= dy * 0.0045;
        drag = { ...drag, x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
      }
    });
    const end = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const clicked = drag.moved < 5;
      drag = null;
      // A plain click hands the mouse over to looking around, until Esc.
      if (e.type === "pointerup" && clicked && e.pointerType === "mouse" && this.enabled)
        void Promise.resolve(surface.requestPointerLock?.()).catch(() => {});
    };
    surface.addEventListener("pointerup", end);
    surface.addEventListener("pointercancel", end);
  }

  private bindStick(area: HTMLElement): void {
    const knob = area.firstElementChild as HTMLElement;
    let id: number | null = null;
    const set = (x: number, y: number) => {
      const length = Math.max(1, Math.hypot(x, y));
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
    for (const type of ["pointerup", "pointercancel"] as const)
      area.addEventListener(type, (e) => {
        if (e.pointerId !== id) return;
        id = null;
        set(0, 0);
      });
  }
}
