import type { OverlayFloorType } from "../config/floortype/OverlayFloorType";
import type { FloorType } from "../config/floortype/FloorType";
import type { Scene } from "./Scene";

/** Optional render paint. Shape and rotation use the base map's tile encoding. */
export interface TerrainPaint {
    underlay?: FloorType;
    overlay?: OverlayFloorType;
    shape: number;
    rotation: number;
    /** The authored map explicitly determines the coverage of this visual surface. */
    authoredCoverage?: boolean;
}

export interface TitleTerrainTile {
    /** Height opcode value. -1 uses the cache's implicit height. */
    height: number;
    renderFlags: number;
}

export interface TerrainAppearanceProvider {
    /** Keys are tile indices in plane, X, Z order in the supplied map square. */
    (mapX: number, mapZ: number, original: Int8Array, wide: boolean): ReadonlyMap<number, TerrainPaint> | undefined;
    titleTopology?(mapX: number, mapZ: number, original: Int8Array, wide: boolean): ReadonlyMap<number, TitleTerrainTile> | undefined;
    worldTopology?(mapX: number, mapZ: number, original: Int8Array, wide: boolean): ReadonlyMap<number, TitleTerrainTile> | undefined;
    addSurfaceBlends?(scene: Scene, paintAt: (plane: number, x: number, z: number) => TerrainPaint | undefined): void;
}
