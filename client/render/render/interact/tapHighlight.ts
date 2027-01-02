import { runClientOpScript, clientOwnedOps } from "../../../game/menu/ClientOwnedOps";
import { MenuTargetType } from "../../../rs/MenuEntry";
import { isMobileClient } from "../../../rs/cs2/ClientType";
import { packWorldMapCoord } from "../../../rs/map/WorldMapArea";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import { menuEntryDisplayText } from "../../../ui/menu/menuOptionDisplayText";
import { showTapLabel } from "../../../ui/TapLabel";
import type { WebGLOsrsRendererHost } from "../hostInterface";

/**
 * "Highlight entities on tap" (All Settings 212): an option chosen on something in the scene outlines
 * it for a moment. Cache scripts do all of it, and the client starts them by their trigger, as
 * `game/highlights/TileTriggers.ts` does. Each checks the setting and that this is a mobile client.
 */
const LOC_SCRIPT = 5957; // trigger 78
const OBJ_SCRIPT = 5958; // trigger 79
const NPC_SCRIPT = 5956; // trigger 80
const PLAYER_SCRIPT = 5959; // trigger 81

type Tile = { tileX: number; tileY: number; plane?: number };

export function startTapHighlight(host: WebGLOsrsRendererHost, entry: SimpleMenuEntry | undefined, tile?: Tile): void {
    if (!entry || !isMobileClient(host.osrsClient.widgetManager?.rootInterface)) return;
    if (entry.targetType === MenuTargetType.PLAYER) {
        const { playerEcs } = host.osrsClient;
        const pid = playerEcs.getIndexForServerId((entry.playerServerId ?? entry.targetId ?? -1) | 0);
        const name = pid === undefined ? undefined : playerEcs.getName(pid);
        if (name) run(host, PLAYER_SCRIPT, "playerTarget", { name });
        return;
    }
    const target = host.resolveInteractHighlightTargetFromEntry(entry, tile);
    if (target?.kind === "npc") {
        run(host, NPC_SCRIPT, "npcTarget", { uid: target.serverId, creationCycle: 0, typeId: target.npcTypeId, name: "" });
    } else if (target?.kind === "loc") {
        run(host, LOC_SCRIPT, "locTarget", { typeId: target.locId, packed: pack(target) });
    } else if (target?.kind === "item") {
        run(host, OBJ_SCRIPT, "objTarget", { typeId: target.itemId, packed: pack(target) });
    }
}

const pack = ({ tileX: x, tileY: y, plane }: Required<Tile>) => packWorldMapCoord({ x, y, plane });

type TargetKey = "npcTarget" | "locTarget" | "objTarget" | "playerTarget";

/** The script reads its target from `clientOwnedOps` while it runs. */
function run<K extends TargetKey>(host: WebGLOsrsRendererHost, scriptId: number, key: K, target: NonNullable<(typeof clientOwnedOps)[K]>): void {
    const targets = clientOwnedOps as Record<K, unknown>;
    targets[key] = target;
    runClientOpScript(host as unknown as Parameters<typeof runClientOpScript>[0], scriptId, [], () => {
        if (targets[key] === target) targets[key] = undefined;
    });
}

/** Mobile names what a tap does, next to it, when the cache asks for that (setfeedbackshowpopuptext). Walking has no label. */
export function showTapLabelFor(host: WebGLOsrsRendererHost, entry: SimpleMenuEntry): void {
    if (!host.osrsClient.feedbackShowPopupText || !entry.target || (entry.targetType ?? MenuTargetType.NONE) === MenuTargetType.NONE) return;
    const { sx, sy } = host.toGLClickXY();
    showTapLabel(sx, sy, `${menuEntryDisplayText(entry)} ${entry.target}`);
}
