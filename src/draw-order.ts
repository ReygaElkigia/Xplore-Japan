import { BlendingState, Cartesian3, ContextLimits, DrawCommand, Pass, RenderState, type Scene, ShaderSource, WebGLConstants } from "cesium";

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
 * the colour of every hidden spot before it finds out. One view is enough on foot, where one
 * sees a few hundred metres.
 */
export class DrawOrder {
  private on = false;
  private readonly plain = new Map<number, object>();
  private readonly hidden = new Map<number, RenderState>();
  private readonly copies = new WeakMap<DrawCommand, DrawCommand>();
  private readonly facing = new WeakMap<DrawCommand, boolean>();
  private readonly first: RenderState;
  private readonly again: { map: RenderState; foot: RenderState };

  constructor(private readonly scene: Scene) {
    scene.logarithmicDepthBuffer = false;
    // The land gives way to the streets on it, by a few pixels at any distance.
    const land = { cull: { enabled: true }, polygonOffset: { enabled: true, factor: 5, units: 5 } };
    this.first = RenderState.fromCache({ ...land, depthTest: { enabled: true, func: WebGLConstants.LESS } });
    // A piece of land with more photos than fit into one shader gets the rest of them in a second turn.
    // Four places are taken in there: by the shape of the ground, its lamps, the lights of cars, and noise.
    ContextLimits._maximumTextureImageUnits -= 4;
    const again = { ...land, depthTest: { enabled: true, func: WebGLConstants.LEQUAL } };
    this.again = { map: RenderState.fromCache({ ...again, blending: BlendingState.ALPHA_BLEND }), foot: RenderState.fromCache(again) };
    this.walking = false;
    const view = scene._defaultView;
    this.copyLess();
    const collect = view.createPotentiallyVisibleSet;
    view.createPotentiallyVisibleSet = (of) => {
      this.renewLand(scene.frameState.commandList);
      collect.call(view, of);
      if (this.on) for (const frustum of view.frustumCommandsList) this.sort(frustum);
    };
  }

  set walking(on: boolean) {
    this.on = on;
    this.scene.farToNearRatio = on ? 1e7 : 1000;
    // On foot, the ground says with its alpha how much it mirrors. So nothing may be blended.
    const again = on ? this.again.foot : this.again.map;
    // The second pair is for a camera below the ground, where it is for a moment while a place loads. Cesium makes
    // that pair only if it is the first to set any of these, which it is not when the city's list arrives early.
    Object.assign(this.scene.globe._surface.tileProvider, {
      _renderState: this.first,
      _blendRenderState: again,
      _disableCullingRenderState: this.first,
      _disableCullingBlendRenderState: again,
    });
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
    const all = [...city.map((command) => this.depthOf(command)), ...things, ...city, ...flat, ...take(Pass.GLOBE)];
    commands[Pass.GLOBE] = all;
    indices[Pass.GLOBE] = all.length;
  }

  /** The same shape without any colour. */
  private depthOf(command: DrawCommand): DrawCommand {
    const shaded = (this.scene.shadowMap.enabled && command.derivedCommands.shadows?.receiveCommand) || command;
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
