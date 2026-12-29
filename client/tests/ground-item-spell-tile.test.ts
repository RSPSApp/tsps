import assert from "node:assert/strict";
import { test } from "node:test";

import { MenuTargetType } from "../rs/MenuEntry";
import { ClientState } from "../game/ClientState";
import { InteractType } from "../render/InteractType";
import { checkInteractions } from "../render/render/interact/check";
import { performWorldEntryAction } from "../render/render/interact/menu";
import { MenuState } from "../ui/menu/MenuState";

// A ground item can be drawn over a neighbouring tile (it has height), so the tile under the mouse is
// not always the item's. A spell cast on it has to name the tile the item is on.
const ITEM = { tileX: 2836, tileY: 10226, plane: 0 };
const UNDER_MOUSE = { tileX: 2836, tileY: 10227, plane: 0 };

test("a spell cast on a ground item names the item's tile, not the tile under the mouse", () => {
    const mapId = ((ITEM.tileX >> 6) << 8) | (ITEM.tileY >> 6);
    const input = { getInteractionMouseX: () => 100, getInteractionMouseY: () => 100,
        dragX: -1, dragY: -1, pickX: -1, pickY: -1, leftClickX: -1, leftClickY: -1 };
    let cast: any;
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, tooltips: true, isPointOverWidget: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false, groundItemMenuName: (_stack: any, name: string) => name }, closeMenu() {},
        hoveredTile: UNDER_MOUSE, menuTile: UNDER_MOUSE, varManager: { getVarbit: () => 0 },
        controlledPlayerServerId: 1, menuState: new MenuState(), settings: {}, menuActiveSimpleEntries: [],
        groundItems: { getPileAt: () => [{ itemId: 5063 }] }, objTypeLoader: { load: () => ({ name: "Right boot" }) },
        npcEcs: { queryByTile: () => [] }, playerEcs: { getAllActiveIndices: () => [], getIndexForServerId: () => 0 },
        castSpellFromMenu: (_entry: any, context: any) => { cast = context; },
    };
    const canvas = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => UNDER_MOUSE, isMouseInUIRegion: () => false,
        screenToRay: () => ({}), getPlayerRawPlane: () => 0, getEffectiveNpcType: () => undefined,
        updateInteractHighlightHoverTarget() {}, performWorldEntryAction() {},
        onInteractHighlightEntryInvoked() {}, resolveLocInteractionTile: () => undefined, isLocalPlayerAdjacentToLoc: () => false,
        sceneRaycaster: { raycast: () => [{ interactType: InteractType.OBJ, interactId: 5063, tileX: ITEM.tileX, tileY: ITEM.tileY, mapId }] },
    };
    let built: any[] = [];
    host.buildSimpleMenuEntries = (entries: any[]) => (built = entries);

    const previous = { isSpellSelected: ClientState.isSpellSelected, selectedSpellActionName: ClientState.selectedSpellActionName,
        selectedSpellName: ClientState.selectedSpellName, selectedSpellTargetMask: (ClientState as any).selectedSpellTargetMask,
        baseX: ClientState.baseX, baseY: ClientState.baseY };
    Object.assign(ClientState, { isSpellSelected: true, selectedSpellActionName: "Cast", selectedSpellName: "Telekinetic Grab",
        selectedSpellTargetMask: 1, baseX: 2816, baseY: 10176 });
    try {
        checkInteractions(host);
        const entry = built.find((e) => e.targetType === MenuTargetType.OBJ && e.option === "Cast");
        assert.ok(entry, `no Cast entry in ${built.map((e) => e.option).join()}`);
        performWorldEntryAction(host, entry, undefined, undefined, UNDER_MOUSE, {} as any);
        assert.ok(cast, "the cast was sent");
        assert.deepEqual(cast.tile, ITEM);
    } finally {
        Object.assign(ClientState, previous);
    }
});
