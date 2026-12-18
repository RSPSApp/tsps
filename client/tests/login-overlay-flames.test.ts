import assert from "node:assert/strict";
import { test } from "node:test";
import { LoginRenderer } from "../game/login/LoginRenderer";
import { LoginState } from "../game/login/LoginState";
import { GameState, LoginIndex } from "../game/login/GameState";
import { LoginScreenAnimation } from "../game/login/LoginScreenAnimation";
import type { LoginOverlay } from "../ui/devoverlay/LoginOverlay";
import { RenderPhase } from "../ui/devoverlay/Overlay";

// Keep the actual renderer/layout/cache and overlay frame path. Supply a flame frame and
// replace browser/GPU boundaries so the separate fire draw submissions are observable.
class CanvasSurface {
    static paints = 0;
    width = 0;
    height = 0;
    private ctx = Object.fromEntries([
        "fillRect", "save", "restore", "translate", "scale", "drawImage", "setTransform",
        "beginPath", "rect", "clip", "clearRect",
    ].map(name => [name, () => {}]));
    constructor(width = 0, height = 0) { this.width = width; this.height = height; }
    getContext() {
        return Object.assign(this.ctx, {
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: () => { CanvasSurface.paints++; },
        });
    }
}

test("WebGL stops an uploaded flame texture on world changes and resumes when enabled", async () => {
    const previous = { document: globalThis.document, canvas: globalThis.OffscreenCanvas, self: globalThis.self };
    Object.assign(globalThis, {
        self: globalThis,
        document: { createElement: () => new CanvasSurface() },
        OffscreenCanvas: CanvasSurface,
    });
    try {
        // PicoGL publishes a flat UMD main for Node and named ESM exports for bundlers.
        const pico = require("picogl");
        pico.PicoGL = pico;
        const { LoginOverlay } = await import("../ui/devoverlay/LoginOverlay");
        const renderer = new LoginRenderer();
        const state = new LoginState();
        let animationUpdates = 0;
        renderer.loginScreenRunesAnimation = {
            updateAndGetCanvas() { animationUpdates++; return new CanvasSurface(128, 264); },
        } as unknown as NonNullable<LoginRenderer["loginScreenRunesAnimation"]>;
        const owner = {
            loginRenderer: renderer, loginState: state,
            renderer: { getUiRenderMetrics: () => ({ layoutW: 765, layoutH: 503, renderScaleX: 1, renderScaleY: 1 }) },
        };
        let programCount = 0;
        let fireDraws = 0;
        let uiDraws = 0;
        let blendCalls = 0;
        let uiUploads = 0;
        let fireUploads = 0;
        const app = {
            gl: { blendFunc() { blendCalls++; } }, enable() {}, disable() {},
            createProgram: () => ++programCount,
            createVertexBuffer: () => ({ data() {} }),
            createVertexArray() { return { vertexAttributeBuffer() { return this; } }; },
            createTexture2D(canvas: CanvasSurface) {
                const data = () => { if (canvas.width === 128) fireUploads++; else uiUploads++; };
                data();
                return { data, delete() {} };
            },
            createDrawCall(program: number) {
                return {
                    texture() { return this; }, uniform() { return this; },
                    draw() { if (program === 2) fireDraws++; else uiDraws++; },
                };
            },
        };
        const overlay = new LoginOverlay(owner as unknown as ConstructorParameters<typeof LoginOverlay>[0]);
        overlay.init({ app } as unknown as Parameters<LoginOverlay["init"]>[0]);
        overlay.setGameState(GameState.LOGIN_SCREEN);
        const update = () => overlay.update({ resolution: { width: 765, height: 503 } } as Parameters<LoginOverlay["update"]>[0]);
        const draw = () => overlay.draw(RenderPhase.PostPresent);

        update(); draw();
        assert.equal(animationUpdates, 1, "the default world animates the flames");
        assert.equal(fireDraws, 2, "the default world draws both braziers");

        renderer.showLoginFlames = false;
        fireDraws = 0;
        draw();
        assert.equal(fireDraws, 0, "a previously uploaded texture must stop drawing immediately");
        update(); draw(); update(); draw();
        assert.equal(animationUpdates, 1, "disabled worlds do not advance or upload the flame frame");
        assert.equal(fireDraws, 0, "disabled worlds keep the cached flame texture hidden");
        assert.ok(uiDraws > 0, "the rest of the login surface keeps drawing");

        renderer.showLoginFlames = true;
        update(); draw();
        assert.equal(animationUpdates, 2, "switching back resumes animation");
        assert.equal(fireDraws, 2, "switching back draws both flames again");

        renderer.showClientLogo = false;
        fireDraws = 0;
        update(); draw();
        assert.equal(fireDraws, 2, "the independent logo flag does not hide flames");

        const originalClock = globalThis.performance;
        let now = 100;
        try {
            Object.assign(globalThis, { performance: { now: () => now } });
            const animation = new LoginScreenAnimation([]);
            renderer.loginScreenRunesAnimation = animation;
            state.loginIndex = LoginIndex.WELCOME_DISPLAY_NAME;
            fireUploads = CanvasSurface.paints = fireDraws = 0;
            for (let i = 0; i < 120; i++) {
                now = 100 + i * 1000 / 120;
                renderer.cycle = i;
                renderer.caretBlinkMs = now % 1000;
                update(); draw();
                if (i === 0) uiUploads = 0;
            }
            assert.equal(CanvasSurface.paints, 50, "one canvas write per 20 ms tick");
            assert.equal(fireUploads, 50, "reuse the texture between ticks");
            assert.equal(fireDraws, 240, "both flames remain visible on every frame");
            assert.equal(uiUploads, 0, "the welcome screen has no blinking caret");
            animation.reset();
            update();
            assert.equal(fireUploads, 51, "reset invalidates the previous pixels immediately");

            state.loginIndex = LoginIndex.LOGIN_FORM;
            state.username = "abc";
            state.isUsernameHidden = false;
            renderer.caretBlinkMs = 0;
            update();
            const first = renderer.titleCacheStateHash;
            state.username = "def";
            update();
            assert.notEqual(renderer.titleCacheStateHash, first, "same-length name replacement");
            state.response1 = "Please try again";
            update();
            renderer.caretBlinkMs = 510;
            update();
            assert.equal(uiUploads, 4, "form, name, response and caret all update immediately");

            // A world's own art arrives after its welcome screen is drawn (refreshClientBackground
            // resolves later), and the welcome screens have no caret to redraw it.
            for (const loginIndex of [LoginIndex.WELCOME, LoginIndex.WELCOME_DISPLAY_NAME]) {
                state.loginIndex = loginIndex;
                renderer.customTitleBackgroundImage = undefined;
                update();
                update();
                uiUploads = 0;
                const worldA = { width: 765, height: 503, close() {} } as unknown as ImageBitmap;
                renderer.customTitleBackgroundImage = worldA;
                update();
                assert.equal(uiUploads, 1, `world art arriving on login screen ${loginIndex} redraws it`);
                update();
                assert.equal(uiUploads, 1, "and only once");
                renderer.customTitleBackgroundImage = { width: 765, height: 503, close() {} } as unknown as ImageBitmap;
                update();
                assert.equal(uiUploads, 2, "another world's art replacing it redraws too");
            }
        } finally {
            Object.assign(globalThis, { performance: originalClock });
        }
        overlay.dispose();
    } finally {
        if (previous.self === undefined) delete (globalThis as any).self;
        else globalThis.self = previous.self;
        if (previous.document === undefined) delete (globalThis as any).document;
        else globalThis.document = previous.document;
        if (previous.canvas === undefined) delete (globalThis as any).OffscreenCanvas;
        else globalThis.OffscreenCanvas = previous.canvas;
    }
});
