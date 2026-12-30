/**
 * Turns facade photos into BC1 textures, which take an eighth of the graphics
 * memory of a plain image, or BC3 (a quarter) for those with transparent parts. The work runs on the graphics chip, in a context of
 * its own, so the city keeps moving while photos come in.
 */
export interface CompressRequest {
  id: number;
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
  limit: number;
  alpha: boolean;
}
export interface CompressReply {
  id: number;
  width?: number;
  height?: number;
  /** One buffer per mip level, largest first. */
  levels?: Uint8Array<ArrayBuffer>[];
}

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

// Each output pixel is one block of 4 x 4 image pixels: two colours, and for
// every pixel a two-bit position on the line between them.
const fragment = (alpha: boolean) => `#version 300 es
#define ALPHA ${alpha ? 1 : 0}
precision highp float;
precision highp int;
uniform sampler2D image;
uniform int level;
out uvec4 block;

uint to565(vec3 c) {
  uvec3 q = uvec3(clamp(c, 0.0, 1.0) * vec3(31.0, 63.0, 31.0) + 0.5);
  return (q.r << 11) | (q.g << 5) | q.b;
}
vec3 from565(uint c) {
  return vec3(float(c >> 11), float((c >> 5) & 63u), float(c & 31u)) / vec3(31.0, 63.0, 31.0);
}
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 4;
  ivec2 last = textureSize(image, level) - 1;
  vec3 p[16];
  float alpha[16];
  float aLow = 1.0, aHigh = 0.0;
  vec3 mean = vec3(0.0), low = vec3(1.0), high = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 texel = texelFetch(image, min(base + ivec2(i & 3, i >> 2), last), level);
    p[i] = texel.rgb;
    alpha[i] = texel.a; aLow = min(aLow, texel.a); aHigh = max(aHigh, texel.a);
    mean += p[i]; low = min(low, p[i]); high = max(high, p[i]);
  }
  mean /= 16.0;
  // Main direction in which the colours of this block vary.
  vec3 d0 = vec3(0.0), d1 = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    vec3 d = p[i] - mean;
    d0 += d * d;
    d1 += d.rgb * d.gbr;
  }
  vec3 axis = high - low + 1e-4;
  for (int i = 0; i < 4; i++) {
    axis = vec3(dot(axis, vec3(d0.r, d1.r, d1.b)), dot(axis, vec3(d1.r, d0.g, d1.g)), dot(axis, vec3(d1.b, d1.g, d0.b)));
    axis /= max(max(abs(axis.r), max(abs(axis.g), abs(axis.b))), 1e-9);
  }
  axis = normalize(axis + 1e-6);
  float from = 1e9, to = -1e9;
  for (int i = 0; i < 16; i++) {
    float t = dot(p[i] - mean, axis);
    from = min(from, t); to = max(to, t);
  }
  float inset = (to - from) / 32.0;
  uint c0 = to565(mean + axis * (to - inset)), c1 = to565(mean + axis * (from + inset));
  if (c0 < c1) { uint swap = c0; c0 = c1; c1 = swap; }
  uint bits = 0u;
  if (c0 != c1) {
    vec3 a = from565(c0), line = from565(c1) - a;
    float scale = 3.0 / dot(line, line);
    for (int i = 0; i < 16; i++) {
      int step = int(clamp(dot(p[i] - a, line) * scale, 0.0, 3.0) + 0.5);
      uint code = step == 0 ? 0u : step == 3 ? 1u : step == 1 ? 2u : 3u;
      bits |= code << uint(i * 2);
    }
  }
#if ALPHA
  uint a0 = uint(aHigh * 255.0 + 0.5), a1 = uint(aLow * 255.0 + 0.5);
  uint first = 0u, second = 0u;
  if (a0 > a1) {
    for (int i = 0; i < 16; i++) {
      int step = int(clamp((aHigh - alpha[i]) / (aHigh - aLow), 0.0, 1.0) * 7.0 + 0.5);
      uint code = step == 0 ? 0u : step == 7 ? 1u : uint(step + 1);
      if (i < 8) first |= code << uint(i * 3); else second |= code << uint((i - 8) * 3);
    }
  }
  block = uvec4(a0 | (a1 << 8) | ((first & 0xffffu) << 16), (first >> 16) | (second << 8), c0 | (c1 << 16), bits);
#else
  block = uvec4(c0, c1, bits & 0xffffu, bits >> 16);
#endif
}`;

function setup() {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { antialias: false, depth: false });
  if (!gl) return null;
  const build = (alpha: boolean) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment(alpha)]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Texture encoder did not compile");
    return { program, level: gl.getUniformLocation(program, "level") };
  };
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  return {
    gl,
    opaque: build(false),
    alpha: build(true),
    framebuffer: gl.createFramebuffer(),
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
  };
}

const encoder = setup();

/** Block compression with mip levels needs sides that are powers of two. */
function side(size: number, limit: number): number {
  return Math.max(4, Math.min(limit, 2 ** Math.ceil(Math.log2(size / 1.2))));
}

async function compress({ bytes, type, limit, alpha }: CompressRequest): Promise<Omit<CompressReply, "id">> {
  if (!encoder) return {};
  const { gl } = encoder;
  const options: ImageBitmapOptions = { premultiplyAlpha: "none", colorSpaceConversion: "none" };
  let image = await createImageBitmap(new Blob([bytes], { type }), options);
  const width = side(image.width, Math.min(limit, encoder.maxSize));
  const height = side(image.height, Math.min(limit, encoder.maxSize));
  if (width !== image.width || height !== image.height) {
    const original = image;
    image = await createImageBitmap(original, { ...options, resizeWidth: width, resizeHeight: height, resizeQuality: "medium" });
    original.close();
  }

  const source = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, source);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  image.close();

  // Opaque blocks are four 16-bit numbers, those with transparency four of 32 bits.
  const { program, level } = alpha ? encoder.alpha : encoder.opaque;
  const blocks = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, blocks);
  gl.renderbufferStorage(gl.RENDERBUFFER, alpha ? gl.RGBA32UI : gl.RGBA16UI, width / 4, height / 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, encoder.framebuffer);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, blocks);
  gl.useProgram(program);
  const short = !alpha && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_SHORT;
  const bytesPerRead = short ? 8 : 16;

  // All levels go into one buffer on the graphics chip, which is collected once
  // it is ready. Reading each level directly would stall on every one of them.
  const sizes: [number, number][] = [];
  for (let l = 0; Math.max(width, height) >> l > 0; l++)
    sizes.push([Math.ceil(Math.max(1, width >> l) / 4), Math.ceil(Math.max(1, height >> l) / 4)]);
  const total = sizes.reduce((n, [w, h]) => n + w * h * bytesPerRead, 0);
  const pack = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, total, gl.STREAM_READ);
  let at = 0;
  for (const [l, [w, h]] of sizes.entries()) {
    gl.viewport(0, 0, w, h);
    gl.uniform1i(level, l);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, w, h, gl.RGBA_INTEGER, short ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, at);
    at += w * h * bytesPerRead;
  }
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.deleteRenderbuffer(blocks);
  gl.deleteTexture(source);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
  gl.flush();
  while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) {
    if (gl.isContextLost()) return {};
    await new Promise((r) => setTimeout(r, 2));
  }
  gl.deleteSync(fence);
  const read = new Uint8Array(total);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, read);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.deleteBuffer(pack);
  if (gl.getError() !== gl.NO_ERROR) return {};

  const narrow = alpha || short ? read : new Uint8Array(Uint16Array.from(new Uint32Array(read.buffer)).buffer);
  const perBlock = alpha ? 16 : 8;
  at = 0;
  const levels = sizes.map(([w, h]) => narrow.slice(at, (at += w * h * perBlock)));
  return { width, height, levels };
}

// An unpacked photo can take 64 MB, so only a few are open at the same time.
const AT_ONCE = 4;
const queue: CompressRequest[] = [];
let busy = 0;

async function next(): Promise<void> {
  if (busy >= AT_ONCE || !queue.length) return;
  busy++;
  const request = queue.shift()!;
  const result = await compress(request).catch(() => ({}) as Omit<CompressReply, "id">);
  const reply: CompressReply = { id: request.id, ...result };
  self.postMessage(reply, { transfer: result.levels?.map((l) => l.buffer) ?? [] });
  busy--;
  void next();
}

self.onmessage = ({ data }: MessageEvent<CompressRequest>) => {
  queue.push(data);
  void next();
};
