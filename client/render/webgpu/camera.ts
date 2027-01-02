import {
    followPitchFloor, mapTileVertexHeight, PITCH_PRESSURE_MIN, stepPitchPressure, terrainPitchPressureTarget,
} from "../CameraPitchFloor";
import { getTileRenderFlagAt, TILE_FLAG_BRIDGE } from "../../game/scene/TileRenderFlags";
import { mat4, vec3 } from "gl-matrix";

import { clamp } from "../../common/utils/MathUtil";
import { getClientCycleFloat } from "../../network/ServerConnection";
import { easeFollowFocal } from "../FollowFocal";
import { RS_TO_RADIANS } from "../../rs/MathConstants";
import { DEFAULT_NEAR_CLIP, NATIVE_NEAR_CLIP, ProjectionType } from "../../game/Camera";
import { sampleActorHeightForWorldTile, sampleActorStandingHeightForWorldTile, sampleBridgeHeightForWorldTile } from "../../game/scene/BridgeHeightSampler";
import { placeWithoutFreeCamera } from "../../game/camera/FreeCamera";
import { playerFootprint } from "../../game/scene/ActorFootprint";
import { BridgePlaneStrategy } from "../../game/scene/PlaneResolver";
import { LoadingRequirement } from "../../game/state/LoadingTracker";
import { projectDeckToWorld } from "../render/worldEntityMotion";
import type { WebGPURenderer } from "./WebGPURenderer";
import { follow } from "../../content/Hooks";

// 117 HD follow-camera feel. The zoom multiplier is applied to the follow distance, so it is
// multiplicative: each wheel notch scales the current zoom by exp(delta * rate). Positive
// wheelDeltaY is wheel-down (zoom out), matching InputManager's pinch merge.
const FOLLOW_CAM_ZOOM_WHEEL_RATE = 0.0015;
const FOLLOW_CAM_ZOOM_MIN = 0.55;
const FOLLOW_CAM_ZOOM_MAX = 1.6;
const FOLLOW_CAM_ZOOM_EASE_RATE = 8;
const FOLLOW_CAM_ROT_EASE_RATE = 10;
/** Raw yaw movement above this in one frame is a teleport/script, not input: snap, don't ease. */
const FOLLOW_CAM_YAW_SNAP = 180;

/** Wraps RS yaw (0..2048 units) like Camera's private wrapYawInternal. */
export function wrapYaw(yaw: number): number {
    return ((yaw % 2048) + 2048) % 2048;
}

/** Signed shortest rotation from `from` to `to` in RS yaw units, in [-1024, 1024]. */
export function shortestYawDelta(to: number, from: number): number {
    const delta = wrapYaw(to - from);
    return delta > 1024 ? delta - 2048 : delta;
}

/**
 * Port of the controlled-player lookup in render/render/camera/roof.ts. Reads only
 * OsrsClient state, so it is backend-neutral.
 */
export function getControlledPlayerEcsIndex(renderer: WebGPURenderer): number | undefined {
    const playerEcs = renderer.osrsClient.playerEcs;
    const controlledServerId = renderer.osrsClient.controlledPlayerServerId | 0;

    if (controlledServerId > 0) {
        try {
            const controlledIndex = playerEcs.getIndexForServerId(controlledServerId);
            if (controlledIndex !== undefined) {
                return controlledIndex | 0;
            }
        } catch {}
    }

    try {
        const size = playerEcs.size?.() ?? 0;
        if (size > 0) {
            return 0;
        }
    } catch {}

    return undefined;
}

/**
 * The world view (boat) the controlled player stands in, or -1 (port of
 * getControlledPlayerWorldViewId in render/render/camera/roof.ts).
 */
export function getControlledPlayerWorldViewId(renderer: WebGPURenderer): number {
    const idx = getControlledPlayerEcsIndex(renderer);
    return idx !== undefined ? renderer.osrsClient.playerEcs.getWorldViewId(idx) | 0 : -1;
}

/**
 * Port of updateCameraFollow (render/render/camera2.ts), including the world-entity deck
 * projection. Follow focal smoothing, the terrain pitch floor (../CameraPitchFloor) and the
 * orbit are the same, so the camera tracks the player the way WebGL does.
 */
/** Higher ground near the focal point raises the minimum pitch, as on WebGL (camera2.ts). */
function updateTerrainPitchPressure(
    renderer: WebGPURenderer, basePlane: number, level: boolean, cycles: number,
): void {
    if (cycles <= 0) return;
    if (level) {
        // A deck is flat, and a free camera doesn't mind hills: the pressure only decays, so it doesn't hold the pitch up at sea.
        if (renderer.cameraTerrainPitchPressure > PITCH_PRESSURE_MIN) {
            renderer.cameraTerrainPitchPressure =
                stepPitchPressure(renderer.cameraTerrainPitchPressure, PITCH_PRESSURE_MIN, cycles);
        }
        return;
    }
    const focalSubX = renderer.followCamFocalXSub;
    const focalSubZ = renderer.followCamFocalZSub;
    const focalHeight = sampleActorHeightForWorldTile(
        renderer.mapManager, focalSubX / 128, focalSubZ / 128, basePlane, BridgePlaneStrategy.RENDER,
    );
    if (!focalHeight.valid) return;
    const target = terrainPitchPressureTarget(
        Math.round(focalHeight.height * 128), focalSubX >> 7, focalSubZ >> 7, basePlane,
        {
            bridgeAbove: (tileX, tileY) =>
                (getTileRenderFlagAt(renderer.mapManager, 1, tileX, tileY) & TILE_FLAG_BRIDGE) !== 0,
            tileHeight: (tileX, tileY, plane) => mapTileVertexHeight(renderer.mapManager, tileX, tileY, plane),
        },
    );
    renderer.cameraTerrainPitchPressure = stepPitchPressure(renderer.cameraTerrainPitchPressure, target, cycles);
}

function pitchFloor(renderer: WebGPURenderer, controlPitch: number): number {
    return followPitchFloor(
        controlPitch,
        renderer.cameraTerrainPitchPressure,
        renderer.cameraShakeEnabled[4] && !renderer.osrsClient.cameraShakeDisabled
            ? renderer.cameraShakeWaveAmplitude[4] : undefined,
        renderer.osrsClient.camera.isPitchRelaxed,
    );
}

/** The camera, on the player or on what a plugin lets it follow, as updateCameraFollow of the WebGL renderer. */
export function updateFollowCamera(renderer: WebGPURenderer, timeSec: number, deltaTimeMs: number = 0): void {
    follow(renderer, getControlledPlayerEcsIndex(renderer), getControlledPlayerWorldViewId(renderer), () => followPlayer(renderer, timeSec, deltaTimeMs));
}

function followPlayer(
    renderer: WebGPURenderer,
    timeSec: number,
    deltaTimeMs: number,
): void {
    const osrsClient = renderer.osrsClient;
    const playerEcs = osrsClient.playerEcs;
    osrsClient.camera.nearClip = DEFAULT_NEAR_CLIP;
    const playerEcsIndex = getControlledPlayerEcsIndex(renderer);
    if (playerEcsIndex === undefined) return;

    let px = playerEcs.getX(playerEcsIndex) | 0;
    let py = playerEcs.getY(playerEcsIndex) | 0;
    // On a boat the player stands in deck coordinates; follow where the deck is drawn.
    const worldViewId = getControlledPlayerWorldViewId(renderer);
    if (worldViewId >= 0) {
        const projected = projectDeckToWorld(renderer, worldViewId, px, py);
        if (!projected) return; // not placed yet: keep the camera where it is
        px = projected.x;
        py = projected.y;
    }
    // A camera target (a spectator's) stands in for the player.
    const cameraTarget = osrsClient.getCameraTargetPosition();
    if (cameraTarget) {
        px = cameraTarget.x;
        py = cameraTarget.y;
    }
    const free = cameraTarget?.height !== undefined;
    const playerX = px / 128;
    const playerZ = py / 128;

    renderer.playerPosUni[0] = playerX;
    renderer.playerPosUni[1] = playerZ;
    const basePlane = cameraTarget ? cameraTarget.level : playerEcs.getLevel(playerEcsIndex) | 0;
    // The height the player is drawn at: the highest ground under its footprint.
    const playerHeightSample = sampleActorStandingHeightForWorldTile(
        renderer.mapManager,
        playerX,
        playerZ,
        basePlane,
        cameraTarget ? 0 : playerFootprint(playerEcs, playerEcsIndex),
    );
    // Login must finish while a cutscene owns the camera, too.
    markMapDataLoaded(renderer, playerHeightSample.valid);
    // Scripted camera moves (and free cameras) turn following off, as in WebGL's frame loop.
    if (!osrsClient.followPlayerCamera) return;

    // A boat is drawn by the frame clock, so its camera eases by it too.
    const followClock = worldViewId >= 0 ? osrsClient.getFrameCycle() : getClientCycleFloat();
    const smoothingCycles = easeFollowFocal(renderer, px, py, followClock);

    updateTerrainPitchPressure(renderer, basePlane, worldViewId >= 0 || free, smoothingCycles);

    const targetX = renderer.followCamFocalXSub / 128;
    const targetZ = renderer.followCamFocalZSub / 128;
    const camera = osrsClient.camera;
    // A plugin camera (the backquote third-person view) places the camera itself. It goes first, and the free one ends.
    const player = (free && placeWithoutFreeCamera(osrsClient, renderer.mapManager, playerEcsIndex)) || { x: playerX, z: playerZ, plane: basePlane, ground: playerHeightSample };
    if (
        osrsClient.clientPlugins.handleCameraFollow({
            camera,
            playerX: player.x,
            playerY: player.ground.valid ? player.ground.height : undefined,
            playerZ: player.z,
            plane: player.plane,
            groundHeightAt: (x, z) => {
                const sample = sampleBridgeHeightForWorldTile(renderer.mapManager, x, z, player.plane,
                    BridgePlaneStrategy.RENDER);
                return sample.valid ? sample.height : undefined;
            },
            collisionFlagAt: (plane, tileX, tileY) => renderer.getCollisionFlagAt(plane, tileX, tileY),
        })
    ) {
        if (free) osrsClient.freeCamera.setActive(false);
        // Leaving the plugin view must not swoop the HD camera from stale smoothed angles.
        renderer.followCamCameraFeelInitialized = false;
        // Depth of field compares this with view depth: measure to the player's focus height in
        // 3D, not along the ground, or a raised camera focuses short of the player.
        const focusY = player.ground.valid
            ? player.ground.height - (osrsClient.camFollowHeight | 0) / 128
            : camera.getPosY();
        renderer.followCamDistance = Math.hypot(
            camera.getPosX() - player.x,
            camera.getPosY() - focusY,
            camera.getPosZ() - player.z,
        );
        return;
    }
    camera.nearClip = NATIVE_NEAR_CLIP;
    // 117 HD camera feel. Without the plugin (and in first person, whose view pitch override
    // drives the view, or in ortho) this stays exactly as before: raw pitch override, raw yaw
    // and an unscaled follow distance.
    const hdCameraFeel =
        osrsClient.clientPlugins.hdEnabled() === true &&
        camera.getViewPitchOverride() === undefined &&
        camera.projectionType === ProjectionType.PERSPECTIVE;
    const dtSec = Math.max(0, deltaTimeMs) / 1000;

    if (hdCameraFeel) {
        // Eased zoom: the wheel moves a target multiplier, the current value chases it with
        // frame-rate independent exponential smoothing. WebGPURenderer forwards only wheel
        // accepted by the viewport, after foreground widgets have claimed their gestures.
        if (renderer.followCamWheel !== 0) {
            renderer.followCamZoomTarget = clamp(
                renderer.followCamZoomTarget *
                    Math.exp(renderer.followCamWheel * FOLLOW_CAM_ZOOM_WHEEL_RATE),
                FOLLOW_CAM_ZOOM_MIN,
                FOLLOW_CAM_ZOOM_MAX,
            );
            renderer.followCamWheel = 0;
        }
        renderer.followCamZoom +=
            (renderer.followCamZoomTarget - renderer.followCamZoom) *
            (1 - Math.exp(-dtSec * FOLLOW_CAM_ZOOM_EASE_RATE));

        // Eased rotation: pitch and yaw chase the raw control values. Mouse/keyboard deltas are
        // applied to camera.yaw/pitch before this runs, so the input delta is recovered against
        // the view value written last frame and accumulated separately; the view then lags and
        // coasts after release without scaling the input speed down.
        const rawYaw = camera.yaw;
        const rawPitch = pitchFloor(renderer, camera.getControlPitchAngle());
        const rotEase = 1 - Math.exp(-dtSec * FOLLOW_CAM_ROT_EASE_RATE);
        if (!renderer.followCamCameraFeelInitialized) {
            // First HD frame: start on the raw values, no swoop on login or plugin toggle.
            renderer.followCamRawYaw = rawYaw;
            renderer.followCamSmoothedYaw = rawYaw;
            renderer.followCamSmoothedPitch = rawPitch;
            renderer.followCamCameraFeelInitialized = true;
        } else {
            const inputDelta = shortestYawDelta(rawYaw, renderer.followCamSmoothedYaw);
            if (Math.abs(inputDelta) > FOLLOW_CAM_YAW_SNAP) {
                // Teleport or scripted camera: snap to avoid spinning through the short way.
                renderer.followCamRawYaw = rawYaw;
                renderer.followCamSmoothedYaw = rawYaw;
            } else {
                renderer.followCamRawYaw = wrapYaw(renderer.followCamRawYaw + inputDelta);
                renderer.followCamSmoothedYaw = wrapYaw(
                    renderer.followCamSmoothedYaw +
                        shortestYawDelta(renderer.followCamRawYaw, renderer.followCamSmoothedYaw) * rotEase,
                );
            }
            renderer.followCamSmoothedPitch += (rawPitch - renderer.followCamSmoothedPitch) * rotEase;
        }
        // update() reads camera.yaw, and updateYaw derives from targetYaw, so both must carry
        // the smoothed value (setTargetYaw is the public writer for the private targetYaw).
        camera.yaw = renderer.followCamSmoothedYaw;
        camera.setTargetYaw(renderer.followCamSmoothedYaw);
        camera.setScenePitchOverride(renderer.followCamSmoothedPitch);
    } else {
        renderer.followCamZoom = 1;
        renderer.followCamZoomTarget = 1;
        renderer.followCamWheel = 0;
        renderer.followCamCameraFeelInitialized = false;
        camera.setScenePitchOverride(pitchFloor(renderer, camera.getControlPitchAngle()));
    }

    const { width: viewportWidth, height: viewportHeight } = renderer.getSceneViewportWidgetRect();
    const { unitViewportHeight: effectiveViewportHeight } = camera.computeViewportMetricsForSize(
        viewportWidth,
        viewportHeight,
    );

    const v = clamp(effectiveViewportHeight - 334, 0, 100);
    const zoomRange = camera.getViewportZoomRange();
    const zoom = (zoomRange.max - zoomRange.min) * (v / 100) + zoomRange.min;
    const camAngleX = hdCameraFeel ? camera.getScenePitchAngle() : pitchFloor(renderer, camera.getControlPitchAngle());

    const yawRad = (camera.yaw - 1024) * RS_TO_RADIANS;
    const pitchRad = -camAngleX * RS_TO_RADIANS;

    const rot = renderer.followCamRot;
    mat4.identity(rot);
    mat4.rotateY(rot, rot, yawRad);
    mat4.rotateZ(rot, rot, Math.PI);
    mat4.rotateX(rot, rot, pitchRad);

    const forward = renderer.followCamForward;
    vec3.transformMat4(forward, renderer.followCamForwardAxis, rot);
    vec3.normalize(forward, forward);

    const baseRadius = 600 + 3 * camAngleX;
    const radius = (baseRadius * zoom * renderer.followCamZoom) / 256;
    const dist = radius / 128;
    // The DOF pass focuses on this camera-to-focal distance.
    renderer.followCamDistance = dist;
    let desiredPosX = targetX - forward[0] * dist;
    let desiredPosZ = targetZ - forward[2] * dist;
    // Not at sea, where the rounding shakes the boat on screen by up to a unit every frame.
    if (worldViewId < 0) {
        desiredPosX = Math.round(desiredPosX * 128) / 128;
        desiredPosZ = Math.round(desiredPosZ * 128) / 128;
    }
    camera.snapToPosition(desiredPosX, undefined, desiredPosZ);

    if (!playerHeightSample.valid && !free) {
        return;
    }

    const focusHeightTiles = (osrsClient.camFollowHeight | 0) / 128.0;
    const targetY = cameraTarget?.height ?? playerHeightSample.height - focusHeightTiles;
        camera.setFocalPoint(targetX, targetY, targetZ);
    const desiredPosY = Math.round((targetY - forward[1] * dist) * 128) / 128;
    camera.snapToPosition(undefined, desiredPosY, undefined);
}

/** Keep the loading overlay until the whole scene and the player's ground are ready. */
function markMapDataLoaded(renderer: WebGPURenderer, heightValid: boolean): void {
    if (renderer.mapDataLoadedNotified || !renderer.scenePipelinesReady) return;
    if (!heightValid || !renderer.mapManager.isSceneReady(renderer.stats.frameCount)) return;
    renderer.mapDataLoadedNotified = true;
    renderer.osrsClient.loadingTracker.markComplete(LoadingRequirement.MAP_DATA_LOADED);
}
