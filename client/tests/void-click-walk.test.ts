import assert from "node:assert/strict";

import { ClientPacketId } from "../common/packets/ClientPacketId";
import { ClientState } from "../game/ClientState";
import { ClickMode } from "../game/InputManager";
import { ClientPacket, getPacketWriter } from "../network/packet";
import { state } from "../network/serverConnection/state";
import { checkInteractions } from "../render/render/interact/check";
import { buildSimpleMenuEntries } from "../render/render/interact/menu";
import { MenuState } from "../ui/menu/MenuState";

// Where the scene has no tile, such as the black void around the Varrock West Bank basement,
// "Walk here" has nowhere to walk, so nothing is sent (#778). A left click used to fall back to
// tile (0,0) and send INTERACT_STOP with it, and Walk here from the menu sent INTERACT_STOP
// alone, so a click on the void stopped the player's movement and combat.

const CLICK_X = 400;
const CLICK_Y = 300;
const TILE = { tileX: 3190, tileY: 9834, plane: 0 };
const NO_DESTINATION = -1;

type Tile = typeof TILE;

/** One interaction pass with a left or right click at CLICK_X/CLICK_Y over `tile` (none: the void). */
function clickScene(button: "left" | "right", tile: Tile | undefined) {
    const input: any = {
        clickMode3: button === "left" ? ClickMode.LEFT : ClickMode.NONE,
        saveClickX: CLICK_X, saveClickY: CLICK_Y,
        get leftClickX() { return this.clickMode3 === ClickMode.LEFT ? this.saveClickX : -1; },
        get leftClickY() { return this.clickMode3 === ClickMode.LEFT ? this.saveClickY : -1; },
        getInteractionMouseX: () => CLICK_X, getInteractionMouseY: () => CLICK_Y,
        dragX: -1, dragY: -1,
        pickX: button === "right" ? CLICK_X : -1, pickY: button === "right" ? CLICK_Y : -1,
        getContextMenuAnchor: (x: number, y: number) => ({ x, y }),
        clearPick() { this.pickX = -1; this.pickY = -1; },
    };
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, menuPinnedEntriesVersion: 0, tooltips: true,
        isPointOverWidget: () => false, hasCloseOnOutsideClickModal: () => false, isChatboxClickThrough: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false },
        closeMenu() { this.menuOpen = false; },
        hoveredTile: tile, controlledPlayerServerId: 1, menuState: new MenuState(),
        settings: { leftClickOpensMenu: false }, menuActiveSimpleEntries: [],
        npcEcs: { isActive: () => false, isLinked: () => false, queryByTile: () => [] },
        playerEcs: { getAllActiveIndices: () => [], getServerIdForIndex: () => -1, getName: () => "",
            getLevel: () => 0, getCombatLevel: () => 3, getTeam: () => 0,
            getIndexForServerId: () => -1, getX: () => 0, getY: () => 0 },
    };
    const canvas: any = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 900, height: 600, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => tile, isMouseInUIRegion: () => false,
        sampleHeightAtExactPlane: () => 0, worldToScreen: () => undefined,
        screenToRay: () => ({}), getPlayerRawPlane: () => 0, sceneRaycaster: { raycast: () => [] },
        updateInteractHighlightHoverTarget() {}, clearInteractHighlightHoverTarget() {},
        clearInteractHighlightActiveTarget() {}, performWorldEntryAction() {}, onInteractHighlightEntryInvoked() {},
        toGLClickXY: () => ({ sx: CLICK_X, sy: CLICK_Y }), spawnClickCross() {},
        buildSimpleMenuEntries: (entries: any, options: any) => buildSimpleMenuEntries(host, entries, options),
    };
    checkInteractions(host);
    return { client, menu: canvas.__ui?.menu };
}

/** Choose "Walk here" in the open menu as the Choose Option overlay does: through its own onClick. */
function chooseWalkHere(menu: any): void {
    assert.equal(menu?.open, true, "the right click opens the menu");
    const options = menu.entries.map((entry: any) => entry.option);
    assert.deepEqual(options, ["Walk here", "Cancel"], "an empty tile or the void offers Walk here and Cancel");
    menu.entries[0].onClick(CLICK_X, CLICK_Y, { source: "menu", closeMenu() {} });
}

// Every packet goes out through one recording socket: game packets through the writer's batch,
// client messages such as INTERACT_STOP through the connection's own send.
const sent: Uint8Array[] = [];
const socket: any = { readyState: WebSocket.OPEN, send: (bytes: Uint8Array) => sent.push(Uint8Array.from(bytes)) };
const writer = getPacketWriter();

/** Runs `act` and returns the opcode each send began with, after flushing queued game packets. */
function opcodesSentBy(act: () => void): number[] {
    sent.length = 0;
    ClientState.destinationWorldX = NO_DESTINATION;
    ClientState.destinationWorldY = NO_DESTINATION;
    act();
    writer.flush();
    return sent.map((bytes) => bytes[0]);
}

const previous = {
    baseX: ClientState.baseX, baseY: ClientState.baseY,
    destinationWorldX: ClientState.destinationWorldX, destinationWorldY: ClientState.destinationWorldY,
};
const previousSocket = state.socket;
Object.assign(ClientState, { baseX: 3152, baseY: 9792 });
state.socket = socket;
writer.setSocket(socket);
try {
    const walk = [ClientPacketId.INTERACT_STOP, ClientPacket.MOVE_GAMECLICK];

    // A tile under the click: the walk and its INTERACT_STOP, so the recorder sees both kinds.
    assert.deepEqual(opcodesSentBy(() => clickScene("left", TILE)), walk, "a left click on a tile walks there");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [TILE.tileX, TILE.tileY]);
    assert.deepEqual(opcodesSentBy(() => chooseWalkHere(clickScene("right", TILE).menu)), walk,
        "Walk here from the menu walks to the tile");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [TILE.tileX, TILE.tileY]);

    // No tile under the click: nothing at all.
    assert.deepEqual(opcodesSentBy(() => clickScene("left", undefined)), [],
        "a left click on the void sends no walk and no INTERACT_STOP");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [NO_DESTINATION, NO_DESTINATION],
        "and sets no destination flag");
    assert.deepEqual(opcodesSentBy(() => chooseWalkHere(clickScene("right", undefined).menu)), [],
        "Walk here on the void from the menu sends no walk and no INTERACT_STOP");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [NO_DESTINATION, NO_DESTINATION]);
} finally {
    writer.clearBuffer();
    writer.setSocket(null);
    state.socket = previousSocket;
    Object.assign(ClientState, previous);
}

console.log("void click walk: ok");
