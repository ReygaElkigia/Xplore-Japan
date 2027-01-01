import list from "./sounds/takes.json";

/**
 * Sounds that were recorded, most of them on the streets of Japan, as small files. Everybody may use them: the
 * recordings are in the public domain. Whose they are is in sounds/README.md.
 */
const FILES = import.meta.glob<string>("./sounds/*.mp3", { eager: true, query: "?url", import: "default" });
/** Numbers for each second: enough for all that is in the files, and less memory than loudspeakers would like. */
const RATE = 32_000;

/** What goes on without an end, one in each file. */
export type Round =
  | "crowd" | "busy" | "arcade" | "market" | "alley" | "park" | "city" | "night" | "avenue" | "sea" | "stream"
  | "rain" | "umbrella" | "late-cicadas" | "crickets" | "engine" | "tyres" | "hiss" | "ride";
type Rows = typeof list;
/** What is heard once. Files hold a few takes of each, one after the other: takes.json has the seconds where they start, and how long they are. */
export type Take = { [Row in keyof Rows]: keyof Rows[Row] }[keyof Rows];

const takes = Object.entries(list).flatMap(([file, own]) => Object.entries(own).map(([name, spots]) => ({ file, name: name as Take, spots })));
export const isRecorded = (name: string): name is Take => takes.some((one) => one.name === name);

async function decode(file: string): Promise<Float32Array> {
  const answer = await fetch(FILES[`./sounds/${file}.mp3`]);
  if (!answer.ok) throw new Error(`${file}.mp3: ${answer.status}`);
  return (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await answer.arrayBuffer())).getChannelData(0);
}
function bufferOf(numbers: Float32Array): AudioBuffer {
  const buffer = new AudioBuffer({ length: numbers.length, sampleRate: RATE });
  buffer.getChannelData(0).set(numbers);
  return buffer;
}
/** Files have some silence at both ends. Without it, the end fades over into the start. */
function roundOf(all: Float32Array): AudioBuffer {
  const [edge, fade] = [0.06 * RATE, 1.2 * RATE];
  const many = all.length - 2 * edge - fade;
  const buffer = bufferOf(all.subarray(edge, edge + many));
  const out = buffer.getChannelData(0);
  for (let i = 0; i < fade; i++) {
    const turn = (i / fade) * (Math.PI / 2);
    out[i] = out[i] * Math.sin(turn) + all[edge + many + i] * Math.cos(turn);
  }
  return buffer;
}
/** One take, from the moment when there is something to hear. */
function cut(all: Float32Array, [at, long]: number[]): AudioBuffer {
  const part = all.subarray(Math.round((at - 0.03) * RATE), Math.round((at + long + 0.05) * RATE));
  let [most, first] = [0, 0];
  for (const v of part) most = Math.max(most, v, -v);
  while (Math.abs(part[first]) < most * 0.02) first++;
  return bufferOf(part.subarray(Math.max(0, first - 0.002 * RATE)));
}

/** Loads each recording when it is first needed. */
export class Recordings {
  private readonly rounds = new Map<Round, Promise<AudioBuffer>>();
  private readonly rows = new Map<string, Promise<Map<Take, AudioBuffer[]>>>();

  round(name: Round): Promise<AudioBuffer> {
    return this.keep(this.rounds, name, async () => roundOf(await decode(name)));
  }
  async takes(name: Take): Promise<AudioBuffer[]> {
    const { file } = takes.find((one) => one.name === name)!;
    const row = await this.keep(this.rows, file, async () => {
      const all = await decode(file);
      const cuts = new Map<Take, AudioBuffer[]>();
      for (const { name, spots } of takes.filter((one) => one.file === file)) {
        cuts.set(name, spots.map((spot) => cut(all, spot)));
        // There are millions of numbers, and the next picture must not wait for all of them.
        await new Promise((r) => setTimeout(r));
      }
      return cuts;
    });
    return row.get(name)!;
  }
  /** What goes on takes up some megabytes each, and the next place needs others. */
  forget(): void {
    this.rounds.clear();
  }

  private keep<Name, Sound>(all: Map<Name, Promise<Sound>>, name: Name, load: () => Promise<Sound>): Promise<Sound> {
    let sound = all.get(name);
    if (!sound) {
      all.set(name, (sound = load()));
      // It may work the next time.
      sound.catch(() => all.delete(name));
    }
    return sound;
  }
}
