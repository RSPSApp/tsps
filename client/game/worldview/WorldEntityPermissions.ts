import { MenuTargetType } from "../../rs/MenuEntry";
import { WorldEntityInteraction, WorldEntityPicking } from "../../rs/config/worldentitytype/WorldEntityType";
import type { OsrsClient } from "../OsrsClient";
import { EntityInteractionMode, interactionModes } from "../InteractionModes";
import { WorldEntityDrawMode } from "./WorldEntityOverlap";

/**
 * Which menu entries the things in a world may add (OSRS Client.isMenuActionPermittedForWorldEntity):
 * a world is the sea and land (-1) or a boat's deck. A boat other than the one the player is on
 * goes by its config: a player's hull allows only Examine. The server's entity interaction mode
 * for that world comes on top.
 */

/** Interact bits, for the top level, a boat with an owner, one without, and the one the player is on. */
const INTERACT = { topLevel: 1, owned: 8, unowned: 32, current: 128 };
/** Examine has the same four, one bit up. */
const EXAMINE_SHIFT = 1;
const ALL = 507;
/** What each mode allows for locs, NPCs and ground items; players only heed `Disabled`. */
const MODE_BITS: Record<number, number> = {
    [EntityInteractionMode.Disabled]: 0,
    [EntityInteractionMode.All]: ALL,
    [EntityInteractionMode.ExamineOnly]: 338,
    [EntityInteractionMode.Default]: 499,
};

/**
 * What a click on a boat's deck picks (OSRS drawWorldEntity's tag and FloatProjection.resolveTag):
 * the boat itself, only for one with a menu, and never the boat you are on.
 */
export function worldEntityPicking(
    client: Pick<OsrsClient, "worldEntityTypeLoader">,
    entity: { readonly worldViewId: number; readonly configId: number } | undefined,
    currentWorldId: number,
): WorldEntityPicking {
    if (!entity || entity.worldViewId === currentWorldId || entity.configId < 0) return WorldEntityPicking.Contents;
    const type = client.worldEntityTypeLoader?.load(entity.configId);
    if (type?.picking === WorldEntityPicking.Nothing) return WorldEntityPicking.Nothing;
    return type?.isInteractable ? type.picking : WorldEntityPicking.Contents;
}

export function isMenuEntryPermittedInWorld(
    client: Pick<OsrsClient, "worldViewManager" | "worldEntityTypeLoader">,
    worldId: number,
    currentWorldId: number,
    targetType: MenuTargetType,
    examine: boolean,
): boolean {
    const player = targetType === MenuTargetType.PLAYER;
    if (!player && targetType !== MenuTargetType.LOC && targetType !== MenuTargetType.NPC && targetType !== MenuTargetType.OBJ) return true;
    const entity = worldId >= 0 ? client.worldViewManager?.getWorldEntity(worldId) : undefined;
    if (entity && worldId !== currentWorldId && !player) {
        const interaction = client.worldEntityTypeLoader?.load(entity.configId)?.interaction ?? WorldEntityInteraction.All;
        if (interaction < (examine ? WorldEntityInteraction.Examine : WorldEntityInteraction.All)) return false;
    }
    const mode = interactionModes.get(worldId).entity;
    const allowed = player && mode !== EntityInteractionMode.Disabled ? ALL : MODE_BITS[mode] ?? ALL;
    let bits = entity && entity.drawMode !== WorldEntityDrawMode.Nobody ? INTERACT.owned : INTERACT.unowned;
    if (worldId < 0) bits |= INTERACT.topLevel;
    if (worldId === currentWorldId) bits |= INTERACT.current;
    return (allowed & (examine ? bits << EXAMINE_SHIFT : bits)) !== 0;
}
