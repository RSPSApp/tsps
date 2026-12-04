import { Scene } from "../../../rs/scene/Scene";
import type { RoofColumnGeometry, RoofCutawayContext, RoofTile, TilePoint } from "../../roof/RoofVisibility";
import { TILE_FLAG_UNDER_ROOF } from "../../scene/TileRenderFlags";

const ADJACENT = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const BORDER = [...ADJACENT, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const key = (x: number, y: number) => `${x},${y}`;
const neighbours = (tile: TilePoint, offsets = ADJACENT as ReadonlyArray<readonly [number, number]>) =>
    offsets.map(([dx, dy]) => ({ x: tile.x + dx, y: tile.y + dy }));
type GeometryLookup = (x: number, y: number) => RoofColumnGeometry;
type IndoorLookup = (x: number, y: number, floor: number) => boolean;

function floodTiles(seeds: TilePoint[], canVisit: (tile: TilePoint, from?: TilePoint) => boolean): TilePoint[] {
    const tiles: TilePoint[] = [];
    const visited = new Set<string>();
    const add = (tile: TilePoint, from?: TilePoint) => {
        const id = key(tile.x, tile.y);
        if (visited.has(id) || !canVisit(tile, from)) return;
        visited.add(id);
        tiles.push(tile);
    };
    for (const seed of seeds) add(seed);
    for (let i = 0; i < tiles.length; i++) {
        for (const next of neighbours(tiles[i])) add(next, tiles[i]);
    }
    return tiles;
}

/** Adjacent surface tiles must share an upper plane. Overlapping storeys connect vertically. */
function connectedSurfaces(
    seeds: TilePoint[],
    floor: number,
    geometryAt: GeometryLookup,
    allowed: (tile: TilePoint) => boolean,
): TilePoint[] {
    const surfaces = (tile: TilePoint) => geometryAt(tile.x, tile.y).surfacePlanes >> (floor + 1);
    return floodTiles(seeds, (tile, from) =>
        allowed(tile) && (surfaces(tile) & (from ? surfaces(from) : -1)) !== 0);
}

function hoverSeed(
    hover: RoofTile,
    playerPlane: number,
    indoors: IndoorLookup,
    geometryAt: GeometryLookup,
): RoofTile | undefined {
    const top = Math.min(hover.plane, Scene.MAX_LEVELS - 2);
    const start = Math.min(playerPlane, top);
    const floors = [
        ...Array.from({ length: top - start + 1 }, (_, i) => start + i),
        ...Array.from({ length: start }, (_, i) => start - i - 1),
    ];
    const geometry = geometryAt(hover.x, hover.y);
    for (const plane of floors) {
        if (indoors(hover.x, hover.y, plane)) return { ...hover, plane };
        if (((geometry.surfacePlanes | geometry.attachmentPlanes) >> (plane + 1)) === 0) continue;

        const nearby = neighbours(hover, BORDER);
        const adjacent = nearby.find(tile => indoors(tile.x, tile.y, plane));
        if (adjacent) return { ...adjacent, plane };

        // A projecting upper storey may be several tiles from the room below.
        // Find its indoor footprint through the same connected surfaces we hide.
        const seeds = geometry.surfacePlanes >> (plane + 1) ? [hover] : nearby;
        for (const tile of connectedSurfaces(seeds, plane, geometryAt, () => true)) {
            const inside = [tile, ...neighbours(tile)].find(point => indoors(point.x, point.y, plane));
            if (inside) return { ...inside, plane };
        }
    }
    return undefined;
}

export function findCutawayTiles(context: RoofCutawayContext): RoofTile[] {
    const { playerTile, playerPlane, tileFlags } = context;
    const columns = new Map<string, RoofColumnGeometry>();
    const geometryAt: GeometryLookup = (x, y) => {
        const id = key(x, y);
        let geometry = columns.get(id);
        if (!geometry) {
            geometry = context.columnGeometryAt(x, y);
            columns.set(id, geometry);
        }
        return geometry;
    };
    const indoors: IndoorLookup = (x, y, plane) =>
        (tileFlags(x, y, plane) & TILE_FLAG_UNDER_ROOF) !== 0;

    const cutaway: RoofTile[] = [];
    const selected = new Map<number, Set<string>>();
    const select = (seed: RoofTile, hovered = false) => {
        const floor = seed.plane;
        if (floor >= Scene.MAX_LEVELS - 1 || selected.get(floor)?.has(key(seed.x, seed.y))) return;
        const interior = new Map(floodTiles([seed], tile => indoors(tile.x, tile.y, floor))
            .map(tile => [key(tile.x, tile.y), tile]));
        if (!interior.size) return;

        // Never grow across the footprint of a different roofed building.
        const foreign = (tile: TilePoint) =>
            !interior.has(key(tile.x, tile.y)) && indoors(tile.x, tile.y, floor);
        const allowed = (tile: TilePoint) =>
            !foreign(tile) && !neighbours(tile).some(foreign);

        const footprint = new Map(interior);
        const seeds = [...interior.values()].flatMap(tile => [tile, ...neighbours(tile)]);
        for (const surface of connectedSurfaces(seeds, floor, geometryAt, allowed)) {
            footprint.set(key(surface.x, surface.y), surface);
        }

        // Hovering a lower part of the same building must preserve the player's
        // current storey, including floors that project past the room below.
        if (hovered && playerTile && floor < playerTile.plane &&
            footprint.has(key(playerTile.x, playerTile.y))) return;

        // Include upper wall, decoration and eave anchors along the entire
        // connected footprint. Attachment-only tiles don't extend the flood.
        const covered = new Map(footprint);
        for (const tile of footprint.values()) {
            for (const outside of neighbours(tile, BORDER)) {
                const id = key(outside.x, outside.y);
                if (covered.has(id) || !allowed(outside)) continue;
                const geometry = geometryAt(outside.x, outside.y);
                if ((geometry.surfacePlanes | geometry.attachmentPlanes) >> (floor + 1)) {
                    covered.set(id, outside);
                }
            }
        }
        let seen = selected.get(floor);
        if (!seen) selected.set(floor, seen = new Set());
        for (const [id, tile] of covered) {
            if (seen.has(id)) continue;
            seen.add(id);
            cutaway.push({ x: tile.x, y: tile.y, plane: floor });
        }
    };
    if (playerTile) select(playerTile);
    const hover = context.hoverTile();
    const seed = hover && hoverSeed(hover, playerPlane, indoors, geometryAt);
    if (seed) select(seed, true);
    return cutaway;
}
