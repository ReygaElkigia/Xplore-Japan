/** After so many milliseconds without a byte one asks anew. The last time, one waits for as long as it takes. */
const SILENCE = [7_000, 14_000];
/** And after so many when the line dropped, as it does on phones. Then one gives up. */
export const DROPPED = [1_000, 2_000, 4_000, 8_000, 16_000];

/**
 * Sends a request, and once more when nothing comes any more. Now and then one of hundreds gets lost on its
 * way, and a whole place would wait for it. Gives a way to stop it.
 */
export function patiently(send: () => XMLHttpRequest | undefined): { abort(): void } {
  const left = [...SILENCE];
  const pauses = [...DROPPED];
  let request: XMLHttpRequest | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    if (left.length) timer = setTimeout(again, left[0]);
  };
  const start = () => {
    const sent = (request = send());
    if (!sent) return;
    const { onerror } = sent;
    sent.onerror = (event) => {
      clearTimeout(timer);
      const pause = pauses.shift();
      if (pause) timer = setTimeout(start, pause);
      else onerror?.call(sent, event);
    };
    sent.addEventListener("progress", wait);
    sent.addEventListener("load", () => clearTimeout(timer));
    wait();
  };
  const again = () => {
    left.shift();
    request?.abort();
    start();
  };
  start();
  return {
    abort() {
      clearTimeout(timer);
      request?.abort();
    },
  };
}

/** A file from the network, or nothing where there is none. */
export function fileFrom(url: string, accept = "*/*"): Promise<Blob | undefined> {
  return new Promise((done, failed) => {
    patiently(() => {
      const request = new XMLHttpRequest();
      request.open("GET", url);
      request.responseType = "blob";
      request.setRequestHeader("Accept", accept);
      request.onload = () => done(request.status === 200 ? (request.response as Blob) : undefined);
      request.onerror = () => failed(new Error(`Could not load ${url}`));
      request.send();
      return request;
    });
  });
}
