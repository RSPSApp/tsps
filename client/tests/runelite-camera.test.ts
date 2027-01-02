import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { mat4, vec3 } from "gl-matrix";
import { Camera } from "../game/Camera";
import { ClientState } from "../game/ClientState";
import { FreeCamera } from "../game/camera/FreeCamera";
import { WasdCamera } from "../game/input/WasdCamera";
import { GameState } from "../game/login/GameState";
import { GameStateMachine } from "../game/state/GameStateMachine";
import { InputManager } from "../game/InputManager";
import { setClientCycleProvider } from "../network/serverConnection/timing";
import { clientDisplayState, resetClientDisplayState } from "../rs/cs2/ClientDisplayState";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { MenuState } from "../ui/menu/MenuState";
import { setMenuTransform } from "../ui/menu/menuTransforms";

// What plugins read of the camera, and the free camera, through both renderers' own follow cameras.

const BASE = 3200, PLAYER = { x: 3250 * 128 + 64, y: 3240 * 128 + 64 }, SIZE = 200;
type Backend = "WebGL" | "WebGPU";
let webgl: any, webgpu: any, OsrsClient: any, GameRenderer: any, buildSimpleMenuEntries: typeof import("../render/render/interact/menu").buildSimpleMenuEntries;
let client: any, api: ClientImpl, camera: Camera, held: Set<string>, now: number, cycle: number;
/** The map square the free camera finds the ground in. */
let loaded: any;
const renderers: Record<Backend, any> = {} as any;

before(async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    webgl = { ...await import("../render/render/camera"), ...await import("../render/render/camera2") };
    webgpu = await import("../render/webgpu/camera");
    ({ OsrsClient } = await import("../game/OsrsClient"));
    ({ buildSimpleMenuEntries } = await import("../render/render/interact/menu"));
    ({ GameRenderer } = await import("../game/GameRenderer"));
});

after(() => setClientCycleProvider(undefined));

/** A ridge four tiles east of the player, 320 units high. */
const heightMapData = new Int16Array(4 * SIZE * SIZE);
for (let y = 0; y < SIZE; y++) for (let x = 54; x < 60; x++) heightMapData[y * SIZE + x] = 40;
const square = { mapX: 50, mapY: 50, heightMapSize: SIZE, borderSize: 0, heightMapData, getTileRenderFlag: () => 0 };

function rendererFor(): any {
    const renderer: any = {
        osrsClient: client, playerPosUni: new Float32Array(2), mapDataLoadedNotified: true,
        mapManager: { getMapForWorldTile: () => square, getMap: () => square, isSceneReady: () => true },
        getControlledPlayerEcsIndex: () => 0, getControlledPlayerWorldViewId: () => -1,
        getPreferredMapForWorldTile: () => square, getMapLocalTile: (_: unknown, x: number, y: number) => ({ x: x - BASE, y: y - BASE }),
        cameraTerrainPitchPressure: 0, cameraShakeEnabled: Array(5).fill(false), cameraShakeWaveAmplitude: Array(5).fill(0),
        followCamFocalInitialized: false, followCamFocalLastClientCycle: -1, followCamZoom: 1, followCamZoomTarget: 1, followCamWheel: 0,
        followCamRot: mat4.create(), followCamForwardAxis: vec3.fromValues(0, 0, -1), followCamForward: vec3.create(),
        getSceneViewportWidgetRect: () => ({ x: 4, y: 6, width: 800, height: 600 }),
    };
    renderer.updateCameraTerrainPitchPressure = (x: number, z: number, plane: number, cycles: number) =>
        webgl.updateCameraTerrainPitchPressure(renderer, x, z, plane, cycles);
    renderer.sampleTileVertexHeightWorldUnits = (x: number, y: number, plane: number) =>
        webgl.sampleTileVertexHeightWorldUnits(renderer, x, y, plane);
    return renderer;
}

beforeEach(() => {
    Object.assign(ClientState, { baseX: BASE, baseY: BASE, plane: 0 });
    resetClientDisplayState();
    held = new Set();
    now = 1000;
    cycle = 1000;
    setClientCycleProvider(() => cycle);
    camera = new Camera(0, 0, 0, 200, 700);
    client = Object.assign(Object.create(OsrsClient.prototype), {
        camera, followPlayerCamera: true, controlledPlayerServerId: 7, camFollowHeight: 50, cameraTarget: undefined, cameraShakeDisabled: false,
        playerEcs: {
            getIndexForServerId: (id: number) => id === 7 ? 0 : undefined, size: () => 1, getX: () => PLAYER.x, getY: () => PLAYER.y, getLevel: () => 0,
            getWorldViewId: () => -1, isForcedMovementActive: () => false,
        },
        varManager: { values: new Int32Array(10) },
        clientPlugins: {
            handleCameraFollow: () => false, hdEnabled: () => false, isStretchingResizable: () => false, cameraFollowTarget: () => undefined,
            handleCameraKeys: () => false,
        },
        stateMachine: new GameStateMachine(),
        inputManager: { isKeyDown: (key: string) => held.has(key), isShiftDown: () => held.has("Shift"), isKeyDownEvent: () => false },
    });
    client.stateMachine.transition(GameState.LOGGED_IN, true);
    loaded = square;
    client.renderer = { mapManager: { getMapForWorldTile: () => loaded } };
    client.freeCamera = new FreeCamera(client);
    client.worldViewManager = { getWorldEntity: () => undefined };
    api = new ClientImpl(client);
    for (const backend of ["WebGL", "WebGPU"] as const) renderers[backend] = rendererFor();
});

/** Draws a number of pictures, 20 ms apart, as the game does: first the keys, then the camera. */
function frames(count: number, backend: Backend = "WebGL"): void {
    for (let i = 0; i < count; i++) {
        now += 20;
        cycle++;
        client.freeCamera.update(client.inputManager, camera.yaw, client.followPlayerCamera, now);
        if (backend === "WebGL") webgl.updateCameraFollow(renderers.WebGL, 20, now / 1000);
        else webgpu.updateFollowCamera(renderers.WebGPU, now / 1000, 20);
        camera.update(1000, 700, 4, 6, 800, 600);
    }
}

const focal = () => [api.getCameraFocalPointX(), api.getCameraFocalPointY(), api.getCameraFocalPointZ()].map((v) => Math.round(v * 100) / 100);
const local = (at: number) => at - BASE * 128;

test("a point drawn with RuneLite's formula is where the scene has it", () => {
    for (const [pitch, yaw] of [[200, 700], [0, 0], [512, 1500], [333, 2047]]) {
        camera.snapToPitch(pitch);
        camera.snapToYaw(yaw);
        frames(3);
        for (const [x, y, z] of [[50, 40, 0], [47, 43, -120], [53, 38, 60]].map(([a, b, h]) => [a * 128 + 30, b * 128 + 90, h])) {
            const seen = vec3.transformMat4(vec3.create(), [BASE + x / 128, z / 128, BASE + y / 128], camera.viewProjMatrix);
            const scene = [(seen[0] + 1) / 2 * 1000, (1 - seen[1]) / 2 * 700];
            for (const exact of [true, false]) {
                const turn = (angle: number) => angle * Math.PI / 8192;
                const pitchAt = exact ? api.getCameraFpPitch() : turn(api.getCameraPitch()), yawAt = exact ? api.getCameraFpYaw() : turn(api.getCameraYaw());
                const dx = x - (exact ? api.getCameraFpX() : api.getCameraX()), dy = y - (exact ? api.getCameraFpY() : api.getCameraY());
                const dz = z - (exact ? api.getCameraFpZ() : api.getCameraZ());
                const east = dx * Math.cos(yawAt) + dy * Math.sin(yawAt), north = dy * Math.cos(yawAt) - dx * Math.sin(yawAt);
                const down = dz * Math.cos(pitchAt) - north * Math.sin(pitchAt), depth = north * Math.cos(pitchAt) + dz * Math.sin(pitchAt);
                const drawn = [
                    api.getViewportXOffset() + api.getViewportWidth() / 2 + east * api.getScale() / depth,
                    api.getViewportYOffset() + api.getViewportHeight() / 2 + down * api.getScale() / depth,
                ];
                drawn.forEach((at, axis) => assert.ok(Math.abs(at - scene[axis]) < 2, `${pitch} ${yaw} ${exact}: ${drawn} is at ${scene}`));
            }
        }
    }
    assert.ok(api.getCameraYaw() >= 0 && api.getCameraYaw() < 16384 && api.getCameraFpYaw() >= 0);
});

test("the camera turns around the player, a bit above the ground", () => {
    frames(3);
    assert.deepEqual(focal(), [local(PLAYER.x), -50, local(PLAYER.y)]);
    assert.equal(api.getCameraMode(), 0);
    assert.throws(() => api.setCameraFocalPointX(0), /free camera mode/);
    assert.throws(() => api.setCameraMode(2), /invalid/);
});

for (const backend of ["WebGL", "WebGPU"] as const) {
    test(`the free camera goes by the keys, as the camera looks (${backend})`, () => {
        camera.snapToYaw(1300);
        frames(3, backend);
        // Not at the player yet, as after a run.
        renderers[backend].followCamFocalXSub -= 200;
        frames(1, backend);
        const start = focal();
        assert.ok(start[0] < local(PLAYER.x) - 100);
        api.setCameraMode(1);
        frames(2, backend);
        assert.deepEqual(focal(), start, "it starts where the camera looked");

        const way = (...keys: string[]): number[] => {
            api.setCameraMode(0);
            frames(40, backend);
            api.setCameraMode(1);
            frames(1, backend);
            held = new Set(keys);
            const from = focal();
            frames(1, backend);
            held.clear();
            const to = focal(), ahead = [api.getCameraFocalPointX() - api.getCameraFpX(), api.getCameraFocalPointZ() - api.getCameraFpY()];
            const length = Math.hypot(...ahead), [dx, dy] = [to[0] - from[0], to[2] - from[2]], far = Math.hypot(dx, dy) || 1;
            // Ahead and to the right of how the camera looks, and up.
            return [(dx * ahead[0] + dy * ahead[1]) / length / far, (dx * ahead[1] - dy * ahead[0]) / length / far, from[1] - to[1]].map((v) => Math.round(v * 10) / 10 + 0);
        };
        assert.deepEqual(way("KeyW"), [1, 0, 0]);
        assert.deepEqual(way("KeyS"), [-1, 0, 0]);
        assert.deepEqual(way("KeyD"), [0, 1, 0]);
        assert.deepEqual(way("KeyA"), [0, -1, 0]);
        assert.deepEqual(way("KeyW", "KeyD"), [0.7, 0.7, 0]);
        assert.deepEqual(way("KeyS", "KeyA"), [-0.7, -0.7, 0]);
        assert.deepEqual(way("KeyW", "KeyA"), [0.7, -0.7, 0]);
        assert.deepEqual(way("KeyS", "KeyD"), [-0.7, 0.7, 0]);
        assert.deepEqual(way("KeyR"), [0, 0, 1]);
        assert.deepEqual(way("KeyF"), [0, 0, -1]);
        assert.deepEqual(way("ArrowUp"), [0, 0, 0]);
    });

    test(`the free camera keeps its height over hills, and its pitch (${backend})`, () => {
        camera.snapToYaw(512);
        camera.snapToPitch(0);
        frames(200, backend);
        const lifted = api.getCameraPitch();
        assert.ok(lifted > 1024 + 200, "the ridge lifts the camera that follows the player");
        api.setCameraMode(1);
        held.add("KeyW");
        frames(60, backend);
        held.clear();
        assert.ok(api.getCameraFocalPointX() > 54 * 128, `it went east, over the ridge (${focal()})`);
        frames(40, backend);
        api.setCameraFocalPointX(57 * 128);
        frames(2, backend);
        assert.ok(Math.abs(camera.focalPoint[1] * 128 + 50) < 0.01, "drawn at its own height, not the ridge's");
        api.setCameraFocalPointX(52 * 128);
        frames(400, backend);
        assert.equal(api.getCameraFocalPointY(), -50);
        assert.equal(api.getCameraPitch(), 1024);
        const eye = Math.hypot(api.getCameraFpX() - api.getCameraFocalPointX(), api.getCameraFpY() - api.getCameraFocalPointZ());
        assert.ok(eye > 100, "the camera stays behind what it looks at");
        assert.ok(Math.abs(camera.focalPoint[1] * 128 + 50) < 0.01, "and the scene is drawn from there");
    });
}

test("it gathers speed, slows down by itself, and Shift makes it slow", () => {
    frames(3);
    api.setCameraMode(1);
    held.add("KeyW");
    const steps = (count: number): number[] => Array.from({ length: count }, () => {
        const from = focal();
        frames(1);
        const to = focal();
        return Math.round(Math.hypot(to[0] - from[0], to[2] - from[2]));
    });
    steps(1);
    assert.deepEqual(steps(10), [1, 3, 4, 6, 7, 9, 10, 12, 12, 12]);
    held.add("Shift");
    assert.equal(steps(30).at(-1), 6);
    held = new Set(["KeyW"]);
    api.setFreeCameraSpeed(36);
    assert.equal(steps(20).at(-1), 36);
    held.clear();
    const slowing = steps(60);
    assert.ok(slowing[0] > slowing[5] && slowing[5] > 0 && slowing.at(-1) === 0);
});

test("it stays in the scene, and returns to a player who left it", () => {
    frames(3);
    api.setCameraMode(1);
    api.setFreeCameraSpeed(1000);
    camera.snapToYaw(0);
    held.add("KeyW");
    const toTheEdge = (at: () => number): void => {
        for (let i = 0; i < 60; i++) {
            const from = at();
            frames(1);
            assert.ok(at() >= from && at() < 104 * 128, `${focal()}`);
        }
        assert.ok(at() > 90 * 128, `${focal()}`);
    };
    toTheEdge(() => api.getCameraFocalPointZ());
    camera.snapToYaw(512);
    toTheEdge(() => api.getCameraFocalPointX());
    held.clear();
    frames(60);
    api.setCameraFocalPointX(80 * 128);
    Object.assign(ClientState, { baseX: BASE - 30 });
    frames(1);
    assert.deepEqual(focal(), [PLAYER.x - (BASE - 30) * 128, -50, local(PLAYER.y)]);
});

test("plugins put it where they like", () => {
    frames(3);
    api.setOculusOrbState(1);
    assert.equal(api.getOculusOrbState(), 1);
    api.setOculusOrbNormalSpeed(36);
    assert.equal(clientDisplayState.freeCamSpeed, 36);
    api.setCameraFocalPointX(6500);
    api.setCameraFocalPointY(-900);
    api.setCameraFocalPointZ(5300);
    frames(1);
    assert.deepEqual(focal(), [6500, -900, 5300]);
    assert.deepEqual([...camera.focalPoint].map((v) => Math.round(v * 128)), [BASE * 128 + 6500, -900, BASE * 128 + 5300]);
    held.add("KeyF");
    frames(200);
    assert.equal(api.getCameraFocalPointY(), 0, "never below the zero level");
});

test("Escape and leaving the world end it", () => {
    frames(3);
    api.setCameraMode(1);
    api.setCameraFocalPointX(6400 + 300);
    held.add("Escape");
    frames(1);
    held.clear();
    assert.equal(api.getCameraMode(), 0);
    frames(200);
    assert.equal(Math.round(api.getCameraFocalPointX()), local(PLAYER.x), "and the camera goes back to the player");
    api.setCameraMode(1);
    try { client.resetWorld(); } catch {}
    assert.equal(api.getCameraMode(), 0);
});

test("leaving the world clears the graphics of either renderer", () => {
    const cleared: string[] = [], manager = (name: string) => ({ clear: () => cleared.push(name) });
    for (const renderer of [{ gfxManager: manager("WebGL") }, { getActorGfxManager: () => manager("WebGPU") }]) {
        const leaving: any = Object.assign(Object.create(client), {
            renderer, npcInstances: { clearLocal() {} }, serverSubInterfaces: new Map(), burningLogMeshes: new Map(),
            replacedWorldEntities: new Map(), forgetSentInventories() {}, forgetChatboxQuestion() {},
        });
        // What comes after the graphics may need more than this client has.
        try { leaving.resetWorld(); } catch {}
    }
    assert.deepEqual(cleared, ["WebGL", "WebGPU"]);
});

test("the player hears from where they stand", () => {
    const heard: number[][] = [];
    client.soundEffectSystem = { updateListenerPosition: (...at: number[]) => heard.push(at) };
    frames(3);
    api.setCameraMode(1);
    api.setCameraFocalPointX(0);
    client.updateSoundListener();
    assert.deepEqual(heard, [[PLAYER.x, PLAYER.y, 0]]);
    assert.equal(client.getCameraTargetPosition().x, BASE * 128, "while roofs are those of where the camera looks");
});

for (const backend of ["WebGL", "WebGPU"] as const) test(`a plugin that places the camera goes first (${backend})`, () => {
    const seen: unknown[] = [];
    let takes = false;
    client.clientPlugins.handleCameraFollow = ({ playerX, playerY, playerZ, plane, groundHeightAt }: any) => {
        seen.push([playerX, playerY, playerZ, plane, groundHeightAt(playerX, playerZ)]);
        if (takes) camera.snapToPosition(playerX + 3, playerY - 50 / 128, playerZ + 4);
        return takes;
    };
    // Right next to the ridge, so a part of them stands on it.
    client.playerEcs.getX = () => (BASE + 54) * 128 - 20;
    frames(3, backend);
    const player = seen.pop();
    api.setCameraMode(1);
    // On the ridge.
    api.setCameraFocalPointX(56 * 128);
    frames(1, backend);
    assert.deepEqual([api.getCameraMode(), seen.pop()], [1, player], "one that doesn't leaves it on, and has the player where they are");
    assert.equal(Math.round(camera.focalPoint[0]), BASE + 56);
    takes = true;
    frames(1, backend);
    assert.deepEqual([api.getCameraMode(), seen.pop()], [0, player], "one that does ends it");
    if (backend === "WebGPU") assert.ok(Math.abs(renderers.WebGPU.followCamDistance - 5) < 0.01, "what is sharp is at the player");
});

test("the keys of a loose camera move no free one", () => {
    const game = Object.assign(Object.create(GameRenderer.prototype), { osrsClient: client, startCameraRotation() {} });
    const updates: unknown[] = [];
    client.freeCamera.update = (_: unknown, yaw: number, shown: boolean) => updates.push([yaw, shown]);
    camera.move = () => {};
    game.handleKeyInput(20);
    client.followPlayerCamera = false;
    game.handleKeyInput(20);
    assert.deepEqual(updates, [[camera.yaw, true], [camera.yaw, false]]);
});

test("in a cutscene its keys do nothing, and Escape still ends it", () => {
    frames(3);
    api.setCameraMode(1);
    frames(1);
    client.followPlayerCamera = false;
    held.add("KeyW");
    const from = focal();
    frames(20);
    client.followPlayerCamera = true;
    held.clear();
    frames(1);
    assert.deepEqual(focal(), from);
    client.followPlayerCamera = false;
    held.add("Escape");
    frames(1);
    assert.equal(api.getCameraMode(), 0);
});

test("back at the player it is above the ground, also when that loads later", () => {
    frames(3);
    api.setCameraMode(1);
    api.setCameraFocalPointX(80 * 128);
    const hill = { ...square, heightMapData: new Int16Array(4 * SIZE * SIZE).fill(192) };
    loaded = undefined;
    Object.assign(ClientState, { baseX: BASE - 30 });
    held.add("KeyW");
    frames(5);
    const [x, , z] = focal();
    assert.deepEqual([x, z], [PLAYER.x - (BASE - 30) * 128, local(PLAYER.y)], "it waits there, whatever the keys");
    held.clear();
    loaded = hill;
    frames(2);
    assert.equal(focal()[1], -192 * 8 - 50);
    held.add("KeyW");
    frames(20);
    assert.notDeepEqual(focal().filter((_, i) => i !== 1), [x, z], "and goes on from there");
    held.clear();
    api.setCameraFocalPointX(200 * 128);
    loaded = undefined;
    frames(1);
    api.setCameraFocalPointX(60 * 128);
    loaded = hill;
    frames(3);
    assert.equal(focal()[0], 60 * 128, "a plugin that puts it somewhere meanwhile has it there");
});

test("a stall moves it no further", () => {
    frames(3);
    api.setCameraMode(1);
    held.add("KeyW");
    frames(20);
    const from = focal();
    now += 2000;
    frames(1);
    assert.deepEqual(focal(), from);
});

for (const backend of ["WebGL", "WebGPU"] as const) {
    test(`it is drawn where it is over ground that isn't loaded (${backend})`, () => {
        frames(3, backend);
        api.setCameraMode(1);
        const none = () => undefined;
        Object.assign(renderers[backend], { mapManager: { getMapForWorldTile: none, getMap: none, isSceneReady: () => true }, getPreferredMapForWorldTile: none });
        api.setCameraFocalPointY(-900);
        frames(2, backend);
        assert.equal(Math.round(camera.focalPoint[1] * 128), -900);
    });
}

test("its keys type nothing", () => {
    const input = new InputManager();
    const press = (key: string, code: string, keyCode: number) => {
        input.keyEvents.length = 0;
        input.onKeyDown({ key, code, keyCode, preventDefault() {} } as any);
        return input.keyEvents.map((event) => event.keyPressed || -event.keyTyped);
    };
    assert.deepEqual(press("w", "KeyW", 87), [119]);
    client.inputManager = input;
    client.bindFreeCameraKeys();
    assert.deepEqual(press("w", "KeyW", 87), [119]);
    client.freeCamera.setActive(true);
    assert.deepEqual(press("w", "KeyW", 87), []);
    assert.equal(input.isKeyDown("KeyW"), true);
    assert.equal(press("Escape", "Escape", 27).length, 1, "keys without a character still reach interfaces");
    client.followPlayerCamera = false;
    assert.deepEqual(press("w", "KeyW", 87), [119], "nor does it stop typing in a cutscene");
    client.followPlayerCamera = true;
    client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
    assert.deepEqual(press("w", "KeyW", 87), [119], "or a name and password at the login screen");
});

test("a login ends the one a plugin turned on before it", () => {
    client.stateMachine.transition(GameState.LOGIN_SCREEN, true);
    Object.assign(client, { loginState: { setResponse() {} }, loadingTracker: { setRequirements() {} } });
    api.setCameraMode(1);
    client.updateGameState(GameState.CONNECTING);
    assert.equal(api.getCameraMode(), 0);
});

test("WASD camera leaves its keys alone", () => {
    Object.assign(client, { isWidgetTextInputActive: () => false });
    const wasd = new WasdCamera(client, { isEnabled: () => true, subscribe: () => () => {} });
    Object.assign(wasd, { chatLineTakesKeys: () => true, redrawChatLine() {} });
    wasd.attach();
    const press = () => wasd.remapKeyDown({ key: "w", code: "KeyW" } as any);
    assert.equal(press()?.code, "ArrowUp");
    client.freeCamera.setActive(true);
    assert.equal(press(), undefined);
});

test("the objects, NPCs, players and items it looks at can't be used", () => {
    const { NPC, LOC, OBJ, PLAYER: OTHER, NONE } = MenuTargetType;
    const row = (option: string, targetType: MenuTargetType, actionIndex?: number, more = {}) =>
        ({ option, targetType, targetId: 1, targetName: "it", targetLevel: -1, actionIndex, onClick() {}, ...more }) as unknown as OsrsMenuEntry;
    const rows = [
        row("Attack", NPC, 0), row("Mine", LOC, 4), row("Take", OBJ, 2), row("Attack", OTHER, 0, { deprioritized: true }), row("Report", OTHER, 7),
        row("Use", LOC, undefined, { targetName: "Rope -> it" }), row("Cast", NPC, undefined, { spellCast: {} }),
        row("Walk here", NONE), row("Examine", NPC), row("Examine", LOC), row("Examine", OBJ), row("Cancel", NONE),
    ];
    Object.assign(client, { menuState: new MenuState(), minimenuBlockModes: [] });
    setMenuTransform((entries) => [...entries, { option: "Tag", targetType: NPC, targetId: 1 }, { option: "Steal-from", targetType: NPC, opcode: 2011 }]);
    try {
        const shown = (): string[] => buildSimpleMenuEntries({ osrsClient: client } as any, rows, { shouldFreeze: false, toCssEvent: () => undefined })
            .map((entry) => entry.option).sort();
        assert.equal(shown().length, rows.length + 2);
        client.freeCamera.setActive(true);
        assert.deepEqual(shown(), ["Cancel", "Examine", "Examine", "Examine", "Tag", "Walk here"]);
        assert.equal(client.menuActiveSimpleEntries.length, 6);
    } finally {
        setMenuTransform(undefined);
    }
});

test("the player variables are the live ones", () => {
    const varps = api.getVarps();
    client.varManager.values[3] = 9;
    assert.equal(varps[3], 9);
    assert.equal(api.isCameraShakeDisabled(), false);
    api.setCameraShakeDisabled(true);
    assert.equal(client.cameraShakeDisabled, true);
});
