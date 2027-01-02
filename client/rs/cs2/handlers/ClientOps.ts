/**
 * Client operations: stats, inventory, world info, viewport, camera, settings
 */
import { clearTextMacros, setTextMacro } from "../../font/textTemplates";
import { PostProcessedObjTypeLoader } from "../../config/objtype/ObjTypeLoader";
import {
    ClientState,
    DEFAULT_SCREEN_HEIGHT,
    DEFAULT_SCREEN_WIDTH,
} from "../../../game/ClientState";
import { getClientClock } from "../../../game/TransmitCycles";
import { getRebootTimer } from "../../../network/serverConnection/timing";
import { getSafeAreaBounds } from "../../../common/utils/DeviceUtil";
import { isMobileClient, reportedClientType } from "../ClientType";
import { VARBIT_ROOF_REMOVAL } from "../../../common/vars";
import { MenuTargetType } from "../../MenuEntry";
import { chatHistory } from "../ChatHistory";
import {
    DRAW_NAMES_CLANMATES,
    DRAW_NAMES_FRIENDS,
    DRAW_NAMES_OTHERS,
    DRAW_NAMES_SELF,
    clientDisplayState,
} from "../ClientDisplayState";
import { LOCAL_WORLD } from "../SocialSort";
import { getHoverTarget, getInteractionCanvases, minMenuSnapshot, type MinMenuSnapshot } from "../minimenu";
import { getRootRenderTransform } from "../../../widgets/menu/utils";
import { packWorldMapCoord } from "../../map/WorldMapArea";
import { Opcodes } from "../Opcodes";
import type { HandlerContext, HandlerMap } from "./HandlerTypes";
import { locHighlightKey, type ModelHighlightManager } from "../../../game/highlights/ModelHighlightManager";
import { menuEntryDisplayText } from "../../../ui/menu/menuOptionDisplayText";
import {
    clientOwnedOps,
    npcOpName,
    type ClientOpKind,
} from "../../../game/menu/ClientOwnedOps";
import {
    OSRS_INTERFACE_SCALING_DEFAULT_MOBILE_PERCENT,
    OSRS_INTERFACE_SCALING_DEFAULT_PERCENT,
    OSRS_INTERFACE_SCALING_MAX_PERCENT,
    OSRS_INTERFACE_SCALING_MIN_DESKTOP_PERCENT,
    OSRS_INTERFACE_SCALING_MIN_MOBILE_PERCENT,
} from "../../../ui/UiScale";

const DEVICE_OPTION_INTERFACE_SCALING = 27;
/** The World Switcher (worldswitcher). */
const WORLDSWITCHER_GROUP = 69;
// Fixed layout toplevel (OSRS fixed mode).
const FIXED_GAMEFRAME_ROOT = 548;
const BACKPACK_INVENTORY = 93;
const EQUIPMENT_INVENTORY = 94;
const BOOK_OF_THE_DEAD = 25818;
const ARCANE_GRIMOIRE = 26551;
const SPELL_REQUIREMENT_SCRIPT = 19;

function isMobileUiZoom(ctx: any): boolean {
    const wm = ctx.widgetManager as any;
    return isMobileClient(wm?.rootInterface) || ctx.varManager?.getVarbit(6352) === 1;
}

/**
 * The lowest value the Interface scaling dropdown offers: 100% on desktop and
 * 175% on mobile (cache script 3333).
 */
function getUiZoomMinPercent(ctx: any): number {
    return isMobileUiZoom(ctx)
        ? OSRS_INTERFACE_SCALING_MIN_MOBILE_PERCENT
        : OSRS_INTERFACE_SCALING_MIN_DESKTOP_PERCENT;
}

/**
 * The value the reset control restores: 100% on desktop, but 400% on mobile, as
 * live's mobile client defaults to the high scale (Easter 2026 update). Script 4618
 * likewise replaces a saved mobile scale below 175% with 400%.
 */
function getUiZoomDefaultPercent(ctx: any): number {
    return isMobileUiZoom(ctx)
        ? OSRS_INTERFACE_SCALING_DEFAULT_MOBILE_PERCENT
        : OSRS_INTERFACE_SCALING_DEFAULT_PERCENT;
}

function normalizeUiZoomPercent(percent: number, minPercent: number): number {
    if (!Number.isFinite(percent)) return minPercent;
    return Math.round(Math.max(minPercent, Math.min(OSRS_INTERFACE_SCALING_MAX_PERCENT, percent)));
}

/** Rev 241 translations_set/clear: key -> text. */

/** ^gameoption_chat_timestamps: the mode of setting 119 "Chat timestamps" (0 off, 1 server time, 2 local time). */
const GAMEOPTION_CHAT_TIMESTAMPS = 10;

/** The camera's pitch (0-512) as scripts read it: 128 (level) to 383 (top down). */
function scriptPitchAngle(cameraPitch: number): number {
    const pitch = Math.max(0, Math.min(512, cameraPitch | 0));
    return 128 + Math.floor((pitch * 255) / 512);
}

const IN_INSTANCE_SCRIPT = 1935;

export function registerClientOps(handlers: HandlerMap): void {
    // === Clock ===
    // clientclock returns Client.cycleCntr (20ms cycles)
    handlers.set(Opcodes.CLIENTCLOCK, (ctx) => {
        ctx.pushInt(getClientClock() | 0);
    });

    // === Idle timer ===
    // OSRS uses this for the AFK logout warning (script 5327: logout_timer_notifier).
    // Returns milliseconds remaining until idle logout.
    handlers.set(Opcodes.IDLETIMER_GET, (ctx) => {
        const getRemainingMs = ctx.getIdleTimerRemainingMs;
        if (!getRemainingMs) {
            throw new Error("IDLETIMER_GET requires ctx.getIdleTimerRemainingMs");
        }
        ctx.pushInt(getRemainingMs() | 0);
    });

    // === Stats ===
    handlers.set(Opcodes.STAT, (ctx) => {
        const skillId = ctx.intStack[--ctx.intStackSize];
        const level = ctx.getStatLevel?.(skillId) ?? 1;
        ctx.pushInt(level);
    });

    handlers.set(Opcodes.STAT_BASE, (ctx) => {
        const skillId = ctx.intStack[--ctx.intStackSize];
        const baseLevel = ctx.getStatBase?.(skillId) ?? 1;
        ctx.pushInt(baseLevel);
    });

    handlers.set(Opcodes.STAT_XP, (ctx) => {
        const skillId = ctx.intStack[--ctx.intStackSize];
        const xp = ctx.getStatXp?.(skillId) ?? 0;
        ctx.pushInt(xp);
    });

    handlers.set(Opcodes.STAT_BOOSTED, (ctx) => {
        // Returns the boosted/effective level for a skill (affected by potions/prayers)
        const skillId = ctx.intStack[--ctx.intStackSize];
        // If no boost tracking, return current level as fallback
        const boosted = ctx.getStatBoosted?.(skillId) ?? ctx.getStatLevel?.(skillId) ?? 1;
        ctx.pushInt(boosted);
    });

    // === Inventory ===
    // Common inventory IDs:
    // 93 = Backpack (inventory)
    // 94 = Equipment (worn items)
    // 95 = Bank
    // 90 = Trade offer (INVOTHER uses 90 + 32768 for the counterparty)
    // 516 = Shop
    // etc.
    handlers.set(Opcodes.INV_GETOBJ, (ctx) => {
        const slot = ctx.intStack[--ctx.intStackSize];
        const invId = ctx.intStack[--ctx.intStackSize];
        let itemId = -1;
        const inv = ctx.getInventory(invId);
        if (inv) {
            const item = inv.getSlot(slot);
            if (item) itemId = item.itemId;
        }
        ctx.pushInt(itemId);
    });

    handlers.set(Opcodes.INV_GETNUM, (ctx) => {
        const slot = ctx.intStack[--ctx.intStackSize];
        const invId = ctx.intStack[--ctx.intStackSize];
        let count = 0;
        const inv = ctx.getInventory(invId);
        if (inv) {
            const item = inv.getSlot(slot);
            if (item) count = item.quantity;
        }
        ctx.pushInt(count);
    });

    handlers.set(Opcodes.INV_TOTAL, (ctx) => {
        const itemId = ctx.intStack[--ctx.intStackSize];
        const invId = ctx.intStack[--ctx.intStackSize];
        let total = 0;
        const inv = ctx.getInventory(invId);
        if (inv) {
            total = inv.count(itemId);
        }

        // Match the server thrall requirement: either book counts carried or equipped.
        if (ctx.currentScriptId === SPELL_REQUIREMENT_SCRIPT && invId === BACKPACK_INVENTORY && itemId === BOOK_OF_THE_DEAD) {
            total += inv?.count(ARCANE_GRIMOIRE) ?? 0;
            const equipment = ctx.getInventory(EQUIPMENT_INVENTORY);
            total += (equipment?.count(BOOK_OF_THE_DEAD) ?? 0) + (equipment?.count(ARCANE_GRIMOIRE) ?? 0);
        }
        ctx.pushInt(total);
    });

    handlers.set(Opcodes.INV_SIZE, (ctx) => {
        const invId = ctx.intStack[--ctx.intStackSize];
        const inv = ctx.getInventory(invId);
        let size: number;
        if (inv) {
            // Explicit runtime capacities include custom containers (the legacy shop wire
            // uses 516 with 300 slots, while the native cache's 516 is a 28-slot bag).
            size = inv.capacity;
        } else if (ctx.invTypeLoader) {
            // Interface initialization can precede the first inventory packet. Its slot
            // count must come from the definition even when no live container exists yet.
            size = ctx.invTypeLoader.load(invId).size;
        } else {
            // Legacy caches without inventory definitions retain the common defaults.
            const defaultSizes: Record<number, number> = {
                93: 28, // Backpack
                94: 14, // Equipment (11 slots but indexed 0-13)
                95: 1410, // Bank (bankmain_build uses 1410 indexed slots)
                90: 28, // Trade offer
                516: 300, // Shop
            };
            size = defaultSizes[invId] ?? 0;
        }
        ctx.pushInt(size);
    });

    // INVOTHER operations - query another player's inventory (used in trade, duel, etc.)
    handlers.set(Opcodes.INVOTHER_GETOBJ, (ctx) => {
        const slot = ctx.intStack[--ctx.intStackSize];
        const invId = ctx.intStack[--ctx.intStackSize];
        // Try to get from inventories map - other player's inv may be stored with offset
        const inv = ctx.getInventory(invId + 32768); // OSRS convention for "other" inventories
        if (inv) {
            const item = inv.getSlot(slot);
            ctx.pushInt(item?.itemId ?? -1);
        } else {
            ctx.pushInt(-1);
        }
    });

    handlers.set(Opcodes.INVOTHER_GETNUM, (ctx) => {
        const slot = ctx.intStack[--ctx.intStackSize];
        const invId = ctx.intStack[--ctx.intStackSize];
        const inv = ctx.getInventory(invId + 32768);
        if (inv) {
            const item = inv.getSlot(slot);
            ctx.pushInt(item?.quantity ?? 0);
        } else {
            ctx.pushInt(0);
        }
    });

    handlers.set(Opcodes.INVOTHER_TOTAL, (ctx) => {
        const itemId = ctx.intStack[--ctx.intStackSize];
        const invId = ctx.intStack[--ctx.intStackSize];
        const inv = ctx.getInventory(invId + 32768);
        if (inv) {
            ctx.pushInt(inv.count(itemId));
        } else {
            ctx.pushInt(0);
        }
    });

    // === Coordinates ===
    // COORD returns the local player's current packed coordinate
    // Does NOT pop from stack - returns player position directly
    handlers.set(Opcodes.COORD, (ctx) => {
        // The local player's packed world coordinate, or -1 while there is no local player
        // (before login, between worlds). ctx.getPlayerLocalX/Y already return world tile coords.
        const osrsClient = (ctx.widgetManager as any)?.osrsClient;
        const playerEcs = osrsClient?.playerEcs;
        if (playerEcs?.getIndexForServerId) {
            const index = playerEcs.getIndexForServerId(osrsClient.controlledPlayerServerId);
            if (index === undefined || index < 0) {
                ctx.pushInt(-1);
                return;
            }
        }
        const plane = ctx.getPlayerPlane?.() ?? 0;
        const localX = ctx.getPlayerLocalX?.() ?? 0;
        const localY = ctx.getPlayerLocalY?.() ?? 0;
        const worldX = localX | 0;
        const worldY = localY | 0;
        const packed = (plane << 28) | (worldX << 14) | worldY;
        ctx.pushInt(packed);
    });

    handlers.set(Opcodes.COORDX, (ctx) => {
        const packed = ctx.intStack[--ctx.intStackSize];
        const x = (packed >> 14) & 0x3fff;
        // Script 1935 asks whether the player is in an instance (x 6400 or more, where the real
        // game builds them); the raid's party panel and boss health bar (script 2297) show only
        // then. The Theatre of Blood runs on its own map squares here, so 1935 is told they are one.
        const y = packed & 0x3fff;
        const inTheatre = x >= 3136 && x <= 3391 && y >= 4224 && y <= 4479;
        ctx.pushInt(ctx.currentScriptId === IN_INSTANCE_SCRIPT && inTheatre ? x + 6400 : x);
    });

    handlers.set(Opcodes.COORDY, (ctx) => {
        const packed = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(packed & 0x3fff);
    });

    handlers.set(Opcodes.COORDZ, (ctx) => {
        const packed = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt((packed >> 28) & 0x3);
    });

    handlers.set(Opcodes.MOVECOORD, (ctx) => {
        const y = ctx.intStack[--ctx.intStackSize];
        const plane = ctx.intStack[--ctx.intStackSize];
        const x = ctx.intStack[--ctx.intStackSize];
        const packed = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(packed + ((plane << 28) | (x << 14) | y));
    });

    // === World info ===
    // 301, which every world takes itself to be: the world's own plugins count on it (the dwarf
    // cannon sets mcannon_world to 301 % 128, which the buff bar's script compares with this).
    // The World Switcher's scripts (interface 69) get the number the world list gives the
    // world we are on, which they mark as the current world; 301 while there is no list to say.
    handlers.set(Opcodes.MAP_WORLD, (ctx) => {
        const inWorldSwitcher = (ctx.activeWidget?.groupId ?? -1) === WORLDSWITCHER_GROUP;
        ctx.pushInt((inWorldSwitcher ? ctx.worldList?.currentWorld() : undefined) ?? LOCAL_WORLD);
    });

    handlers.set(Opcodes.MAP_MEMBERS, (ctx) => {
        ctx.pushInt(PostProcessedObjTypeLoader.membersWorld ? 1 : 0);
    });

    handlers.set(Opcodes.STAFFMODLEVEL, (ctx) => {
        ctx.pushInt(0);
    });

    handlers.set(Opcodes.REBOOTTIMER, (ctx) => {
        ctx.pushInt(getRebootTimer());
    });

    handlers.set(Opcodes.PLAYERMOD, (ctx) => {
        ctx.pushInt(0);
    });

    handlers.set(Opcodes.WORLDFLAGS, (ctx) => {
        ctx.pushInt(0);
    });

    handlers.set(Opcodes.RUNENERGY_VISIBLE, (ctx) => {
        // OSRS stores run energy as 0-10000 internally, divides by 100 for display (0-100)
        const energy = ctx.getRunEnergy?.() ?? 10000;
        ctx.pushInt((energy / 100) | 0);
    });

    handlers.set(Opcodes.RUNENERGY, (ctx) => {
        // Raw run energy value (0-10000), not divided
        const energy = ctx.getRunEnergy?.() ?? 10000;
        ctx.pushInt(energy);
    });

    handlers.set(Opcodes.RUNWEIGHT_VISIBLE, (ctx) => {
        // Return player weight in kg (can be negative with weight-reducing items)
        ctx.pushInt(ctx.getWeight?.() ?? 0);
    });

    // === Minimap ===
    handlers.set(Opcodes.MINIMAP_SETZOOMABLE, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] !== 0;
        const setZoomable = ctx.setMinimapZoomable;
        if (!setZoomable) {
            throw new Error("MINIMAP_SETZOOMABLE requires ctx.setMinimapZoomable");
        }
        setZoomable(enabled);
    });

    handlers.set(Opcodes.MINIMAP_SETZOOM, (ctx) => {
        const zoom = ctx.intStack[--ctx.intStackSize];
        const setZoom = ctx.setMinimapZoom;
        if (!setZoom) {
            throw new Error("MINIMAP_SETZOOM requires ctx.setMinimapZoom");
        }
        setZoom(zoom);
    });

    handlers.set(Opcodes.MINIMAP_GETZOOM, (ctx) => {
        const getZoom = ctx.getMinimapZoom;
        if (!getZoom) {
            throw new Error("MINIMAP_GETZOOM requires ctx.getMinimapZoom");
        }
        ctx.pushInt(getZoom() | 0);
    });

    handlers.set(Opcodes.MINIMAP_SETICONZOOMLIMIT, (ctx) => {
        const limit = ctx.intStack[--ctx.intStackSize];
        const setLimit = ctx.setMinimapIconZoomLimit;
        if (!setLimit) {
            throw new Error("MINIMAP_SETICONZOOMLIMIT requires ctx.setMinimapIconZoomLimit");
        }
        setLimit(limit);
    });

    // === Viewport ===
    handlers.set(Opcodes.VIEWPORT_GETEFFECTIVESIZE, (ctx) => {
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        const camera = osrsClient?.camera;
        const vw = ctx.widgetManager.viewportWidget;
        // In OSRS the canvas buffer and widget layout share the same coordinate
        // space, so viewport_geteffectivesize returns values that CS2 scripts can
        // use directly with if_setsize.  Our renderer may use a higher-resolution
        // backing store (HiDPI), so we compute FOV metrics at buffer resolution
        // for correct camera behaviour but return layout-space dimensions to CS2.
        const rendererCanvas = osrsClient?.renderer?.canvas;
        const layoutWidth = Number(ctx.widgetManager.canvasWidth);
        const layoutHeight = Number(ctx.widgetManager.canvasHeight);
        const scaleX =
            rendererCanvas &&
            Number.isFinite(layoutWidth) &&
            layoutWidth > 0 &&
            rendererCanvas.width > 0
                ? rendererCanvas.width / layoutWidth
                : 1;
        const scaleY =
            rendererCanvas &&
            Number.isFinite(layoutHeight) &&
            layoutHeight > 0 &&
            rendererCanvas.height > 0
                ? rendererCanvas.height / layoutHeight
                : 1;
        if (camera && vw) {
            // Compute FOV/clamping at full buffer resolution
            const bufViewportW = Math.max(1, Math.round((vw.width | 0) * scaleX));
            const bufViewportH = Math.max(1, Math.round((vw.height | 0) * scaleY));
            const metrics = camera.computeViewportMetricsForSize(bufViewportW, bufViewportH);
            // Scale the effective dimensions back to layout space for CS2
            const effectiveW = Math.max(1, Math.round(metrics.viewportWidth / scaleX));
            const effectiveH = Math.max(1, Math.round(metrics.viewportHeight / scaleY));
            ctx.pushInt(effectiveW);
            ctx.pushInt(effectiveH);
        } else if (camera && (camera.viewportWidth | 0) > 0 && (camera.viewportHeight | 0) > 0) {
            // No viewport widget: setRootInterface() clears it, so every root swap (the
            // Welcome Screen) lands here. The camera's dimensions are buffer-resolution,
            // so they need the same scale-back as the branch above - handing CS2 raw
            // buffer pixels makes scripts size gameframe containers at 2x on HiDPI.
            ctx.pushInt(Math.max(1, Math.round((camera.viewportWidth | 0) / scaleX)));
            ctx.pushInt(Math.max(1, Math.round((camera.viewportHeight | 0) / scaleY)));
        } else {
            ctx.pushInt(-1);
            ctx.pushInt(-1);
        }
    });

    handlers.set(Opcodes.VIEWPORT_GETZOOM, (ctx) => {
        const range = ctx.getViewportZoomRange();
        ctx.pushInt(range.min);
        ctx.pushInt(range.max);
    });

    handlers.set(Opcodes.VIEWPORT_GETFOV, (ctx) => {
        const values = ctx.getViewportFovValues();
        ctx.pushInt(values.low);
        ctx.pushInt(values.high);
    });

    handlers.set(Opcodes.VIEWPORT_SETZOOM, (ctx) => {
        const max = ctx.popInt();
        const min = ctx.popInt();
        ctx.setViewportZoomRange(min, max);
    });

    handlers.set(Opcodes.VIEWPORT_SETFOV, (ctx) => {
        const high = ctx.popInt();
        const low = ctx.popInt();
        ctx.setViewportFovValues(low, high);
    });

    handlers.set(Opcodes.VIEWPORT_CLAMPFOV, (ctx) => {
        // viewport_clampfov(fovClampMin, fovClampMax, zoomClampMin, zoomClampMax)
        // Sets the FOV and zoom clamp values for the camera
        const zoomClampMax = ctx.intStack[--ctx.intStackSize];
        const zoomClampMin = ctx.intStack[--ctx.intStackSize];
        const fovClampMax = ctx.intStack[--ctx.intStackSize];
        const fovClampMin = ctx.intStack[--ctx.intStackSize];
        ctx.setViewportClampFov?.(fovClampMin, fovClampMax, zoomClampMin, zoomClampMax);
    });

    handlers.set(Opcodes.UIZOOM_SET, (ctx) => {
        const minPercent = getUiZoomMinPercent(ctx);
        const percent = normalizeUiZoomPercent(ctx.intStack[--ctx.intStackSize], minPercent);
        ctx.setDeviceOption?.(DEVICE_OPTION_INTERFACE_SCALING, percent);
    });

    handlers.set(Opcodes.UIZOOM_GET, (ctx) => {
        const minPercent = getUiZoomMinPercent(ctx);
        const percent = ctx.getDeviceOption?.(DEVICE_OPTION_INTERFACE_SCALING) ?? minPercent;
        ctx.pushInt(normalizeUiZoomPercent(percent, minPercent));
    });

    handlers.set(Opcodes.UIZOOM_RESET, (ctx) => {
        ctx.setDeviceOption?.(DEVICE_OPTION_INTERFACE_SCALING, getUiZoomDefaultPercent(ctx));
    });

    handlers.set(Opcodes.UIZOOM_GETDEFAULT, (ctx) => {
        ctx.pushInt(getUiZoomDefaultPercent(ctx));
    });

    // === Canvas/Window ===
    handlers.set(Opcodes.GETCANVASSIZE, (ctx) => {
        const canvasWidth = ctx.canvasWidth ?? DEFAULT_SCREEN_WIDTH;
        const canvasHeight = ctx.canvasHeight ?? DEFAULT_SCREEN_HEIGHT;
        ctx.pushInt(canvasWidth);
        ctx.pushInt(canvasHeight);
    });

    handlers.set(Opcodes.GETWINDOWMODE, (ctx) => {
        // Fixed mode is a property of the active gameframe, so the root wins over
        // the local preference (the settings layout dropdown reads this back).
        const root = (ctx.widgetManager as any)?.rootInterface;
        if (root === FIXED_GAMEFRAME_ROOT) {
            ctx.pushInt(1);
            return;
        }
        const mode = ctx.windowMode ?? 2;
        ctx.pushInt(mode);
    });

    handlers.set(Opcodes.SETWINDOWMODE, (ctx) => {
        const mode = ctx.intStack[--ctx.intStackSize];
        ctx.setWindowMode?.(mode);
    });

    handlers.set(Opcodes.GETDEFAULTWINDOWMODE, (ctx) => {
        ctx.pushInt(2);
    });

    handlers.set(Opcodes.SETDEFAULTWINDOWMODE, (ctx) => {
        ctx.intStackSize--; // pop mode
    });

    // === Camera ===
    // cam_forceangle / cam_getangle_xa: scripts see the pitch as 128 (level) to 383 (top down);
    // the camera keeps it as 0-512. A script that reads the pitch and writes it straight back
    // (the compass's "Look North") must leave it where it was, so writing the angle the camera
    // already reports does not move it, and any other angle becomes a pitch that reads back as
    // that same angle.
    handlers.set(Opcodes.CAM_FORCEANGLE, (ctx) => {
        ctx.intStackSize -= 2;
        const camAngleX = ctx.intStack[ctx.intStackSize] | 0;
        const camAngleY = ctx.intStack[ctx.intStackSize + 1] | 0;
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        const camera = osrsClient?.camera;
        if (!camera) return;
        // A scripted shot (cam_moveto, cam_lookat, ...) locks the camera: the script's angle is
        // ignored until cam_reset, as natively.
        if (camera.isScripted?.()) return;
        const clampedCamAngleX = Math.max(128, Math.min(383, camAngleX));
        if (clampedCamAngleX !== scriptPitchAngle(camera.pitch)) {
            const pitch = Math.max(0, Math.min(512, Math.ceil(((clampedCamAngleX - 128) * 512) / 255)));
            camera.snapToPitch(pitch);
        }
        camera.snapToYaw(camAngleY & 2047);
    });

    handlers.set(Opcodes.CAM_GETANGLE_XA, (ctx) => {
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        const camera = osrsClient?.camera;
        ctx.pushInt(camera ? scriptPitchAngle(camera.pitch) : 128);
    });

    handlers.set(Opcodes.CAM_GETANGLE_YA, (ctx) => {
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        const camera = osrsClient?.camera;
        ctx.pushInt(camera ? (camera.yaw | 0) & 2047 : 0);
    });

    handlers.set(Opcodes.CAM_SETFOLLOWHEIGHT, (ctx) => {
        let followHeight = ctx.intStack[--ctx.intStackSize] | 0;
        if (followHeight < 0) {
            followHeight = 0;
        }
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient) {
            osrsClient.camFollowHeight = followHeight;
        }
    });

    handlers.set(Opcodes.CAM_GETFOLLOWHEIGHT, (ctx) => {
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        const followHeight = osrsClient ? osrsClient.camFollowHeight | 0 : 50;
        ctx.pushInt(followHeight);
    });

    // === Client type ===
    // DEBUG: Track mobile/client type queries - log once
    let loggedOnMobile = false;
    let loggedClientType = false;
    // osm_simulate varbit (6352) allows desktop clients to simulate mobile mode
    const OSM_SIMULATE_VARBIT = 6352;
    handlers.set(Opcodes.ON_MOBILE, (ctx) => {
        // [proc,on_mobile] checks:
        // 1. %osm_simulate = 1 (desktop mobile simulation)
        // 2. clienttype = 7 (mobile client type)
        // 3. on_mobile opcode (mobile layout check)
        const wm = ctx.widgetManager as any;

        // Check osm_simulate varbit for desktop mobile simulation
        const osmSimulate = ctx.varManager?.getVarbit(OSM_SIMULATE_VARBIT) ?? 0;

        const result = osmSimulate === 1 || isMobileClient(wm?.rootInterface) ? 1 : 0;
        if (!loggedOnMobile) {
            loggedOnMobile = true;
            console.log(
                `[ON_MOBILE] result=${result} (osmSimulate=${osmSimulate}, rootInterface=${wm?.rootInterface}, isMobileClient=${isMobileClient(wm?.rootInterface)})`,
            );
        }
        ctx.pushInt(result);
    });

    handlers.set(Opcodes.CLIENTTYPE, (ctx) => {
        // Client type constants:
        // 1 = desktop (standard Java client)
        // 2 = android
        // 3 = ios
        // 4 = enhanced (RuneLite/C++ client)
        // 5 = mac
        // 7 = mobile (generic - used by ~on_mobile proc)
        // 10 = steam/enhanced variant
        // Return 7 (mobile) on the mobile layout, 10 otherwise; see rs/cs2/ClientType.ts.
        // [proc,on_mobile] checks `clienttype = 7` as one condition.
        const wm = ctx.widgetManager as any;
        const result = reportedClientType(wm?.rootInterface);
        if (!loggedClientType) {
            loggedClientType = true;
            console.log(
                `[CLIENTTYPE] result=${result} (rootInterface=${wm?.rootInterface}, isMobileClient=${isMobileClient(wm?.rootInterface)})`,
            );
        }
        ctx.pushInt(result);
    });

    // === Mobile keyboard ===
    handlers.set(Opcodes.MOBILE_KEYBOARDHIDE, (ctx) => {
        ctx.hideMobileKeyboard?.();
    });

    // MOBILE_KEYBOARDSHOW (6522, mobile_keyboardshowstring) - Shows the mobile keyboard for a line of text
    // Stack: pops 1 string (the line as it is) and 2 ints (its maximum length, then one revision 243 added)
    handlers.set(Opcodes.MOBILE_KEYBOARDSHOW, (ctx) => {
        const text = String(ctx.stringStack[--ctx.stringStackSize] ?? "");
        ctx.intStackSize -= 2;
        ctx.showMobileKeyboard?.(text);
    });

    // MOBILE_KEYBOARDSHOW2 (6523) - The same for a number, such as an amount
    // Stack: pops 1 string and 1 int (as 6522)
    handlers.set(Opcodes.MOBILE_KEYBOARDSHOW2, (ctx) => {
        const text = String(ctx.stringStack[--ctx.stringStackSize] ?? "");
        ctx.intStackSize--;
        ctx.showMobileKeyboard?.(text);
    });

    handlers.set(Opcodes.MOBILE_SETFPS, (ctx) => {
        // Historically a no-op (stack pop only). Applying the script value caps desktop
        // at ~20 FPS after login. Keep mobile battery caps via explicit UI later if needed.
        ctx.intStackSize--;
    });

    handlers.set(Opcodes.MOBILE_OPENSTORE, (ctx) => {});

    handlers.set(Opcodes.MOBILE_OPENSTORECATEGORY, (ctx) => {
        ctx.intStackSize -= 2;
    });

    handlers.set(Opcodes.MOBILE_BATTERYLEVEL, (ctx) => {
        ctx.pushInt(100);
    });

    handlers.set(Opcodes.MOBILE_BATTERYCHARGING, (ctx) => {
        ctx.pushInt(1);
    });

    handlers.set(Opcodes.MOBILE_WIFIAVAILABLE, (ctx) => {
        ctx.pushInt(1);
    });

    // === Keyboard state ===
    handlers.set(Opcodes.KEYHELD, (ctx) => {
        const keyCode = ctx.intStack[--ctx.intStackSize];
        // Check if key is currently held - delegate to input manager
        const held = ctx.inputManager?.isKeyHeld?.(keyCode) ?? false;
        ctx.pushInt(held ? 1 : 0);
    });

    handlers.set(Opcodes.KEYPRESSED, (ctx) => {
        const keyCode = ctx.intStack[--ctx.intStackSize];
        // Check if key was pressed this frame - delegate to input manager
        const pressed = ctx.inputManager?.wasKeyPressed?.(keyCode) ?? false;
        ctx.pushInt(pressed ? 1 : 0);
    });

    // === Settings ===
    handlers.set(Opcodes.MOUSECAM, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        // Set mouse camera enabled/disabled (used by %mousecam_disabled varbit)
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient) {
            osrsClient.mouseCamEnabled = enabled;
        }
    });

    handlers.set(Opcodes.SETTAPTODROP, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient?.settings) osrsClient.settings.tapToDrop = enabled;
    });

    handlers.set(Opcodes.GETTAPTODROP, (ctx) => {
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        ctx.pushInt(osrsClient?.settings?.tapToDrop ? 1 : 0);
    });

    handlers.set(Opcodes.SETSHIFTCLICKDROP, (ctx) => {
        ClientState.shiftClickDrop = ctx.intStack[--ctx.intStackSize] === 1;
    });

    handlers.set(Opcodes.SETREMOVEROOFS, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient?.setRoofsHidden) {
            osrsClient.setRoofsHidden(enabled);
        }
        try {
            ctx.varManager?.setVarbit?.(VARBIT_ROOF_REMOVAL, enabled ? 1 : 0);
        } catch {
            /* varManager optional on some hosts */
        }
    });

    handlers.set(Opcodes.GETREMOVEROOFS, (ctx) => {
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        const hidden = osrsClient?.roofsHidden === true;
        ctx.pushInt(hidden ? 1 : 0);
    });

    handlers.set(Opcodes.RENDERSELF, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient) {
            osrsClient.renderSelf = enabled;
        }
    });

    // Mobile feedback sprite configuration
    // setfeedbacksprite(graphic, circle): what a click shows. Desktop passes the cross, 299 and -1;
    // mobile passes a circle and 1 (script 5965).
    handlers.set(Opcodes.SETFEEDBACKSPRITE, (ctx) => {
        const circle = ctx.popInt() === 1;
        const sprite = ctx.popInt();
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient) osrsClient.clickFeedback = { sprite, circle };
    });

    // setfeedbackshowpopuptext(enabled) - enables/disables popup text on feedback (mobile)
    handlers.set(Opcodes.SETFEEDBACKSHOWPOPUPTEXT, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient) {
            osrsClient.feedbackShowPopupText = enabled;
        }
    });

    handlers.set(Opcodes.SETFOLLOWEROPSLOWPRIORITY, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        ClientState.followerOpsLowPriority = enabled;
    });

    handlers.set(Opcodes.SETSHOWMOUSEOVERTEXT, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        // Store the flag on OsrsClient (accessed via widgetManager.osrsClient)
        const osrsClient = (ctx.widgetManager as any).osrsClient;
        if (osrsClient) {
            osrsClient.showMouseOverText = enabled;
        }
    });

    // setshowmousecross: a top-level layout can turn the click cross off (scripts 901 / 907).
    handlers.set(Opcodes.SETSHOWMOUSECROSS, (ctx) => {
        ClientState.showMouseCross = ctx.intStack[--ctx.intStackSize] === 1;
    });

    // setdrawplayernames_friends / _clanmates / _others / _self (3120-3123): each turns one group
    // of players' overhead names on or off; resetdrawplayernames (3124) turns them all off.
    const drawNameBits: [opcode: number, bit: number][] = [
        [3120, DRAW_NAMES_FRIENDS],
        [3121, DRAW_NAMES_CLANMATES],
        [3122, DRAW_NAMES_OTHERS],
        [3123, DRAW_NAMES_SELF],
    ];
    for (const [opcode, bit] of drawNameBits) {
        handlers.set(opcode, (ctx) => {
            if (ctx.intStack[--ctx.intStackSize] === 1) clientDisplayState.drawPlayerNames |= bit;
            else clientDisplayState.drawPlayerNames &= ~bit;
        });
    }
    handlers.set(3124, () => {
        clientDisplayState.drawPlayerNames = 0;
    });

    // setfreecamspeed(speed, slowed speed) (3129).
    handlers.set(3129, (ctx) => {
        ctx.intStackSize -= 2;
        clientDisplayState.freeCamSpeed = ctx.intStack[ctx.intStackSize] | 0;
        clientDisplayState.freeCamSlowSpeed = ctx.intStack[ctx.intStackSize + 1] | 0;
    });

    // setantidrag / getantidrag (3183 / 3184). The inventory scripts set the extra hold; item
    // drags also read the Anti Drag varbits, so a script that only stores it still takes effect.
    handlers.set(3183, (ctx) => {
        clientDisplayState.antiDrag = ctx.intStack[--ctx.intStackSize] | 0;
    });
    handlers.set(3184, (ctx) => {
        ctx.pushInt(clientDisplayState.antiDrag | 0);
    });

    // platformtype (6527): 0 on desktop.
    handlers.set(6527, (ctx) => {
        ctx.pushInt(clientDisplayState.platformType);
    });

    handlers.set(Opcodes.SETSHOWLOADINGMESSAGES, (ctx) => {
        ctx.intStackSize--; // pop enabled
    });

    // Widget shortcut scope is independent of chatbox count/name input dialogs.
    handlers.set(Opcodes.SETKEYINPUTMODE_COMPONENT, (ctx) => {
        ctx.cs2Vm.widgetKeyInputMode = 3;
        ctx.cs2Vm.widgetKeyInputTarget = ctx.intStack[--ctx.intStackSize];
    });
    handlers.set(Opcodes.SETKEYINPUTMODE_INTERFACE, (ctx) => {
        ctx.cs2Vm.widgetKeyInputMode = 2;
        ctx.cs2Vm.widgetKeyInputTarget = ctx.intStack[--ctx.intStackSize];
    });
    handlers.set(Opcodes.SETKEYINPUTMODE_ALL, (ctx) => {
        ctx.cs2Vm.widgetKeyInputMode = 0;
    });
    handlers.set(Opcodes.SETKEYINPUTMODE_NONE, (ctx) => {
        ctx.cs2Vm.widgetKeyInputMode = 1;
    });
    handlers.set(Opcodes.SETKEYINPUTMODE_ACTIVECOMPONENT, (ctx, intOp) => {
        const widget = intOp === 1 ? ctx.dotWidget : ctx.activeWidget;
        ctx.cs2Vm.widgetKeyInputMode = 3;
        ctx.cs2Vm.widgetKeyInputTarget = widget
            ? (widget.fileId === -1 ? widget.parentUid ?? widget.uid : widget.uid) : -1;
    });

    handlers.set(Opcodes.SETHIDEUSERNAME, (ctx) => {
        ctx.intStackSize--; // pop enabled
    });

    handlers.set(Opcodes.GETHIDEUSERNAME, (ctx) => {
        ctx.pushInt(0);
    });

    handlers.set(Opcodes.SETREMEMBERUSERNAME, (ctx) => {
        ctx.intStackSize--; // pop enabled
    });

    handlers.set(Opcodes.GETREMEMBERUSERNAME, (ctx) => {
        ctx.pushInt(1);
    });

    handlers.set(Opcodes.SHOW_IOS_REVIEW, () => {
        // No-op
    });

    // === Mouse position ===
    // returns mouse position in widget-logical coordinates.
    // InputManager coordinates are in canvas-buffer space. CS2 scripts (the mouseover
    // tooltip, drag previews) want widget-layout space. Fixed mode letterboxes the gameframe
    // (a scale plus an offset, recorded on the root by fitWidgetToBounds), so the pointer goes
    // back through that transform, as widget clicks and menus already do. Without one, the
    // buffer-to-layout ratio.
    const mouseLayoutPosition = (ctx: any, axis: "x" | "y"): number => {
        const widgetManager = ctx.widgetManager as any;
        const osrsClient = widgetManager?.osrsClient;
        const mouse = axis === "x" ? osrsClient?.inputManager?.mouseX : osrsClient?.inputManager?.mouseY;
        if (typeof mouse !== "number") return -1;
        const root = widgetManager?.getAllGroupRoots?.(widgetManager.rootInterface)?.[0];
        const recorded = Number(axis === "x" ? root?.__widgetRenderScaleX : root?.__widgetRenderScaleY);
        if (Number.isFinite(recorded) && recorded > 0) {
            const transform = getRootRenderTransform(root);
            return axis === "x"
                ? Math.floor((mouse - transform.offsetX) / transform.scaleX)
                : Math.floor((mouse - transform.offsetY) / transform.scaleY);
        }
        const layout = (axis === "x" ? widgetManager?.canvasWidth : widgetManager?.canvasHeight) ?? 0;
        const canvas = osrsClient?.renderer?.canvas;
        const buffer: number = (axis === "x" ? canvas?.width : canvas?.height) ?? layout;
        const scale = layout > 0 && buffer > 0 ? buffer / layout : 1;
        return scale > 1 ? Math.round(mouse / scale) : mouse | 0;
    };
    handlers.set(Opcodes.MOUSE_GETX, (ctx) => ctx.pushInt(mouseLayoutPosition(ctx, "x")));
    handlers.set(Opcodes.MOUSE_GETY, (ctx) => ctx.pushInt(mouseLayoutPosition(ctx, "y")));

    const consumeHighlightSetup = (ctx: any) => {
        ctx.intStackSize -= 5;
    };
    const consumeHighlightInt2 = (ctx: any) => {
        ctx.intStackSize -= 2;
    };

    const npcHighlights = (ctx: HandlerContext) =>
        (ctx.widgetManager?.osrsClient?.modelHighlightManager as ModelHighlightManager | undefined)?.npc;
    handlers.set(Opcodes.HIGHLIGHT_NPC_SETUP, (ctx) => {
        const flags = ctx.popInt();
        const alpha = ctx.popInt();
        const width = ctx.popInt();
        const color = ctx.popInt();
        const slot = ctx.popInt();
        npcHighlights(ctx)?.configure(slot, color, width, alpha, flags);
    });
    for (const op of [Opcodes.HIGHLIGHT_NPC_ON, Opcodes.HIGHLIGHT_NPC_OFF, Opcodes.HIGHLIGHT_NPC_GET]) {
        handlers.set(op, (ctx) => {
            const slot = ctx.popInt();
            ctx.popInt(); // creation cycle: tags are keyed by the NPC uid for this session
            const uid = ctx.popInt();
            const store = npcHighlights(ctx);
            if (op === Opcodes.HIGHLIGHT_NPC_GET) ctx.pushInt(store?.has(slot, uid, 0) ? 1 : 0);
            else store?.set(slot, uid, 0, op === Opcodes.HIGHLIGHT_NPC_ON);
        });
    }
    handlers.set(Opcodes.HIGHLIGHT_NPC_CLEAR, (ctx) => {
        npcHighlights(ctx)?.clear(ctx.popInt());
    });
    const modelHighlightOps = [
        ["npcType", Opcodes.HIGHLIGHT_NPCTYPE_SETUP, Opcodes.HIGHLIGHT_NPCTYPE_ON, Opcodes.HIGHLIGHT_NPCTYPE_OFF, Opcodes.HIGHLIGHT_NPCTYPE_GET, Opcodes.HIGHLIGHT_NPCTYPE_CLEAR],
        ["loc", Opcodes.HIGHLIGHT_LOC_SETUP, Opcodes.HIGHLIGHT_LOC_ON, Opcodes.HIGHLIGHT_LOC_OFF, Opcodes.HIGHLIGHT_LOC_GET, Opcodes.HIGHLIGHT_LOC_CLEAR],
        ["locType", Opcodes.HIGHLIGHT_LOCTYPE_SETUP, Opcodes.HIGHLIGHT_LOCTYPE_ON, Opcodes.HIGHLIGHT_LOCTYPE_OFF, Opcodes.HIGHLIGHT_LOCTYPE_GET, Opcodes.HIGHLIGHT_LOCTYPE_CLEAR],
        ["obj", Opcodes.HIGHLIGHT_OBJ_SETUP, Opcodes.HIGHLIGHT_OBJ_ON, Opcodes.HIGHLIGHT_OBJ_OFF, Opcodes.HIGHLIGHT_OBJ_GET, Opcodes.HIGHLIGHT_OBJ_CLEAR],
    ] as const;
    for (const [kind, setup, on, off, get, clear] of modelHighlightOps) {
        const highlights = (ctx: HandlerContext) =>
            (ctx.widgetManager?.osrsClient?.modelHighlightManager as ModelHighlightManager | undefined)?.[kind];
        handlers.set(setup, (ctx) => {
            const flags = ctx.popInt();
            const alpha = ctx.popInt();
            const width = ctx.popInt();
            const color = ctx.popInt();
            const slot = ctx.popInt();
            highlights(ctx)?.configure(slot, color, width, alpha, flags);
        });

        for (const op of [on, off, get]) {
            handlers.set(op, (ctx) => {
                const placed = kind === "loc" || kind === "obj";
                const group = placed ? ctx.popInt() : 0;
                const slot = ctx.popInt();
                const coord = placed ? ctx.popInt() : -1;
                const id = ctx.popInt();
                const target = placed ? locHighlightKey(id, coord) : id;
                const store = highlights(ctx);
                if (op === get) ctx.pushInt(store?.has(slot, target, group) ? 1 : 0);
                else store?.set(slot, target, group, op === on);
            });
        }
        handlers.set(clear, (ctx) => {
            const slot = ctx.popInt();
            highlights(ctx)?.clear(slot);
        });
    }

    handlers.set(Opcodes.HIGHLIGHT_OBJTYPE_SETUP, consumeHighlightSetup);
    handlers.set(Opcodes.HIGHLIGHT_OBJTYPE_ON, consumeHighlightInt2);
    handlers.set(Opcodes.HIGHLIGHT_OBJTYPE_OFF, consumeHighlightInt2);
    handlers.set(Opcodes.HIGHLIGHT_OBJTYPE_GET, (ctx) => {
        consumeHighlightInt2(ctx);
        ctx.pushInt(0);
    });
    const playerHighlights = (ctx: HandlerContext) =>
        (ctx.widgetManager?.osrsClient?.modelHighlightManager as ModelHighlightManager | undefined)?.player;
    handlers.set(Opcodes.HIGHLIGHT_PLAYER_SETUP, (ctx) => {
        const flags = ctx.popInt();
        const alpha = ctx.popInt();
        const width = ctx.popInt();
        const color = ctx.popInt();
        const slot = ctx.popInt();
        playerHighlights(ctx)?.configure(slot, color, width, alpha, flags);
    });
    for (const op of [Opcodes.HIGHLIGHT_PLAYER_ON, Opcodes.HIGHLIGHT_PLAYER_OFF, Opcodes.HIGHLIGHT_PLAYER_GET]) {
        handlers.set(op, (ctx) => {
            const slot = ctx.popInt();
            const name = String(ctx.popString() ?? "");
            const store = playerHighlights(ctx);
            if (op === Opcodes.HIGHLIGHT_PLAYER_GET) ctx.pushInt(store?.has(slot, name, 0) ? 1 : 0);
            else store?.set(slot, name, 0, op === Opcodes.HIGHLIGHT_PLAYER_ON);
        });
    }

    handlers.set(Opcodes.HIGHLIGHT_PLAYER_CLEAR, (ctx) => {
        const slot = ctx.popInt();
        playerHighlights(ctx)?.clear(slot);
    });
    handlers.set(Opcodes.HIGHLIGHT_TILE_SETUP, (ctx) => {
        const flags = ctx.popInt();
        const alphaPercent = ctx.popInt();
        const thickness = ctx.popInt();
        const rawColor = ctx.popInt();
        const slot = ctx.popInt();
        ctx.configureTileHighlight(
            slot,
            rawColor >= 0 ? rawColor : undefined,
            thickness,
            alphaPercent,
            flags,
        );
    });

    handlers.set(Opcodes.HIGHLIGHT_TILE_ON, (ctx) => {
        const group = ctx.popInt();
        const slot = ctx.popInt();
        const coordPacked = ctx.popInt();
        ctx.setTileHighlight(coordPacked, slot, group);
    });

    handlers.set(Opcodes.HIGHLIGHT_TILE_OFF, (ctx) => {
        const group = ctx.popInt();
        const slot = ctx.popInt();
        const coordPacked = ctx.popInt();
        ctx.removeTileHighlight(coordPacked, slot, group);
    });

    handlers.set(Opcodes.HIGHLIGHT_TILE_GET, (ctx) => {
        const group = ctx.popInt();
        const slot = ctx.popInt();
        const coordPacked = ctx.popInt();
        ctx.pushInt(ctx.hasTileHighlight(coordPacked, slot, group) ? 1 : 0);
    });

    handlers.set(Opcodes.HIGHLIGHT_TILE_CLEAR, (ctx) => {
        const slot = ctx.popInt();
        ctx.clearTileHighlights(slot);
    });

    const groupHighlights = (ctx: HandlerContext) =>
        (ctx.widgetManager?.osrsClient?.modelHighlightManager as ModelHighlightManager | undefined)?.group;
    handlers.set(Opcodes.HIGHLIGHT_GROUP_SETUP, (ctx) => {
        const flags = ctx.popInt();
        const alpha = ctx.popInt();
        const width = ctx.popInt();
        const color = ctx.popInt();
        const slot = ctx.popInt();
        groupHighlights(ctx)?.configure(slot, color, width, alpha, flags);
    });
    for (const op of [Opcodes.HIGHLIGHT_GROUP_ON, Opcodes.HIGHLIGHT_GROUP_OFF, Opcodes.HIGHLIGHT_GROUP_GET]) {
        handlers.set(op, (ctx) => {
            const slot = ctx.popInt();
            const name = String(ctx.popString() ?? "");
            const store = groupHighlights(ctx);
            if (op === Opcodes.HIGHLIGHT_GROUP_GET) ctx.pushInt(store?.has(slot, name, 0) ? 1 : 0);
            else store?.set(slot, name, 0, op === Opcodes.HIGHLIGHT_GROUP_ON);
        });
    }
    handlers.set(Opcodes.HIGHLIGHT_GROUP_CLEAR, (ctx) => {
        groupHighlights(ctx)?.clear(ctx.popInt());
    });

    const entityOverlays = (ctx: HandlerContext) =>
        (ctx.widgetManager as any)?.osrsClient?.entityOverlayManager as
            | {
                createNpc(uid: number, overlayType: number, widgets?: any): number;
                getNpc(uid: number): number;
                deleteNpc(uid: number, widgets?: any): void;
                createPlayer(index: number, overlayType: number, widgets?: any): number;
                deletePlayer(index: number, widgets?: any): void;
            }
            | undefined;
    handlers.set(7200, (ctx) => {
        ctx.popInt();
        ctx.popInt();
        ctx.popInt();
        const overlayType = ctx.popInt();
        const first = ctx.popInt();
        // Script 6695 pushes constants, then creates the overlay for the NPC being tagged.
        const uid = clientOwnedOps.npcTarget?.uid ?? first;
        ctx.pushInt(entityOverlays(ctx)?.createNpc(uid, overlayType, ctx.widgetManager) ?? -1);
    });
    handlers.set(7205, (ctx) => {
        ctx.pushInt(entityOverlays(ctx)?.getNpc(ctx.popInt()) ?? -1);
    });
    handlers.set(7210, (ctx) => {
        entityOverlays(ctx)?.deleteNpc(ctx.popInt(), ctx.widgetManager);
    });
    // entityoverlay_create_player and _delete_player: the tap scripts hang their timer on the first one.
    handlers.set(7203, (ctx) => {
        ctx.popInt();
        ctx.popInt();
        ctx.popInt();
        const overlayType = ctx.popInt();
        const index = ctx.popInt();
        ctx.pushInt(entityOverlays(ctx)?.createPlayer(index, overlayType, ctx.widgetManager) ?? -1);
    });
    handlers.set(7213, (ctx) => {
        const index = ctx.popInt();
        entityOverlays(ctx)?.deletePlayer(index, ctx.widgetManager);
    });

    const currentNpcTarget = () => clientOwnedOps.npcTarget;
    handlers.set(Opcodes.CLIENTOP_TARGET_NPC_NAME, (ctx) => {
        ctx.pushString(currentNpcTarget()?.name ?? "");
    });
    handlers.set(Opcodes.CLIENTOP_TARGET_NPC_UID, (ctx) => {
        ctx.pushInt(currentNpcTarget()?.uid ?? -1);
    });
    handlers.set(Opcodes.CLIENTOP_TARGET_NPC_CREATIONCYCLE, (ctx) => {
        ctx.pushInt(currentNpcTarget()?.creationCycle ?? -1);
    });
    handlers.set(Opcodes.CLIENTOP_TARGET_NPC_TYPE, (ctx) => {
        ctx.pushInt(currentNpcTarget()?.typeId ?? -1);
    });
    handlers.set(Opcodes.CLIENTOP_TARGET_LOC_COORD, (ctx) => ctx.pushInt(clientOwnedOps.locTarget?.packed ?? -1));
    handlers.set(Opcodes.CLIENTOP_TARGET_LOC_TYPE, (ctx) => ctx.pushInt(clientOwnedOps.locTarget?.typeId ?? -1));
    handlers.set(Opcodes.CLIENTOP_TARGET_OBJ_COORD, (ctx) => ctx.pushInt(clientOwnedOps.objTarget?.packed ?? -1));
    handlers.set(Opcodes.CLIENTOP_TARGET_OBJ_TYPE, (ctx) => ctx.pushInt(clientOwnedOps.objTarget?.typeId ?? -1));
    handlers.set(Opcodes.PLAYER_NAME, (ctx) => ctx.pushString(clientOwnedOps.playerTarget?.name ?? ""));
    handlers.set(Opcodes.CLIENTOP_TARGET_TILE_COORD, (ctx) => {
        ctx.pushInt(clientOwnedOps.tileTarget?.packed ?? -1);
    });
    // The route is what the drawn player still has to walk, the newest tile first: where the server has them.
    const ownTile = (ctx: any): { tileX: number; tileY: number } | undefined => getOsrsClient(ctx)?.getControlledPlayerMovementTile?.();
    handlers.set(Opcodes.P_ROUTELENGTH, (ctx) => {
        const tile = ownTile(ctx);
        ctx.pushInt(tile && (tile.tileX !== ctx.getPlayerLocalX?.() || tile.tileY !== ctx.getPlayerLocalY?.()) ? 1 : 0);
    });
    handlers.set(Opcodes.P_ROUTE, (ctx) => {
        const tile = ctx.popInt() === 0 ? ownTile(ctx) : undefined;
        ctx.pushInt(tile ? packWorldMapCoord({ x: tile.tileX, y: tile.tileY, plane: ctx.getPlayerPlane?.() ?? 0 }) : -1);
    });
    handlers.set(Opcodes.DESTINATIONCOORD, (ctx) => {
        const { destinationWorldX: x, destinationWorldY: y, plane } = ClientState;
        ctx.pushInt(x > 0 && y > 0 ? packWorldMapCoord({ x, y, plane }) : -1);
    });
    handlers.set(Opcodes.NC_GETOPBASE, (ctx) => {
        ctx.popInt();
        ctx.popInt();
        const npcId = ctx.popInt();
        ctx.pushString(ctx.npcTypeLoader?.load(npcId)?.name ?? "");
    });
    handlers.set(Opcodes.NC_GETOP, (ctx) => {
        ctx.popInt();
        const opIndex = ctx.popInt();
        const npcId = ctx.popInt();
        ctx.pushString(npcOpName(ctx.npcTypeLoader?.load(npcId), opIndex, ctx.varManager));
    });

    const getOsrsClient = (ctx: any): any => (ctx?.widgetManager as any)?.osrsClient;

    const getMinMenuSnapshot = (ctx: any): MinMenuSnapshot => minMenuSnapshot(getOsrsClient(ctx));

    const getMinMenuEntryType = (entry: any): number => {
        const targetType =
            typeof entry?.targetType === "number" ? entry.targetType | 0 : MenuTargetType.NONE;
        switch (targetType) {
            case MenuTargetType.NPC:
                return 2;
            case MenuTargetType.LOC:
                return 3;
            case MenuTargetType.OBJ:
                return 4;
            case MenuTargetType.PLAYER:
                return 6;
            default: {
                const option = typeof entry?.option === "string" ? entry.option.toLowerCase() : "";
                return option === "walk here" ? 1 : 0;
            }
        }
    };

    const getUi = (osrsClient: any): any => {
        for (const canvasAny of getInteractionCanvases(osrsClient)) {
            if (canvasAny?.__ui) return canvasAny.__ui;
        }
        return undefined;
    };

    const getMinMenuEntries = (ctx: any): any[] => {
        const osrsClient = getOsrsClient(ctx);
        const ui = getUi(osrsClient);
        const uiEntries =
            ui?.menu?.open === true && Array.isArray(ui?.menu?.entries)
                ? ui.menu.entries
                : undefined;
        if (uiEntries && uiEntries.length > 0) return uiEntries;
        if (
            osrsClient?.menuOpen === true &&
            Array.isArray(osrsClient?.menuPinnedEntries) &&
            osrsClient.menuPinnedEntries.length > 0
        ) {
            return osrsClient.menuPinnedEntries;
        }
        return Array.isArray(osrsClient?.menuActiveSimpleEntries)
            ? osrsClient.menuActiveSimpleEntries
            : [];
    };

    const getMinMenuEntryAt = (ctx: any, index: number): any => {
        const entries = getMinMenuEntries(ctx);
        if (entries.length === 0) return undefined;
        const safeIndex = Math.max(0, Math.min(entries.length - 1, index | 0));
        return entries[safeIndex];
    };

    const getMinMenuHoveredIndex = (ctx: any): number => {
        const osrsClient = getOsrsClient(ctx);
        const hoverTarget = getHoverTarget(osrsClient);
        const id = typeof hoverTarget?.id === "string" ? hoverTarget.id : "";
        const match = /^__menu_(?:opt|sub)_(\d+)$/.exec(id);
        if (!match) return -1;
        const index = Number(match[1]);
        return Number.isFinite(index) ? index | 0 : -1;
    };

    handlers.set(Opcodes.MINIMENU_ISOPEN, (ctx) => {
        const osrsClient = getOsrsClient(ctx);
        const ui = getUi(osrsClient);
        const menu: any = ui?.menu;
        const uiMenuOpen = !!(
            menu?.open &&
            Array.isArray(menu?.entries) &&
            menu.entries.length > 0
        );
        const isOpen = osrsClient?.menuOpen === true || uiMenuOpen;
        ctx.pushInt(isOpen ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_ENTRY, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        // Shown text only (script 4726's mouseover); the snapshot keeps the game's option.
        ctx.pushString(menuEntryDisplayText(snap));
        ctx.pushString(snap.target);
    });

    handlers.set(Opcodes.MINIMENU_NUMOPS, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(Math.max(0, snap.numOps | 0));
    });

    handlers.set(Opcodes.MINIMENU_TYPE, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(snap.type | 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDCOMPONENT, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(snap.hasComponentHover ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDNPC, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(!snap.hasComponentHover && (snap.type | 0) === 2 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDLOC, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(!snap.hasComponentHover && (snap.type | 0) === 3 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDOBJ, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(!snap.hasComponentHover && (snap.type | 0) === 4 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDPLAYER, (ctx) => {
        const snap = getMinMenuSnapshot(ctx);
        ctx.pushInt(!snap.hasComponentHover && (snap.type | 0) === 6 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_TYPEAT, (ctx) => {
        const index = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(getMinMenuEntryType(getMinMenuEntryAt(ctx, index)));
    });

    handlers.set(Opcodes.MINIMENU_FINDNPCAT, (ctx) => {
        const index = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(getMinMenuEntryType(getMinMenuEntryAt(ctx, index)) === 2 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDLOCAT, (ctx) => {
        const index = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(getMinMenuEntryType(getMinMenuEntryAt(ctx, index)) === 3 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDOBJAT, (ctx) => {
        const index = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(getMinMenuEntryType(getMinMenuEntryAt(ctx, index)) === 4 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_FINDPLAYERAT, (ctx) => {
        const index = ctx.intStack[--ctx.intStackSize];
        ctx.pushInt(getMinMenuEntryType(getMinMenuEntryAt(ctx, index)) === 6 ? 1 : 0);
    });

    handlers.set(Opcodes.MINIMENU_HOVERED_INDEX, (ctx) => {
        ctx.pushInt(getMinMenuHoveredIndex(ctx));
    });

    handlers.set(Opcodes.MINIMENU_SETBLOCKMODE, (ctx) => {
        const mode = ctx.intStack[--ctx.intStackSize] | 0;
        const block = ctx.intStack[--ctx.intStackSize] | 0;
        const osrsClient = getOsrsClient(ctx);
        if (osrsClient && block >= 0) {
            if (!Array.isArray(osrsClient.minimenuBlockModes)) osrsClient.minimenuBlockModes = [];
            osrsClient.minimenuBlockModes[block] = mode;
        }
    });

    handlers.set(Opcodes.MINIMENU_SETLEFTCLICKOPENS, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        const osrsClient = getOsrsClient(ctx);
        if (osrsClient?.settings) {
            osrsClient.settings.leftClickOpensMenu = enabled;
        }
    });

    handlers.set(Opcodes.MINIMENU_RESETORDER, () => {
        // Menu order editing is tracked client-side when supported by the renderer.
    });

    handlers.set(Opcodes.MINIMENU_SETORDEREDIT, (ctx) => {
        const enabled = ctx.intStack[--ctx.intStackSize] === 1;
        const osrsClient = getOsrsClient(ctx);
        if (osrsClient) {
            osrsClient.minimenuOrderEdit = enabled;
        }
    });

    handlers.set(Opcodes.MINIMENU_TOGGLESCROLL, (ctx) => {
        const osrsClient = getOsrsClient(ctx);
        if (osrsClient) {
            osrsClient.minimenuScrollEnabled = !osrsClient.minimenuScrollEnabled;
        }
    });

    handlers.set(Opcodes.MINIMENU_GETSCROLL, (ctx) => {
        const osrsClient = getOsrsClient(ctx);
        ctx.pushInt(osrsClient?.minimenuScrollEnabled ? 1 : 0);
    });

    // === Safe Area (Mobile) ===
    // Returns safe-area BOUNDS (absolute coordinates in canvas space), matching OSRS semantics.
    // On cutout/notched devices this excludes unsafe areas; on normal displays this is full canvas.
    const getSafeBounds = (ctx: any) => {
        const rawWidth = Number(ctx.canvasWidth);
        const rawHeight = Number(ctx.canvasHeight);
        const canvasWidth = Number.isFinite(rawWidth) ? rawWidth : DEFAULT_SCREEN_WIDTH;
        const canvasHeight = Number.isFinite(rawHeight) ? rawHeight : DEFAULT_SCREEN_HEIGHT;
        return getSafeAreaBounds(canvasWidth, canvasHeight);
    };

    handlers.set(Opcodes.SAFEAREA_GETMINX, (ctx) => {
        ctx.pushInt(getSafeBounds(ctx).minX | 0);
    });

    handlers.set(Opcodes.SAFEAREA_GETMINY, (ctx) => {
        ctx.pushInt(getSafeBounds(ctx).minY | 0);
    });

    handlers.set(Opcodes.SAFEAREA_GETMAXX, (ctx) => {
        ctx.pushInt(getSafeBounds(ctx).maxX | 0);
    });

    handlers.set(Opcodes.SAFEAREA_GETMAXY, (ctx) => {
        ctx.pushInt(getSafeBounds(ctx).maxY | 0);
    });

    // Cache scripts install Tag / Tag-All / Mark tile with these; the world menu reads the store.
    const clientOpSet = (kind: ClientOpKind) => (ctx: HandlerContext) => {
        const scriptId = ctx.popInt();
        const label = String(ctx.popString() ?? "");
        const slot = ctx.popInt();
        clientOwnedOps.set(kind, slot, label, scriptId);
    };
    const clientOpDel = (kind: ClientOpKind) => (ctx: HandlerContext) => {
        clientOwnedOps.del(kind, ctx.popInt());
    };

    handlers.set(Opcodes.CLIENTOP_NPC_SET, clientOpSet("npc"));
    handlers.set(Opcodes.CLIENTOP_NPC_DEL, clientOpDel("npc"));
    handlers.set(Opcodes.CLIENTOP_LOC_SET, clientOpSet("loc"));
    handlers.set(Opcodes.CLIENTOP_LOC_DEL, clientOpDel("loc"));
    handlers.set(Opcodes.CLIENTOP_OBJ_SET, clientOpSet("obj"));
    handlers.set(Opcodes.CLIENTOP_OBJ_DEL, clientOpDel("obj"));
    handlers.set(Opcodes.CLIENTOP_PLAYER_SET, clientOpSet("player"));
    handlers.set(Opcodes.CLIENTOP_PLAYER_DEL, clientOpDel("player"));
    handlers.set(Opcodes.CLIENTOP_TILE_SET, clientOpSet("tile"));
    handlers.set(Opcodes.CLIENTOP_TILE_DEL, clientOpDel("tile"));

    handlers.set(Opcodes.LOGIN_LOGOUT_NOTIFY, (ctx) => {
        ctx.intStackSize--; // pop flag
    });

    handlers.set(Opcodes.LOGOUT, (ctx) => {
        ctx.requestLogout?.();
    });

    // === Direct Volume Control ===
    // setvolumemusic(volume) - volume is 0-127
    handlers.set(Opcodes.SETVOLUMEMUSIC, (ctx) => {
        const volume = ctx.intStack[--ctx.intStackSize];
        ctx.setMusicVolume?.(volume);
    });

    // getvolumemusic() -> volume (0-127)
    handlers.set(Opcodes.GETVOLUMEMUSIC, (ctx) => {
        const volume = ctx.getMusicVolume?.() ?? 0;
        ctx.pushInt(volume);
    });

    // setvolumesounds(volume) - volume is 0-127
    handlers.set(Opcodes.SETVOLUMESOUNDS, (ctx) => {
        const volume = ctx.intStack[--ctx.intStackSize];
        ctx.setSoundVolume?.(volume);
    });

    // getvolumesounds() -> volume (0-127)
    handlers.set(Opcodes.GETVOLUMESOUNDS, (ctx) => {
        const volume = ctx.getSoundVolume?.() ?? 0;
        ctx.pushInt(volume);
    });

    // setvolumeareasounds(volume) - volume is 0-127
    handlers.set(Opcodes.SETVOLUMEAREASOUNDS, (ctx) => {
        const volume = ctx.intStack[--ctx.intStackSize];
        ctx.setAreaSoundVolume?.(volume);
    });

    // getvolumeareasounds() -> volume (0-127)
    handlers.set(Opcodes.GETVOLUMEAREASOUNDS, (ctx) => {
        const volume = ctx.getAreaSoundVolume?.() ?? 0;
        ctx.pushInt(volume);
    });

    // === Client/Game/Device Options ===
    // These control engine-level settings like audio volume, brightness, etc.
    // clientoption_set(optionId, value)
    handlers.set(Opcodes.CLIENTOPTION_SET, (ctx) => {
        const value = ctx.intStack[--ctx.intStackSize];
        const optionId = ctx.intStack[--ctx.intStackSize];
        ctx.setClientOption?.(optionId, value);
    });

    // clientoption_get(optionId) -> value
    handlers.set(Opcodes.CLIENTOPTION_GET, (ctx) => {
        const optionId = ctx.intStack[--ctx.intStackSize];
        const value = ctx.getClientOption?.(optionId) ?? 0;
        ctx.pushInt(value);
    });

    // gameoption_set(optionId, value). Option 10 is the chat timestamp mode: proc 4619
    // (settings_chat_timestamps) stores varbit 12384 there when the setting changes, and the
    // history ops read it back as chat_gettimestamps.
    handlers.set(Opcodes.GAMEOPTION_SET, (ctx) => {
        const value = ctx.intStack[--ctx.intStackSize];
        const optionId = ctx.intStack[--ctx.intStackSize];
        if (optionId === GAMEOPTION_CHAT_TIMESTAMPS) ctx.chatTimestampMode = value | 0;
        ctx.setGameOption?.(optionId, value);
    });

    // gameoption_get(optionId) -> value
    handlers.set(Opcodes.GAMEOPTION_GET, (ctx) => {
        const optionId = ctx.intStack[--ctx.intStackSize];
        const value =
            optionId === GAMEOPTION_CHAT_TIMESTAMPS
                ? ctx.chatTimestampMode | 0
                : (ctx.getGameOption?.(optionId) ?? 0);
        ctx.pushInt(value);
    });

    // deviceoption_set(optionId, value)
    handlers.set(Opcodes.DEVICEOPTION_SET, (ctx) => {
        const value = ctx.intStack[--ctx.intStackSize];
        const optionId = ctx.intStack[--ctx.intStackSize];
        ctx.setDeviceOption?.(optionId, value);
    });

    // deviceoption_get(optionId) -> value
    handlers.set(Opcodes.DEVICEOPTION_GET, (ctx) => {
        const optionId = ctx.intStack[--ctx.intStackSize];
        const value = ctx.getDeviceOption?.(optionId) ?? 0;
        ctx.pushInt(value);
    });

    // deviceoption_getrange(optionId) -> (min, max)
    handlers.set(Opcodes.DEVICEOPTION_GETRANGE, (ctx) => {
        const optionId = ctx.intStack[--ctx.intStackSize];
        if (optionId === DEVICE_OPTION_INTERFACE_SCALING) {
            ctx.pushInt(getUiZoomMinPercent(ctx));
            ctx.pushInt(OSRS_INTERFACE_SCALING_MAX_PERCENT);
            return;
        }
        ctx.pushInt(0);
        ctx.pushInt(100);
    });

    // === RT7 Enhanced Graphics (stubs for future) ===
    handlers.set(Opcodes.RT7_SETENABLED, (ctx) => {
        ctx.intStackSize--; // pop enabled flag
    });

    handlers.set(Opcodes.RT7_SD, (ctx) => {
        // Switch to SD mode - stub
    });

    handlers.set(Opcodes.RT7_HD, (ctx) => {
        // Switch to HD mode - stub
    });

    // === String Vectors ===
    const stringVectors = new Map<number, string[]>();
    const getStringVector = (id: number): string[] => {
        let values = stringVectors.get(id);
        if (!values) {
            values = [];
            stringVectors.set(id, values);
        }
        return values;
    };
    const normalizeVectorValue = (value: string, ignoreCase: boolean): string =>
        ignoreCase ? value.toLowerCase() : value;
    const vectorContains = (values: string[], value: string, ignoreCase: boolean): boolean => {
        const needle = normalizeVectorValue(value, ignoreCase);
        return values.some((candidate) => normalizeVectorValue(candidate, ignoreCase) === needle);
    };

    handlers.set(Opcodes.STRINGVECTOR_ADD, (ctx) => {
        const value = String(ctx.popString() ?? "");
        getStringVector(ctx.popInt() | 0).push(value);
    });

    handlers.set(Opcodes.STRINGVECTOR_ADDUNIQUE, (ctx) => {
        const ignoreCase = ctx.popInt() !== 0;
        const vectorId = ctx.popInt() | 0;
        const value = String(ctx.popString() ?? "");
        const values = getStringVector(vectorId);
        if (!vectorContains(values, value, ignoreCase)) {
            values.push(value);
        }
    });

    handlers.set(Opcodes.STRINGVECTOR_REMOVE, (ctx) => {
        const ignoreCase = ctx.popInt() !== 0;
        const vectorId = ctx.popInt() | 0;
        const value = String(ctx.popString() ?? "");
        const values = getStringVector(vectorId);
        for (let i = values.length - 1; i >= 0; i--) {
            if (
                normalizeVectorValue(values[i], ignoreCase) ===
                normalizeVectorValue(value, ignoreCase)
            ) {
                values.splice(i, 1);
            }
        }
    });

    handlers.set(Opcodes.STRINGVECTOR_GET, (ctx) => {
        const index = ctx.popInt() | 0;
        const vectorId = ctx.popInt() | 0;
        ctx.pushString(getStringVector(vectorId)[index] ?? "");
    });

    handlers.set(Opcodes.STRINGVECTOR_SIZE, (ctx) => {
        const vectorId = ctx.popInt() | 0;
        ctx.pushInt(getStringVector(vectorId).length | 0);
    });

    handlers.set(Opcodes.STRINGVECTOR_CONTAINS, (ctx) => {
        const alternateMatch = ctx.popInt() !== 0;
        const ignoreCase = ctx.popInt() !== 0;
        const vectorId = ctx.popInt() | 0;
        const value = String(ctx.popString() ?? "");
        ctx.pushInt(
            vectorContains(getStringVector(vectorId), value, ignoreCase || alternateMatch) ? 1 : 0,
        );
    });

    handlers.set(Opcodes.STRINGVECTOR_CLEAR, (ctx) => {
        const vectorId = ctx.popInt() | 0;
        getStringVector(vectorId).length = 0;
    });

    // === Loot Tracker ===
    const consumeLootTrackerString = (ctx: any) => {
        ctx.stringStackSize--;
    };
    const consumeLootTrackerInt = (ctx: any) => {
        ctx.intStackSize--;
    };

    handlers.set(Opcodes.LOOTTRACKER_SOURCEADD, (ctx) => {
        ctx.intStackSize -= 3;
        ctx.stringStackSize--;
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCENAMECOUNT, (ctx) => {
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCENAME, (ctx) => {
        consumeLootTrackerInt(ctx);
        ctx.pushString("");
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCEID, (ctx) => {
        consumeLootTrackerString(ctx);
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCECOUNT, (ctx) => {
        consumeLootTrackerString(ctx);
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCEQUERY_NEW, (ctx) => {
        ctx.intStackSize -= 3;
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCEQUERY_GET, (ctx) => {
        consumeLootTrackerInt(ctx);
        ctx.pushInt(-1);
    });
    handlers.set(Opcodes.LOOTTRACKER_GETDROPLIMIT, (ctx) => {
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_LOOTCOUNT_BYNAME, (ctx) => {
        consumeLootTrackerString(ctx);
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_LOOTCOUNT_BYID, (ctx) => {
        consumeLootTrackerInt(ctx);
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_LOOTGET_BYNAME, (ctx) => {
        consumeLootTrackerInt(ctx);
        consumeLootTrackerString(ctx);
        ctx.pushInt(0);
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_LOOTGET_BYID, (ctx) => {
        ctx.intStackSize -= 2;
        ctx.pushInt(0);
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_LOOTDEL_BYNAME, consumeLootTrackerString);
    handlers.set(Opcodes.LOOTTRACKER_LOOTDEL_BYID, consumeLootTrackerInt);
    handlers.set(Opcodes.LOOTTRACKER_IGNORELOOTADD, consumeLootTrackerString);
    handlers.set(Opcodes.LOOTTRACKER_IGNORELOOTDEL, consumeLootTrackerString);
    handlers.set(Opcodes.LOOTTRACKER_IGNORELOOTCOUNT, (ctx) => {
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_IGNORELOOTGET, (ctx) => {
        consumeLootTrackerInt(ctx);
        ctx.pushString("");
    });
    handlers.set(Opcodes.LOOTTRACKER_IGNORELOOTCLEAR, () => {});
    handlers.set(Opcodes.LOOTTRACKER_IGNORESOURCEADD, consumeLootTrackerString);
    handlers.set(Opcodes.LOOTTRACKER_IGNORESOURCEDEL, consumeLootTrackerString);
    handlers.set(Opcodes.LOOTTRACKER_IGNORESOURCECOUNT, (ctx) => {
        ctx.pushInt(0);
    });
    handlers.set(Opcodes.LOOTTRACKER_IGNORESOURCEGET, (ctx) => {
        consumeLootTrackerInt(ctx);
        ctx.pushString("");
    });
    handlers.set(Opcodes.LOOTTRACKER_IGNORESOURCECLEAR, () => {});
    handlers.set(Opcodes.LOOTTRACKER_LOOTADD, (ctx) => {
        ctx.intStackSize -= 3;
        ctx.stringStackSize--;
    });
    handlers.set(Opcodes.LOOTTRACKER_SOURCEDROPNAME, (ctx) => {
        consumeLootTrackerInt(ctx);
        ctx.pushString("");
    });

    // === Sound ===
    // CS2: sound_synth(soundId, loops, delay) pushes [soundId, loops, delay]
    // Stack pops in reverse: delay, loops, soundId
    handlers.set(Opcodes.SOUND_SYNTH, (ctx) => {
        const delay = ctx.intStack[--ctx.intStackSize];
        const loops = ctx.intStack[--ctx.intStackSize];
        const soundId = ctx.intStack[--ctx.intStackSize];
        if (loops !== 0) ctx.playSoundEffect?.(soundId, delay, loops - 1);
    });

    // SOUND_SONG pops 5 params from stack
    handlers.set(Opcodes.SOUND_SONG, (ctx) => {
        const fadeInDuration = ctx.intStack[--ctx.intStackSize];
        const fadeInDelay = ctx.intStack[--ctx.intStackSize];
        const fadeOutDuration = ctx.intStack[--ctx.intStackSize];
        const fadeOutDelay = ctx.intStack[--ctx.intStackSize];
        const songId = ctx.intStack[--ctx.intStackSize]; // Track ID
        ctx.playSong?.(songId, fadeOutDelay, fadeOutDuration, fadeInDelay, fadeInDuration);
    });

    // SOUND_JINGLE pops jingleId and jingleDelay, then plays the jingle.
    handlers.set(Opcodes.SOUND_JINGLE, (ctx) => {
        const delay = ctx.intStack[--ctx.intStackSize];
        const jingleId = ctx.intStack[--ctx.intStackSize]; // Jingle track ID
        ctx.playJingle?.(jingleId, delay);
    });

    // MUSIC_STOP (3220) - Stop/fade current music
    handlers.set(Opcodes.MUSIC_STOP, (ctx) => {
        const fadeOutDuration = ctx.intStack[--ctx.intStackSize];
        const fadeOutDelay = ctx.intStack[--ctx.intStackSize];
        ctx.stopMusic?.(fadeOutDelay, fadeOutDuration);
    });

    // MUSIC_DUAL (3221) - Preload two tracks for crossfade
    handlers.set(Opcodes.MUSIC_DUAL, (ctx) => {
        const fadeInDuration = ctx.intStack[--ctx.intStackSize];
        const fadeInDelay = ctx.intStack[--ctx.intStackSize];
        const fadeOutDuration = ctx.intStack[--ctx.intStackSize];
        const fadeOutDelay = ctx.intStack[--ctx.intStackSize];
        const track2 = ctx.intStack[--ctx.intStackSize];
        const track1 = ctx.intStack[--ctx.intStackSize];
        ctx.playDualTracks?.(
            track1,
            track2,
            fadeOutDelay,
            fadeOutDuration,
            fadeInDelay,
            fadeInDuration,
        );
    });

    // MUSIC_CROSSFADE (3222) - Crossfade between the two loaded tracks
    handlers.set(Opcodes.MUSIC_CROSSFADE, (ctx) => {
        const fadeInDuration = ctx.intStack[--ctx.intStackSize];
        const fadeInDelay = ctx.intStack[--ctx.intStackSize];
        const fadeOutDuration = ctx.intStack[--ctx.intStackSize];
        const fadeOutDelay = ctx.intStack[--ctx.intStackSize];
        ctx.crossfadeTracks?.(fadeOutDelay, fadeOutDuration, fadeInDelay, fadeInDuration);
    });

    // Note: SOUND_VORBIS, SOUND_VORBIS_VOLUME, SOUND_SPEECH opcodes were removed
    // as their opcode numbers (3212-3214) conflict with DEVICEOPTION_SET, GAMEOPTION_SET, DEVICEOPTION_GET

    // === Misc client opcodes ===
    // MES opcode: Display a game message in the chatbox (type 0 = game message)
    handlers.set(Opcodes.MES, (ctx) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        // Add to chat history as a game message (type 0)
        chatHistory.addMessage(0, text);
    });

    // mes_typed(chattype, string): a message in the given chat channel.
    handlers.set(Opcodes.MES_TYPED, (ctx) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        const type = ctx.intStack[--ctx.intStackSize];
        chatHistory.addMessage(type | 0, text);
    });

    handlers.set(Opcodes.ANIM, (ctx) => {
        ctx.intStackSize -= 2; // pop delay, animId
    });

    handlers.set(Opcodes.IF_CLOSE, (ctx) => {
        // defer close until script return.
        ctx.deferIfClose();
    });

    // RESUME_COUNTDIALOG (3104): Completes a numeric input dialog
    // Pops string from stack, converts to int, sends to server
    // resume_longdialog(string) (rev 241): a count dialog for values past the int range. This
    // server takes counts as ints, so the value is clamped like resume_countdialog's.
    handlers.set(Opcodes.RESUME_LONGDIALOG, (ctx) => {
        const text = String(ctx.stringStack[--ctx.stringStackSize] ?? "").trim();
        let value = 0;
        if (/^-?\d+$/.test(text)) {
            const parsed = BigInt(text);
            value = Number(parsed > 2147483647n ? 2147483647n : parsed < -2147483648n ? -2147483648n : parsed);
        }
        ctx.cs2Vm.onInputDialogComplete?.("count", value);
        ctx.cs2Vm.inputDialogType = 0;
        ctx.cs2Vm.inputDialogWidgetId = -1;
        ctx.cs2Vm.inputDialogString = "";
    });

    // 3228 / 3229 (named translations_set / translations_clear in the rev 242 command list): a
    // text macro. Text drawn afterwards places the value wherever it says `@key@`.
    handlers.set(Opcodes.TRANSLATIONS_SET, (ctx) => {
        const text = ctx.stringStack[--ctx.stringStackSize];
        const key = ctx.stringStack[--ctx.stringStackSize];
        setTextMacro(String(key), String(text));
        ctx.widgetManager?.invalidateAll?.();
    });
    handlers.set(Opcodes.TRANSLATIONS_CLEAR, (ctx) => {
        clearTextMacros();
        ctx.widgetManager?.invalidateAll?.();
    });

    // client_version()(int, int): the revision this client runs, which is the revision of the
    // cache it loaded, and its minor build.
    handlers.set(Opcodes.CLIENT_VERSION, (ctx) => {
        const osrsClient = (ctx.widgetManager as any)?.osrsClient;
        const cacheRevision = osrsClient?.loadedCache?.info?.revision;
        ctx.pushInt((typeof cacheRevision === "number" && cacheRevision > 0 ? cacheRevision : ctx.clientRevision) | 0);
        ctx.pushInt(1);
    });

    // resume_countdialog: the text is a count only when it is all digits with at most one
    // leading + or -, nothing else (no spaces), and fits an int; anything else answers 0.
    handlers.set(Opcodes.RESUME_COUNTDIALOG, (ctx) => {
        const inputString = String(ctx.stringStack[--ctx.stringStackSize] ?? "");
        let value = 0;
        if (/^[+-]?[0-9]+$/.test(inputString)) {
            const parsed = BigInt(inputString);
            if (parsed >= -2147483648n && parsed <= 2147483647n) value = Number(parsed);
        }

        // Send to server via callback
        if (ctx.cs2Vm.onInputDialogComplete) {
            ctx.cs2Vm.onInputDialogComplete("count", value);
        }

        // Clear input dialog state
        ctx.cs2Vm.inputDialogType = 0;
        ctx.cs2Vm.inputDialogWidgetId = -1;
        ctx.cs2Vm.inputDialogString = "";
    });

    // RESUME_NAMEDIALOG (3105): Completes a name/string input dialog
    // Pops string from stack, sends to server as-is
    handlers.set(Opcodes.RESUME_NAMEDIALOG, (ctx) => {
        const inputString = ctx.stringStack[--ctx.stringStackSize] ?? "";

        // Send to server via callback
        if (ctx.cs2Vm.onInputDialogComplete) {
            ctx.cs2Vm.onInputDialogComplete("name", inputString);
        }

        // Clear input dialog state
        ctx.cs2Vm.inputDialogType = 0;
        ctx.cs2Vm.inputDialogWidgetId = -1;
        ctx.cs2Vm.inputDialogString = "";
    });

    // RESUME_STRINGDIALOG (3106): Completes a string input dialog
    // Same as name dialog but different packet
    handlers.set(Opcodes.RESUME_STRINGDIALOG, (ctx) => {
        const inputString = ctx.stringStack[--ctx.stringStackSize] ?? "";

        // Send to server via callback
        if (ctx.cs2Vm.onInputDialogComplete) {
            ctx.cs2Vm.onInputDialogComplete("string", inputString);
        }

        // Clear input dialog state
        ctx.cs2Vm.inputDialogType = 0;
        ctx.cs2Vm.inputDialogWidgetId = -1;
        ctx.cs2Vm.inputDialogString = "";
    });

    handlers.set(Opcodes.RESUME_OBJDIALOG, (ctx) => {
        const obj = ctx.popInt(); // popped even with no dialog listener
        ctx.cs2Vm.onInputDialogComplete?.("obj", obj);
    });

    handlers.set(Opcodes.OPPLAYER, (ctx) => {
        const option = ctx.intStack[--ctx.intStackSize];
        const playerName = String(ctx.stringStack[--ctx.stringStackSize] ?? "");
        if (playerName.length > 0) {
            ctx.sendPlayerOption?.(playerName, option);
        }
    });

    handlers.set(Opcodes.OPENURL, (ctx) => {
        const newWindow = ctx.intStack[--ctx.intStackSize] === 1;
        const url = String(ctx.stringStack[--ctx.stringStackSize] ?? "");
        ctx.openUrl?.(url, newWindow);
    });

    // bug_report(template, string, string)
    handlers.set(Opcodes.BUG_REPORT, (ctx) => {
        ctx.intStackSize--;
        ctx.stringStackSize -= 2;
    });
}
