import assert from "node:assert/strict";
import { addSpriteOverride, getSpriteOverride, pushSpriteOverride, removeSpriteOverride, SpriteOverrideTextures } from "../widgets/gl/spriteOverrides";
import { TextureCache } from "../widgets/gl/texture-cache";
import { IndexedSprite } from "../rs/sprite/IndexedSprite";
import { SpriteLoader } from "../rs/sprite/SpriteLoader";

const oldImage = globalThis.Image, oldDocument = globalThis.document;
const oldLoadSprite = SpriteLoader.loadIntoIndexedSprite;
const oldLoadFrames = SpriteLoader.loadIntoIndexedSprites;
(globalThis as any).Image = class {
    naturalWidth = 10; naturalHeight = 10; onload = () => {};
    set src(_url: string) { this.onload(); }
};
(globalThis as any).document = { createElement: () => {
    let data = new Uint8ClampedArray(10 * 10 * 4).fill(255);
    return { width: 0, height: 0, getContext: () => ({
        drawImage() {},
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: (image: ImageData) => { data = new Uint8ClampedArray(image.data); },
        getImageData: () => ({ data }),
    }) };
} };
try {
    addSpriteOverride(1017, "base");
    const base = getSpriteOverride(1017)!.version;
    const releaseSkin = pushSpriteOverride(1017, "skin");
    assert.notEqual(getSpriteOverride(1017)!.version, base);
    releaseSkin();
    assert.equal(getSpriteOverride(1017)!.version, base, "turning a skin off restores the previous sprite override");
    const lower = pushSpriteOverride(1017, "lower");
    const upper = pushSpriteOverride(1017, "upper");
    lower();
    upper();
    assert.equal(getSpriteOverride(1017)!.version, base, "a disabled hidden skin is never revived by another layer's cleanup");
    const release = pushSpriteOverride(1017, "temporary");
    addSpriteOverride(1017, "new owner");
    const next = getSpriteOverride(1017)!.version;
    release(); release();
    assert.equal(getSpriteOverride(1017)!.version, next, "cleanup must preserve a later replacement");
    const textures = new Map<string, unknown>();
    const glr = { textures, getTexture: (key: string) => textures.get(key),
        deleteTexture: (key: string) => textures.delete(key),
        createTextureFromCanvas: (key: string, canvas: unknown) => { textures.set(key, canvas); return canvas; } };
    const cache = new TextureCache(glr as any, {} as any);
    for (let i = 0; i < 20; i++) {
        const release = pushSpriteOverride(1017, `skin-${i}`);
        cache.getSpriteById(1017);
        release();
        cache.getSpriteById(1017);
        assert.equal(textures.size, 1, "repeated UI toggles retain only the current GPU texture per sprite");
    }
    const original = new IndexedSprite();
    original.width = original.subWidth = 5;
    original.height = original.subHeight = 1;
    original.pixels = Uint8Array.of(1, 0, 0, 0, 1);
    original.palette = Int32Array.of(0, 0xffffff);
    SpriteLoader.loadIntoIndexedSprite = () => original;
    const releaseCosmetic = pushSpriteOverride(1017, "opaque skin", { preserveMask: true });
    const mask = cache.getWidgetSpriteMaskById(1017)!;
    assert.equal(mask.width, 5, "an oversized cosmetic sprite cannot change mask size");
    assert.deepEqual(Array.from(mask.xStarts), [1]);
    assert.deepEqual(Array.from(mask.xWidths), [3]);
    releaseCosmetic();
    assert.equal(cache.getWidgetSpriteMaskById(1017)!.width, 10, "normal overrides can still replace a mask");
    // The shared UI pass uses archive/frame keys for the click cross on both renderers.
    SpriteLoader.loadIntoIndexedSprites = () => Array.from({ length: 8 }, () => original);
    const yellow = cache.getSpriteByArchiveFrame(299, 0);
    const red = cache.getSpriteByArchiveFrame(299, 4);
    assert.ok(yellow && red);
    assert.notEqual(yellow, red);
    const releaseYellow = pushSpriteOverride(299, "yellow cross", { frame: 0 });
    const releaseRed = pushSpriteOverride(299, "red cross", { frame: 4 });
    assert.equal(cache.getSpriteByArchiveFrame(299, 0), getSpriteOverride(299, 0)!.canvas);
    assert.equal(cache.getSpriteByArchiveFrame(299, 4), getSpriteOverride(299, 4)!.canvas);
    const stockFrame = cache.getSpriteByArchiveFrame(299, 1);
    assert.notEqual(stockFrame, yellow, "an unthemed frame retains its own cache texture");
    const textureCount = textures.size;
    for (let i = 0; i < 5; i++) {
        const release = pushSpriteOverride(299, `red-${i}`, { frame: 4 });
        assert.equal(cache.getSpriteByArchiveFrame(299, 4), getSpriteOverride(299, 4)!.canvas);
        release();
        assert.equal(cache.getSpriteByArchiveFrame(299, 4), getSpriteOverride(299, 4)!.canvas);
        assert.equal(textures.size, textureCount, "repeated frame overrides release obsolete GPU textures");
    }
    releaseYellow();
    releaseRed();
    assert.equal(cache.getSpriteByArchiveFrame(299, 0), yellow);
    assert.equal(cache.getSpriteByArchiveFrame(299, 4), red);
    assert.equal(cache.getSpriteByArchiveFrame(299, 1), stockFrame);
    assert.equal(textures.size, textureCount - 2);

    const released: Uint8Array[] = [];
    const overlay = new SpriteOverrideTextures(pixels => pixels, texture => released.push(texture));
    const releaseCross = pushSpriteOverride(299, "second frame", { frame: 1 });
    const releaseBar = pushSpriteOverride(2176, "front bar", { healthBarPadding: 1 });
    assert.equal(overlay.get(299), undefined, "a frame override must not replace the first frame");
    const second = overlay.get(299, 1)!;
    assert.equal(second.width, 10);
    assert.equal(overlay.get(299, 1), second, "one GPU upload is shared by repeated draws of the frame");
    assert.equal(overlay.get(2176)?.healthBarPadding, 1);
    releaseCross();
    assert.equal(overlay.get(299, 1), undefined, "the permanent cache frame can be used again");
    assert.deepEqual(released, [second.texture]);
    releaseBar();
    overlay.clear();
    assert.equal(released.length, 2);
} finally {
    removeSpriteOverride(1017);
    SpriteLoader.loadIntoIndexedSprite = oldLoadSprite;
    SpriteLoader.loadIntoIndexedSprites = oldLoadFrames;
    globalThis.Image = oldImage;
    globalThis.document = oldDocument;
}
console.log("Sprite skin cleanup restores previous owners and removes hidden layers passed");
