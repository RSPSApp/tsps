import type { Scene } from "../../rs/scene/Scene";
import type { SceneLoc } from "../../rs/scene/SceneLoc";
import { getIdFromTag } from "../../rs/scene/entity/EntityTag";

/**
 * An object a plugin took out of the picture: its south-west world tile, the plane its map square's
 * tile index has it on, its id, and its shape with its rotation, as the index packs them.
 */
export function hiddenLocKey(x: number, y: number, plane: number, id: number, typeRot: number): string {
    return `${x},${y},${plane},${id},${typeRot}`;
}

type DrawnLoc = SceneLoc & { entity?: unknown; entity0?: unknown; entity1?: unknown };

/** What a scene draws for an object. */
export function* locsAt(scene: Scene, key: string, baseX: number, baseY: number): Generator<DrawnLoc> {
    const [worldX, worldY, plane, id, typeRot] = key.split(",").map(Number);
    const x = worldX - baseX, y = worldY - baseY;
    const tile = scene.tiles[plane]?.[x]?.[y];
    if (!tile) return;
    // A tile that a bridge moved down a plane has a copy, and the copy of an upper plane is the one that is drawn.
    for (const { floorDecoration, wall, wallDecoration, locs } of [tile, scene.getBridgeReplicaTile(tile.originalLevel, x, y) ?? tile]) {
        const own = locs.filter((loc) => loc.startX === x && loc.startY === y);
        for (const loc of [floorDecoration, wall, wallDecoration, ...own]) {
            if (loc && getIdFromTag(loc.tag) === id && (loc.flags & 0xff) === typeRot) yield loc;
        }
    }
}

/**
 * Takes the models of `hidden` out of a scene that is otherwise complete. Their collision, their
 * shade on the ground and their place in the tile index stay, so only the picture changes.
 */
export function hideLocs(scene: Scene, hidden: Iterable<string>, baseX: number, baseY: number): void {
    for (const key of hidden) for (const loc of locsAt(scene, key, baseX, baseY)) clearModels(loc);
}

function clearModels(loc: DrawnLoc): void {
    if ("entity" in loc) loc.entity = undefined;
    if ("entity0" in loc) loc.entity0 = loc.entity1 = undefined;
}
