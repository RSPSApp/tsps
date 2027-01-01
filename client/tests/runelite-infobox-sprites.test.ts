import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { InfoBoxMenuClicked, OverlayMenuClicked, ProfileChanged } from "@runelite/api/events";
import { MenuAction } from "@runelite/api/MenuAction";
import { Point } from "@runelite/api/Point";
import { Color } from "@runelite/awt/Color";
import { type Graphics2D, RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import type { Dimension } from "@runelite/awt/Shapes";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { RuneLiteConfig } from "@runelite/client/config/RuneLiteConfig";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { SpriteManager } from "@runelite/client/game/SpriteManager";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { ImageComponent } from "@runelite/client/ui/overlay/components/ImageComponent";
import { ProgressPieComponent } from "@runelite/client/ui/overlay/components/ProgressPieComponent";
import { Counter } from "@runelite/client/ui/overlay/infobox/Counter";
import { InfoBox } from "@runelite/client/ui/overlay/infobox/InfoBox";
import { InfoBoxManager } from "@runelite/client/ui/overlay/infobox/InfoBoxManager";
import type { InfoBoxOverlay } from "@runelite/client/ui/overlay/infobox/InfoBoxOverlay";
import { InfoBoxPriority } from "@runelite/client/ui/overlay/infobox/InfoBoxPriority";
import { ChronoUnit, Timer } from "@runelite/client/ui/overlay/infobox/Timer";
import { Overlay } from "@runelite/client/ui/overlay/Overlay";
import { bindOverlayFonts } from "@runelite/client/ui/overlay/OverlayFonts";
import { OverlayManager } from "@runelite/client/ui/overlay/OverlayManager";
import { OverlayMenuEntry } from "@runelite/client/ui/overlay/OverlayMenuEntry";
import { OverlayPanel } from "@runelite/client/ui/overlay/OverlayPanel";
import { Tooltip, TooltipManager, tooltipManager } from "@runelite/client/ui/overlay/tooltip/TooltipManager";
import { TooltipOverlay } from "@runelite/client/ui/overlay/tooltip/TooltipOverlay";
import { asyncBufferedImage } from "@runelite/client/util/AsyncBufferedImage";
import { ImageUtil } from "@runelite/client/util/ImageUtil";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { getSpriteOverride, onSpriteOverridesChanged } from "../widgets/gl/spriteOverrides";
import { TextureCache } from "../widgets/gl/texture-cache";

// RuneLite's info boxes, SpriteManager, overlay menus and per-frame tooltips.

/** A canvas that keeps its pixels, and what was drawn onto it. */
class Canvas {
    data = new Uint8ClampedArray(0);
    drawn: unknown[][] = [];
    private size = [0, 0];
    get width() { return this.size[0]; }
    set width(width: number) { this.resize(width, this.height); }
    get height() { return this.size[1]; }
    set height(height: number) { this.resize(this.width, height); }
    private resize(width: number, height: number) {
        this.size = [width, height];
        this.data = new Uint8ClampedArray(width * height * 4);
    }
    getContext() {
        return {
            createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
            getImageData: () => ({ data: this.data.slice() }),
            putImageData: ({ data }: { data: Uint8ClampedArray }) => this.data.set(data),
            drawImage: (...args: unknown[]) => void this.drawn.push(args),
        };
    }
}
const canvas = (width: number, height: number): any => Object.assign(new Canvas(), { width, height });

class TestPlugin extends Plugin {
    static override descriptor = { name: "Test Plugin" };
}
class OtherPlugin extends Plugin {
    static override descriptor = { name: "Another", configKey: "other" };
}
const plugin = new TestPlugin();

const font = { stringWidth: (text: string) => text.length * 6, getHeight: () => 16 };
let config: ConfigManager, bus: EventBus, overlays: OverlayManager, tooltips: TooltipManager, boxes: InfoBoxManager;
let mouse: [x: number, y: number], menuOpen: boolean, saved: Map<string, string>;

beforeEach(() => {
    (globalThis as any).document = { createElement: () => new Canvas() };
    saved = new Map();
    bus = new EventBus();
    config = new ConfigManager(bus, {
        getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value),
        removeItem: (key: string) => void saved.delete(key), keys: () => [...saved.keys()],
    } as never);
    tooltips = new TooltipManager();
    [mouse, menuOpen] = [[-1, -1], false];
    overlays = new OverlayManager(() => true);
    bindOverlayFonts(config);
    boxes = new InfoBoxManager({ isMenuOpen: () => menuOpen, getMouseCanvasPosition: () => new Point(...mouse) }, bus, overlays, config, tooltips);
});

const groups = () => overlays.widgetOverlays() as unknown as InfoBoxOverlay[];
/** Draws a group at twice its size from (100, 50), and gives what it drew. */
function draw(group: Overlay): RecordingGraphics2D {
    const graphics = new RecordingGraphics2D(font);
    const size = group.render(graphics);
    group.getBounds().setLocation(100, 50);
    group.getBounds().setSize((size?.width ?? 0) * 2, (size?.height ?? 0) * 2);
    return graphics;
}
const click = (group: InfoBoxOverlay, option: string) => group.menuEntries().find((entry) => entry.option === option)!.onClick();
const counter = (count: number, by: Plugin = plugin) => new Counter(canvas(20, 10), by, count);

test("info boxes stand in rows of four, by priority and then plugin", () => {
    const low = counter(1), high = counter(2), other = counter(3, new OtherPlugin()), none = counter(4), hidden = counter(5);
    low.setPriority(InfoBoxPriority.LOW);
    high.setPriority(InfoBoxPriority.HIGH);
    hidden.render = () => false;
    for (const box of [low, none, hidden, high, counter(6), other]) boxes.addInfoBox(box);
    boxes.addInfoBox(none);
    assert.deepEqual(boxes.getInfoBoxes().map((box) => box.getText()), ["2", "3", "5", "6", "4", "1"], "one added again goes behind its equals");
    const [group] = groups();
    const graphics = draw(group);
    // 35 pixels each and a gap of 1. An image of 20 by 10 is in the middle.
    assert.deepEqual(graphics.images.map(({ x, y }) => [x, y]), [[7, 12], [43, 12], [79, 12], [115, 12], [7, 48]]);
    const texts = graphics.strings.filter(({ color }) => color === Color.WHITE.getRGB() >>> 0);
    assert.deepEqual(texts.slice(0, 2).map(({ text, x, y }) => [text, x, y]), [["2", 14, 32], ["3", 50, 32]], "centred, 3 pixels from the bottom");
    assert.deepEqual([group.getBounds().width / 2, group.getBounds().height / 2], [143, 71]);

    boxes.removeInfoBox(high);
    boxes.removeInfoBox(high);
    boxes.removeInfoBox(null);
    boxes.removeIf((box) => box.getPlugin() === plugin);
    assert.deepEqual(boxes.getInfoBoxes(), [other]);
    assert.deepEqual(high.getMenuEntries(), [], "the group's own entries go with it");
    boxes.removeInfoBox(other);
    assert.equal(group.render(new RecordingGraphics2D(font)), null);
});

test("the player's settings change the boxes", () => {
    const box = new Counter(canvas(70, 35), plugin, 1);
    boxes.addInfoBox(box);
    assert.deepEqual([box.scaledImage!.width, box.scaledImage!.height], [35, 17]);
    config.setConfiguration(RuneLiteConfig.group, "infoBoxSize", 20);
    assert.deepEqual([box.scaledImage!.width, box.scaledImage!.height], [20, 10], "also those already shown");
    config.setConfiguration(RuneLiteConfig.group, "infoBoxTextOutline", true);
    config.setConfiguration(RuneLiteConfig.group, "overlayBackgroundColor", 0x80112233);
    const graphics = draw(groups()[0]);
    assert.equal(graphics.shapes[0].color, 0x80112233);
    assert.equal(graphics.strings.length, 5, "the text and its four outlines");
    config.setConfiguration(RuneLiteConfig.group, "infoBoxSize", 100);
    assert.equal(box.scaledImage, box.getImage(), "a small image isn't enlarged");

    const panel = new (class extends OverlayPanel {})("panel");
    panel.getPanelComponent().getChildren().push(new ImageComponent(canvas(10, 10)));
    assert.equal(draw(panel).shapes[0].color, 0x80112233, "panels take the colour too");
});

test("an image that is still loading shows once it is there", async () => {
    const image = asyncBufferedImage(1, 1);
    const box = new Counter(image, plugin, 1);
    boxes.addInfoBox(box);
    Object.assign(image, { width: 70, height: 70 });
    image.loaded();
    assert.equal(box.scaledImage!.width, 35);
    const late = asyncBufferedImage(1, 1);
    box.setImage(late);
    boxes.updateInfoBoxImage(box);
    const now = canvas(5, 5);
    box.setImage(now);
    boxes.updateInfoBoxImage(box);
    late.loaded();
    assert.equal(box.scaledImage, now, "the image it had before came too late");
});

test("a timer counts down, turns red and goes", (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
    const timer = new Timer(2, ChronoUnit.MINUTES, canvas(1, 1), plugin);
    assert.deepEqual([timer.getText(), timer.getTextColor(), timer.getDuration(), timer.getEndTime()], ["2:00", Color.WHITE, 120_000, 1_120_000]);
    t.mock.timers.setTime(1_108_000);
    assert.deepEqual([timer.getText(), timer.getTextColor()], ["0:12", Color.WHITE]);
    t.mock.timers.setTime(1_108_001);
    assert.deepEqual([timer.getText(), timer.getTextColor()!.getRGB()], ["0:11", Color.RED.brighter().getRGB()]);
    boxes.addInfoBox(timer);
    boxes.cull();
    assert.equal(boxes.getInfoBoxes().length, 1);
    t.mock.timers.setTime(1_120_000);
    boxes.cull();
    assert.equal(boxes.getInfoBoxes().length, 0);
    timer.setDuration(130_000);
    assert.deepEqual([timer.getText(), timer.cull()], ["0:10", false], "from its start");
    timer.updateDuration(30_000);
    assert.deepEqual([timer.getText(), timer.getDuration()], ["0:30", 150_000], "from now");
    assert.throws(() => new Timer(0, ChronoUnit.SECONDS, null, plugin), RangeError);
});

test("a plugin's error costs only its own box", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const broken = counter(1), fine = counter(2);
    broken.getText = () => { throw new Error("plugin"); };
    boxes.addInfoBox(broken);
    boxes.addInfoBox(fine);
    assert.equal(draw(groups()[0]).images.length, 1);
    draw(groups()[0]);
    assert.equal(errors.mock.callCount(), 1, "said once");
    const last = counter(3);
    boxes.addInfoBox(last);
    broken.render = () => (boxes.removeInfoBox(broken), false);
    assert.equal(draw(groups()[0]).images.length, 2, "one that removes itself as it is drawn hides no other");
    boxes.addInfoBox(broken);
    broken.cull = () => (boxes.removeInfoBox(broken), true);
    boxes.cull();
    assert.deepEqual(boxes.getInfoBoxes(), [fine, last], "nor takes one with it");
    boxes.removeInfoBox(last);
    boxes.addInfoBox(broken);
    broken.cull = () => { throw new Error("plugin"); };
    boxes.cull();
    assert.deepEqual(boxes.getInfoBoxes(), [fine]);
});

test("the box under the mouse has its tooltip and its right-click entries", () => {
    const first = counter(1), second = counter(2), entry = new OverlayMenuEntry(MenuAction.RUNELITE_INFOBOX, "Reset", "Second");
    second.setTooltip("Two");
    second.getMenuEntries().push(entry);
    boxes.addInfoBox(first);
    boxes.addInfoBox(second);
    const [group] = groups();
    const shown = () => (draw(group), tooltips.endFrame(), tooltips.getTooltips().map(({ text }) => text));
    const options = () => group.menuEntries().map(({ option }) => option);
    draw(group);
    mouse = [100 + 2 * 36, 50];
    assert.deepEqual([shown(), options()], [["Two"], ["Reset", "Detach", "Flip"]]);
    mouse = [100 + 2 * 35, 50];
    assert.deepEqual([shown(), options()], [[], []], "the gap");
    mouse = [100 + 2 * 36, 50];
    draw(group);
    menuOpen = true;
    for (const at of [0, 100]) {
        mouse = [at, 50];
        draw(group);
    }
    assert.deepEqual(options(), ["Reset", "Detach", "Flip"], "an open menu keeps its box");

    const clicked: unknown[] = [];
    bus.subscribe(InfoBoxMenuClicked, (event) => clicked.push(event.getEntry(), event.getInfoBox()));
    const plain: unknown[] = [];
    group.postMenuClicked = (entry) => plain.push(entry);
    const rows = group.menuEntries();
    boxes.removeInfoBox(second);
    rows[0].onClick();
    assert.deepEqual([clicked, rows[0].type, plain], [[entry, second], MenuAction.RUNELITE_INFOBOX, [entry]]);
    entry.callback = () => clicked.push("ran");
    rows[0].onClick();
    assert.deepEqual([clicked.slice(2), plain.length], [[entry, second, "ran"], 1], "an entry of its own instead of the overlay's event");
});

test("a player can detach, flip and merge groups, which is saved", () => {
    const mine = counter(1), same = counter(2), other = counter(3, new OtherPlugin());
    for (const box of [mine, same, other]) boxes.addInfoBox(box);
    const over = (group: InfoBoxOverlay, at: number) => {
        draw(group);
        mouse = [100 + 72 * at, 50];
        draw(group);
    };
    assert.deepEqual([mine.getName(), other.getName()], ["testplugin_InfoBox", "other_InfoBox"]);
    over(groups()[0], 1);
    click(groups()[0], "Detach");
    const [rest, detached] = groups();
    assert.deepEqual([rest.getInfoBoxes(), detached.getInfoBoxes()], [[other], [mine, same]], "all of that name");
    assert.equal(config.getConfiguration("infoboxlayer", "testplugin_InfoBox"), detached.getName());

    over(detached, 0);
    assert.deepEqual(detached.menuEntries().map(({ option }) => option), ["Detach", "Flip", "Delete"]);
    click(detached, "Flip");
    assert.deepEqual(draw(detached).images.map(({ x, y }) => [x, y]), [[7, 12], [7, 48]]);
    assert.equal(config.getConfiguration("infoboxoverlay", `orient_${detached.getName()}`), "VERTICAL");

    // As after a restart.
    const again = new OverlayManager(() => true);
    const after = new InfoBoxManager({ isMenuOpen: () => false, getMouseCanvasPosition: () => new Point(-1, -1) }, new EventBus(), again, config, tooltips);
    const back = counter(4);
    after.addInfoBox(back);
    const [restored] = again.widgetOverlays() as unknown as InfoBoxOverlay[];
    assert.equal(restored.getName(), detached.getName());
    after.addInfoBox(counter(5));
    assert.deepEqual(draw(restored).images.map(({ x, y }) => [x, y]), [[7, 12], [7, 48]]);

    over(detached, 0);
    click(detached, "Delete");
    assert.deepEqual(groups().map((group) => group.getInfoBoxes()), [[other, mine, same]]);
    assert.deepEqual([config.getConfiguration("infoboxlayer", "testplugin_InfoBox"), config.getConfiguration("infoboxoverlay", `orient_${detached.getName()}`)], [undefined, undefined]);

    config.setConfiguration("infoboxlayer", "other_InfoBox", "mine");
    bus.post(new ProfileChanged());
    assert.deepEqual(groups().map((group) => [group.getName(), group.getInfoBoxes().length]).sort(), [["InfoBoxOverlay", 2], ["mine", 1]], "another profile has its own groups");
});

test("an overlay's entry runs its callback, or is an event", () => {
    const clicked: OverlayMenuClicked[] = [];
    const manager = new OverlayManager(() => true, (entry, overlay) => clicked.push(new OverlayMenuClicked(entry, overlay)));
    const overlay = new (class extends OverlayPanel {})("panel");
    manager.add(overlay);
    let ran = 0;
    overlay.addMenuEntry(MenuAction.RUNELITE_OVERLAY_CONFIG, "Configure", "Panel", () => ran++);
    const reset = overlay.addMenuEntry(MenuAction.RUNELITE_OVERLAY, "Reset", "Panel");
    for (const row of overlay.menuEntries()) row.onClick();
    assert.deepEqual([ran, clicked.length, clicked[0].getEntry() === reset, clicked[0].getOverlay() === overlay], [1, 1, true, true]);
    assert.deepEqual([reset.getMenuAction(), reset.getOption(), reset.getTarget()], [MenuAction.RUNELITE_OVERLAY, "Reset", "Panel"]);
    overlay.removeMenuEntry(MenuAction.RUNELITE_OVERLAY, "Reset", "Other");
    assert.equal(overlay.getMenuEntries().length, 2);
    overlay.removeMenuEntry(MenuAction.RUNELITE_OVERLAY, "Reset", "Panel");
    assert.deepEqual(overlay.menuEntries().map(({ option }) => option), ["Configure"]);
});

test("a tooltip added while rendering shows for that frame", () => {
    const overlay = new TooltipOverlay(tooltips, () => ({ x: 1, y: 1 }));
    tooltips.add(() => ({ text: "source" }));
    const frame = (...added: string[]) => {
        tooltips.clear();
        for (const text of added) tooltips.add(new Tooltip(text));
        const signature = overlay.signature();
        return signature && JSON.parse(signature)[3];
    };
    assert.deepEqual(frame("one", "two"), ["source", "one", "two"]);
    tooltips.addFront(new Tooltip("late"));
    assert.deepEqual(frame(), ["source"]);
    tooltips.add(new Tooltip("last"));
    tooltips.addFront(new Tooltip("first"));
    tooltips.ignoring(() => tooltips.add(new Tooltip("the same overlay again")));
    overlay.signature();
    assert.deepEqual(tooltips.getTooltips().map(({ text }) => text), ["source", "first", "last"]);

    // Drawn with fonts the signature wasn't measured with: rendered again, with the tooltips it has.
    const again = new (class extends OverlayPanel {
        override render() { tooltipManager.add(new Tooltip("once")); return null; }
    })("again");
    tooltipManager.clear();
    again.signature();
    again.draw({ renderer: {}, fontLoader: () => undefined, overlayTextScale: () => ({ x: 3, y: 3 }), place: () => undefined } as never);
    tooltipManager.endFrame();
    assert.deepEqual(tooltipManager.getTooltips().map(({ text }) => text), ["once"]);
    tooltipManager.clear();
    tooltipManager.endFrame();
});

/** One picture of 2 by 1 pixels at (1, 2) in a sprite of 4 by 5: a red one, and one that is transparent. */
const SPRITE = Int8Array.from([0, 1, 0, 0xff, 0, 0, 0, 4, 0, 5, 1, 0, 1, 0, 2, 0, 2, 0, 1, 0, 1]);

function spriteClient() {
    const files = new Map([[10, SPRITE]]);
    const index = { getFile: (id: number, file: number) => (file === 0 && files.has(id) ? { data: files.get(id) } : undefined) };
    const engine: any = { widgetManager: { invalidateAll: () => void engine.redrawn++ }, redrawn: 0 };
    return { engine, index, api: new ClientImpl(engine), load: () => (engine.cacheSystem = { getIndex: () => index }) };
}

test("SpriteManager gives the game's pictures, once the cache is there", (t) => {
    const warnings = t.mock.method(console, "warn", () => {});
    const { api, load } = spriteClient(), thread = new ClientThread();
    const sprites = new SpriteManager(api, thread, boxes);
    const heard: unknown[] = [], box = counter(1);
    boxes.addInfoBox(box);
    assert.equal(sprites.getSprite(10, 0), null);
    sprites.getSpriteAsync(10, 0, (image) => heard.push(image));
    sprites.getSpriteAsync(10, 0, box);
    thread.runInvokes();
    assert.deepEqual(heard, []);
    load();
    thread.runInvokes();
    const image = sprites.getSprite(10, 0) as any;
    assert.ok(heard.length === 1 && heard[0] === image && box.scaledImage === image, "everyone has the same image");
    assert.deepEqual([image.width, image.height, [...image.data]], [2, 1, [255, 0, 0, 255, 0, 0, 0, 0]]);
    sprites.getSpriteAsync(11, 0, () => assert.fail());
    thread.runInvokes();
    assert.deepEqual([warnings.mock.callCount(), sprites.getSprite(10, 1), sprites.getSprite(-1, 0)], [1, null, null]);

    const [pixels] = api.getSprites(api.getIndexSprites(), 10, 0)!;
    assert.deepEqual([pixels.getWidth(), pixels.getHeight(), pixels.getMaxWidth(), pixels.getMaxHeight(), pixels.getOffsetX(), pixels.getOffsetY()], [2, 1, 4, 5, 1, 2]);
    assert.deepEqual([...pixels.getPixels()], [0xffff0000 | 0, 0]);
    const clear = canvas(1, 1);
    clear.data.set([9, 9, 9, 0]);
    assert.deepEqual([...ImageUtil.getImageSpritePixels(clear).getPixels()], [0]);
    assert.deepEqual([api.getSprites(null, 10, 0), api.getSprites(api.getIndexSprites(), 10, 1), api.getSprites(api.getIndexSprites(), 11, 0)], [null, null, null]);
});

test("a sprite override is drawn in place of the game's sprite until it is removed", () => {
    const { api, engine, index, load } = spriteClient();
    load();
    const textures = new Map<string, any>();
    const cache = new TextureCache({
        textures, getTexture: (key: string) => textures.get(key), deleteTexture: (key: string) => textures.delete(key),
        createTextureFromCanvas: (key: string, from: any) => (textures.set(key, { from, w: from.width }), textures.get(key)),
    } as never, index as never);
    const own = cache.getSpriteById(10) as any;
    assert.equal(own.w, 4);
    let changes = 0;
    const stop = onSpriteOverridesChanged(() => changes++);
    const overrides = api.getSpriteOverrides();
    const image = canvas(7, 7);
    overrides.set(10, ImageUtil.getImageSpritePixels(image));
    assert.deepEqual([(cache.getSpriteById(10) as any).from, (cache.peekSpriteById(10) as any).from, changes], [image, image, 1]);
    assert.ok(api.getSpriteOverrides().has(10) && overrides.get(10)!.toBufferedImage() === image);

    const late = asyncBufferedImage(1, 1);
    overrides.set(10, ImageUtil.getImageSpritePixels(late));
    assert.equal(cache.getSpriteById(10), own, "the game's until it has loaded");
    Object.assign(late, { width: 3, height: 3 });
    late.loaded();
    assert.equal((cache.getSpriteById(10) as any).w, 3);
    for (let i = 0; i < 5; i++) {
        overrides.set(10, { toBufferedImage: () => image } as never);
        assert.equal((cache.getSpriteById(10) as any).from, image, "also a plugin's own kind of picture");
    }
    assert.equal(textures.size, 2, "one texture for the game's and one for the override");
    const gone = asyncBufferedImage(1, 1);
    overrides.set(10, ImageUtil.getImageSpritePixels(gone));
    overrides.delete(10);
    gone.loaded();
    assert.equal(getSpriteOverride(10), undefined);
    cache.getSpriteById(10);
    assert.equal(textures.size, 1);
    overrides.set(10, api.getSprites(api.getIndexSprites(), 10, 0)![0]);
    assert.deepEqual([getSpriteOverride(10)!.canvas.width, (getSpriteOverride(10)!.canvas as any).drawn[0].slice(1)], [4, [1, 2]], "one of the game's keeps its edge");
    overrides.set(-300, ImageUtil.getImageSpritePixels(image));
    overrides.clear();
    assert.deepEqual([getSpriteOverride(10), getSpriteOverride(-300), overrides.size], [undefined, undefined, 0]);
    stop();
    api.getWidgetSpriteCache().reset();
    assert.equal(engine.redrawn, 1);
});

test("SpriteManager adds and removes a plugin's override files", () => {
    const loading: any[] = [];
    (globalThis as any).Image = class extends Canvas { constructor() { super(); loading.push(this); } };
    const { api } = spriteClient(), thread = new ClientThread();
    const sprites = new SpriteManager(api, thread, boxes), override = { getSpriteId: () => -301, getFileName: () => "tab.png" };
    sprites.addSpriteOverrides([override]);
    thread.runInvokes();
    assert.equal(loading[0].src, "tab.png");
    Object.assign(loading[0], { naturalWidth: 6, naturalHeight: 4 }).onload();
    assert.equal(getSpriteOverride(-301)!.canvas.width, 6);
    sprites.removeSpriteOverrides([override]);
    thread.runInvokes();
    assert.equal(getSpriteOverride(-301), undefined);
});

test("a pie fills from the top, anticlockwise", () => {
    const pie = new ProgressPieComponent(), graphics = new RecordingGraphics2D(font);
    pie.setDiameter(20);
    pie.setPosition({ x: 50, y: 50 });
    pie.setFill(Color.RED);
    pie.setBorder(Color.BLACK, 2);
    pie.setProgress(0.25);
    assert.deepEqual(pie.render(graphics), { width: 20, height: 20 });
    const [fill, border] = graphics.shapes;
    const bounds = (shape: any) => { const { x, y, width, height } = shape.getBounds(); return [x, y, width, height].map(Math.round); };
    assert.deepEqual([fill.kind, fill.color, bounds(fill.shape)], ["fill", Color.RED.getRGB() >>> 0, [40, 40, 10, 10]], "the top left quarter");
    assert.deepEqual([border.kind, border.strokeWidth, bounds(border.shape)], ["draw", 2, [40, 40, 20, 20]]);
    pie.setProgress(-0.25);
    pie.render(graphics);
    assert.deepEqual(bounds(graphics.shapes[2].shape), [50, 40, 10, 10]);
    pie.setProgress(0);
    pie.render(graphics);
    assert.equal(graphics.shapes.length, 5, "nothing to fill");
});

test("the client provides them and keeps them going", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
        require.extensions[extension] = (module: any) => { module.exports = ""; };
    }
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const client: any = {
        loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} }, redrawn: 0,
    };
    const runeLite = RuneLite.start(client, false);
    client.worldViewManager = { getWorldViews: () => [] };
    client.widgetManager = { invalidateAll: () => void client.redrawn++ };
    const injector = (runeLite as any).pluginManager.getInjector(), manager = injector.get(InfoBoxManager) as InfoBoxManager;
    assert.ok(injector.get(SpriteManager) instanceof SpriteManager);
    const done = counter(1);
    done.cull = () => true;
    manager.addInfoBox(done);
    runeLite.postClientTick();
    assert.deepEqual(manager.getInfoBoxes(), []);

    new ClientImpl(client).getSpriteOverrides().set(-302, ImageUtil.getImageSpritePixels(canvas(1, 1)));
    assert.equal(client.redrawn, 1);
    new ClientImpl(client).getSpriteOverrides().delete(-302);

    tooltipManager.add(new Tooltip("not drawn"));
    runeLite.postBeforeRender();
    tooltipManager.endFrame();
    assert.deepEqual(tooltipManager.getTooltips(), []);

    const overlay = new (class extends Overlay {
        constructor() { super("test"); }
        render(_graphics: Graphics2D): Dimension | null { return null; }
    })();
    const places = runeLite.overlayRenderer as any;
    runeLite.configManager.setConfiguration("runelite", "panel_preferredPosition", "TOP_RIGHT");
    assert.equal(places.load({ movable: { name: "panel" } }).position, "TOP_RIGHT");
    runeLite.configManager.setConfiguration("runelite", "panel_preferredPosition", "BOTTOM_LEFT");
    runeLite.eventBus.post(new ProfileChanged());
    assert.equal(places.load({ movable: { name: "panel" } }).position, "BOTTOM_LEFT", "another profile has other places");

    const clicked: string[] = [];
    runeLite.eventBus.subscribe(OverlayMenuClicked, (event) => clicked.push(event.getEntry().getOption()));
    runeLite.overlayManager.add(overlay);
    overlay.addMenuEntry(MenuAction.RUNELITE_OVERLAY, "Reset", "Test");
    overlay.menuEntries()[0].onClick();
    assert.deepEqual(clicked, ["Reset"]);
});
