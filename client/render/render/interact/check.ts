import { menuCooldownBlocksPass } from "./menuCooldown";
import { wrapExamineWithClickCross } from "./checkExamineCross";
import { showTapLabelFor } from "./tapHighlight";
import { isGroundItemOperationEnabled } from "../../../game/data/ground/GroundItemStore";
import { buildPlayerActionEntries } from "./playerMenu";
import Denque from "denque";
import { mat4, vec2, vec3, vec4 } from "gl-matrix";
import { button, folder } from "leva";
import { Schema } from "leva/dist/declarations/src/types";
import {
    DrawCall,
    Framebuffer,
    App as PicoApp,
    PicoGL,
    Program,
    Renderbuffer,
    Texture,
    Timer,
    UniformBuffer,
    VertexArray,
    VertexBuffer,
} from "picogl";

import {
    getClientCycle,
    getCurrentTick,
    getServerTickPhaseNow,
    isServerConnected,
    sendEmote,
    sendInteractFollow,
    sendInteractStop,
    subscribeTick,
} from "../../../network/ServerConnection";
import { sendLogin } from "../../../network/ServerConnection";
import { sendPlayerOption, sendWorldEntityOption, sendLocInteract } from "../../../network/serverConnection/outgoing/interact";
import { flushPackets } from "../../../network/packet";
import { createTextureArray } from "../../../picogl/PicoTexture";
import { RS_TO_RADIANS } from "../../../rs/MathConstants";
import { baseNpcTypeId } from "../../../custom/npcs/NpcModelOverrideRegistry";
import { CollisionFlag } from "../../../common/CollisionFlag";
import { VARBIT_IN_WILDERNESS, VARBIT_TRADE_OPTION_DISABLED } from "../../../common/vars";
import {
    getMapWarpActions,
    getWorldLocChanges,
    getWorldLocSpawns,
    getWorldTerrainOverrides,
} from "../../../common/gamemode/GamemodeContentStore";
import { OsrsMenuEntry } from "../../../rs/MenuEntry";
import { MenuTargetType } from "../../../rs/MenuEntry";
import type { OverlayFloorType } from "../../../rs/config/floortype/OverlayFloorType";
import { LocModelLoader } from "../../../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../../../rs/config/loctype/LocModelType";
import { NpcModelLoader } from "../../../rs/config/npctype/NpcModelLoader";
import { NpcDrawPriority, NpcType } from "../../../rs/config/npctype/NpcType";
import { PlayerAppearance } from "../../../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../../../rs/config/player/PlayerModelLoader";
import { decodeInteractionIndex } from "../../../rs/interaction/InteractionIndex";
import { npcExamineVisibleWhileHidden, npcOpsVisibility } from "../../../game/NpcOpsVisibility";
import { groundObjExamineVisibleWhileHidden, groundObjOpsVisibility } from "../../../game/GroundObjOpsVisibility";
import { getMapIndexFromTile, getMapPlaneId, getMapSquareId } from "../../../rs/map/MapFileIndex";
import { Model } from "../../../rs/model/Model";
import { ModelData } from "../../../rs/model/ModelData";
import { Scene } from "../../../rs/scene/Scene";
import { getUiScale } from "../../../ui/UiScale";
import { GroundItemOverlay } from "../../../ui/devoverlay/GroundItemOverlay";
import { HealthBarOverlay } from "../../../ui/devoverlay/HealthBarOverlay";
import { HitsplatOverlay } from "../../../ui/devoverlay/HitsplatOverlay";
import {
    InteractHighlightDrawTarget,
    InteractHighlightOverlay,
} from "../../../ui/devoverlay/InteractHighlightOverlay";
import { LoadingMessageOverlay } from "../../../ui/devoverlay/LoadingMessageOverlay";
import { LoginOverlay } from "../../../ui/devoverlay/LoginOverlay";
import { OverheadPrayerOverlay } from "../../../ui/devoverlay/OverheadPrayerOverlay";
import { OverheadTextOverlay } from "../../../ui/devoverlay/OverheadTextOverlay";
import {
    HealthBarEntry,
    HitsplatEntry,
    OverheadPrayerEntry,
    OverheadTextEntry,
    type OverlayUpdateArgs,
    RenderPhase,
} from "../../../ui/devoverlay/Overlay";
import { OverlayManager } from "../../../ui/devoverlay/OverlayManager";
import type { TileMarkerOverlay } from "../../../ui/devoverlay/TileMarkerOverlay";
import { TileTextOverlay } from "../../../ui/devoverlay/TileTextOverlay";
import { WidgetsOverlay } from "../../../ui/devoverlay/WidgetsOverlay";
import { MenuAction as RuneLiteMenuAction } from "@runelite/api/MenuAction";
import { MENU_ACTION_DEPRIORITIZE_OFFSET, MenuAction, menuAction } from "../../../ui/menu/MenuAction";
import { worldEntriesToSimple } from "../../../ui/menu/MenuBridge";
import type { MenuClickContext, SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import { chooseDefaultMenuEntry, gameOptionOf, shouldLeftClickOpenMenu } from "../../../ui/menu/MenuEngine";
import { MenuOpcode } from "../../../ui/menu/MenuState";
import { clickMenuEntry } from "../../../ui/menu/menuEvents";
import { Model2DRenderer } from "../../../ui/model/Model2DRenderer";
import {
    canTargetGroundItem,
    canTargetNpc,
    canTargetObject,
    canTargetPlayer,
} from "../../../widgets/WidgetFlags";
import { WidgetLoader } from "../../../widgets/WidgetLoader";
import { WidgetManager } from "../../../widgets/WidgetManager";
import { layoutWidgets } from "../../../widgets/layout/WidgetLayout";
import { collectWidgetsAtPoint } from "../../../widgets/menu/utils";
import {
    getCanvasCssSize,
    hasCoarsePointer,
    isIos,
    isMobileMode,
    isWebGL2Supported,
} from "../../../common/utils/DeviceUtil";
import { clamp } from "../../../common/utils/MathUtil";
import { ClientState } from "../../../game/ClientState";
import { GameRenderer } from "../../../game/GameRenderer";
import type { HitsplatEventPayload } from "../../../game/GameRenderer";
import { OsrsRendererType, WEBGL } from "../../../game/GameRenderers";
import { ClickMode, getMousePos } from "../../../game/InputManager";
import { OsrsClient } from "../../../game/OsrsClient";
import { ActorAnimationClip } from "../../../game/actor/ActorAnimation";
import {
    ActorHealthBarsState,
    ActorHitsplatState,
    HealthBarBarState,
    HealthBarDefinitionState,
    HealthBarUpdateState,
    MAX_HITSPLAT_SLOTS,
    createActorHealthBarsState,
    createActorHitsplatState,
} from "../../../game/actor/ActorOverlayState";
import type { ClientGroundItemStack, GroundItemOverlayEntry } from "../../../game/data/ground/GroundItemStore";
import { NpcEcs } from "../../../game/ecs/NpcEcs";
import type { PlayerAnimKey } from "../../../game/ecs/PlayerEcs";
import { GameState, LoginIndex } from "../../../game/login";
import { Ray, rayIntersectsBox } from "../../../game/math/Raycast";
import {
    buildLocSubEntries,
    getNpcMenuActions,
    isMouseInUIRegion as checkMouseInUIRegion,
} from "../../../game/menu/WorldMenuBuilder";
import { isMenuEntryPermittedInWorld, worldEntityPicking } from "../../../game/worldview/WorldEntityPermissions";
import { WorldEntityPicking } from "../../../rs/config/worldentitytype/WorldEntityType";
import { appendNpcClientOps, appendTileClientOps } from "../../../game/menu/ClientOwnedOps";
import { filterMinimenuEntries, MINIMENU_BLOCK_WALK } from "../../../ui/menu/minimenuFilters";
import {
    advanceAnimation,
    computeMovementOrientation,
    computeMovementStep,
    interpolateRotation,
    parseInteractionTarget,
} from "../../../game/movement/NpcClientTick";
import type { TileMarkersPluginConfig } from "../../../game/plugins/tilemarkers/types";
import { computeRoofPlaneLimit } from "../../../game/roof/RoofVisibility";
import { sampleBridgeHeightForWorldTile } from "../../../game/scene/BridgeHeightSampler";
import {
    BridgePlaneStrategy,
    resolveBridgePromotedPlane,
    resolveCollisionSamplePlaneForLocal,
    resolveCollisionSamplePlaneForWorldTile,
    resolveGroundItemStackPlane,
    resolveHeightSamplePlaneForLocal,
    resolveInteractionPlaneForLocal,
    resolveInteractionPlaneForWorldTile,
} from "../../../game/scene/PlaneResolver";
import { SceneRaycastHit, SceneRaycaster } from "../../../game/scene/SceneRaycaster";
import {
    TILE_FLAG_BRIDGE,
    getTileRenderFlagAt as lookupTileRenderFlagAt,
} from "../../../game/scene/TileRenderFlags";
import { LoadingRequirement } from "../../../game/state/LoadingTracker";
import type { PlayerSpotAnimationEvent } from "../../../game/sync/PlayerSyncTypes";
import { RAD_TO_RS_UNITS, computeFacingRotation } from "../../../game/utils/rotation";
import { AnimationFrames } from "../../AnimationFrames";
import { ChatheadFactory } from "../../ChatheadFactory";
import { type DrawBackend, createDrawBackend } from "../../DrawBackend";
import { DrawRange, NULL_DRAW_RANGE, newDrawRange } from "../../DrawRange";
import { InteractType } from "../../InteractType";
import { profiler } from "../../PerformanceProfiler";
import { PlayerChatheadFactory } from "../../PlayerChatheadFactory";
import { resolveFogRange } from "../../RenderDistancePolicy";
import { WebGLMapSquare } from "../../WebGLMapSquare";
import { WorldEntityAnimator } from "../../WorldEntityAnimator";
import { SceneBuffer } from "../../buffer/SceneBuffer";
import { getModelFaces, isModelFaceTransparent } from "../../buffer/SceneBuffer";
import { GfxManager } from "../../gfx/GfxManager";
import { GfxRenderer } from "../../gfx/GfxRenderer";
import { buildGroundItemGeometry } from "../../ground/GroundItemMeshBuilder";
import { type MinimapIcon, SdMapData } from "../../loader/SdMapData";
import { SdMapDataLoader } from "../../loader/SdMapDataLoader";
import { SdMapLoaderInput } from "../../loader/SdMapLoaderInput";
import { isDoorLocType } from "../../loc/SceneLocs";
import {
    DynamicNpcAnimLoader,
    DynamicNpcFrameGeometry,
    DynamicNpcSequenceMeta,
} from "../../npc/DynamicNpcAnimLoader";
import { PlayerRenderer } from "../../player/PlayerRenderer";
import { ProjectileManager } from "../../projectiles/ProjectileManager";
import { ProjectileRenderer } from "../../projectiles/ProjectileRenderer";
import {
    FRAME_FXAA_PROGRAM,
    FRAME_PROGRAM,
    createMainProgram,
    createNpcProgram,
    createPlayerProgram,
    createProjectileProgram,
} from "../../shaders/Shaders";
import { KNOWN_WATER_TEXTURE_IDS } from "../../water/WaterTextureIds";
import type { WebGLOsrsRendererHost } from "../hostInterface";
import { RENDER_CONSTANTS, formatPlayerCombatLabel } from "../constants";
import { chatLineMenuEntriesAt } from "../../../game/widgets/interaction/chatLineMenu";
import { heldPressAt, type WorldPressMenu } from "../../../game/input/TouchPressMenu";

/** OSRS adds no further player or NPC once the menu holds this many entries. */
const MAX_ACTOR_MENU_ENTRIES = 400;

/**
 * RuneLite's checkClickbox leaves out locs and ground items more than this many tiles from the
 * player on either axis, however far the world is drawn. NPCs and players have no such limit.
 */
export const SCENERY_PICK_RANGE = 50;

/** What the last world interaction pass saw, per renderer host. */
type InteractionPassInputs = {
    mouseX: number;
    mouseY: number;
    clientCycle: number;
    menuOpen: boolean;
    camera: Float32Array;
    /** performance.now() of the last pass that ran. */
    time: number;
};
const lastPassInputs = new WeakMap<object, InteractionPassInputs>();

/**
 * A moving camera alone (following a running player, the orbit) re-runs the pass at most this
 * often, a client cycle, rather than at the display's frame rate. A change the pass has not seen
 * yet is kept, so the hover catches up within this time once the camera stops.
 */
export const CAMERA_ONLY_PASS_INTERVAL_MS = 20;

/**
 * True when nothing the world menu depends on changed since the last pass: the pointer, the
 * camera, the client cycle (the world itself only changes on cycles) and the menu. Without this
 * the scene is raycast at the display's frame rate under a still pointer. A camera change alone
 * counts once CAMERA_ONLY_PASS_INTERVAL_MS has passed since the last pass.
 */
export function isInteractionPassUnchanged(
    host: WebGLOsrsRendererHost,
    mouseX: number,
    mouseY: number,
    clicked: boolean,
    now: number = performance.now(),
): boolean {
    const camera = host.osrsClient.camera;
    const clientCycle = getClientCycle() | 0;
    const menuOpen = !!host.osrsClient.menuOpen;
    let last = lastPassInputs.get(host);
    let unchanged =
        !clicked &&
        !!last &&
        last.mouseX === mouseX &&
        last.mouseY === mouseY &&
        last.clientCycle === clientCycle &&
        last.menuOpen === menuOpen;
    if (!last) {
        last = { mouseX, mouseY, clientCycle, menuOpen, camera: new Float32Array(18), time: -Infinity };
        lastPassInputs.set(host, last);
    }
    const cam = last.camera;
    let cameraChanged = cam[16] !== camera.projectionMatrix[0] || cam[17] !== camera.projectionMatrix[5];
    for (let i = 0; i < 16 && !cameraChanged; i++) cameraChanged = cam[i] !== camera.viewMatrix[i];
    if (unchanged && cameraChanged && now - last.time < CAMERA_ONLY_PASS_INTERVAL_MS) return true;
    if (cameraChanged) {
        for (let i = 0; i < 16; i++) cam[i] = camera.viewMatrix[i];
        cam[16] = camera.projectionMatrix[0];
        cam[17] = camera.projectionMatrix[5];
        unchanged = false;
    }
    last.mouseX = mouseX;
    last.mouseY = mouseY;
    last.clientCycle = clientCycle;
    last.menuOpen = menuOpen;
    if (!unchanged) last.time = now;
    return unchanged;
}

/**
 * Adds the world's menu entries for a canvas point to `menuEntries`, unless a pinned menu is open
 * or an interface is there. `pressed`: for a finger that just landed, whose menu may open later.
 */
function buildWorldMenuEntries(
    host: WebGLOsrsRendererHost,
    anchorX: number,
    anchorY: number,
    menuEntries: OsrsMenuEntry[],
    usingPinnedMenu: boolean,
    pressed: boolean = false,
): { overUi: boolean; tile: WorldPressMenu["tile"]; raycastHitCount: number } {

        const hasActiveSpell = ClientState.isSpellSelected;
        // PERF: Reuse cached spell object instead of creating new one each frame
        let activeSpell = host.cachedActiveSpell;
        if (hasActiveSpell) {
            if (!activeSpell) {
                activeSpell = {
                    spellId: 0,
                    spellName: "",
                    actionName: "",
                    spellLevel: 0,
                    runes: null,
                    targetMask: 0,
                };
                host.cachedActiveSpell = activeSpell;
            }
            activeSpell.spellId = ClientState.selectedSpellId;
            activeSpell.spellName = ClientState.selectedSpellName;
            activeSpell.actionName = ClientState.selectedSpellActionName;
            activeSpell.spellLevel = ClientState.selectedSpellLevel;
            activeSpell.runes = ClientState.selectedSpellRunes;
            activeSpell.targetMask = ClientState.selectedSpellTargetMask;
        } else {
            activeSpell = null;
        }
        // world "Use" targeting is driven by ClientState.isItemSelected (not inventory UI selection).
        const hasSelectedItem =
            ClientState.isItemSelected === 1 && (ClientState.selectedItemId | 0) > 0;
        const selectedItemName = String(ClientState.selectedSpellName || "");
        const anchorInSceneViewport = host.osrsClient.camera.containsScreenPoint(anchorX, anchorY);

        // Only build world menu entries (NPCs, objects, Walk here) when mouse is NOT
        // over an interactive widget. In resizable mode, viewport covers the whole screen but
        // widgets (inventory, chat, etc.) are layered on top and should capture clicks.
        // Check if mouse is in a UI region (chatbox, minimap, sidebar)
        // The client uses dynamic region checks based on frame dimensions
        // PERF: Inline check instead of IIFE to avoid per-frame function allocation
        const mouseInUIRegion = host.isMouseInUIRegion(anchorX, anchorY);
        // Also treat any visible widget/modal capture under the pointer as UI.
        // This prevents world hover/menu fallbacks ("Walk here") from leaking through modal overlays.
        const mouseOverWidget =
            anchorX !== -1 && anchorY !== -1
                ? host.osrsClient.isPointOverWidget(anchorX, anchorY)
                : false;

        // Build world menu entries only if:
        // 1. Not using a pinned menu
        // 2. Mouse is not in a static UI region (chatbox, minimap, sidebar)
        // 3. Mouse is not over any blocking widget/modal capture
        if (!usingPinnedMenu && !mouseInUIRegion && !mouseOverWidget) {
            // base menu always starts with Cancel.
            menuEntries.push({
                option: "Cancel",
                targetId: -1,
                targetType: MenuTargetType.NONE,
                targetName: "",
                targetLevel: -1,
            });
        }

        let raycastHitCount = 0;
        let tile: WorldPressMenu["tile"];
        // RuneLite's getSelectedSceneTile: the scene tile under the mouse (kept while a menu is open).
        if (!usingPinnedMenu) host.osrsClient.selectedSceneTile = undefined;
        if (!usingPinnedMenu && !mouseInUIRegion && !mouseOverWidget && anchorInSceneViewport) {
            // PERF: Reuse cached arrays/sets instead of allocating new ones each frame
            const locIds = host.cachedLocIds;
            locIds.clear();
            const worldEntityIds = ((host as any).cachedWorldEntityIds ??= new Set<number>());
            worldEntityIds.clear();
            const objIds = host.cachedObjIds;
            objIds.clear();
            const npcIds = host.cachedNpcIds;
            npcIds.clear();
            const playerIds = host.cachedPlayerIds;
            playerIds.clear();
            // OSRS draws one actor per tile centre, so a stack is in the menu once: the drawn actor
            // lists its tile-mates, which are never hit on their own. Owners are player ECS
            // indices, and NPCs as -1 - server id.
            const stackedTileOwners = ((host as any).cachedStackedTileOwners ??= new Map<number, number>());
            stackedTileOwners.clear();
            const claimStackedTile = (worldSubX: number, worldSubY: number, owner: number): boolean => {
                const key = ((worldSubX >> 7) << 15) | (worldSubY >> 7);
                const current = stackedTileOwners.get(key);
                if (current === undefined) stackedTileOwners.set(key, owner);
                return current === undefined || current === owner;
            };
            const hoveredTile = host.osrsClient.hoveredTile;

            // add Walk here only when no item/spell is selected.
            const baseX = (ClientState.baseX | 0) as number;
            const baseY = (ClientState.baseY | 0) as number;
            const anchorTile = host.computeTileAt(anchorX, anchorY);
            tile = anchorTile ?? undefined;
            host.osrsClient.selectedSceneTile = tile;
            let walkHereEntry: OsrsMenuEntry | undefined = undefined;
            if (ClientState.isItemSelected === 0 && !ClientState.isSpellSelected) {
                const walkTile = anchorTile ?? host.osrsClient.menuTile ?? hoveredTile;
                const tileX = (walkTile?.tileX ?? 0) | 0;
                const tileY = (walkTile?.tileY ?? 0) | 0;
                const localX = (tileX - baseX) | 0;
                const localY = (tileY - baseY) | 0;
                // At a helm the sea is in heading mode: the tile's option is "Set heading", and it's
                // the left-click above any loc under the cursor (the sail cloth included), as live.
                const heading = tileX > 0 && tileY > 0 && host.osrsClient.isHeadingTile?.(tileX, tileY) === true;
                walkHereEntry = {
                    option: heading ? "Set heading" : "Walk here",
                    ...(heading && { swapPinned: true }),
                    targetId: -1,
                    targetType: MenuTargetType.NONE,
                    targetName: "",
                    targetLevel: -1,
                    mapX: localX,
                    mapY: localY,
                    tile: walkTile ? { tileX, tileY, plane: (walkTile as any)?.plane } : undefined,
                    onClick: (_entry, evt?: MouseEvent) => {
                        // use the tile determined at menu creation
                        // time, not a re-raycast.  The camera may have shifted
                        // while the menu was open, making a second computeTileAt
                        // return the wrong tile.
                        const wx = tileX;
                        const wy = tileY;
                        // With no tile under the menu (the void) there is nowhere to walk, so
                        // nothing is sent: the INTERACT_STOP goes out only with a walk (#778).
                        if (wx > 0 && wy > 0) {
                            try {
                                if (isServerConnected()) sendInteractStop();
                            } catch {}
                            const xy = host.toGLClickXY(evt);
                            menuAction(
                                (wx - baseX) | 0,
                                (wy - baseY) | 0,
                                MenuOpcode.WalkHere,
                                0,
                                -1,
                                "Walk here",
                                "",
                                xy.sx,
                                xy.sy,
                            );
                            try {
                                host.spawnClickCross(
                                    { tileX: wx, tileY: wy, plane: (walkTile as any)?.plane },
                                    xy,
                                    "yellow",
                                );
                            } catch {}
                        }
                        host.osrsClient.closeMenu();
                    },
                };
                menuEntries.push(walkHereEntry);
                appendTileClientOps(menuEntries, walkTile ? { tileX, tileY, plane: (walkTile as any)?.plane } : undefined, host);
            }

            const ray = host.screenToRay(anchorX, anchorY);
            // scene interactions are filtered by the current client plane
            // (raw server plane), not the bridge-promoted render plane.
            const interactionPlane = host.getPlayerRawPlane() | 0;
            const raycastHits =
                ray && host.sceneRaycaster
                    ? host.sceneRaycaster.raycast(ray, {
                        maxHits: 1000,
                        basePlane: interactionPlane,
                        sceneryRange: SCENERY_PICK_RANGE,
                    })
                    : [];
            raycastHitCount = raycastHits.length | 0;

            const npcEcs = host.osrsClient.npcEcs;
            const playerEcs = host.osrsClient.playerEcs;
            const normalizePlayerName = (name: string | undefined): string => {
                return String(name ?? "")
                    .replace(/<[^>]*>/g, "")
                    .trim()
                    .toLowerCase();
            };
            const clanMemberNames = ((host as any).cachedClanMemberNames ??= new Set<string>());
            clanMemberNames.clear();
            try {
                const cs2Ctx: any = host.osrsClient.cs2Vm?.context;
                const addName = (raw: unknown): void => {
                    if (typeof raw !== "string") return;
                    const normalized = normalizePlayerName(raw);
                    if (normalized.length > 0) clanMemberNames.add(normalized);
                };
                const addListByField = (list: unknown, fieldName: string): void => {
                    if (!Array.isArray(list)) return;
                    for (const entry of list) {
                        addName((entry as any)?.[fieldName]);
                    }
                };
                const addNameList = (list: unknown): void => {
                    if (!Array.isArray(list)) return;
                    for (const entry of list) addName(entry);
                };
                addListByField(cs2Ctx?.clanMembers, "name");
                addNameList(cs2Ctx?.clanSettings?.memberNames);
                addNameList(cs2Ctx?.clanChannel?.userNames);
            } catch {}
            const isClanMemberName = (name: string | undefined): boolean => {
                const normalized = normalizePlayerName(name);
                return normalized.length > 0 && clanMemberNames.has(normalized);
            };

            let deferredCombatTarget: { ecsIndex: number; worldTileX: number; worldTileY: number } | undefined;
            const addPlayerMenuEntries = (
                ecsIndex: number,
                worldTileX: number,
                worldTileY: number,
            ): void => {
                const idx = ecsIndex | 0;
                if (idx < 0 || host.osrsClient.clientPlugins?.hideActor?.("player", idx)) return;
                // OSRS stops adding actors at 400 entries.
                if (menuEntries.length >= MAX_ACTOR_MENU_ENTRIES) return;

                const sidRaw = playerEcs.getServerIdForIndex?.(idx);
                if (typeof sidRaw !== "number") return;
                const sid = sidRaw | 0;
                const myId = host.osrsClient.controlledPlayerServerId | 0;
                if ((sid | 0) === (myId | 0)) return;

                const displayName = playerEcs.getName(idx);
                const playerLabel = displayName || "Player";
                const localX = (worldTileX - baseX) | 0;
                const localY = (worldTileY - baseY) | 0;
                const playerPlane = playerEcs.getLevel(idx) | 0;
                const targetCombatLevel = playerEcs.getCombatLevel(idx) | 0;
                const targetTeam = playerEcs.getTeam(idx) | 0;
                const localEcsIndex = playerEcs.getIndexForServerId?.(myId);
                const localCombatLevelFromEcs =
                    typeof localEcsIndex === "number"
                        ? playerEcs.getCombatLevel(localEcsIndex | 0) | 0
                        : 0;
                const localCombatLevel =
                    localCombatLevelFromEcs > 0
                        ? localCombatLevelFromEcs
                        : ClientState.localPlayerCombatLevel | 0;
                // Plain name for PLAYER menu rows; osrsTargetLabel appends colored (level-N)
                // from targetLevel — same path as NPCs. Walk-here is MenuTargetType.NONE so
                // it needs the level baked into the string via formatPlayerCombatLabel.
                const playerWalkLabel = formatPlayerCombatLabel(
                    playerLabel,
                    localCombatLevel,
                    targetCombatLevel,
                );
                const localTeam =
                    typeof localEcsIndex === "number"
                        ? playerEcs.getTeam(localEcsIndex | 0) | 0
                        : 0;
                // The server enables attacks through PvP zones or an active player option.
                const canAttackPlayers =
                    (host.osrsClient.varManager?.getVarbit(VARBIT_IN_WILDERNESS) ?? 0) === 1 ||
                    ClientState.playerOptions.get(1)?.option === "Attack";
                const targetIsClanMember = isClanMemberName(playerLabel);

                // When hovering a player, Walk here target becomes the player's label.
                if (walkHereEntry) {
                    walkHereEntry.targetName = `<col=ffffff>${playerWalkLabel}`;
                }

                // Item selection: Use only (HttpHeaders.addPlayerToMenu).
                if (ClientState.isItemSelected === 1) {
                    const itemName =
                        selectedItemName || `Item ${ClientState.selectedItemId | 0 || 0}`;
                    menuEntries.push({
                        option: "Use",
                        targetId: -1,
                        targetType: MenuTargetType.PLAYER,
                        targetName: `${itemName} -> ${playerLabel}`,
                        targetLevel: targetCombatLevel,
                        mapX: localX,
                        mapY: localY,
                        playerServerId: sid | 0,
                        tile: { tileX: worldTileX, tileY: worldTileY, plane: playerPlane },
                        onClick: (entry?: any) =>
                            host.osrsClient.useSelectedItemOnFromMenu(
                                (entry as any) ?? ({} as any),
                                {
                                    playerServerId: sid | 0,
                                    mapX: localX,
                                    mapY: localY,
                                    tile: {
                                        tileX: worldTileX,
                                        tileY: worldTileY,
                                        plane: playerPlane,
                                    },
                                },
                            ),
                    });
                    return;
                }

                // Spell selection: Cast only when targetable (HttpHeaders.addPlayerToMenu).
                if (ClientState.isSpellSelected) {
                    if (hasActiveSpell && activeSpell && canTargetPlayer(activeSpell.targetMask)) {
                        menuEntries.push({
                            option: activeSpell.actionName || "Cast",
                            targetId: -1,
                            targetType: MenuTargetType.PLAYER,
                            targetName: `${activeSpell.spellName} -> ${playerLabel}`,
                            targetLevel: targetCombatLevel,
                            mapX: localX,
                            mapY: localY,
                            playerServerId: sid | 0,
                            spellCast: {
                                spellId: activeSpell.spellId,
                                spellName: activeSpell.spellName,
                                spellLevel: activeSpell.spellLevel,
                                runes: activeSpell.runes,
                                playerServerId: sid | 0,
                            },
                        });
                    }
                    return;
                }

                menuEntries.push(...buildPlayerActionEntries({
                    sid, playerLabel, targetCombatLevel, localCombatLevel, targetTeam, localTeam,
                    targetIsClanMember, canAttackPlayers, localX, localY,
                    showTradeOption: (host.osrsClient.varManager?.getVarbit(VARBIT_TRADE_OPTION_DISABLED) ?? 0) === 0,
                    actions: {
                        option: sendPlayerOption,
                        follow: (serverId) => {
                            try {
                                host.osrsClient.playerInteractionSystem.beginFollow(serverId);
                                if (isServerConnected()) sendInteractFollow(serverId, "follow");
                            } catch {}
                        },
                        trade: (serverId) => {
                            try {
                                host.osrsClient.playerInteractionSystem.beginTrade(serverId);
                                if (isServerConnected()) sendInteractFollow(serverId, "trade");
                            } catch {}
                        },
                        attack: (serverId, x, y) => {
                            try {
                                host.osrsClient.playerInteractionSystem.beginCombat(serverId, {
                                    targetType: "player", tile: {x: x | 0, y: y | 0},
                                });
                            } catch {}
                        },
                    },
                }));
            };

            const addNpcMenuEntries = (
                npcTypeId: number,
                npcServerId: number,
                npcEcsId: number,
                worldTileX: number,
                worldTileY: number,
            ): void => {
                const sid = npcServerId | 0;
                const ecsId = npcEcsId | 0;
                if (sid <= 0 || ecsId <= 0 || host.osrsClient.clientPlugins?.hideActor?.("npc", ecsId)) return;
                if (menuEntries.length >= MAX_ACTOR_MENU_ENTRIES) return;

                // The pick carries the cache type; a server type customisation (an Echo boss's
                // name and level) lives on the NPC's synthetic ECS type for that same base. The
                // menu shows the customised type under the cache id: its options, examine and
                // packets name the real NPC.
                const ecsTypeId = npcEcs.getNpcTypeId(ecsId) | 0;
                const baseId = baseNpcTypeId(npcTypeId | 0);
                let npcType = host.osrsClient.npcTypeLoader.load(npcTypeId | 0);
                if (ecsTypeId !== baseId && baseNpcTypeId(ecsTypeId) === baseId) {
                    const custom = host.osrsClient.npcTypeLoader.load(ecsTypeId);
                    npcType = Object.assign(Object.create(Object.getPrototypeOf(custom)), custom, { id: baseId });
                }
                if (npcType.transforms) {
                    const transformed = npcType.transform(
                        host.osrsClient.varManager,
                        host.osrsClient.npcTypeLoader,
                    );
                    // No active form means no actor, including during stacked-actor menu expansion.
                    if (!transformed) return;
                    npcType = transformed;
                }
                if (npcType.name === "null" && !host.osrsClient.debugId) return;
                // A non-interactable NPC adds nothing to the menu, not even Examine.
                if (npcType.isInteractable === false && !host.osrsClient.debugId) return;
                if (npcType.isFollower && (ClientState.followerIndex | 0) !== (sid | 0)) {
                    return;
                }

                const localX = (worldTileX - baseX) | 0;
                const localY = (worldTileY - baseY) | 0;
                const npcPlane = npcEcs.getLevel(ecsId) | 0;
                const isFollowerLowPriority =
                    npcType.lowPriorityFollowerOps === true && ClientState.followerOpsLowPriority;

                // OSRS: For followers with low priority, insert Examine first (opcode 1003).
                if (isFollowerLowPriority) {
                    menuEntries.push({
                        option: "Examine",
                        targetId: npcType.id,
                        targetType: MenuTargetType.NPC,
                        npcServerId: sid | 0,
                        targetName: npcType.name,
                        targetLevel: npcType.combatLevel,
                        mapX: localX,
                        mapY: localY,
                    });
                }

                // set_hide_npc_actions: no Use, Cast, actions or Attack; Examine stays unless a
                // spell is selected or a low-priority follower already added it above.
                if (npcOpsVisibility.hidden) {
                    if (npcExamineVisibleWhileHidden(ClientState.isSpellSelected, isFollowerLowPriority)) {
                        menuEntries.push({
                            option: "Examine",
                            targetId: npcType.id,
                            targetType: MenuTargetType.NPC,
                            npcServerId: sid | 0,
                            targetName: npcType.name,
                            targetLevel: npcType.combatLevel,
                            mapX: localX,
                            mapY: localY,
                        });
                    }
                    return;
                }

                // Item selection: Use only (opcode 7), except follower examine above remains.
                if (ClientState.isItemSelected === 1) {
                    const itemName =
                        selectedItemName || `Item ${ClientState.selectedItemId | 0 || 0}`;
                    menuEntries.push({
                        option: "Use",
                        targetId: npcType.id,
                        targetType: MenuTargetType.NPC,
                        npcServerId: sid | 0,
                        targetName: `${itemName} -> ${npcType.name}`,
                        targetLevel: npcType.combatLevel,
                        mapX: localX,
                        mapY: localY,
                        tile: { tileX: worldTileX, tileY: worldTileY, plane: npcPlane },
                        onClick: (entry?: any) =>
                            host.osrsClient.useSelectedItemOnFromMenu(
                                (entry as any) ?? ({} as any),
                                {
                                    npcServerId: sid | 0,
                                    mapX: localX,
                                    mapY: localY,
                                    tile: { tileX: worldTileX, tileY: worldTileY, plane: npcPlane },
                                },
                            ),
                    });
                    return;
                }

                // Spell selection: Cast only when targetable (opcode 8), except follower examine above remains.
                if (ClientState.isSpellSelected) {
                    if (hasActiveSpell && activeSpell && canTargetNpc(activeSpell.targetMask)) {
                        menuEntries.push({
                            option: activeSpell.actionName || "Cast",
                            targetId: npcType.id,
                            targetType: MenuTargetType.NPC,
                            npcServerId: sid | 0,
                            targetName: `${activeSpell.spellName} -> ${npcType.name}`,
                            targetLevel: npcType.combatLevel,
                            mapX: localX,
                            mapY: localY,
                            spellCast: {
                                spellId: activeSpell.spellId,
                                spellName: activeSpell.spellName,
                                spellLevel: activeSpell.spellLevel,
                                runes: activeSpell.runes,
                                npcServerId: sid | 0,
                                mapX: localX,
                                mapY: localY,
                            },
                        });
                    }
                    return;
                }

                const actions = getNpcMenuActions(npcType, host.osrsClient.varManager, npcEcs.getEnabledOps(ecsId));
                // The NPC 'Attack' options setting moves only Attack: a higher-level NPC's other
                // options (Pickpocket, Talk-to) stay the left click.
                const followerDeprioritized = isFollowerLowPriority;
                // Tag / Tag-All sit under the NPC's own ops: insert them before those ops so the
                // reverse display order keeps Talk-to / Attack as the left click.
                appendNpcClientOps(menuEntries, {
                    uid: sid | 0,
                    typeId: npcType.id,
                    name: npcType.name,
                    combatLevel: npcType.combatLevel,
                    localX,
                    localY,
                    tileX: worldTileX,
                    tileY: worldTileY,
                    plane: npcPlane,
                }, host);

                // OSRS: Non-attack options first (4..0).
                for (let actionIdx = 4; actionIdx >= 0; actionIdx--) {
                    const option = actions[actionIdx];
                    if (!option) continue;
                    if (option.toLowerCase() === "attack") continue;
                    const opt = option;
                    menuEntries.push({
                        option: opt,
                        targetId: npcType.id,
                        targetType: MenuTargetType.NPC,
                        npcServerId: sid | 0,
                        targetName: npcType.name,
                        targetLevel: npcType.combatLevel,
                        mapX: localX,
                        mapY: localY,
                        actionIndex: actionIdx,
                        deprioritized: followerDeprioritized,
                        onClick: (_entry?: any, _evt?: any, ctx?: any) => {
                            // When called as a side-effect by MenuState.invoke (worldMenuStateDispatch),
                            // menuAction already handles packet dispatch.
                            if (ctx?.worldMenuStateDispatch) return;
                            try {
                                host.osrsClient.interactNpc({
                                    npcServerId: sid | 0,
                                    option: opt,
                                    actionIndex: actionIdx,
                                    mapX: localX | 0,
                                    mapY: localY | 0,
                                    tile: { tileX: worldTileX | 0, tileY: worldTileY | 0 },
                                });
                            } catch {}
                            host.osrsClient.closeMenu();
                        },
                    });
                }

                // OSRS: Attack options after non-attack (4..0) with npcAttackOption deprioritization.
                for (let actionIdx = 4; actionIdx >= 0; actionIdx--) {
                    const option = actions[actionIdx];
                    if (!option) continue;
                    if (option.toLowerCase() !== "attack") continue;
                    if (ClientState.npcAttackOption === 3) continue;

                    let deprioritized = false;
                    const attackOption = ClientState.npcAttackOption | 0;
                    if (attackOption === 1) {
                        deprioritized = true;
                    } else if (attackOption === 0) {
                        const npcLevel = (npcType.combatLevel ?? 0) | 0;
                        const playerLevel = ClientState.localPlayerCombatLevel | 0 | 0;
                        if (npcLevel > playerLevel) deprioritized = true;
                    }

                    menuEntries.push({
                        option,
                        targetId: npcType.id,
                        targetType: MenuTargetType.NPC,
                        npcServerId: sid | 0,
                        targetName: npcType.name,
                        targetLevel: npcType.combatLevel,
                        mapX: localX,
                        mapY: localY,
                        actionIndex: actionIdx,
                        deprioritized,
                        onClick: (_entry?: any, _evt?: any, ctx?: any) => {
                            if (ctx?.worldMenuStateDispatch) return;
                            try {
                                host.osrsClient.attackNpc({
                                    npcServerId: sid | 0,
                                    actionIndex: actionIdx,
                                    mapX: localX | 0,
                                    mapY: localY | 0,
                                    tile: { tileX: worldTileX | 0, tileY: worldTileY | 0 },
                                });
                            } catch {}
                            host.osrsClient.closeMenu();
                        },
                    });
                }

                // OSRS: Examine at the bottom for non-followers / normal priority followers.
                if (!isFollowerLowPriority) {
                    menuEntries.push({
                        option: "Examine",
                        targetId: npcType.id,
                        targetType: MenuTargetType.NPC,
                        npcServerId: sid | 0,
                        targetName: npcType.name,
                        targetLevel: npcType.combatLevel,
                        mapX: localX,
                        mapY: localY,
                    });
                }
            };

            // The player you are fighting is drawn before other actors, so a stack they are in is theirs.
            const fightingSid = ClientState.combatTargetPlayerIndex | 0;
            if (fightingSid !== -1) {
                const fightingIdx = playerEcs.getIndexForServerId?.(fightingSid);
                if (typeof fightingIdx === "number" && fightingIdx >= 0
                    && raycastHits.some((hit) => (hit.playerEcsIndex ?? -1) === fightingIdx)) {
                    const subX = playerEcs.getX(fightingIdx) | 0;
                    const subY = playerEcs.getY(fightingIdx) | 0;
                    if ((subX & 127) === 64 && (subY & 127) === 64) claimStackedTile(subX, subY, fightingIdx);
                }
            }

            // A boat's own options (Board, Attack, Examine), once however much of it is under the pointer.
            const addWorldEntityEntries = (weIndex: number, mapX: number, mapY: number): void => {
                if (worldEntityIds.has(weIndex)) return;
                worldEntityIds.add(weIndex);
                const entity = host.osrsClient.worldViewManager.getWorldEntity(weIndex);
                const type = entity && entity.configId >= 0 ? host.osrsClient.worldEntityTypeLoader?.load(entity.configId) : undefined;
                // An item or spell in hand leaves them out, as the client does for a spell.
                if (!entity || !type || ClientState.isItemSelected === 1 || ClientState.isSpellSelected) return;
                const target = { targetType: MenuTargetType.WORLD_ENTITY, targetName: type.name, targetLevel: -1, mapX, mapY };
                for (let index = type.actions.length - 1; index >= 0; index--) {
                    let option = type.actions[index];
                    if (!option || !entity.isActionEnabledAt(index)) continue;
                    if (weIndex === aboard) {
                        if (!/^board$/i.test(option)) continue;
                        option = "Disembark";
                    }
                    menuEntries.push({
                        ...target,
                        option,
                        targetId: weIndex,
                        opcode: MenuOpcode.Custom,
                        onClick: () => sendWorldEntityOption(weIndex, index + 1),
                    });
                }
                if (weIndex === aboard) return;
                menuEntries.push({
                    ...target,
                    option: "Examine",
                    targetId: weIndex,
                    opcode: MenuOpcode.ExamineWorldEntity,
                    // Unlike the other options this one names the config, not the boat.
                    onClick: () => sendWorldEntityOption(type.id, 6),
                });
            };

            // Process raycast hits to build menu entries
            let lastTagKey: string | null = null;
            // What stands on another boat may add only what that boat and the server's mode allow.
            const aboard = host.getControlledPlayerWorldViewId?.() ?? -1;
            let worldEntriesFrom = menuEntries.length;
            let entriesWorld = -1;
            const enterWorld = (worldId: number): void => {
                for (let i = menuEntries.length - 1; i >= worldEntriesFrom; i--) {
                    const { targetType, option } = menuEntries[i];
                    if (!isMenuEntryPermittedInWorld(host.osrsClient, entriesWorld, aboard, targetType, option === "Examine")) menuEntries.splice(i, 1);
                }
                worldEntriesFrom = menuEntries.length;
                entriesWorld = worldId;
            };
            for (let hitIndex = raycastHits.length - 1; hitIndex >= 0; hitIndex--) {
                const hit = raycastHits[hitIndex];
                const interactId = hit.interactId | 0;
                const interactType = hit.interactType;
                const tagKey = `${interactType}|${interactId}|${hit.tileX ?? ""}|${
                    hit.tileY ?? ""
                }|${hit.npcServerId ?? ""}|${hit.playerEcsIndex ?? ""}`;
                if (tagKey === lastTagKey) continue;
                lastTagKey = tagKey;
                enterWorld((host as any).getWorldEntityIndexForMapId?.(hit.mapId) ?? -1);

                if (hit.hull || (entriesWorld >= 0 && worldEntityPicking(host.osrsClient,
                    host.osrsClient.worldViewManager.getWorldEntity(entriesWorld), aboard) === WorldEntityPicking.Boat)) {
                    addWorldEntityEntries(entriesWorld, ((hit.tileX ?? 0) - baseX) | 0, ((hit.tileY ?? 0) - baseY) | 0);
                    continue;
                }

                if (interactType === InteractType.LOC) {
                    const baseLocType = host.osrsClient.locTypeLoader.load(interactId);
                    if (!baseLocType) continue;
                    let resolvedLocType = baseLocType;
                    if (baseLocType?.transforms) {
                        const transformed = baseLocType.transform(
                            host.osrsClient.varManager,
                            host.osrsClient.locTypeLoader,
                        );
                        if (transformed) {
                            resolvedLocType = transformed;
                        }
                    }
                    const worldTileX = (hit.tileX ?? 0) | 0;
                    const worldTileY = (hit.tileY ?? 0) | 0;
                    const localX = (worldTileX - baseX) | 0;
                    const localY = (worldTileY - baseY) | 0;
                    const weIndex = (host as any).getWorldEntityIndexForMapId?.(hit.mapId);
                    const warpActions = !host.instanceActive && aboard < 0 && (weIndex === undefined || weIndex < 0)
                        ? getMapWarpActions(interactId, worldTileX, worldTileY, hit.locLevel ?? interactionPlane)
                        : undefined;
                    if (resolvedLocType.name === "null" && !host.osrsClient.debugId && !warpActions?.size) continue;
                    const targetName = resolvedLocType.name === "null" && warpActions?.size ? "Scenery" : resolvedLocType.name;

                    const dedupeKey = `${interactId | 0}|${localX | 0}|${localY | 0}`;
                    if (locIds.has(dedupeKey)) continue;
                    locIds.add(dedupeKey);

                    // A ship you can board is left the same way.
                    if (typeof weIndex === "number" && weIndex === aboard) addWorldEntityEntries(weIndex, localX, localY);

                    // Item selection suppresses normal actions/examine.
                    if (ClientState.isItemSelected === 1) {
                        const itemName =
                            selectedItemName || `Item ${ClientState.selectedItemId | 0 || 0}`;
                        menuEntries.push({
                            option: "Use",
                            targetId: interactId,
                            targetType: MenuTargetType.LOC,
                            targetName: `${itemName} -> ${resolvedLocType.name}`,
                            targetLevel: -1,
                            mapX: localX,
                            mapY: localY,
                            onClick: (entry?: any) =>
                                host.osrsClient.useSelectedItemOnFromMenu(
                                    (entry as any) ?? ({} as any),
                                    { mapX: localX, mapY: localY },
                                ),
                        });
                        continue;
                    }

                    // Spell selection suppresses normal actions/examine.
                    if (ClientState.isSpellSelected) {
                        if (
                            hasActiveSpell &&
                            activeSpell &&
                            canTargetObject(activeSpell.targetMask)
                        ) {
                            menuEntries.push({
                                option: activeSpell.actionName || "Cast",
                                targetId: interactId,
                                targetType: MenuTargetType.LOC,
                                targetName: `${activeSpell.spellName} -> ${resolvedLocType.name}`,
                                targetLevel: -1,
                                mapX: localX,
                                mapY: localY,
                                spellCast: {
                                    spellId: activeSpell.spellId,
                                    spellName: activeSpell.spellName,
                                    spellLevel: activeSpell.spellLevel,
                                    runes: activeSpell.runes,
                                    mapX: localX,
                                    mapY: localY,
                                },
                            });
                        }
                        continue;
                    }

                    // LOC actions inserted 4..0, then Examine; op flags from the server hide ops.
                    const opFlags = host.osrsClient.locOpFlagsAt?.(worldTileX, worldTileY, interactId);
                    const locLevel = hit.locLevel ?? interactionPlane;
                    for (let actionIdx = 4; actionIdx >= 0; actionIdx--) {
                        const customAction = warpActions?.get(actionIdx)
                            ?? host.osrsClient.locOpOverrideAt?.(worldTileX, worldTileY, interactId, actionIdx);
                        const option = customAction ?? (resolvedLocType.entityOps
                            ? resolvedLocType.entityOps.opName(actionIdx, resolvedLocType.actions?.[actionIdx], host.osrsClient.varManager)
                            : resolvedLocType.actions?.[actionIdx]);
                        if (!option) continue;
                        if (!customAction && opFlags !== undefined && (opFlags & (1 << actionIdx)) === 0) continue;
                        const entry: OsrsMenuEntry = {
                            option,
                            targetId: interactId,
                            targetType: MenuTargetType.LOC,
                            targetName,
                            targetLevel: -1,
                            mapX: localX,
                            mapY: localY,
                            actionIndex: actionIdx,
                        };
                        // The option's cache sub-ops (a fairy ring's favourites) open a nested menu;
                        // picking a row answers the option with that 1-based row.
                        if (!customAction) {
                            const subEntries = buildLocSubEntries(
                                resolvedLocType,
                                actionIdx,
                                { id: interactId, name: targetName, mapX: localX, mapY: localY },
                                host.osrsClient.varManager,
                                ({ subOp, name }) => sendLocInteract(
                                    interactId,
                                    { x: worldTileX, y: worldTileY },
                                    locLevel,
                                    name,
                                    actionIdx + 1,
                                    subOp,
                                ),
                            );
                            if (subEntries.length > 0) entry.subEntries = subEntries;
                        }
                        menuEntries.push(entry);
                        // A loc's first option (the sail cloth's Trim) stays the left-click over
                        // "Set heading" (live: Trim on a left-click while a gust waits).
                        if (actionIdx === 0 && walkHereEntry?.swapPinned) delete walkHereEntry.swapPinned;
                    }

                    menuEntries.push({
                        option: "Examine",
                        targetId: interactId,
                        targetType: MenuTargetType.LOC,
                        targetName,
                        targetLevel: -1,
                        mapX: localX,
                        mapY: localY,
                    });
                } else if (interactType === InteractType.OBJ) {
                    // Ground items: build options for all stacks at the hovered tile (OSRS: type=3 tag).
                    const worldTileX = (hit.tileX ?? 0) | 0;
                    const worldTileY = (hit.tileY ?? 0) | 0;
                    const localX = (worldTileX - baseX) | 0;
                    const localY = (worldTileY - baseY) | 0;

                    // Ground items stay indexed by the raw client plane; bridge promotion is render-only.
                    const plane = resolveGroundItemStackPlane(host.getPlayerRawPlane() | 0);
                    // Entries added later sit higher, so the pile is walked from its back: the
                    // most valuable item ends on top and takes the left click.
                    const stacks = host.osrsClient.groundItems
                        .getPileAt(worldTileX, worldTileY, plane)
                        .reverse();
                    if (!stacks || stacks.length === 0) continue;
                    const plugins = host.osrsClient.clientPlugins;

                    const tileKey = `${localX}:${localY}`;
                    if (objIds.has(tileKey)) continue;
                    objIds.add(tileKey);

                    // set_item_ops_disabled: no Use, Cast, ground actions or Take; Examine stays
                    // unless a spell is selected (native adds it only in the no-selection branch).
                    if (groundObjOpsVisibility.hidden) {
                        if (groundObjExamineVisibleWhileHidden(ClientState.isSpellSelected)) {
                            for (const stack of stacks) {
                                const objType = host.osrsClient.objTypeLoader.load(stack.itemId);
                                if (!objType || objType.name === "null") continue;
                                const menuName = plugins.groundItemMenuName(stack, objType.name);
                                menuEntries.push({
                                    option: "Examine",
                                    targetId: stack.itemId,
                                    targetType: MenuTargetType.OBJ,
                                    targetName: plugins.groundItemMenuTarget(stack, menuName),
                                    targetLevel: -1,
                                    mapX: localX,
                                    mapY: localY,
                                });
                            }
                        }
                        continue;
                    }

                    // Item selection: Use only (OSRS: opcode 16 per item, suppresses normal ops).
                    if (ClientState.isItemSelected === 1) {
                        const itemName =
                            selectedItemName || `Item ${ClientState.selectedItemId | 0 || 0}`;
                        for (const stack of stacks) {
                            const objType = host.osrsClient.objTypeLoader.load(stack.itemId);
                            if (!objType || objType.name === "null") continue;
                            const menuName = plugins.groundItemMenuName(
                                stack,
                                objType.name,
                            );
                            menuEntries.push({
                                option: "Use",
                                targetId: stack.itemId,
                                targetType: MenuTargetType.OBJ,
                                targetName: `${itemName} -> ${menuName}`,
                                targetLevel: -1,
                                mapX: localX,
                                mapY: localY,
                                tile: { tileX: worldTileX, tileY: worldTileY, plane },
                                onClick: (entry?: any) =>
                                    host.osrsClient.useSelectedItemOnFromMenu(
                                        (entry as any) ?? ({} as any),
                                        { tile: { tileX: worldTileX, tileY: worldTileY, plane } },
                                    ),
                            });
                        }
                        continue;
                    }

                    // Spell selection: Cast only when targetable (OSRS: opcode 17 per item).
                    if (ClientState.isSpellSelected) {
                        if (
                            hasActiveSpell &&
                            activeSpell &&
                            canTargetGroundItem(activeSpell.targetMask)
                        ) {
                            for (const stack of stacks) {
                                const objType = host.osrsClient.objTypeLoader.load(stack.itemId);
                                if (!objType || objType.name === "null") continue;
                                const menuName = plugins.groundItemMenuName(
                                    stack,
                                    objType.name,
                                );
                                menuEntries.push({
                                    option: activeSpell.actionName || "Cast",
                                    targetId: stack.itemId,
                                    targetType: MenuTargetType.OBJ,
                                    targetName: `${activeSpell.spellName} -> ${menuName}`,
                                    targetLevel: -1,
                                    mapX: localX,
                                    mapY: localY,
                                    tile: { tileX: worldTileX, tileY: worldTileY, plane },
                                    spellCast: {
                                        spellId: activeSpell.spellId,
                                        spellName: activeSpell.spellName,
                                        spellLevel: activeSpell.spellLevel,
                                        runes: activeSpell.runes,
                                        mapX: localX,
                                        mapY: localY,
                                    },
                                });
                            }
                        }
                        continue;
                    }

                    // No selection: insert ground actions 4..0 with Take fallback at index 2, then Examine.
                    for (const stack of stacks) {
                        const objType = host.osrsClient.objTypeLoader.load(stack.itemId);
                        if (!objType || objType.name === "null") continue;
                        const menuName = plugins.groundItemMenuName(stack, objType.name);
                        const menuTarget = plugins.groundItemMenuTarget(
                            stack,
                            menuName,
                        );
                        // Only Take (the third option) is deprioritized, as RuneLite's Ground Items does.
                        const deprioritized = plugins.deprioritizeGroundItem(stack);

                        const actions = objType.groundActions ?? [];
                        for (let actionIdx = 4; actionIdx >= 0; actionIdx--) {
                            if (!isGroundItemOperationEnabled(stack, actionIdx)) continue;
                            const option = objType.entityOps
                                ? objType.entityOps.opName(actionIdx, actions[actionIdx], host.osrsClient.varManager)
                                : actions[actionIdx];
                            if (option) {
                                const capturedStack = stack;
                                menuEntries.push({
                                    option,
                                    targetId: stack.itemId,
                                    targetType: MenuTargetType.OBJ,
                                    targetName: menuTarget,
                                    targetLevel: -1,
                                    mapX: localX,
                                    mapY: localY,
                                    actionIndex: actionIdx,
                                    deprioritized: deprioritized && actionIdx === 2,
                                    onClick:
                                        option.toLowerCase() === "take"
                                            ? () => host.osrsClient.takeGroundItem(capturedStack)
                                            : () =>
                                                  host.osrsClient.groundItemOption(
                                                      capturedStack,
                                                      option,
                                                      actionIdx + 1,
                                                  ),
                                });
                            } else if (actionIdx === 2) {
                                const capturedStack = stack;
                                menuEntries.push({
                                    option: "Take",
                                    targetId: stack.itemId,
                                    targetType: MenuTargetType.OBJ,
                                    targetName: menuTarget,
                                    targetLevel: -1,
                                    mapX: localX,
                                    mapY: localY,
                                    actionIndex: 2,
                                    deprioritized,
                                    onClick: () => host.osrsClient.takeGroundItem(capturedStack),
                                });
                            }
                        }

                        menuEntries.push({
                            option: "Examine",
                            targetId: stack.itemId,
                            targetType: MenuTargetType.OBJ,
                            targetName: menuTarget,
                            targetLevel: -1,
                            mapX: localX,
                            mapY: localY,
                        });
                    }
                } else if (interactType === InteractType.NPC) {
                    // Player hits carry their ECS index; custom NPC IDs can also exceed 0x8000.
                    if (hit.playerEcsIndex != null) {
                        const ecsIndex = hit.playerEcsIndex;
                        if (ecsIndex == null) continue;
                        // One pass per actor under the cursor, however many of its faces the ray met.
                        if (playerIds.has(ecsIndex | 0)) continue;
                        playerIds.add(ecsIndex | 0);
                        const firstNpcs: number[] = [];

                        const playerSubX = playerEcs.getX(ecsIndex) | 0;
                        const playerSubY = playerEcs.getY(ecsIndex) | 0;
                        const worldTileX = (hit.tileX ?? (playerSubX >> 7) | 0) | 0;
                        const worldTileY = (hit.tileY ?? (playerSubY >> 7) | 0) | 0;

                        // OSRS X-ray menu: when centered on a tile, also add all entities at same coords.
                        if ((playerSubX & 127) === 64 && (playerSubY & 127) === 64) {
                            if (!claimStackedTile(playerSubX, playerSubY, ecsIndex | 0)) continue;
                            // NPCs at same coords (size=1)
                            const npcsAtTile = npcEcs.queryByTile(worldTileX, worldTileY);
                            for (const otherNpcEcsId of npcsAtTile) {
                                const otherId = otherNpcEcsId | 0;
                                if (otherId <= 0) continue;
                                if (!npcEcs.isActive(otherId) || !npcEcs.isLinked(otherId))
                                    continue;
                                if ((npcEcs.getSize(otherId) | 0) !== 1) continue;

                                const otherMapId = npcEcs.getMapId(otherId) | 0;
                                const otherMapX = (otherMapId >> 8) & 0xff;
                                const otherMapY = otherMapId & 0xff;
                                const otherLocalSubX = npcEcs.getX(otherId) | 0;
                                const otherLocalSubY = npcEcs.getY(otherId) | 0;
                                const otherWorldSubX = (otherMapX << 13) + otherLocalSubX;
                                const otherWorldSubY = (otherMapY << 13) + otherLocalSubY;
                                if (otherWorldSubX !== playerSubX || otherWorldSubY !== playerSubY)
                                    continue;

                                const npcType = host.getEffectiveNpcType(npcEcs.getNpcTypeId(otherId) | 0);
                                if (npcType?.drawPriority === NpcDrawPriority.DRAW_PRIORITY_FIRST) {
                                    firstNpcs.push(otherId);
                                    continue;
                                }
                                addNpcMenuEntries(
                                    npcEcs.getNpcTypeId(otherId) | 0,
                                    npcEcs.getServerId(otherId) | 0,
                                    otherId,
                                    worldTileX,
                                    worldTileY,
                                );
                            }

                            // Other players at same coords
                            for (const otherPlayerIndex of playerEcs.getAllActiveIndices()) {
                                const otherIdx = otherPlayerIndex | 0;
                                if (otherIdx === (ecsIndex | 0)) continue;
                                if ((playerEcs.getX(otherIdx) | 0) !== playerSubX) continue;
                                if ((playerEcs.getY(otherIdx) | 0) !== playerSubY) continue;
                                addPlayerMenuEntries(otherIdx, worldTileX, worldTileY);
                            }
                        }

                        // The player you are fighting is added after everything else, so their
                        // options are on top of a stack.
                        const combatTarget = ClientState.combatTargetPlayerIndex | 0;
                        if (combatTarget !== -1 && ((playerEcs.getServerIdForIndex?.(ecsIndex | 0) ?? -2) | 0) === combatTarget) {
                            deferredCombatTarget = { ecsIndex: ecsIndex | 0, worldTileX, worldTileY };
                        } else {
                            addPlayerMenuEntries(ecsIndex, worldTileX, worldTileY);
                        }
                        // Later entries win the menu order, including when the ray hit the player first.
                        for (const npc of firstNpcs) {
                            addNpcMenuEntries(
                                npcEcs.getNpcTypeId(npc) | 0,
                                npcEcs.getServerId(npc) | 0,
                                npc,
                                worldTileX,
                                worldTileY,
                            );
                        }
                    } else {
                        const npcServerId = hit.npcServerId;
                        const npcEcsId = hit.npcEcsId;
                        if (npcServerId == null || npcEcsId == null) continue;
                        if (npcIds.has(npcServerId | 0)) continue;
                        npcIds.add(npcServerId | 0);
                        let selfAdded = false;

                        const worldTileX = (hit.tileX ?? 0) | 0;
                        const worldTileY = (hit.tileY ?? 0) | 0;

                        const ecsId = npcEcsId | 0;
                        const localSubX = npcEcs.getX(ecsId) | 0;
                        const localSubY = npcEcs.getY(ecsId) | 0;
                        const npcSize = npcEcs.getSize(ecsId) | 0;

                        // OSRS X-ray menu: when a size-1 NPC is centered on a tile, add all entities at same coords.
                        if (npcSize === 1 && (localSubX & 127) === 64 && (localSubY & 127) === 64) {
                            const hitMapId = npcEcs.getMapId(ecsId) | 0;
                            const npcWorldSubX = (((hitMapId >> 8) & 0xff) << 13) + localSubX;
                            const npcWorldSubY = ((hitMapId & 0xff) << 13) + localSubY;
                            if (!claimStackedTile(npcWorldSubX, npcWorldSubY, -1 - (npcServerId | 0))) continue;
                            // Other NPCs on the same coords
                            const npcsAtTile = npcEcs.queryByTile(worldTileX, worldTileY);
                            for (const otherNpcEcsId of npcsAtTile) {
                                const otherId = otherNpcEcsId | 0;
                                if (otherId <= 0 || otherId === ecsId) continue;
                                if (!npcEcs.isActive(otherId) || !npcEcs.isLinked(otherId))
                                    continue;
                                if ((npcEcs.getSize(otherId) | 0) !== 1) continue;
                                const otherLocalSubX = npcEcs.getX(otherId) | 0;
                                const otherLocalSubY = npcEcs.getY(otherId) | 0;
                                if (otherLocalSubX !== localSubX || otherLocalSubY !== localSubY)
                                    continue;

                                addNpcMenuEntries(
                                    npcEcs.getNpcTypeId(otherId) | 0,
                                    npcEcs.getServerId(otherId) | 0,
                                    otherId,
                                    worldTileX,
                                    worldTileY,
                                );
                            }

                            // Lower-priority NPCs sit beneath overlapping player actions.
                            const npcType = host.getEffectiveNpcType(interactId);
                            if (npcType?.drawPriority !== NpcDrawPriority.DRAW_PRIORITY_FIRST) {
                                addNpcMenuEntries(interactId, npcServerId, npcEcsId, worldTileX, worldTileY);
                                selfAdded = true;
                            }
                            // Players on the same coords
                            for (const otherPlayerIndex of playerEcs.getAllActiveIndices()) {
                                const otherIdx = otherPlayerIndex | 0;
                                if ((playerEcs.getX(otherIdx) | 0) !== npcWorldSubX) continue;
                                if ((playerEcs.getY(otherIdx) | 0) !== npcWorldSubY) continue;
                                addPlayerMenuEntries(otherIdx, worldTileX, worldTileY);
                            }
                        }

                        if (!selfAdded) {
                            addNpcMenuEntries(
                                interactId | 0,
                                npcServerId | 0,
                                npcEcsId | 0,
                                worldTileX,
                                worldTileY,
                            );
                        }
                    }
                }
            }

            enterWorld(deferredCombatTarget ? playerEcs.getWorldViewId?.(deferredCombatTarget.ecsIndex) ?? -1 : -1);
            if (deferredCombatTarget) {
                addPlayerMenuEntries(
                    deferredCombatTarget.ecsIndex,
                    deferredCombatTarget.worldTileX,
                    deferredCombatTarget.worldTileY,
                );
                enterWorld(-1);
            }

            // Wrap NPC/LOC/PLAYER/OBJ entries to spawn a red cross when selected
            try {
                const tileForMenu = (pressed ? tile : undefined) ?? host.osrsClient.menuTile ?? hoveredTile;
                for (const e of menuEntries) {
                    const onEntity =
                        e.targetType === MenuTargetType.NPC ||
                        e.targetType === MenuTargetType.LOC ||
                        e.targetType === MenuTargetType.PLAYER ||
                        e.targetType === MenuTargetType.OBJ;
                    if (onEntity && e.option === "Examine") {
                        wrapExamineWithClickCross(host, e, tileForMenu);
                    } else if (onEntity && e.opcode !== RuneLiteMenuAction.RUNELITE_PLAYER) {
                        const orig = e.onClick;
                        e.onClick = (entry, evt?: MouseEvent, ctx?: unknown) =>
                            host.performWorldEntryAction(
                                e,
                                orig,
                                evt,
                                tileForMenu,
                                ctx as MenuClickContext | undefined,
                            );
                    }
                }
            } catch {}
        }
        return { overUi: mouseInUIRegion || mouseOverWidget, tile, raycastHitCount };
}

/** The world menu under a finger that just landed, for the long press it may become. */
function recordWorldPress(host: WebGLOsrsRendererHost, x: number, y: number): WorldPressMenu {
    const client = host.osrsClient;
    const entries: OsrsMenuEntry[] = [];
    const selectedSceneTile = client.selectedSceneTile;
    const { overUi, tile } = buildWorldMenuEntries(host, x, y, entries, false, true);
    client.selectedSceneTile = selectedSceneTile;
    return {
        entries, tile, overUi,
        chatLine: overUi ? undefined : chatLineEntries(host, x, y),
        baseX: ClientState.baseX | 0,
        baseY: ClientState.baseY | 0,
    };
}

/** Over a click-through chatbox, the chat line's own options join the world menu. */
function chatLineEntries(host: WebGLOsrsRendererHost, x: number, y: number): SimpleMenuEntry[] | undefined {
    const client = host.osrsClient;
    if (!client.isChatboxClickThrough()) return undefined;
    return chatLineMenuEntriesAt(client.widgetManager, (host.app.gl.canvas as any).__ui, x, y, !!client.debugId);
}

export function checkInteractions(host: WebGLOsrsRendererHost, ): void {

        const inputManager = host.osrsClient.inputManager;
        const mouseX = inputManager.getInteractionMouseX();
        const mouseY = inputManager.getInteractionMouseY();
        const isMouseDown = inputManager.dragX !== -1 || inputManager.dragY !== -1;
        const pickX = inputManager.pickX;
        const pickY = inputManager.pickY;
        const picked = pickX !== -1 && pickY !== -1;
        const press = inputManager.touchPressMenu;
        if (press && !press.held && !press.world) {
            try {
                press.world = recordWorldPress(host, press.x, press.y);
            } catch (error) {
                // Every tap passes here: it must go on, and a long press then makes its menu at the end.
                console.warn("[menu] recording a press failed", error);
                inputManager.touchPressMenu = undefined;
            }
        }
        const leftClicked = inputManager.leftClickX !== -1 && inputManager.leftClickY !== -1;
        if (isInteractionPassUnchanged(host, mouseX, mouseY, picked || leftClicked || isMouseDown)) {
            return;
        }

        const frameCount = host.stats.frameCount;
        host.lastInteractionRaycastHitCount = 0;
        host.lastInteractionMenuOptionCount = 0;

        // Touch-menu rules follow the main pointer, not touch hardware: a mouse-driven PC with a
        // touchscreen, precision touchpad or pen tablet reports maxTouchPoints > 0, and treating it
        // as a phone dropped right-clicks for 50 frames after each menu and kept stale menus open.
        const touchMenu = hasCoarsePointer;
        const menuCooldown = touchMenu ? 50 : 10;

        if (
            menuCooldownBlocksPass({
                mouseX,
                mouseY,
                frameCount,
                menuOpenedFrame: host.osrsClient.menuOpenedFrame,
                cooldownFrames: menuCooldown,
                leftClicked,
                picked,
                touch: touchMenu,
            })
        ) {
            if (mouseX === -1 || mouseY === -1) {
                host.clearInteractHighlightHoverTarget();
            } else {
                // Nothing was built during the cooldown: run again as soon as it ends.
                lastPassInputs.delete(host);
            }
            return;
        }

        // Don't auto close menu on touch devices
        if (host.osrsClient.menuOpen && !picked && !isMouseDown && touchMenu) {
            return;
        }

        // Mobile layout turns hover tooltips off. Closing here used to wipe an open
        // Choose Option on the next frame, then return before the overlay bridge, so
        // the menu stayed on screen with an empty menuState and Tag did nothing.
        if (
            !host.osrsClient.menuOpen &&
            !picked &&
            !leftClicked &&
            !host.osrsClient.tooltips &&
            !host.osrsClient.clientPlugins.shouldKeepWorldMenuOpen()
        ) {
            host.osrsClient.closeMenu();
            host.clearInteractHighlightHoverTarget();
            return;
        }

        const usingPinnedMenu =
            host.osrsClient.menuOpen &&
            !!host.osrsClient.menuPinnedEntries &&
            host.osrsClient.menuPinnedEntries.length > 0;
        // PERF: Reuse cached array and copy entries in-place instead of .slice()
        const menuEntries = host.cachedMenuEntries;
        menuEntries.length = 0;
        if (usingPinnedMenu) {
            for (let i = 0; i < host.osrsClient.menuPinnedEntries!.length; i++) {
                menuEntries.push(host.osrsClient.menuPinnedEntries![i]);
            }
        }

        // A long press opens the menu of the moment the finger landed, not of whatever is there now.
        const heldPress = picked && !usingPinnedMenu ? heldPressAt(inputManager, pickX, pickY)?.world : undefined;
        // An interface that was pressed and has closed since leaves the world's menu, made now.
        const pressedUiClosed = !!heldPress?.overUi
            && !host.isMouseInUIRegion(pickX, pickY) && !host.osrsClient.isPointOverWidget(pickX, pickY);
        const pressedMenu =
            heldPress && !pressedUiClosed
                && heldPress.baseX === (ClientState.baseX | 0) && heldPress.baseY === (ClientState.baseY | 0)
                ? heldPress
                : undefined;
        let pickOverUi: boolean;
        let raycastHitCount = 0;
        if (pressedMenu) {
            for (const entry of pressedMenu.entries) menuEntries.push(entry);
            pickOverUi = pressedMenu.overUi;
            host.osrsClient.selectedSceneTile = pressedMenu.tile;
        } else {
            const built = buildWorldMenuEntries(
                host, picked ? pickX : mouseX, picked ? pickY : mouseY, menuEntries, usingPinnedMenu,
            );
            pickOverUi = built.overUi;
            raycastHitCount = built.raycastHitCount;
        }
        const effectiveEntries =
            host.osrsClient.menuOpen &&
            host.osrsClient.menuPinnedEntries &&
            host.osrsClient.menuPinnedEntries.length > 0
                ? host.osrsClient.menuPinnedEntries
                : menuEntries;
        host.lastInteractionRaycastHitCount = raycastHitCount | 0;
        host.lastInteractionMenuOptionCount = effectiveEntries.length | 0;
        // PERF: Copy entries into cached array to avoid sharing reference with cachedMenuEntries
        // This prevents the array from being cleared at the start of the next frame
        const clientEntries = host.cachedClientMenuEntries;
        clientEntries.length = 0;
        for (let i = 0; i < effectiveEntries.length; i++) {
            clientEntries.push(effectiveEntries[i]);
        }
        host.osrsClient.menuEntries = clientEntries;
        let shouldFreeze = !!(
            host.osrsClient.menuOpen &&
            host.osrsClient.menuPinnedEntries &&
            host.osrsClient.menuPinnedEntries.length > 0
        );
        // PERF: Use cached bound toCssEvent function instead of creating closure each frame
        host.currentFrameCount = frameCount;
        let simpleEntries = host.buildSimpleMenuEntries(effectiveEntries, {
            shouldFreeze,
            toCssEvent: host.boundToCssEvent,
        });
        // Use shouldLeftClickOpenMenu which checks:
        // 1) leftClickOpensMenu setting && menuOptionsCount > 2
        // 2) OR top entry opcode is CC_OP_LowPriority (1007)
        // AND top entry is not shiftClickable
        const leftClickMenuToggle = !!(
            leftClicked &&
            !host.osrsClient.menuOpen &&
            shouldLeftClickOpenMenu(simpleEntries, !!host.osrsClient.settings?.leftClickOpensMenu)
        );
        if (leftClickMenuToggle) {
            const leftClickX = inputManager.leftClickX;
            const leftClickY = inputManager.leftClickY;
            // The press that opens the menu is spent, as a right click's is. Left in place, the
            // Choose Option overlay reads it this same frame as a click at the menu's corner
            // (its header) and closes the menu again.
            inputManager.clickMode3 = ClickMode.NONE;
            inputManager.saveClickX = -1;
            inputManager.saveClickY = -1;
            host.osrsClient.menuOpen = true;
            host.osrsClient.menuOpenedFrame = frameCount;
            host.osrsClient.menuX = leftClickX;
            host.osrsClient.menuY = leftClickY;
            const clickedFromLeft = host.computeTileAt(leftClickX, leftClickY);
            if (clickedFromLeft) {
                host.osrsClient.menuTile = clickedFromLeft;
                host.hoverTileX = clickedFromLeft.tileX;
                host.hoverTileY = clickedFromLeft.tileY;
                const cx = clickedFromLeft.tileX + 0.5;
                const cy = clickedFromLeft.tileY + 0.5;
                const clickedPlane = clickedFromLeft.plane;
                const h = host.sampleHeightAtExactPlane(cx, cy, clickedPlane);
                const scr = host.worldToScreen(cx, h - 0.1, cy);
                if (scr) {
                    host.osrsClient.hoveredTile = {
                        tileX: clickedFromLeft.tileX,
                        tileY: clickedFromLeft.tileY,
                        plane: clickedFromLeft.plane,
                    };
                    host.osrsClient.hoveredTileScreen = {
                        x: scr[0],
                        y: scr[1],
                    };
                }
            }
            try {
                host.osrsClient.menuPinnedEntries = menuEntries.slice();
                host.osrsClient.menuPinnedEntriesVersion++;
            } catch {}
            host.osrsClient.menuEntries = menuEntries.slice();
            shouldFreeze = true;
            simpleEntries = host.buildSimpleMenuEntries(menuEntries, {
                shouldFreeze: true,
                toCssEvent: host.boundToCssEvent,
            });
        }

        host.updateInteractHighlightHoverTarget(simpleEntries);

        // Handle left-click default action via the same menu interface as right-click
        // Skip if menu is open (choose-option.ts handles menu clicks)
        // Skip if click is in a UI region (region-based checks)
        // PERF: Reuse helper method instead of IIFE to avoid per-click function allocation
        const leftClickInUIRegion = leftClicked
            ? host.isMouseInUIRegion(inputManager.leftClickX, inputManager.leftClickY)
            : false;

        // block world interaction when a widget at the click point captures input.
        const hasUIClickTarget = leftClicked
            ? host.osrsClient.isPointOverWidget(inputManager.leftClickX, inputManager.leftClickY)
            : false;
        const widgetMenuOpen = !!(host.canvas as any).__ui?.menu?.open;

        if (
            leftClicked &&
            !leftClickMenuToggle &&
            !host.osrsClient.menuOpen &&
            !widgetMenuOpen &&
            !leftClickInUIRegion &&
            !hasUIClickTarget
        ) {
            const clicked = host.computeTileAt(inputManager.leftClickX, inputManager.leftClickY);
            if (clicked) {
                host.osrsClient.menuTile = clicked;
                host.hoverTileX = clicked.tileX;
                host.hoverTileY = clicked.tileY;
            }
            const defaultEntry = chooseDefaultMenuEntry(simpleEntries, {
                hasSelectedSpell: ClientState.isSpellSelected,
                hasSelectedItem: ClientState.isItemSelected === 1,
            });
            // If an item/spell is selected and the default left-click is not Use/Cast, cancel selection like OSRS.
            const hasSelectedItem = ClientState.isItemSelected === 1;
            const hasSelectedSpell = ClientState.isSpellSelected;
            const act = defaultEntry?.action;

            // A plugin that consumes the click stops this too.
            const before = () => {
                // Main and side modals close when the click lands on the world outside
                // them (OSRS sends IF_CLOSE for it). The click still runs its world
                // action, so a bank can be closed and a tile walked to in one click.
                if (host.osrsClient.hasCloseOnOutsideClickModal()) {
                    host.osrsClient.closeModalInterface();
                }

                // Cancel item selection if action is not Use/Cast
                if (hasSelectedItem && (!act || (act !== MenuAction.Use && act !== MenuAction.Cast))) {
                    host.osrsClient.inventory?.setSelectedSlot?.(null);
                    ClientState.clearItemSelection();
                }

                // Cancel spell selection if action is not Cast (clicking on non-targetable area)
                if (hasSelectedSpell && (!act || act !== MenuAction.Cast)) {
                    host.osrsClient.clearSelectedSpell();
                }
                if (defaultEntry) {
                    host.onInteractHighlightEntryInvoked(defaultEntry, clicked);
                    showTapLabelFor(host, defaultEntry);
                }
            };
            if (defaultEntry) {
                const xy = host.toGLClickXY();
                const idx = defaultEntry.menuStateIndex;
                // For "Walk here", handle directly using clicked tile (menu coords may be stale)
                const isWalk = gameOptionOf(defaultEntry) === "walk here" || act === MenuAction.WalkHere;
                if (isWalk && clicked) {
                    clickMenuEntry(defaultEntry, () => {
                        try {
                            if (isServerConnected()) sendInteractStop();
                        } catch {}
                        menuAction(
                            ((clicked.tileX | 0) - (ClientState.baseX | 0)) | 0,
                            ((clicked.tileY | 0) - (ClientState.baseY | 0)) | 0,
                            MenuOpcode.WalkHere,
                            0,
                            -1,
                            "Walk here",
                            "",
                            xy.sx,
                            xy.sy,
                        );
                        // No client prediction on click - wait for server
                        try {
                            host.spawnClickCross(clicked, xy, "yellow");
                        } catch {}
                    }, xy.sx, xy.sy, before);
                    host.osrsClient.closeMenu();
                } else if (isWalk) {
                    // No tile under the click, such as the void around a dungeon: there is
                    // nowhere to walk, so nothing is sent. Invoking the entry's menu row, which
                    // has no tile, sent INTERACT_STOP and a walk to tile (0,0) (#778).
                    before();
                    host.osrsClient.closeMenu();
                } else if (typeof idx === "number") {
                    try {
                        host.osrsClient.menuState.invoke(idx, xy.sx, xy.sy, {
                            source: "primary",
                            before,
                        });
                    } catch {}
                } else if (typeof defaultEntry.onClick === "function") {
                    try {
                        clickMenuEntry(defaultEntry, () => defaultEntry.onClick!(xy.sx, xy.sy), xy.sx, xy.sy, before);
                    } catch {}
                }
            } else if (filterMinimenuEntries(menuEntries, host.osrsClient.minimenuBlockModes).length > 0) {
                // The game had rows to show and a plugin removed them all, so there is nothing to click.
            } else if (clicked) {
                before();
                host.clearInteractHighlightActiveTarget();
                // Tile highlighting sets walk block mode 4, so a tap marks instead of walking.
                if (host.osrsClient.minimenuBlockModes?.[MINIMENU_BLOCK_WALK] === 0) {
                    host.osrsClient.closeMenu();
                } else try {
                    // Fallback: route like Walk here
                    const sx = inputManager.leftClickX | 0;
                    const sy = inputManager.leftClickY | 0;
                    menuAction(
                        ((clicked.tileX | 0) - (ClientState.baseX | 0)) | 0,
                        ((clicked.tileY | 0) - (ClientState.baseY | 0)) | 0,
                        MenuOpcode.WalkHere,
                        0,
                        -1,
                        "Walk here",
                        "",
                        sx,
                        sy,
                    );
                    // No client prediction on click - wait for server
                    host.spawnClickCross(clicked, { sx, sy }, "yellow");
                } catch {}
            }
            host.osrsClient.menuOpen = false;
            host.osrsClient.menuPinnedEntries = undefined;
            host.osrsClient.menuEntries = [];
            return;
        }

        if (picked) {
            // Only open the world menu for picks over the world. Picks over UI
            // belong to the widget layer (which shows its own menu, falling back
            // to a Cancel-only one); flagging menuOpen here with no entries left
            // an invisible "open" menu that swallowed every left click, and
            // opening a Cancel menu here instead consumed the right-click before
            // the widget layer could build the real widget menu.
            if (!pickOverUi) {
                host.osrsClient.menuOpen = true;
                host.osrsClient.menuOpenedFrame = frameCount;
                const chatLine = pressedMenu ? pressedMenu.chatLine : chatLineEntries(host, pickX, pickY);
                host.osrsClient.menuChatLineEntries = chatLine ? { frame: frameCount, entries: chatLine } : undefined;
            }
        }
        // If a pick event happened, anchor menu to the true click position and compute exact tile at click
        if (picked) {
            const menuAnchor = inputManager.getContextMenuAnchor(pickX, pickY);
            host.osrsClient.menuX = menuAnchor.x;
            host.osrsClient.menuY = menuAnchor.y;
            const clicked = pressedMenu ? pressedMenu.tile : host.computeTileAt(pickX, pickY);
            if (clicked) {
                host.osrsClient.menuTile = clicked;
                // Immediately reflect in hover devoverlay for this frame
                host.hoverTileX = clicked.tileX;
                host.hoverTileY = clicked.tileY;
                const cx = clicked.tileX + 0.5;
                const cy = clicked.tileY + 0.5;
                // Use the clicked plane directly and sample at exact height without promotion
                const clickedPlane = clicked.plane;
                const h = host.sampleHeightAtExactPlane(cx, cy, clickedPlane);
                const scr = host.worldToScreen(cx, h - 0.1, cy);
                if (scr) {
                    host.osrsClient.hoveredTile = {
                        tileX: clicked.tileX,
                        tileY: clicked.tileY,
                        plane: clicked.plane,
                    };
                    host.osrsClient.hoveredTileScreen = {
                        x: scr[0],
                        y: scr[1],
                    };
                }
            }
            // Pin the current entries so moving targets don't change the list while the menu is open
            try {
                host.osrsClient.menuPinnedEntries = menuEntries.slice();
                host.osrsClient.menuPinnedEntriesVersion++;
                host.osrsClient.menuFrozenSimpleEntries = undefined;
                host.osrsClient.menuFrozenSimpleEntriesVersion = 0;
            } catch {}
            inputManager.clearPick();
        } else if (!host.osrsClient.menuOpen) {
            // No pick this frame and menu not open: update hover anchor to follow mouse
            host.osrsClient.menuX = mouseX;
            host.osrsClient.menuY = mouseY;
            host.osrsClient.menuTile = undefined;
        }
        const pinnedActive =
            host.osrsClient.menuOpen &&
            !!host.osrsClient.menuPinnedEntries &&
            host.osrsClient.menuPinnedEntries.length > 0;
        if (pinnedActive && !shouldFreeze && host.osrsClient.menuPinnedEntries) {
            simpleEntries = host.buildSimpleMenuEntries(host.osrsClient.menuPinnedEntries, {
                shouldFreeze: true,
                toCssEvent: host.boundToCssEvent,
            });
            shouldFreeze = true;
        }

        // Handle UI hotkeys in the world interaction pass (ESC selection/menu cancel parity).
        try {
            const im = host.osrsClient.inputManager;
            if (im?.isKeyDownEvent?.("Escape")) {
                let escapeConsumed = false;
                if (ClientState.isItemSelected === 1) {
                    host.osrsClient.inventory?.setSelectedSlot?.(null);
                    ClientState.clearItemSelection();
                    escapeConsumed = true;
                }
                if (ClientState.isSpellSelected) {
                    host.osrsClient.clearSelectedSpell();
                    escapeConsumed = true;
                }
                if (host.osrsClient.menuOpen) {
                    host.osrsClient.closeMenu();
                    escapeConsumed = true;
                }
                if (!escapeConsumed) {
                    const closedGroupId = host.osrsClient.widgetSessionManager?.closeTopModal?.();
                    if (typeof closedGroupId === "number") {
                        escapeConsumed = true;
                    }
                }
            }
        } catch {}

        // Bridge menu entries to the GL UI overlay (Choose Option) so it shows
        // the actual list of options at the cursor/pinned position.
        try {
            const canvas: any = host.app.gl.canvas as any;
            const ui = (canvas.__ui = canvas.__ui || {});
            // Provide a callback so the GL menu can close the world menu when clicking outside
            try {
                ui.closeWorldMenu = () => host.osrsClient.closeMenu();
            } catch {}
            const existing = ui.menu as any;
            // If not in menuOpen state and a map-driven menu is visible, hide it (right-click activation only)
            if (!host.osrsClient.menuOpen) {
                if (existing && existing.source === "map") {
                    existing.open = false;
                }
                return;
            }
            // If a pinned widget-driven menu is open, do not override it with map entries
            if (
                existing &&
                existing.open &&
                existing.follow === false &&
                existing.source === "widgets"
            ) {
                return;
            }
            const worldList = host.osrsClient.menuActiveSimpleEntries.length
                ? host.osrsClient.menuActiveSimpleEntries
                : simpleEntries;
            const chatLine = host.osrsClient.menuChatLineEntries;
            const simpleList =
                chatLine && chatLine.frame === host.osrsClient.menuOpenedFrame && chatLine.entries.length
                    ? [...chatLine.entries, ...worldList]
                    : worldList;
            // menuX/menuY are already in canvas coordinates from InputManager
            const mx = (host.osrsClient.menuX | 0) as number;
            const my = (host.osrsClient.menuY | 0) as number;
            ui.menu = {
                open: simpleList.length > 0,
                follow: false,
                x: mx,
                y: my,
                entries: simpleList,
                source: "map",
                menuState: host.osrsClient.menuState,
                onEntryInvoke: (entry: SimpleMenuEntry) => {
                    host.onInteractHighlightEntryInvoked(entry, host.osrsClient.menuTile);
                },
            };
        } catch {}
    
}
