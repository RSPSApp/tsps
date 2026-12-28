import rawAreas from "./mapAreas.json";

// The world map packs separate dungeons and rooms next to each other, so a scene can hold places
// that have nothing to do with where the player is: the H.A.M. Hideout starts one tile west of
// Lumbridge Castle's cellar. RuneLite's GPU plugin removes the 8x8 chunks that belong to another
// area than the scene ("Hide unrelated maps", RegionManager.java), and this is that filter, with
// its area list (scripts/runelite/import-map-areas.mjs). Chunks in no listed area, such as the
// overworld, are area 0.

/** One area number per chunk of a map square, by square id. Squares left out are all area 0. */
const squares = new Map<number, Uint8Array>();
for (const [index, rects] of (rawAreas as number[][][]).entries()) {
    for (const [minX, minY, maxX, maxY] of rects) {
        for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
            const id = ((x >> 3) << 8) | (y >> 3);
            let square = squares.get(id);
            if (!square) squares.set(id, square = new Uint8Array(64));
            // As in RuneLite, the first area listed for a chunk keeps it.
            square[((x & 7) << 3) | (y & 7)] ||= index + 1;
        }
    }
}

export function mapAreaAt(tileX: number, tileY: number): number {
    const x = Math.floor(tileX) >> 3, y = Math.floor(tileY) >> 3;
    return squares.get(((x >> 3) << 8) | (y >> 3))?.[((x & 7) << 3) | (y & 7)] ?? 0;
}

/** Whether a map square lies wholly in the area (1), wholly outside it (-1) or partly in it (0). */
export function mapSquareInArea(area: number, baseX: number, baseY: number): -1 | 0 | 1 {
    const square = squares.get(((baseX >> 6) << 8) | (baseY >> 6));
    if (!square) return area === 0 ? 1 : -1;
    let inside = 0;
    for (const chunk of square) if (chunk === area) inside++;
    return inside === 64 ? 1 : inside === 0 ? -1 : 0;
}

type MapAreaHost = {
    instanceActive?: boolean;
    playerPosUni: ArrayLike<number>;
    osrsClient: {
        editorRenderDistance?: number;
        clientPlugins: {
            hdEnabled?(): boolean;
            gpuSettings?(): { hideUnrelatedMaps?: boolean } | undefined;
        };
    };
};

/**
 * The only area to draw this frame, or undefined to draw all of them: in an instance (its chunks
 * are copies placed on purpose), in the map editor, with the GPU plugin's "Hide unrelated maps"
 * off, and under 117 HD, which hides areas itself with its own list and setting.
 */
export function visibleMapArea(host: MapAreaHost): number | undefined {
    const { editorRenderDistance, clientPlugins } = host.osrsClient;
    if (host.instanceActive || editorRenderDistance !== undefined || clientPlugins.hdEnabled?.()) return undefined;
    if (clientPlugins.gpuSettings?.()?.hideUnrelatedMaps === false) return undefined;
    return mapAreaAt(host.playerPosUni[0], host.playerPosUni[1]);
}
