import assert from "node:assert/strict";
import { test } from "node:test";
import { mat4, vec3 } from "gl-matrix";
import "./register-render-assets";

import { Camera } from "../game/Camera";
import { LoadingRequirement, LoadingTracker } from "../game/state/LoadingTracker";

Object.assign(globalThis, { self: globalThis });
const { updateCameraFollow } = require("../render/render/camera2") as typeof import("../render/render/camera2");
const { shortestYawDelta, updateFollowCamera, wrapYaw } = require("../render/webgpu/camera") as typeof import("../render/webgpu/camera");

test("wrapYaw keeps RS yaw in [0, 2048)", () => {
    assert.equal(wrapYaw(0), 0);
    assert.equal(wrapYaw(2048), 0);
    assert.equal(wrapYaw(-1), 2047);
    assert.equal(wrapYaw(2049), 1);
    assert.equal(wrapYaw(1024), 1024);
});

test("shortestYawDelta takes the short way across the 0/2048 seam", () => {
    assert.equal(shortestYawDelta(10, 2040), 18);
    assert.equal(shortestYawDelta(2040, 10), -18);
    assert.equal(shortestYawDelta(500, 0), 500);
    assert.equal(shortestYawDelta(1500, 0), -548);
    assert.equal(shortestYawDelta(0, 0), 0);
});

for (const backend of ["WebGL", "WebGPU"]) {
    test(`${backend} renders every sub-unit vertical camera input`, () => {
        const camera = new Camera(0, -10, 0, 210, 512);
        const renderer: any = {
            osrsClient: {
                camera, followPlayerCamera: true, controlledPlayerServerId: 7,
                getCameraTargetPosition: () => undefined,
                playerEcs: {
                    getIndexForServerId: () => 0, size: () => 1,
                    getX: () => 64, getY: () => 64, getLevel: () => 0, getWorldViewId: () => -1,
                },
                clientPlugins: { cameraFollowTarget: () => undefined, handleCameraFollow: () => false, hdEnabled: () => false, isStretchingResizable: () => false },
            },
            playerPosUni: new Float32Array(2), mapDataLoadedNotified: true,
            mapManager: { getMapForWorldTile: () => undefined },
            getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
            updateCameraTerrainPitchPressure() {}, cameraTerrainPitchPressure: 32768,
            cameraShakeEnabled: Array(5).fill(false),
            followCamRot: mat4.create(), followCamForwardAxis: vec3.fromValues(0, 0, -1), followCamForward: vec3.create(),
            getSceneViewportWidgetRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        };
        const angles = new Set<number>();
        const views = new Set<string>();
        for (let i = 0; i < 20; i++) {
            camera.updatePitch(camera.pitch, 0.2);
            if (backend === "WebGPU") updateFollowCamera(renderer, i / 144, 1000 / 144);
            else updateCameraFollow(renderer, 1000 / 144, i / 144);
            camera.update(800, 600);
            angles.add(camera.getScenePitchAngle());
            views.add([...camera.viewMatrix].join(","));
        }
        assert.equal(angles.size, 20, "rendered pitch must retain every fractional control change");
        assert.equal(views.size, 20, "the actual scene view must move on every input frame");

        const renderPitch = (delta: number) => {
            camera.updatePitch(camera.pitch, delta);
            if (backend === "WebGPU") updateFollowCamera(renderer, 1, 16);
            else updateCameraFollow(renderer, 16, 1);
            camera.update(800, 600);
            return camera.getScenePitchAngle();
        };
        const before = renderPitch(0);
        camera.setPitchRelaxed(true);
        assert.equal(renderPitch(0), before, "no jump when enabled");
        assert.equal(renderPitch(-2000), 0, "horizon");
        camera.setPitchRelaxed(false);
        assert.equal(renderPitch(0), 128);
        camera.setPitchRelaxed(true);
        assert.equal(renderPitch(2000), 512, "directly overhead");
        camera.setPitchRelaxed(false);
        assert.equal(renderPitch(0), 383);
    });

    test(`${backend} finishes login during a scripted camera without moving the shot`, () => {
        let terrainReady = false;
        let sceneReady = false;
        let completions = 0;
        const tracker = new LoadingTracker();
        tracker.setRequirements([LoadingRequirement.MAP_DATA_LOADED]);
        tracker.setOnComplete(() => { completions++; });
        const camera = new Camera(1619.5, -10, 4824.5, 256, 512);
        const before = [...camera.pos, camera.getYaw(), camera.getScenePitchAngle()];
        const map = {
            mapX: 25, mapY: 75, heightMapSize: 66, borderSize: 0,
            heightMapData: new Int16Array(4 * 66 * 66),
        };
        const renderer = {
            osrsClient: {
                camera, followPlayerCamera: false, controlledPlayerServerId: 7,
                getCameraTargetPosition: () => undefined,
                loadingTracker: tracker,
                playerEcs: {
                    getIndexForServerId: () => 0, size: () => 1,
                    getX: () => 1625 * 128 + 64, getY: () => 4827 * 128 + 64,
                    getLevel: () => 0, getWorldViewId: () => -1,
                },
                clientPlugins: {
                    cameraFollowTarget: () => undefined,
                    handleCameraFollow: () => assert.fail("cutscene must retain camera control"),
                },
            },
            scenePipelinesReady: false,
            playerPosUni: new Float32Array(2),
            stats: { frameCount: 1 },
            getControlledPlayerEcsIndex: () => 0,
            getControlledPlayerWorldViewId: () => -1,
            mapManager: {
                getMapForWorldTile: () => terrainReady ? map : undefined,
                isSceneReady: () => sceneReady,
            },
        } as any;
        const frame = (time: number) => backend === "WebGPU"
            ? updateFollowCamera(renderer, time, 16)
            : updateCameraFollow(renderer, 16, time);

        frame(0);
        frame(5);
        assert.equal(completions, 0, "missing terrain must keep the loading overlay");
        terrainReady = true;
        frame(10);
        frame(12);
        assert.equal(completions, 0, "player terrain alone must not dismiss loading");
        sceneReady = true;
        terrainReady = false;
        frame(13);
        assert.equal(completions, 0, "a complete scene still needs the player's ground");
        terrainReady = true;
        if (backend === "WebGPU") {
            frame(14);
            assert.equal(completions, 0, "the title must stay while scene pipelines compile");
            renderer.scenePipelinesReady = true;
        }
        frame(14);
        frame(15);
        assert.equal(completions, 1, "map readiness must not wait for a camera-reset packet");
        assert.equal(renderer.osrsClient.followPlayerCamera, false);
        assert.deepEqual([...camera.pos, camera.getYaw(), camera.getScenePitchAngle()], before);
    });
}

test("WebGPU plugin camera focus distance is measured in 3D to the player", () => {
    const camera = new Camera(1625.5, -10, 4827.5, 256, 512);
    const map = {
        mapX: 25, mapY: 75, heightMapSize: 66, borderSize: 0,
        heightMapData: new Int16Array(4 * 66 * 66),
    };
    const renderer: any = {
        osrsClient: {
            camera, followPlayerCamera: true, controlledPlayerServerId: 7,
            getCameraTargetPosition: () => undefined,
            playerEcs: {
                getIndexForServerId: () => 0, size: () => 1,
                getX: () => 1625 * 128 + 64, getY: () => 4827 * 128 + 64,
                getLevel: () => 0, getWorldViewId: () => -1,
            },
            clientPlugins: {
                cameraFollowTarget: () => undefined,
                // A raised plugin camera: 10 tiles behind and 10 tiles above the player.
                handleCameraFollow: ({ camera, playerX, playerZ }: any) => {
                    camera.snapToPosition(playerX, -10, playerZ + 10);
                    return true;
                },
            },
        },
        playerPosUni: new Float32Array(2), mapDataLoadedNotified: true, stats: { frameCount: 1 },
        mapManager: { getMapForWorldTile: () => map, isSceneReady: () => true },
        getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
        updateCameraTerrainPitchPressure() {}, cameraTerrainPitchPressure: 32768,
        cameraShakeEnabled: Array(5).fill(false),
    };
    updateFollowCamera(renderer, 0, 16);
    assert.ok(Math.abs(renderer.followCamDistance - Math.hypot(10, 10)) < 0.05,
        `focus distance ${renderer.followCamDistance} must reach the player, not stop at the ground distance`);
});

test("WebGPU stock follow camera focus distance is its 3D distance to the player's focus point", () => {
    const camera = new Camera(1625.5, -10, 4827.5, 300, 512);
    const map = {
        mapX: 25, mapY: 75, heightMapSize: 66, borderSize: 0,
        heightMapData: new Int16Array(4 * 66 * 66),
    };
    const renderer: any = {
        osrsClient: {
            camera, followPlayerCamera: true, controlledPlayerServerId: 7,
            getCameraTargetPosition: () => undefined, camFollowHeight: 0,
            playerEcs: {
                getIndexForServerId: () => 0, size: () => 1,
                getX: () => 1625 * 128 + 64, getY: () => 4827 * 128 + 64,
                getLevel: () => 0, getWorldViewId: () => -1,
            },
            clientPlugins: { cameraFollowTarget: () => undefined, handleCameraFollow: () => false, hdEnabled: () => false, isStretchingResizable: () => false },
        },
        playerPosUni: new Float32Array(2), mapDataLoadedNotified: true, stats: { frameCount: 1 },
        mapManager: { getMapForWorldTile: () => map, isSceneReady: () => true },
        getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
        updateCameraTerrainPitchPressure() {}, cameraTerrainPitchPressure: 32768,
        cameraShakeEnabled: Array(5).fill(false),
        followCamRot: mat4.create(), followCamForwardAxis: vec3.fromValues(0, 0, -1), followCamForward: vec3.create(),
        getSceneViewportWidgetRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    };
    updateFollowCamera(renderer, 0, 16);
    const distance = Math.hypot(camera.getPosX() - 1625.5, camera.getPosY(), camera.getPosZ() - 4827.5);
    assert.ok(renderer.followCamDistance > 1, "the stock camera sits away from the player");
    assert.ok(Math.abs(renderer.followCamDistance - distance) < 0.05,
        `stock focus ${renderer.followCamDistance} must equal the camera-to-focus distance ${distance}`);
});
