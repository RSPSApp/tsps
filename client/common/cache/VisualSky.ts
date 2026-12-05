import type { VisualTexture } from "./VisualAssetBundle";

/** Native sky definitions retain source ids until the local importer exports their assets. */
export interface VisualSky {
    id: number;
    textureId: number;
    modelId: number;
    decorationIds: number[];
    dominantDecoration: number;
    fillMode: "tile" | "fit";
}

/** Expanded triangles, eight little-endian floats per vertex: xyz, uv, HSL, texture id, opacity. */
export interface VisualSkyMesh {
    id: number;
    vertexCount: number;
    vertices: string;
}

/** Sky assets use their own GPU resources instead of consuming world texture-array layers. */
export interface VisualSkyAssets {
    definitions: VisualSky[];
    meshes: VisualSkyMesh[];
    textures: VisualTexture[];
    nativeSettings: { overrideEnabled: boolean; overrideSkyId: number };
}
