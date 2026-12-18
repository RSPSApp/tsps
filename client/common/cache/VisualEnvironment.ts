/** Normalized native environment values. Region selectors are geographical, not model ids. */
export interface VisualEnvironment {
    regionId: number;
    lightColor: number;
    ambient: number;
    diffuse: number;
    negativeDiffuse: number;
    sun: [number, number, number];
    fogColor: number;
    /** Native BM fog controls: 1 disables exponential haze; 0 produces its densest setting. */
    fogDepthScale: number;
    /** Optional native maximum view distance, in eight-tile chunks. */
    fogDistance: number;
    /** Six native environment-map texture ids; retained for the separate sky/reflection port. */
    environmentMap?: number[];
    /** Native skybox descriptor and its source-local arguments. */
    skybox?: { id: number; x: number; y: number; z: number; clip: number };
    /** Native post-process controls, retained for their separate compositor import. */
    postProcess?: [number, number, number];
}
