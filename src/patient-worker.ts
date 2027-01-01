import { DROPPED } from "./patience";

const Plain = globalThis.Worker;

/**
 * When the line is down in the moment a worker starts, its file does not come. It never says a word then, and
 * everything would wait for it, also once the line is back. This one starts anew, and is asked the same once more.
 */
class PatientWorker extends EventTarget {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private worker!: Worker;
  /** What it was asked before its first word. */
  private asked: unknown[] | undefined = [];
  private readonly pauses = [...DROPPED];

  constructor(
    private readonly url: string | URL,
    private readonly options?: WorkerOptions,
  ) {
    super();
    this.start();
  }

  postMessage(data: unknown, transfer: Transferable[] = []): void {
    // Copied at first, and not handed over, so that it is still there for the next try.
    this.asked?.push(data);
    this.worker.postMessage(data, this.asked ? [] : transfer);
  }

  terminate(): void {
    this.asked = undefined;
    this.worker.terminate();
  }

  private start(): void {
    this.worker = new Plain(this.url, this.options);
    this.worker.onmessage = ({ data }) => {
      this.asked = undefined;
      const event = new MessageEvent("message", { data });
      this.onmessage?.(event);
      this.dispatchEvent(event);
    };
    this.worker.onerror = (event) => {
      // Mistakes in the code come with a message, and would only happen again.
      const pause = this.asked && !(event instanceof ErrorEvent) && this.pauses.shift();
      if (!pause) return void this.onerror?.(event);
      setTimeout(() => {
        if (!this.asked) return;
        this.start();
        for (const data of this.asked) this.worker.postMessage(data);
      }, pause);
    };
  }
}

// Cesium makes its workers by itself.
globalThis.Worker = PatientWorker as unknown as typeof Worker;
