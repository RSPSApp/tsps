import assert from "node:assert/strict";
import { mat4, vec3, vec4 } from "gl-matrix";

import { Camera, DEFAULT_NEAR_CLIP, NATIVE_NEAR_CLIP } from "../game/Camera";
import { updateCameraFollow } from "../render/render/camera2";
import { updateFollowCamera } from "../render/webgpu/camera";

// The native client clips faces 50 units (0.39 of a tile) in front of the camera. The follow
// camera uses that; plugin cameras (first person), scripted and free cameras keep 0.1.
assert.equal(NATIVE_NEAR_CLIP, 50 / 128);

function follow(backend: string, opts: { plugin?: boolean; following?: boolean } = {}): Camera {
    const camera = new Camera(0.5, -10, 0.5, 256, 512);
    const renderer: any = {
        osrsClient: {
            camera, followPlayerCamera: opts.following !== false, controlledPlayerServerId: 7,
            getCameraTargetPosition: () => undefined,
            playerEcs: {
                getIndexForServerId: () => 0, size: () => 1,
                getX: () => 64, getY: () => 64, getLevel: () => 0, getWorldViewId: () => -1,
            },
            clientPlugins: { cameraFollowTarget: () => undefined, handleCameraFollow: () => opts.plugin === true, hdEnabled: () => false, isStretchingResizable: () => false },
        },
        playerPosUni: new Float32Array(2), mapDataLoadedNotified: true,
        mapManager: { getMapForWorldTile: () => undefined },
        getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
        updateCameraTerrainPitchPressure() {}, cameraTerrainPitchPressure: 32768,
        cameraShakeEnabled: Array(5).fill(false),
        followCamZoom: 1, followCamZoomTarget: 1, followCamWheel: 0,
        followCamRot: mat4.create(), followCamForwardAxis: vec3.fromValues(0, 0, -1), followCamForward: vec3.create(),
        getSceneViewportWidgetRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        osrsClientRenderer: undefined,
    };
    renderer.osrsClient.renderer = { getCollisionFlagAt: () => 0 };
    const frame = () => backend === "WebGPU" ? updateFollowCamera(renderer, 0, 16) : updateCameraFollow(renderer, 16, 0);
    frame();
    camera.update(800, 600);
    return camera;
}

/** Clip-space z/w of a point `depth` tiles in front of the camera: below -1 is clipped. */
function ndcDepth(camera: Camera, depth: number): number {
    const p = vec4.transformMat4(vec4.create(), vec4.fromValues(0, 0, -depth, 1), camera.projectionMatrix);
    return p[2] / p[3];
}

for (const backend of ["WebGL", "WebGPU"]) {
    const following = follow(backend);
    assert.equal(following.nearClip, NATIVE_NEAR_CLIP, backend);
    assert.ok(ndcDepth(following, 0.3) < -1, `${backend}: 38 units away is clipped`);
    assert.ok(ndcDepth(following, 0.45) > -1, `${backend}: 58 units away is drawn`);

    const plugin = follow(backend, { plugin: true });
    assert.equal(plugin.nearClip, DEFAULT_NEAR_CLIP, `${backend}: a plugin camera keeps the close plane`);
    assert.ok(ndcDepth(plugin, 0.3) > -1);

    assert.equal(follow(backend, { following: false }).nearClip, DEFAULT_NEAR_CLIP, `${backend}: scripted and free cameras too`);
}

console.log("follow-near-clip: ok");
