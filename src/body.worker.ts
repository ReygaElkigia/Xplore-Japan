import { makeBody } from "./body-shape";

/** The model of the body takes a second or so to work out, and this is all that this worker does. */
const body = makeBody();
postMessage({ file: body.toFile(), parts: body.parts } satisfies MadeBody);

export interface MadeBody {
  file: Blob;
  parts: Record<string, [start: number, count: number]>;
}
