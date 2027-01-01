import { make, RATE, type SoundName } from "./sound-makers";

/** Makes sounds away from the thread that draws. */
export interface MadeSound {
  name: SoundName;
  /** Several of what is heard often, so that no two sound the same. */
  takes: Float32Array<ArrayBuffer>[];
  /** Numbers for each second. */
  rate: number;
}

self.onmessage = ({ data: name }: MessageEvent<SoundName>) => {
  const takes = make(name);
  self.postMessage({ name, takes, rate: RATE } satisfies MadeSound, { transfer: takes.map(({ buffer }) => buffer) });
};
