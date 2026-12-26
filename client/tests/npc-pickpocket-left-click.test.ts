import assert from "node:assert/strict";
import { test } from "node:test";

import { ClientState } from "../game/ClientState";
import { InteractType } from "../render/InteractType";
import { checkInteractions } from "../render/render/interact/check";
import { buildSimpleMenuEntries } from "../render/render/interact/menu";
import { chooseDefaultMenuEntry } from "../ui/menu/MenuEngine";
import { MenuState } from "../ui/menu/MenuState";

// The NPC 'Attack' options setting moves only Attack below Walk here. With "Depends on combat
// levels", a low-level player hovering a higher-level NPC still left-clicks its other option
// (Pickpocket on a Knight of Ardougne), and Attack is the one that needs a right click.

const { createCacheVm } = require("../scripts/cache/cs2-sweep");
const { vm } = createCacheVm();
const KNIGHT = 60000;
const knight = { ...vm.context.npcTypeLoader.load(385), id: KNIGHT, name: "Knight of Ardougne", combatLevel: 46,
    actions: [null, "Attack", "Pickpocket", null, null], isInteractable: true, isFollower: false, lowPriorityFollowerOps: false,
    transforms: undefined, entityOps: undefined };
Object.setPrototypeOf(knight, Object.getPrototypeOf(vm.context.npcTypeLoader.load(385)));
const types = { load: (id: number) => (id === KNIGHT ? knight : vm.context.npcTypeLoader.load(id)) };

function worldMenu(npcAttackOption: number, localPlayerCombatLevel: number, typeId = KNIGHT, visibility = 0, debugId = false, enabledOps?: number) {
    const tileX = 2427, tileY = 3078, mapId = ((tileX >> 6) << 8) | (tileY >> 6);
    const localX = ((tileX & 63) << 7) + 64, localY = ((tileY & 63) << 7) + 64;
    const input = { getInteractionMouseX: () => 100, getInteractionMouseY: () => 100,
        dragX: -1, dragY: -1, pickX: -1, pickY: -1, leftClickX: -1, leftClickY: -1 };
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, tooltips: true, isPointOverWidget: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false }, closeMenu() {},
        hoveredTile: { tileX, tileY, plane: 0 }, npcTypeLoader: types, varManager: Object.assign(Object.create(vm.context.varManager), { getVarbit: (id: number) => id === 16668 ? visibility : vm.context.varManager.getVarbit(id) }), debugId,
        controlledPlayerServerId: 1, menuState: new MenuState(), settings: {}, menuActiveSimpleEntries: [],
        npcEcs: { isActive: () => true, isLinked: () => true, getSize: () => 1, getMapId: () => mapId,
            getX: () => localX, getY: () => localY, getNpcTypeId: () => typeId, getServerId: () => 5,
            getLevel: () => 0, queryByTile: () => [1], getEnabledOps: () => enabledOps },
        playerEcs: { getAllActiveIndices: () => [], getServerIdForIndex: () => undefined, getIndexForServerId: () => 0,
            getCombatLevel: () => localPlayerCombatLevel, getTeam: () => 0, getX: () => 0, getY: () => 0, getLevel: () => 0, getName: () => "" },
    };
    const canvas = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => ({ tileX, tileY, plane: 0 }), isMouseInUIRegion: () => false,
        screenToRay: () => ({}), getPlayerRawPlane: () => 0, getEffectiveNpcType: (id: number) => types.load(id),
        updateInteractHighlightHoverTarget() {}, performWorldEntryAction() {},
        sceneRaycaster: { raycast: () => [{ interactType: InteractType.NPC, interactId: typeId, npcServerId: 5, npcEcsId: 1, tileX, tileY, mapId }] },
        buildSimpleMenuEntries: (entries: any, options: any) => buildSimpleMenuEntries(host, entries, options),
    };
    const previous = { npcAttackOption: ClientState.npcAttackOption, localPlayerCombatLevel: ClientState.localPlayerCombatLevel,
        baseX: ClientState.baseX, baseY: ClientState.baseY };
    Object.assign(ClientState, { npcAttackOption, localPlayerCombatLevel, baseX: 2368, baseY: 3072 });
    try {
        checkInteractions(host);
        const entries = client.menuActiveSimpleEntries as any[];
        return entries;
    } finally {
        Object.assign(ClientState, previous);
    }
}

function menu(npcAttackOption: number, localPlayerCombatLevel: number) {
    const entries = worldMenu(npcAttackOption, localPlayerCombatLevel);
    return { leftClick: chooseDefaultMenuEntry(entries, {})?.option,
        lowered: entries.filter(entry => entry.deprioritized).map(entry => entry.option).sort() };
}

test("options the server switched off for one NPC leave its menu, and the left click", () => {
    const shown = (enabledOps?: number) => {
        const entries = worldMenu(2, 126, KNIGHT, 0, false, enabledOps);
        return { leftClick: chooseDefaultMenuEntry(entries, {})?.option,
            options: entries.filter(entry => entry.npcServerId === 5).map(entry => entry.option).sort() };
    };
    assert.deepEqual(shown(), { leftClick: "Attack", options: ["Attack", "Examine", "Pickpocket"] }, "nothing sent: all of them");
    assert.deepEqual(shown(0x1f), shown());
    assert.deepEqual(shown(0b11101), { leftClick: "Pickpocket", options: ["Examine", "Pickpocket"] }, "Attack off");
    assert.deepEqual(shown(0b00010), { leftClick: "Attack", options: ["Attack", "Examine"] }, "Pickpocket off");
    assert.deepEqual(shown(0), { leftClick: "Walk here", options: ["Examine"] }, "all off: Examine stays");
});

test("a varbit-hidden NPC contributes no options even when debug IDs are enabled", () => {
    const base = types.load(14054);
    assert.equal(base.transformVarbit, 16668);
    assert.deepEqual(base.transforms, [-1, 13694, -1]);
    for (const value of [0, 2]) for (const debug of [false, true]) {
        const entries = worldMenu(2, 50, 14054, value, debug);
        assert.equal(entries.some(entry => entry.npcServerId === 5), false,
            `hidden Servius form ${value} with debug=${debug}`);
    }
    const visible = worldMenu(2, 50, 14054, 1, true);
    assert.ok(visible.some(entry => entry.npcServerId === 5 && entry.option === "Examine"));
    assert.ok(visible.some(entry => String(entry.target ?? entry.targetName).includes("Servius")));
});

test("a higher-level NPC keeps Pickpocket as the left click under \"Depends on combat levels\"", () => {
    assert.deepEqual(menu(0, 3), { leftClick: "Pickpocket", lowered: ["Attack"] });
});

test("\"Always right-click\" lowers only Attack too", () => {
    assert.deepEqual(menu(1, 126), { leftClick: "Pickpocket", lowered: ["Attack"] });
});
