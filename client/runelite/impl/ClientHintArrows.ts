import type { NPC, Player } from "@runelite/api/Client";
import { HintArrowType } from "@runelite/api/HintArrowType";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { clearHintArrow as clearEngineHintArrow, getHintArrowRevision, hintArrow, setHintArrowNpc, setHintArrowPlayer, setHintArrowTile } from "../../game/HintArrow";

/** OSRS's tile hint: a height byte of 100 and the centre position (2) with the plane in the low bits. */
const TILE_HINT_HEIGHT = 100;
const TILE_HINT_CENTRE = 2;

/** The engine's arrow revision when a plugin last set the arrow; -1 when a plugin owns none. */
let ownRevision = -1;

/** `Client.setHintArrow`: an NPC or player hint by server index, or a tile hint at its centre. */
export function setHintArrow(target: NPC | Player | WorldPoint): void {
    if (target instanceof WorldPoint) {
        setHintArrowTile(target.getX(), target.getY(), TILE_HINT_HEIGHT, (TILE_HINT_CENTRE << 2) | (target.getPlane() & 3));
    } else if ("getIndex" in target) {
        setHintArrowNpc(target.getIndex());
    } else {
        setHintArrowPlayer(target.getId());
    }
    ownRevision = getHintArrowRevision();
}

/** `Client.clearHintArrow()`: clears the arrow a plugin set; an arrow the server sent since is left alone. */
export function clearHintArrow(): void {
    if (ownRevision === -1 || getHintArrowRevision() !== ownRevision) return;
    clearEngineHintArrow();
    ownRevision = -1;
}

/** The server index of the hinted NPC, or -1 when the hint is not an NPC hint. */
export function hintArrowNpcIndex(): number {
    return hintArrow.type === HintArrowType.NPC ? hintArrow.npcId | 0 : -1;
}

/** That of the hinted player, or -1. */
export function hintArrowPlayerIndex(): number {
    return hintArrow.type === HintArrowType.PLAYER ? hintArrow.playerId : -1;
}

export function hintArrowPoint(): WorldPoint | null {
    return hintArrow.type === HintArrowType.COORDINATE ? new WorldPoint(hintArrow.x, hintArrow.y, hintArrow.plane) : null;
}
