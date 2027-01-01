import { DracoLoader, GltfDracoLoader, RuntimeError, TaskProcessor } from "cesium";
import { fitter, type Unpacked } from "./wall-fitter";

/** So many workers unpack city models at the same time, which leaves some of the processor to the rest of the page. */
const WORKERS = Math.min(3, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
/** So many models may lie ready for each of them. They are only handed out once per frame. */
const AHEAD = 10;

/**
 * City models come packed. Cesium has a single worker for that, and asks for each model that waits again
 * in every frame. It copied all its data each time before it found that it still had to wait: more than a
 * gigabyte of waste on the way to a busy place.
 *
 * It would also leave the corners as small whole numbers, for the shader to work out. Some cities have
 * plain ones, and every shader would be needed twice.
 *
 * On its way, each model also passes by the worker that measures walls.
 */
export function prepareUnpacking(): void {
  // All browsers that can run the game can do that. Trying it out takes a second at the start, and everything waits for it.
  TaskProcessor._canTransferArrayBuffer = true;

  let workers: InstanceType<typeof TaskProcessor>[] | undefined;
  DracoLoader._getDecoderTaskProcessor = () => {
    workers ??= start();
    return workers.reduce((a, b) => (b._activeTasks < a._activeTasks ? b : a));
  };

  const { process } = GltfDracoLoader.prototype;
  GltfDracoLoader.prototype.process = function (frameState) {
    const { _activeTasks, _maximumActiveTasks } = DracoLoader._getDecoderTaskProcessor();
    const free = DracoLoader._taskProcessorReady && _activeTasks < _maximumActiveTasks;
    // What is in work or done goes on as usual, and so does the message that unpacking failed.
    return free || this._decodePromise || DracoLoader._error ? process.call(this, frameState) : false;
  };
}

function start() {
  const workers = Array.from({ length: WORKERS }, () => new TaskProcessor("decodeDraco", AHEAD));
  for (const worker of workers) {
    const { scheduleTask } = worker;
    worker.scheduleTask = (task, moved) => scheduleTask.call(worker, { ...task, dequantizeInShader: false }, moved)?.then((unpacked) => fitter.measure(unpacked as Unpacked));
  }
  Promise.all(workers.map((worker) => worker.initWebAssemblyModule({ wasmBinaryFile: "ThirdParty/draco_decoder.wasm" }))).then(
    (ready) => {
      if (ready.every(Boolean)) DracoLoader._taskProcessorReady = true;
      else DracoLoader._error = new RuntimeError("Could not start the workers that unpack city models.");
    },
    (err: unknown) => (DracoLoader._error = err),
  );
  return workers;
}
