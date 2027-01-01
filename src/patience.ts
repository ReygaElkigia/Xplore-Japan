/** After so many milliseconds without a byte one asks anew. The last time, one waits for as long as it takes. */
const SILENCE = [7_000, 14_000];

/**
 * Sends a request, and once more when nothing comes any more. Now and then one of hundreds gets lost on its
 * way, and a whole place would wait for it. Gives a way to stop it.
 */
export function patiently(send: () => XMLHttpRequest | undefined): { abort(): void } {
  const left = [...SILENCE];
  let request: XMLHttpRequest | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    if (left.length) timer = setTimeout(again, left[0]);
  };
  const start = () => {
    request = send();
    if (!request) return;
    request.addEventListener("progress", wait);
    request.addEventListener("loadend", () => clearTimeout(timer));
    wait();
  };
  const again = () => {
    left.shift();
    request?.abort();
    start();
  };
  start();
  return { abort: () => request?.abort() };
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
