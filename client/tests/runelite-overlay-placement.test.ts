import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Point } from "@runelite/api/Point";
import type { Graphics2D } from "@runelite/awt/Graphics2D";
import type { Dimension } from "@runelite/awt/Shapes";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { LineComponent } from "@runelite/client/ui/overlay/components/LineComponent";
import { InfoBox } from "@runelite/client/ui/overlay/infobox/InfoBox";
import { InfoBoxManager } from "@runelite/client/ui/overlay/infobox/InfoBoxManager";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayLayer } from "@runelite/client/ui/overlay/OverlayLayer";
import { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import { OverlayPanel } from "@runelite/client/ui/overlay/OverlayPanel";
import { OverlayPlaces } from "@runelite/client/ui/overlay/OverlayPlaces";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { OverlayRenderer } from "@runelite/client/ui/overlay/OverlayRenderer";
import { TooltipManager } from "@runelite/client/ui/overlay/tooltip/TooltipManager";

// Where an overlay goes: RuneLite's preferred location, position and size, and what the player may do.

const { DYNAMIC, TOP_LEFT, TOP_RIGHT, BOTTOM_LEFT } = OverlayPosition;
const windowListeners = new Map<string, (event: any) => void>();
(globalThis as any).window = {
    addEventListener: (type: string, listener: (event: any) => void) => windowListeners.set(type, listener),
    removeEventListener: (type: string) => windowListeners.delete(type),
};
const canvas = { w: 1000, h: 600 };
let scale = 1;
const widget = (x: number, y: number, w: number, h: number) => ({ _absX: x, _absY: y, _absWidth: w, _absHeight: h, width: w / scale, height: h / scale });
let hud = true;
const widgets = (uid: number) => {
    if (!hud) return undefined;
    // The fixed layout, with bars of 200 and 50 pixels around it.
    if (uid === ((548 << 16) | 26)) return widget(204, 54, 512, 334);
    if (uid === ((161 << 16) | 91) || uid === ((161 << 16) | 15)) return widget(0, 0, canvas.w, 600);
    return uid === ((161 << 16) | 96) ? widget(0, 435, 519, 165) : undefined;
};
let filter: (type: string, event: any) => boolean;
const style = { cursor: "help" };
const client: any = {
    widgetManager: { rootInterface: 161, getWidgetByUid: widgets, isEffectivelyHidden: () => false },
    inputManager: {
        element: { width: 1000, height: 600, style, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }) },
        addInputFilter: (added: typeof filter) => ((filter = added), noop),
    },
};
const noop = () => undefined;

let config: ConfigManager, places: OverlayPlaces, renderer: OverlayRenderer, overlays: OverlayManager;
const rects: { x: number; y: number; w: number; h: number; color: number[] }[] = [];
const context: any = {
    renderer: { width: 1000, height: 600, drawRect: (x: number, y: number, w: number, h: number, color: number[]) => rects.push({ x, y, w, h, color }) },
    fontLoader: noop, sprite: noop, overlayTextScale: () => ({ x: 1, y: 1 }),
    place: (overlay: Overlay, w: number, h: number) => renderer.placeOverlay(overlay, w, h, canvas),
};
beforeEach(() => {
    [hud, scale] = [true, 1];
    config = new ConfigManager(undefined);
    places = new OverlayPlaces(config);
    renderer = new OverlayRenderer(client, config);
    renderer.start();
    overlays = new OverlayManager(() => true, undefined, noop, places);
});

class Box extends Overlay {
    size: Dimension | null = { width: 100, height: 40 };
    revalidated = 0;
    onRender = noop as () => void;
    constructor(name = "box", position: OverlayPosition = TOP_LEFT) {
        super(name, position);
    }
    allow(what: { move?: boolean; snap?: boolean; merge?: boolean }): this {
        if (what.move !== undefined) this.setMovable(what.move);
        if (what.snap !== undefined) this.setSnappable(what.snap);
        if (what.merge !== undefined) this.setDragTargetable(what.merge);
        return this;
    }
    override revalidate(): void {
        this.revalidated++;
    }
    render(graphics: Graphics2D): Dimension | null {
        this.onRender();
        const size = this.size && (this.getPreferredSize() ?? this.size);
        if (size) graphics.fillRect(0, 0, size.width, size.height);
        return size;
    }
}
/** One frame; the place of each overlay. */
function frame(): number[][] {
    for (const overlay of overlays.widgetOverlays()) overlay.signature();
    renderer.widgetOverlay.signature();
    rects.length = 0;
    const drawn = overlays.widgetOverlays().map((overlay) => overlay.draw(context));
    rects.length = 0;
    renderer.widgetOverlay.draw(context);
    return drawn.map(([rect]) => (rect ? [rect.x, rect.y, rect.w, rect.h].map(Math.round) : []));
}
const saved = (suffix: string, name = "box") => config.getConfiguration("runelite", name + suffix);
const save = (suffix: string, value: string, name = "box") => config.setConfiguration("runelite", name + suffix, value);
const mouse = (x: number, y: number, more: object = {}) => ({ clientX: x, clientY: y, altKey: true, button: 0, ...more });
const press = (x: number, y: number, more: object = {}) => filter("mousePressed", mouse(x, y, more));
const moveTo = (x: number, y: number) => windowListeners.get("mousemove")!(mouse(x, y));
const drop = (x: number, y: number) => windowListeners.get("mouseup")!(mouse(x, y));
const drag = (from: [number, number], to: [number, number]) => {
    filter("keyPressed", { key: "Alt" });
    frame();
    assert.equal(press(...from), true);
    moveTo(...to);
    frame();
    drop(...to);
};
const colors = () => [...new Set(rects.map(({ color }) => color.slice(0, 3).join()))];

test("a plugin sets a location in canvas pixels, and a corner", () => {
    const box = new Box();
    overlays.add(box);
    assert.deepEqual(frame(), [[5, 20, 100, 40]]);
    assert.deepEqual([box.getPreferredLocation(), box.getPreferredPosition(), box.getPreferredSize()], [null, null, null]);
    const before = box.signature();
    box.setPreferredLocation(new Point(300, 200));
    assert.notEqual(box.signature(), before, "it is drawn again");
    assert.deepEqual(frame(), [[300, 200, 100, 40]]);
    assert.ok(box.getPreferredLocation()!.equals(new Point(300, 200)));
    box.setPreferredPosition(TOP_RIGHT);
    assert.deepEqual(frame(), [[300, 200, 100, 40]], "a location goes before a corner");
    box.setPreferredLocation(null);
    assert.deepEqual(frame(), [[895, 5, 100, 40]]);
    assert.equal(box.getPreferredPosition(), TOP_RIGHT);
    box.setPreferredPosition(null);
    assert.deepEqual(frame(), [[5, 20, 100, 40]]);
    box.setPreferredLocation({ x: 5000, y: -10 });
    assert.deepEqual(frame(), [[900, 0, 100, 40]], "kept on the screen");
    assert.equal(saved("_preferredLocation"), undefined, "nothing is saved by itself");

    scale = 2;
    box.setPreferredLocation({ x: 300, y: 200 });
    assert.deepEqual(frame(), [[300, 200, 200, 80]], "canvas pixels at any interface scale");
});

test("saveOverlay, resetOverlay and another profile", () => {
    const box = new Box();
    overlays.add(box);
    box.setPreferredLocation({ x: 30, y: 200 });
    box.setPreferredSize({ width: 70, height: 50 });
    overlays.saveOverlay(box);
    assert.deepEqual([saved("_preferredLocation"), saved("_originX"), saved("_preferredSize")], ["30:200", undefined, "70x50"]);
    const again = new Box();
    overlays.remove(box);
    overlays.add(again);
    assert.deepEqual(frame(), [[30, 200, 70, 50]]);
    assert.equal(again.revalidated, 0);
    overlays.resetOverlay(again);
    assert.deepEqual(frame(), [[5, 20, 100, 40]]);
    assert.deepEqual([saved("_preferredLocation"), saved("_preferredSize"), again.revalidated], [undefined, undefined, 1]);

    save("_preferredPosition", "TOP_RIGHT");
    assert.deepEqual(frame(), [[5, 20, 100, 40]]);
    overlays.reloadPlaces();
    assert.deepEqual([frame(), again.revalidated], [[[895, 5, 100, 40]], 2]);
});

test("adding an overlay reads what was saved, as far as it may be moved", () => {
    save("_preferredLocation", "30:200");
    save("_preferredPosition", "TOP_RIGHT");
    save("_preferredSize", "70x50");
    const box = new Box().allow({ move: false, snap: false });
    box.setPreferredLocation({ x: 1, y: 1 });
    overlays.add(box);
    assert.deepEqual(frame(), [[5, 20, 70, 50]], "also instead of what the plugin set before");
    assert.deepEqual([saved("_preferredLocation"), saved("_preferredPosition"), saved("_preferredSize")], [undefined, undefined, "70x50"]);
    save("_preferredSize", "widexhigh", "other");
    save("_preferredPosition", "NOWHERE", "other");
    const other = new Box("other");
    other.setPreferredSize({ width: 60, height: 30 });
    overlays.add(other);
    assert.deepEqual(other.getPreferredSize(), { width: 60, height: 30 }, "a plugin's own size stays");
    assert.equal(other.getPreferredPosition(), null);
});

test("overlays in one corner stand by priority, also those put there", () => {
    const first = new Box("first", BOTTOM_LEFT), second = new Box("second");
    first.setPriority(Overlay.PRIORITY_LOW);
    overlays.add(first);
    overlays.add(second);
    first.setPreferredPosition(TOP_LEFT);
    overlays.saveOverlay(first);
    assert.deepEqual(overlays.widgetOverlays(), [second, first]);
    first.setPriority(Overlay.PRIORITY_HIGH);
    assert.deepEqual(overlays.widgetOverlays(), [second, first]);
    overlays.saveOverlay(first);
    assert.deepEqual(overlays.widgetOverlays(), [first, second], "a new priority counts once it is saved");
    overlays.remove(first);
    overlays.add(first);
    assert.deepEqual(overlays.widgetOverlays(), [first, second], "whichever was added first");

    overlays.resetOverlay(first);
    assert.deepEqual(overlays.widgetOverlays(), [second, first]);
    const [, [x, y]] = frame();
    drag([x + 50, y + 10], [10, 30]);
    assert.deepEqual([first.getPreferredPosition(), overlays.widgetOverlays()], [TOP_LEFT, [first, second]], "also when the player moves it");
});

test("a DYNAMIC overlay with a size can be placed as well", () => {
    const box = new Box("box", DYNAMIC).allow({ move: true, snap: true });
    overlays.add(box);
    assert.equal(box.movable, undefined, "not before it has a size");
    frame();
    assert.ok(box.movable && box.coverage());
    assert.ok(box.drawBelowWidgets);
    box.onRender = () => box.setPreferredLocation({ x: 300, y: 200 });
    const below = box.signature();
    assert.equal(box.drawBelowWidgets, false, "over the interfaces then");
    assert.notEqual(box.signature(), below, "which the next frame must see");
    assert.equal(box.coverage(), undefined);
    const [[x, y]] = frame();
    assert.deepEqual([Math.abs(x - 300) <= 1, Math.abs(y - 200) <= 1, { ...box.getBounds() }], [true, true, { x: 300, y: 200, width: 100, height: 40 }]);
    box.onRender = noop;
    rects.length = 0;
    box.draw(context);
    assert.deepEqual(rects.map((rect) => [rect.x, rect.y]), [[300, 200]], "it is drawn there");
    scale = 2;
    frame();
    assert.equal(box.getBounds().width, 100, "in canvas pixels");
    box.setPreferredLocation({ x: 5000, y: 200 });
    frame();
    assert.equal(box.getBounds().x, 900, "and kept on the screen with that size");
    hud = false;
    assert.deepEqual(frame(), [[]]);
    box.setPreferredLocation(null);
    assert.notDeepEqual(frame(), [[]], "one that wasn't moved needs no interfaces");

    const seen: number[] = [];
    box.setPreferredSize({ width: 80, height: 70 });
    box.onRender = () => seen.push(box.getBounds().width, box.getBounds().height);
    frame();
    assert.deepEqual(seen.slice(0, 2), [80, 70], "its bounds are the wanted size as it renders");

    [hud, scale] = [true, 1];
    box.onRender = noop;
    box.setPreferredSize(null);
    drag([50, 20], [450, 320]);
    assert.deepEqual([frame()[0].slice(0, 2).map((at) => Math.round(at / 10)), saved("_originX")], [[40, 30], "CENTER"]);
    overlays.resetOverlay(box);
    client.widgetManager.rootInterface = 548;
    frame();
    client.widgetManager.rootInterface = 161;
    assert.deepEqual([box.getBounds().x, box.getBounds().y], [0, 0], "not pushed into the fixed layout's frame");
    box.size = null;
    frame();
    assert.equal(box.movable, undefined);
});

test("the player can't move a DYNAMIC overlay that doesn't ask for it", () => {
    const may = (box: Box) => [box.isMovable(), box.isSnappable()];
    const box = new Box("box", DYNAMIC);
    assert.deepEqual(may(box), [false, false]);
    overlays.add(box);
    frame();
    filter("keyPressed", { key: "Alt" });
    frame();
    assert.equal(press(50, 20), false, "the game gets the click");
    assert.equal(windowListeners.has("mousemove"), false);
    filter("keyReleased", { key: "Alt" });

    box.setPosition(TOP_LEFT);
    assert.deepEqual(may(box), [true, true]);
    box.setPosition(DYNAMIC);
    assert.deepEqual(may(box), [false, false], "the position decides again");
    assert.deepEqual(may(box.allow({ move: true })), [true, false]);
});

test("a DYNAMIC overlay that is put back is redrawn whole, and one that changes leaves no old screen behind", () => {
    const box = new Box("box", DYNAMIC), panel = new Box("panel", TOP_RIGHT);
    overlays.add(box);
    overlays.add(panel);
    box.setPreferredPosition(BOTTOM_LEFT);
    frame();
    assert.notEqual(box.getBounds().y, 0);
    overlays.resetOverlay(box);
    box.signature();
    assert.equal(box.coverage(), undefined, "where it goes isn't where it was");
    frame();
    assert.ok(box.coverage());
    // A partial redraw: only this one is drawn.
    for (const width of [110, 120]) {
        box.size = { width, height: 40 };
        box.signature();
        renderer.widgetOverlay.signature();
        box.draw(context);
    }
    canvas.w = 1400;
    try {
        assert.deepEqual(frame()[1], [1295, 5, 100, 40], "the panel goes along with the canvas");
    } finally {
        canvas.w = 1000;
    }
});

test("what the player may not do", () => {
    const fixed = new Box("fixed").allow({ move: false });
    overlays.add(fixed);
    filter("keyPressed", { key: "Alt" });
    frame();
    assert.equal(rects.length, 0, "no frame around it");
    assert.equal(press(50, 30), false, "the game has the click");
    assert.equal(press(50, 30, { button: 2 }), false);
    overlays.remove(fixed);

    const box = new Box().allow({ snap: false });
    overlays.add(box);
    drag([50, 30], [990, 10]);
    assert.deepEqual([saved("_preferredPosition"), saved("_preferredLocation")], [undefined, "-100:0"], "stays beside the corner");
    box.setResettable(false);
    frame();
    assert.equal(press(950, 10, { button: 2 }), true);
    assert.equal(saved("_preferredLocation"), "-100:0");
    box.setResettable(true);
    assert.equal(press(950, 10, { button: 2 }), true);
    assert.deepEqual([saved("_preferredLocation"), box.getPreferredLocation(), box.revalidated], [undefined, null, 1]);
});

test("the player's drag counts as the preferred place", () => {
    const box = new Box();
    overlays.add(box);
    drag([50, 30], [450, 330]);
    assert.deepEqual([{ ...box.getPreferredLocation()! }, frame()[0]], [{ x: -95, y: -280 }, [405, 320, 100, 40]]);
    drag([450, 330], [990, 10]);
    assert.deepEqual([box.getPreferredLocation(), box.getPreferredPosition(), box.revalidated], [null, TOP_RIGHT, 1]);
    assert.equal(saved("_preferredPosition"), TOP_RIGHT);
    drag([950, 10], [10, 30]);
    assert.deepEqual([box.getPreferredPosition(), saved("_preferredPosition")], [null, undefined], "its own corner");
});

test("the player drags the edges of a resizable overlay", () => {
    const box = new Box();
    overlays.add(box);
    filter("keyPressed", { key: "Alt" });
    frame();
    filter("mouseMoved", mouse(104, 30));
    assert.equal(style.cursor, "help");
    box.setResizable(true);
    filter("mouseMoved", mouse(104, 30));
    assert.equal(style.cursor, "e-resize");
    filter("mouseMoved", mouse(50, 30));
    assert.equal(style.cursor, "help");
    for (const [x, y, cursor] of [[6, 21, "nw"], [50, 21, "n"], [103, 58, "se"], [6, 58, "sw"]] as const) {
        filter("mouseMoved", mouse(x, y));
        assert.equal(style.cursor, `${cursor}-resize`);
    }
    assert.equal(press(103, 58), true);
    drop(103, 58);
    assert.deepEqual([frame()[0], saved("_preferredSize"), box.getPreferredSize()], [[5, 20, 100, 40], undefined, null], "a click changes nothing");
    assert.equal(press(103, 58), true);
    moveTo(203, 118);
    assert.deepEqual(frame(), [[5, 20, 200, 100]]);
    assert.deepEqual(colors(), ["1,0,1"]);
    moveTo(10, 88);
    assert.deepEqual(frame(), [[5, 20, 32, 70]], "not smaller than its minimum");
    assert.equal(saved("_preferredSize"), undefined);
    drop(123, 88);
    assert.deepEqual([saved("_preferredSize"), saved("_preferredLocation"), box.getPreferredSize()], ["120x70", undefined, { width: 120, height: 70 }]);

    // From the left and top, in a place of its own: the other edges stay.
    scale = 2;
    box.setPreferredLocation({ x: 300, y: 200 });
    box.setMinimumSize(50);
    assert.deepEqual(frame(), [[300, 200, 240, 140]]);
    press(302, 202);
    moveTo(202, 182);
    assert.deepEqual(frame(), [[200, 180, 340, 160]]);
    moveTo(530, 330);
    assert.deepEqual(frame(), [[440, 240, 100, 100]]);
    filter("keyReleased", { key: "Alt" });
    assert.deepEqual([saved("_preferredSize"), saved("_preferredLocation"), style.cursor], ["50x50", "440:240", "help"]);
    assert.ok(!windowListeners.has("mousemove") && !windowListeners.has("mouseup"));

    drag([490, 290], [790, 290]);
    assert.deepEqual([saved("_preferredLocation"), saved("_preferredSize")], ["-130:-30", "50x50"], "a drag keeps the size");
    filter("keyPressed", { key: "Alt" });
    frame();
    press(741, 290);
    moveTo(700, 290);
    renderer.stop();
    assert.equal(style.cursor, "help", "no cursor left behind");
    renderer.start();
    overlays.reloadPlaces();
    frame();
    press(741, 290);
    drop(641, 290);
    assert.deepEqual([frame()[0], box.getPreferredSize()], [[640, 240, 200, 100], { width: 100, height: 50 }], "also in layout units from the right");
    box.setPreferredLocation({ x: 300, y: 200 });
    assert.deepEqual(frame()[0].slice(0, 2), [300, 200], "a plugin's location is in pixels, also after the player's");
    press(400, 250, { button: 2 });
    assert.deepEqual([box.getPreferredSize(), saved("_preferredSize")], [null, undefined]);

    save("_preferredSize", "70x50");
    overlays.reloadPlaces();
    box.setPreferredSize({ width: 90, height: 60 });
    assert.deepEqual(box.getPreferredSize(), { width: 90, height: 60 }, "a plugin can replace the player's size");
});

test("a panel is resizable and takes the player's width", () => {
    class Panel extends OverlayPanel {
        constructor() { super("panel"); }
    }
    const panel = new Panel();
    overlays.add(panel);
    const width = (): number => {
        panel.getPanelComponent().getChildren().push(LineComponent.builder().left("a").build());
        panel.signature();
        panel.getPanelComponent().getChildren().push(LineComponent.builder().left("a").build());
        return panel.draw(context)[0].w;
    };
    assert.ok(panel.isResizable());
    const own = width();
    panel.setPlace({ size: { width: own + 50, height: 40 } });
    assert.equal(width(), own + 50);
});

test("an overlay can be dropped on one that takes it", () => {
    const into = new Box("into").allow({ merge: true }), box = new Box("box", TOP_RIGHT), dropped: Overlay[] = [];
    let takes = true;
    into.onDrag = (other) => (dropped.push(other), takes);
    overlays.add(into);
    overlays.add(box);
    drag([950, 10], [60, 50]);
    overlays.resetOverlay(box);
    box.allow({ merge: true });
    into.allow({ merge: false });
    drag([950, 10], [60, 50]);
    assert.deepEqual(dropped, [], "not when only one of them takes part");
    overlays.resetOverlay(box);
    into.allow({ merge: true });
    filter("keyPressed", { key: "Alt" });
    frame();
    press(950, 10);
    moveTo(500, 300);
    frame();
    assert.ok(!colors().includes("1,0,0"));
    moveTo(60, 50);
    frame();
    assert.ok(colors().includes("1,0,0"), "a red frame around the one below");
    drop(60, 50);
    assert.deepEqual([dropped, saved("_preferredLocation")], [[box], undefined]);
    filter("keyPressed", { key: "Alt" });
    frame();
    press(950, 10);
    moveTo(60, 50);
    frame();
    windowListeners.get("blur")!({});
    assert.deepEqual([dropped, box.getPreferredPosition()], [[box], TOP_LEFT], "only the mouse button drops it");
    overlays.resetOverlay(box);
    takes = false;
    drag([950, 10], [60, 120]);
    assert.deepEqual(dropped, [box], "no longer over it");
    drag([60, 120], [60, 50]);
    assert.deepEqual([dropped.length, box.getPreferredPosition()], [2, TOP_LEFT], "moved when it isn't taken");
});

test("another profile ends a drag", () => {
    const box = new Box();
    overlays.add(box);
    filter("keyPressed", { key: "Alt" });
    frame();
    press(50, 30);
    moveTo(450, 330);
    renderer.reload();
    overlays.reloadPlaces();
    assert.ok(!windowListeners.has("mouseup"));
    assert.deepEqual([frame()[0], saved("_preferredLocation")], [[5, 20, 100, 40], undefined]);
});

test("info box groups dropped on each other become one", () => {
    const boxes = new InfoBoxManager({ isMenuOpen: () => false, getMouseCanvasPosition: () => new Point(-1, -1) } as any, new EventBus(), overlays, config, new TooltipManager());
    const plugin = (name: string): any => ({ getName: () => name });
    class Named extends InfoBox {
        constructor(private readonly of: string) { super(null, plugin(of)); }
        override getName() { return this.of; }
        getText() { return ""; }
        getTextColor() { return null; }
    }
    const [a, b] = [new Named("a"), new Named("b")];
    config.setConfiguration("infoboxlayer", "b", "b_1");
    boxes.addInfoBox(a);
    boxes.addInfoBox(b);
    const [one, two] = overlays.widgetOverlays() as any[];
    assert.ok(one.isDragTargetable());
    assert.equal(one.onDrag(new Box()), false);
    assert.equal(one.onDrag(two), true);
    assert.deepEqual([overlays.widgetOverlays(), one.getInfoBoxes(), config.getConfiguration("infoboxlayer", "b")], [[one], [a, b], undefined]);

    // A group of the same name again, and then the old one is dropped.
    config.setConfiguration("infoboxlayer", "c", "b_1");
    const c = new Named("c");
    boxes.addInfoBox(c);
    one.onDrag(two);
    boxes.removeInfoBox(c);
    assert.deepEqual([...overlays.widgetOverlays()].flatMap((group: any) => group.getInfoBoxes()), [a, b]);
});
