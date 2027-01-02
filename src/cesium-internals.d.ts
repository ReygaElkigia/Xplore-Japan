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
  namespace TaskProcessor {
    /** Whether workers can take over memory from the page. Unless it is known, Cesium tries that out first. */
    let _canTransferArrayBuffer: boolean | undefined;
  }
  interface TaskProcessor {
    readonly _activeTasks: number;
    readonly _maximumActiveTasks: number;
  }
  namespace Resource {
    const _Implementations: { loadWithXhr(...request: unknown[]): Pick<XMLHttpRequest, "abort"> | undefined };
  }
  interface CustomShader {
    /** What gives the shader its numbers and pictures. */
    readonly uniformMap: Record<string, () => unknown>;
  }
  interface ImageBasedLighting {
    update(): void;
  }
  export const GltfDracoLoader: { prototype: { _decodePromise?: Promise<unknown>; readonly _gltfResource: Resource; readonly _gltf?: { extensions?: { CESIUM_RTC?: { center: [number, number, number] } }; nodes: { translation?: [number, number, number] }[]; meshes: { primitives: { extensions?: { KHR_draco_mesh_compression?: { bufferView: number } } }[] }[] }; process(frameState: { camera: Camera }): boolean | undefined } };
  export class Sampler {
    static readonly NEAREST: Sampler;
    constructor(options: object);
    wrapS: number;
    wrapT: number;
    magnificationFilter: number;
  }
  export const ShadowMapShader: {
    createShadowCastFragmentShader(fs: { sources: string[] }, ...rest: unknown[]): { sources: string[] };
    createShadowReceiveFragmentShader(fs: unknown, map: unknown, cast: boolean, isTerrain: boolean, hasNormal: boolean): { sources: string[] };
  };
  /** Numbers for each point, on the graphics chip. */
  export interface VertexBuffer {
    sizeInBytes: number;
    /** Whether it goes away with what is drawn from it. */
    vertexArrayDestroyable: boolean;
    destroy(): void;
    copyFromArrayView(view: ArrayBufferView): void;
  }
  export const Buffer: {
    createVertexBuffer(options: { context: object; typedArray?: ArrayBufferView; usage: number }): VertexBuffer;
    createIndexBuffer(options: { context: object; typedArray: ArrayBufferView; usage: number; indexDatatype: number }): VertexBuffer;
  };
  export const BufferUsage: Record<"STATIC_DRAW" | "STREAM_DRAW", number>;
  /** Which numbers each point of a shape has. */
  export class VertexArray {
    constructor(options: { context: object; attributes: object[] });
  }
  interface Primitive {
    attributes: ModelAttribute[];
    material?: { metallicRoughness?: { baseColorTexture?: unknown; baseColorFactor?: unknown; metallicFactor?: number; roughnessFactor?: number }; emissiveFactor?: unknown };
  }
  interface ModelAttribute {
    name: string;
    semantic?: string;
    setIndex?: number;
    count: number;
    type: string;
    componentDatatype: number;
    normalized: boolean;
    buffer?: VertexBuffer;
    /** The same for all points, where there is no buffer. */
    constant?: number[];
    byteOffset?: number;
    byteStride?: number;
    quantization?: { componentDatatype: number };
  }
  namespace ComponentDatatype {
    function getSizeInBytes(type: number): number;
  }
  interface ModelPrimitive {
    attributes: ModelAttribute[];
    material?: Primitive["material"];
    featureIds: { setIndex?: number }[];
    indices?: { count: number; indexDatatype: number; buffer?: VertexBuffer };
    /** 4 for triangles. */
    primitiveType: number;
  }
  export interface FrameState {
    /** What the commands are gathered for. */
    readonly passes: { render: boolean };
  }
  interface Model {
    readonly sceneGraph: {
      _runtimeNodes: ({ runtimePrimitives: ModelPart[] } | undefined)[];
      /** Adds what draws the model to the commands of this frame. */
      pushDrawCommands(frame: FrameState): void;
    };
    update(frame: FrameState): void;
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
    getAttributeBySemantic(primitive: Pick<ModelPrimitive, "attributes">, semantic: string, setIndex?: number): ModelAttribute | undefined;
    getFeatureIdsByLabel(featureIds: ModelPrimitive["featureIds"], label: string | number): { setIndex?: number } | undefined;
  };
  interface HeightmapTerrainData {
    /** How many points there are from west to east. */
    readonly _width: number;
  }
  interface Cesium3DTile {
    /** All tiles of the city lie between two lines of longitude and two of latitude. */
    readonly boundingVolume: { rectangle: Rectangle };
  }
  interface Cesium3DTileContent {
    _model?: Model;
  }
  export const GeometryPipelineStage: {
    process(resources: PartToDraw, primitive: ModelPrimitive, frameState: { context: object }): void;
  };
  /** What a part of a model is drawn from, while that is being put together. */
  export interface PartToDraw {
    model: { customShader?: CustomShader };
    indices?: object;
    count: number;
  }
  /** Opens the files that a city tile may come in. */
  export const B3dmLoader: { prototype: { readonly _b3dmResource: Resource; readonly _batchTable?: { json?: Record<string, unknown> }; load(): Promise<unknown> } };
  /** Makes what a tile shows out of its file, by the kind of that. */
  export const Cesium3DTileContentFactory: { glb(tileset: object, tile: object, resource: Resource, file: ArrayBuffer, offset: number): unknown };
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
  export const ShaderProgram: { fromCache(options: object): ShaderProgram };
  export class DrawCommand {
    constructor(options: object);
    static shallowClone(command: DrawCommand, result?: DrawCommand): DrawCommand;
    pass?: number;
    /** Whether something about it has changed since the last picture. */
    dirty: boolean;
    boundingVolume: { center: Cartesian3; radius?: number };
    /** Whether it is left out where its bounding volume cannot be seen. */
    cull: boolean;
    /** The piece of ground it draws, if it draws one. */
    owner?: { level?: number; _distance?: number; data?: { renderedMesh?: { encoding: { hasVertexNormals: boolean } }; vertexArray?: object } };
    /** The points and corners. Copies of the command share them. */
    vertexArray: object;
    shaderProgram: ShaderProgram;
    renderState: RenderState;
    uniformMap: object;
    derivedCommands: { shadows?: { receiveCommand?: DrawCommand; castCommands?: DrawCommand[] } };
    castShadows: boolean;
    /** How many times it is drawn at once. */
    instanceCount: number;
    execute(context: object, pass: PassState): void;
  }
  /** Where something is drawn. */
  export class PassState {
    constructor(context: object);
    framebuffer?: Framebuffer;
    viewport?: BoundingRectangle;
  }
  export class Framebuffer {
    constructor(options: { context: object; colorTextures?: Texture[]; depthStencilTexture?: Texture; destroyAttachments: boolean });
    destroy(): void;
  }
  export class ClearCommand {
    constructor(options: { depth?: number; color?: Color });
    depth?: number;
    framebuffer?: Framebuffer;
    execute(context: object, pass: PassState): void;
  }
  namespace CullingVolume {
    const MASK_OUTSIDE: number;
    const MASK_INDETERMINATE: number;
  }
  export const Cesium3DTilePass: Record<"SHADOW" | "PRELOAD_FLIGHT", number>;
  /** The steps of choosing tiles for a picture. */
  export const Cesium3DTilesetTraversal: {
    /** Works out where a tile is seen from, and how coarse it looks from there. */
    updateTile(tile: Cesium3DTile, frame: object): void;
    /** Whether it has finer tiles, and looks too coarse without them. */
    canTraverse(tile: Cesium3DTile): boolean;
    loadTile(tile: Cesium3DTile, frame: object): void;
    /** Keeps it in memory. */
    touchTile(tile: Cesium3DTile, frame: object): void;
    /** Draws it. */
    selectTile(tile: Cesium3DTile, frame: object): void;
  };
  export const Cesium3DTilesetBaseTraversal: { selectTiles(tileset: Cesium3DTileset, frame: object): void };
  /** Asks for the tiles in a volume. What draws them goes into the list. */
  export class Cesium3DTilePassState {
    constructor(options: { pass: number; camera: Camera; cullingVolume: CullingVolume; commandList: DrawCommand[] });
  }
  interface Cesium3DTileset {
    updateForPass(frameState: object, pass: Cesium3DTilePassState): void;
    readonly _selectedTiles: Cesium3DTile[];
    readonly _selectedTilesToStyle: Cesium3DTile[];
    readonly _requestedTiles: Cesium3DTile[];
    readonly _emptyTiles: Cesium3DTile[];
    readonly _cache: { reset(): void };
    /** What tiles are being chosen for, see `Cesium3DTilePass`. */
    readonly _pass: number;
    readonly memoryAdjustedScreenSpaceError: number;
  }
  export const WebGLConstants: Record<"FLOAT" | "FLOAT_VEC3" | "FLOAT_VEC4" | "SAMPLER_2D" | "LESS" | "REPEAT", number>;
  /** A picture on the graphics chip. */
  export class Texture {
    readonly _texture: WebGLTexture;
    readonly width: number;
    readonly height: number;
    constructor(options: object);
    sampler: Sampler;
    copyFrom(options: { source: object }): void;
    generateMipmap(): void;
    destroy(): void;
  }
  interface PostProcessStage {
    /** What draws it. */
    _command?: { framebuffer?: object; execute(context: object, page?: PassState): void };
    execute(context: object, ...from: (Texture | undefined)[]): void;
  }
  interface PostProcessStageCollection {
    getOutputTexture(stage: string): Texture | undefined;
    getStageByName(name: string): PostProcessStage | PostProcessStageComposite | undefined;
    readonly outputTexture: Texture;
    update(context: object, logDepth: boolean, hdr: boolean): void;
    /** Brings the finished picture onto the page. */
    copy(context: object): void;
    /** Wipes what the effects draw into. */
    clear(context: object): void;
  }
  interface CesiumWidget {
    /** Stops drawing. */
    _onRenderError: (scene: Scene, error: unknown) => void;
  }
  interface Globe {
    _surfaceShaderSet: { baseFragmentShaderSource: { sources: string[] } };
    _surface: { tileProvider: { computeTileVisibility(tile: { _distance: number }, ...more: unknown[]): Visibility } };
  }
  interface ShadowMap {
    update(frameState: unknown): void;
    _outOfView: boolean;
    /** The last of these numbers is how many metres away shadows end. */
    _cascadeSplits: Cartesian4[];
    /** From what the camera sees to each of the maps. */
    _cascadeMatrices: Matrix4[];
    _shadowMapTexture?: Texture;
    _textureSize: Cartesian2;
    readonly _lightCamera: Camera;
    /** The way to the light, as the camera sees it. */
    readonly _lightDirectionEC: Cartesian3;
  }
  interface Scene {
    context: {
      _gl: WebGL2RenderingContext;
      readonly drawingBufferWidth: number;
      readonly drawingBufferHeight: number;
      halfFloatingPointTexture: boolean;
      colorBufferHalfFloat: boolean;
      shaderCache: { createDerivedShaderProgram(from: ShaderProgram, key: string, options: object): object };
      draw(command: DrawCommand, pass?: object, program?: ShaderProgram, uniforms?: object): void;
      clear(command: ClearCommand, pass?: PassState): void;
      /** Draws over all of a picture. */
      createViewportQuadCommand(fragmentShader: string, options: object): DrawCommand;
      uniformState: { updateCamera(camera: object): void; updatePass(pass: number): void };
    };
    readonly frameState: { cullingVolume: CullingVolume; commandList: DrawCommand[]; frameNumber: number };
    /** How many pixels are drawn for each one that the page has by its own measure. */
    pixelRatio: number;
    updateDerivedCommands(command: DrawCommand): void;
    readonly _computeEngine: { execute(command: object): void };
    /** Wipes the picture that the scene is drawn into. */
    readonly _clearColorCommand: ClearCommand;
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
    /** How many steps it is below the coarsest tile. */
    readonly _depth: number;
    parent: Cesium3DTile | undefined;
    /** 0 adds to the parent tile, 1 replaces it. */
    refine: number;
    readonly contentReady: boolean;
    readonly contentFailed: boolean;
    /** It holds something to be drawn, and not only more tiles. */
    readonly hasRenderableContent: boolean;
    /** Which sides of what one sees it may cross. */
    visibility(frame: object, parentMask: number): number;
    /** Metres. */
    readonly _distanceToCamera: number;
    /** Pixels, from where the camera is; or those that all of the city would be off, if it is left out. */
    getScreenSpaceError(frame: object, ofParent: boolean): number;
    updatePriority(): void;
  }
}
