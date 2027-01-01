import { BoundingRectangle, type CesiumWidget, PassState, type PostProcessStage } from "cesium";
import { NOISE } from "./ground-light";
import { GRAIN } from "./look";
import { shared } from "./shared";

/**
 * The last step of a frame. A picture with fewer pixels than the page would be blurred if it were just stretched.
 * So this looks which way the edges run around each spot, and takes more from the pixels along an edge than from
 * those across it. The idea is that of AMD's FidelityFX Super Resolution 1.
 */
const STRETCH = /* glsl */ `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;
${NOISE}
${GRAIN}
ivec2 last;
vec3 at_(ivec2 p) { return texelFetch(colorTexture, clamp(p, ivec2(0), last), 0).rgb; }
float bright(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
// The way across the edge at one pixel, from those around it, and how clear that edge is.
void edgeAt(float share, float up, float left, float here, float right, float down, inout vec2 across, inout float clear) {
  vec2 slope = vec2(right - left, down - up);
  vec2 most = max(max(abs(vec2(right, down) - here), abs(here - vec2(left, up))), 1e-5), sure = min(abs(slope) / most, 1.0);
  across += slope * share;
  clear += dot(sure, sure) * share;
}
// The colour at f between the four pixels c, the first of which is at the spot at.
vec3 along(ivec2 at, vec2 f, vec3 c[4], vec3 low, vec3 high) {
  // These and the eight around them.
  const ivec2 AROUND[12] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1), ivec2(0, -1), ivec2(1, -1), ivec2(-1, 0), ivec2(2, 0), ivec2(-1, 1), ivec2(2, 1), ivec2(0, 2), ivec2(1, 2));
  vec3 all[12];
  float b[12];
  for (int i = 0; i < 12; i++) { all[i] = i < 4 ? c[i] : at_(at + AROUND[i]); b[i] = bright(all[i]); }
  vec2 across = vec2(0.0), g = 1.0 - f;
  float clear = 0.0;
  edgeAt(g.x * g.y, b[4], b[6], b[0], b[1], b[2], across, clear);
  edgeAt(f.x * g.y, b[5], b[0], b[1], b[7], b[3], across, clear);
  edgeAt(g.x * f.y, b[0], b[8], b[2], b[3], b[10], across, clear);
  edgeAt(f.x * f.y, b[1], b[2], b[3], b[9], b[11], across, clear);
  across = dot(across, across) < 3e-5 ? vec2(1.0, 0.0) : normalize(across);
  clear *= 0.25 * clear;
  // Narrow across the edge and long beside it, with a little less than nothing further out, which keeps it sharp.
  vec2 narrow = vec2(mix(1.0, 1.0 / max(abs(across.x), abs(across.y)), clear), 1.0 - 0.5 * clear);
  float lobe = 0.5 - 0.29 * clear, shares = 0.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    vec2 off = vec2(AROUND[i]) - f, turned = vec2(dot(off, across), dot(off, vec2(-across.y, across.x))) * narrow;
    float far = min(dot(turned, turned), 1.0 / lobe), u = 0.4 * far - 1.0, v = lobe * far - 1.0;
    float share = (1.5625 * u * u - 0.5625) * v * v;
    sum += all[i] * share;
    shares += share;
  }
  return clamp(sum / shares, low, high);
}
void main() {
  ivec2 size = textureSize(colorTexture, 0);
  vec3 color;
  if (size == ivec2(czm_viewport.zw)) color = texelFetch(colorTexture, ivec2(gl_FragCoord.xy), 0).rgb;
  else {
    last = size - 1;
    vec2 p = v_textureCoordinates * vec2(size) - 0.5, f = fract(p);
    ivec2 at = ivec2(floor(p));
    vec3 c[4] = vec3[](at_(at), at_(at + ivec2(1, 0)), at_(at + ivec2(0, 1)), at_(at + ivec2(1, 1)));
    vec3 low = min(min(c[0], c[1]), min(c[2], c[3])), high = max(max(c[0], c[1]), max(c[2], c[3])), apart = high - low;
    // Nothing gets sharper where all is the same, as in most of the sky and the street.
    if (max(apart.r, max(apart.g, apart.b)) < 0.03) color = mix(mix(c[0], c[1], f.x), mix(c[2], c[3], f.x), f.y);
    else color = along(at, f, c, low, high);
  }
  out_FragColor = vec4(grainy(color), 1.0);
}
`;

/** Draws the street with fewer pixels than the page has, as they take most of the time, and brings it onto the page. */
export class Screen {
  private part = 1;

  constructor(private readonly widget: CesiumWidget) {
    const { scene } = widget;
    const { context, postProcessStages: effects } = scene;
    const gl = context._gl;
    // Whatever Cesium draws into, it makes as large as it takes the page to be.
    const some = (pixels: number) => Math.max(1, Math.round(pixels * this.part));
    Object.defineProperties(context, { drawingBufferWidth: { get: () => some(gl.drawingBufferWidth) }, drawingBufferHeight: { get: () => some(gl.drawingBufferHeight) } });
    const { resize } = widget;
    widget.resize = () => {
      resize.call(widget);
      // How finely the city is loaded must not depend on this.
      scene.pixelRatio = devicePixelRatio * widget.resolutionScale * this.part;
    };
    // Cesium lets its steps know of a new size one frame late, and half of that one would stay dark.
    const { update } = effects;
    let size = "";
    effects.update = (...how) => {
      update.apply(effects, how);
      const now = `${context.drawingBufferWidth} ${context.drawingBufferHeight}`;
      if (now !== size) update.apply(effects, how);
      size = now;
    };
    const page = new PassState(context);
    const onto = () => {
      page.viewport = new BoundingRectangle(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      return page;
    };
    const stretch = context.createViewportQuadCommand(STRETCH, { uniformMap: { colorTexture: () => effects.outputTexture }, owner: this });
    // With as many pixels as the page has, nothing is left to stretch. Then the last effect paints the page itself, which saves a step.
    // Not the first time, though: that is when the shader for stretching is made.
    let [begun, painted] = [false, false];
    const last = effects.getStageByName("xplore_air") as PostProcessStage;
    const { execute } = last;
    last.execute = (...how) => {
      const command = last._command;
      if (command && begun && this.part === 1) {
        command.execute = () => {
          Reflect.deleteProperty(command, "execute");
          command.framebuffer = undefined;
          command.execute(context, onto());
          painted = true;
        };
      }
      execute.apply(last, how);
    };
    effects.copy = () => {
      if (!painted) stretch.execute(context, onto());
      begun = true;
      painted = false;
    };
  }

  /** Sets how many pixels the page gets for each one of the device, and the share of them that is really drawn, both along its sides. */
  set(fine: number, part = 1): void {
    this.widget.resolutionScale = fine;
    this.part = shared.fine = part;
  }
  /** Draws one frame with so many times the pixels of the page. */
  once(sharp: number, keep: (canvas: HTMLCanvasElement) => void): void {
    const { widget, part } = this;
    const { resolutionScale: fine } = widget;
    this.set(Math.min(2.5, sharp / devicePixelRatio));
    widget.resize();
    widget.render();
    // The browser clears the canvas as soon as this turn is over.
    keep(widget.canvas);
    this.set(fine, part);
    widget.resize();
  }
}
