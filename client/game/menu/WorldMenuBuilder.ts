/**
 * WorldMenuBuilder - Extracts pure menu entry building logic from WebGLOsrsRenderer.
 *
 * This module builds OsrsMenuEntry arrays for world interactions (LOCs, OBJs, NPCs, Players).
 * The actual interaction checking and click handling remains in the renderer since it needs
 * GPU access (interaction buffer) and input state.
 *
 * Menu construction follows the same priority and structure as the Java client.
 */
import type { OpVarReader } from "../../rs/config/EntityOps";
import {
    type MenuEntry,
    MenuTargetType,
    OsrsMenuEntry,
    SpellCastMetadata,
} from "../../rs/MenuEntry";
import type { LocType } from "../../rs/config/loctype/LocType";
import type { NpcType } from "../../rs/config/npctype/NpcType";
import type { ObjType } from "../../rs/config/objtype/ObjType";
import { isGroundItemOperationEnabled } from "../data/ground/GroundItemStore";
import { MenuOpcode } from "../../ui/menu/MenuState";
import {
    canTargetGroundItem,
    canTargetNpc,
    canTargetObject,
    canTargetPlayer,
} from "../../widgets/WidgetFlags";

/**
 * Active spell state for menu building
 */
export interface ActiveSpellState {
    spellId: number;
    actionName: string;
    spellName: string;
    spellLevel: number;
    runes: Array<{ itemId: number; quantity: number }> | null;
    targetMask: number; // Spell target flags (which entity types can be targeted)
}

/**
 * Selected inventory item state for menu building
 */
export interface SelectedItemState {
    itemId: number;
    itemName: string;
    slot: number;
}

/**
 * Context needed for building menu entries
 */
export interface MenuBuildContext {
    activeSpell: ActiveSpellState | null;
    selectedItem: SelectedItemState | null;
    debugId: boolean;
    npcAttackOption: number; // 0=depends on level, 1=always right-click, 2=left-click, 3=hidden
    localPlayerCombatLevel: number;
    followerOpsLowPriority: boolean; // When true, all options on follower NPCs are deprioritized
    followerIndex?: number; // Active follower NPC server index; follower menus are gated to this NPC only
    /** Varps and varbits, for an option's conditional name and sub-menu rows. */
    vars?: OpVarReader;
}

/**
 * Callbacks for menu entry actions - keeps menu builder pure
 */
export interface MenuActionCallbacks {
    onExamine: (entry: OsrsMenuEntry) => void;
    onUseItemOn: (
        entry: OsrsMenuEntry,
        context: { mapX?: number; mapY?: number; playerServerId?: number },
    ) => void;
    onTakeGroundItem: (stack: any) => void;
    onExamineGroundItem: (stack: any) => void;
    onAttackNpc: (params: {
        npcTypeId: number;
        mapX: number;
        mapY: number;
        tile?: { tileX: number; tileY: number };
    }) => void;
    onInteractNpc: (params: {
        npcTypeId: number;
        option: string;
        mapX: number;
        mapY: number;
        tile?: { tileX: number; tileY: number };
    }) => void;
    onFollowPlayer: (serverId: number) => void;
    onTradePlayer: (serverId: number) => void;
    /** Picks one of an option's cache sub-menu rows (a fairy ring's favourite code). */
    onLocSubOption?: (params: {
        locId: number;
        mapX: number;
        mapY: number;
        opNum: number;
        subOp: number;
        name: string;
    }) => void;
    closeMenu: () => void;
}

const EMPTY_MENU_ENTRY: OsrsMenuEntry = {
    option: "",
    targetId: -1,
    targetType: MenuTargetType.NONE,
    targetName: "",
    targetLevel: -1,
};

const NPC_MENU_OPCODES = [
    MenuOpcode.NpcFirstOption,
    MenuOpcode.NpcSecondOption,
    MenuOpcode.NpcThirdOption,
    MenuOpcode.NpcFourthOption,
    MenuOpcode.NpcFifthOption,
] as const;

// These pet definitions predate some cached follower options.
const PET_NPC_IDS = new Set([
    318, 425, 495, 497, 1625, 2055, 2130, 2131, 2132, 2833, 3564, 5536, 5537,
    5561, 5884, 5892, 5893, 6628, 6629, 6630, 6631, 6632, 6633, 6634, 6635, 6636,
    6637, 6638, 6639, 6640, 6642, 6715, 6717, 6718, 6719, 6720, 6722, 7219, 7334,
    7335, 7336, 7337, 7338, 7339, 7340, 7341, 7342, 7343, 7344, 7345, 7346,
    7347, 7348, 7349, 7350, 7520, 7642, 7674, 7675, 7759, 7890, 7891, 8025, 8008,
    8010, 8011, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8203, 8204, 8205, 8336,
    8483, 8492, 8493, 8494, 8495, 8737, 8738, 8739, 9399, 10620, 10625, 10636,
    10637, 11157, 11158, 11159, 11160, 2144, 11402, 11429, 12593, 12768, 12857,
    14045, 14046, 14204, 14785, 14930, 14931, 4002, 5591, 5592, 5593, 5594, 5595,
    5596, 7232, 7370, 5557, 5558, 11985, 11986, 964, 1619, 1620, 1621, 1622, 1623,
    7892, 7893, 3566, 5008, 12014, 12015, 12016, 13683, 13684, 10651, 11812, 11813, 11846, 11847, 11848, 11849, 11850,
    1624, 5597, 5598, 5599, 5600, 5601, 5602, 5603, 5604, 8541, 12595, 14932,
    3081, 3082, 3083, 3084,
    11276, 11652, 12005, 12153, 12154, 12155, 12156, 13681,
]);

/**
 * Pet families with a server-side Metamorphosis cycle. The cache gives many pets a
 * Metamorphosis option at its own slot; this set supplies the ones it misses so the
 * action is selectable in-game.
 */
const MORPHABLE_PET_NPC_IDS = new Set([
    318, 8010, 5557, 11985, 5558, 11986, 2130, 2131, 2132, 5536, 5537, 5893, 10625,
    6637, 6638, 6639, 8483, 6718, 6719, 6720, 6722, 10636, 7337, 7338, 7339, 7340,
    7341, 7342, 7343, 7344, 7345, 7346, 7347, 7348, 7349, 7350, 7520, 8201, 8202,
    8203, 8204, 8205, 7675, 8011, 8492, 8493, 8494, 8495, 2144, 11159, 11160,
    8737, 8738, 9399, 8541, 12593, 12595, 7370, 3081, 3082, 3083, 3084, 14931, 14932,
    7892, 7893, 3566, 5008, 12014, 12015, 12016, 13683, 13684, 6635, 10651, 11812, 11813, 11846, 11847, 11848, 11849, 11850,
]);

const CASTLE_WARS_BARRICADE_IDS = new Set([5722, 5724, 15582, 15584]);

/** The type's options; `enabledOps` (bit i: option i+1) blanks those the server switched off for this one NPC. */
export function getNpcMenuActions(npcType: NpcType, vars?: OpVarReader, enabledOps?: number): string[] {
    const actions = npcTypeMenuActions(npcType, vars);
    if (enabledOps === undefined) return actions;
    return actions.map((action, index) => (enabledOps & (1 << index)) !== 0 ? action : "");
}

function npcTypeMenuActions(npcType: NpcType, vars?: OpVarReader): string[] {
    const actions = [...(npcType.actions ?? [])];
    // A varp/varbit condition can rename an option, or blank it (the option is then not offered).
    const ops = npcType.entityOps;
    if (ops && !ops.isEmpty && vars) {
        for (let i = 0; i < actions.length; i++) actions[i] = ops.opName(i, actions[i], vars) as string;
    }
    if (CASTLE_WARS_BARRICADE_IDS.has(npcType.id)) {
        return actions.map((action) => action === "Burn" ? "" : action);
    }
    if (!PET_NPC_IDS.has(npcType.id)) return actions;

    actions[0] ||= "Talk-to";
    const hasMetamorphosis = actions.some((action) => /^(metamorph|metamorphosis)$/i.test(action ?? ""));
    if (!hasMetamorphosis && MORPHABLE_PET_NPC_IDS.has(npcType.id)) {
        actions[1] ||= "Metamorphosis";
    }
    if (!actions.some((action) => action?.toLowerCase() === "pick-up")) {
        actions[2] = "Pick-up";
    }
    return actions;
}

export type NpcMenuOption = {
    option: string;
    actionIndex: number;
    opcode: MenuOpcode;
    isAttack: boolean;
};

/** Cache actions annotated with the same internal opcode used for their clicks. */
export function getNpcMenuOptions(npcType: NpcType): NpcMenuOption[] {
    return getNpcMenuActions(npcType).flatMap((option, actionIndex) => {
        const opcode = NPC_MENU_OPCODES[actionIndex];
        if (!option || opcode === undefined) return [];
        return [{ option, actionIndex, opcode, isAttack: option.toLowerCase() === "attack" }];
    });
}

function ensureMenuEntry(entry: MenuEntry | undefined): OsrsMenuEntry {
    return entry ? entry : EMPTY_MENU_ENTRY;
}

/** An option's cache sub-menu rows: a fairy ring's saved favourites, 1-based as the cache ids. */
export function locSubMenuRows(
    locType: LocType,
    actionIndex: number,
    vars?: OpVarReader,
): Array<{ subOp: number; name: string }> {
    return locType.entityOps?.subOpNames(actionIndex, vars) ?? [];
}

/** Menu entries for a loc option's sub-menu rows, in cache order (an empty list for none). */
export function buildLocSubEntries(
    locType: LocType,
    actionIndex: number,
    target: { id: number; name: string; mapX: number; mapY: number },
    vars: OpVarReader | undefined,
    onPick: (row: { subOp: number; name: string }) => void,
): OsrsMenuEntry[] {
    return locSubMenuRows(locType, actionIndex, vars).map(({ subOp, name }) => ({
        option: name,
        subOp,
        targetId: target.id,
        targetType: MenuTargetType.LOC,
        targetName: target.name,
        targetLevel: -1,
        mapX: target.mapX,
        mapY: target.mapY,
        opcode: MenuOpcode.Custom,
        onClick: () => onPick({ subOp, name }),
    }));
}

/**
 * Build menu entries for a LOC (location/object in world)
 */
export function buildLocMenuEntries(
    locType: LocType,
    mapX: number,
    mapY: number,
    ctx: MenuBuildContext,
    callbacks: MenuActionCallbacks,
): { actions: OsrsMenuEntry[]; examine: OsrsMenuEntry | null } {
    const actions: OsrsMenuEntry[] = [];

    if (locType.name === "null" && !ctx.debugId) {
        return { actions: [], examine: null };
    }

    // Cast spell on LOC - only if spell can target objects
    if (ctx.activeSpell && canTargetObject(ctx.activeSpell.targetMask)) {
        actions.push({
            option: ctx.activeSpell.actionName || "Cast",
            targetId: locType.id,
            targetType: MenuTargetType.LOC,
            targetName: `${ctx.activeSpell.spellName} -> ${locType.name}`,
            targetLevel: -1,
            mapX,
            mapY,
            spellCast: {
                spellId: ctx.activeSpell.spellId,
                spellName: ctx.activeSpell.spellName,
                spellLevel: ctx.activeSpell.spellLevel,
                runes: ctx.activeSpell.runes ? ctx.activeSpell.runes : undefined,
                mapX,
                mapY,
            },
        });
    }

    // Use item on LOC
    if (ctx.selectedItem) {
        actions.push({
            option: "Use",
            targetId: locType.id,
            targetType: MenuTargetType.LOC,
            targetName: `${ctx.selectedItem.itemName} -> ${locType.name}`,
            targetLevel: -1,
            mapX,
            mapY,
            onClick: (entry?: MenuEntry) =>
                callbacks.onUseItemOn(ensureMenuEntry(entry), { mapX, mapY }),
        });
    }

    // LOC actions from definition
    for (let actionIdx = 0; actionIdx < locType.actions.length; actionIdx++) {
        const option = locType.actions[actionIdx];
        if (!option) continue;

        const subEntries = callbacks.onLocSubOption
            ? buildLocSubEntries(
                  locType,
                  actionIdx,
                  { id: locType.id, name: locType.name, mapX, mapY },
                  ctx.vars,
                  (row) => callbacks.onLocSubOption?.({
                      locId: locType.id,
                      mapX,
                      mapY,
                      opNum: actionIdx + 1,
                      subOp: row.subOp,
                      name: row.name,
                  }),
              )
            : [];

        actions.push({
            option,
            targetId: locType.id,
            targetType: MenuTargetType.LOC,
            targetName: locType.name,
            targetLevel: -1,
            mapX,
            mapY,
            actionIndex: actionIdx,
            ...(subEntries.length > 0 ? { subEntries } : {}),
        });
    }

    // OSRS: Don't show Examine when item is selected
    const examine: OsrsMenuEntry | null = ctx.selectedItem
        ? null
        : {
              option: "Examine",
              targetId: locType.id,
              targetType: MenuTargetType.LOC,
              targetName: locType.name,
              targetLevel: -1,
          };

    return { actions, examine };
}

/**
 * Build menu entries for a ground item (OBJ)
 */
export function buildGroundItemMenuEntries(
    objType: ObjType,
    stackId: number,
    stack: any,
    mapX: number,
    mapY: number,
    ctx: MenuBuildContext,
    callbacks: MenuActionCallbacks,
): { actions: OsrsMenuEntry[]; examine: OsrsMenuEntry | null } {
    const actions: OsrsMenuEntry[] = [];

    if (objType.name === "null" && !ctx.debugId) {
        return { actions: [], examine: null };
    }

    // Cast spell on ground item - only if spell can target ground items
    if (ctx.activeSpell && canTargetGroundItem(ctx.activeSpell.targetMask)) {
        actions.push({
            option: ctx.activeSpell.actionName || "Cast",
            targetId: objType.id,
            targetType: MenuTargetType.OBJ,
            targetName: `${ctx.activeSpell.spellName} -> ${objType.name}`,
            targetLevel: -1,
            mapX,
            mapY,
            spellCast: {
                spellId: ctx.activeSpell.spellId,
                spellName: ctx.activeSpell.spellName,
                spellLevel: ctx.activeSpell.spellLevel,
                runes: ctx.activeSpell.runes ? ctx.activeSpell.runes : undefined,
                mapX,
                mapY,
            },
        });
    }

    // Use item on ground item
    if (ctx.selectedItem) {
        actions.push({
            option: "Use",
            targetId: objType.id,
            targetType: MenuTargetType.OBJ,
            targetName: `${ctx.selectedItem.itemName} -> ${objType.name}`,
            targetLevel: -1,
            mapX,
            mapY,
            onClick: (entry?: MenuEntry) => callbacks.onUseItemOn(ensureMenuEntry(entry), {}),
        });
    }

    // Ground item actions from definition
    // OSRS: If action at index 2 is null, show "Take" as default (opcode 20)
    let hasTakeAction = false;
    for (let actionIdx = 0; actionIdx < objType.groundActions.length; actionIdx++) {
        const option = objType.groundActions[actionIdx];
        if (!option || !isGroundItemOperationEnabled(stack, actionIdx)) continue;

        if (actionIdx === 2) hasTakeAction = true;

        const capturedStack = stack;
        actions.push({
            option,
            targetId: objType.id,
            targetType: MenuTargetType.OBJ,
            targetName: objType.name,
            targetLevel: -1,
            mapX,
            mapY,
            actionIndex: actionIdx,
            onClick: (entry?: MenuEntry) => {
                if (entry && option.toLowerCase() === "take") {
                    callbacks.onTakeGroundItem(capturedStack);
                } else {
                    callbacks.closeMenu();
                }
            },
        });
    }

    // OSRS: Default "Take" option if no action defined at index 2
    if (!hasTakeAction && isGroundItemOperationEnabled(stack, 2)) {
        const capturedStack = stack;
        actions.push({
            option: "Take",
            targetId: objType.id,
            targetType: MenuTargetType.OBJ,
            targetName: objType.name,
            targetLevel: -1,
            mapX,
            mapY,
            actionIndex: 2, // OSRS uses opcode 20 which maps to actionIndex 2
            onClick: () => callbacks.onTakeGroundItem(capturedStack),
        });
    }

    // OSRS: Don't show Examine when item is selected
    const examine: OsrsMenuEntry | null = ctx.selectedItem
        ? null
        : {
              option: "Examine",
              targetId: objType.id,
              targetType: MenuTargetType.OBJ,
              targetName: objType.name,
              targetLevel: -1,
          };

    return { actions, examine };
}

/**
 * Build menu entries for an NPC
 */
export function buildNpcMenuEntries(
    npcType: NpcType,
    mapX: number,
    mapY: number,
    ctx: MenuBuildContext,
    callbacks: MenuActionCallbacks,
    getMenuTile: () => { tileX: number; tileY: number } | undefined,
    npcServerId?: number,
): { actions: OsrsMenuEntry[]; examine: OsrsMenuEntry | null } {
    const actions: OsrsMenuEntry[] = [];

    if ((npcType.name === "null" || npcType.isInteractable === false) && !ctx.debugId) {
        return { actions: [], examine: null };
    }

    if (
        npcType.isFollower &&
        npcServerId !== undefined &&
        (ctx.followerIndex ?? -1) !== (npcServerId | 0)
    ) {
        return { actions: [], examine: null };
    }

    const isFollowerLowPriority = npcType.lowPriorityFollowerOps === true && ctx.followerOpsLowPriority;

    // OSRS: When follower has low priority, Examine is added FIRST (appears at top of menu)
    // This ensures left-click doesn't trigger follower actions
    if (isFollowerLowPriority) {
        actions.push({
            option: "Examine",
            targetId: npcType.id,
            targetType: MenuTargetType.NPC,
            targetName: npcType.name,
            targetLevel: npcType.combatLevel,
            deprioritized: true, // Still deprioritized but at top
        });
    }

    // Cast spell on NPC - only if spell can target NPCs
    if (ctx.activeSpell && canTargetNpc(ctx.activeSpell.targetMask)) {
        actions.push({
            option: ctx.activeSpell.actionName || "Cast",
            targetId: npcType.id,
            targetType: MenuTargetType.NPC,
            targetName: `${ctx.activeSpell.spellName} -> ${npcType.name}`,
            targetLevel: npcType.combatLevel,
            mapX,
            mapY,
            spellCast: {
                spellId: ctx.activeSpell.spellId,
                spellName: ctx.activeSpell.spellName,
                spellLevel: ctx.activeSpell.spellLevel,
                runes: ctx.activeSpell.runes ? ctx.activeSpell.runes : undefined,
                mapX,
                mapY,
            },
        });
    }

    // Use item on NPC
    if (ctx.selectedItem) {
        actions.push({
            option: "Use",
            targetId: npcType.id,
            targetType: MenuTargetType.NPC,
            targetName: `${ctx.selectedItem.itemName} -> ${npcType.name}`,
            targetLevel: npcType.combatLevel,
            mapX,
            mapY,
            onClick: (entry?: MenuEntry) =>
                callbacks.onUseItemOn(ensureMenuEntry(entry), { mapX, mapY }),
        });
    }

    // NPC actions from definition
    for (const { option, actionIndex: actionIdx, opcode, isAttack } of getNpcMenuOptions(npcType)) {

        // OSRS Attack option handling
        // 0 = Depends on combat level, 1 = Always right-click, 2 = Left-click, 3 = Hidden
        if (isAttack && ctx.npcAttackOption === 3) {
            continue; // Hidden: don't show attack at all
        }

        // Check if attack should be deprioritized
        let deprioritized = false;
        if (isAttack) {
            if (ctx.npcAttackOption === 1) {
                // Always right-click: always deprioritize
                deprioritized = true;
            } else if (ctx.npcAttackOption === 0) {
                // Depends on combat level: deprioritize if NPC level > player level
                const npcLevel = typeof npcType.combatLevel === "number" ? npcType.combatLevel : 0;
                if (npcLevel > ctx.localPlayerCombatLevel) {
                    deprioritized = true;
                }
            }
            // npcAttackOption === 2: Left-click where available, never deprioritize
        }
        // Follower low priority: deprioritize ALL options on followers
        if (isFollowerLowPriority) {
            deprioritized = true;
        }

        const onClick = isAttack
            ? () => {
                  const tile = getMenuTile();
                  callbacks.onAttackNpc({
                      npcTypeId: npcType.id | 0,
                      mapX: mapX | 0,
                      mapY: mapY | 0,
                      tile: tile ? { tileX: tile.tileX | 0, tileY: tile.tileY | 0 } : undefined,
                  });
                  callbacks.closeMenu();
              }
            : () => {
                  const tile = getMenuTile();
                  callbacks.onInteractNpc({
                      npcTypeId: npcType.id | 0,
                      option,
                      mapX: mapX | 0,
                      mapY: mapY | 0,
                      tile: tile ? { tileX: tile.tileX | 0, tileY: tile.tileY | 0 } : undefined,
                  });
                  callbacks.closeMenu();
              };

        actions.push({
            option,
            targetId: npcType.id,
            targetType: MenuTargetType.NPC,
            targetName: npcType.name,
            targetLevel: npcType.combatLevel,
            mapX,
            mapY,
            actionIndex: actionIdx,
            opcode,
            deprioritized,
            isAttack,
            onClick,
        });
    }

    // OSRS: Don't show Examine if:
    // 1. Follower with low priority (already added at top)
    // 2. Item is selected (only show "Use" option)
    const examine: OsrsMenuEntry | null =
        isFollowerLowPriority || ctx.selectedItem
            ? null
            : {
                  option: "Examine",
                  targetId: npcType.id,
                  targetType: MenuTargetType.NPC,
                  targetName: npcType.name,
                  targetLevel: npcType.combatLevel,
              };

    return { actions, examine };
}

/**
 * Build menu entries for a Player
 */
export function buildPlayerMenuEntries(
    targetName: string,
    serverId: number,
    myServerId: number,
    ctx: MenuBuildContext,
    callbacks: MenuActionCallbacks,
    targetCombatLevel: number = 0,
): { actions: OsrsMenuEntry[] } {
    const actions: OsrsMenuEntry[] = [];

    // Don't show menu for self
    if (serverId === myServerId) {
        return { actions };
    }

    const level = targetCombatLevel | 0;

    // Cast spell on player - only if spell can target players
    if (ctx.activeSpell && canTargetPlayer(ctx.activeSpell.targetMask)) {
        actions.push({
            option: ctx.activeSpell.actionName || "Cast",
            targetId: -1,
            targetType: MenuTargetType.PLAYER,
            targetName: `${ctx.activeSpell.spellName} -> ${targetName}`,
            targetLevel: level,
            spellCast: {
                spellId: ctx.activeSpell.spellId,
                spellName: ctx.activeSpell.spellName,
                spellLevel: ctx.activeSpell.spellLevel,
                runes: ctx.activeSpell.runes ? ctx.activeSpell.runes : undefined,
                playerServerId: serverId | 0,
            },
        });
    }

    // Follow player
    actions.push({
        option: "Follow",
        targetId: serverId,
        targetType: MenuTargetType.PLAYER,
        targetName: targetName,
        targetLevel: level,
        actionIndex: 2, // OPPLAYER3 - Follow
        onClick: () => callbacks.onFollowPlayer(serverId),
    });

    // Trade with player
    actions.push({
        option: "Trade with",
        targetId: serverId,
        targetType: MenuTargetType.PLAYER,
        targetName: targetName,
        targetLevel: level,
        actionIndex: 1, // OPPLAYER2 - Trade with
        onClick: () => callbacks.onTradePlayer(serverId),
    });

    // Use item on player
    if (ctx.selectedItem) {
        actions.push({
            option: "Use",
            targetId: -1,
            targetType: MenuTargetType.PLAYER,
            targetName: `${ctx.selectedItem.itemName} -> ${targetName}`,
            targetLevel: level,
            onClick: (entry?: MenuEntry) =>
                callbacks.onUseItemOn(ensureMenuEntry(entry), { playerServerId: serverId | 0 }),
        });
    }

    return { actions };
}

/**
 * Check if mouse position is in a UI region (minimap) of the resizable layouts.
 *
 * The side panel, its tab stones and the chatbox are not hardcoded here: which of them take a
 * click is decided by the widgets drawn there (isPointOverWidget), so the gaps around them stay
 * click-through to the world in every layout, panel arrangement and screen size.
 */
export function isMouseInUIRegion(
    mx: number,
    my: number,
    canvasWidth: number,
    _canvasHeight: number,
): boolean {
    const fw = canvasWidth;

    // Minimap/orbs region: top-right area
    return mx >= fw - 216 && mx <= fw && my >= 0 && my <= 172;
}
