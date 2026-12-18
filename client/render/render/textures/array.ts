import Denque from "denque";
import { GEAR_TEXTURE_START, isGearTextureId } from "../../../custom/items/GearVisualRegistry";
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
import { flushPackets } from "../../../network/packet";
import { createTextureArray } from "../../../picogl/PicoTexture";
import { diagAllocation } from "../../../game/diagnostics/mobileDiagnostics";
import { gpuMemorySnapshot } from "../../../game/diagnostics/GpuMemoryTracker";
import { RS_TO_RADIANS } from "../../../rs/MathConstants";
import { CollisionFlag } from "../../../common/CollisionFlag";
import {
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
import { MENU_ACTION_DEPRIORITIZE_OFFSET, MenuAction, menuAction } from "../../../ui/menu/MenuAction";
import { worldEntriesToSimple } from "../../../ui/menu/MenuBridge";
import type { MenuClickContext, SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import { chooseDefaultMenuEntry, shouldLeftClickOpenMenu } from "../../../ui/menu/MenuEngine";
import { MenuOpcode } from "../../../ui/menu/MenuState";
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
    isIos,
    isMobileMode,
    isTouchDevice,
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
import { isMouseInUIRegion as checkMouseInUIRegion } from "../../../game/menu/WorldMenuBuilder";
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
import { RENDER_CONSTANTS, TEXTURE_SIZE, TextureFilterMode, getMaxAnisotropy } from "../constants";

export function initTextureArray(host: WebGLOsrsRendererHost, ) {

        if (host.textureArray) {
            host.textureArray.delete();
            host.textureArray = undefined;
        }
        host.loadedTextureIds.clear();
        host.textureMipmapsDirty = false;
        host.textureMipmapsDirtyUpdates = 0;
        host.textureLayerCount = host.textureIds.length + 1;

        const pixels = new Uint8Array(host.textureLayerCount * TEXTURE_SIZE * TEXTURE_SIZE * 4);
        // Missing layers stay white until the worker or a map loads them.
        pixels.fill(255);

        host.textureArray = createTextureArray(
            host.app,
            pixels,
            TEXTURE_SIZE,
            TEXTURE_SIZE,
            host.textureLayerCount,
            {},
        );

        host.updateTextureFiltering();
        const arrayBytes = host.textureLayerCount * TEXTURE_SIZE * TEXTURE_SIZE * 4;
        diagAllocation(
            "tex-resize",
            arrayBytes,
            `world texture array ${host.textureLayerCount} layers (${(arrayBytes / 1_048_576).toFixed(1)}MB)`,
            {
                layers: host.textureLayerCount,
                bytes: arrayBytes,
                gpuTexMB: Math.round((gpuMemorySnapshot().textureBytes / 1_048_576) * 100) / 100,
            },
            { immediate: true, coalesceKey: "tex-resize" },
        );

        const textureArray = host.textureArray;
        void host.osrsClient.workerPool.preloadWorldTextures(host.textureIds.filter(id=>id<GEAR_TEXTURE_START), TEXTURE_SIZE).then((textures) => {
            if (host.textureArray === textureArray) host.updateTextureArray(textures);
        }).catch((error) => {
            if (host.textureArray === textureArray) console.warn("World texture preload failed", error);
        });
    
}

export function updateTextureFiltering(host: WebGLOsrsRendererHost, ): void {

        if (!host.textureArray) {
            throw new Error("Texture array is not initialized");
        }

        host.textureArray.bind(0);

        if (host.textureFilterMode === TextureFilterMode.DISABLED) {
            host.gl.texParameteri(
                PicoGL.TEXTURE_2D_ARRAY,
                PicoGL.TEXTURE_MIN_FILTER,
                PicoGL.NEAREST,
            );
            host.gl.texParameteri(
                PicoGL.TEXTURE_2D_ARRAY,
                PicoGL.TEXTURE_MAG_FILTER,
                PicoGL.NEAREST,
            );
        } else if (host.textureFilterMode === TextureFilterMode.BILINEAR) {
            host.gl.texParameteri(
                PicoGL.TEXTURE_2D_ARRAY,
                PicoGL.TEXTURE_MIN_FILTER,
                PicoGL.LINEAR_MIPMAP_NEAREST,
            );
            host.gl.texParameteri(
                PicoGL.TEXTURE_2D_ARRAY,
                PicoGL.TEXTURE_MAG_FILTER,
                PicoGL.LINEAR,
            );
        } else {
            host.gl.texParameteri(
                PicoGL.TEXTURE_2D_ARRAY,
                PicoGL.TEXTURE_MIN_FILTER,
                PicoGL.LINEAR_MIPMAP_LINEAR,
            );
            host.gl.texParameteri(
                PicoGL.TEXTURE_2D_ARRAY,
                PicoGL.TEXTURE_MAG_FILTER,
                PicoGL.LINEAR,
            );
        }

        const maxAnisotropy = Math.min(
            getMaxAnisotropy(host.textureFilterMode),
            PicoGL.WEBGL_INFO.MAX_TEXTURE_ANISOTROPY,
        );

        host.gl.texParameteri(
            PicoGL.TEXTURE_2D_ARRAY,
            PicoGL.TEXTURE_MAX_ANISOTROPY_EXT,
            maxAnisotropy,
        );
    
}

export function updateTextureArray(host: WebGLOsrsRendererHost, textures: Map<number, Int32Array>): void {

        if (!host.textureArray) {
            throw new Error("Texture array is not initialized");
        }
        let updatedCount = 0;
        host.textureArray.bind(0);
        for (const [id, pixels] of textures) {
            if (host.loadedTextureIds.has(id)) {
                continue;
            }
            const index = host.textureIdIndexMap.get(id) ?? 0;
            if (index <= 0) {
                // Unknown texture id for this array; skip to avoid overwriting the base white layer
                continue;
            }

            if (isGearTextureId(id)) {
                uploadGearTextureLevels(host.gl, index, pixels);
            } else {
                uploadTextureLevel(host.gl, index, 0, TEXTURE_SIZE, pixels);
                updatedCount++;
            }
            host.loadedTextureIds.add(id);
        }
        if (updatedCount > 0) {
            const uploadBytes = updatedCount * TEXTURE_SIZE * TEXTURE_SIZE * 4;
            diagAllocation(
                "tex-upload",
                uploadBytes,
                `texture array +${updatedCount} layers (${(uploadBytes / 1_048_576).toFixed(1)}MB)`,
                {
                    layers: updatedCount,
                    bytes: uploadBytes,
                    loaded: host.loadedTextureIds.size,
                    gpuTexMB: Math.round((gpuMemorySnapshot().textureBytes / 1_048_576) * 100) / 100,
                },
                { immediateBytes: 1_048_576, immediateTotal: 4_194_304, coalesceKey: "tex-upload" },
            );
            // Mipmap generation for a large TEXTURE_2D_ARRAY is expensive and can stall hard.
            // Defer it and amortize across frames while maps are streaming in.
            const now = performance.now();
            host.textureMipmapsDirty = true;
            host.textureMipmapsDirtyAtMs = now;
            host.textureMipmapsDirtyUpdates += updatedCount;
        }
    
}

function uploadTextureLevel(
    gl: WebGL2RenderingContext,
    layer: number,
    level: number,
    size: number,
    pixels: Int32Array,
): void {
    gl.texSubImage3D(
        PicoGL.TEXTURE_2D_ARRAY, level, 0, 0, layer, size, size, 1, PicoGL.RGBA, PicoGL.UNSIGNED_BYTE,
        new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    );
}

function uploadGearTextureLevels(gl: WebGL2RenderingContext, layer: number, pixels: Int32Array): void {
    // Gear frames change independently of map streaming. Build only this layer's mip chain.
    uploadTextureLevel(gl, layer, 0, TEXTURE_SIZE, pixels);
    for (let size = TEXTURE_SIZE, level = 1; size > 1; size >>= 1, level++) {
        const nextSize = size >> 1;
        const next = new Int32Array(nextSize * nextSize);
        for (let y = 0; y < nextSize; y++) {
            for (let x = 0; x < nextSize; x++) {
                const offset = (y * size + x) * 2;
                const a = pixels[offset], b = pixels[offset + 1];
                const c = pixels[offset + size], d = pixels[offset + size + 1];
                let word = 0;
                for (let shift = 0; shift < 32; shift += 8) {
                    const sum = ((a >>> shift) & 255) + ((b >>> shift) & 255) +
                        ((c >>> shift) & 255) + ((d >>> shift) & 255);
                    word |= ((sum + 2) >> 2) << shift;
                }
                next[y * nextSize + x] = word;
            }
        }
        uploadTextureLevel(gl, layer, level, nextSize, next);
        pixels = next;
    }
}

export function maybeRegenerateTextureMipmaps(host: WebGLOsrsRendererHost, nowMs: number): void {

        if (!host.textureMipmapsDirty || !host.textureArray) return;
        // Keep pending uploads dirty in case filtering is enabled later.
        if (host.textureFilterMode === TextureFilterMode.DISABLED) return;

        // Off-screen preloads can stay busy after the foreground scene and texture uploads settle.
        const quietForMs = nowMs - host.textureMipmapsDirtyAtMs;
        const sinceLastGenMs = nowMs - host.textureMipmapsLastGenAtMs;
        const shouldGen =
            (quietForMs > 250 && host.mapManager.isSceneReady(host.stats.frameCount)) ||
            (sinceLastGenMs > 750 && host.textureMipmapsDirtyUpdates >= 8);

        if (!shouldGen) return;

        try {
            host.textureArray.bind(0);
            host.gl.generateMipmap(PicoGL.TEXTURE_2D_ARRAY);
            host.textureMipmapsDirty = false;
            host.textureMipmapsDirtyUpdates = 0;
            host.textureMipmapsLastGenAtMs = nowMs;
        } catch (e) {
            // If mipmap regen fails for any reason, keep it dirty and try again later.
            console.warn("Texture mipmap regeneration failed", e);
        }
    
}
