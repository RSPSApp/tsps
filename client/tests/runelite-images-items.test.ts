import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as ItemID from "@runelite/api/gameval/ItemID";
import { Point } from "@runelite/api/Point";
import { Color } from "@runelite/awt/Color";
import { imageChanged, RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { ItemManager } from "@runelite/client/game/ItemManager";
import { FontManager } from "@runelite/client/ui/FontManager";
import { CanvasTextureCache } from "@runelite/client/ui/overlay/CanvasTextureCache";
import { asyncBufferedImage, type BufferedImage } from "@runelite/client/util/AsyncBufferedImage";
import { ImageUtil } from "@runelite/client/util/ImageUtil";
import { ObjStackability } from "../rs/config/objtype/ObjStackability";
import type { OsrsClient } from "../game/OsrsClient";
import { ObjType } from "../rs/config/objtype/ObjType";
import { PostProcessedObjTypeLoader } from "../rs/config/objtype/ObjTypeLoader";
import { itemComposition } from "../runelite/impl/ClientDefinitions";
import { drawItem, itemIconSource } from "../ui/item/itemIconSource";

// RuneLite's ItemManager, ImageUtil, FontManager and Point, over a canvas that keeps its pixels in an array.

type Rgba = [number, number, number, number];
class Canvas {
    data = new Uint8ClampedArray(0);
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
        const canvas = this;
        // Where a pixel's middle goes: moves, flips, quarter turns and sizes.
        let place = (x: number, y: number) => [x, y];
        const first = (step: typeof place) => {
            const then = place;
            place = (x, y) => then(...(step(x, y) as [number, number]));
        };
        return {
            imageSmoothingEnabled: true,
            translate: (dx: number, dy: number) => first((x, y) => [x + dx, y + dy]),
            scale: (sx: number, sy: number) => first((x, y) => [x * sx, y * sy]),
            rotate: (by: number) => first((x, y) => [x * Math.cos(by) - y * Math.sin(by), x * Math.sin(by) + y * Math.cos(by)]),
            createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
            getImageData: () => ({ width: canvas.width, height: canvas.height, data: canvas.data.slice() }),
            putImageData: ({ data }: { data: Uint8ClampedArray }) => canvas.data.set(data),
            drawImage(image: Canvas, x: number, y: number, width = image.width, height = image.height) {
                if (arguments.length > 3) smoothed.push(this.imageSmoothingEnabled);
                for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
                    const from = (Math.floor((py * image.height) / height) * image.width + Math.floor((px * image.width) / width)) * 4;
                    const [tx, ty] = place(x + px + 0.5, y + py + 0.5).map((at) => Math.floor(at + 1e-9));
                    if (image.data[from + 3] && tx >= 0 && ty >= 0 && tx < canvas.width && ty < canvas.height) canvas.data.set(image.data.subarray(from, from + 4), (ty * canvas.width + tx) * 4);
                }
            },
        };
    }
}

/** These items have no params. */
const NO_PARAMS = {} as OsrsClient;

/** Whether each image drawn at another size was smoothed. */
const smoothed: boolean[] = [];
let loading: { onload(): void; onerror(): void; src: string; naturalWidth: number; naturalHeight: number; pixels: Canvas }[];
beforeEach(() => {
    loading = [];
    (globalThis as any).document = { createElement: () => new Canvas() };
    (globalThis as any).Image = class extends Canvas { constructor() { super(); loading.push(this as never); } };
});

const RED: Rgba = [200, 0, 0, 255], NONE: Rgba = [0, 0, 0, 0];
/** An image from rows of pixels. */
function image(...rows: Rgba[][]): BufferedImage {
    const canvas = new Canvas();
    canvas.width = rows[0].length;
    canvas.height = rows.length;
    canvas.data.set(rows.flat(2));
    return canvas as never;
}
/** Its rows of pixels. */
function pixels(from: BufferedImage): Rgba[][] {
    const { data, width, height } = from as unknown as Canvas;
    return Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)] as Rgba));
}
/** Which pixels are drawn, as rows of # and a dot. */
const shape = (from: BufferedImage) => pixels(from).map((row) => row.map(([, , , alpha]) => (alpha ? "#" : ".")).join(""));

test("ImageUtil changes colours in a copy", () => {
    const source = image([[100, 200, 31, 129], NONE]);
    assert.deepEqual(pixels(ImageUtil.luminanceOffset(source, 100))[0][0], [200, 255, 131, 129]);
    assert.deepEqual(pixels(ImageUtil.luminanceOffset(source, -50))[0][0], [50, 150, 0, 129]);
    assert.deepEqual(pixels(ImageUtil.luminanceScale(source, 0.5))[0][0], [50, 100, 15, 129]);
    assert.deepEqual(pixels(ImageUtil.alphaOffset(source, -100))[0], [[100, 200, 31, 29], NONE]);
    assert.deepEqual(pixels(ImageUtil.alphaScale(source, 0.75))[0], [[100, 200, 31, 96], NONE]);
    assert.deepEqual(pixels(ImageUtil.fillImage(source, new Color(1, 2, 3))), [[[1, 2, 3, 255], NONE]]);
    assert.deepEqual(pixels(ImageUtil.recolorImage(source, new Color(0, 0, 0, 51)))[0][0], [80, 160, 25, 129], "a tint keeps the image's own transparency");
    const [gray] = pixels(ImageUtil.grayscaleImage(source))[0];
    assert.ok(gray[0] === gray[1] && gray[1] === gray[2] && gray[0] > 127 && gray[3] === 129, String(gray));
    assert.deepEqual(pixels(source), [[[100, 200, 31, 129], NONE]], "the source stays as it was");
});

test("ImageUtil changes sizes and shapes", () => {
    const wide = image([RED, NONE, NONE, NONE], [NONE, NONE, NONE, NONE]);
    const size = (from: BufferedImage) => [from.width, from.height];
    assert.deepEqual(size(ImageUtil.resizeImage(wide, 8, 8)), [8, 8]);
    assert.deepEqual(size(ImageUtil.resizeImage(wide, 8, 100, true)), [8, 4]);
    assert.deepEqual(size(ImageUtil.resizeImage(image([RED], [RED]), 100, 8, true)), [4, 8]);
    const canvasOf = (width: number, height: number) => Object.assign(new Canvas(), { width, height }) as never;
    assert.deepEqual(size(ImageUtil.resizeImage(canvasOf(25, 17), 16, 16, true)), [16, 10], "rounded down, as in Java");
    assert.deepEqual(size(ImageUtil.resizeImage(canvasOf(11, 30), 16, 16, true)), [5, 16]);
    assert.deepEqual(size(ImageUtil.resizeImage(canvasOf(100, 1), 16, 16, true)), [16, 1]);
    smoothed.length = 0;
    for (const [width, height] of [[8, 4], [4, 2], [2, 4], [8, 1]]) ImageUtil.resizeImage(wide, width, height);
    assert.deepEqual(smoothed, [false, false, true, true], "enlarged pixels stay sharp");
    assert.deepEqual(shape(ImageUtil.resizeCanvas(wide, 6, 4)), ["......", ".#....", "......", "......"]);
    assert.deepEqual(shape(ImageUtil.flipImage(wide, true, false)), ["...#", "...."]);
    assert.deepEqual(shape(ImageUtil.flipImage(wide, false, true)), ["....", "#..."]);

    assert.deepEqual(shape(ImageUtil.rotateImage(image([RED, RED], [NONE, NONE]), Math.PI / 2)), [".#", ".#"], "clockwise");

    const dot = image([NONE, NONE, NONE], [NONE, RED, NONE], [NONE, NONE, NONE]), blue = new Color(0, 0, 255);
    assert.deepEqual(shape(ImageUtil.outlineImage(dot, blue)), [".#.", "###", ".#."]);
    assert.deepEqual(shape(ImageUtil.outlineImage(dot, blue, true)), ["###", "###", "###"]);
    assert.deepEqual(pixels(ImageUtil.outlineImage(dot, blue))[1], [[0, 0, 255, 255], RED, [0, 0, 255, 255]]);
});

test("an image can be loaded, resized and recoloured before it is there", async () => {
    const icon = ImageUtil.loadImageResource("/icon.png") as ReturnType<typeof asyncBufferedImage>;
    const made = ImageUtil.fillImage(ImageUtil.resizeImage(icon, 2, 2), new Color(1, 2, 3)) as typeof icon;
    const shaped = ImageUtil.resizeImage(icon, 100, 8, true);
    let told = 0;
    made.onLoaded(() => told++);
    assert.deepEqual([loading[0].src, icon.width, made.width, made.isLoaded(), told], ["/icon.png", 1, 2, false, 0]);

    Object.assign(loading[0], { naturalWidth: 1, naturalHeight: 1, width: 1, height: 1 });
    (loading[0] as unknown as Canvas).data.set(RED);
    loading[0].onload();
    assert.deepEqual(pixels(made), [[[1, 2, 3, 255], [1, 2, 3, 255]], [[1, 2, 3, 255], [1, 2, 3, 255]]]);
    assert.deepEqual([icon.isLoaded(), made.isLoaded(), told], [true, true, 1]);
    assert.deepEqual([shaped.width, shaped.height], [8, 8], "its size follows from the picture's");
    made.onLoaded(() => told++);
    assert.equal(told, 1, "later, as in RuneLite");
    await Promise.resolve();
    assert.equal(told, 2);
});

test("an image that still loads has its size, and one plugin's error doesn't stop another's", (t) => {
    const icon = asyncBufferedImage(36, 32), blue = new Color(0, 0, 255);
    const made = [ImageUtil.outlineImage(icon, blue), ImageUtil.rotateImage(icon, 1), ImageUtil.flipImage(icon, true, false), ImageUtil.fillImage(icon, blue)];
    assert.deepEqual(made.map(({ width, height }) => [width, height]), Array(4).fill([36, 32]));
    const errors = t.mock.method(console, "error", () => {});
    const shared = asyncBufferedImage(1, 1);
    shared.onLoaded(() => { throw new Error("plugin A"); });
    const other = ImageUtil.resizeImage(shared, 2, 2) as typeof shared;
    shared.loaded();
    assert.ok(other.isLoaded());
    assert.equal(errors.mock.callCount(), 1);
});

test("an overlay draws an image again when it has loaded", () => {
    const icon = asyncBufferedImage(4, 4);
    const signature = () => {
        const graphics = new RecordingGraphics2D({ stringWidth: () => 0, getHeight: () => 0 });
        graphics.drawImage(icon, 0, 0);
        return graphics.signature();
    };
    const textures = new Map<string, unknown>();
    const renderer = {
        getTexture: (key: string) => textures.get(key), deleteTexture: (key: string) => textures.delete(key),
        createTextureFromCanvas: (key: string) => (textures.set(key, { key }), textures.get(key)),
    };
    const cache = new CanvasTextureCache(8);
    const before = signature(), empty = cache.texture(renderer, icon);
    assert.equal(signature(), before);
    assert.equal(cache.texture(renderer, icon), empty);
    icon.loaded();
    assert.notEqual(signature(), before);
    assert.notEqual(cache.texture(renderer, icon), empty);
    assert.equal(textures.size, 1, "the empty one is deleted");
    imageChanged(icon);
    cache.texture(renderer, icon);
    assert.equal(textures.size, 1);
});

function item(id: number, more: Partial<ObjType> = {}): ObjType {
    return Object.assign(new ObjType(id, { game: "oldschool", revision: 243 } as never), more);
}

const WHIP = 4151, NOTED_WHIP = 4152, WHIP_PLACEHOLDER = 14032, UNKNOWN = 99999;
const items = new Map([
    item(WHIP, { name: "Abyssal whip", note: NOTED_WHIP, placeholder: WHIP_PLACEHOLDER, price: 120001, isTradable: true, model: 5412 }),
    item(NOTED_WHIP, { name: "Abyssal whip", note: WHIP, noteTemplate: 799 }),
    item(WHIP_PLACEHOLDER, { name: "Abyssal whip", placeholder: WHIP, placeholderTemplate: 14401 }),
    item(ItemID.GRACEFUL_HOOD, { name: "Graceful hood" }), item(ItemID.GRACEFUL_HOOD_WORN, { name: "Graceful hood" }),
    item(ItemID.COINS, { name: "Coins", stackability: ObjStackability.ALWAYS }),
].map((type) => [type.id, type]));

function manager(more: { sprite?(...args: unknown[]): BufferedImage | null | undefined; prices?: Map<number, number>; content?(): string; read?(id: number): void } = {}) {
    const thread = new ClientThread();
    const client = { getItemDefinition: (id: number) => (more.read?.(id), itemComposition(NO_PARAMS, items.get(id) ?? item(id, { name: "null" }))) };
    return { thread, items: new ItemManager(client, thread, more.sprite ?? (() => undefined), () => more.prices, more.content ?? (() => ""), more.worn ?? (() => undefined)) };
}

test("an item's definition has what RuneLite's has", () => {
    const whip = itemComposition(NO_PARAMS, items.get(WHIP)!), placeholder = itemComposition(NO_PARAMS, items.get(WHIP_PLACEHOLDER)!);
    assert.deepEqual([whip.getPrice(), whip.getHaPrice(), whip.isTradeable(), whip.getInventoryModel(), whip.getMembersName()], [120001, 72000, true, 5412, "Abyssal whip"]);
    assert.deepEqual([whip.getPlaceholderId(), whip.getPlaceholderTemplateId()], [WHIP_PLACEHOLDER, -1]);
    assert.deepEqual([placeholder.getPlaceholderId(), placeholder.getPlaceholderTemplateId()], [WHIP, 14401]);
    assert.deepEqual(whip.getInventoryActions(), [null, null, null, null, "Drop"]);
    const shift = (more: Partial<ObjType>) => itemComposition(NO_PARAMS, item(1, more)).getShiftClickActionIndex();
    assert.equal(shift({}), 4, "Drop by default");
    assert.equal(shift({ inventoryActions: [null, null, null, null, "Destroy"] }), -1);
    assert.equal(shift({ shiftClickIndex: -1 }), -1);
    assert.equal(shift({ shiftClickIndex: 1, inventoryActions: [null, "Wield", null, null, "Drop"] }), 1);
    assert.equal(shift({ shiftClickIndex: 2 }), -1, "an action it doesn't have");
});

test("ItemManager finds the item behind a note, a placeholder and worn gear, and its price", () => {
    const prices = new Map([[WHIP, 1_500_000], [ItemID.GRACEFUL_HOOD, 7]]);
    const { items: manage } = manager({ prices });
    assert.deepEqual([WHIP, NOTED_WHIP, WHIP_PLACEHOLDER, ItemID.GRACEFUL_HOOD_WORN, UNKNOWN].map((id) => manage.canonicalize(id)),
        [WHIP, WHIP, WHIP, ItemID.GRACEFUL_HOOD, UNKNOWN]);
    assert.deepEqual([WHIP, NOTED_WHIP, ItemID.GRACEFUL_HOOD_WORN, ItemID.COINS, ItemID.PLATINUM, UNKNOWN].map((id) => manage.getItemPrice(id)),
        [1_500_000, 1_500_000, 7, 1, 1000, 0]);
    assert.deepEqual(manage.search("ABYSSAL").map((found) => [found.getId(), found.getName(), found.getPrice()]), [[WHIP, "Abyssal whip", 1_500_000]]);
    assert.equal(manage.getItemComposition(UNKNOWN)?.getName(), "null");
    const { items: early } = manager();
    assert.deepEqual([early.getItemPrice(WHIP), early.search("whip")], [0, []], "prices still loading");
});

test("ItemManager's pictures fill in once the client can draw the item", () => {
    const asked: unknown[] = [];
    let ready = false;
    const { items: manage, thread } = manager({ sprite: (...args) => (asked.push(args), args[0] === -1 ? null : ready ? image([RED, NONE]) : undefined) });
    const whip = manage.getImage(WHIP);
    assert.deepEqual([whip.width, whip.height, whip.isLoaded()], [36, 32, false]);
    assert.equal(manage.getImage(WHIP), whip);
    thread.runInvokes();
    ready = true;
    thread.runInvokes();
    thread.runInvokes();
    assert.ok(whip.isLoaded());
    assert.deepEqual(pixels(whip)[0].slice(0, 2), [RED, NONE]);
    assert.deepEqual(asked.splice(0), Array(3).fill([WHIP, 1, 1, 0x302020, 0]), "asked until it was there, then no more");

    assert.notEqual(manage.getImage(ItemID.COINS, 500, true), manage.getImage(ItemID.COINS, 500));
    assert.deepEqual(asked.splice(0), [[ItemID.COINS, 500, 1, 0x302020, 1], [ItemID.COINS, 500, 1, 0x302020, 0]], "with and without the quantity");
    assert.notEqual(manage.getImage(ItemID.COINS, 5), manage.getImage(ItemID.COINS, 500), "a bigger pile");
    ready = false;
    manage.getImage(-1);
    asked.length = 0;
    thread.runInvokes();
    assert.deepEqual(asked, [], "no use in asking again for an item there isn't");

    const late = manage.getImage(1, 2);
    ready = true;
    for (let id = 0; id < 2040; id++) manage.getImage(id, 9);
    assert.equal(manage.getImage(WHIP), whip, "an overlay can show thousands");
    for (let id = 0; id < 10; id++) manage.getImage(id, 7);
    assert.equal(manage.getImage(WHIP), whip, "the one used longest ago goes first");
    for (let id = 0; id < 2050; id++) manage.getImage(id, 8);
    assert.notEqual(manage.getImage(WHIP), whip, "only the last ones are kept");
    assert.equal(manage.getImage(1, 2), late, "and one that still loads");
    thread.runInvokes();
    assert.ok(late.isLoaded());
});

test("pictures are drawn again when the world's own items arrive", () => {
    let content = "cache", sprite: BufferedImage | undefined = image([RED]), draws = 0;
    const { items: manage, thread } = manager({ sprite: () => (draws++, sprite), content: () => content });
    const drawn = manage.getImage(WHIP), outline = manage.getItemOutline(WHIP, 1, new Color(0, 255, 0));
    manage.refresh();
    assert.equal(draws, 2, "nothing changed yet");
    sprite = undefined;
    const pending = manage.getImage(ItemID.COINS);
    content = "world";
    manage.refresh();
    manage.refresh();
    assert.deepEqual([pixels(drawn)[0][0], pending.isLoaded()], [RED, false], "the old one stays until the new one is there");
    sprite = image([NONE, RED]);
    draws = 0;
    thread.runInvokes();
    assert.equal(draws, 3, "each once");
    assert.deepEqual(pixels(drawn)[0].slice(0, 2), [NONE, RED]);
    assert.deepEqual(shape(outline)[0].slice(0, 4), "#...");
    assert.ok(pending.isLoaded());
    sprite = image([RED]);
    manage.refresh();
    thread.runInvokes();
    assert.deepEqual(pixels(drawn)[0].slice(0, 2), [NONE, RED], "not without a change");
});

test("search reads the definitions once per price table", () => {
    let content = "cache", reads = 0;
    const prices = new Map([[WHIP, 5], [ItemID.GRACEFUL_HOOD, 7]]);
    const more = { prices, content: () => content, read: () => void reads++ };
    const { items: manage } = manager(more);
    const names = (text: string) => manage.search(text).map((found) => found.getName());
    assert.deepEqual([names("w"), names("grace"), names("")], [["Abyssal whip"], ["Graceful hood"], ["Abyssal whip", "Graceful hood"]]);
    assert.equal(reads, 2);
    content = "world";
    names("w");
    assert.equal(reads, 4, "the world's own items");
    more.prices = new Map([[WHIP, 6]]);
    assert.deepEqual([names("hood"), manage.search("whip")[0].getPrice()], [[], 6]);
});

test("search waits for definitions that are still loading", () => {
    let there = false;
    const prices = new Map([[WHIP, 5]]);
    const early = new ItemManager({ getItemDefinition: (id) => (there ? itemComposition(NO_PARAMS, items.get(id)!) : null) }, new ClientThread(),
        () => undefined, () => prices, () => "");
    assert.deepEqual(early.search("whip"), []);
    there = true;
    assert.equal(early.search("whip").length, 1);
});

test("a members item keeps its name on a free world", () => {
    const base = new Map([[1, item(1, { name: "Whip", isMembers: true, note: 2 })], [2, item(2, { note: 1, noteTemplate: 3 })],
        [3, item(3)], [4, item(4, { name: "Bread" })]]);
    const loader = new PostProcessedObjTypeLoader({ load: (id: number) => base.get(id)!, getCount: () => 5, clearCache() {} } as never);
    PostProcessedObjTypeLoader.membersWorld = false;
    try {
        const names = [1, 2, 4].map((id) => itemComposition(NO_PARAMS, loader.load(id))).map((found) => [found.getName(), found.getMembersName()]);
        assert.deepEqual(names, [["Members object", "Whip"], ["Members object", "Whip"], ["Bread", "Bread"]]);
        const found = new ItemManager({ getItemDefinition: (id) => itemComposition(NO_PARAMS, loader.load(id)) }, new ClientThread(), () => undefined, () => new Map([[1, 5]]), () => "", () => undefined);
        assert.deepEqual(found.search("whip").map((price) => price.getName()), ["Whip"]);
    } finally {
        PostProcessedObjTypeLoader.membersWorld = true;
    }
});

test("an item's outline is only the line around it", () => {
    const sprite = image([NONE, NONE, NONE, NONE], [NONE, RED, RED, NONE], [NONE, NONE, NONE, NONE]);
    const { items: manage } = manager({ sprite: (_id, _quantity, _outline, shadow) => (assert.equal(shadow, 0), sprite) });
    const outline = manage.getItemOutline(WHIP, 1, new Color(0, 255, 0));
    assert.deepEqual(shape(outline).slice(0, 4).map((row) => row.slice(0, 5)), [".##..", "#..#.", ".##..", "....."]);
    assert.deepEqual(pixels(outline)[0][1], [0, 255, 0, 255]);
    assert.equal(manage.getItemOutline(WHIP, 1, new Color(0, 255, 0)), outline);
    assert.notEqual(manage.getItemOutline(WHIP, 1, new Color(255, 0, 0)), outline);
});

test("a renderer has one icon renderer, once its loaders are there", () => {
    const host: any = { osrsClient: {} };
    assert.equal(itemIconSource(undefined), undefined);
    assert.equal(itemIconSource(host), undefined);
    Object.assign(host.osrsClient, { objTypeLoader: {}, modelLoader: {}, textureLoader: {} });
    assert.ok(itemIconSource(host));
    assert.equal(itemIconSource(host), host.itemIconRenderer);

    let drawn: unknown;
    host.itemIconRenderer = { renderToCanvas: () => drawn };
    const draw = (load: () => object) => (host.osrsClient.objTypeLoader = { load }, drawItem(host, WHIP, 1, {}));
    assert.equal(draw(() => ({ model: 5412 })), undefined, "its model is still loading");
    assert.equal(draw(() => { throw new Error("the group is not here yet"); }), undefined);
    assert.equal(draw(() => ({ model: 0 })), null, "there is nothing to wait for");
    drawn = {};
    assert.equal(draw(() => assert.fail("not needed")), drawn);
    assert.equal(drawItem(undefined, WHIP, 1, {}), undefined);
});

test("fonts and points", () => {
    const fonts = [FontManager.getRunescapeFont(), FontManager.getRunescapeSmallFont(), FontManager.getRunescapeBoldFont()];
    assert.deepEqual([new Set(fonts.map(({ id }) => id)).size, fonts.map(({ scale }) => scale)], [3, [1, 1, 1]]);
    assert.deepEqual(FontManager.getDefaultFont(), fonts[0]);
    const point = new Point(3, 4);
    assert.deepEqual([point.getX(), point.getY(), point.distanceTo({ x: 0, y: 0 }), point.distanceTo({ x: 4, y: 5 })], [3, 4, 5, 1]);
    assert.deepEqual([point.equals(new Point(3, 4)), point.equals(new Point(4, 3)), point.equals(null)], [true, false, false]);
});

test("a plugin is given the client's own ItemManager", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
        require.extensions[extension] = (module: any) => { module.exports = ""; };
    }
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const asked: unknown[] = [];
    const client: any = {
        loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} }, objTypeLoader: { load: (id: number) => items.get(id) },
        renderer: { itemIconRenderer: { renderToCanvas: (...args: unknown[]) => (asked.push(args), image([RED])) } },
    };
    client.renderer.osrsClient = client;
    const runeLite = RuneLite.start(client, false);
    const manage = (runeLite as any).pluginManager.getInjector().get(ItemManager) as ItemManager;
    assert.equal(manage.getItemComposition(WHIP)?.getName(), "Abyssal whip");
    assert.ok(manage.getImage(WHIP, 5, true).isLoaded());
    assert.deepEqual(asked, [[WHIP, 5, { outline: 1, shadow: 0x302020, quantityMode: 1 }]]);
    const { CustomItemRegistry } = await import("../custom/items/CustomItemRegistry");
    CustomItemRegistry.replaceAll([]);
    Object.assign(client, { worldViewManager: { getWorldViews: () => [] } });
    runeLite.postClientTick();
    assert.equal(asked.length, 2, "the world's items came");
});
