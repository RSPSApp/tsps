import assert from "node:assert/strict";
import { mat4, vec3 } from "gl-matrix";

import { Camera } from "../game/Camera";
import { updateCameraFollow } from "../render/render/camera2";
import { updateFollowCamera } from "../render/webgpu/camera";

// The follow camera's distance scales with the range viewport_setzoom sets (256 to 320 by
// default). The orbit read two fields nothing wrote, so a script's range had no effect.
function distance(backend: string, range?: [number, number], viewportHeight = 334): number {
    const camera = new Camera(0.5, -10, 0.5, 256, 512);
    if (range) camera.setViewportZoomRange(range[0], range[1]);
    const renderer: any = {
        osrsClient: {
            camera, followPlayerCamera: true, controlledPlayerServerId: 7,
            getCameraTargetPosition: () => undefined,
            playerEcs: {
                getIndexForServerId: () => 0, size: () => 1,
                getX: () => 64, getY: () => 64, getLevel: () => 0, getWorldViewId: () => -1,
            },
            clientPlugins: { handleCameraFollow: () => false, cameraFollowTarget: () => undefined, hdEnabled: () => false, isStretchingResizable: () => false },
        },
        playerPosUni: new Float32Array(2), mapDataLoadedNotified: true,
        mapManager: { getMapForWorldTile: () => undefined },
        getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
        updateCameraTerrainPitchPressure() {}, cameraTerrainPitchPressure: 32768,
        cameraShakeEnabled: Array(5).fill(false),
        followCamZoom: 1, followCamZoomTarget: 1, followCamWheel: 0,
        followCamRot: mat4.create(), followCamForwardAxis: vec3.fromValues(0, 0, -1), followCamForward: vec3.create(),
        getSceneViewportWidgetRect: () => ({ x: 0, y: 0, width: 512, height: viewportHeight }),
    };
    if (backend === "WebGPU") updateFollowCamera(renderer, 0, 16);
    else updateCameraFollow(renderer, 16, 0);
    return Math.hypot(camera.getPosX() - 0.5, camera.getPosZ() - 0.5);
}

for (const backend of ["WebGL", "WebGPU"]) {
    const base = distance(backend);
    assert.ok(base > 1, `${backend}: the camera stands off the player (${base})`);
    assert.ok(Math.abs(distance(backend, [512, 640]) / base - 2) < 0.02, `${backend}: twice the range, twice the distance`);
    // A viewport 100 pixels taller than 334 uses the far end of the range.
    const tall = distance(backend, undefined, 434);
    assert.ok(Math.abs(tall / base - 320 / 256) < 0.02, `${backend}: ${tall / base}`);
    assert.ok(Math.abs(distance(backend, [256, 256], 434) / base - 1) < 0.02, `${backend}: a flat range ignores the height`);
}

console.log("follow-zoom-range: ok");
