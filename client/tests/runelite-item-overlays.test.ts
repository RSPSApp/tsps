import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { BANKMAIN, INVENTORY, WORNITEMS } from "@runelite/api/gameval/InterfaceID";
import { BLANKOBJECT } from "@runelite/api/gameval/ItemID";
import type { Widget } from "@runelite/api/widgets/Widget";
import { WidgetItem } from "@runelite/api/widgets/WidgetItem";
import { type Graphics2D, RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, Polygon, Rectangle } from "@runelite/awt/Shapes";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayLayer } from "@runelite/client/ui/overlay/OverlayLayer";
import { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { Tooltip, tooltipManager } from "@runelite/client/ui/overlay/tooltip/TooltipManager";
import { WidgetItemOverlay } from "@runelite/client/ui/overlay/WidgetItemOverlay";
import type { WidgetOverlay } from "../game/plugins/ClientPluginManager";
import { widgetItemsIn } from "../runelite/impl/WidgetItems";
import { WidgetsOverlay, widgetsAround } from "../ui/devoverlay/WidgetsOverlay";
import { renderWidgetTreeGL } from "../widgets/gl/widgetsGl/renderWidgetTree";

// RuneLite's WidgetItemOverlay, drawAfterInterface and drawAfterLayer, and clipping in Graphics2D.

const H = 400, W = 600;
const whole = (group: number) => (group << 16) | 0xffff;
type Box = { x: number; y: number; w: number; h: number };
const noop = () => undefined;
const anything = <T extends object>(own: T): any => new Proxy(own, { get: (object, key) => (object as any)[key] ?? noop });

const metrics = { stringWidth: (text: string) => text.length * 6, getHeight: () => 16 };

test("a clip is replayed in order and limits what is covered", () => {
    const graphics = new RecordingGraphics2D(metrics);
    assert.deepEqual([graphics.getClip(), graphics.getClipBounds()], [null, null]);
    graphics.setClip(10, 10, 20, 20);
    assert.ok(graphics.isEmpty(), "a clip alone draws nothing");
    graphics.fillRect(0, 0, 100, 15);
    graphics.fillRect(60, 60, 5, 5);
    graphics.clip(new Polygon([[20, 0], [50, 0], [50, 50]]));
    assert.deepEqual(graphics.getClipBounds(), new Rectangle(20, 10, 10, 20), "what both share");
    graphics.drawString("x", 21, 20);
    graphics.clipRect(0, 0, 5, 5);
    assert.deepEqual([graphics.getClipBounds()!.width, graphics.getClipBounds()!.height], [0, 0]);
    graphics.setClip(null);
    graphics.fillOval(200, 200, 4, 4);
    assert.deepEqual(graphics.coverage(), [{ x: 199, y: 199, w: 6, h: 6 }, { x: 10, y: 10, w: 20, h: 18 }], "nothing at (60, 60)");

    const calls: unknown[] = [];
    graphics.replay(anything({
        setClip: (clip: Rectangle | null) => calls.push(clip && [clip.x, clip.y, clip.width, clip.height]),
        fillRect: () => calls.push("rect"), drawString: () => calls.push("text"), fillOval: () => calls.push("oval"),
    }));
    assert.deepEqual(calls, [[10, 10, 20, 20], "rect", "rect", [20, 10, 10, 20], "text", null, "oval"]);

    const open = (clip: number) => {
        const other = new RecordingGraphics2D(metrics);
        other.setClip(0, 0, clip, 9);
        other.fillRect(0, 0, 1, 1);
        return other;
    };
    assert.notEqual(open(1).signature(), open(2).signature(), "another clip is another picture");
    calls.length = 0;
    open(1).replay(anything({ setClip: (clip: unknown) => calls.push(clip === null) }));
    assert.deepEqual(calls, [false, true], "and it is taken off again");
});

test("a clip is in the overlay's own units", () => {
    const clips: unknown[] = [];
    const graphics = new GLGraphics2D({ clip: (rect: unknown) => clips.push(rect) } as never, { x: 10, y: 20, scaleX: 2, scaleY: 3 });
    graphics.setClip(1, 2, 3, 4);
    graphics.setClip(null);
    assert.deepEqual(clips, [{ x: 12, y: 26, w: 6, h: 12 }, null]);
});

// --- A stand-in backpack: a layer with items, one of them scrolled half out of it --------------------

const LAYER = (INVENTORY << 16) | 1, ROOT = INVENTORY << 16, CONTAINER = (548 << 16) | 5;
const node = (uid: number, parentUid: number, type: number, bounds: [number, number, number, number], more: object = {}): any => {
    const [x, y, width, height] = bounds;
    return { uid, parentUid, type, x, y, width, height, _absX: x, _absY: y, _absWidth: width, _absHeight: height, isIf3: true, ...more };
};
let items: any[], layer: any, root: any, hidden: Set<number>, mounted: boolean;
const manager: any = {
    rootInterface: 548,
    getAllGroupRoots: (group: number) => (group === INVENTORY ? [root] : []),
    getWidgetByUid: (uid: number) => [root, layer].find((widget) => widget.uid === uid),
    getInterfaceParentContainerUid: (group: number) => (group === INVENTORY && mounted ? CONTAINER : undefined),
    isEffectivelyHidden: (uid: number) => hidden.has(uid),
    getStaticChildrenByParentUid: (uid: number) => (uid === ROOT ? [layer] : []),
    getDynamicChildrenByParent: (widget: any) => (widget === layer ? items : []),
};
const item = (index: number, x: number, y: number, more: object = {}) =>
    node(LAYER, LAYER, 5, [x, y, 36, 32], { childIndex: index, itemId: 1000 + index, itemQuantity: index + 1, ...more });

beforeEach(() => {
    [hidden, mounted] = [new Set(), true];
    root = node(ROOT, -1, 0, [100, 100, 200, 200]);
    layer = node(LAYER, ROOT, 0, [110, 110, 100, 100], { scrollY: 20 });
    items = [item(0, 110, 90), item(1, 150, 120), item(2, 110, 300), item(3, 190, 120, { hidden: true }), item(4, 110, 130, { itemId: -1 }), item(5, 150, 130, { itemId: BLANKOBJECT })];
});
const ids = (found: WidgetItem[] | undefined) => found?.map((found) => found.getId());

test("the items of an interface or layer are those on screen", () => {
    assert.deepEqual(ids(widgetItemsIn(manager, whole(INVENTORY))), [1000, 1001], "not scrolled out, hidden, empty or what an empty slot gets during a drag");
    assert.deepEqual(ids(widgetItemsIn(manager, LAYER)), [1000, 1001]);
    assert.deepEqual(widgetItemsIn(manager, whole(INVENTORY), false), [], "on screen, but not looked through");
    const [, second] = widgetItemsIn(manager, LAYER)!;
    assert.deepEqual([second.getQuantity(), second.getCanvasBounds(), second.getDraggingCanvasBounds(), second.getCanvasBounds(true)],
        [2, new Rectangle(150, 120, 36, 32), null, null]);
    assert.equal(second.getWidget().getItemId(), 1001);

    // Dragged out of the backpack.
    Object.assign(items[1], { _isDragActive: true, x: 40, y: 30, _absX: 400, _absY: 10, _absScaleX: 2, _absScaleY: 2 });
    const [, dragged] = widgetItemsIn(manager, LAYER)!;
    assert.deepEqual(dragged.getCanvasBounds(), new Rectangle(400, 10, 36, 32));
    assert.deepEqual(dragged.getCanvasBounds(true), dragged.getCanvasBounds());
    assert.deepEqual(dragged.getCanvasBounds(false), new Rectangle(110 + 2 * 40, 110 + 2 * (30 - 20), 36, 32), "where it came from");
    assert.deepEqual({ ...dragged.getCanvasLocation() }, { x: 400, y: 10 });

    hidden.add(LAYER);
    assert.equal(widgetItemsIn(manager, LAYER), undefined);
    hidden.add(CONTAINER);
    assert.equal(widgetItemsIn(manager, whole(INVENTORY)), undefined, "another tab is open");
    hidden.clear();
    mounted = false;
    assert.equal(widgetItemsIn(manager, whole(INVENTORY)), undefined, "closed");
    assert.deepEqual(widgetItemsIn(manager, whole(548)), [], "the game's own frame isn't opened in anything");
    assert.equal(widgetItemsIn(undefined, LAYER), undefined);
});

class Marks extends WidgetItemOverlay {
    seen: number[] = [];
    paint = (graphics: Graphics2D, widgetItem: WidgetItem) => {
        const { x, y } = widgetItem.getCanvasBounds();
        graphics.fillRect(x, y, 4, 4);
    };
    constructor() {
        super("marks");
        this.showOnInventory();
        this.showOnEquipment();
        this.showOnBank();
    }
    renderItemOverlay(graphics: Graphics2D, itemId: number, widgetItem: WidgetItem): void {
        this.seen.push(itemId);
        this.paint(graphics, widgetItem);
    }
}

test("what is drawn on a half hidden item is cut off where the item is", () => {
    const marks = new Marks(), graphics = new RecordingGraphics2D(metrics), clips: unknown[] = [];
    const parent = new Rectangle(0, 0, 100, 100);
    const at = (x: number, y: number) => new WidgetItem(1, 1, new Rectangle(x, y, 36, 32), { getParent: () => ({ getBounds: () => parent }) } as unknown as Widget);
    marks.paint = (graphics) => clips.push(graphics.getClipBounds());
    marks.setWidgetItems([at(0, 0), at(-1, 0), at(0, -1), at(65, 0), at(0, 69), at(63, 67), at(90, 0)]);
    marks.render(graphics);
    assert.deepEqual(clips, [null, parent, parent, parent, parent, null, parent]);
    assert.equal(graphics.getClip(), null, "put back");
    assert.throws(() => marks.setLayer(OverlayLayer.ABOVE_WIDGETS as never));
    assert.throws(() => marks.setPosition(OverlayPosition.TOP_LEFT as never));
});

const drawn: unknown[] = [];
const context: any = {
    renderer: { drawRect: (x: number, y: number) => drawn.push([x, y]) }, fontLoader: noop, sprite: noop,
    overlayTextScale: () => ({ x: 1, y: 1 }), place: noop,
};

test("an item overlay draws after the interfaces it names only", () => {
    const overlays = new OverlayManager(() => true, undefined, (key, wanted) => widgetItemsIn(manager, key, wanted));
    const marks = new Marks();
    overlays.add(marks);
    const [inside, ...others] = overlays.widgetOverlays();
    assert.deepEqual([others.length, inside !== marks], [0, true], "not in a layer of its own");
    for (const key of [whole(INVENTORY), whole(WORNITEMS), (BANKMAIN << 16) | 12]) assert.ok(inside.drawAfter!.has(key));

    const before = inside.signature();
    assert.deepEqual(marks.seen, [1000, 1001], "only what is on screen");
    assert.equal(inside.signature(), before);
    assert.deepEqual(inside.coverage!().map(({ x, y }) => [x, y]), [[149, 119]], "the other is above the layer's top edge");
    drawn.length = 0;
    assert.deepEqual(inside.draw(context, whole(INVENTORY)), inside.coverage!());
    assert.deepEqual(drawn, [[110, 90], [150, 120]]);
    drawn.length = 0;
    marks.seen = [];
    inside.draw(context, whole(WORNITEMS));
    inside.draw(context, whole(INVENTORY));
    assert.deepEqual([drawn.length, marks.seen], [2, []], "not rendered again while nothing moved");

    // The layer scrolls as it is drawn, after the overlay was asked.
    items[1]._absY = 125;
    drawn.length = 0;
    const warned = tooltipManager.getTooltips().length;
    marks.paint = (graphics, widgetItem) => {
        tooltipManager.add(new Tooltip("again"));
        graphics.fillRect(widgetItem.getCanvasBounds().x, widgetItem.getCanvasBounds().y, 4, 4);
    };
    inside.draw(context, whole(INVENTORY));
    tooltipManager.endFrame();
    assert.deepEqual([drawn[1], tooltipManager.getTooltips().length], [[150, 125], warned]);
    assert.notEqual(inside.signature(), before);
    tooltipManager.clear();

    hidden.add(CONTAINER);
    assert.deepEqual([inside.signature(), inside.coverage!()], ["", []]);
    drawn.length = 0;
    inside.draw(context, whole(INVENTORY));
    assert.deepEqual(drawn, []);

    overlays.remove(marks);
    assert.deepEqual(overlays.widgetOverlays(), []);
});

test("what is on a dragged item is drawn after it", () => {
    const overlays = new OverlayManager(() => true, undefined, (key, wanted) => widgetItemsIn(manager, key, wanted));
    overlays.add(new Marks());
    const [inside] = overlays.widgetOverlays();
    Object.assign(items[1], { _isDragActive: true, _absX: 140, _absY: 150 });
    inside.signature();
    drawn.length = 0;
    inside.draw(context, whole(INVENTORY));
    assert.deepEqual(drawn, [[110, 90]]);
    inside.draw(context);
    assert.deepEqual(drawn, [[110, 90], [140, 150]]);
    assert.deepEqual(inside.coverage!().map(({ x, y }) => [x, y]), [[139, 149]]);
    Object.assign(items[1], { _absX: 400 });
    inside.signature();
    assert.deepEqual(inside.coverage!(), [], "as in RuneLite it shows only inside what the item came from");
});

class AfterLayer extends Overlay {
    renders = 0;
    constructor(layer: OverlayLayer) {
        super("after", OverlayPosition.DYNAMIC);
        this.setLayer(layer);
        this.drawAfterLayer(INVENTORY, 1);
        this.drawAfterLayer(LAYER);
    }
    render(graphics: Graphics2D): Dimension | null {
        this.renders++;
        graphics.fillRect(1, 1, 2, 2);
        return null;
    }
}

test("any overlay can draw after a layer, besides its own or instead", () => {
    const overlays = new OverlayManager(() => true, undefined, (key, wanted) => (assert.equal(wanted, false), widgetItemsIn(manager, key, wanted)));
    const both = new AfterLayer(OverlayLayer.ABOVE_WIDGETS), manual = new AfterLayer(OverlayLayer.MANUAL);
    overlays.add(both);
    overlays.add(manual);
    const all = overlays.widgetOverlays();
    assert.deepEqual([all.length, all[0]], [3, both]);
    assert.deepEqual([...all[1].drawAfter!], [LAYER]);
    overlays.add(new AfterLayer(OverlayLayer.MANUAL));
    assert.ok(all.every((overlay, i) => overlays.widgetOverlays()[i] === overlay), "another overlay changes nothing for these");
    hidden.add(LAYER);
    assert.deepEqual([all[2].signature(), manual.renders], ["", 0], "not rendered while the layer isn't there");
    hidden.clear();
    assert.notEqual(all[2].signature(), "");
});

// --- The widget tree and the partial redraws ------------------------------------------------------------

const gl: any = anything({
    SCISSOR_TEST: 3089, on: false, box: undefined as Box | undefined,
    enable(what: number) { if (what === 3089) gl.on = true; },
    disable(what: number) { if (what === 3089) gl.on = false; },
    scissor(x: number, y: number, w: number, h: number) { gl.box = { x, y: H - (y + h), w, h }; },
});
const clipNow = () => (gl.on ? { ...gl.box } : undefined);
const WHOLE = { x: 0, y: 0, w: W, h: H };

/** A frame (548) with the backpack in a container, a layer with a pixel in that, and a frame pixel over both. */
const OUTER = 548 << 16, FRAME = (548 << 16) | 6;
const pixel = (uid: number, parentUid: number, more: object = {}) => node(uid, parentUid, 3, [1, 1, 5, 5], { filled: true, color: 0xff, ...more });
const canvas: any = { addEventListener: noop, style: {}, width: W, height: H,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }), __textureCache: { beginFrame: noop, endFrame: noop } };
const outerRoot = node(OUTER, -1, 0, [0, 0, W, H], { groupId: 548 });
function treeManager(dragged = false): any {
    (globalThis as any).window ??= { addEventListener: noop, devicePixelRatio: 1 };
    (globalThis as any).document ??= { createElement: () => canvas, addEventListener: noop };
    const nodes: Record<number, any[]> = {
        [OUTER]: [node(CONTAINER, OUTER, 0, [50, 50, 200, 200]), pixel(FRAME, OUTER)],
        [ROOT]: [node(LAYER, ROOT, 0, [10, 10, 100, 100]), pixel((INVENTORY << 16) | 3, ROOT),
            ...(dragged ? [node((INVENTORY << 16) | 7, ROOT, 3, [5, 5, 10, 10], { filled: true, _isDragActive: true, _dragVisualX: 5, _dragVisualY: 5 })] : [])],
        [LAYER]: [pixel((INVENTORY << 16) | 2, LAYER)],
    };
    const mountedRoot = node(ROOT, -1, 0, [0, 0, 150, 150]);
    const all = [outerRoot, mountedRoot, ...Object.values(nodes).flat()];
    return anything({
        getWidgetFlags: () => 0, getWidgetFlagsVersion: () => 0, getStaticChildrenByParentUid: (uid: number) => nodes[uid] ?? [],
        getDynamicChildrenByParent: () => [], groups: new Map(), interfaceParents: new Map([[CONTAINER, { group: INVENTORY, type: 0 }]]),
        getAllGroupRoots: () => [mountedRoot], getInterfaceParentContainerUid: (group: number) => (group === INVENTORY ? CONTAINER : undefined),
        getWidgetByUid: (uid: number) => all.find((widget) => widget.uid === uid),
    });
}
const treeOpts = (widgetManager: any) => ({ widgetManager, spriteIndex: {} as any, fontLoader: () => undefined, visible: new Map(), debug: false, hostW: W, hostH: H, skipTooltip: true });
const treeGl = () => anything({ canvas, gl, width: W, height: H });

test("the widget tree tells when a layer, an interface and a dragged item are drawn", () => {
    const wm = treeManager(true);
    const render = (rootClip?: object) => {
        const order: unknown[] = [];
        delete canvas.__scissorStack;
        renderWidgetTreeGL(treeGl(), outerRoot, {
            ...treeOpts(wm), rootClip, drawAfterInside: new Map([[CONTAINER, [LAYER, whole(INVENTORY)]], [LAYER, [LAYER]]]), afterWidgetDrawn: (uid: number) => order.push(uid & 0xffff),
            drawAfter: new Set([LAYER, whole(INVENTORY), whole(548), 12345]), drawnAfter: (key?: number) => order.push([key, clipNow()]),
        } as any);
        return order;
    };
    assert.deepEqual(render(), [2, 1, [LAYER, WHOLE], 3, 0, [whole(INVENTORY), WHOLE], 5, 6, 0, [whole(548), WHOLE], 7, [undefined, WHOLE]]);
    const rect = { x: 52, y: 52, w: 4, h: 4 };
    const partial = render({ x0: 52, y0: 52, x1: 56, y1: 56 }).filter(Array.isArray);
    assert.deepEqual(partial.map(([key]) => key), [LAYER, whole(INVENTORY), whole(548), undefined], "also after a layer that isn't reached");
    // All of the container is outside this one: what is in it still has its turn there, under the frame.
    const outside = render({ x0: 1, y0: 1, x1: 4, y1: 4 });
    assert.deepEqual(outside.map((entry) => (Array.isArray(entry) ? entry[0] : entry)), [LAYER, whole(INVENTORY), 6, 0, whole(548)]);
    const mounted = wm.getStaticChildrenByParentUid(ROOT)[0];
    mounted.x = 5000;
    assert.deepEqual(render().slice(0, 2), [[LAYER, WHOLE], 1], "a full pass doesn't draw this layer's children, as it is off the screen");
    mounted.x = 10;
    assert.ok(partial.every(([, clip]) => JSON.stringify(clip) === JSON.stringify(rect)), "clipped to what is redrawn");
});

test("a partial redraw puts an overlay back in each rect, under the menu", () => {
    const log: unknown[] = [];
    const inside: WidgetOverlay = {
        drawAfter: new Set([1, 2]), signature: () => "inside",
        draw: (context, after) => {
            log.push([after, clipNow()]);
            context.clip!({ x: 5, y: 5, w: 10, h: 300 });
            log.push(["own clip", clipNow()]);
            context.clip!(null);
            log.push(["after", clipNow()]);
            return [{ x: 0, y: 0, w: 50, h: 200 }];
        },
    };
    const tooltip: WidgetOverlay = { drawBeforeMenu: true, signature: () => "tip", draw: () => (log.push("tooltip"), [{ ...WHOLE }]) };
    const overlay: any = new WidgetsOverlay({} as any, {
        getGameContext: () => ({ osrsClient: { clientPlugins: { placeOverlay: noop } } }),
    } as any);
    overlay.glRenderer = { width: W, height: H, gl, canvas: {}, flush() {} };
    overlay.app = { gl: { canvas: { clientWidth: W, clientHeight: H, getBoundingClientRect: () => ({ width: W, height: H }) } } };
    overlay.widgetEntries = [{ root: { rootIndex: 0 }, renderOpts: {} }];
    overlay.insideOverlays = [inside];
    const entry = overlay.widgetEntries[0];
    overlay.insideKeys = new Set([1, 2]);
    overlay.currentBeforeMenuOverlays = [tooltip];
    const size: any = { rootWidgetCount: 1, rootWidgetXs: [0], rootWidgetYs: [0], rootWidgetWidths: [W], rootWidgetHeights: [H] };
    let reached: number[] = [1, 2];
    const tree = (_glr: unknown, _root: unknown, opts: any) => {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(opts.rootClip.x0, H - opts.rootClip.y1, opts.rootClip.x1 - opts.rootClip.x0, opts.rootClip.y1 - opts.rootClip.y0);
        for (const key of reached) opts.drawnAfter(key);
        gl.disable(gl.SCISSOR_TEST);
        opts.drawAboveWidgets?.();
        log.push("menu");
    };
    const pass = (...rects: Box[]) => {
        log.length = 0;
        overlay.redrawDirtyRects(size, rects, [], false, tree);
        return log.slice();
    };
    const a = { x: 0, y: 0, w: 10, h: 100 }, b = { x: 300, y: 0, w: 10, h: 10 };
    const draws = (key: number, rect: Box, own: Box) => [[key, rect], ["own clip", own], ["after", rect]];
    const own = { x: 5, y: 5, w: 5, h: 95 }, none = { x: 0, y: 0, w: 0, h: 0 };
    assert.deepEqual(pass(a), [...draws(1, a, own), ...draws(2, a, own), "tooltip", "menu"]);
    reached = [1];
    assert.deepEqual(pass(a), [...draws(1, a, own), ...draws(2, a, own), "tooltip", "menu"], "also where the tree skipped its layer");
    reached = [];
    assert.deepEqual(pass(b), ["tooltip", "menu"], "not where it never was");
    reached = [1];
    assert.deepEqual(pass(a, b), [...draws(1, a, own), ...draws(2, a, own), "tooltip", "menu", ...draws(1, b, none), "tooltip", "menu"]);
    assert.deepEqual([gl.on, overlay.overlayClip], [false, undefined]);

    // In a full pass the tree leaves its scissor on, over the whole canvas.
    overlay.beforeMenuClip = undefined;
    log.length = 0;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, W, H);
    overlay.insideDrawn.clear();
    overlay.insideOpts(entry, [entry]).drawnAfter(1);
    overlay.insideOpts(entry, [entry]).drawnAfter(1);
    assert.deepEqual(log, draws(1, WHOLE, { x: 5, y: 5, w: 10, h: 300 }));
    overlay.insideKeys = undefined;
    assert.equal(overlay.insideOpts(entry, [entry]), undefined, "nothing for the tree to look up without such overlays");
});

test("a partial redraw with the real tree leaves the overlay where a full one has it", () => {
    // It sticks out of the backpack on the left, and under the frame's pixel at the top left.
    const overlay: any = new WidgetsOverlay({} as any, {
        getGameContext: () => ({ osrsClient: { clientPlugins: { placeOverlay: noop } } }),
    } as any);
    const wm = treeManager(), log: unknown[] = [];
    let at: Box[] = [];
    assert.deepEqual(widgetsAround(new Set([whole(INVENTORY), LAYER]), wm).get(CONTAINER), [LAYER, whole(INVENTORY)], "the innermost first");
    for (const key of [LAYER, whole(INVENTORY)]) {
        const inside: WidgetOverlay = { drawAfter: new Set([key]), signature: () => "inside", coverage: () => at, draw: () => (log.push(clipNow()), at) };
        const keys = new Set([key]);
        Object.assign(overlay, {
            glRenderer: treeGl(), widgetEntries: [{ root: outerRoot, renderOpts: { ...treeOpts(wm), afterWidgetDrawn: (uid: number) => log.push(uid & 0xffff) } }],
            insideOverlays: [inside], insideKeys: keys, insideWidgets: widgetsAround(keys, wm), currentBeforeMenuOverlays: [],
        });
        overlay.app = { gl: { canvas: { ...canvas, clientWidth: W, clientHeight: H } } };
        overlay.lastOverlayRects = new Map([[inside, []]]);
        const size: any = { rootWidgetCount: 1, rootWidgetXs: [0], rootWidgetYs: [0], rootWidgetWidths: [W], rootWidgetHeights: [H] };
        const rect = { x: 0, y: 0, w: 4, h: 4 };
        at = [rect];
        log.length = 0;
        delete canvas.__scissorStack;
        overlay.redrawDirtyRects(size, [rect], [], false, renderWidgetTreeGL);
        assert.deepEqual(log, [rect, 6, 0], "also where it never was, and under what comes after");
    }
});

test("an overlay after the game's frame waits for its last root, and the bars have a clip too", () => {
    const overlay: any = new WidgetsOverlay({} as any, { getGameContext: () => ({}) } as any), drawn: unknown[] = [];
    overlay.glRenderer = { width: W, height: H, gl, flush: noop };
    overlay.insideKeys = new Set([whole(548), LAYER]);
    overlay.drawWidgetOverlays = (overlays: unknown[], _below: boolean, rects: Box[], key: number) => (drawn.push(key ?? overlay.overlayClip), rects);
    const entries = [548, 548, 149].map((groupId) => ({ root: { groupId } }));
    for (const entry of entries) overlay.insideOpts(entry, entries).drawnAfter(whole(548));
    assert.deepEqual(drawn, [whole(548)]);
    drawn.length = 0;
    overlay.insideDrawn.clear();
    overlay.insideOpts(entries[0], entries).drawnAfter(whole(548));
    overlay.insideOpts(entries[0], entries).drawnAfter(LAYER);
    assert.deepEqual(drawn, [LAYER]);
    drawn.length = 0;
    overlay.currentWidgetOverlays = [{ drawAtAnchor: true }];
    overlay.drawWidgetOverlaysAtAnchor();
    assert.deepEqual([drawn, overlay.overlayClip], [[WHOLE], undefined]);
});
