import { strict as assert } from "node:assert";

import { mobileCombatTimerStyle } from "../game/widgets/MobileHudLayout";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { OverlayRenderer } from "@runelite/client/ui/overlay/OverlayRenderer";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "../game/plugins/ClientPluginManager";

// A window that only records the drag listeners, so the test can play the mouse.
const windowListeners = new Map<string, (event: any) => void>();
(globalThis as any).window = {
    addEventListener: (type: string, listener: (event: any) => void) => windowListeners.set(type, listener),
    removeEventListener: (type: string) => windowListeners.delete(type),
};

// Resizable layout (161) on a 1000x600 canvas at 1 device pixel per layout unit.
let canvas = { w: 1000, h: 600 };
const widget = (x: number, y: number, w: number, h: number) => ({
    _absX: x, _absY: y, _absWidth: w, _absHeight: h, width: w, height: h,
});
const widgets = new Map<number, any>();
const layoutFor = () => {
    widgets.set((161 << 16) | 91, widget(0, 0, canvas.w, canvas.h)); // viewport
    widgets.set((161 << 16) | 15, widget(0, 0, canvas.w, canvas.h)); // HUD container
    widgets.set((161 << 16) | 96, widget(0, canvas.h - 165, 519, 165)); // chat container
};
layoutFor();

let filter: ((type: string, event: any) => boolean) | undefined;
const element = {
    get width() { return canvas.w; },
    get height() { return canvas.h; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.w, height: canvas.h }),
};
const client: any = {
    widgetManager: {
        rootInterface: 161,
        getWidgetByUid: (uid: number) => widgets.get(uid),
        isEffectivelyHidden: () => false,
    },
    inputManager: {
        element,
        addInputFilter(f: (type: string, event: any) => boolean) {
            filter = f;
            return () => (filter = undefined);
        },
    },
};

const config = new ConfigManager(undefined);
const renderer = new OverlayRenderer(client, config);
renderer.start();

const panel: WidgetOverlay = {
    signature: () => "",
    draw: () => [],
    movable: { name: "TestPanelOverlay", position: OverlayPosition.TOP_LEFT },
};
const PANEL_W = 129;
const PANEL_H = 38;

const drawn: { x: number; y: number; w: number; h: number }[] = [];
const context = {
    renderer: { drawRect: (x: number, y: number, w: number, h: number) => drawn.push({ x, y, w, h }) },
    fontLoader: () => undefined,
    sprite: () => undefined,
    place: () => undefined,
} as unknown as WidgetOverlayDrawContext;

/** One UI pass: the panel places itself, then the renderer draws last. */
function pass() {
    const at = renderer.placeOverlay(panel, PANEL_W, PANEL_H, canvas);
    drawn.length = 0;
    renderer.widgetOverlay.draw(context);
    return at;
}
const mouse = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
    clientX: x, clientY: y, altKey: true, button: 0, ...extra,
});
const key = (type: string) => filter!(type, { key: "Alt" });
const saved = (suffix: string) => config.getConfiguration("runelite", `TestPanelOverlay${suffix}`);

// Option and the first press can arrive before the overlay pass that outlines a new native row.
const statRowUid = (708 << 16) | 3;
const statIconsUid = (708 << 16) | 6;
widgets.set(statRowUid, widget(2, 400, 46, 35));
widgets.set(statIconsUid, { uid: statIconsUid, parentUid: statRowUid, children: [{}] });
client.widgetManager.getInterfaceParentContainerUid = () => (161 << 16) | 5;
assert.equal(filter!("mousePressed", mouse(24, 410)), true, "the visible stat icon accepts the first Option-click");
windowListeners.get("mouseup")!(mouse(24, 410));
widgets.delete(statRowUid);
widgets.delete(statIconsUid);
key("keyReleased");

// Default: RuneLite's TOP_LEFT, 5 in and below the mouse-over text.
assert.deepEqual(pass(), { x: 5, y: 20, scaleX: 1, scaleY: 1 });
assert.equal(drawn.length, 0, "no outlines without Alt");

// Without Alt the game gets the click.
assert.equal(filter!("mousePressed", mouse(50, 30, { altKey: false })), false);

// Alt outlines the overlay; a drag moves it and is kept from the game.
key("keyPressed");
assert.match(renderer.widgetOverlay.signature(), /^1,/);
pass();
assert.equal(drawn.length, 4, "an outline around the panel");
assert.equal(filter!("mousePressed", mouse(50, 30)), true, "the press starts a drag");
assert.equal(filter!("mouseMoved", mouse(60, 40)), true, "canvas moves are kept from the game");
windowListeners.get("mousemove")!(mouse(450, 330));
assert.deepEqual(pass(), { x: 405, y: 320, scaleX: 1, scaleY: 1 }, "follows the mouse at the grab offset");
windowListeners.get("mouseup")!(mouse(850, 230));
assert.ok(!windowListeners.has("mousemove") && !windowListeners.has("mouseup"), "drag listeners removed");
assert.equal(saved("_preferredLocation"), "-195:220", "saved from its nearest side");
assert.equal(saved("_originX"), "RIGHT");
assert.equal(saved("_originY"), "TOP");
assert.deepEqual(pass(), { x: 805, y: 220, scaleX: 1, scaleY: 1 });

// It keeps its distance from the right edge when the canvas grows.
canvas = { w: 1200, h: 600 };
layoutFor();
assert.deepEqual(pass(), { x: 1005, y: 220, scaleX: 1, scaleY: 1 });

// Dropped on a snap corner it locks there: TOP_RIGHT is 5 in from the HUD's right edge.
assert.equal(filter!("mousePressed", mouse(1010, 225)), true);
windowListeners.get("mouseup")!(mouse(1180, 20));
assert.equal(saved("_preferredPosition"), "TOP_RIGHT");
assert.equal(saved("_preferredLocation"), undefined, "a snapped overlay has no location");
assert.deepEqual(pass(), { x: 1200 - 5 - PANEL_W, y: 5, scaleX: 1, scaleY: 1 });

// Letting go of Alt hides the outlines; Alt + right-click resets it.
key("keyReleased");
pass();
assert.equal(drawn.length, 0);
key("keyPressed");
pass();
assert.equal(filter!("mousePressed", mouse(1100, 10, { button: 2 })), true);
assert.equal(saved("_preferredPosition"), undefined);
assert.deepEqual(pass(), { x: 5, y: 20, scaleX: 1, scaleY: 1 }, "back at TOP_LEFT");

// Positions come back from config in a new session.
config.setConfiguration("runelite", "TestPanelOverlay_preferredPosition", "BOTTOM_LEFT");
const next = new OverlayRenderer(client, config);
const at = next.placeOverlay(panel, PANEL_W, PANEL_H, canvas)!;
assert.deepEqual([at.x, at.y], [5, 600 - 165 - 5 - PANEL_H], "above the chatbox, 5 in");
config.unsetConfiguration("runelite", "TestPanelOverlay_preferredPosition");

// Fixed mode (548) on a widescreen canvas: the 765x503 gameframe sits between black pillarboxes.
// Overlays stay inside it, as on RuneLite, where it is the whole canvas, and keep their place
// in it when the window (and so the pillarboxes) changes size.
const fixedLayout = (fx: number, fy: number) => {
    widgets.set((548 << 16) | 26, widget(fx + 4, fy + 4, 512, 334)); // viewport
    widgets.set((548 << 16) | 33, widget(fx + 4, fy + 4, 512, 334)); // HUD container
    widgets.set((548 << 16) | 11, widget(fx, fy + 338, 519, 165)); // chat container
};
{
    canvas = { w: 1600, h: 600 };
    let fx = 417;
    const fy = 48;
    fixedLayout(fx, fy);
    client.widgetManager.rootInterface = 548;
    assert.deepEqual(pass(), { x: fx + 4 + 5, y: fy + 4 + 20, scaleX: 1, scaleY: 1 }, "TOP_LEFT of the game view");

    // Dragged into the top-left pillarbox, it stops at the gameframe's corner.
    assert.equal(filter!("mousePressed", mouse(fx + 20, fy + 30)), true);
    windowListeners.get("mousemove")!(mouse(10, 5));
    assert.deepEqual(pass(), { x: fx, y: fy, scaleX: 1, scaleY: 1 }, "not in the pillarbox");
    windowListeners.get("mouseup")!(mouse(10, 5));
    assert.equal(saved("_preferredLocation"), "0:0", "saved from the gameframe's corner, not the canvas's");
    assert.deepEqual([saved("_originX"), saved("_originY")], ["LEFT", "TOP"]);

    // Into the bottom-right pillarbox: the gameframe's bottom-right corner.
    assert.equal(filter!("mousePressed", mouse(fx + 1, fy + 1)), true);
    windowListeners.get("mousemove")!(mouse(1590, 590));
    windowListeners.get("mouseup")!(mouse(1590, 590));
    assert.deepEqual(pass(), { x: fx + 765 - PANEL_W, y: fy + 503 - PANEL_H, scaleX: 1, scaleY: 1 });
    assert.equal(saved("_preferredLocation"), `${-PANEL_W}:${-PANEL_H}`);
    assert.deepEqual([saved("_originX"), saved("_originY")], ["RIGHT", "BOTTOM"]);

    // A wider window re-centres the gameframe; the overlay moves with it.
    canvas = { w: 1800, h: 600 };
    fx = 517;
    fixedLayout(fx, fy);
    assert.deepEqual(pass(), { x: fx + 765 - PANEL_W, y: fy + 503 - PANEL_H, scaleX: 1, scaleY: 1 });

    // A location saved on the canvas outside the gameframe is drawn at its edge.
    const fresh = new OverlayRenderer(client, config);
    config.setConfiguration("runelite", "TestPanelOverlay_preferredLocation", "-2000:-2000");
    const clamped = fresh.placeOverlay(panel, PANEL_W, PANEL_H, canvas)!;
    assert.deepEqual([clamped.x, clamped.y], [fx, fy]);

    client.widgetManager.rootInterface = 161;
}

// Fixed mode letterboxed vertically (a tall stretched window): black bars above and below the
// gameframe. TOP_CENTER and TOP_RIGHT hang from the gameframe's top (`area.y`, RuneLite's
// OverlayOriginY.TOP), not the canvas's, so neither the overlays nor the Alt-drag drop targets
// end up in the top bar. Ordinary (not letterboxed) 765x503 Fixed mode puts them at y = 5, as
// on RuneLite, not 4 lower at the game view's top.
for (const [canvasH, fy] of [[900, 198], [503, 0]]) {
    canvas = { w: 765, h: canvasH };
    const fx = 0;
    fixedLayout(fx, fy);
    client.widgetManager.rootInterface = 548;
    const area = { x: fx, y: fy, w: 765, h: 503 };
    const hud = { x: fx + 4, y: fy + 4, w: 512, h: 334 };
    key("keyPressed");
    // Alt + right-click resets the panel to TOP_LEFT of the game view.
    const before = pass()!;
    assert.equal(filter!("mousePressed", mouse(before.x + 1, before.y + 1, { button: 2 })), true);
    assert.deepEqual(pass(), { x: hud.x + 5, y: hud.y + 20, scaleX: 1, scaleY: 1 });

    /** Drags the panel from where it is and returns the drop targets drawn meanwhile. */
    const dragFrom = (x: number, y: number) => {
        assert.equal(filter!("mousePressed", mouse(x + 1, y + 1)), true);
        pass();
        return drawn.slice(0, 8);
    };
    const inside = (r: { x: number; y: number; w: number; h: number }, a: typeof area) =>
        r.x >= a.x && r.y >= a.y && r.x + r.w <= a.x + a.w && r.y + r.h <= a.y + a.h;

    // While dragging, every drop target is inside the gameframe and the top ones hang from the
    // gameframe's top edge (`area.y`, RuneLite's OverlayOriginY.TOP).
    let corners = dragFrom(hud.x + 5, hud.y + 20);
    for (const r of corners) assert.ok(inside(r, area), `drop target ${JSON.stringify(r)} inside the gameframe`);
    let [, topCenter, topRight] = corners;
    for (const r of [topCenter, topRight]) {
        assert.equal(r.y, area.y + 5, "top drop targets start 5 below the gameframe's top");
        assert.ok(inside(r, area), "and are inside the gameframe");
    }

    // Dropped on TOP_CENTER, just below the gameframe's top edge: it snaps there.
    windowListeners.get("mouseup")!(mouse(topCenter.x + topCenter.w / 2, hud.y + 10));
    assert.equal(saved("_preferredPosition"), "TOP_CENTER");
    const centred = pass()!;
    assert.deepEqual([centred.x, centred.y], [Math.round(hud.x + hud.w / 2 - PANEL_W / 2), area.y + 5], "TOP_CENTER, 5 below the gameframe's top");

    // And on TOP_RIGHT.
    corners = dragFrom(centred.x, centred.y);
    [, topCenter, topRight] = corners;
    windowListeners.get("mouseup")!(mouse(topRight.x + topRight.w - 2, hud.y + 10));
    assert.equal(saved("_preferredPosition"), "TOP_RIGHT");
    const right = pass()!;
    assert.deepEqual(right, { x: hud.x + hud.w - 5 - PANEL_W, y: area.y + 5, scaleX: 1, scaleY: 1 }, "TOP_RIGHT, 5 below the gameframe's top");

    assert.equal(filter!("mousePressed", mouse(right.x + 1, right.y + 1, { button: 2 })), true);
    client.widgetManager.rootInterface = 161;
}

// Remote ConfigChanged (e.g. account config sync / account switch) invalidates cached overlay positions and bumps revision.
{
    canvas = { w: 1200, h: 600 };
    layoutFor();
    client.widgetManager.rootInterface = 161;
    key("keyReleased");
    assert.deepEqual(pass(), { x: 5, y: 20, scaleX: 1, scaleY: 1 }, "cached at default TOP_LEFT");
    const sigBefore = renderer.widgetOverlay.signature();

    // Apply remote snapshot moving TestPanelOverlay to TOP_RIGHT
    config.applyRemoteSnapshot({
        "rl.config.runelite.TestPanelOverlay_preferredPosition": "TOP_RIGHT",
    });
    const sigAfterSet = renderer.widgetOverlay.signature();
    assert.notEqual(sigAfterSet, sigBefore, "remote overlay position update bumps revision in signature");
    assert.deepEqual(pass(), { x: 1200 - 5 - PANEL_W, y: 5, scaleX: 1, scaleY: 1 }, "uses updated remote position immediately");

    // Apply remote snapshot clearing TestPanelOverlay position (account switch to empty account)
    config.applyRemoteSnapshot({}, ["rl.config.runelite.TestPanelOverlay_preferredPosition"]);
    const sigAfterClear = renderer.widgetOverlay.signature();
    assert.notEqual(sigAfterClear, sigAfterSet, "remote overlay position removal bumps revision in signature");
    assert.deepEqual(pass(), { x: 5, y: 20, scaleX: 1, scaleY: 1 }, "reverts to default position immediately");
}

renderer.stop();

// Overlays below the minimap use the combat-status anchor, independent of DPR.
const overlayBelowMinimap: WidgetOverlay = { signature: () => "", draw: () => [],
    movable: { name: "TestBelowMinimapOverlay", position: OverlayPosition.BELOW_MINIMAP } };
const timers = { visibleInfoboxCount: (before: number) => Math.min(before, 2), config: { position: () => undefined, scale: () => 100 } };
let enabled = true;
client.runeLite = { pluginManager: { getPluginByKey: () => enabled ? timers : undefined } };
for (const [width, height, dpr] of [[848, 720, 1], [640, 385, 2], [1200, 800, 1]]) {
    canvas = { w: width * dpr, h: height * dpr };
    layoutFor();
    client.renderer = { canvas: { width: canvas.w, height: canvas.h, clientWidth: width, clientHeight: height } };
    client.widgetManager.minimapWidget = widget((width - 185) * dpr, 5 * dpr, 170 * dpr, 160 * dpr);
    client.widgetManager.minimapWidget.width = 170;
    const placed = new OverlayRenderer(client, config).placeOverlay(overlayBelowMinimap, 28, 28, canvas)!;
    assert.equal(placed.y, (173 + 58) * dpr, "Overlays always sit below the Wilderness and timer row");
    assert.equal(placed.x + 28 * placed.scaleX, (width - 15) * dpr, "Overlays align with the full combat-status row");
}
// Mobile overlays always start below the full native Wilderness panel, regardless of active timers.
for (const [width, dpr] of [[844, 1], [375, 2], [708, 2]]) {
    canvas = { w: width * dpr, h: 812 * dpr };
    client.renderer.canvas = { width: canvas.w, height: canvas.h, clientWidth: width, clientHeight: 812 };
    Object.assign(client.widgetManager, { rootInterface: 601, canvasWidth: width, canvasHeight: 812 });
    widgets.set((601 << 16) | 1, widget(0, 0, canvas.w, canvas.h));
    const mobile = new OverlayRenderer(client, config);
    const at = mobile.placeOverlay(overlayBelowMinimap, 28, 28, canvas)!;
    assert.equal(at.x, 8 * dpr, "Overlays align with the Wilderness indicator on their own row");
    assert.equal(at.y, (173 + 54 + 4 * 1.25) * dpr);
    assert.equal(at.scaleX, dpr * 1.25, "Overlays follow the same growth as mobile CSS timers");
    mobile.widgetOverlay.draw(context);
    const wrap = mobile.placeOverlay(overlayBelowMinimap, width / 1.25 - 16, 88, canvas)!;
    assert.equal(wrap.x, 8 * dpr);
    assert.equal(wrap.y, (173 + 54 + 4 * 1.25) * dpr, "wrapped overlays clear the Wilderness level and range");
    mobile.widgetOverlay.draw(context);
    enabled = false;
    const disabled = mobile.placeOverlay(overlayBelowMinimap, 28, 28, canvas)!;
    assert.equal(disabled.x, at.x, "disabling timers keeps overlays on their own row");
    enabled = true;
    assert.equal(disabled.y, at.y);
    assert.ok(at.y >= (Number(mobileCombatTimerStyle(client, 0)!.top) + 28 * 1.25) * dpr,
        "even a single overlay clears the timers above");
}
console.log("overlay renderer test passed");
