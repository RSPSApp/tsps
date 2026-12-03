import { BitmapFont } from "../rs/font/BitmapFont";
import { Camera } from "../game/Camera";
import { HdpsLoginCamera, hdpsLoginSpline, loadHdpsLoginTracks, parseHdpsLoginScenes, type HdpsLoginTrack } from "../game/plugins/hdps/src/HdpsLoginCamera";
import { vec4 } from "gl-matrix";
import assert from "node:assert/strict";
import { test } from "node:test";
import { HdpsLoginScreen } from "../game/plugins/hdps/src/HdpsLoginScreen";
import { parseHdpsLoginNpcSpawns } from "../game/plugins/hdps/src/HdpsLoginNpcSpawns";
import { HdpsLoginNpcMotion, hdpsTitleNpcPose } from "../game/plugins/hdps/src/HdpsLoginNpcMotion";
import { visualModelId } from "../common/cache/VisualObject";
import { visualSequenceId } from "../common/cache/VisualAssetBundle";
import { OsrsRouteFinder32 } from "../game/movement/OsrsRouteFinder32";
import { GroupMissingError } from "../rs/cache/js5/GroupMissingError";
import { drawHdpsLoginLogo, drawHdpsLoginScroll, drawHdpsLoginVolume, loadHdpsLoginSprites } from "../game/plugins/hdps/src/HdpsLoginAssets";
import { HdpsConfig } from "../game/plugins/hdps/src/HdpsConfig";
import { loadHdpsLoginForm } from "../game/plugins/hdps/src/HdpsLoginForm";
import { hdpsWelcomeMenu } from "../game/plugins/hdps/src/HdpsLoginWelcome";
import { HdpsWelcomeScreen } from "../game/plugins/hdps/src/HdpsWelcomeScreen";
import type { LoginState } from "../game/login/LoginState";

class Surface {
    image?: ImageData;
    readonly ctx = { createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: (image: ImageData) => { this.image = image; } };
    constructor(readonly width: number, readonly height: number) {}
    getContext() { return this.ctx; }
}

// Authored2x2 palette canvas with a2x1 image at native Y offset1.
const palette = Int8Array.from([0, 1, 1, 120, 90, 50, 0, 2, 0, 2, 1, 0, 0, 0, 1, 0, 2, 0, 1, 0, 1]);
const png = Int8Array.from([0xca, 0xfe, 0xf0, 0x0b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function script(code: Array<[number, number]>, switches: Array<[number, number]> = []): Int8Array {
    const parts: number[] = [0];
    const u16 = (value: number) => parts.push((value >>> 8) & 255, value & 255);
    const i32 = (value: number) => parts.push(value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
    for (const [opcode, operand] of code) {
        u16(opcode);
        if (opcode < 100 && ![21, 38, 39].includes(opcode)) i32(operand); else parts.push(operand);
    }
    i32(code.length); for (const value of [1, 0, 1, 0]) u16(value);
    const footer = parts.length;
    parts.push(switches.length ? 1 : 0);
    if (switches.length) { u16(switches.length); for (const [key, value] of switches) { i32(key); i32(value); } }
    const length = parts.length - footer; u16(length);
    return Int8Array.from(parts);
}
const packed = (x: number, z: number) => (x << 14) | z;
const cameraCode: Array<[number, number]> = [];
const values = (...args: number[]) => { for (const value of args) cameraCode.push([0, value]); };
for (let path = 0; path < 2; path++) { values(path, 2); cameraCode.push([5405, 0]); }
for (let path = 0; path < 2; path++) for (let pair = 0; pair < 2; pair++) {
    values(path, pair, packed(10 + pair * 2 + path, 20 + path), path ? 32 : 128,
        packed(11 + pair * 2 + path, 20 + path), path ? 32 : 128, 0);
    cameraCode.push([5406, 0]);
}
values(0, 100, 150); cameraCode.push([40, 1899]); values(packed(11, 20), 0x131414); cameraCode.push([21, 0]);
const fontMetrics = new Int8Array(263);
fontMetrics.fill(5, 2, 258);
fontMetrics[258] = 12;

const read = (reference: { index: number; archive: number; file: number }) => {
    assert.equal(reference.file, 0);
    if (reference.index === 12) return reference.archive === 1239 ? script([[51, 0], [33, 0], [40, 7000], [21, 0]], [[1, 0]]) : script(cameraCode);
    if (reference.index === 13) return fontMetrics;
    assert.equal(reference.index, 8);
    const paletteSprites = [494, 495, 591, 884, 1394, 1398, 1252, 1253, 1254, 1255];
    return paletteSprites.includes(reference.archive) ? palette : png;
};

async function withSprites(run: (closed: () => number) => Promise<void>): Promise<void> {
    const original = { bitmap: globalThis.createImageBitmap, canvas: globalThis.OffscreenCanvas };
    let closed = 0;
    Object.assign(globalThis, { OffscreenCanvas: Surface, createImageBitmap: async (blob: Blob) => {
        assert.deepEqual(Array.from(new Uint8Array(await blob.arrayBuffer())), Array.from(new Uint8Array(png).slice(4)), "strip only the native marker");
        return { width: 260, height: 80, close: () => { closed++; } };
    } });
    try { await run(() => closed); }
    finally {
        if (original.bitmap === undefined) delete (globalThis as any).createImageBitmap; else globalThis.createImageBitmap = original.bitmap;
        if (original.canvas === undefined) delete (globalThis as any).OffscreenCanvas; else globalThis.OffscreenCanvas = original.canvas;
    }
}

test("native login images retain PNG2x density and classic sprite offsets", async () => {
    await withSprites(async () => {
        const files: number[] = [];
        const sprites = await loadHdpsLoginSprites(reference => { files.push(reference.archive); return read(reference); });
        assert.deepEqual(files, [1393, 1394, 1395, 1396, 498, 1252, 1253, 1254, 1255, 884, 1397, 1398]);
        assert.equal(sprites.get(1393)!.width, 130); assert.equal(sprites.get(1393)!.height, 40);
        const image = sprites.get(1394)!.image as unknown as Surface;
        assert.deepEqual(Array.from(image.image!.data.slice(0, 8)), Array(8).fill(0));
        assert.deepEqual(Array.from(image.image!.data.slice(8)), [120, 90, 50, 255, 120, 90, 50, 255]);
        const calls: { type: string; args: unknown[] }[] = [];
        const ctx = Object.fromEntries(["save", "restore", "beginPath", "rect", "clip", "translate", "scale", "drawImage"].map(type =>
            [type, (...args: unknown[]) => { calls.push({ type, args }); }]));
        assert.equal(drawHdpsLoginScroll({ loginBoxCenter: 382, SCENE_HEIGHT: 503 } as any, ctx as any, sprites), true);
        assert.equal(calls.filter(call => call.type === "clip").length, 9, "all nine native scroll pieces clip separately");
        assert.ok(calls.some(call => call.type === "scale" && call.args[0] === -1 && call.args[1] === -1), "bottom right cap has both native mirrors");
        calls.length = 0;
        const welcomeHost = { loginBoxCenter: 382, SCENE_HEIGHT: 503 };
        assert.equal(drawHdpsLoginScroll(welcomeHost as any, ctx as any, sprites, true), true);
        assert.equal(calls.filter(call => call.type === "clip").length, 8);
        let graphicsOpened = 0;
        const hdpsLoginWelcome = hdpsWelcomeMenu(false, () => sprites, () => graphicsOpened++);
        const hdpsRememberedWelcome = hdpsWelcomeMenu(true, () => sprites);
        const audio = { titleMusicDisabled: false, titleMusicVolume: 0.5 } as LoginState;
        const welcomeClick = (x: number, y: number) => hdpsLoginWelcome.click(welcomeHost as any, x, y, audio);
        assert.equal(welcomeClick(382, 188)?.type, "existing_user");
        assert.equal(welcomeClick(382, 220)?.type, "new_user");
        assert.equal(welcomeClick(382, 252)?.type, "open_server_list");
        assert.equal(welcomeClick(180, 188), undefined);
        assert.equal(welcomeClick(382, 290), undefined, "the hidden stock buttons are inactive");
        const rememberedClick = (y: number) => hdpsRememberedWelcome.click(welcomeHost as any, 382, y, audio);
        assert.equal(rememberedClick(188)?.type, "play");
        assert.deepEqual(rememberedClick(220), { type: "forget_remembered_login", openLoginForm: true });
        assert.equal(rememberedClick(252)?.type, "open_server_list");
        assert.equal(rememberedClick(284), undefined, "sign out has one visible row");
        welcomeClick(382, 353);
        assert.equal(graphicsOpened, 1);
        assert.deepEqual(welcomeClick(316, 397), { type: "set_title_music_volume", volume: 0.25 });
        assert.deepEqual(welcomeClick(338, 397), { type: "set_title_music_volume", volume: 0 });
        assert.deepEqual(welcomeClick(448, 397), { type: "set_title_music_volume", volume: 0.75 });
        assert.equal(welcomeClick(464, 397), undefined);
        calls.length = 0;
        assert.equal(drawHdpsLoginVolume(ctx as any, sprites, 382, 389, 2), true);
        assert.equal(calls.length, 8);
        assert.deepEqual(calls.at(-1)?.args, [sprites.get(1253)!.image, 371, 389, 22, 28]);
        assert.equal(drawHdpsLoginScroll({} as any, ctx as any, new Map()), false, "absent assets retain the standard panel");
        const viewport = { containerX: 0, containerWidth: 757, containerHeight: 500 };
        calls.length = 0;
        drawHdpsLoginLogo(viewport as any, ctx as any, sprites);
        assert.deepEqual(calls, [{ type: "drawImage", args: [sprites.get(498)!.image, 198, -1, 360, 123] }]);
        calls.length = 0;
        drawHdpsLoginLogo({ ...viewport, showClientLogo: false } as any, ctx as any, sprites);
        assert.deepEqual(calls, []);
        for (const sprite of sprites.values()) sprite.close?.();
    });
});

test("the narrow credential scroll draws native fields and only its own controls receive clicks", async () => {
    await withSprites(async () => {
        const sprites = await loadHdpsLoginSprites(read);
        const fonts: number[][] = [];
        const form = loadHdpsLoginForm(reference => {
            fonts.push([reference.index, reference.archive]);
            return read(reference);
        }, sprites);
        assert.deepEqual(fonts, [[13, 591], [8, 591], [13, 494], [8, 494], [13, 495], [8, 495]]);
        const host = { loginBoxCenter: 382, SCENE_HEIGHT: 503, textMeasureCache: new WeakMap() } as any;
        const state = {
            response0: "", response1: "Enter your username & password.", response2: "", response3: "",
            username: "tester", currentLoginField: 1, isUsernameHidden: false, getMaskedPassword: () => "***",
        } as LoginState;
        const frames: number[][] = [], labels: string[] = [];
        const ctx = { save() {}, restore() {}, beginPath() {}, clip() {}, translate() {}, scale() {}, drawImage() {},
            rect: (...rect: number[]) => frames.push(rect) } as any;
        const drawGlyphs = BitmapFont.prototype.draw;
        BitmapFont.prototype.draw = (_ctx, text) => { labels.push(text); };
        try {
            form.draw(host, ctx, state, false, true);
            assert.deepEqual(labels, [
                "Please Log In", "Enter your username and password.", "Enter your username and password.",
                "Username:", "tester", "Password:", "***|", "Log In", "Main Menu",
            ]);
            assert.ok(frames.some(([x, y, w, h]) => x === 290 && y === 260 && w === 66 && h === 34));
            assert.ok(frames.some(([x, y, w, h]) => x === 408 && y === 322 && w === 66 && h === 34));
            labels.length = 0;
            form.draw(host, ctx, state, true, true);
            assert.ok(labels.includes("Performing login..."));
            assert.ok(labels.includes("***"));
            assert.ok(!labels.includes("***|"));
        } finally {
            BitmapFont.prototype.draw = drawGlyphs;
            for (const sprite of sprites.values()) sprite.close?.();
        }
        const action = (x: number, y: number) => form.click(host, x, y, state);
        assert.deepEqual(action(382, 276), { type: "field_click", field: 0 });
        assert.deepEqual(action(382, 338), { type: "field_click", field: 1 });
        assert.equal(action(382, 376)?.type, "login");
        assert.equal(action(382, 414)?.type, "cancel");
        assert.equal(action(260, 276), undefined);
        assert.equal(action(382, 296), undefined);
    });
});

test("login decoration toggles and restores without modifying UI overrides, input or account state", async () => {
    await withSprites(async closed => {
        const previous = { hash: () => "other", drawPanel: () => true };
        const previousLoading = { hideTitleArt: false };
        const state = { presentation: previous, loadingPresentation: previousLoading,
            extension: { characterPicker: true }, username: "Player", password: "typed", rememberUsername: true,
            serverListOpen: false };
        const camera = new Camera(3000, -8, 3200, 256, 1024);
        camera.setViewPitchOverride(180);
        camera.setViewFovYOverride(1.2);
        const client = { loginState: state, camera, followPlayerCamera: true };
        const native = new HdpsLoginScreen(client as any);
        native.update(true);
        assert.equal(state.loadingPresentation.hideTitleArt, true, "startup art is hidden before the cache is ready");
        assert.equal(state.presentation, previous);
        native.setSource(read, new AbortController().signal, "one");
        assert.equal(state.presentation, previous, "the title retains its presentation while sprites decode");
        await native.update(true);
        assert.equal(state.presentation, native);
        assert.equal(native.hideTitleControls, true);
        assert.ok(native.loginForm, "the mounted cache supplies the credential layout");
        native.updateScene(0, 20);
        assert.deepEqual(Array.from(camera.pos), [10, -1, 20]);
        assert.deepEqual(native.titleSceneTrack?.center, [0, 11, 20]);
        for (const [width, height] of [[765, 503], [1038, 641]]) {
            camera.update(width, height);
            assert.ok(Math.abs(camera.projectionMatrix[5] - 2.45512) < 2e-5);
        }
        assert.equal(client.followPlayerCamera, false);
        const drawn: string[] = [];
        const viewport = { containerX: 0, containerWidth: 757, containerHeight: 500 };
        const overlay = { save() {}, restore() {}, fillRect: () => drawn.push("cover"), drawImage: () => drawn.push("logo") };
        native.drawSceneOverlay(viewport as any, overlay as any);
        assert.deepEqual(drawn, ["cover", "logo"]);
        state.serverListOpen = true;
        drawn.length = 0;
        native.drawSceneOverlay(viewport as any, overlay as any);
        assert.deepEqual(drawn, ["cover"]);
        native.update(false);
        assert.equal(state.loadingPresentation, previousLoading);
        assert.deepEqual(Array.from(camera.pos), [3000, -8, 3200]);
        assert.equal(native.titleSceneTrack, undefined);
        assert.equal(camera.getViewFovYOverride(), 1.2);
        assert.equal(camera.getViewPitchOverride(), 180); assert.equal(client.followPlayerCamera, true); assert.equal(state.presentation, previous);
        assert.equal(state.username, "Player"); assert.equal(state.password, "typed"); assert.equal(state.rememberUsername, true);
        assert.deepEqual(state.extension, { characterPicker: true });
        native.update(true); assert.equal(state.presentation, native, "cached native assets allow immediate live re-enable");
        native.dispose(); assert.equal(state.presentation, previous); assert.equal(closed(), 5);
        assert.equal(state.loadingPresentation, previousLoading);
    });
    assert.equal(HdpsConfig.items.loginScreen.section, HdpsConfig.items.appearance.section);
    assert.equal(HdpsConfig.items.loginScreen.default, true);
});

test("replacing an aborted source restarts title decoding without displaying the stale sprites", async () => {
    await withSprites(async closed => {
        const state = { presentation: undefined };
        const screen = new HdpsLoginScreen({ loginState: state } as any);
        const oldCache = new AbortController();
        const oldFiles: number[] = [], newFiles: number[] = [];
        screen.setSource(reference => { oldFiles.push(reference.archive); return read(reference); }, oldCache.signal, "same");
        const oldDecode = screen.update(true);
        assert.deepEqual(oldFiles, [1393]);
        oldCache.abort();
        screen.setSource(reference => { newFiles.push(reference.archive); return read(reference); }, new AbortController().signal, "same");
        const newDecode = screen.update(true);
        await Promise.all([oldDecode, newDecode]);
        assert.equal(state.presentation, screen);
        assert.ok(newFiles.includes(1239), "the replacement source supplies the title tracks");
        assert.ok(!oldFiles.includes(1239), "abandoned sprites never supply the rest of the title presentation");
        assert.equal(closed(), 1, "the obsolete bitmap closes before any further decoding");
        screen.dispose();
        assert.equal(closed(), 6);
    });
});

test("the welcome screen retries an aborted decode when the same pack is mounted again", async () => {
    await withSprites(async closed => {
        const original = globalThis.document;
        const context = {
            save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, rect() {}, clip() {}, drawImage() {}, fillRect() {},
        };
        Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => context }) } });
        const welcome = new HdpsWelcomeScreen({} as any, () => true);
        try {
            const component = new Int8Array(34), data = new DataView(component.buffer);
            data.setUint8(0, 255); data.setUint8(1, 5);
            data.setUint16(8, 20); data.setUint16(10, 20); data.setUint16(16, 65535); data.setUint32(19, 1);
            const readWelcome = ({ index, archive }: { index: number; archive: number }, files: number[]) => {
                files.push(index);
                if (index === 3) return component;
                return index === 13 ? fontMetrics : archive === 1 ? png : palette;
            };
            const source = new AbortController();
            const oldFiles: number[] = [], newFiles: number[] = [];
            const oldDecode = welcome.setSource(ref => readWelcome(ref, oldFiles), "same", source.signal, []);
            source.abort();
            const newDecode = welcome.setSource(ref => readWelcome(ref, newFiles), "same", new AbortController().signal, []);
            await Promise.all([oldDecode, newDecode]);
            assert.equal(newFiles.filter(index => index === 13).length, 4, "the replacement loads the complete artwork");
            assert.deepEqual(oldFiles, [3, 8], "the obsolete decode stops after releasing its pending image");
            assert.equal(closed(), 2);
        } finally {
            welcome.clear();
            if (original === undefined) delete (globalThis as any).document; else globalThis.document = original;
        }
    });
});


test("mounted native script records drive source cubic cameras, scene timing and actual browser look direction", () => {
    const calls: number[] = [];
    const tracks = loadHdpsLoginTracks(reference => { calls.push(reference.archive); return read(reference); });
    assert.deepEqual(calls, [1239, 7000]); assert.equal(tracks.length, 1);
    assert.deepEqual(tracks[0].center, [0, 11, 20]);
    assert.equal(tracks[0].paths[0].length, 4); assert.deepEqual(tracks[0].speeds, [[100, 150]]);
    close(hdpsLoginSpline(tracks[0].paths[0], 0, 0), [1280, 128, 2560]);
    close(hdpsLoginSpline(tracks[0].paths[0], 0, 65535), [1536, 128, 2560]);
    const controller = new HdpsLoginCamera(tracks, 0), camera = new Camera(0, 0, 0, 0, 0);
    controller.update(camera, 1200); assert.equal(controller.coverOpacity, 1, "native initial60tick hold");
    controller.update(camera, 20); assert.equal(controller.coverOpacity, 1 - 8 / 255, "native8bit fade step");
    camera.update(765, 503);
    const target = tracks[0].paths[1][0];
    const view = vec4.transformMat4(vec4.create(), [target[0] / 128, -target[1] / 128, target[2] / 128, 1], camera.viewMatrix);
    assert.ok(Math.abs(view[0]) < 0.00001 && Math.abs(view[1]) < 0.00001 && view[2] < 0, "browser camera aims at native look target");
    assert.throws(() => loadHdpsLoginTracks(() => script([[21, 0]])), /dispatcher/);
});

test("desktop login tracks take effect when the active map index can stream their terrain", async () => {
    const [base] = loadHdpsLoginTracks(read);
    const offsetTrack = (id: number, xOffset: number): HdpsLoginTrack => ({
        ...base,
        id,
        center: [0, base.center[1] + xOffset, base.center[2]],
        paths: [
            base.paths[0].map(([x, h, z, extra]) => [x + xOffset * 128, h, z, extra]),
            base.paths[1].map(([x, h, z, extra]) => [x + xOffset * 128, h, z, extra]),
        ],
    });
    const scene = offsetTrack(16, 64), absent = offsetTrack(17, 128);
    assert.throws(() => parseHdpsLoginScenes(JSON.stringify({ format: 1, tracks: [scene, scene] })), /track/);
    assert.throws(() => parseHdpsLoginScenes(JSON.stringify({ format: 1, tracks: [{ ...scene, paths: [[], []] }] })), /track/);
    const tracks = parseHdpsLoginScenes(JSON.stringify({ format: 1, tracks: [scene, absent] }));
    await withSprites(async () => {
        const camera = new Camera(0, 0, 0, 0, 0);
        const client = { camera, loginState: {}, followPlayerCamera: true,
            mapFileIndex: undefined as { getTerrainArchiveId(x: number, z: number): number } | undefined };
        const screen = new HdpsLoginScreen(client as any);
        screen.setSource(read, new AbortController().signal, "desktop", tracks);
        screen.update(true);
        await new Promise(resolve => setImmediate(resolve));
        screen.updateScene(0, 20);
        assert.deepEqual(Array.from(camera.pos), [10, -1, 20], "cache fallback initializes while maps are unavailable");
        client.mapFileIndex = { getTerrainArchiveId: (x, z) => x === 1 && z === 0 ? 123 : -1 };
        screen.updateScene(20, 20);
        assert.deepEqual(Array.from(camera.pos), [74, -1, 20], "only the playable desktop path can be selected");
        assert.deepEqual(screen.titleSceneTrack?.center, scene.center);
        screen.dispose();
    });

    const intro = [scene, offsetTrack(9, 192), offsetTrack(12, 256)];
    const camera = new Camera(0, 0, 0, 0, 0);
    new HdpsLoginCamera(intro, 0, "desktop").update(camera, 20);
    assert.deepEqual(Array.from(camera.pos), [202, -1, 20], "desktop mode can open in Varrock");
    new HdpsLoginCamera(intro, 0.5, "desktop").update(camera, 20);
    assert.deepEqual(Array.from(camera.pos), [266, -1, 20], "desktop mode can open in Falador");
});

test("native title actors use cosmetic IDs only while their HDPS scene is active", async () => {
    const [base] = loadHdpsLoginTracks(read);
    const rangeError = { ...base, id: 26, npcs: [[8358, 74, 20, 2, 8]] };
    assert.throws(() => parseHdpsLoginScenes(JSON.stringify({ format: 1, tracks: [rangeError] })), /track/);
    const tracks = parseHdpsLoginScenes(JSON.stringify({
        format: 1, tracks: [{ ...base, id: 26, npcs: [[8358, 74, 20, 2, 3], [6201, 72, 20, 0, 6]] }],
    }));

    await withSprites(async () => {
        let loggedIn = false, definitionsReady = false;
        const client = {
            camera: new Camera(0, 0, 0, 0, 0), loginState: {}, followPlayerCamera: true,
            mapFileIndex: { getTerrainArchiveId: () => 123 },
            isLoggedIn: () => loggedIn, scenePreviewEnabled: false,
            npcTypeLoader: { load: (id: number) => {
                if (!definitionsReady) throw new Error("Pending cache group");
                return id === 8358 ? { id, size: 3, modelIds: [21832] } : { id, transforms: [-1], transform: () => undefined };
            } },
        };
        const screen = new HdpsLoginScreen(client as any);
        screen.setSource(read, new AbortController().signal, "actors", tracks);
        screen.update(true);
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(screen.cosmeticNpcs(), []);
        screen.updateScene(0, 20);
        assert.deepEqual(screen.cosmeticNpcs(), []);
        definitionsReady = true;
        assert.deepEqual(screen.cosmeticNpcs(), [{
            key: "hdps-login-26-0", typeId: 8358, x: 75.5, y: 21.5, plane: 2, rotation: 512, seqId: -1, frameId: 0,
        }]);
        client.scenePreviewEnabled = true;
        assert.deepEqual(screen.cosmeticNpcs(), []);
        client.scenePreviewEnabled = false;
        loggedIn = true;
        assert.deepEqual(screen.cosmeticNpcs(), []);
        loggedIn = false;
        screen.update(false);
        assert.deepEqual(screen.cosmeticNpcs(), []);
        screen.dispose();
    });
});

function npcSpawns(regions: ReadonlyArray<readonly [number, ReadonlyArray<readonly [number, number, number, number, number]>]>): Int8Array {
    const writes: number[] = [];
    const short = (value: number) => writes.push(value >>> 8, value & 255);
    short(regions.length);
    for (const [region, rows] of regions) {
        short(0);
        short(region);
        short(rows.length);
        for (const [typeId, localX, localZ, plane, flags] of rows) {
            short((plane << 14) | (localX << 7) | localZ);
            short(typeId);
            writes.push(flags);
        }
    }
    return Int8Array.from(writes);
}

test("native title NPC files decode 7-bit X packing, plane and direction", () => {
    const bytes = npcSpawns([[12853, [[5037, 11, 33, 0, 3], [5216, 32, 30, 2, 0x73]]]]);
    assert.deepEqual(parseHdpsLoginNpcSpawns(bytes).get(12853), [
        [5216, 3232, 3422, 2, 6, 3],
        [5037, 3211, 3425, 0, -1, 3],
    ]);
    assert.throws(() => parseHdpsLoginNpcSpawns(bytes.subarray(0, bytes.length - 1)), /region/);
});

test("title NPC catalog looks up only loaded nearby maps and retains the actor batch across frames", async () => {
    const loaded = new Set([0, 0x204]);
    const bytes = npcSpawns([
        [0, [[5037, 12, 21, 0, 3], [8349, 20, 42, 1, 3]]],
        [1, [[5216, 12, 1, 0, 0x73], [2881, 12, 9, 0, 3]]],
        [0x204, [[6201, 1, 1, 0, 3]]],
    ]);
    await withSprites(async () => {
        const requests: number[] = [];
        let loggedIn = false;
        const client = {
            camera: new Camera(0, 0, 0, 0, 0), loginState: {}, followPlayerCamera: true,
            isLoggedIn: () => loggedIn, scenePreviewEnabled: false,
            renderer: { mapManager: { getMap: (x: number, z: number) => loaded.has((x << 8) | z) } },
            npcTypeLoader: { load: (id: number) => {
                requests.push(id);
                return { id, size: 1, modelIds: [id] };
            } },
        };
        const screen = new HdpsLoginScreen(client as any);
        screen.setSource(read, new AbortController().signal, "native-regions", undefined, () => bytes);
        screen.update(true);
        await new Promise(resolve => setImmediate(resolve));
        screen.updateScene(0, 20);
        const first = screen.cosmeticNpcs();
        assert.deepEqual(first.map(actor => [actor.typeId, actor.x, actor.y]), [[5037, 12.5, 21.5]]);
        assert.equal(screen.cosmeticNpcs(), first);
        assert.deepEqual(requests, [5037]);

        loaded.add(1);
        const extended = screen.cosmeticNpcs();
        assert.deepEqual(extended.map(actor => actor.typeId), [5037, 5216]);
        assert.equal(extended[0].rotation, first[0].rotation);
        assert.equal(extended[1].rotation, 0);
        loggedIn = true;
        assert.deepEqual(screen.cosmeticNpcs(), []);
        screen.dispose();
    });
});

test("title NPCs use client-cycle idle and skeletal frame timing", () => {
    const route = new OsrsRouteFinder32(), blocked = () => -1;
    const actor = { key: "idle", typeId: 5037, plane: 0, x: 10.5, y: 20.5, rotation: 0, seqId: -1, frameId: 0 };
    const idle = hdpsTitleNpcPose({ id: 10, isSkeletalSeq: () => false, frameIds: [0, 1], frameLengths: [1, 2] } as any);
    const motion = new HdpsLoginNpcMotion(actor, { origin: [10, 20], size: 1, radius: 0, rotationSpeed: 32, idle },
        0, () => { throw new Error("stationary NPC rolled for movement"); });
    assert.deepEqual([0, 1, 2, 3, 4].map(tick => {
        motion.advance(tick, route, blocked);
        return [actor.seqId, actor.frameId];
    }), [[10, 0], [10, 0], [10, 1], [10, 1], [10, 0]]);

    const skeletal = hdpsTitleNpcPose({ id: 20, isSkeletalSeq: () => true, getSkeletalDuration: () => 3 } as any);
    const next = new HdpsLoginNpcMotion(actor, { origin: [10, 20], size: 1, radius: 0, rotationSpeed: 32, idle: skeletal }, 4);
    assert.deepEqual([4, 5, 6, 7].map(tick => {
        next.advance(tick, route, blocked);
        return [actor.seqId, actor.frameId];
    }), [[20, 0], [20, 1], [20, 2], [20, 0]]);
});

test("title NPCs prefer their imported BAS pose and retain the cache fallback", async () => {
    await withSprites(async () => {
        const nativeIdle = visualSequenceId(7158), nativeWalk = visualSequenceId(7160);
        const client = {
            camera: new Camera(0, 0, 0, 0, 0), loginState: {}, followPlayerCamera: true,
            isLoggedIn: () => false, scenePreviewEnabled: false,
            renderer: { mapManager: { getMap: () => true } },
            npcTypeLoader: { load: (id: number) => ({
                id, size: 1, modelIds: [id === 3503 ? id : visualModelId(id)],
                getIdleSeqId: () => 2331, getWalkSeqId: () => 12042,
            }) },
            seqTypeLoader: { load: (id: number) => ({ id, isSkeletalSeq: () => false, frameIds: [12, 13], frameLengths: [4, 4] }) },
        };
        const screen = new HdpsLoginScreen(client as any);
        const rows = npcSpawns([[0, [[3501, 12, 21, 0, 0], [3503, 13, 21, 0, 0], [3504, 14, 21, 0, 0]]]]);
        const poses = new Map([[3501, [nativeIdle, -1] as const], [3503, [nativeIdle, -1] as const], [3504, [-1, nativeWalk] as const]]);
        screen.setSource(read, new AbortController().signal, "native-poses", undefined, () => rows, poses);
        screen.update(true);
        await new Promise(resolve => setImmediate(resolve));
        screen.updateScene(0, 20);
        assert.deepEqual(screen.cosmeticNpcs().map(npc => [npc.typeId, npc.seqId]),
            [[3504, nativeWalk], [3503, 2331], [3501, nativeIdle]]);
        screen.updateScene(0, 160);
        const walkOnly = screen.cosmeticNpcs()[0];
        assert.equal(walkOnly.frameId, 0, "an NPC with only a walk sequence holds its first frame at rest");
        screen.dispose();
    });
});

test("title NPCs retry pending sequences in the same camera zone without hiding other actors", async () => {
    await withSprites(async () => {
        let sequenceReady = false;
        const client = {
            camera: new Camera(0, 0, 0, 0, 0), loginState: {}, followPlayerCamera: true,
            isLoggedIn: () => false, scenePreviewEnabled: false,
            renderer: { mapManager: { getMap: () => true } },
            npcTypeLoader: { load: (id: number) => ({ id, size: 1, modelIds: [id], getIdleSeqId: () => id }) },
            seqTypeLoader: { load: (id: number) => {
                if (id === 3502 && !sequenceReady) throw new GroupMissingError(2, 12, 0, 4);
                return { id, isSkeletalSeq: () => false, frameIds: [12, 13], frameLengths: [4, 4] };
            } },
        };
        const screen = new HdpsLoginScreen(client as any);
        const rows = npcSpawns([[0, [[3501, 12, 21, 0, 0], [3502, 13, 21, 0, 0]]]]);
        screen.setSource(read, new AbortController().signal, "pending-title-poses", undefined, () => rows);
        await screen.update(true);
        screen.updateScene(0, 20);
        const first = screen.cosmeticNpcs();
        assert.deepEqual(first.map(npc => [npc.typeId, npc.seqId]), [[3501, 3501]]);
        sequenceReady = true;
        const next = screen.cosmeticNpcs();
        assert.deepEqual(next.map(npc => [npc.typeId, npc.seqId]), [[3502, 3502], [3501, 3501]]);
        assert.equal(next[1], first[0], "the actor that already loaded retains its motion");
        screen.dispose();
    });
});

test("native title wander rolls choose nearby routes around collision and return to idle", () => {
    const route = new OsrsRouteFinder32();
    const actor = { key: "wander", typeId: 5037, plane: 0, x: 10.5, y: 20.5, rotation: 1536, seqId: -1, frameId: 0 };
    const rolls = [0, 0.99, 0.5];
    const idle = { id: 10, frames: 2 }, walk = { id: 20, frames: 3 };
    const motion = new HdpsLoginNpcMotion(actor, { origin: [10, 20], size: 1, radius: 3, rotationSpeed: 32, idle, walk },
        0, () => rolls.shift() ?? 0.5);
    const collision = (_plane: number, x: number, z: number) => x === 11 && z === 20 ? 0x100 : 0;
    const poses = new Set<number>();
    let detoured = false;
    for (let tick = 1; tick <= 240; tick++) {
        motion.advance(tick + 0.5, route, collision);
        poses.add(actor.seqId);
        detoured ||= actor.y !== 20.5;
        assert.ok(Math.abs(actor.x - 10.5) <= 3 && Math.abs(actor.y - 20.5) <= 3);
    }
    assert.equal(detoured, true);
    assert.deepEqual([actor.x, actor.y, actor.seqId], [13.5, 20.5, 10]);
    assert.ok(poses.has(20));

    const refusedRolls = [0, 0.99, 0.5];
    const refused = new HdpsLoginNpcMotion(actor, { origin: [10, 20], size: 1, radius: 3, rotationSpeed: 32, idle, walk },
        240, () => refusedRolls.shift() ?? 0.5);
    refused.advance(241.5, route, () => -1);
    assert.deepEqual([actor.x, actor.y, actor.seqId], [10.5, 20.5, 10]);
});

function close(actual: readonly number[], expected: readonly number[]): void {
    actual.forEach((value, axis) => assert.ok(Math.abs(value - expected[axis]) < 0.00001));
}
