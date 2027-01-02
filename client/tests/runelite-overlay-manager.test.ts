import assert from "node:assert/strict";
import { Color } from "@runelite/awt/Color";
import { type Graphics2D, RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import { type Dimension, Polygon, Rectangle } from "@runelite/awt/Shapes";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { OverlayLayer } from "@runelite/client/ui/overlay/OverlayLayer";
import { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import { OverlayPosition } from "@runelite/client/ui/overlay/OverlayPosition";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";

// RuneLite's overlay contract: who draws, in what order, where, and when the UI repaints.

class TestOverlay extends Overlay {
    renders = 0;
    paint: (graphics: Graphics2D) => Dimension | null = () => null;

    constructor(name: string, position: OverlayPosition, layer?: OverlayLayer, priority?: number) {
        super(name, position);
        if (layer) this.setLayer(layer);
        if (priority !== undefined) this.setPriority(priority);
    }

    render(graphics: Graphics2D): Dimension | null {
        this.renders++;
        return this.paint(graphics);
    }
}

const drawn: Array<[string, ...unknown[]]> = [];
const glr: any = {
    drawRect: (...args: number[]) => drawn.push(["rect", ...args.slice(0, 4)]),
    drawPolygon: () => drawn.push(["polygon"]),
    drawPolyline: () => drawn.push(["polyline"]),
};
const placements: Array<[number, number]> = [];
const fontLoader = () => undefined;
const context: any = {
    renderer: glr,
    fontLoader,
    sprite: () => undefined,
    overlayTextScale: () => ({ x: 2, y: 2 }),
    place: (_overlay: unknown, w: number, h: number) => {
        placements.push([w, h]);
        return { x: 10, y: 20, scaleX: 2, scaleY: 2 };
    },
};

// --- Membership -------------------------------------------------------------------------------------
{
    let loggedIn = false;
    const manager = new OverlayManager(() => loggedIn);
    const a = new TestOverlay("a", OverlayPosition.TOP_LEFT), b = new TestOverlay("b", OverlayPosition.TOP_LEFT);
    assert.equal(manager.add(a), true);
    assert.equal(manager.add(a), false, "adding twice keeps one");
    manager.add(b);
    assert.deepEqual(manager.widgetOverlays(), [], "nothing draws before login");
    loggedIn = true;
    assert.deepEqual(manager.widgetOverlays(), [a, b]);
    assert.equal(manager.anyMatch((overlay) => overlay === b), true);
    assert.equal(manager.remove(a), true);
    assert.equal(manager.remove(a), false);
    assert.equal(manager.removeIf((overlay) => overlay.getName() === "b"), true);
    assert.deepEqual(manager.widgetOverlays(), []);
}

// --- Order: layer, then DYNAMIC first, then priority (up for DYNAMIC, down for corners) ---------------
{
    const { DYNAMIC, TOP_LEFT } = OverlayPosition;
    const manager = new OverlayManager(() => true);
    for (const overlay of [
        new TestOverlay("tooltip", DYNAMIC, OverlayLayer.ALWAYS_ON_TOP),
        new TestOverlay("panel low", TOP_LEFT, undefined, Overlay.PRIORITY_LOW),
        new TestOverlay("panel high", TOP_LEFT, undefined, Overlay.PRIORITY_HIGH),
        new TestOverlay("scene high", DYNAMIC, undefined, Overlay.PRIORITY_HIGH),
        new TestOverlay("scene low", DYNAMIC, undefined, Overlay.PRIORITY_LOW),
        new TestOverlay("tile", DYNAMIC, OverlayLayer.ABOVE_SCENE, Overlay.PRIORITY_HIGHEST),
    ]) manager.add(overlay);
    assert.deepEqual(manager.widgetOverlays().map((overlay) => (overlay as Overlay).getName()),
        ["tile", "scene low", "scene high", "panel high", "panel low", "tooltip"]);
}

// --- Layers decide what covers the overlay ------------------------------------------------------------
{
    const under = (position: OverlayPosition, layer: OverlayLayer) => {
        const overlay = new TestOverlay("layer", position, layer);
        return [overlay.drawBelowWidgets, overlay.drawBeforeMenu];
    };
    const { DYNAMIC, TOP_LEFT } = OverlayPosition;
    assert.deepEqual(under(DYNAMIC, OverlayLayer.ABOVE_SCENE), [true, false]);
    assert.deepEqual(under(DYNAMIC, OverlayLayer.UNDER_WIDGETS), [true, false]);
    assert.deepEqual(under(DYNAMIC, OverlayLayer.ABOVE_WIDGETS), [false, true], "above the interfaces, under the right-click menu");
    assert.deepEqual(under(DYNAMIC, OverlayLayer.ALWAYS_ON_TOP), [false, true]);
    assert.deepEqual(under(TOP_LEFT, OverlayLayer.UNDER_WIDGETS), [false, true], "panels stay above interfaces, under the menu");
    // RuneLite plugins set the position after the layer as often as before it.
    const late = new TestOverlay("late", TOP_LEFT);
    assert.ok(late.movable);
    late.setPosition(DYNAMIC);
    assert.deepEqual([late.movable, late.drawBelowWidgets], [undefined, true]);
}

// --- A DYNAMIC overlay draws in canvas pixels and repaints only what it covers -------------------------
{
    const overlay = new TestOverlay("scene", OverlayPosition.DYNAMIC);
    let x = 100, apex = 5;
    overlay.paint = (graphics) => {
        graphics.setColor(Color.RED);
        graphics.fillRect(x, 50, 10, 10);
        graphics.draw(new Polygon([[300, 300], [310, 300], [300 + apex, 310]]));
        return null;
    };
    overlay.draw(context);
    drawn.length = 0;

    const signature = overlay.signature();
    assert.equal(overlay.signature(), signature, "drawing the same leaves the UI alone");
    const renders = overlay.renders;
    const coverage = overlay.coverage()!;
    const covered = (px: number, py: number) => coverage.some((r) => new Rectangle(r.x, r.y, r.w, r.h).contains(px, py));
    assert.ok(covered(105, 55) && covered(305, 305), "both shapes are covered");
    assert.ok(!covered(200, 200), "and the space between them is not");
    assert.deepEqual(overlay.draw(context), coverage, "it draws where it said it would");
    overlay.draw(context);
    assert.equal(overlay.renders, renders, "draw replays the frame the signature recorded");
    assert.deepEqual(drawn[0], ["rect", 100, 50, 10, 10], "unscaled");
    assert.equal(placements.length, 0, "it is not placed at a corner");

    x = 101;
    assert.notEqual(overlay.signature(), signature);
    x = 100;
    apex = 6;
    assert.notEqual(overlay.signature(), signature, "a shape that changes inside the same bounds repaints");

    overlay.paint = () => null;
    assert.equal(overlay.signature(), "");
    assert.deepEqual(overlay.coverage(), [], "nothing to draw covers nothing");
    assert.deepEqual(overlay.draw(context), []);
}

// Two images of one size are told apart.
{
    const overlay = new TestOverlay("image", OverlayPosition.DYNAMIC);
    let image = { width: 8, height: 8 } as HTMLCanvasElement;
    overlay.paint = (graphics) => (graphics.drawImage(image, 0, 0), null);
    const before = overlay.signature();
    image = { width: 8, height: 8 } as HTMLCanvasElement;
    assert.notEqual(overlay.signature(), before);
}

// What a frame shows is what was drawn, whatever happens to the shape before it is.
{
    const metrics = { stringWidth: () => 0, getHeight: () => 0 };
    const recording = new RecordingGraphics2D(metrics), shown = new RecordingGraphics2D(metrics);
    const box = new Rectangle(10, 10, 5, 5), corner: [number, number] = [100, 100];
    recording.draw(box);
    recording.fill(new Polygon([corner, [110, 100], [100, 110]]));
    const signature = recording.signature();
    box.setLocation(500, 500);
    corner[0] = 900;
    recording.replay(shown);
    assert.equal(shown.signature(), signature);
}

// The same shapes in another order look different, and so does another layer or corner.
{
    const overlay = new TestOverlay("order", OverlayPosition.DYNAMIC);
    const box = (graphics: Graphics2D) => graphics.fillRect(0, 0, 10, 10), disc = (graphics: Graphics2D) => graphics.fillOval(0, 0, 10, 10);
    overlay.paint = (graphics) => (box(graphics), disc(graphics), null);
    const boxFirst = overlay.signature();
    overlay.paint = (graphics) => (disc(graphics), box(graphics), null);
    const discFirst = overlay.signature();
    assert.notEqual(discFirst, boxFirst);
    overlay.setLayer(OverlayLayer.ALWAYS_ON_TOP);
    assert.notEqual(overlay.signature(), discFirst);

    const panel = new TestOverlay("panel", OverlayPosition.TOP_LEFT);
    panel.paint = () => ({ width: 5, height: 5 });
    const left = panel.signature();
    panel.setPosition(OverlayPosition.TOP_RIGHT);
    assert.notEqual(panel.signature(), left);
}

// Many scattered shapes stay a bounded number of rects that still cover them all.
{
    const overlay = new TestOverlay("many", OverlayPosition.DYNAMIC);
    overlay.paint = (graphics) => {
        for (let i = 0; i < 200; i++) graphics.fillRect((i % 20) * 50, Math.floor(i / 20) * 50, 5, 5);
        return null;
    };
    overlay.signature();
    const coverage = overlay.coverage()!;
    assert.ok(coverage.length <= 24, `${coverage.length} rects`);
    for (let i = 0; i < 200; i++) {
        const px = (i % 20) * 50, py = Math.floor(i / 20) * 50;
        assert.ok(coverage.some((r) => r.x <= px && r.y <= py && r.x + r.w >= px + 5 && r.y + r.h >= py + 5), `shape ${i}`);
    }
}

// Scene text takes the interface's scale, and is measured at it.
{
    const overlay = new TestOverlay("text", OverlayPosition.DYNAMIC), panel = new TestOverlay("panel", OverlayPosition.TOP_LEFT);
    let width = 0;
    const measure = (graphics: Graphics2D) => {
        width = graphics.getFontMetrics().stringWidth("abcd");
        return { width: 1, height: 1 };
    };
    overlay.paint = panel.paint = measure;
    overlay.draw(context);
    const scene = width;
    panel.draw(context);
    assert.equal(scene, 2 * width, "placed panels are scaled by their placement instead");
}

// --- A placed overlay is measured, placed, scaled, and knows its bounds --------------------------------
{
    placements.length = drawn.length = 0;
    const overlay = new TestOverlay("placed", OverlayPosition.TOP_LEFT);
    overlay.paint = (graphics) => (graphics.fillRect(1, 1, 5, 5), { width: 30, height: 40 });
    assert.deepEqual(overlay.draw(context), [{ x: 10, y: 20, w: 60, h: 80 }]);
    assert.deepEqual(placements, [[30, 40]]);
    assert.deepEqual(drawn, [["rect", 12, 22, 10, 10]]);
    assert.deepEqual(overlay.getBounds(), new Rectangle(10, 20, 60, 80));
    overlay.signature();
    assert.equal(overlay.coverage(), undefined, "its place depends on the panels before it");
    overlay.paint = () => null;
    overlay.signature();
    assert.deepEqual(overlay.draw(context), []);
    assert.deepEqual([overlay.getBounds().width, overlay.getBounds().height], [0, 0]);
}

// A caller that never asks for the signature still gets the current frame.
{
    const overlay = new TestOverlay("wrapped", OverlayPosition.TOP_LEFT);
    overlay.paint = () => ({ width: 1, height: 1 });
    overlay.draw(context);
    overlay.paint = () => ({ width: 7, height: 7 });
    placements.length = 0;
    overlay.draw(context);
    assert.deepEqual(placements, [[7, 7]]);
}

// --- An overlay that throws draws nothing, once in the log, and takes nothing else with it --------------
{
    const errors: unknown[] = [];
    const error = console.error;
    console.error = (...args) => errors.push(args);
    const overlay = new TestOverlay("broken", OverlayPosition.DYNAMIC);
    overlay.paint = (graphics) => {
        graphics.fillRect(0, 0, 5, 5);
        throw new Error("broken");
    };
    for (let i = 0; i < 3; i++) assert.equal(overlay.signature(), "");
    assert.deepEqual(overlay.draw(context), []);
    console.error = error;
    assert.equal(errors.length, 1);
}

// As in Java, no image draws nothing; no text or shape is that overlay's own error.
{
    const error = console.error;
    console.error = () => {};
    for (const position of [OverlayPosition.DYNAMIC, OverlayPosition.TOP_LEFT]) {
        const overlay = new TestOverlay("null", position);
        overlay.paint = (graphics) => (graphics.fillRect(1, 1, 2, 2), graphics.drawImage(null, 0, 0), { width: 5, height: 5 });
        assert.equal(overlay.draw(context).length, 1, "the rest still draws");
        for (const bad of [
            (graphics: Graphics2D) => graphics.drawString(undefined as any, 0, 0),
            (graphics: Graphics2D) => graphics.draw(null as any),
            (graphics: Graphics2D) => graphics.fill(null as any),
        ]) {
            overlay.paint = (graphics) => (bad(graphics), { width: 5, height: 5 });
            assert.equal(overlay.signature(), "");
            assert.deepEqual(overlay.draw(context), []);
        }
    }
    console.error = error;
}

// --- Overlays draw in plugin order, whichever way a plugin supplies them --------------------------------
{
    const one = (name: string) => new TestOverlay(name, OverlayPosition.DYNAMIC);
    const [first, second, last] = [one("first"), one("second"), one("last")];
    const manager = new OverlayManager(() => true);
    manager.add(first);
    const plugins = new ClientPluginManager();
    plugins.replace([manager, { widgetOverlays: () => [second] }, { widgetOverlay: last }]);
    assert.deepEqual(plugins.widgetOverlays(), [first, second, last], "the overlay renderer, added last, ends the pass");
}

console.log("runelite-overlay-manager: ok");
