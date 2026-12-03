import { Scene } from "../../../rs/scene/Scene";
import type { RoofCutawayContext, RoofTile } from "../../roof/RoofVisibility";
import { TILE_FLAG_UNDER_ROOF } from "../../scene/TileRenderFlags";

const ADJACENT = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const BORDER = [...ADJACENT, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

export function findCutawayTiles(context: RoofCutawayContext): RoofTile[] {
    const { playerTile, playerPlane, tileFlags, roofModelAt } = context;
    const tiles: RoofTile[] = [];
    const footprint = new Set<string>();
    const tileKey = (x: number, y: number, plane: number) => `${x},${y},${plane}`;
    const indoors = (x: number, y: number, plane: number) =>
        (tileFlags(x, y, plane) & TILE_FLAG_UNDER_ROOF) !== 0;
    const add = (x: number, y: number, plane: number) => {
        const key = tileKey(x, y, plane);
        if (!footprint.has(key) && indoors(x, y, plane)) {
            footprint.add(key);
            tiles.push({ x, y, plane });
        }
    };

    if (playerTile && playerTile.plane < Scene.MAX_LEVELS - 1) {
        add(playerTile.x, playerTile.y, playerTile.plane);
    }
    const hover = context.hoverTile();
    if (hover) {
        // A roof or upper-storey wall can be hit above the floor it covers.
        const top = Math.min(hover.plane, Scene.MAX_LEVELS - 2);
        const start = Math.min(playerPlane, top);
        const floors = [
            ...Array.from({ length: top - start + 1 }, (_, i) => start + i),
            ...Array.from({ length: start }, (_, i) => start - i - 1),
        ];
        for (const plane of floors) {
            if (indoors(hover.x, hover.y, plane)) {
                add(hover.x, hover.y, plane);
                break;
            }
            if (roofModelAt(hover.x, hover.y, plane)) {
                const adjacent = BORDER.find(([dx, dy]) => indoors(hover.x + dx, hover.y + dy, plane));
                if (adjacent) {
                    add(hover.x + adjacent[0], hover.y + adjacent[1], plane);
                    break;
                }
            }
        }
    }

    // Follow the roof flags across square boundaries. Corner-touching roofs stay separate.
    for (let i = 0; i < tiles.length; i++) {
        const { x, y, plane } = tiles[i];
        for (const [dx, dy] of ADJACENT) add(x + dx, y + dy, plane);
    }

    // Eaves may be anchored outside the indoor flags. Include those roof models one
    // tile out, unless the anchor also borders a different, still-visible building.
    const border = new Set<string>();
    const interiorCount = tiles.length;
    for (let i = 0; i < interiorCount; i++) {
        const { x, y, plane } = tiles[i];
        for (const [dx, dy] of BORDER) {
            const bx = x + dx;
            const by = y + dy;
            const key = tileKey(bx, by, plane);
            if (footprint.has(key) || border.has(key)) continue;
            border.add(key);
            if (indoors(bx, by, plane) || !roofModelAt(bx, by, plane)) continue;
            if (ADJACENT.some(([ox, oy]) =>
                !footprint.has(tileKey(bx + ox, by + oy, plane)) && indoors(bx + ox, by + oy, plane))) continue;
            tiles.push({ x: bx, y: by, plane });
        }
    }
    return tiles;
}
