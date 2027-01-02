import { Cartesian3, ContextLimits, DrawCommand, Pass, RenderState, type Scene, ShaderSource, Visibility, WebGLConstants } from "cesium";
import type { Sight } from "./houses-in-view";

/** Models that lie on the ground, such as roads. Most other things stand in front of them. */
export const onGround = new WeakSet<object>();

interface Frustum {
  commands: DrawCommand[][];
  indices: number[];
}

/**
 * The walls of the city take most of the work of a frame, and in a street most of them stand
 * behind others. So the chip first learns how far everything is, and then paints the nearest
 * things first and the ground last. What is hidden costs almost nothing that way.
 *
 * This only helps with a plain depth buffer: with Cesium's logarithmic one, the chip works out
 * the colour of every hidden spot before it finds out. One sees a few hundred metres here, for
 * which a single range of depths is enough.
 */
export class DrawOrder {
  private readonly plain = new Map<number, object>();
  private readonly hidden = new Map<number, RenderState>();
  private readonly copies = new WeakMap<DrawCommand, DrawCommand>();
  private readonly facing = new WeakMap<DrawCommand, boolean>();

  constructor(private readonly scene: Scene, sight: Sight) {
    scene.logarithmicDepthBuffer = false;
    // The land gives way to the streets on it, by a few pixels at any distance.
    const land = { cull: { enabled: true }, polygonOffset: { enabled: true, factor: 5, units: 5 } };
    const first = RenderState.fromCache({ ...land, depthTest: { enabled: true, func: WebGLConstants.LESS } });
    // A piece of land with more photos than fit into one shader gets the rest of them in a second turn.
    // Six places are taken in there: by the shape of the ground, the roofs over it, its lamps, the lights of cars, their
    // shadows, and noise.
    ContextLimits._maximumTextureImageUnits -= 6;
    // The ground says with its alpha how much it mirrors. So nothing may be blended.
    const again = RenderState.fromCache({ ...land, depthTest: { enabled: true, func: WebGLConstants.LEQUAL } });
    scene.farToNearRatio = 1e7;
    // The second pair is for a camera below the ground, where it is for a moment while a place loads. Cesium makes
    // that pair only if it is the first to set any of these, which it is not when the city's list arrives early.
    const { tileProvider } = scene.globe._surface;
    Object.assign(tileProvider, {
      _renderState: first,
      _blendRenderState: again,
      _disableCullingRenderState: first,
      _disableCullingBlendRenderState: again,
    });
    // Land behind the mist is not even fetched. What Cesium knows nothing about yet is ten million kilometres away for it.
    const { computeTileVisibility } = tileProvider;
    tileProvider.computeTileVisibility = (tile, ...more) => {
      const seen = computeTileVisibility.call(tileProvider, tile, ...more);
      return tile._distance > sight.view && tile._distance < 1e9 ? Visibility.NONE : seen;
    };
    const view = scene._defaultView;
    this.copyLess();
    this.wipeLess();
    const collect = view.createPotentiallyVisibleSet;
    view.createPotentiallyVisibleSet = (of) => {
      this.renewLand(scene.frameState.commandList);
      collect.call(view, of);
      for (const frustum of view.frustumCommandsList) this.sort(frustum);
    };
  }

  /** In every frame, Cesium copies the whole picture for effects that this app does not have. */
  private copyLess(): void {
    const { globeDepth, sceneFramebuffer } = this.scene._defaultView;
    if (!globeDepth) return;
    this.scene.useDepthPicking = false;
    globeDepth.executeCopyDepth = () => {};
    const { update } = sceneFramebuffer;
    sceneFramebuffer.update = (context, _, hdr) => update.call(sceneFramebuffer, context, { width: 1, height: 1 }, hdr, 1);
  }

  /** It also wipes every picture before it draws into it, the largest one three times, although most are drawn over from edge to edge. */
  private wipeLess(): void {
    const { context, postProcessStages: effects, _clearColorCommand: wipe, _defaultView: view } = this.scene;
    const gl = context._gl;
    const nothing = () => {};
    // These two are wiped again right after that. With the depths that goes faster than without.
    Object.assign(view.sceneFramebuffer, { clear: nothing });
    if (view.globeDepth) Object.assign(view.globeDepth, { clear: nothing });
    wipe.depth = 1;
    const { clear } = context;
    context.clear = (command, pass) => {
      // The last effect covers the whole page.
      if (command.framebuffer ?? pass?.framebuffer) clear.call(context, command, pass);
    };
    const { clear: wipeAll } = effects;
    effects.clear = (of) => {
      // On phones, the chip would fetch what was in a picture before, if one does not say that nobody needs it.
      gl.clear = () => gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]);
      wipeAll.call(effects, of);
      Reflect.deleteProperty(gl, "clear");
    };
  }

  /**
   * Cesium draws many pieces of the land with one command after another. It forgets that only
   * some of them say which way they face, and then paints the others as if in deep shadow.
   */
  private renewLand(commands: DrawCommand[]): void {
    for (const command of commands) {
      if (command.pass !== Pass.GLOBE) continue;
      const faces = !!command.owner?.data?.renderedMesh?.encoding.hasVertexNormals;
      if (this.facing.get(command) === faces) continue;
      this.facing.set(command, faces);
      command.derivedCommands.shadows = undefined;
      command.dirty = true;
    }
  }

  private sort({ commands, indices }: Frustum): void {
    const eye = this.scene.camera.positionWC;
    const take = (pass: number) => {
      const list = (commands[pass] ?? []).slice(0, indices[pass]).map((command) => {
        const { center, radius } = command.boundingVolume;
        return { command, away: Cartesian3.distance(center, eye) - (radius ?? 0) };
      });
      indices[pass] = 0;
      return list.sort((a, b) => a.away - b.away).map(({ command }) => command);
    };
    const own = take(Pass.OPAQUE);
    const flat = own.filter(({ owner }) => owner && onGround.has(owner));
    const things = own.filter((command) => !flat.includes(command));
    const city = take(Pass.CESIUM_3D_TILE);
    // What still waits for its shader must not stand there as a black shape.
    const ready = city.filter((command) => this.shaded(command).shaderProgram._program);
    // Further away, the mist hides all of it.
    const land = take(Pass.GLOBE);
    const all = [...ready.map((command) => this.depthOf(command)), ...things, ...city, ...flat, ...land];
    commands[Pass.GLOBE] = all;
    indices[Pass.GLOBE] = all.length;
  }

  /** What Cesium draws in the end: the version with shadows on it. */
  private shaded(command: DrawCommand): DrawCommand {
    return (this.scene.shadowMap.enabled && command.derivedCommands.shadows?.receiveCommand) || command;
  }

  /** The same shape without any colour. */
  private depthOf(command: DrawCommand): DrawCommand {
    const shaded = this.shaded(command);
    const copy = DrawCommand.shallowClone(command, this.copies.get(command));
    this.copies.set(command, copy);
    const { shaderProgram, renderState } = shaded;
    let program = this.plain.get(shaderProgram.id);
    if (!program) {
      program = this.scene.context.shaderCache.createDerivedShaderProgram(shaderProgram, "xploreDepth", {
        vertexShaderSource: shaderProgram.vertexShaderSource,
        fragmentShaderSource: new ShaderSource({ sources: ["void main() { out_FragColor = vec4(1.0); }"] }),
        attributeLocations: shaderProgram._attributeLocations,
      });
      this.plain.set(shaderProgram.id, program);
    }
    let state = this.hidden.get(renderState.id);
    if (!state) {
      const next = RenderState.getState(renderState);
      next.colorMask = { red: false, green: false, blue: false, alpha: false };
      // A little behind the real wall, so that the wall itself always passes.
      next.polygonOffset = { enabled: true, factor: 1, units: 2 };
      state = RenderState.fromCache(next);
      this.hidden.set(renderState.id, state);
    }
    return Object.assign(copy, { shaderProgram: program, renderState: state, uniformMap: shaded.uniformMap, castShadows: false, receiveShadows: false, derivedCommands: {} });
  }
}
