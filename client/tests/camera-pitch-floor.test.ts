import assert from "node:assert/strict";
import { mat4, vec3 } from "gl-matrix";

import { Camera } from "../game/Camera";
import { setClientCycleProvider } from "../network/serverConnection/timing";
import {
    followPitchFloor, mapTileVertexHeight, PITCH_PRESSURE_MAX, PITCH_PRESSURE_MIN, stepPitchPressure,
    terrainPitchPressureTarget,
} from "../render/CameraPitchFloor";
import { sampleTileVertexHeightWorldUnits, updateCameraTerrainPitchPressure } from "../render/render/camera";
import { updateCameraFollow } from "../render/render/camera2";
import { updateFollowCamera } from "../render/webgpu/camera";

// Beside higher ground the native client raises the camera's minimum pitch, so it looks over a
// hill instead of into it. WebGL had the rule; WebGPU's follow camera did not.

// The rule itself: the highest ground within four tiles, 192 per unit of height, kept to
// pitch 128-383; up by 1/24 of the way each cycle, down by 1/80.
{
    const flat = { bridgeAbove: () => false, tileHeight: () => 0 };
    assert.equal(terrainPitchPressureTarget(0, 10, 10, 0, flat), PITCH_PRESSURE_MIN);
    const hill = { bridgeAbove: () => false, tileHeight: (x: number) => (x === 14 ? -300 : 0) };
    assert.equal(terrainPitchPressureTarget(0, 10, 10, 0, hill), 300 * 192);
    assert.equal(terrainPitchPressureTarget(0, 9, 10, 0, hill), PITCH_PRESSURE_MIN, "five tiles away is out of reach");
    const cliff = { bridgeAbove: () => false, tileHeight: () => -2000 };
    assert.equal(terrainPitchPressureTarget(0, 10, 10, 0, cliff), PITCH_PRESSURE_MAX);
    const planes: number[] = [];
    terrainPitchPressureTarget(0, 10, 10, 1, {
        bridgeAbove: (x, y) => x === 10 && y === 10,
        tileHeight: (x, y, plane) => { if (x === 10 && y === 10) planes.push(plane); return 0; },
    });
    assert.deepEqual(planes, [2], "a bridge tile is sampled a level up");

    assert.equal(stepPitchPressure(32768, 57600, 1), 32768 + 1034);
    assert.equal(stepPitchPressure(57600, 32768, 1), 57600 - 310);
    assert.equal(stepPitchPressure(40000, 40000, 5), 40000);
    assert.equal(followPitchFloor(150, 200 * 256), 200);
    assert.equal(followPitchFloor(0, 200 * 256, undefined, true), 72, "expanded pitch keeps terrain lift");
    assert.equal(followPitchFloor(250, 200 * 256), 250, "a steeper pitch is the player's own");
    assert.equal(followPitchFloor(150, 32768, 40), 168, "an active pitch shake raises it too");
}

// Both renderers, same hill, same frames: the same pitch and the same camera position.
{
    const SIZE = 66;
    const heights = new Int16Array(4 * SIZE * SIZE);
    // A ridge three tiles east of the player, 320 units high (the height map stores units of 8).
    for (let z = 0; z < SIZE; z++) for (let x = 35; x < 40; x++) heights[z * SIZE + x] = 40;
    const map = { mapX: 0, mapY: 0, heightMapSize: SIZE, borderSize: 0, heightMapData: heights };
    assert.equal(mapTileVertexHeight({ getMapForWorldTile: () => map } as any, 36, 32, 0), -320);
    assert.equal(mapTileVertexHeight({ getMapForWorldTile: () => map } as any, 32, 32, 0), 0);
    assert.equal(mapTileVertexHeight({ getMapForWorldTile: () => undefined } as any, 32, 32, 0), undefined);

    let cycle = 1000;
    setClientCycleProvider(() => cycle);
    const run = (backend: "WebGL" | "WebGPU") => {
        cycle = 1000;
        const camera = new Camera(32.5, -10, 32.5, 0, 512); // the flattest pitch
        const renderer: any = {
            osrsClient: {
                camera, followPlayerCamera: true, controlledPlayerServerId: 7,
                getCameraTargetPosition: () => undefined,
                playerEcs: {
                    getIndexForServerId: () => 0, size: () => 1,
                    getX: () => 32 * 128 + 64, getY: () => 32 * 128 + 64, getLevel: () => 0, getWorldViewId: () => -1,
                },
                clientPlugins: { handleCameraFollow: () => false, cameraFollowTarget: () => undefined, hdEnabled: () => false, isStretchingResizable: () => false },
            },
            playerPosUni: new Float32Array(2), mapDataLoadedNotified: true,
            mapManager: { getMapForWorldTile: () => map, isSceneReady: () => true },
            getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
            getPreferredMapForWorldTile: () => map,
            getMapLocalTile: (_map: unknown, x: number, y: number) => ({ x, y }),
            cameraTerrainPitchPressure: 0,
            cameraShakeEnabled: Array(5).fill(false), cameraShakeWaveAmplitude: Array(5).fill(0),
            followCamFocalInitialized: false, followCamFocalLastClientCycle: -1,
            followCamZoom: 1, followCamZoomTarget: 1, followCamWheel: 0,
            followCamRot: mat4.create(), followCamForwardAxis: vec3.fromValues(0, 0, -1), followCamForward: vec3.create(),
            getSceneViewportWidgetRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        };
        renderer.updateCameraTerrainPitchPressure = (x: number, z: number, plane: number, cycles: number) =>
            updateCameraTerrainPitchPressure(renderer, x, z, plane, cycles);
        renderer.sampleTileVertexHeightWorldUnits = (x: number, y: number, plane: number) =>
            sampleTileVertexHeightWorldUnits(renderer, x, y, plane);
        const frames: number[][] = [];
        for (let i = 0; i < 120; i++) {
            cycle += i % 3 === 0 ? 2 : 1;
            if (backend === "WebGPU") updateFollowCamera(renderer, i / 60, 1000 / 60);
            else updateCameraFollow(renderer, 1000 / 60, i / 60);
            frames.push([renderer.cameraTerrainPitchPressure, camera.getScenePitchAngle(), camera.getPosX(), camera.getPosZ()]);
        }
        return frames;
    };
    const webgl = run("WebGL");
    const webgpu = run("WebGPU");
    assert.deepEqual(webgpu, webgl);
    const last = webgl.at(-1)!;
    assert.ok(last[1] > 128 + 60 && last[1] <= 240, `the ridge lifts the flattest pitch (${last[1]})`);
    assert.ok(webgl[5][1] < last[1], "it eases in rather than jumping");
    setClientCycleProvider(undefined);
}

console.log("camera-pitch-floor: ok");
