/**
 * Interface pixels cover a whole number of device pixels, so sprites and fonts stay exact at
 * any display scaling. Rounding 150% up to 2 must not leave the gameframe less room than its
 * stock 765x503: the tab row then covered the minimap orbs and fixed mode lost its bottom edge.
 *
 * Run with: yarn test ui-device-pixel-snap
 */
import assert from "assert";

(globalThis as any).self = globalThis;
for (const ext of [".glsl", ".wgsl", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
    require.extensions[ext] = (module) => { module.exports = ""; };
}
const { computeUiRenderMetrics } = require("../render/render/quality");
const { setUiScale } = require("../ui/UiScale");
const { GameState } = require("../game/login");

function metrics(root: number, cssW: number, cssH: number, dpr: number, loggedIn = true) {
    const host = {
        osrsClient: {
            gameState: loggedIn ? GameState.LOGGED_IN : GameState.LOGIN_SCREEN,
            isOnLoginScreen: () => !loggedIn,
            widgetManager: { rootInterface: root },
            clientPlugins: { resizableScale: (value: number) => value, fixedStretch: () => null },
        },
        getUiSurfaceCssSize: () => ({ cssW, cssH }),
    };
    return computeUiRenderMetrics(host, Math.round(cssW * dpr), Math.round(cssH * dpr));
}

setUiScale(null);
try {
    // A 1080p laptop at 150% with the browser's own bars: 1280x620 CSS pixels.
    for (const root of [161, 164, 548]) {
        const laptop = metrics(root, 1280, 620, 1.5);
        assert.equal(laptop.renderScaleX, 1, `root ${root}: 150% rounds down when 2 would not fit`);
        assert.ok(laptop.layoutH >= 503, `root ${root}: the gameframe keeps its height`);
    }
    assert.equal(metrics(161, 1280, 620, 1.5, false).renderScaleX, 1, "the login screen follows");

    // Either side of the boundary: 2 is kept exactly while 765x503 still fits.
    assert.equal(metrics(161, 1020, 671, 1.5).renderScaleX, 2, "1530x1007 device pixels fit at 2");
    assert.equal(metrics(161, 1020, 670, 1.5).renderScaleX, 1, "1530x1005 device pixels do not");
    assert.equal(metrics(161, 1019, 700, 1.5).renderScaleX, 1, "1529 device pixels are too narrow");

    // With room to spare the rounding is unchanged, in both directions.
    assert.equal(metrics(161, 1920, 1000, 1.5).renderScaleX, 2);
    assert.equal(metrics(161, 1920, 1000, 1.25).renderScaleX, 1);
    assert.equal(metrics(161, 1920, 1000, 2.5).renderScaleX, 3);
    assert.equal(metrics(161, 800, 500, 2.5).renderScaleX, 2, "2.5 falls back to 2, not 1");

    // A whole ratio is the display's own size: a window too small for the gameframe is not shrunk.
    assert.equal(metrics(161, 700, 400, 2).renderScaleX, 2);
    assert.equal(metrics(161, 700, 400, 1).renderScaleX, 1);
} finally {
    setUiScale(null);
}

console.log("ui device pixel snap: ok");
