import assert from "node:assert/strict";

// The real widget renderer and right-click handler over the resizable classic frame (161) from the
// cache, with a trade or shop inventory open as a modal in the side modal pane. A right-click on
// the side panel's edge, beside the inventory's items, lands on the panel background: the world
// menu skips it as UI, so the widget menu must still open (Cancel), not nothing.
const noop = () => {};
const W = 998;
const H = 768;
const canvas: any = {
    width: W, height: H, style: {},
    addEventListener: noop, removeEventListener: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    __textureCache: new Proxy({}, { get: () => noop }),
};
(globalThis as any).window ??= { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1 };
(globalThis as any).document ??= { createElement: () => canvas, addEventListener: noop, removeEventListener: noop };
(globalThis as any).WebSocket ??= { OPEN: 1 };
(globalThis as any).requestAnimationFrame ??= () => 0;

async function main() {
    const { UIInputBridge } = await import("../widgets/gl/ui-input");
    const { renderWidgetTreeGL } = await import("../widgets/gl/widgetsGl/renderWidgetTree");
    const { getWorldClickBlockingWidgetAtPoint } = await import("../game/widgets/interaction/widgetClickProbe");
    const { createCacheVm } = require("../scripts/cache/cs2-sweep");

    const { vm } = createCacheVm();
    const wm = vm.context.widgetManager;
    wm.resize(W, H);
    wm.onLoadListener = (_: number, w: any) => vm.runScriptEvent({ args: w.onLoad, widget: w });
    wm.setRootInterface(161);
    wm.openSubInterface((161 << 16) | 79, 149, 1);

    const client: any = { inputManager: { mouseX: 0, mouseY: 0 }, widgetManager: wm, renderer: { canvas } };
    const bridge = new UIInputBridge(canvas);
    canvas.__inputBridge = bridge;
    const glr: any = new Proxy({ canvas, width: W, height: H, gl: new Proxy({}, { get: () => noop }) },
        { get: (obj, key) => (obj as any)[key] ?? noop });
    const root = wm.getWidgetByUid(161 << 16);
    renderWidgetTreeGL(glr, root, {
        widgetManager: wm, spriteIndex: {} as any, fontLoader: () => undefined,
        hostW: W, hostH: H, skipTooltip: true, visible: new Map(), game: { osrsClient: client } as any,
    });
    canvas.__ui.__widgetRoots = wm.getInputRoots();

    const rightClick = (x: number, y: number): string[] | null => {
        canvas.__ui.menu = undefined;
        (bridge as any).menuHandler(x, y);
        return canvas.__ui.menu ? (canvas.__ui.menu.entries ?? []).map((entry: any) => entry.option) : null;
    };

    // The edge points of the review's repro, and the world beside the panel.
    const edges = [[745, 475], [925, 725], [836, 472]];
    for (const side of [336, 301]) {
        wm.openSubInterface((161 << 16) | 74, side, 0, true);
        for (const [x, y] of edges) {
            assert.ok(getWorldClickBlockingWidgetAtPoint(wm, null, x, y), `side ${side} ${x},${y}: the world pass treats it as UI`);
            assert.deepEqual(rightClick(x, y), ["Cancel"], `side ${side} ${x},${y}: a right-click on the panel edge opens Cancel`);
        }
        assert.equal(rightClick(400, 300), null, `side ${side}: the world beside the panel is left to the world menu`);
        wm.closeSubInterface((161 << 16) | 74);
    }

    console.log("side modal right-click: Cancel on the side panel edge ok");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
