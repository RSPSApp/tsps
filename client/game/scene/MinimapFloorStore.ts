import { getMapSquareId } from "../../rs/map/MapFileIndex";
import type { MinimapPlacements } from "../../rs/map/MinimapImageRenderer";
import type { SdMapData } from "../../render/loader/SdMapData";

/** What the minimap draws for one plane of a map square, as built by the map workers. */
export interface MinimapFloor extends MinimapPlacements {
    /** See MinimapImageRenderer.renderTerrain. */
    terrain: Uint32Array;
}

type Square = { terrain: (Uint32Array | undefined)[]; placements: (MinimapPlacements | undefined)[] };

/**
 * The minimap floors of the loaded map squares. The arrays are replaced, never edited, so the
 * raster can tell what changed by identity. The squares drawn longest ago are dropped first.
 */
export class MinimapFloorStore {
    private readonly squares = new Map<number, Square>();
    /** Goes up whenever a floor changes, so the minimap redraws at once. */
    version = 0;

    constructor(private readonly limit: number) {}

    get(mapX: number, mapY: number, level: number): MinimapFloor | undefined {
        const id = getMapSquareId(mapX, mapY);
        const square = this.squares.get(id);
        const terrain = square?.terrain[level];
        const placements = square?.placements[level];
        if (!square || !terrain || !placements) return undefined;
        this.squares.delete(id);
        this.squares.set(id, square);
        return { terrain, walls: placements.walls, sprites: placements.sprites };
    }

    /**
     * Takes the floors of a finished build. A door or loc build has no terrain and only replaces
     * the walls and sprites. A floor built on demand comes from the square's first build, so it
     * must not undo the doors and trees that changed since (`keepPlacements`).
     */
    install(
        data: Pick<SdMapData, "mapX" | "mapY" | "minimapTerrain" | "minimapPlacements">,
        keepPlacements = false,
    ): void {
        if (!data.minimapTerrain?.some(Boolean) && !data.minimapPlacements?.some(Boolean)) return;
        this.version++;
        const id = getMapSquareId(data.mapX, data.mapY);
        const square: Square = this.squares.get(id) ?? { terrain: [], placements: [] };
        data.minimapTerrain?.forEach((terrain, level) => {
            if (terrain) square.terrain[level] = terrain;
        });
        data.minimapPlacements?.forEach((placements, level) => {
            if (placements && !(keepPlacements && square.placements[level])) square.placements[level] = placements;
        });
        this.squares.delete(id);
        this.squares.set(id, square);
        while (this.squares.size > this.limit) this.squares.delete(this.squares.keys().next().value!);
    }

    remove(mapX: number, mapY: number): void {
        this.version++;
        this.squares.delete(getMapSquareId(mapX, mapY));
    }

    clear(): void {
        this.version++;
        this.squares.clear();
    }
}
