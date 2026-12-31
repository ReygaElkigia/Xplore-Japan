export {};

/** Parts of Cesium that exist at runtime but are missing from its type definitions. */
declare module "cesium" {
  interface EmbeddedImage {
    uint8Array: Uint8Array<ArrayBuffer>;
    format: string;
    flipY: boolean;
    skipColorSpaceConversion: boolean;
  }
  export const GltfImageLoader: { _loadImageFromTypedArray(image: EmbeddedImage): Promise<unknown> };
  export const GltfLoaderUtil: { createSampler(options: object): Sampler };
  export const DracoLoader: {
    _taskProcessorReady: boolean;
    _error?: unknown;
    _getDecoderTaskProcessor(): TaskProcessor;
  };
  interface TaskProcessor {
    readonly _activeTasks: number;
    readonly _maximumActiveTasks: number;
  }
  interface ImageBasedLighting {
    update(): void;
  }
  export const GltfDracoLoader: { prototype: { _decodePromise?: Promise<unknown>; process(frameState: unknown): boolean | undefined } };
  export class Sampler {
    constructor(options: object);
    wrapS: number;
    wrapT: number;
    magnificationFilter: number;
  }
  export const ShadowMapShader: {
    createShadowCastFragmentShader(fs: { sources: string[] }, ...rest: unknown[]): { sources: string[] };
    createShadowReceiveFragmentShader(fs: unknown, map: unknown, cast: boolean, isTerrain: boolean, hasNormal: boolean): { sources: string[] };
  };
  interface Primitive {
    attributes: { name: string }[];
    material?: { metallicRoughness?: { baseColorFactor?: unknown; metallicFactor?: number; roughnessFactor?: number }; emissiveFactor?: unknown };
  }
  interface ModelAttribute {
    semantic?: string;
    setIndex?: number;
    count: number;
    componentDatatype: number;
    buffer?: { sizeInBytes: number };
    byteOffset?: number;
    byteStride?: number;
    quantization?: { componentDatatype: number };
  }
  namespace ComponentDatatype {
    function getSizeInBytes(type: number): number;
  }
  interface ModelPrimitive {
    attributes: ModelAttribute[];
    featureIds: { setIndex?: number }[];
    indices?: object;
    /** 4 for triangles. */
    primitiveType: number;
  }
  interface Model {
    readonly sceneGraph: { _runtimeNodes: ({ runtimePrimitives: ModelPart[] } | undefined)[] };
  }
  interface ModelPart {
    primitive: ModelPrimitive;
    boundingSphere: BoundingSphere;
    drawCommand?: { modelMatrix: Matrix4; _derivedCommands: { command: DrawCommand }[] };
  }
  /** Reads the shape of a model back from the graphics chip. */
  export const ModelReader: {
    forEachPrimitive(model: Model, options: object, callback: (runtime: object, primitive: ModelPrimitive, instances: { transform: Matrix4 }[]) => void): void;
    readAttributeAsTypedArray(attribute: ModelAttribute): Float32Array;
    readIndicesAsTypedArray(indices: object): Uint16Array | Uint32Array;
  };
  export const ModelUtility: {
    getAttributeBySemantic(primitive: ModelPrimitive, semantic: string, setIndex?: number): ModelAttribute | undefined;
    getFeatureIdsByLabel(featureIds: ModelPrimitive["featureIds"], label: string | number): { setIndex?: number } | undefined;
  };
  interface Cesium3DTile {
    /** All tiles of the city lie between two lines of longitude and two of latitude. */
    readonly boundingVolume: { rectangle: Rectangle };
  }
  interface Cesium3DTileContent {
    _model?: Model;
  }
  export const GeometryPipelineStage: {
    process(resources: { model: { customShader?: CustomShader } }, primitive: Primitive, frameState: unknown): void;
  };
  interface AutomaticUniform {
    getDeclaration(name: string): string;
  }
  export const AutomaticUniforms: Record<string, AutomaticUniform> & {
    czm_viewport: { constructor: new (options: { size: number; datatype: number; getValue(state: never): unknown }) => AutomaticUniform };
  };
  export class ShaderSource {
    static _czmBuiltinsAndUniforms: Record<string, string>;
    constructor(options: { sources: string[] });
  }
  export const Pass: Record<"GLOBE" | "OPAQUE" | "CESIUM_3D_TILE", number>;
  export const ContextLimits: { _maximumTextureImageUnits: number };
  export class RenderState {
    readonly id: number;
    static getState(state: RenderState): { colorMask: object; polygonOffset: object };
    static fromCache(state: object): RenderState;
  }
  export interface ShaderProgram {
    id: number;
    vertexShaderSource: object;
    _attributeLocations?: Record<string, number>;
    _vertexShaderText: string;
    _fragmentShaderText: string;
    _program?: WebGLProgram;
    /** Asking for these prepares the program. */
    readonly allUniforms: object;
    isDestroyed(): boolean;
  }
  export class DrawCommand {
    static shallowClone(command: DrawCommand, result?: DrawCommand): DrawCommand;
    pass?: number;
    /** Whether something about it has changed since the last picture. */
    dirty: boolean;
    boundingVolume: { center: Cartesian3; radius?: number };
    /** Whether it is left out where its bounding volume cannot be seen. */
    cull: boolean;
    /** The piece of ground it draws, if it draws one. */
    owner?: { _distance?: number; data?: { renderedMesh?: { encoding: { hasVertexNormals: boolean } } } };
    shaderProgram: ShaderProgram;
    renderState: RenderState;
    uniformMap: object;
    derivedCommands: { shadows?: { receiveCommand?: DrawCommand } };
  }
  export const WebGLConstants: Record<"FLOAT" | "FLOAT_VEC3" | "FLOAT_VEC4" | "SAMPLER_2D" | "LESS" | "REPEAT", number>;
  /** A picture on the graphics chip. */
  export class Texture {
    constructor(options: object);
    sampler: Sampler;
    copyFrom(options: { source: object }): void;
    generateMipmap(): void;
    destroy(): void;
  }
  interface PostProcessStageCollection {
    getOutputTexture(stage: string): Texture | undefined;
  }
  interface CesiumWidget {
    /** Stops drawing. */
    _onRenderError: (scene: Scene, error: unknown) => void;
  }
  interface Globe {
    _surfaceShaderSet: { baseFragmentShaderSource: { sources: string[] } };
    _surface: { tileProvider: object };
  }
  interface ShadowMap {
    /** The maps of shadows, from the nearest part of the view to the farthest. */
    _passes: { passState: object; cullingVolume: CullingVolume }[];
    update(frameState: unknown): void;
    _outOfView: boolean;
    /** Metres to where each map ends. The last number is where shadows end. */
    _cascadeSplits: Cartesian4[];
  }
  interface Scene {
    context: {
      _gl: WebGL2RenderingContext;
      halfFloatingPointTexture: boolean;
      colorBufferHalfFloat: boolean;
      shaderCache: { createDerivedShaderProgram(from: ShaderProgram, key: string, options: object): object };
      draw(command: DrawCommand, pass?: object, program?: ShaderProgram, uniforms?: object): void;
    };
    readonly frameState: { cullingVolume: CullingVolume; commandList: DrawCommand[] };
    readonly _computeEngine: { execute(command: object): void };
    farToNearRatio: number;
    _defaultView: {
      createPotentiallyVisibleSet(scene: Scene): void;
      frustumCommandsList: { commands: DrawCommand[][]; indices: number[] }[];
      globeDepth?: { executeCopyDepth(): void };
      sceneFramebuffer: { update(context: object, viewport: { width: number; height: number }, hdr: boolean, samples: number): void };
    };
    preloadFlightCamera: Camera;
    preloadFlightCullingVolume: CullingVolume | undefined;
  }
  interface Camera {
    canPreloadFlight(): boolean;
  }
  interface Cesium3DTile {
    parent: Cesium3DTile | undefined;
    /** 0 adds to the parent tile, 1 replaces it. */
    refine: number;
    readonly contentReady: boolean;
  }
}
