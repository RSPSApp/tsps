import { processWidgetScrollWheelInput } from "../game/widgets/input/widgetScrollWheelInput";
import assert from "node:assert/strict";
import fs from "node:fs";

import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { PerformanceConfig, PerformanceMode } from "../game/performance/PerformanceConfig";
import { initPerformancePolicy, refreshPerformancePolicy } from "../game/performance/PerformancePolicy";
import { Camera } from "../game/Camera";
import type { WeatherFrameTargets } from "../game/plugins/realweather/webgpu/WeatherFrame";
import { InputManager } from "../game/InputManager";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { WeatherMapRefresh } from "../render/loader/WeatherMapRefresh";
import { RoofCutaway } from "../render/RoofCutaway";
import { SceneFrameHold } from "../render/SceneFrameHold";
import { SCENE_UNIFORM_FLOATS, SCENE_WEATHER_WIND_OFFSET } from "../render/webgpu/bindings";

// The renderer shares the client shell; only its bundled assets need Node loaders.
require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) {
    require.extensions[ext] = (module, file) => { module.exports = file; };
}
(globalThis as any).self = globalThis;
const { WebGPURenderer } = require("../render/webgpu/WebGPURenderer");
const { WorldResources } = require("../render/webgpu/WorldResources");
const { WebgpuUiPresentation } = require("../render/webgpu/ui/presentation");

const noop = () => {};
const settings = new ConfigManager();
settings.setConfigValue(PerformanceConfig, "mode", PerformanceMode.HIGH);
initPerformancePolicy(settings);
const renderer = Object.create(WebGPURenderer.prototype);
let loggedIn = true;
let viewport = { x: 354, y: 4, width: 512, height: 334 };
const scissors: number[][] = [];
let scale = 1;
// The player's square can be drawn; a teleport to an unbuilt square clears it.
let squareReady = true;
let geometryReloads = 0;
// Texture copies, as "from>to" by label: the held world (heldScene.ts) goes in and out of the canvas.
const copies: string[] = [];
const canvasTexture = { label: "canvas", width: 1466, height: 763, format: "bgra8unorm", createView: () => ({}) };
Object.assign(renderer, {
    canvas: { width: 1466, height: 763, style: { clipPath: "" } },
    depthView: {},
    depthWidth: 1466,
    depthHeight: 763,
    skyColor: [0.5, 0.7, 1, 1],
    context: { getCurrentTexture: () => canvasTexture },
    device: {
        createShaderModule: noop, createBindGroupLayout: noop, createPipelineLayout: noop,
        createSampler: noop, createBindGroup: noop,
        createRenderPipeline: (desc: any) => desc.fragment.entryPoint,
        createCommandEncoder: () => ({
            beginRenderPass: () => ({
                setPipeline: noop, setBindGroup: noop, draw: noop,
                setScissorRect: (...args: number[]) => scissors.push(args), end: noop,
            }),
            copyTextureToTexture: (from: any, to: any) => copies.push(`${from.texture.label}>${to.texture.label}`),
            finish: noop,
        }),
        createTexture: (desc: any) => ({ ...desc, width: desc.size[0], height: desc.size[1], createView: () => ({}), destroy: noop }),
        queue: { submit: noop },
    },
    hdMapMaterials: false,
    roofCutawayGeometry: false,
    world: { selectExtension: noop, sceneData: new Float32Array(SCENE_UNIFORM_FLOATS) },
    osrsClient: {
        clientPlugins: new ClientPluginManager(),
        isLoggedIn: () => loggedIn,
        camera: new Camera(0, 0, 0, 256, 0),
        inputManager: new InputManager(),
        playerEcs: { size: () => 0 },
        worldViewManager: { interpolateEntities: noop, flattenedNpcs: new Set() },
        activeWorldEntityIds: [],
        getFrameCycle: () => 0,
        ambientSounds: { frame: noop },
        widgetManager: { rootInterface: 548 },
        roofsHidden: true,
        renderDistance: 25,
        lodDistance: 0,
    },
    mapManager: {
        mapSquares: new Map(), cleanUp: () => geometryReloads++,
        setStreamingPolicy: noop,
        visibleMaps: [], worldEntityMapIds: new Set(), update: noop, getGridTileBounds: () => undefined,
        isSquareDrawnAt: () => squareReady,
        getMap: () => undefined, getMapForWorldTile: () => undefined,
    },
    stats: { frameCount: 1 },
    sceneFrameHold: new SceneFrameHold(), earlyScene: { clear: noop },
    weatherMapRefresh: new WeatherMapRefresh(),
    roofCutaway: new RoofCutaway(),
    sceneBuilds: new Map(), mapLoadEpoch: 0,
    instances: { invalidate: noop }, mapsToLoad: { clear: noop }, worldEntityLoadTokens: new Map(),
    cameraShakeEnabled: Array(5).fill(false),
    cameraShakeRandomAmplitude: Array(5).fill(0),
    cameraShakeWaveAmplitude: Array(5).fill(0),
    cameraShakeWaveSpeed: Array(5).fill(0),
    cameraShakeWavePhase: Array(5).fill(0),
    cameraShakeLastClientCycle: -1,
    playerPosUni: new Float32Array(2),
    interactionHost: { getRoofPlaneLimit: () => 3 },
    editorOverlays: { draw: noop, encodeCapture: noop },
    worldEntityOverlays: new Map(),
    getSceneViewportWidgetRect: () => viewport,
    computeUiRenderMetrics: () => ({ renderScaleX: scale, renderScaleY: scale }),
    handleInput: noop,
    updateClientTickPhase: noop,
    applyReadyMaps: noop,
    updateSkyColor: noop,
    writeSceneUniforms: noop,
    scenePipelinesReady: true,
});

const fills: number[][] = [];
const clears: number[][] = [];
const hudCanvas = {
    style: { display: "none" },
    getContext: () => ({
        setTransform: noop,
        fillRect: (...args: number[]) => fills.push(args),
        clearRect: (...args: number[]) => clears.push(args),
    }),
};
const presentation = Object.create(WebgpuUiPresentation.prototype);
Object.assign(presentation, {
    renderer, hudFxCanvas: hudCanvas,
    loadingMessageOverlay: { update: noop, isVisible: () => false },
});

function render() {
    canvasTexture.width = renderer.canvas.width;
    canvasTexture.height = renderer.canvas.height;
    scissors.length = 0;
    fills.length = 0;
    clears.length = 0;
    renderer.render(1000, 16, false);
    if (loggedIn) presentation.updateHudFx(1000, 16, renderer.canvas.width, renderer.canvas.height);
}

// The world waits for its pipelines' background compile; the frame still draws the interface.
renderer.scenePipelinesReady = false;
render();
assert.deepEqual(scissors, [], "No world pass while the scene pipelines compile");
renderer.scenePipelinesReady = true;
render();
assert.deepEqual(scissors, [[354, 4, 512, 334]], "World geometry stays inside the fixed viewport");
assert.equal(renderer.osrsClient.camera.viewportWidth, 512);
assert.equal(renderer.osrsClient.camera.viewportHeight, 334);
assert.deepEqual(fills, [[0, 0, 1466, 763]], "Sky and post-processing outside the scene are black");
assert.deepEqual(clears.at(-1), [354, 4, 512, 334], "The mask leaves the scene visible");
assert.equal(hudCanvas.style.display, "");
assert.equal(renderer.canvas.style.clipPath, "", "Canvas input must still reach the gameframe controls");

const scenePlugins = renderer.osrsClient.clientPlugins;
renderer.world.flushSceneUniforms = noop;
renderer.cameraPosUni = new Float32Array(2);
renderer.sceneHslOverride = new Float32Array(4);
renderer.osrsClient.getCameraTargetPosition = () => undefined;
renderer.sampleHeightAtExactPlane = () => -7;
scenePlugins.writeWeatherWind = (data: Float32Array, offset: number) => data.set([1, 2, 3, 4], offset);
scenePlugins.scenerySettings = () => ({
    drawDistance: 154, detailDistance: 40, fog: { mode: "relative", endFraction: 0.8, fadeFraction: 0.5 }, fogHeight: 16,
});
WebGPURenderer.prototype.writeSceneUniforms.call(renderer, 1);
assert.deepEqual(Array.from(renderer.world.sceneData.slice(66, 68)), [16, -7], "WebGPU anchors the ring at the ground");
assert.deepEqual(Array.from(renderer.world.sceneData.slice(SCENE_WEATHER_WIND_OFFSET)), [1, 2, 3, 4],
    "weather wind has its own aligned uniform slot");
assert.equal(renderer.world.sceneData[68], 0, "wind does not enable smooth banding");
scenePlugins.gpuSettings = () => ({ smoothBanding: true });
WebGPURenderer.prototype.writeSceneUniforms.call(renderer, 1);
assert.equal(renderer.world.sceneData[68], 1, "the smooth banding flag has its own scalar slot");
assert.deepEqual(Array.from(renderer.world.sceneData.slice(SCENE_WEATHER_WIND_OFFSET)), [1, 2, 3, 4]);
delete scenePlugins.gpuSettings;
render();
assert.equal(renderer.frameScenery.distance, 154, "scenery stays visible beyond the fog ring");
scenePlugins.scenerySettings = () => ({ drawDistance: 154, detailDistance: 40, fog: { mode: "off" }, fogHeight: 16 });
WebGPURenderer.prototype.writeSceneUniforms.call(renderer, 1);
assert.deepEqual(Array.from(renderer.world.sceneData.slice(66, 68)), [0, 0], "Fog Off clears the last frame's height");
delete scenePlugins.writeWeatherWind;
delete scenePlugins.scenerySettings;
delete renderer.sampleHeightAtExactPlane;
delete renderer.osrsClient.getCameraTargetPosition;

// Performance changes only world attachments. The input viewport and HUD stay in canvas pixels.
settings.setConfigValue(PerformanceConfig, "sceneResolution", 50);
refreshPerformancePolicy();
render();
const scaled = renderer.scenePresent;
assert.equal(scaled.pipeline, "fs_upscale");
assert.deepEqual([scaled.texture.width, scaled.texture.height, renderer.depthWidth, renderer.depthHeight],
    [733, 382, 733, 382]);
assert.deepEqual(scissors, [[177, 2, 256, 168]]);
assert.deepEqual(clears.at(-1), [354, 4, 512, 334]);
assert.equal(renderer.osrsClient.camera.viewportWidth, 512);
scenePlugins.gpuSettings = () => ({ fxaa: true });
render();
assert.equal(renderer.scenePresent.pipeline, "fs_fxaa");
assert.equal(scaled.texture, undefined, "changing the presentation path releases the old target");
delete scenePlugins.gpuSettings;
settings.setConfigValue(PerformanceConfig, "sceneResolution", 0);
refreshPerformancePolicy();
render();
assert.equal(renderer.scenePresent, undefined, "native rendering skips the extra pass");
assert.equal(renderer.depthWidth, 1466);

const fullResolutionSelectExtension = renderer.world.selectExtension;
let hdFrameSize: number[] | undefined;
let hdSkyDraws = 0;
let hdActive = false;
let hdWorldDrawn: boolean | undefined;
renderer.world.extension = {
    isActive: () => hdActive,
    shaders: {},
    sceneColorFormat: "rgba16float",
    drawBackground: () => { hdSkyDraws++; },
    afterScene: (_host: unknown, _encoder: unknown, frame: { colorTexture: GPUTexture; depthTexture: GPUTexture; worldDrawn: boolean }) => {
        hdFrameSize = [frame.colorTexture.width, frame.colorTexture.height, frame.depthTexture.width, frame.depthTexture.height];
        hdWorldDrawn = frame.worldDrawn;
    },
};
renderer.world.selectExtension = (active: boolean) => { renderer.world.extensionActive = active; };
renderer.osrsClient.clientPlugins.hdSettings = () => ({ sceneResolutionScale: 50, antiAliasingMode: "DISABLED" });
renderer.onResize(1466, 763);
assert.equal(renderer.sceneColorTexture, undefined, "Resizing with HD disabled does not allocate an HDR target");
hdActive = true;
render();
assert.deepEqual(hdFrameSize, [733, 382, 733, 382], "WebGPU HD renders color and depth at the selected scale");
assert.equal(hdWorldDrawn, true);
// While the scene pipelines compile the extension still composites the frame, and is told that
// the world is not in it.
const skyDrawsSoFar = hdSkyDraws;
renderer.scenePipelinesReady = false;
render();
assert.equal(hdWorldDrawn, false, "the extension must not draw onto a world that was not drawn");
renderer.scenePipelinesReady = true;
render();
assert.equal(hdWorldDrawn, true);
hdSkyDraws = skyDrawsSoFar;
assert.deepEqual(scissors, [[177, 2, 256, 168]], "World clipping follows the scaled render target");
assert.equal(renderer.osrsClient.camera.viewportWidth, 512, "Input and UI retain the native viewport");
assert.equal(canvasTexture.width, 1466);

const fogRenderer = Object.create(WebGPURenderer.prototype);
let targetPlane: number | undefined = 1;
let fogMode = "custom";
const sampledPlanes: number[] = [];
Object.assign(fogRenderer, {
    canvas: renderer.canvas, skyColor: renderer.skyColor, cameraPosUni: new Float32Array(2),
    playerPosUni: new Float32Array([3211.5, 3423.5]), sceneHslOverride: new Float32Array(4),
    world: { sceneData: new Float32Array(SCENE_UNIFORM_FLOATS), flushSceneUniforms: noop },
    osrsClient: {
        camera: renderer.osrsClient.camera, renderDistance: 25,
        getCameraTargetPosition: () => targetPlane === undefined ? undefined : { level: targetPlane },
        clientPlugins: {
            gpuSettings: () => undefined,
            hdEnabled: () => true,
            writeWeatherWind: noop,
            hdSettings: () => ({ drawDistance: 60, fogDepthMode: "DYNAMIC", fogHeight: 16 }),
            scenerySettings: () => ({
                drawDistance: 80, detailDistance: 40, fogHeight: 24, fog: { mode: fogMode, start: 30, end: 60 },
            }),
        },
    },
    mapManager: { getMapForWorldTile: () => ({ mapX: 50, mapY: 53, getTileRenderFlag: (plane: number) => plane === 2 ? 2 : 0 }) },
    getPlayerRawPlane: () => 0,
    sampleHeightAtExactPlane: (_x: number, _z: number, plane: number) => { sampledPlanes.push(plane); return -2 - plane; },
});
fogRenderer.writeSceneUniforms(0);
assert.deepEqual([...fogRenderer.world.sceneData.slice(60, 62)], [60, 30]);
assert.deepEqual([...fogRenderer.world.sceneData.slice(66, 68)], [24, -4], "The ring follows the spectator's bridge surface");
targetPlane = undefined;
fogRenderer.writeSceneUniforms(0);
assert.deepEqual([...fogRenderer.world.sceneData.slice(66, 68)], [24, -2], "Leaving spectator mode restores the controlled player's floor");
fogMode = "off";
fogRenderer.writeSceneUniforms(0);
assert.deepEqual([...fogRenderer.world.sceneData.slice(66, 68)], [0, 0]);
assert.deepEqual(sampledPlanes, [2, 0], "Off disables sampling and clears the previous ring height");

let replaceVanillaSkyboxes = true;
const scriptedDraws: Array<[GPUTextureFormat, number]> = [];
renderer.osrsClient.clientPlugins.hdSettings = () => ({
    sceneResolutionScale: 50, antiAliasingMode: "DISABLED", replaceVanillaSkyboxes,
});
renderer.scriptedSkybox = {
    setModel: noop,
    draw: (_pass: unknown, _camera: unknown, format: GPUTextureFormat, samples: number) => scriptedDraws.push([format, samples]),
};
const previousRawPlane = renderer.getPlayerRawPlane;
const previousPlayerPos = renderer.playerPosUni.slice();
renderer.getPlayerRawPlane = () => 0;
renderer.setSkybox(61359);
renderer.playerPosUni.set([3211, 3423]);
render();
assert.deepEqual(scriptedDraws, [["rgba16float", 1]], "An ordinary area keeps the scripted sky in the active HDR world pass");
assert.equal(hdSkyDraws, 1, "A retained scripted sky takes precedence over the procedural layer");
renderer.playerPosUni.set([2996, 7850]);
render();
assert.equal(scriptedDraws.length, 1, "An authored area can replace the scripted sky");
assert.equal(hdSkyDraws, 2);
replaceVanillaSkyboxes = false;
render();
assert.equal(scriptedDraws.length, 2, "Disabling replacement keeps the scripted model in that area");
renderer.setSkybox(-1);
renderer.scriptedSkybox = undefined;
renderer.getPlayerRawPlane = previousRawPlane;
renderer.playerPosUni.set(previousPlayerPos);
let weatherSource: unknown, weatherFrame: WeatherFrameTargets | undefined;
scenePlugins.realWeather = () => ({ weather: false, lighting: false });
renderer.weatherPass = {
    ensureSource: (...args: unknown[]) => { weatherSource = args; return {}; },
    encode: (_host: unknown, _encoder: unknown, frame: WeatherFrameTargets) => { weatherFrame = frame; },
    dispose: noop,
};
render();
assert.deepEqual(weatherSource, [733, 382, "rgba16float"]);
assert.ok(weatherFrame);
assert.equal(weatherFrame.colorView, renderer.sceneColorView);
assert.equal(weatherFrame.depthView, renderer.depthView);
assert.deepEqual([weatherFrame.width, weatherFrame.height, weatherFrame.linearColor], [733, 382, true]);
assert.deepEqual(weatherFrame.clip, { x: 177, y: 2, width: 256, height: 168 });
delete scenePlugins.realWeather;
renderer.weatherPass = undefined;

const hdrTexture = renderer.sceneColorTexture;
let hdrDestroyed = false;
hdrTexture.destroy = () => { hdrDestroyed = true; };
hdActive = false;
render();
assert.equal(renderer.sceneColorTexture, undefined, "Disabling HD releases its HDR target");
assert.equal(hdrDestroyed, true);
hdActive = true;
render();
assert.notEqual(renderer.sceneColorTexture, hdrTexture, "Re-enabling HD creates a usable target again");
assert.deepEqual(hdFrameSize, [733, 382, 733, 382]);
renderer.world.extension = undefined;
renderer.world.extensionActive = false;
renderer.world.selectExtension = fullResolutionSelectExtension;
delete renderer.osrsClient.clientPlugins.hdSettings;
render();
assert.equal(renderer.depthWidth, 1466, "Disabling HD restores full-size world depth");

renderer.osrsClient.followPlayerCamera = false;
renderer.osrsClient.camera.setScriptedPosition(10, 0, 0, 6, 0);
renderer.render(1020, 20, false);
assert.equal(renderer.osrsClient.camera.getPosX(), 6 / 128, "WebGPU advances captured camera rates while player following is disabled");
renderer.osrsClient.camera.clearScriptedCamera();

const camera = renderer.osrsClient.camera;
camera.setScriptedPosition(10, 0, 0, 6, 0);
camera.setViewPitchOverride(200);
const beforeShake = [...camera.pos], beforeYaw = camera.yaw;
let shaken: { x: number; pitch: number } | undefined;
renderer.mapManager.visibleMaps.push({
    canRender: () => true, hasSunkenLocs: () => false,
    updateAnimatedLocs: noop,
    drawOpaque: () => { shaken = { x: camera.getPosX(), pitch: camera.getScenePitchAngle() }; },
    drawAlpha: noop,
});
renderer.setCameraShakeSlot(0, 0, 128, 100, 1);
renderer.setCameraShakeSlot(4, 0, 20, 100, 1);
render();
assert.ok(shaken && shaken.x > beforeShake[0], "WebGPU applies positional camera shake while drawing scenery");
assert.ok(shaken && shaken.pitch > 200, "pitch shake affects scripted view overrides");
assert.deepEqual([...camera.pos], beforeShake, "shake does not accumulate into the next frame's camera position");
assert.equal(camera.yaw, beforeYaw);
assert.equal(camera.getViewPitchOverride(), 200, "the baseline view angle is restored for overlays");
renderer.clearCameraShake();
assert.equal(renderer.computeCameraShakeOffsets(1).active, false, "camera reset can clear WebGPU shake slots");
renderer.mapManager.visibleMaps.length = 0;
camera.applySmoothing(4);
assert.equal(camera.getPosX(), beforeShake[0] + 6 / 128, "render shake leaves the unfinished movement target intact");
camera.clearScriptedCamera();
camera.setScriptedPitchUnlocked(true);
camera.setScriptedLook(camera.getPosX(), camera.getPosY() + 10, camera.getPosZ(), 232, 232);
const verticalPitch = camera.getScenePitchAngle();
assert.equal(verticalPitch, 511);
renderer.setCameraShakeSlot(4, 0, 20, 100, 1);
const restoreVertical = renderer.applyCameraShake(1);
assert.ok(restoreVertical);
assert.equal(camera.getScenePitchAngle(), 383, "rendered pitch shake keeps its OSRS clamp");
restoreVertical();
assert.equal(camera.getScenePitchAngle(), verticalPitch, "restoration preserves unlocked scripted pitch beyond the first-person clamp");
renderer.clearCameraShake();
camera.clearScriptedCamera();

// Hiding widgets still masks the world to its viewport.
renderer.uiHidden = true;
render();
assert.equal(hudCanvas.style.display, "");
renderer.uiHidden = false;

// HiDPI keeps the logical camera size while scaling the same scene/frame rectangle.
scale = 2;
renderer.canvas.width *= 2;
renderer.canvas.height *= 2;
viewport = { x: 708, y: 8, width: 1024, height: 668 };
render();
assert.deepEqual(scissors, [[708, 8, 1024, 668]]);
assert.equal(renderer.osrsClient.camera.computeViewportMetricsForSize(1024, 668).unitViewportHeight, 334);

// Small windows crop the scene without issuing an out-of-bounds WebGPU scissor.
renderer.canvas.width = 400;
renderer.canvas.height = 200;
viewport = { x: 4, y: 4, width: 512, height: 334 };
render();
assert.deepEqual(scissors, [[4, 4, 396, 196]]);

// Returning to a resizable frame fills the canvas and resets the camera's unit scale.
renderer.osrsClient.widgetManager.rootInterface = 161;
viewport = { x: 0, y: 0, width: 400, height: 200 };
render();
assert.deepEqual(scissors, [[0, 0, 400, 200]]);
assert.deepEqual(fills, [], "Resizable mode removes the gutter mask");
assert.equal(hudCanvas.style.display, "none");
assert.equal(renderer.osrsClient.camera.computeViewportMetricsForSize(400, 200).unitViewportHeight, 200);
const idleClears = clears.length;
presentation.updateHudFx(1000, 16, renderer.canvas.width, renderer.canvas.height);
assert.equal(clears.length, idleClears, "An idle HUD FX canvas is hidden without clearing its backing store");

// Native toplevel_resize's fixed cutscene policy changes the camera's actual
// viewport even when its root widget continues to fill the whole canvas.
const previousFov = camera.getViewportFovValues();
renderer.canvas.width = 1000;
renderer.canvas.height = 2000;
viewport = { x: 0, y: 0, width: 1000, height: 2000 };
camera.setViewportFovValues(256, 256);
camera.setClampFov(512, 512, 512, 512);
render();
assert.deepEqual(scissors, [[0, 673, 1000, 654]], "Cutscene geometry uses the camera's effective viewport, not its full root widget");
assert.deepEqual(clears.at(-1), [0, 673, 1000, 654], "Sky/post-processing in the cutscene margins are masked black");
assert.equal(hudCanvas.style.display, "");

renderer.canvas.width = 1600;
renderer.canvas.height = 700;
viewport = { x: 0, y: 0, width: 1600, height: 700 };
render();
assert.deepEqual(scissors, [[263, 0, 1074, 700]], "Resizing a clamped scene updates the actual side margins");
assert.deepEqual(clears.at(-1), [263, 0, 1074, 700]);

camera.setClampFov(0, 0, 0, 0);
camera.setViewportFovValues(previousFov.low, previousFov.high);
renderer.canvas.width = 400;
renderer.canvas.height = 200;
viewport = { x: 0, y: 0, width: 400, height: 200 };
render();
assert.deepEqual(scissors, [[0, 0, 400, 200]], "Leaving the cutscene restores ordinary world clipping");
assert.deepEqual(fills, [], "Restoring the ordinary viewport removes the margin mask");

loggedIn = false;
render();
assert.deepEqual(scissors, [], "Login has no world scissor");
// The editor streams and renders scenery without a logged-in player.
let streamed = 0, worldDraws = 0, overlayDraws = 0, inputs = 0;
renderer.osrsClient.loadedCache = {};
renderer.osrsClient.scenePreviewEnabled = true;
renderer.osrsClient.camera.snapToPosition(3090, -10, 3520);
renderer.mapManager.update = () => streamed++;
renderer.handleInput = () => inputs++;
renderer.mapManager.visibleMaps = [{ canRender: () => true, hasSunkenLocs: () => false, updateAnimatedLocs: noop,
    drawOpaque: (_pass: unknown, plane: number) => { assert.equal(plane, 1); worldDraws++; }, drawAlpha: noop }];
renderer.interactionHost.getRoofPlaneLimit = () => 1;
renderer.overlays = { update: noop, drawGroundItems: noop, drawWorld: () => overlayDraws++, drawScreen: () => overlayDraws++ };
render();
assert.equal(streamed, 1, "editor streams map squares while logged out");
assert.equal(inputs, 1, "free-camera input runs during the editor preview");
assert.equal(worldDraws, 1, "WebGPU draws editor scenery at the editor's height limit");
assert.equal(overlayDraws, 2, "editor highlights draw in both overlay passes");
assert.deepEqual(Array.from(renderer.playerPosUni), [3090, 3520], "fog centres on the editor camera");
renderer.osrsClient.scenePreviewEnabled = false;
render();
assert.equal(streamed, 1, "leaving the editor stops logged-out map streaming");
assert.equal(worldDraws, 1, "leaving the editor restores the login surface");
// Exercise the actual WebGPU render ordering: Settings consumes wheel during handleInput,
// before HD follows the player. Capturing raw wheel before this boundary zooms through modals.
loggedIn = true;
renderer.mapManager.visibleMaps = [];
renderer.osrsClient.followPlayerCamera = true;
renderer.osrsClient.camera.setViewPitchOverride(undefined);
renderer.osrsClient.clientPlugins.hdEnabled = () => true;
const wheelInput = new InputManager();
Object.assign(wheelInput, { wheelDeltaY: 120, mouseX: 100, mouseY: 100 });
renderer.osrsClient.inputManager = wheelInput;
let handler = 36;
renderer.handleInput = () => processWidgetScrollWheelInput(
    { getCs2Vm: () => ({ context: { getViewportFovValues: noop }, scriptCallbackListeners: new Set(), invokeEventHandler: noop }) } as any,
    { input: wheelInput, mx: 100, hits: [{ uid: 2, eventHandlers: { onScroll: { scriptId: handler } } }] } as any,
    { isEffectivelyHidden: () => false } as any,
    { isDraggingWidget: false } as any,
);
renderer.followCamWheel = 0;
render();
assert.equal(geometryReloads, 1, "switching HD geometry reloads the active scene");
assert.equal(renderer.mapLoadEpoch, 1, "a worker build from the old layout cannot enter the new scene");
assert.equal(wheelInput.wheelDeltaY, 0, "Settings owns the native wheel");
assert.equal(renderer.followCamWheel, 0, "WebGPU HD must not capture wheel before Settings consumes it");
handler = 39;
wheelInput.wheelDeltaY = 120;
render();
assert.equal(renderer.followCamWheel, 120, "native viewport zoom still forwards the original delta to HD");
assert.equal(geometryReloads, 1, "continued HD frames keep the new scene");
renderer.osrsClient.clientPlugins.roofCutawayEnabled = () => true;
render();
assert.equal(geometryReloads, 2, "enabling Immersive Roofs rebuilds the active scene");
assert.equal(renderer.mapLoadEpoch, 2, "cancel any map builds for the old batching mode");
render();
assert.equal(geometryReloads, 2, "steady immersive frames keep their geometry");
renderer.osrsClient.clientPlugins.roofCutawayEnabled = () => false;
render();
assert.equal(geometryReloads, 3, "disabling Immersive Roofs restores stock batches");
assert.equal(renderer.mapLoadEpoch, 3);

renderer.followCamWheel = 0;
wheelInput.wheelDeltaY = 0;
wheelInput.pinchZoomDelta = 0.25;
wheelInput.viewportWheelDeltaY = 0;
render();
assert.equal(renderer.followCamWheel, 0.25, "viewport ownership preserves a fractional pinch for HD after clearWheel");
assert.equal(wheelInput.getCameraZoomDelta(), 0, "native viewport dispatch consumes the gesture exactly once");
renderer.followCamWheel = 0;
renderer.osrsClient.camera.setViewPitchOverride(200);
wheelInput.wheelDeltaY = 120;
wheelInput.viewportWheelDeltaY = 0;
render();
assert.equal(renderer.followCamWheel, 0, "close camera never accumulates a stale HD wheel delta");
renderer.osrsClient.camera.setViewPitchOverride(undefined);
renderer.handleInput = noop;
wheelInput.wheelDeltaY = 120;
wheelInput.viewportWheelDeltaY = 0;
render();
assert.equal(renderer.followCamWheel, 120, "unclaimed world wheel still zooms when the HUD has no viewport listener");

// A teleport to a square that is still building presents the last world drawn, with the interface
// over it, instead of the bare sky (issue #2017).
renderer.handleInput = noop;
let uiDraws = 0;
renderer.ui = { update: noop, draw: () => uiDraws++ };
copies.length = 0;
renderer.stats.frameCount = 16;
render();
assert.ok(copies.includes("canvas>held-scene"), "the world is copied out every few frames while its square is ready");
renderer.stats.frameCount = 17;
copies.length = 0;
render();
assert.deepEqual(copies, [], "but not every frame");
// A frame without the world (its pipelines still compile) is not a world to hold.
renderer.scenePipelinesReady = false;
renderer.stats.frameCount = 32;
render();
assert.deepEqual(copies, [], "the empty frame is not copied out as the last world drawn");
renderer.scenePipelinesReady = true;
renderer.stats.frameCount = 17;
copies.length = 0;
scissors.length = 0;
squareReady = false;
uiDraws = 0;
render();
assert.deepEqual(copies, ["held-scene>canvas"], "the held world is put back");
assert.deepEqual(scissors, [], "no world pass while the destination builds");
assert.equal(uiDraws, 1, "the interface and loading box still draw over it");
squareReady = true;
copies.length = 0;
render();
assert.ok(scissors.length > 0 && !copies.includes("held-scene>canvas"), "built: the live world again");
// A held world doesn't outlive a resize, or the session.
renderer.canvas.width = 500;
squareReady = false;
copies.length = 0;
render();
assert.deepEqual(copies, [], "a copy of another size is never presented");
squareReady = true;
render();
loggedIn = false;
render();
loggedIn = true;
squareReady = false;
copies.length = 0;
render();
assert.deepEqual(copies, [], "a new session holds nothing from the last one");
squareReady = true;

// Changing an extension's sampler or shadow texture refreshes both groups without recreating its layouts.
const worldResources = Object.create(WorldResources.prototype);
const normalEntries = [{ binding: 9, resource: "new shadow texture" }];
const depthEntries = [{ binding: 9, resource: "depth placeholder" }];
let bindingsChanged = true;
let bindGroupBuilds = 0;
const pipelinePair = [{}, {}];
const compactBase = [{}, {}];
const compactExtension = [{}, {}];
Object.assign(worldResources, {
    extension: {
        bindGroupEntries: normalEntries, depthBindGroupEntries: depthEntries,
        updateBindings: () => bindingsChanged,
    },
    basePipelines: pipelinePair, extendedPipelines: pipelinePair,
    compactPipelines: { base: compactBase, extended: compactExtension },
    basePunchPipelines: pipelinePair, extendedPunchPipelines: pipelinePair, depthPipelines: pipelinePair,
    createExtensionBindGroup: (_label: string, entries: unknown) => ({ entries, build: ++bindGroupBuilds }),
});
worldResources.selectExtension(true);
assert.deepEqual(worldResources.mapWorldTextureBindGroup, { entries: normalEntries, build: 1 });
assert.deepEqual(worldResources.depthTextureBindGroup, { entries: depthEntries, build: 2 });
bindingsChanged = false;
worldResources.selectExtension(true);
assert.equal(bindGroupBuilds, 2, "resource bindings are reused until another setting changes");
assert.equal(worldResources.mapPipeline(12, true), compactExtension[1], "compact geometry can draw while the HD layout loads");
assert.equal(worldResources.mapPipeline(16, false), pipelinePair[0]);
worldResources.selectExtension(false);
assert.equal(worldResources.mapPipeline(12, false), compactBase[0]);

console.log("WebGPU scene viewport and editor preview tests passed");
