import { Scene } from "../../rs/scene/Scene";

/**
 * What an actor stands on, per tile. The native client takes an actor's height from the tile's
 * own ground: a plain tile is two triangles split along its south-east to north-west diagonal,
 * a shaped tile (an overlay cut into the underlay) has its own triangles, and a tile with no
 * ground falls back to the smooth blend of its four corners. A tile whose ground is hidden
 * counts as having none here.
 *
 * The kinds ride in the height map behind the heights: layers MAX_LEVELS.. hold one kind per
 * tile, laid out like the height layers. A height map without them reads as TILE_SURFACE_NONE.
 */
export const TILE_SURFACE_NONE = 0;
export const TILE_SURFACE_PLAIN = 1;
/** Shaped tiles keep the smooth blend for now: their triangles are not in the height map. */
export const TILE_SURFACE_SHAPED = 2;

export const HEIGHT_MAP_LAYERS = Scene.MAX_LEVELS * 2;

/** The kind is the entry's low byte. */
export const TILE_SURFACE_KIND_MASK = 0xff;
/**
 * Flag on an entry: the tile's floor is water (a water texture, as the water mask has it). Actor
 * parts under its surface fade into the water (npc.vert.glsl, actor.wgsl.ts).
 */
export const TILE_SURFACE_WATER = 0x100;

function tileSurfaceEntry(data: Int16Array, size: number, plane: number, ix: number, iz: number): number {
    const index = (Scene.MAX_LEVELS + plane) * size * size + iz * size + ix;
    return index < data.length ? data[index] : TILE_SURFACE_NONE;
}

/** The surface kind of a tile from a height map (`size` texels a side, `ix`/`iz` border included). */
export function tileSurfaceKind(data: Int16Array, size: number, plane: number, ix: number, iz: number): number {
    return tileSurfaceEntry(data, size, plane, ix, iz) & TILE_SURFACE_KIND_MASK;
}

/** Whether a tile's floor is water (TILE_SURFACE_WATER). */
export function tileSurfaceIsWater(data: Int16Array, size: number, plane: number, ix: number, iz: number): boolean {
    return (tileSurfaceEntry(data, size, plane, ix, iz) & TILE_SURFACE_WATER) !== 0;
}

/** A height map with its surface layers, for a texture that always has HEIGHT_MAP_LAYERS. */
export function withSurfaceLayers(data: Int16Array, size: number): Int16Array {
    const length = size * size * HEIGHT_MAP_LAYERS;
    if (!(length > 0) || data.length >= length) return data;
    const padded = new Int16Array(length);
    padded.set(data.subarray(0, Math.min(data.length, length)));
    return padded;
}
