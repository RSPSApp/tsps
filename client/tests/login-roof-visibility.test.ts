import "./browser-self";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GameState } from "../game/login/GameState";
import { RoofCutaway } from "../render/RoofCutaway";
import { TILE_FLAG_UNDER_ROOF } from "../game/scene/TileRenderFlags";
import type { WebGLOsrsRendererHost } from "../render/render/hostInterface";
import { computeWebGPURoofPlaneLimit } from "../render/webgpu/frameConfig";
import type { WebGPURenderer } from "../render/webgpu/WebGPURenderer";

test("authored login cameras keep upper floors on both renderers", async () => {
    const pico = require("picogl");
    pico.PicoGL = pico;
    const { computeFrameRoofPlaneLimit } = await import("../render/render/camera/roof");
    const point = { x: 1, y: 1 };
    const map = { mapX: 0, mapY: 0, getTileRenderFlag: () => TILE_FLAG_UNDER_ROOF };
    const mapManager = { getMap: () => map, getMapForWorldTile: () => map };
    const client = {
        gameState: GameState.LOGIN_SCREEN, scenePreviewEnabled: false, loadedCache: {}, roofsHidden: true,
        loginState: { presentation: { liveScene: true } }, followPlayerCamera: true,
        isLoggedIn: () => client.gameState === GameState.LOGGED_IN,
        clientPlugins: { roofCutaway: () => undefined },
        camera: { getPosX: () => point.x, getPosZ: () => point.y, getScenePitchAngle: () => 128 },
        getCameraTargetPosition: () => undefined, playerEcs: { size: () => 0 },
    };
    const gl = {
        osrsClient: client, mapManager, maxLevel: 3, roofCutaway: new RoofCutaway(),
        getCameraTileXY: () => point, getPlayerTileXY: () => point, getRoofTargetTile: () => point,
        getPlayerRawPlane: () => 0, getCameraPitchRs: () => 128, getControlledPlayerWorldViewId: () => -1,
    } as unknown as WebGLOsrsRendererHost;
    const gpu = { osrsClient: client, mapManager, getPlayerRawPlane: () => 0 } as unknown as WebGPURenderer;
    const limits = () => [computeFrameRoofPlaneLimit(gl), computeWebGPURoofPlaneLimit(gpu)];
    assert.deepEqual(limits(), [3, 3], "preview roofs ignore the saved gameplay preference");
    client.roofsHidden = false;
    assert.deepEqual(limits(), [3, 3], "preview roofs ignore player line-of-sight flags");
    client.scenePreviewEnabled = true;
    assert.deepEqual(limits(), [0, 0], "the editor retains its own scene visibility");
    client.scenePreviewEnabled = false;
    client.gameState = GameState.LOGGED_IN;
    assert.deepEqual(limits(), [0, 0], "gameplay resumes normal roof culling");
});
