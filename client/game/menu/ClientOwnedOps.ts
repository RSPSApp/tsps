/**
 * Client-owned world menu ops the cache installs with clientop_*_set (Tag, Tag-All, Mark tile).
 * The click sets the current target, then runs the cache script that reads npc_uid / tile_coord.
 */
import { MenuOpcode } from "../../ui/menu/MenuState";
import { MINIMENU_BLOCK_WALK } from "../../ui/menu/minimenuFilters";
import { MenuTargetType, type OsrsMenuEntry } from "../../rs/MenuEntry";
import { packWorldMapCoord } from "../../rs/map/WorldMapArea";
import type { NpcType } from "../../rs/config/npctype/NpcType";
import { ClientState } from "../ClientState";
import { getNpcMenuActions } from "./WorldMenuBuilder";

export type ClientOpKind = "npc" | "loc" | "obj" | "player" | "tile";

export type ClientOp = {
    slot: number;
    label: string;
    scriptId: number;
};

export type ClientOpNpcTarget = {
    uid: number;
    creationCycle: number;
    typeId: number;
    name: string;
};

export type ClientOpTileTarget = {
    packed: number;
};

/** A loc or ground item, by its type and packed tile. */
export type ClientOpPlacedTarget = { typeId: number; packed: number };

const KINDS: ClientOpKind[] = ["npc", "loc", "obj", "player", "tile"];

class ClientOwnedOpStore {
    private readonly ops: Record<ClientOpKind, Map<number, ClientOp>> = {
        npc: new Map(),
        loc: new Map(),
        obj: new Map(),
        player: new Map(),
        tile: new Map(),
    };
    npcTarget: ClientOpNpcTarget | undefined;
    tileTarget: ClientOpTileTarget | undefined;
    locTarget: ClientOpPlacedTarget | undefined;
    objTarget: ClientOpPlacedTarget | undefined;
    playerTarget: { name: string } | undefined;

    set(kind: ClientOpKind, slot: number, label: string, scriptId: number): void {
        this.ops[kind].set(slot | 0, {
            slot: slot | 0,
            label: String(label ?? ""),
            scriptId: scriptId | 0,
        });
    }

    del(kind: ClientOpKind, slot: number): void {
        this.ops[kind].delete(slot | 0);
    }

    list(kind: ClientOpKind): ClientOp[] {
        return [...this.ops[kind].values()].sort((a, b) => a.slot - b.slot);
    }

    reset(): void {
        for (const kind of KINDS) this.ops[kind].clear();
        this.npcTarget = undefined;
        this.tileTarget = undefined;
        this.locTarget = undefined;
        this.objTarget = undefined;
        this.playerTarget = undefined;
    }
}

export const clientOwnedOps = new ClientOwnedOpStore();

/** Tag-All's group key, as cache script 6690 builds it from the NPC type's name and ops. */
export function npcHighlightGroupKey(
    npcType: NpcType | undefined,
    vars?: { getVarbit?(id: number): number; getVarp?(id: number): number },
): string {
    if (!npcType) return "2||||||";
    const actions = getNpcMenuActions(npcType, vars as any);
    const ops = [1, 2, 3, 4, 5].map((index) => actions[index - 1] ?? "");
    return `2|${npcType.name ?? ""}|${ops.join("|")}`;
}

export function npcOpName(npcType: NpcType | undefined, opIndex: number, vars?: any): string {
    if (!npcType) return "";
    return getNpcMenuActions(npcType, vars)[(opIndex | 0) - 1] ?? "";
}

export type ClientOpHost = {
    osrsClient: {
        runClientScriptWithInts?(scriptId: number, args: number[]): void;
        runClientScriptWhenReady?(scriptId: number, args: number[], done?: () => void): void;
        closeMenu?(): void;
        settings?: { tapToDrop?: boolean };
        minimenuBlockModes?: number[];
        varManager?: {
            getVarbit?(id: number): number;
            setVarbit?(id: number, value: number): void;
        };
        npcTypeLoader?: { load(id: number): NpcType | undefined };
    };
};

export function runClientOpScript(host: ClientOpHost, scriptId: number, args: number[], done?: () => void): void {
    if (host.osrsClient.runClientScriptWhenReady) {
        host.osrsClient.runClientScriptWhenReady(scriptId, args, done);
        return;
    }
    try {
        host.osrsClient.runClientScriptWithInts?.(scriptId, args);
    } catch {}
    done?.();
}

const VARBIT_NPC_HIGHLIGHT_ENABLED = 14168;
const SCRIPT_NPC_HIGHLIGHT_STYLE = 6684;
const SCRIPT_HOTKEY_SLOT_REFRESH = 7432;
const HOTKEY_ACTION_NPC_TAGS = 25;
/** Cache scripts 6687-6689 keep NPC tags in highlight slot 6. */
export const NPC_HIGHLIGHT_SLOT = 6;

/** The NPC Highlights hotkey slot: cache onOp 7423 with action 25. */
export function isNpcTagHotkeyWidget(widget: any): boolean {
    const onOp = widget?.onOp;
    return Array.isArray(onOp) && (onOp[0] | 0) === 7423 && (onOp[2] | 0) === HOTKEY_ACTION_NPC_TAGS;
}

/** Show / Hide tagged NPCs on the tagging hotkey's second op. Cache script 7423 ignores that op. */
export function toggleNpcHighlights(host: ClientOpHost): void {
    const vars = host.osrsClient.varManager;
    if (!vars?.getVarbit || !vars.setVarbit) return;
    const next = (vars.getVarbit(VARBIT_NPC_HIGHLIGHT_ENABLED) | 0) === 1 ? 0 : 1;
    vars.setVarbit(VARBIT_NPC_HIGHLIGHT_ENABLED, next);
    runClientOpScript(host, SCRIPT_NPC_HIGHLIGHT_STYLE, []);
    runClientOpScript(host, SCRIPT_HOTKEY_SLOT_REFRESH, [HOTKEY_ACTION_NPC_TAGS]);
}

/**
 * These ops are in the menu while Shift is held ("hold shift and right-click", All Settings rows
 * 112 and 416). The mobile layout has no Shift: script 7431 simulates it (settings.tapToDrop)
 * while tagging or tile highlighting is on.
 */
function clientOpsShown(host: ClientOpHost): boolean {
    return ClientState.isShiftPressed() || host.osrsClient.settings?.tapToDrop === true;
}

export function appendTileClientOps(
    menuEntries: OsrsMenuEntry[],
    tile: { tileX: number; tileY: number; plane?: number } | undefined,
    host: ClientOpHost,
): void {
    if (!clientOpsShown(host)) return;
    if (!tile || !(tile.tileX > 0) || !(tile.tileY > 0)) return;
    // The left click only while the mobile mode blocks Walk here (script 7587); else a right-click option.
    const deprioritized = host.osrsClient.minimenuBlockModes?.[MINIMENU_BLOCK_WALK] !== 0;
    const packed = packWorldMapCoord({
        x: tile.tileX | 0,
        y: tile.tileY | 0,
        plane: (tile.plane ?? 0) & 3,
    });
    for (const op of clientOwnedOps.list("tile")) {
        if (!op.label) continue;
        menuEntries.push({
            option: op.label,
            targetId: -1,
            targetType: MenuTargetType.NONE,
            targetName: "",
            targetLevel: -1,
            opcode: MenuOpcode.Custom,
            deprioritized,
            tile: { tileX: tile.tileX | 0, tileY: tile.tileY | 0, plane: tile.plane },
            onClick: () => {
                const target = { packed };
                clientOwnedOps.tileTarget = target;
                runClientOpScript(host, op.scriptId, [], () => {
                    if (clientOwnedOps.tileTarget === target) clientOwnedOps.tileTarget = undefined;
                    host.osrsClient.closeMenu?.();
                });
            },
        });
    }
}

export function appendNpcClientOps(
    menuEntries: OsrsMenuEntry[],
    npc: {
        uid: number;
        typeId: number;
        name: string;
        combatLevel: number;
        localX: number;
        localY: number;
        tileX: number;
        tileY: number;
        plane: number;
    },
    host: ClientOpHost,
): void {
    if (!clientOpsShown(host)) return;
    for (const op of clientOwnedOps.list("npc")) {
        if (!op.label) continue;
        menuEntries.push({
            option: op.label,
            targetId: npc.typeId | 0,
            targetType: MenuTargetType.NPC,
            npcServerId: npc.uid | 0,
            targetName: npc.name,
            targetLevel: npc.combatLevel,
            mapX: npc.localX,
            mapY: npc.localY,
            opcode: MenuOpcode.Custom,
            // A right-click or long-press option, never the click on an NPC without options of its own.
            deprioritized: true,
            tile: { tileX: npc.tileX, tileY: npc.tileY, plane: npc.plane },
            onClick: () => {
                const target = {
                    uid: npc.uid | 0,
                    creationCycle: 0,
                    typeId: npc.typeId | 0,
                    name: npc.name,
                };
                clientOwnedOps.npcTarget = target;
                runClientOpScript(host, op.scriptId, [], () => {
                    if (clientOwnedOps.npcTarget === target) clientOwnedOps.npcTarget = undefined;
                    host.osrsClient.closeMenu?.();
                });
            },
        });
    }
}
