import { type MadeName, make, RATE } from "./sound-makers";

/** Makes sounds away from the thread that draws. */
export interface MadeSound {
  name: MadeName;
  /** Several of what is heard often, so that no two sound the same. */
  takes: Float32Array<ArrayBuffer>[];
  /** Numbers for each second. */
  rate: number;
}

self.onmessage = ({ data: name }: MessageEvent<MadeName>) => {
  const takes = make(name);
  self.postMessage({ name, takes, rate: RATE } satisfies MadeSound, { transfer: takes.map(({ buffer }) => buffer) });
};
