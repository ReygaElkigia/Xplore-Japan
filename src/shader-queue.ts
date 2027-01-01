import type { DrawCommand, Scene, ShaderProgram } from "cesium";
import { LEVEL } from "./relief";
import { drawn } from "./shadow-maps";

interface Work {
  program: WebGLProgram;
  shaders: WebGLShader[];
}

/** Ground so many metres away is hidden by mist, or on the other side of the earth. */
const FAR = 1000;

/**
 * Cesium waits for each new shader, one after the other, and the page stands still for up to a
 * second every time. Here the graphics driver gets them as soon as something needs them, and works
 * on all of them at once in the background. What waits for its shader is left out for a moment.
 */
export class ShaderQueue {
  private readonly work = new Map<ShaderProgram, Work>();
  private readonly gl: WebGL2RenderingContext;
  private readonly done: number = 0;
  /** Shaders of pieces of ground that stood in for others while nobody could see them. */
  private readonly later = new Set<ShaderProgram>();
  private covered = true;
  /** Something is drawn that Cesium does only once. */
  private once = false;

  constructor(private readonly scene: Scene) {
    const { context } = scene;
    this.gl = context._gl;
    const parallel = this.gl.getExtension("KHR_parallel_shader_compile");
    // Without it one cannot ask whether a shader is ready, only wait for it.
    if (!parallel) return;
    this.done = parallel.COMPLETION_STATUS_KHR;
    const draw = context.draw;
    context.draw = (command: DrawCommand, pass?: object, program = command.shaderProgram, uniforms?: object) => {
      if (program._program || !this.mayWait(program, command) || this.ready(program, command)) draw.call(context, command, pass, program, uniforms);
    };
    const engine = scene._computeEngine;
    const { execute } = engine;
    engine.execute = (command) => {
      this.once = true;
      try {
        execute.call(engine, command);
      } finally {
        this.once = false;
      }
    };
  }

  /**
   * Shaders with our own light in them are the slow ones. They, and the shadows, may come a moment later,
   * as they are drawn again in the next frame. Not the ground nearby, where one would look through a hole for
   * longer than what stands in for it is there, and not a view that looks for what is in the way of the player.
   */
  private mayWait({ _fragmentShaderText: text }: ShaderProgram, { owner }: DrawCommand): boolean {
    if (this.once || text.includes("czm_non_pick_main")) return false;
    if (this.unseen || drawn.map !== undefined) return true;
    return text.includes("skyShare") && (!text.includes("walkedGround") || (owner?._distance ?? 0) > FAR || this.standsIn(owner));
  }

  /** Whether a piece of ground is there for a few frames, until finer ones have arrived: it is a coarse one, or has no shape of its own yet. */
  private standsIn(owner: DrawCommand["owner"]): boolean {
    if (owner?.level === undefined || this.scene.globe.tilesLoaded) return false;
    return owner.level <= LEVEL || !owner.data?.vertexArray;
  }

  /** The loading screen covers the picture, so anything may be missing in it. */
  get unseen(): boolean {
    return this.covered;
  }

  set unseen(covered: boolean) {
    this.covered = covered;
    if (covered) return;
    for (const shader of this.later) if (!shader.isDestroyed() && !shader._program && !this.work.has(shader)) this.work.set(shader, this.begin(shader));
    this.later.clear();
  }

  /** How many shaders are not ready yet. */
  get left(): number {
    let left = 0;
    for (const [shader, { program }] of this.work) {
      if (shader.isDestroyed()) this.drop(shader);
      else if (!this.gl.getProgramParameter(program, this.done)) left++;
    }
    return left;
  }

  private ready(shader: ShaderProgram, command: DrawCommand): boolean {
    const { gl } = this;
    let work = this.work.get(shader);
    if (!work) {
      const { owner } = command;
      if (this.unseen && this.standsIn(owner)) {
        // Nobody sees it, and there are many kinds of them, each of which keeps the driver busy for a second. The
        // player only ever gets to see those of fine ground, when looking around quickly. They come after the arrival.
        if (owner!.level! > LEVEL) this.later.add(shader);
        return false;
      }
      this.work.set(shader, (work = this.begin(shader)));
      return false;
    }
    if (!gl.getProgramParameter(work.program, this.done)) return false;
    // If there is a mistake in it, Cesium does it once more and says what is wrong.
    if (!gl.getProgramParameter(work.program, gl.LINK_STATUS)) this.drop(shader);
    else this.adopt(shader, work);
    return true;
  }

  private begin(shader: ShaderProgram): Work {
    const { gl } = this;
    const program = gl.createProgram();
    const shaders = ([[gl.VERTEX_SHADER, shader._vertexShaderText], [gl.FRAGMENT_SHADER, shader._fragmentShaderText]] as const).map(([type, text]) => {
      const part = gl.createShader(type)!;
      gl.shaderSource(part, text);
      gl.compileShader(part);
      gl.attachShader(program, part);
      return part;
    });
    for (const [name, at] of Object.entries(shader._attributeLocations ?? {})) gl.bindAttribLocation(program, at, name);
    gl.linkProgram(program);
    return { program, shaders };
  }

  /** Lets Cesium go through its own steps, and gives it the finished program instead of a new one. */
  private adopt(shader: ShaderProgram, { program, shaders }: Work): void {
    const { gl } = this;
    const nothing = () => {};
    const steps = { createProgram: () => program, createShader: nothing, shaderSource: nothing, compileShader: nothing, attachShader: nothing, bindAttribLocation: nothing, linkProgram: nothing, deleteShader: nothing };
    Object.assign(gl, steps);
    try {
      void shader.allUniforms;
    } finally {
      for (const name of Object.keys(steps)) Reflect.deleteProperty(gl, name);
    }
    for (const part of shaders) gl.deleteShader(part);
    this.work.delete(shader);
  }

  private drop(shader: ShaderProgram): void {
    const work = this.work.get(shader);
    this.work.delete(shader);
    this.gl.deleteProgram(work?.program ?? null);
    for (const part of work?.shaders ?? []) this.gl.deleteShader(part);
  }
}
