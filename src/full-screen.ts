const page = document.documentElement;
type Turning = ScreenOrientation & { lock?: (to: "landscape") => Promise<void> };
type Typing = Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } };

/** Opened from the home screen of a phone, where there is nothing around the page. */
const alone = matchMedia("(pointer: coarse) and (display-mode: standalone), (pointer: coarse) and (display-mode: fullscreen)").matches;

/** Lets the game fill the screen, and turns it sideways on phones. Browsers only allow that after a press on something, and the iPhone never does. */
export class FullScreen {
  /** Tells whether it fills the screen now, and whether that was the wish of the page. */
  onChange: (on: boolean, own: boolean) => void = () => {};
  /** Nothing is left to ask for. */
  readonly given = alone;
  readonly possible = document.fullscreenEnabled ?? false;
  private own = false;

  constructor() {
    document.addEventListener("fullscreenchange", () => {
      this.onChange(this.on, this.own);
      this.own = false;
    });
  }

  get on(): boolean {
    return !!document.fullscreenElement;
  }

  async enter(): Promise<void> {
    if (this.on || this.given || !this.possible) return;
    try {
      await page.requestFullscreen({ navigationUI: "hide" });
      // Computers have nothing to turn, and say so.
      await (screen.orientation as Turning | undefined)?.lock?.("landscape").catch(() => {});
      // Esc then opens the menu, as it does in a window. Where that is not known, it leaves the full screen, too.
      await (navigator as Typing).keyboard?.lock?.(["Escape"]);
    } catch (err) {
      console.warn("No full screen", err);
    }
  }

  async leave(): Promise<void> {
    if (!this.on) return;
    this.own = true;
    await document.exitFullscreen();
  }
}
