import type { PlayerEcs } from "../../game/ecs/PlayerEcs";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import { isMapProfileEnabled } from "../render/mapLoadProfile";

export type VariantLoc = readonly [x: number, y: number, plane: number, id: number, shape: number,
    rotation: number, offsetX?: number, offsetY?: number, yaw?: number];
export type VariantClip = readonly [x: number, y: number, plane: number, clear: number, set: number];
export type VariantDisplayItem = readonly [itemId: number, quantity: number, offsetX: number, offsetY: number,
    height: number, yaw: number];
export type VariantDisplaySurface = {
    x: number; y: number; plane: number; id: number; shape: number; face: number;
    items: VariantDisplayItem[];
};
export type SceneryVariantLayout = {
    id: string;
    base: VariantLoc[];
    alternate: VariantLoc[];
    clipping: VariantClip[];
    displayItems?: VariantDisplaySurface[];
};
export type SceneryVisibility = { id: string; alternate: boolean };
export type VariantItemSurface = {
    x: number; y: number; plane: number; height: number; visibility?: SceneryVisibility;
};

export const variantLocKey = (x: number, y: number, plane: number, id: number, shape: number, rotation: number) =>
    `${x},${y},${plane},${id},${shape},${rotation}`;

export type SquareSceneryVariants = { signature: string; layouts: SceneryVariantLayout[] };
const emptySquare: SquareSceneryVariants = { signature: "", layouts: [] };
let squares = new Map<number, SquareSceneryVariants>();
let active = new Set<string>();
let selected = new Set<string>();
let openDoors = new Set<string>();

type CrossingPoint = readonly [number, number, number];
export type SceneryDoorCrossing = {id: string; index: number; from: CrossingPoint; to: CrossingPoint};
const crossings = new Map<string, SceneryDoorCrossing & {timeout: number; started: boolean}>();
const worldLayouts = new Map<string, SceneryVariantLayout>();

function indexLayouts(): void {
    const next = new Map<number, SceneryVariantLayout[]>();
    for (const layout of worldLayouts.values()) {
        const local = new Map<number, SceneryVariantLayout>();
        const at = (x: number, y: number) => {
            const mapId = getMapSquareId(x >> 6, y >> 6);
            let rows = local.get(mapId);
            if (!rows) local.set(mapId, rows = { id: layout.id, base: [], alternate: [], clipping: [] });
            return rows;
        };
        for (const row of layout.base) at(row[0], row[1]).base.push(row);
        for (const row of layout.alternate) at(row[0], row[1]).alternate.push(row);
        for (const row of layout.clipping) at(row[0], row[1]).clipping.push(row);
        for (const row of layout.displayItems ?? []) (at(row.x, row.y).displayItems ??= []).push(row);
        for (const [mapId, rows] of local) {
            const layouts = next.get(mapId) ?? [];
            layouts.push(rows);
            next.set(mapId, layouts);
        }
    }
    squares = new Map([...next].map(([mapId, layouts]) => [mapId, {
        signature: JSON.stringify(layouts),
        layouts,
    }]));
}

export function setSceneryVariantLayout(layout: SceneryVariantLayout): void {
    worldLayouts.set(layout.id, layout);
    indexLayouts();
}

export function removeSceneryVariantLayout(id: string): void {
    if (worldLayouts.delete(id)) indexLayouts();
    crossings.delete(id);
    if (openDoors.delete(id)) active = new Set([...selected, ...openDoors]);
}

export function setSceneryVariantModes(ids: readonly string[]): void {
    selected = new Set(ids);
    active = new Set([...selected, ...openDoors]);
    if (isMapProfileEnabled()) {
        performance.clearMarks("scenery-variant-mode");
        performance.mark("scenery-variant-mode", { detail: ids });
    }
}

export function setSceneryDoorCrossing(row: SceneryDoorCrossing | {id: string}): void {
    if ("index" in row) crossings.set(row.id, {...row, timeout: performance.now()+1800, started:false});
    else crossings.delete(row.id);
}

type DoorActors = Pick<PlayerEcs, "getIndexForServerId" | "getX" | "getY" | "getLevel" |
    "getClientCycle" | "getForcedMoveStartCycle" | "isForcedMovementActive">;

/** Open the prepared leaf only while this client draws the actor crossing it. */
export function updateSceneryDoorCrossings(actors: DoorActors): void {
    if (!crossings.size && !openDoors.size) return;
    const open = new Set<string>(), now = performance.now(), cycle = actors.getClientCycle();
    for (const [id, crossing] of crossings) {
        const {index, from, to, timeout} = crossing;
        if (now >= timeout) { crossings.delete(id); continue; }
        const actor = actors.getIndexForServerId(index);
        if (actor === undefined || actors.getLevel(actor) !== from[2]) continue;
        const start = actors.getForcedMoveStartCycle(actor);
        if (!actors.isForcedMovementActive(actor, cycle) || cycle < start) {
            if (crossing.started) crossings.delete(id);
            continue;
        }
        const x = actors.getX(actor) - (from[0]*128 + 64);
        const y = actors.getY(actor) - (from[1]*128 + 64);
        const dx = to[0] - from[0], dy = to[1] - from[1];
        const along = x*dx + y*dy, across = x*dy - y*dx;
        if (Math.abs(across) <= 12 && along >= 0 && along < 128) {
            crossing.started = true;
            open.add(id);
        } else if (along >= 128 && crossing.started) {
            crossings.delete(id);
        }
    }
    if (open.size === openDoors.size && [...open].every(id => openDoors.has(id))) return;
    openDoors = open;
    active = new Set([...selected, ...openDoors]);
}

export function clearSceneryVariants(): void {
    worldLayouts.clear();
    squares.clear();
    active = new Set();
    selected = new Set();
    openDoors = new Set();
    crossings.clear();
}

export function isSceneryVisible(visibility?: SceneryVisibility): boolean {
    return !visibility || active.has(visibility.id) === visibility.alternate;
}

export function sceneryVariantsForMap(mapX: number, mapY: number): SquareSceneryVariants {
    return squares.get(getMapSquareId(mapX, mapY)) ?? emptySquare;
}

/** Schedules preparation when the layout changes. Selecting a view never schedules a build. */
export class SceneryVariantRefresh {
    private nextScan = 0;
    private readonly signatures = new Map<number, string>();
    private previousModes = active;

    update<T extends { mapX: number; mapY: number; sceneryVariantsSignature?: string; farOnly?: boolean;
        sceneryModesChanged(ids: ReadonlySet<string>): boolean }>(
        maps: ReadonlyMap<number, T>,
        reload: (mapX: number, mapY: number) => void,
        overlayMaps: ReadonlySet<number>,
        refreshItems: (map: T, mapId: number) => void,
    ): void {
        if (this.previousModes !== active) {
            const changed = new Set([
                ...[...this.previousModes].filter(id => !active.has(id)),
                ...[...active].filter(id => !this.previousModes.has(id)),
            ]);
            this.previousModes = active;
            if (changed.size) for (const [id, map] of maps) {
                if (map.sceneryModesChanged(changed)) refreshItems(map, id);
            }
        }
        const now = performance.now();
        if (now < this.nextScan) return;
        this.nextScan = now + 50;
        for (const id of this.signatures.keys()) if (!maps.has(id)) this.signatures.delete(id);
        for (const [id, map] of maps) {
            if (map.farOnly || overlayMaps.has(id)) continue;
            const { signature } = sceneryVariantsForMap(map.mapX, map.mapY);
            if (signature === (map.sceneryVariantsSignature ?? "")) {
                this.signatures.delete(id);
            } else if (this.signatures.get(id) !== signature) {
                this.signatures.set(id, signature);
                reload(map.mapX, map.mapY);
            }
        }
    }
}

type TileVariant = {
    id: string;
    base: VariantLoc[];
    alternate: VariantLoc[];
    clear: number;
    set: number;
};

/** Tile metadata that becomes live alongside the matching mesh, including client pathfinding. */
export class SceneryVariantTiles {
    private readonly tiles = new Map<number, TileVariant[]>();
    private readonly itemSurfaces = new Map<number, VariantItemSurface[]>();
    private readonly ids: Set<string>;

    constructor(readonly signature: string, layouts: readonly SceneryVariantLayout[], mapX: number, mapY: number,
        itemSurfaces: readonly VariantItemSurface[] = []) {
        this.ids = new Set(layouts.map(layout => layout.id));
        for (const surface of itemSurfaces) {
            const key = this.key(surface.plane, surface.x, surface.y);
            const supports = this.itemSurfaces.get(key);
            if (supports) supports.push(surface);
            else this.itemSurfaces.set(key, [surface]);
        }
        const tile = (id: string, worldX: number, worldY: number, plane: number) => {
            const x = worldX - mapX * 64, y = worldY - mapY * 64;
            if (x < 0 || x >= 64 || y < 0 || y >= 64) return undefined;
            const key = this.key(plane, x, y);
            let variants = this.tiles.get(key);
            if (!variants) this.tiles.set(key, variants = []);
            let found = variants.find(row => row.id === id);
            if (!found) variants.push(found = { id, base: [], alternate: [], clear: 0, set: 0 });
            return found;
        };
        for (const layout of layouts) {
            for (const row of layout.base) tile(layout.id, row[0], row[1], row[2])?.base.push(row);
            for (const row of layout.alternate) tile(layout.id, row[0], row[1], row[2])?.alternate.push(row);
            for (const [x, y, plane, clear, set] of layout.clipping) {
                const patch = tile(layout.id, x, y, plane);
                if (patch) { patch.clear = clear; patch.set = set; }
            }
        }
    }

    private key(plane: number, x: number, y: number): number { return (plane << 12) | (y << 6) | x; }

    affects(ids: ReadonlySet<string>): boolean {
        for (const id of ids) if (this.ids.has(id)) return true;
        return false;
    }

    itemHeight(plane: number, x: number, y: number, base: number): number {
        if (x < 0 || x >= 64 || y < 0 || y >= 64) return base;
        const supports = this.itemSurfaces.get(this.key(plane, x, y));
        if (!supports) return base;
        let height = 0;
        for (const support of supports) {
            if (isSceneryVisible(support.visibility)) height = Math.max(height, support.height);
        }
        return height;
    }

    collision(plane: number, x: number, y: number, base: number): number {
        if (x < 0 || x >= 64 || y < 0 || y >= 64) return base;
        const variants = this.tiles.get(this.key(plane, x, y));
        if (variants) for (const variant of variants) {
            if (active.has(variant.id)) base = (base & ~variant.clear) | variant.set;
        }
        return base;
    }

    copyTileLocs(
        out: number[], plane: number, x: number, y: number, ids: Int32Array | undefined,
        types: Uint8Array | undefined, start: number, end: number, rotations: boolean,
    ): void {
        const known = this.tiles.get(this.key(plane, x, y));
        const variants = known?.filter(variant => active.has(variant.id));
        for (let i = start; ids && types && i < end; i++) {
            const id = ids[i], type = types[i];
            if (variants?.some(variant => variant.base.some(row => row[3] === id && packedType(row) === type))) continue;
            out.push(rotations ? type : id);
        }
        for (const variant of variants ?? []) {
            for (const row of variant.alternate) out.push(rotations ? packedType(row) : row[3]);
        }
    }

    renderOffset(plane: number, x: number, y: number, id: number, shape: number, rotation: number) {
        for (const variant of this.tiles.get(this.key(plane, x, y)) ?? []) {
            if (!active.has(variant.id)) continue;
            const row = variant.alternate.find(row => row[3] === id && row[4] === shape && row[5] === rotation);
            if (row?.[6] !== undefined) return row[8] ? [row[6], row[7] ?? 0, row[8]] as const : [row[6], row[7] ?? 0] as const;
        }
    }
}

function packedType(row: VariantLoc): number { return (row[5] << 6) | row[4]; }
