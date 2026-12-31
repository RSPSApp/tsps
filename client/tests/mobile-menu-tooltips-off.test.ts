import assert from "node:assert/strict";

import { ClientState } from "../game/ClientState";
import { ClickMode } from "../game/InputManager";
import { InteractType } from "../render/InteractType";
import { checkInteractions } from "../render/render/interact/check";
import { buildSimpleMenuEntries } from "../render/render/interact/menu";
import { MenuState } from "../ui/menu/MenuState";

// Mobile layout turns hover tooltips off. The world pass used to treat "no tooltip pick"
// as "close the menu", then return before the Choose Option bridge. The overlay stayed
// up with an empty menuState, so Tag invoked a missing row and stored nothing.

const { createCacheVm } = require("../scripts/cache/cs2-sweep");
const { vm } = createCacheVm();
const npcTypes = vm.context.npcTypeLoader;
const MAN = 385;
const CLICK_X = 300;
const CLICK_Y = 200;

function openMenuWithTooltipsOff() {
    const tileX = 3222, tileY = 3221, mapId = ((tileX >> 6) << 8) | (tileY >> 6);
    const localX = ((tileX & 63) << 7) + 64, localY = ((tileY & 63) << 7) + 64;
    const input: any = {
        clickMode3: ClickMode.NONE, saveClickX: -1, saveClickY: -1,
        get leftClickX() { return this.clickMode3 === ClickMode.LEFT ? this.saveClickX : -1; },
        get leftClickY() { return this.clickMode3 === ClickMode.LEFT ? this.saveClickY : -1; },
        mouseX: CLICK_X, mouseY: CLICK_Y,
        getInteractionMouseX() { return this.mouseX; }, getInteractionMouseY() { return this.mouseY; },
        dragX: -1, dragY: -1, pickX: CLICK_X, pickY: CLICK_Y,
        clearPick() { this.pickX = -1; this.pickY = -1; },
        getContextMenuAnchor: (x: number, y: number) => ({ x, y }),
    };
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, tooltips: false, isPointOverWidget: () => false,
        hasCloseOnOutsideClickModal: () => false,
        isChatboxClickThrough: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false },
        closeMenu() {
            this.menuOpen = false;
            this.menuPinnedEntries = undefined;
            this.menuActiveSimpleEntries = [];
            this.menuState.reset();
        },
        hoveredTile: { tileX, tileY, plane: 0 }, npcTypeLoader: npcTypes, varManager: vm.context.varManager,
        controlledPlayerServerId: 1, menuState: new MenuState(), settings: { leftClickOpensMenu: false },
        menuActiveSimpleEntries: [],
        npcEcs: { isActive: () => true, isLinked: () => true, getSize: () => 1, getMapId: () => mapId,
            getX: () => localX, getY: () => localY, getNpcTypeId: () => MAN, getServerId: () => 5,
            getLevel: () => 0, queryByTile: () => [1], getEnabledOps: () => undefined },
        playerEcs: { getAllActiveIndices: () => [], getServerIdForIndex: () => -1, getName: () => "",
            getLevel: () => 0, getCombatLevel: () => 3, getTeam: () => 0,
            getIndexForServerId: () => -1, getX: () => 0, getY: () => 0 },
    };
    const canvas: any = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => ({ tileX, tileY, plane: 0 }), isMouseInUIRegion: () => false,
        sampleHeightAtExactPlane: () => 0, worldToScreen: () => undefined,
        screenToRay: () => ({}), getPlayerRawPlane: () => 0, getEffectiveNpcType: (id: number) => npcTypes.load(id),
        updateInteractHighlightHoverTarget() {}, performWorldEntryAction() {},
        onInteractHighlightEntryInvoked() {},
        toGLClickXY: () => ({ sx: CLICK_X, sy: CLICK_Y }), spawnClickCross() {},
        clearInteractHighlightHoverTarget() {},
        sceneRaycaster: { raycast: () => [{ interactType: InteractType.NPC, interactId: MAN,
            npcServerId: 5, npcEcsId: 1, tileX, tileY, mapId }] },
        buildSimpleMenuEntries: (entries: any, options: any) => buildSimpleMenuEntries(host, entries, options),
    };
    checkInteractions(host);
    return { client, input, ui: canvas.__ui, host };
}

const previous = { baseX: ClientState.baseX, baseY: ClientState.baseY };
Object.assign(ClientState, { baseX: 3200, baseY: 3200 });
try {
    const { client, input, ui, host } = openMenuWithTooltipsOff();
    assert.equal(client.menuOpen, true, "a pick opens the menu even when tooltips are off");
    assert.ok(client.menuState.actions.length > 0, "opening the menu fills menuState");
    assert.equal(ui?.menu?.open, true, "the Choose Option overlay gets the open menu");

    input.clearPick();
    input.mouseX = CLICK_X + 1;
    // Mouse menus ignore the next 10 frames after opening. The live close happened later.
    host.stats.frameCount = 120;
    checkInteractions(host);
    assert.equal(client.menuOpen, true, "the next frame with tooltips off leaves the open menu alone");
    assert.ok(client.menuState.actions.length > 0, "menuState still has the rows the overlay will invoke");
    assert.equal(ui?.menu?.open, true, "the Choose Option overlay stays up");
    const talk = client.menuState.actions.indexOf("Talk-to");
    assert.ok(talk >= 0, "Talk-to is still a live menu row");
} finally {
    Object.assign(ClientState, previous);
}

console.log("mobile menu tooltips off: ok");
