import assert from "node:assert/strict";

import { TextureCache } from "../widgets/gl/texture-cache";

// The minimap used to decode and upload every new map icon inside one draw (37 ms after a map
// load in the phone trace). It now peeks at cached textures, queues missing ids, and the overlay
// warms a small slice each frame.

const textures = new Map<string, any>();
const created: number[] = [];
const glr: any = {
    textures,
    getTexture: (key: string) => textures.get(key),
    createTextureFromCanvas: (key: string) => {
        const tex = { tex: {} as WebGLTexture, w: 7, h: 7 };
        textures.set(key, tex);
        return tex;
    },
};
const cache = new TextureCache(glr, {} as any);
const sprite = { tex: {} as WebGLTexture, w: 7, h: 7 };
textures.set("spr:10", sprite);
assert.equal(cache.peekSpriteById(10), sprite, "a cached sprite is returned immediately");
assert.equal(cache.warmPendingSprites(), false, "nothing was queued for an already-cached sprite");

let now = 0;
const originalNow = performance.now;
Object.defineProperty(performance, "now", { configurable: true, value: () => now });
cache.getSpriteById = (id: number) => {
    created.push(id);
    now += 3; // every attempted sprite takes 3 ms of the frame budget
    const key = `spr:${id}`;
    if (id === 99) return undefined; // missing from the cache
    const tex = { tex: {} as WebGLTexture, w: 7, h: 7 };
    textures.set(key, tex);
    return tex;
};
try {
    assert.equal(cache.peekSpriteById(20), undefined, "an uncached sprite is not created in the draw");
    assert.equal(cache.peekSpriteById(20), undefined, "peeking again keeps it queued once");
    assert.equal(cache.peekSpriteById(99), undefined, "a missing sprite is queued too");
    assert.equal(cache.peekSpriteById(21), undefined);
    assert.deepEqual(created, [], "peeking never creates textures");

    now = 0;
    assert.equal(cache.warmPendingSprites(2), true, "a frame warms at least one sprite");
    assert.deepEqual(created, [20], "and stops once the budget is spent");

    now = 10;
    assert.equal(cache.warmPendingSprites(2), false, "a frame that only attempts a missing sprite creates nothing");
    assert.deepEqual(created, [20, 99], "the missing sprite is attempted and dropped, not retried forever");

    now = 20;
    assert.equal(cache.warmPendingSprites(2), true, "the last queued sprite is warmed");
    assert.deepEqual(created, [20, 99, 21]);

    now = 30;
    assert.equal(cache.warmPendingSprites(2), false, "an empty queue costs nothing");
    assert.equal(cache.peekSpriteById(20)!.w, 7, "a warmed sprite is returned immediately next time");
} finally {
    Object.defineProperty(performance, "now", { configurable: true, value: originalNow });
}

console.log("minimap sprite warming: ok");
