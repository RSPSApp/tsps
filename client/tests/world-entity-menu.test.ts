import assert from "node:assert/strict";
import { test } from "node:test";

import { ClientState } from "../game/ClientState";
import { EntityInteractionMode, TileInteractionMode, interactionModes } from "../game/InteractionModes";
import { WorldEntity } from "../game/worldview/WorldEntity";
import { worldEntityPicking } from "../game/worldview/WorldEntityPermissions";
import { InteractType } from "../render/InteractType";
import { checkInteractions } from "../render/render/interact/check";
import { buildSimpleMenuEntries } from "../render/render/interact/menu";
import { MenuState } from "../ui/menu/MenuState";

// OSRS (Client.isMenuActionPermittedForWorldEntity): what stands on a boat you are not on goes by the
// boat's config, and the server's entity mode for that world comes on top. A boat's own options are
// those its action mask leaves on, with Examine under them. Menus below are top first.
const { createCacheVm } = require("../scripts/cache/cs2-sweep");
const { vm } = createCacheVm();
const BOAT = 3000, DECK_MAP = 4242, LAND_MAP = 9000, LOC = 1, ENEMY = 13;
const HULL = 1, SHIP = 6;
const types: Record<number, any> = {
    [HULL]: { id: HULL, name: "null", actions: [null, null, null, null, null], isInteractable: false, picking: 2, interaction: 1 },
    [SHIP]: { id: SHIP, name: "Charter ship", actions: [null, null, null, null, null], isInteractable: true, picking: 2, interaction: 2 },
    [ENEMY]: { id: ENEMY, name: "Bark", actions: [null, "Attack", null, null, null], isInteractable: true, picking: 2, interaction: 2 },
};

function menu(options: { config?: number; aboard?: number; drawMode?: number; actionMask?: number; map?: number; spell?: boolean; hull?: boolean } = {}): string[] {
    const tileX = 2427, tileY = 3078;
    const entity = new WorldEntity(BOAT);
    entity.configId = options.config ?? HULL;
    entity.drawMode = options.drawMode ?? 1;
    entity.actionMask = options.actionMask ?? 31;
    const input = { getInteractionMouseX: () => 100, getInteractionMouseY: () => 100,
        dragX: -1, dragY: -1, pickX: -1, pickY: -1, leftClickX: -1, leftClickY: -1 };
    const loc = { name: "Helm", actions: ["Navigate", undefined, undefined, undefined, undefined] };
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, tooltips: true, isPointOverWidget: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false }, closeMenu() {},
        hoveredTile: { tileX, tileY, plane: 0 }, npcTypeLoader: vm.context.npcTypeLoader, varManager: vm.context.varManager,
        locTypeLoader: { load: () => loc }, controlledPlayerServerId: 1, menuState: new MenuState(), settings: {}, menuActiveSimpleEntries: [],
        worldEntityTypeLoader: { load: (id: number) => types[id] },
        worldViewManager: { getWorldEntity: (id: number) => (id === BOAT ? entity : undefined) },
        npcEcs: { queryByTile: () => [] },
        playerEcs: { getAllActiveIndices: () => [], getIndexForServerId: () => 0, getX: () => 0, getY: () => 0, getWorldViewId: () => -1 },
    };
    const canvas = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => ({ tileX, tileY, plane: 0 }), isMouseInUIRegion: () => false,
        screenToRay: () => ({}), getPlayerRawPlane: () => 0, getEffectiveNpcType: () => undefined,
        getControlledPlayerWorldViewId: () => options.aboard ?? -1,
        getWorldEntityIndexForMapId: (map: number) => (map === DECK_MAP ? BOAT : undefined),
        updateInteractHighlightHoverTarget() {}, performWorldEntryAction() {},
        sceneRaycaster: { raycast: () => {
            const hit = { interactType: InteractType.LOC, interactId: LOC, tileX, tileY, mapId: options.map ?? DECK_MAP };
            return options.hull ? [{ ...hit, interactId: 2, hull: true }, hit, { ...hit, interactId: 3, hull: true }] : [hit];
        } },
        buildSimpleMenuEntries: (entries: any, rest: any) => buildSimpleMenuEntries(host, entries, rest),
    };
    const previous = ClientState.isSpellSelected;
    ClientState.isSpellSelected = !!options.spell;
    try {
        checkInteractions(host);
    } finally {
        ClientState.isSpellSelected = previous;
    }
    return client.menuActiveSimpleEntries.map((entry: any) => `${entry.option} ${String(entry.target ?? "").replace(/<[^>]*>/g, "")}`.trim())
        .filter((row: string) => !/^(Walk here|Cancel)/.test(row));
}

test("a player's boat you are not on only lets you examine what is on it", () => {
    assert.deepEqual(menu(), ["Examine Helm"]);
    assert.deepEqual(menu({ drawMode: 2 }), ["Examine Helm"], "your own at its mooring too");
    assert.deepEqual(menu({ aboard: BOAT }), ["Navigate Helm", "Examine Helm"]);
    assert.deepEqual(menu({ map: LAND_MAP }), ["Navigate Helm", "Examine Helm"], "things ashore are not affected");
});

test("a boat's own options come from its bare hull and follow its action mask", () => {
    const enemy = { config: ENEMY, drawMode: 0, hull: true };
    assert.deepEqual(menu(enemy), ["Navigate Helm", "Attack Bark", "Examine Helm", "Examine Bark"]);
    assert.deepEqual(menu({ ...enemy, actionMask: 31 & ~2 }), ["Navigate Helm", "Examine Helm", "Examine Bark"]);
    assert.deepEqual(menu({ ...enemy, spell: true }), [], "a spell in hand leaves them out");
    assert.deepEqual(menu({ ...enemy, config: SHIP }), ["Navigate Helm", "Examine Helm", "Examine Charter ship"], "no option of its own");
    assert.deepEqual(menu({ ...enemy, hull: false }), ["Navigate Helm", "Examine Helm"], "what is on it has only its own");
});

test("only a boat with a menu, that you are not on, is clicked by its hull", () => {
    const client: any = { worldEntityTypeLoader: { load: (id: number) => types[id] } };
    const at = (configId: number, aboard = -1) => worldEntityPicking(client, { worldViewId: BOAT, configId }, aboard);
    assert.equal(at(ENEMY), 2);
    assert.equal(at(ENEMY, BOAT), 1);
    assert.equal(at(HULL), 1);
});

test("the server's entity mode limits a world", () => {
    const withMode = (world: number, entity: EntityInteractionMode, options: Parameters<typeof menu>[0]) => {
        interactionModes.set(world, TileInteractionMode.Walk, entity);
        try {
            return menu(options);
        } finally {
            interactionModes.clear();
        }
    };
    assert.deepEqual(withMode(-1, EntityInteractionMode.Disabled, { map: LAND_MAP }), []);
    assert.deepEqual(withMode(-1, EntityInteractionMode.ExamineOnly, { map: LAND_MAP }), ["Examine Helm"]);
    assert.deepEqual(withMode(BOAT, EntityInteractionMode.ExamineOnly, { aboard: BOAT }), ["Examine Helm"]);
    assert.deepEqual(withMode(BOAT, EntityInteractionMode.Default, { config: SHIP, drawMode: 1 }).includes("Navigate Helm"), false,
        "the default mode leaves out another player's boat");
    assert.deepEqual(withMode(BOAT, EntityInteractionMode.Default, { aboard: BOAT }), ["Navigate Helm", "Examine Helm"]);
});
