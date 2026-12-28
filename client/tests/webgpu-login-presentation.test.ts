import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) {
    require.extensions[ext] = (module, file) => { module.exports = file; };
}
(globalThis as any).self = globalThis;
const { WebgpuUiPresentation } = require("../render/webgpu/ui/presentation");

test("WebGPU login surface redraws only the animated fire rects on unchanged frames", () => {
    class Ctx {
        fillStyle = "";
        imageSmoothingEnabled = true;
        calls: any[][] = [];
        setTransform() {}
        fillRect(...args: any[]) { this.calls.push(["fillRect", ...args]); }
        clearRect(...args: any[]) { this.calls.push(["clearRect", ...args]); }
        drawImage(...args: any[]) { this.calls.push(["drawImage", ...args]); }
    }
    const titleCtx = new Ctx();
    const fireCanvas = { width: 128, height: 264 };
    let titleDraws = 0;
    let fireUpdates = 0;
    const titleCanvas = {
        width: 808,
        height: 390,
        getContext: () => titleCtx,
        style: {} as Record<string, string>,
    };
    const visibleCtx = new Ctx();
    const loginCanvas = {
        width: 0,
        height: 0,
        getContext: () => visibleCtx,
        style: {} as Record<string, string>,
    };
    const loginState = {
        loginIndex: 0, username: "", password: "", otp: "", currentLoginField: 0,
        onMobile: false, virtualKeyboardVisible: false, hideWorldList: false,
        serverListOpen: false, worldSelectOpen: false, hoveredServerIndex: -1,
        serverListPage: 0, serverSwitchConfirm: undefined, serverName: "", serverWorldFlags: 0,
        worldSelectPage: 0, loadingPercent: 0, rememberUsername: true, isUsernameHidden: false,
        displayName: "", trustComputer: true, titleMusicDisabled: false, worldId: 0,
        response0: "", response1: "", response2: "", response3: "", extension: undefined,
    };
    const loginRenderer = {
        titleBackgroundImage: { width: 765, height: 503 },
        titleBackgroundFromCache: true,
        customTitleBackgroundImage: undefined,
        titleboxSprite: undefined, titleboxSpriteWidth: 0,
        SCENE_WIDTH: 765, SCENE_HEIGHT: 503,
        containerX: 0, containerWidth: 808, containerHeight: 390,
        contentScale: 1, contentOriginX: 21, contentOriginY: 0,
        mobileKeyboardFocusActive: false, mobileKeyboardFocusField: 0,
        renderScale: 1, renderOffsetX: 0, renderOffsetY: 0,
        contentSmoothing: false,
        safeInsets: { top: 0, right: 0, bottom: 0, left: 0 },
        showLoginFlames: true, showClientLogo: true,
        probing: false, probed: false, serverList: [{ playerCount: 0 }],
        worldSortOption: 0, worldSortDirection: 0,
        loginAppearancePending: false, logoImageLoaded: false,
        logoSprite: undefined, hardcoreLogoSprite: undefined, logoImage: undefined,
        titleMuteSprites: undefined, fontBold12: undefined, fontPlain11: undefined, fontPlain12: undefined,
        loginScreenRunesAnimation: {}, cycle: 0,
        setMousePosition() {},
        computeHoveredServerIndex: () => -1,
        updateExtensionHover() {},
        drawTitle() { titleDraws++; },
        getCanvas: () => titleCanvas,
        getFireAnimation: () => ({
            updateAndGetCanvas() { fireUpdates++; return fireCanvas; },
        }),
    };
    const osrsClient = {
        scenePreviewEnabled: false, editorLaunching: false, gameState: 10, // LOGIN_SCREEN
        inputManager: { mouseX: 0, mouseY: 0 },
        loginState,
        loginRenderer,
    };
    const presentation = Object.create(WebgpuUiPresentation.prototype);
    Object.assign(presentation, { renderer: { osrsClient }, loginCanvas, loginCtx: null, loginSurfaceKey: "" });
    const metrics = {
        layoutW: 808, layoutH: 390,
        renderScaleX: 3, renderScaleY: 3, renderOffsetX: 0, renderOffsetY: 0,
    };
    const draw = () => presentation.drawLoginSurface(metrics, 2424, 1170);

    draw();
    assert.equal(titleDraws, 1);
    assert.equal(fireUpdates, 1);
    const firstDraws = visibleCtx.calls.filter(([name]) => name === "drawImage");
    assert.equal(firstDraws.length, 3, "first frame copies the title once and draws both flames");
    assert.deepEqual(firstDraws[0].slice(1, 6), [titleCanvas, 0, 0, 808, 390]);
    assert.deepEqual(firstDraws[0].slice(6), [0, 0, 2424, 1170]);

    visibleCtx.calls.length = 0;
    draw();
    assert.equal(titleDraws, 1, "an unchanged login state does not rebuild the title");
    assert.equal(fireUpdates, 2, "the flame animation advances every frame");
    assert.equal(visibleCtx.calls.some(([name]) => name === "fillRect"), false,
        "unchanged frames leave the already-painted title canvas in place");
    const dirtyDraws = visibleCtx.calls.filter(([name]) => name === "drawImage");
    assert.equal(dirtyDraws.length, 4, "each brazier restores its background and stamps the new fire frame");
    for (const [, image, sx, sy, sw, sh] of dirtyDraws) {
        assert.ok(image === titleCanvas || image === fireCanvas);
        assert.ok(sw < 808 && sh < 390, "each draw touches only a fire-sized rectangle");
        assert.ok(sx >= 0 && sy >= 0);
    }

    loginState.username = "changed";
    visibleCtx.calls.length = 0;
    draw();
    assert.equal(titleDraws, 2, "state changes redraw the cached title");
    assert.ok(visibleCtx.calls.some(([name, image, ...rest]) =>
        name === "drawImage" && image === titleCanvas && rest[2] === 808 && rest[3] === 390 && rest[6] === 2424 && rest[7] === 1170),
        "state changes copy the whole title surface again");
});
