/** How far something has loaded, as one sees it. It goes on a little between the steps that are known, so that it never seems to stand still, and it never goes back. */
export class Progress {
  private known = 0;
  /** When the last step was made. */
  private since = 0;
  private shown = 0;
  private timer = 0;

  /** `stuck` says that nothing new has come for a long time. */
  constructor(private readonly show: (share: number, stuck: boolean) => void) {}

  start(at = 0): void {
    this.known = this.shown = at;
    this.since = performance.now();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.step(), 100);
    this.show(at, false);
  }
  /** Tells how much is there for certain, from 0 to 1. */
  set done(share: number) {
    if (share !== this.known) this.since = performance.now();
    this.known = share;
  }
  stop(): void {
    clearInterval(this.timer);
  }
  finish(): void {
    this.stop();
    this.show(1, false);
  }

  private step(): void {
    const { known, shown } = this;
    this.shown += shown < known ? (known - shown) * 0.2 : Math.max(0, Math.min(0.99, known + 0.1) - shown) * 0.02;
    this.show(this.shown, performance.now() - this.since > 15_000);
  }
}
