import assert from "node:assert/strict";
import { IndexedSprite } from "../rs/sprite/IndexedSprite";
import { SpriteLoader } from "../rs/sprite/SpriteLoader";
import { TextureCache, spriteToCanvas } from "../widgets/gl/texture-cache";

let pixels: Uint8ClampedArray;
(globalThis as any).document = {
    createElement: () => ({
        getContext: () => ({
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: (image: ImageData) => { pixels = image.data; },
        }),
    }),
};
const sprite = new IndexedSprite();
Object.assign(sprite, {
    width: 3, subWidth: 3, height: 1, subHeight: 1, xOffset: 0, yOffset: 0,
    pixels: new Uint8Array([0, 1, 1]), palette: new Int32Array([0, 0xaabbcc]),
    alpha: new Uint8Array([255, 96, 255]),
});
const canvas = spriteToCanvas(sprite);
assert.equal(canvas.width, 3, "preserve the source size");
assert.deepEqual([...pixels!], [0, 0, 0, 0, 170, 187, 204, 96, 170, 187, 204, 255],
    "transparent backgrounds and partially transparent smooth edges survive conversion");
sprite.alpha = new Uint8Array(3);
spriteToCanvas(sprite);
assert.equal(pixels![7], 255, "an empty alpha channel falls back to opaque palette colours");

// The minimap places far markers by the trimmed corner, which drawing to a canvas pads away.
const trimmed = Object.assign(new IndexedSprite(), {
    width: 5, height: 4, subWidth: 2, subHeight: 1, xOffset: 3, yOffset: 2,
    pixels: new Uint8Array([1, 1]), palette: new Int32Array([0, 0xffffff]),
});
SpriteLoader.loadIntoIndexedSprites = () => [trimmed];
const stored = new Map<string, any>();
const textures = new TextureCache({
    getTexture: (key: string) => stored.get(key),
    createTextureFromCanvas: (key: string, { width, height }: any) => {
        stored.set(key, { tex: {}, w: width, h: height });
        return stored.get(key);
    },
} as any, { getArchiveId: (name: string) => (name === "mapdots" ? 1 : -1) } as any);
textures.getByNameToken("mapdots,0");
const { w, h, trim } = textures.getByNameToken("mapdots,0")!;
assert.deepEqual({ w, h, trim }, { w: 5, h: 4, trim: { x: 3, y: 2, w: 2, h: 1 } }, "the cached texture keeps its trim");
console.log("sprite canvas alpha: ok");
