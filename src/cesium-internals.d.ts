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
  export class Sampler {
    constructor(options: object);
    wrapS: number;
    wrapT: number;
    magnificationFilter: number;
  }
  export const ShadowMapShader: {
    createShadowReceiveFragmentShader(fs: unknown, map: unknown, cast: boolean, isTerrain: boolean, hasNormal: boolean): { sources: string[] };
  };
  export const GeometryPipelineStage: {
    process(resources: unknown, primitive: { attributes: { name: string }[] }, frameState: unknown): void;
  };
  interface Scene {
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
  }
}
