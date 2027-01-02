import assert from "node:assert/strict";
import { test } from "node:test";

import { MenuManager } from "@runelite/client/menus/MenuManager";
import { ClientState } from "../game/ClientState";
import { InteractType } from "../render/InteractType";
import { checkInteractions } from "../render/render/interact/check";
import { buildSimpleMenuEntries } from "../render/render/interact/menu";
import { MenuState } from "../ui/menu/MenuState";

// OSRS draws one actor per tile centre, so players stacked on a tile are in the menu once each:
// the drawn one lists its tile-mates and then itself. The player you are fighting is drawn
// first and added last, so their rows are on top. Orders below are top first.

const { createCacheVm } = require("../scripts/cache/cs2-sweep");
const { vm } = createCacheVm();

function attackOrder(hitOrder: number[], combatTarget: number, players: number[] = [2, 3], see: (entries: any[], crosses: unknown[]) => void = () => {}, hideActor?: (kind: string, index: number) => boolean): number[] {
    const crosses: unknown[] = [];
    const tileX = 2427, tileY = 3078, mapId = ((tileX >> 6) << 8) | (tileY >> 6);
    const input = { getInteractionMouseX: () => 100, getInteractionMouseY: () => 100,
        dragX: -1, dragY: -1, pickX: -1, pickY: -1, leftClickX: -1, leftClickY: -1 };
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, tooltips: true, isPointOverWidget: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false, hideActor }, closeMenu() {},
        hoveredTile: { tileX, tileY, plane: 0 }, npcTypeLoader: vm.context.npcTypeLoader, varManager: vm.context.varManager,
        controlledPlayerServerId: 1, menuState: new MenuState(), settings: {}, menuActiveSimpleEntries: [],
        // A goblin on the same tile.
        npcEcs: { queryByTile: () => (hideActor ? [9] : []), isActive: () => true, isLinked: () => true, getSize: () => 1, getMapId: () => mapId,
            getX: () => ((tileX & 63) << 7) + 64, getY: () => ((tileY & 63) << 7) + 64, getNpcTypeId: () => 3028, getServerId: () => 900, getLevel: () => 0, getEnabledOps: () => 31 },
        playerEcs: { getAllActiveIndices: () => players, getServerIdForIndex: (index: number) => index, getName: (index: number) => `P${index}`,
            getLevel: () => 0, getCombatLevel: () => 126, getTeam: (index: number) => index,
            getIndexForServerId: (sid: number) => (sid === 1 ? 0 : sid), getX: () => (tileX << 7) + 64, getY: () => (tileY << 7) + 64 },
    };
    const canvas = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => ({ tileX, tileY, plane: 0 }), isMouseInUIRegion: () => false,
        screenToRay: () => ({}), getPlayerRawPlane: () => 0, getEffectiveNpcType: (id: number) => (id === 3028 ? vm.context.npcTypeLoader.load(id) : undefined),
        updateInteractHighlightHoverTarget() {}, performWorldEntryAction: (entry: any) => void crosses.push(entry.option),
        sceneRaycaster: { raycast: () => hitOrder.map((index) => ({ interactType: InteractType.NPC,
            interactId: 0x8000 | index, playerEcsIndex: index, tileX, tileY, mapId })) },
        buildSimpleMenuEntries: (entries: any, options: any) => buildSimpleMenuEntries(host, entries, options),
    };
    const previous = { playerAttackOption: ClientState.playerAttackOption, localPlayerCombatLevel: ClientState.localPlayerCombatLevel,
        combatTargetPlayerIndex: ClientState.combatTargetPlayerIndex, baseX: ClientState.baseX, baseY: ClientState.baseY };
    ClientState.playerOptions.set(1, { option: "Attack", priority: true, opcode: 44 });
    Object.assign(ClientState, { playerAttackOption: 2, localPlayerCombatLevel: 126, combatTargetPlayerIndex: combatTarget, baseX: 2368, baseY: 3072 });
    try {
        checkInteractions(host);
        see(client.menuActiveSimpleEntries, crosses);
        return client.menuActiveSimpleEntries.filter((entry: any) => entry.option === "Attack").map((entry: any) => entry.playerServerId);
    } finally {
        ClientState.playerOptions.delete(1);
        Object.assign(ClientState, previous);
    }
}

test("two stacked players are each listed once", () => {
    assert.deepEqual(attackOrder([2, 3], -1), [3, 2]);
    assert.deepEqual(attackOrder([3, 2], -1), [2, 3]);
});

test("three stacked players are each listed once", () => {
    assert.deepEqual(attackOrder([2, 3, 4], -1, [2, 3, 4]), [4, 3, 2]);
});

test("the player being fought is on top of a stack whichever was hit", () => {
    assert.deepEqual(attackOrder([2, 3], 3), [3, 2]);
    assert.deepEqual(attackOrder([3, 2], 3), [3, 2]);
    assert.deepEqual(attackOrder([2, 3], 2), [2, 3]);
    assert.deepEqual(attackOrder([3, 2], 2), [2, 3]);
});

test("who a plugin hides is not in the menu of a stack either", () => {
    const listed = (hidden: string[]) => {
        let targets: string[] = [];
        attackOrder([2], -1, [2, 3], (entries) => { targets = [...new Set(entries.map((entry) => String(entry.target)))]; }, (kind, index) => hidden.includes(`${kind} ${index}`));
        return ["P2", "P3", "Goblin"].filter((name) => targets.some((target) => target.includes(name)));
    };
    assert.deepEqual(listed([]), ["P2", "P3", "Goblin"]);
    assert.deepEqual(listed(["player 3"]), ["P2", "Goblin"]);
    assert.deepEqual(listed(["npc 9"]), ["P2", "P3"]);
});

test("a plugin's option on a player is no action in the world", () => {
    const menus = new MenuManager();
    menus.addPlayerMenuItem("Inspect");
    attackOrder([2], -1, [2], (entries, crosses) => {
        const click = (option: string) => entries.find((entry) => entry.option === option).onClick();
        click("Inspect");
        assert.deepEqual(crosses, [], "no click cross");
        click("Follow");
        assert.deepEqual(crosses, ["Follow"]);
    });
    menus.removePlayerMenuItem("Inspect");
});
