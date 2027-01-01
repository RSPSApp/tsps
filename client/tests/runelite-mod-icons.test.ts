import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { clearWorldOverlays, getCustomModIconCanvas, getCustomModIconsRevision, getCustomModIconWidth, loadFromPayload } from "../common/gamemode/GamemodeContentStore";
import { ChatTextMetrics } from "../game/chat/ChatTextMetrics";
import type { OsrsClient } from "../game/OsrsClient";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { ScreenshotTaken } from "../runelite/api/events/ScreenshotTaken";
import { GameState } from "../runelite/api/GameState";
import type { IndexedSprite } from "../runelite/api/IndexedSprite";
import { EventBus } from "../runelite/client/eventbus/EventBus";
import { DrawManager } from "../runelite/client/ui/DrawManager";
import { asyncBufferedImage, type BufferedImage } from "../runelite/client/util/AsyncBufferedImage";
import { ImageCapture } from "../runelite/client/util/ImageCapture";
import { ImageUtil } from "../runelite/client/util/ImageUtil";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { gameFrame } from "../runelite/impl/GameFrame";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

type Rgba = [number, number, number, number];
/** As much of a canvas as these need. It draws an image as it is, from its corner. */
class Canvas {
    width = 0;
    height = 0;
    style = { display: "" };
    data = new Uint8ClampedArray(0);
    parentElement?: { children: Canvas[] };
    getContext() {
        const fit = () => {
            if (this.data.length !== this.width * this.height * 4) this.data = new Uint8ClampedArray(this.width * this.height * 4);
            return this.data;
        };
        return {
            createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
            getImageData: () => ({ data: fit().slice() }),
            putImageData: ({ data }: { data: Uint8ClampedArray }) => fit().set(data),
            fillRect: () => { for (let at = 0; at < fit().length; at += 4) this.data.set([0, 0, 0, 255], at); },
            drawImage: (image: Canvas) => { for (let at = 0; at < fit().length; at += 4) if (image.data[at + 3]) this.data.set(image.data.subarray(at, at + 4), at); },
        };
    }
    toBlob(done: (blob: Blob | null) => void) { done(new Blob([this.data])); }
}
const RED: Rgba = [200, 0, 0, 255], BLACK: Rgba = [0, 0, 0, 255], NONE: Rgba = [0, 0, 0, 0];
const fill = (canvas: object, width: number, height: number, pixels: Rgba[]) => Object.assign(canvas, { width, height, data: Uint8ClampedArray.from(pixels.flat()) }) as unknown as BufferedImage;
const image = (...pixels: Rgba[]) => fill(new Canvas(), pixels.length, 1, pixels);
const drawn = (canvas: HTMLCanvasElement | undefined) => canvas && Array.from({ length: canvas.width * canvas.height }, (_, i) => [...(canvas as unknown as Canvas).data.slice(i * 4, i * 4 + 4)]);

const loaded = fs.existsSync(path.resolve(__dirname, "../../server/caches/caches.json")) ? (() => {
    const info = loadCacheList(loadCacheInfos()).latest;
    return CacheSystem.fromFiles(info, loadCache(info).files);
})() : undefined;
let redrawn = 0;
const osrsClient = { cacheSystem: loaded, widgetManager: { invalidateAll: () => redrawn++ } } as unknown as OsrsClient;
const client = new ClientImpl(osrsClient);
/** Adds one at the end, as plugins do. */
const add = (...icons: (IndexedSprite | null)[]): number => {
    const all = client.getModIcons();
    client.setModIcons([...all, ...icons]);
    return all.length;
};
const worldIcon = (frame: number) => loadFromPayload({ gamemodeId: "x", datasets: [{ key: "customModIcons", rows: [{ frame, width: 2, height: 1, rgba: Buffer.from([...RED, ...RED]).toString("base64") }] }] });

beforeEach(() => {
    (globalThis as any).HTMLCanvasElement = Canvas;
    (globalThis as any).document = { createElement: () => new Canvas() };
    clearWorldOverlays();
    client.setModIcons([]);
    redrawn = 0;
});

test("the cache's icons, and one added to them", { skip: !loaded }, () => {
    const text = new ChatTextMetrics({ getCacheSystem: () => loaded! });
    const width = (icon: number) => text.measureTextWidthOsrsMarkup(`<img=${icon}>`, undefined);
    const stock = client.getModIcons();
    const before = width(0);
    assert.equal(stock[0].getOriginalWidth(), before);
    assert.ok(stock[0].getWidth() > 0 && stock[0].getPixels().length === stock[0].getWidth() * stock[0].getHeight());

    const at = add(ImageUtil.getImageIndexedSprite(image(RED, NONE, BLACK), client));
    assert.equal(at, 256, "after all a world can send");
    assert.deepEqual([width(at), width(0), width(at + 1)], [3, before, 0]);
    assert.deepEqual(drawn(getCustomModIconCanvas(at)), [RED, NONE, BLACK]);
    assert.equal(getCustomModIconCanvas(0), undefined, "the cache's own is drawn as before");
    assert.equal(getCustomModIconCanvas(at), getCustomModIconCanvas(at), "one canvas, which the renderer keeps a texture for");
    assert.equal(redrawn, 1);
});

test("plugins' icons stay with the world's own", () => {
    const first = ImageUtil.getImageIndexedSprite(image(RED), client);
    const at = add(first);
    worldIcon(24);
    assert.equal(client.getModIcons()[24].getOriginalWidth(), 2);
    assert.equal(client.getModIcons()[at], first);
    assert.equal(add(null, ImageUtil.getImageIndexedSprite(image(RED, RED, RED), client)), at + 1);
    assert.deepEqual([24, at, at + 1, at + 2].map(getCustomModIconWidth), [2, 1, undefined, 3]);
    clearWorldOverlays();
    assert.deepEqual([24, at].map(getCustomModIconWidth), [undefined, 1], "another world");

    const over = client.getModIcons();
    over[24] = first;
    client.setModIcons(over.slice(0, at));
    worldIcon(24);
    assert.deepEqual([24, at].map(getCustomModIconWidth), [1, undefined], "in place of the world's, and taken out");
});

test("an icon of an image that is still loading", () => {
    const loading = asyncBufferedImage(2, 1);
    const at = add(ImageUtil.getImageIndexedSprite(loading, client));
    assert.deepEqual([getCustomModIconWidth(at), drawn(getCustomModIconCanvas(at))], [2, [NONE, NONE]]);
    const revision = getCustomModIconsRevision();
    fill(loading, 2, 1, [NONE, RED]);
    loading.loaded();
    assert.deepEqual(drawn(getCustomModIconCanvas(at)), [NONE, RED]);
    assert.ok(getCustomModIconsRevision() > revision && redrawn > 1);
    client.setModIcons([]);
    const after = getCustomModIconsRevision();
    client.getModIcons();
    assert.equal(getCustomModIconsRevision(), after);
});

test("a sprite has whole pixels and 255 colours", () => {
    const sprite = ImageUtil.getImageIndexedSprite(image(RED, [200, 0, 0, 254], RED, BLACK), client);
    assert.deepEqual([[...sprite.getPixels()], [...sprite.getPalette()]], [[1, 0, 1, 2], [0, 0xc80000, 0]]);
    const shades = (count: number) => image(...Array.from({ length: count }, (_, i): Rgba => [i & 255, i >> 8, 1, 255]));
    assert.equal(ImageUtil.getImageIndexedSprite(shades(255), client).getPalette().length, 256);
    assert.throws(() => ImageUtil.getImageIndexedSprite(shades(256), client), /256 different colors/);
});

test("DrawManager gives the next frame once, and tells of every one", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const frames = new DrawManager(), seen: unknown[] = [];
    const every = () => seen.push("frame");
    frames.registerEveryFrameListener(every);
    frames.registerEveryFrameListener(every);
    let taken = 0;
    const draw = () => frames.processDrawComplete(() => (taken++, "image" as never));
    draw();
    assert.deepEqual([seen.splice(0), taken], [["frame"], 0], "no picture that nobody asked for");
    frames.requestNextFrameListener(() => { throw new Error("one plugin's fault"); });
    frames.requestNextFrameListener((frame) => {
        seen.push(frame);
        frames.requestNextFrameListener((next) => seen.push(`next ${next}`));
    });
    draw();
    assert.deepEqual([seen.splice(0), taken, errors.mock.callCount()], [["frame", "image"], 1, 1]);
    frames.unregisterEveryFrameListener(every);
    draw();
    draw();
    assert.deepEqual([seen, taken], [["next image"], 2]);
});

test("a frame is the scene with the canvases over it", () => {
    const layer = (...pixels: Rgba[]) => image(...pixels) as unknown as Canvas;
    const scene = layer(RED, RED, NONE), hidden = layer(BLACK, BLACK, BLACK), ui = layer(NONE, [1, 2, 3, 255], NONE);
    hidden.style.display = "none";
    scene.parentElement = { children: [scene, hidden, {} as Canvas, ui] };
    assert.deepEqual(drawn(gameFrame(scene as never)), [RED, [1, 2, 3, 255], BLACK]);
    assert.equal(gameFrame(new Canvas() as never), undefined);
});

test("ImageCapture downloads, copies and tells of a screenshot", async (t) => {
    t.mock.method(console, "warn", () => {});
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: new Date(2026, 11, 31, 23, 5, 9) });
    const downloads: string[] = [], told: string[] = [], events: ScreenshotTaken[] = [], copies: unknown[] = [];
    (globalThis as any).document = { createElement: () => ({ click() { downloads.push(this.download); } }) };
    (globalThis as any).ClipboardItem = class { constructor(readonly parts: object) {} };
    let canCopy = true;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { write: async (items: unknown[]) => { if (!canCopy) throw new Error("not focused"); copies.push(...items); } } } });
    const bus = new EventBus(), frames = new DrawManager();
    bus.subscribe(ScreenshotTaken, (event) => events.push(event));
    let state = GameState.LOGGED_IN;
    const capture = new ImageCapture({ getGameState: () => state }, { notify: (message: string) => told.push(message) }, frames, bus);
    const shot = image(RED), file = "Collection log (Dragon axe) 2026-12-31_23-05-09.png";
    const take = async (name: string, notify: boolean, copy: boolean) => {
        capture.takeScreenshot("Collection Log", name, true, notify, copy);
        frames.processDrawComplete(() => shot);
        await new Promise((resolve) => setImmediate(resolve));
    };
    await take("Collection log (Dragon axe)", true, false);
    assert.deepEqual([downloads.splice(0), told.splice(0), copies.length], [[file], [`A screenshot was saved to ${file}`], 0]);
    assert.deepEqual([events[0].getPath(), events[0].getScreenshot()], [file, shot]);
    await take("a/b: c", true, true);
    assert.deepEqual([downloads.splice(0), told.splice(0), copies.length], [["a_b_ c 2026-12-31_23-05-09.png"], ["A screenshot was saved and inserted into your clipboard!"], 1]);
    canCopy = false;
    await take("", true, true);
    assert.deepEqual([downloads.splice(0), told.splice(0)], [["2026-12-31_23-05-09.png"], ["A screenshot was saved to 2026-12-31_23-05-09.png"]]);
    await take("quiet", false, false);
    assert.deepEqual([downloads.splice(0).length, told.length, events.length], [1, 0, 4]);
    state = GameState.LOGIN_SCREEN;
    await take("x", true, true);
    assert.deepEqual([downloads, told, events.length], [[], [], 4]);
});
