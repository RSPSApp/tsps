import assert from "node:assert/strict";
import test from "node:test";

// A long press opens the menu of what the finger landed on. It used to be made once the hold was
// over, from whatever had walked (or been scrolled by the camera) under the finger by then.
const noop = () => {};
const uiCanvas: any = {
    width: 800, height: 400, style: {}, clientWidth: 800, offsetWidth: 800, clientHeight: 400, offsetHeight: 400,
    addEventListener: noop, removeEventListener: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
    __textureCache: new Proxy({}, { get: () => noop }),
};
(globalThis as any).window ??= { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1 };
(globalThis as any).document ??= { createElement: () => uiCanvas, addEventListener: noop, removeEventListener: noop };
(globalThis as any).WebSocket ??= { OPEN: 1 };
(globalThis as any).requestAnimationFrame ??= () => 0;

const { ClientState } = require("../game/ClientState");
const { ClickMode, InputManager } = require("../game/InputManager");
const { InteractType } = require("../render/InteractType");
const { checkInteractions } = require("../render/render/interact/check");
const { buildSimpleMenuEntries } = require("../render/render/interact/menu");
const { MenuState } = require("../ui/menu/MenuState");
const { UIInputBridge } = require("../widgets/gl/ui-input");
const { renderWidgetTreeGL } = require("../widgets/gl/widgetsGl/renderWidgetTree");
const { createCacheVm } = require("../scripts/cache/cs2-sweep");

const { vm } = createCacheVm();
const npcTypes = vm.context.npcTypeLoader;
const MAN = 385;
const COW = 2805;
const HOLD_MS = 40;
const X = 300, Y = 200;
const plain = (text: unknown) => String(text ?? "").replace(/<[^>]*>/g, "");

/** Real touches on a real InputManager, with a hold short enough for a test. */
function touchInput() {
    const input: any = new InputManager();
    input.element = uiCanvas;
    input.setMinimenuLongPressMs(HOLD_MS);
    const touch = (x: number, y: number) => ({ clientX: x, clientY: y, target: uiCanvas });
    const event = (touches: unknown[], changedTouches = touches) => ({ touches, changedTouches, preventDefault() {} });
    return {
        input,
        down: (x = X, y = Y) => input.onTouchStart(event([touch(x, y)])),
        move: (x: number, y: number) => input.onTouchMove(event([touch(x, y)])),
        up: (x = X, y = Y) => input.onTouchEnd(event([], [touch(x, y)])),
        pinch: () => input.onTouchStart(event([touch(X, Y), touch(X + 50, Y)])),
        hold: () => new Promise((done) => setTimeout(done, HOLD_MS + 30)),
        end: () => input.touchAdapter.destroy(),
    };
}

/** The world pass over one NPC, which the test moves by changing `scene`. */
function world() {
    const touches = touchInput();
    const { input } = touches;
    const scene = { npc: MAN as number | undefined, tileX: 3222, tileY: 3221, raycasts: 0, overUi: false };
    const mapId = ((scene.tileX >> 6) << 8) | (scene.tileY >> 6);
    const client: any = {
        inputManager: input,
        camera: { viewMatrix: new Float32Array(16), projectionMatrix: new Float32Array(16), containsScreenPoint: () => true },
        menuOpenedFrame: -100, menuOpen: false, menuPinnedEntriesVersion: 0, tooltips: false,
        isPointOverWidget: () => scene.overUi, hasCloseOnOutsideClickModal: () => false, isChatboxClickThrough: () => false,
        clientPlugins: { shouldKeepWorldMenuOpen: () => false },
        closeMenu() {
            this.menuOpen = false;
            this.menuPinnedEntries = undefined;
            this.menuActiveSimpleEntries = [];
            this.menuState.reset();
        },
        npcTypeLoader: npcTypes, varManager: vm.context.varManager, controlledPlayerServerId: 1,
        menuState: new MenuState(), settings: { leftClickOpensMenu: false }, menuActiveSimpleEntries: [],
        npcEcs: { isActive: () => true, isLinked: () => true, getSize: () => 2, getMapId: () => mapId,
            getX: () => 64, getY: () => 64, getNpcTypeId: () => scene.npc, getServerId: () => 5,
            getLevel: () => 0, queryByTile: () => [], getEnabledOps: () => undefined },
        playerEcs: { getAllActiveIndices: () => [], getServerIdForIndex: () => -1, getIndexForServerId: () => -1 },
    };
    const canvas: any = {};
    const host: any = {
        osrsClient: client, stats: { frameCount: 100 }, app: { width: 800, height: 400, gl: { canvas } }, canvas,
        cachedMenuEntries: [], cachedClientMenuEntries: [], cachedLocIds: new Set(), cachedObjIds: new Set(),
        cachedNpcIds: new Set(), cachedPlayerIds: new Set(), boundToCssEvent: () => ({}),
        computeTileAt: () => ({ tileX: scene.tileX, tileY: scene.tileY, plane: 0 }), isMouseInUIRegion: () => false,
        sampleHeightAtExactPlane: () => 0, worldToScreen: () => undefined, screenToRay: () => ({}),
        getPlayerRawPlane: () => 0, getEffectiveNpcType: (id: number) => npcTypes.load(id),
        updateInteractHighlightHoverTarget() {}, clearInteractHighlightHoverTarget() {},
        performWorldEntryAction() {}, onInteractHighlightEntryInvoked() {},
        toGLClickXY: () => ({ sx: X, sy: Y }), spawnClickCross() {},
        sceneRaycaster: { raycast: () => {
            scene.raycasts++;
            return scene.npc === undefined ? [] : [{ interactType: InteractType.NPC, interactId: scene.npc,
                npcServerId: 5, npcEcsId: 1, tileX: scene.tileX, tileY: scene.tileY, mapId }];
        } },
        buildSimpleMenuEntries: (entries: any, options: any) => buildSimpleMenuEntries(host, entries, options),
    };
    const frame = () => {
        host.stats.frameCount++;
        input.onFrameStart();
        checkInteractions(host);
        input.onFrameEnd();
    };
    const menu = (): string[] => canvas.__ui?.menu?.open
        ? canvas.__ui.menu.entries.map((entry: any) => `${entry.option} ${plain(entry.target)}`.trim()) : [];
    return { ...touches, scene, client, frame, menu };
}

const names = (rows: string[], name: string) => rows.filter((row) => row.includes(name));
const MAN_NAME = npcTypes.load(MAN).name, COW_NAME = npcTypes.load(COW).name;
assert.notEqual(MAN_NAME, COW_NAME);
Object.assign(ClientState, { baseX: 3200, baseY: 3200 });

test("an NPC that walks off during the hold keeps its menu", async () => {
    const t = world();
    t.down();
    t.frame();
    assert.deepEqual(t.menu(), [], "nothing opens before the hold is over");
    Object.assign(t.scene, { npc: COW, tileX: 3230, tileY: 3229 });
    t.frame();
    await t.hold();
    t.frame();
    assert.equal(t.client.menuOpen, true);
    assert.ok(names(t.menu(), MAN_NAME).length > 0, `${t.menu()}`);
    assert.deepEqual(names(t.menu(), COW_NAME), []);
    assert.deepEqual([t.client.menuTile.tileX, t.client.menuTile.tileY], [3222, 3221], "and the tile it was pressed on");
    assert.deepEqual(t.client.selectedSceneTile, t.client.menuTile, "which is the highlighted one");
    assert.equal(t.input.touchPressMenu, undefined, "the press is spent");
    t.end();
});

test("an NPC that walks under the finger during the hold is not in the menu", async () => {
    const t = world();
    t.scene.npc = undefined;
    t.down();
    t.frame();
    t.scene.npc = MAN;
    await t.hold();
    t.frame();
    assert.deepEqual(t.menu(), ["Walk here", "Cancel"]);
    t.end();
});

test("an interface that closes under the finger during the hold leaves the world's menu", async () => {
    for (const closes of [true, false]) {
        const t = world();
        t.scene.overUi = true;
        t.down();
        t.frame();
        t.scene.overUi = !closes;
        await t.hold();
        t.frame();
        assert.equal(names(t.menu(), MAN_NAME).length > 0, closes, `closes ${closes}: ${t.menu()}`);
        assert.equal(t.client.menuOpen, closes);
        t.end();
    }
});

test("a finger lifted right after the hold still opens the pressed menu", async () => {
    const t = world();
    t.down();
    t.frame();
    t.scene.npc = COW;
    await t.hold();
    t.up();
    t.frame();
    assert.ok(names(t.menu(), MAN_NAME).length > 0, `${t.menu()}`);
    t.end();
});

test("a hold timer that runs a fraction early still makes the long press", () => {
    const real = { setTimeout: globalThis.setTimeout, now: performance.now };
    // Many fractional start times: some of them round to just under the hold when subtracted.
    for (let i = 0; i < 200; i++) {
        const t = world();
        let time = 1000 + i * 7.1;
        let fire = noop;
        try {
            performance.now = () => time;
            (globalThis as any).setTimeout = (run: () => void) => { fire = run; return 0; };
            t.down();
            time += HOLD_MS - 0.4;
            fire();
        } finally {
            globalThis.setTimeout = real.setTimeout;
            performance.now = real.now;
        }
        t.frame();
        assert.equal(t.client.menuOpen, true, `pressed at ${1000 + i * 7.1}`);
        t.end();
    }
});

test("a tap, a drag and a pinch keep nothing", () => {
    for (const change of ["up", "drag", "pinch"] as const) {
        const t = world();
        t.down();
        t.frame();
        assert.ok(t.input.touchPressMenu?.world);
        if (change === "up") t.up();
        else if (change === "drag") t.move(X + 60, Y);
        else t.pinch();
        assert.equal(t.input.touchPressMenu, undefined, change);
        t.end();
    }
});

test("a resting finger picks the scene once", () => {
    const t = world();
    t.down();
    for (let i = 0; i < 5; i++) t.frame();
    assert.equal(t.scene.raycasts, 1);
    t.end();
});

test("a right click that is no long press opens what is there at the click", () => {
    const t = world();
    t.down();
    t.frame();
    t.up();
    t.frame();
    t.frame();
    t.client.closeMenu();
    t.scene.npc = COW;
    Object.assign(t.input, { clickX: X, clickY: Y, mouseX: X, mouseY: Y, clickMode1: ClickMode.RIGHT });
    t.frame();
    assert.ok(names(t.menu(), COW_NAME).length > 0, `${t.menu()}`);
    t.end();
});

test("entries from before the scene's base moved are made anew", async () => {
    const t = world();
    t.down();
    t.frame();
    t.scene.npc = COW;
    ClientState.baseX = 3208;
    try {
        await t.hold();
        t.frame();
        assert.ok(names(t.menu(), COW_NAME).length > 0, `${t.menu()}`);
    } finally {
        ClientState.baseX = 3200;
        t.end();
    }
});

test("a press that can't be recorded still taps, and its long press picks at the end", async () => {
    const t = world();
    const warn = console.warn;
    console.warn = noop;
    try {
        t.client.isChatboxClickThrough = () => { throw new Error("recording"); };
        t.down();
        assert.doesNotThrow(t.frame);
        assert.equal(t.input.touchPressMenu, undefined);
        t.client.isChatboxClickThrough = () => false;
        t.scene.npc = COW;
        await t.hold();
        t.frame();
        assert.ok(names(t.menu(), COW_NAME).length > 0, `${t.menu()}`);
    } finally {
        console.warn = warn;
        t.end();
    }
});

/** The real interface renderer and input bridge over one button. */
function interfaceScene() {
    const touches = touchInput();
    const { input } = touches;
    const GROUP = 324;
    const root: any = { uid: GROUP << 16, groupId: GROUP, fileId: 0, parentUid: -1, type: 0, isIf3: false,
        x: 0, y: 0, width: 800, height: 400 };
    const button = (text: string): any => ({ uid: (GROUP << 16) | 1, groupId: GROUP, fileId: 1, parentUid: root.uid,
        type: 3, isIf3: false, x: X - 20, y: Y - 20, width: 40, height: 40, buttonType: 1, buttonText: text,
        actions: [text], flags: 0x400000 | (1 << 1) });
    const state = { shown: [button("Withdraw")] as any[], hidden: false };
    const wm: any = new Proxy({
        getWidgetFlags: (w: any) => w?.flags ?? 0, getWidgetFlagsVersion: () => 0, getWidgetOpMask: () => 0,
        getWidgetByUid: (uid: number) => [root, ...state.shown].find((w) => w.uid === uid),
        getStaticChildrenByParentUid: (uid: number) => (uid === root.uid ? state.shown : []),
        getDynamicChildrenByParent: () => [], interfaceParents: new Map(), groups: new Map(),
        isEffectivelyHidden: () => state.hidden, isClippedAt: () => false, getInputRoots: () => [root],
    }, { get: (obj, key) => (obj as any)[key] ?? noop });
    const bridge = new UIInputBridge(uiCanvas);
    Object.assign(uiCanvas, { __inputBridge: bridge, __ui: {} });
    for (const key of ["__clickTargetCache", "__clickMetaMap", "__clicks"]) delete uiCanvas[key];
    const glr: any = new Proxy({ canvas: uiCanvas, width: 800, height: 400, gl: new Proxy({}, { get: () => noop }) },
        { get: (obj, key) => (obj as any)[key] ?? noop });
    const client: any = { inputManager: input, widgetManager: wm, renderer: { canvas: uiCanvas } };
    const frame = () => {
        input.onFrameStart();
        renderWidgetTreeGL(glr, root, { widgetManager: wm, spriteIndex: {} as any, fontLoader: () => undefined,
            hostW: 800, hostH: 400, skipTooltip: true, visible: new Map(), game: { osrsClient: client } as any });
        bridge.processInput(input);
        input.onFrameEnd();
    };
    const menu = (): string[] => (uiCanvas.__ui.menu?.entries ?? []).map((entry: any) => entry.option);
    return { ...touches, client, state, button, frame, menu };
}

test("an interface button keeps the option it had when pressed", async () => {
    const t = interfaceScene();
    t.frame();
    t.down();
    t.frame();
    assert.deepEqual(t.menu(), []);
    Object.assign(t.state.shown[0], { buttonText: "Deposit", actions: ["Deposit"] });
    await t.hold();
    t.frame();
    assert.deepEqual(t.menu(), ["Withdraw", "Cancel"]);
    t.end();
});

test("an interface button replaced, hidden, or refilled with another item during the hold is looked up again", async () => {
    for (const change of ["replaced", "hidden", "refilled"]) {
        const t = interfaceScene();
        t.frame();
        t.down();
        t.frame();
        if (change === "replaced") t.state.shown = [t.button("Deposit")];
        else if (change === "hidden") Object.assign(t.state, { hidden: true, shown: [] });
        else Object.assign(t.state.shown[0], { buttonText: "Deposit", actions: ["Deposit"], itemId: 995 });
        await t.hold();
        t.frame();
        assert.equal(t.menu().includes("Withdraw"), false, `${change}: ${t.menu()}`);
        assert.equal(t.menu().includes("Deposit"), change !== "hidden", `${change}: ${t.menu()}`);
        t.end();
    }
});

test("a world map that closes during the hold leaves no map menu", async () => {
    for (const closes of [true, false]) {
        const t = interfaceScene();
        let icons = [{ option: "Focus on", target: "Bank" }];
        t.client.getWorldMapMenuEntriesAt = () => icons;
        t.frame();
        t.down(X + 200, Y);
        t.frame();
        if (closes) icons = [];
        await t.hold();
        t.frame();
        assert.deepEqual(t.menu(), closes ? [] : ["Focus on"], `closes ${closes}`);
        t.end();
    }
});

test("an interface that opens under a finger on the world doesn't take its menu", async () => {
    const t = interfaceScene();
    const shown = t.state.shown;
    t.frame();
    // Pressed beside the button, which then moves under the finger.
    t.down(X + 200, Y);
    t.frame();
    Object.assign(shown[0], { x: X + 180 });
    await t.hold();
    t.frame();
    assert.deepEqual(t.menu(), []);
    t.end();
});
