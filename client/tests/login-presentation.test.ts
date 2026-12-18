import assert from "node:assert/strict";
import { test } from "node:test";
import { GameState, LoginIndex } from "../game/login/GameState";
import { LoginActions } from "../game/login/LoginAction";
import { LoginRenderer } from "../game/login/LoginRenderer";
import { LoginState } from "../game/login/LoginState";
import { isLiveLoginScene, type LoginScreenPresentation } from "../game/login/LoginScreenPresentation";

class Surface {
    readonly style: { display?: string } = {};
    width = 0;
    height = 0;
    fills = 0;
    clears = 0;
    readonly images: unknown[] = [];
    readonly labels: string[] = [];
    readonly ctx = Object.assign(Object.fromEntries([
        "save", "restore", "translate", "scale", "setTransform", "beginPath", "rect", "clip", "strokeRect",
    ].map(name => [name, () => {}])), {
        fillRect: () => this.fills++, clearRect: () => this.clears++,
        drawImage: (image: unknown) => this.images.push(image),
        fillText: (text: string) => this.labels.push(text),
    });
    constructor(width = 0, height = 0) { this.width = width; this.height = height; }
    getContext() { return this.ctx; }
}

test("a plain login loading presentation omits stock artwork in both startup phases", () => {
    const renderer = new LoginRenderer(), state = new LoginState();
    const canvas = new Surface(900, 600);
    renderer.canvas = canvas as unknown as HTMLCanvasElement;
    renderer.ctx = canvas.ctx as unknown as CanvasRenderingContext2D;
    renderer.titleBackgroundImage = { width: 1089, height: 503 } as ImageBitmap;
    renderer.logoImage = { width: 250 } as HTMLImageElement;
    renderer.logoImageLoaded = true;
    state.downloadCurrent = 1;
    state.downloadTotal = 3;
    state.downloadLabel = "cache";
    state.loadingPercent = 90;
    state.loadingText = "Loading overlays...";

    for (const [draw, gameState, progress] of [
        [renderer.drawDownload.bind(renderer), GameState.DOWNLOADING, "Loading Cache - 33%"],
        [renderer.drawInitial.bind(renderer), GameState.LOADING, "Loading overlays..."],
    ] as const) {
        draw(state, canvas.width, canvas.height);
        assert.deepEqual(canvas.images.splice(0), [renderer.titleBackgroundImage, renderer.logoImage]);
        assert.equal(canvas.labels.at(-1), progress);

        state.loadingPresentation = { hideTitleArt: true };
        canvas.labels.length = 0;
        draw(state, canvas.width, canvas.height);
        assert.deepEqual(canvas.images.splice(0), []);
        assert.equal(canvas.labels.at(-1), progress);

        canvas.labels.length = 0;
        renderer.drawTitle(state, gameState, canvas.width, canvas.height);
        assert.deepEqual(canvas.images.splice(0), []);
        assert.equal(canvas.labels.at(-1), progress);
        state.loadingPresentation = undefined;
    }
});

test("a live login decoration keeps standard input and invalidates transparent title caches on removal", () => {
    const original = { document: globalThis.document, OffscreenCanvas: globalThis.OffscreenCanvas };
    Object.assign(globalThis, { document: { createElement: () => new Surface() }, OffscreenCanvas: Surface });
    try {
        const renderer = new LoginRenderer(), state = new LoginState();
        state.loginIndex = LoginIndex.LOGIN_FORM;
        state.username = "Player"; state.password = "secret";
        state.rememberUsername = true; state.isUsernameHidden = true;
        renderer.drawTitle(state, GameState.LOGIN_SCREEN, 765, 503);
        const cache = renderer.titleCache as unknown as Surface;
        assert.equal(cache.fills, 1, "classic login keeps its opaque background");
        let panels = 0;
        state.presentation = { hash: () => "native-scroll", liveScene: true, hideFlames: true, hideLogo: true,
            drawPanel: () => { panels++; return true; } };
        renderer.drawTitle(state, GameState.LOGIN_SCREEN, 765, 503);
        assert.equal(cache.fills, 1, "the native title does not black out its live world");
        assert.equal(panels, 1);
        assert.equal(renderer.handleKeyInput(state, "Tab", ""), true);
        assert.equal(state.currentLoginField, 1);
        assert.equal(renderer.handleKeyInput(state, "", "x"), true);
        assert.equal(state.password, "secretx", "the presentation does not replace credential input");
        assert.equal(state.rememberUsername, true); assert.equal(state.isUsernameHidden, true);
        assert.equal(state.extension, undefined, "character-picker/protocol extension stays independent");
        state.presentation = undefined;
        renderer.drawTitle(state, GameState.LOGIN_SCREEN, 765, 503);
        assert.equal(cache.fills, 2, "removing the style immediately restores classic title art");
        assert.equal(state.username, "Player"); assert.equal(state.password, "secretx");
        assert.ok(cache.clears >= 3, "transparent cache pixels cannot retain the old title");
    } finally {
        if (original.document === undefined) delete (globalThis as any).document;
        else globalThis.document = original.document;
        if (original.OffscreenCanvas === undefined) delete (globalThis as any).OffscreenCanvas;
        else globalThis.OffscreenCanvas = original.OffscreenCanvas;
    }
});

test("live login scenes need a cache and login state and yield to editor preview", () => {
    const style: LoginScreenPresentation = { hash: () => "native", drawPanel: () => true, liveScene: true };
    const client = { gameState: GameState.LOGIN_SCREEN, scenePreviewEnabled: false, loadedCache: {}, loginState: { presentation: style } };
    assert.equal(isLiveLoginScene(client), true);
    for (const state of [GameState.CONNECTING, GameState.SPECIAL_LOGIN]) {
        client.gameState = state; assert.equal(isLiveLoginScene(client), true);
    }
    for (const state of [GameState.LOADING, GameState.DOWNLOADING, GameState.LOGGED_IN, GameState.LOADING_GAME]) {
        client.gameState = state; assert.equal(isLiveLoginScene(client), false);
    }
    client.gameState = GameState.LOGIN_SCREEN;
    client.scenePreviewEnabled = true; assert.equal(isLiveLoginScene(client), false);
    client.scenePreviewEnabled = false; client.loadedCache = undefined as any; assert.equal(isLiveLoginScene(client), false);
});


test("remembered welcome uses the presentation and suppresses repeated clicks while connecting", () => {
    const renderer = new LoginRenderer();
    const state = new LoginState();
    state.loginIndex = LoginIndex.WELCOME_DISPLAY_NAME;
    let clicks = 0;
    state.presentation = {
        hash: () => "native",
        drawPanel: () => true,
        rememberedWelcome: { draw() {}, click: () => { clicks++; return LoginActions.PLAY; } },
    };
    assert.equal(renderer.handleMouseClick(state, 382, 250, 1), LoginActions.PLAY);
    assert.equal(renderer.handleMouseClick(state, 382, 250, 1, GameState.CONNECTING), undefined);
    assert.equal(clicks, 1);
});

test("a styled credential form uses the shared keyboard and hides stock hit targets", () => {
    const renderer = new LoginRenderer(), state = new LoginState();
    state.promptCredentials(false);
    renderer.contentOriginX = 24;
    renderer.contentOriginY = 28; renderer.contentScale = 1;
    renderer.renderOffsetX = 8;
    renderer.renderOffsetY = 12; renderer.renderScale = 2;
    const clicks: number[][] = [];
    state.presentation = { hash: () => "credential-layout", drawPanel: () => true,
        loginForm: {
            draw() {},
            click(_host, x, y) {
                clicks.push([x, y]);
                return y === 343 ? LoginActions.FIELD_PASSWORD : undefined;
            },
        },
    };
    const click = (y: number, gameState?: GameState) =>
        renderer.handleMouseClick(state, (380 + 24) * 2 + 8, (y + 28) * 2 + 12, 1, gameState);
    assert.equal(click(343), LoginActions.FIELD_PASSWORD);
    assert.equal(click(243), undefined, "the stock username hit is inactive");
    assert.equal(click(343, GameState.CONNECTING), undefined);
    assert.deepEqual(clicks, [[380, 343], [380, 243]]);
    assert.equal(renderer.handleKeyInput(state, "", "a"), true);
    assert.equal(renderer.handleKeyInput(state, "Tab", ""), true);
    assert.equal(renderer.handleKeyInput(state, "", "b"), true);
    assert.equal(state.username, "a");
    assert.equal(state.password, "b");
});

test("a title presentation can replace the classic corner controls without leaving active hitboxes", () => {
    const original = { document: globalThis.document, OffscreenCanvas: globalThis.OffscreenCanvas };
    Object.assign(globalThis, { document: { createElement: () => new Surface() }, OffscreenCanvas: Surface });
    try {
        const renderer = new LoginRenderer(), state = new LoginState();
        const sprite = { subWidth: 100, subHeight: 35, xOffset: 0, yOffset: 0 };
        const icon = new Surface(100, 35);
        Object.assign(renderer, {
            worldSelectButtonSprite: sprite, titleMuteSprites: [sprite, sprite],
            fontPlain11: { measure: () => 1, draw() {} }, spriteCache: new WeakMap([[sprite, icon]]),
        });
        const click = (x: number) => renderer.handleMouseClick(state, x, 471, 1);
        const draw = () => renderer.drawTitle(state, GameState.LOGIN_SCREEN, 765, 503);

        draw();
        const cache = renderer.titleCache as unknown as Surface;
        assert.deepEqual(cache.images, [icon, icon]);
        assert.equal(click(20), LoginActions.OPEN_SERVER_LIST);
        assert.equal(click(730), LoginActions.TOGGLE_MUSIC);
        state.presentation = { hash: () => "no-corners", hideTitleControls: true, drawPanel: () => true };
        cache.images.length = 0;
        draw();
        assert.deepEqual(cache.images, []);
        assert.equal(click(20), undefined);
        assert.equal(click(730), undefined);
        state.presentation = undefined;
        draw();
        assert.deepEqual(cache.images, [icon, icon]);
        assert.equal(click(20), LoginActions.OPEN_SERVER_LIST);
        assert.equal(click(730), LoginActions.TOGGLE_MUSIC);
    } finally {
        if (original.document === undefined) delete (globalThis as any).document;
        else globalThis.document = original.document;
        if (original.OffscreenCanvas === undefined) delete (globalThis as any).OffscreenCanvas;
        else globalThis.OffscreenCanvas = original.OffscreenCanvas;
    }
});

test("WebGPU login canvas keeps a live world transparent and restores the classic blackout", async () => {
    const original = { document: globalThis.document, OffscreenCanvas: globalThis.OffscreenCanvas, self: globalThis.self };
    Object.assign(globalThis, { self: globalThis, document: { createElement: () => new Surface() }, OffscreenCanvas: Surface });
    try {
        const pico = require("picogl"); pico.PicoGL = pico;
        const { WebgpuUiPresentation } = await import("../render/webgpu/ui/presentation");
        const loginRenderer = new LoginRenderer(), state = new LoginState();
        state.presentation = { hash: () => "native", liveScene: true, hideFlames: true, drawPanel: () => true };
        const canvas = new Surface(765, 503);
        const client = { loginRenderer, loginState: state, loadedCache: {}, scenePreviewEnabled: false, gameState: GameState.LOGIN_SCREEN,
            isLoggedIn: () => false, inputManager: { mouseX: 0, mouseY: 0 } };
        const owner = Object.assign(Object.create(WebgpuUiPresentation.prototype), { renderer: { osrsClient: client }, loginCanvas: canvas });
        const metrics = { layoutW: 765, layoutH: 503, renderScaleX: 1, renderScaleY: 1, renderOffsetX: 0, renderOffsetY: 0 };
        const hudFxCanvas = new Surface(765, 503);
        hudFxCanvas.style.display = "";
        hudFxCanvas.ctx.fillRect();
        Object.assign(owner, { renderer: { osrsClient: client, canvas }, hudFxCanvas,
            computeMetrics: () => metrics, mobileLoginInput: { sync() {}, isKeyboardOpen: () => false },
            handleLoginInput() {}, drawLoadingMessage() {} });
        owner.update(0, 0);
        assert.equal(hudFxCanvas.style.display, "none", "a previous welcome blackout cannot cover the login world");
        assert.equal(canvas.fills, 0, "the native title leaves the GPU world visible");
        assert.equal(canvas.style.display, "", "login form stays visible over the world");
        state.presentation = undefined;
        owner.drawLoginSurface(metrics, 765, 503);
        assert.equal(canvas.fills, 1, "classic login hides the world again");
        client.scenePreviewEnabled = true;
        owner.drawLoginSurface(metrics, 765, 503);
        assert.equal(canvas.style.display, "none", "editor preview keeps its existing title bypass");
    } finally {
        if (original.self === undefined) delete (globalThis as any).self; else globalThis.self = original.self;
        if (original.document === undefined) delete (globalThis as any).document; else globalThis.document = original.document;
        if (original.OffscreenCanvas === undefined) delete (globalThis as any).OffscreenCanvas; else globalThis.OffscreenCanvas = original.OffscreenCanvas;
    }
});
