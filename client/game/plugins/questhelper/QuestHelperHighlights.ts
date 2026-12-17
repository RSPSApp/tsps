import type { TileHighlightManager } from "../../highlights/TileHighlightManager";
import type { HelperNpc, HelperTarget, ReadonlyClientSnapshot, WorldTile } from "./QuestHelperProtocol";
/** Each provider exclusively owns one slot; existing user and server marker slots survive. */
export class OwnedTileHighlights {
    constructor(private readonly manager: TileHighlightManager, private readonly slot: number) { }
    clear(): void { this.manager.clear(this.slot); }
    replace(points: readonly WorldTile[], colourRgb: number): void {
        this.clear();
        this.manager.configure(this.slot, colourRgb, 2, 25, 0);
        for (const point of points)
            if (validTile(point))
                this.manager.set((point.plane << 28) | (point.x << 14) | point.y, this.slot, 0);
    }
}
const validTile = (p: WorldTile): boolean => Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.plane) && p.x >= 0 && p.x <= 16383 && p.y >= 0 && p.y <= 16383 && p.plane >= 0 && p.plane <= 3;
type SceneObject = ReadonlyClientSnapshot["objects"][number];
const matchesId = (target: HelperTarget, id: number) => target.id === id || !!target.ids?.includes(id);
let locSize: (id: number) => readonly [number, number] = () => [1, 1];
/** The cache's loc sizes, which object targets need to know what a loc covers. */
export function setQuestLocSizes(sizes: (id: number) => readonly [number, number]): void { locSize = sizes; }
/** The tiles a loc covers: only shapes 10 and 11 are placed at their size, turned with their rotation; the rest are one tile. */
export function objectFootprint(object: SceneObject): { sizeX: number; sizeY: number } {
    if (object.type !== undefined && object.type !== 10 && object.type !== 11) return { sizeX: 1, sizeY: 1 };
    const [x, y] = locSize(object.id);
    return object.orientation === 1 || object.orientation === 3 ? { sizeX: y, sizeY: x } : { sizeX: x, sizeY: y };
}
/** ObjectStep.setObjects: its point is the loc's tile, or anywhere inside a GameObject's footprint. */
export function objectMatchesTarget(target: HelperTarget, object: SceneObject): boolean {
    if (!matchesId(target, object.id) || (target.plane !== undefined && target.plane !== object.plane)) return false;
    if (target.x === undefined || target.y === undefined) return true;
    const { sizeX, sizeY } = objectFootprint(object);
    return target.x >= object.x && target.x < object.x + sizeX && target.y >= object.y && target.y < object.y + sizeY;
}
/** Upstream NpcStep's roam range when a step sets none. */
export const DEFAULT_NPC_ROAM = 48;
/**
 * NpcStep.addNpcToListGivenMatchingID: an NPC counts only closer than maxRoamRange to the step's point,
 * so a same-id NPC elsewhere in the scene is not the target. Instances keep their template points, so
 * there every NPC of the id counts.
 */
export function npcMatchesTarget(target: HelperTarget, npc: HelperNpc, snapshot: ReadonlyClientSnapshot): boolean {
    if (!matchesId(target, npc.transformedId ?? npc.id)) return false;
    if (target.x === undefined || target.y === undefined || target.plane === undefined || snapshot.instanceTemplateChunks) return true;
    return npc.plane === target.plane && Math.max(Math.abs(npc.x - target.x), Math.abs(npc.y - target.y)) < (target.roam ?? DEFAULT_NPC_ROAM);
}
/** The tiles the step's targets stand on. An object gives the middle of its footprint, under upstream's arrow. */
export function resolveTargetTiles(targets: readonly HelperTarget[], snapshot: ReadonlyClientSnapshot, plane: number): WorldTile[] {
    const points = new Map<string, WorldTile>();
    const add = (p: WorldTile) => { if (p.plane === plane && validTile(p))
        points.set(`${p.plane}:${p.x}:${p.y}`, { x: p.x, y: p.y, plane: p.plane }); };
    for (const target of targets) {
        if (target.kind === "tile" && target.x !== undefined && target.y !== undefined && target.plane !== undefined)
            add(target as WorldTile);
        if (target.kind === "npc")
            for (const npc of snapshot.npcs)
                if (npcMatchesTarget(target, npc, snapshot))
                    add(npc);
        if (target.kind === "object")
            for (const object of snapshot.objects)
                if (objectMatchesTarget(target, object)) {
                    const { sizeX, sizeY } = objectFootprint(object);
                    add({ x: object.x + ((sizeX - 1) >> 1), y: object.y + ((sizeY - 1) >> 1), plane: object.plane });
                }
        if (target.kind === "item")
            for (const item of snapshot.groundItems)
                if (matchesId(target, item.id))
                    add(item);
    }
    return [...points.values()];
}
