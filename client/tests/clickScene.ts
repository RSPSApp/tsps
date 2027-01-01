import { ClickMode } from "../game/InputManager";
import { checkInteractions } from "../render/render/interact/check";
import { buildSimpleMenuEntries } from "../render/render/interact/menu";
import { MenuState } from "../ui/menu/MenuState";

export const CLICK_X = 400;
export const CLICK_Y = 300;
export type Tile = { tileX: number; tileY: number; plane: number };

/** One interaction pass with a left or right click at CLICK_X/CLICK_Y over `tile` (none: the void). `more` adds to the client. */
export function clickScene(button: "left" | "right", tile: Tile | undefined, more: object = {}) {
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
        ...more,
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
