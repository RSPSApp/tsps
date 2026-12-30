import assert from "node:assert/strict";
import { test } from "node:test";


// The interface's texture cache hangs off the canvas the widgets are drawn to, which is not the
// scene canvas. Dropping a minimap picture or a world map tile has to free its texture there.

// The client imports shaders and images the browser bundler would inline.
async function load() {
    (globalThis as any).self = globalThis;
    const { readFileSync } = await import("node:fs");
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".png", ".jpg", ".webp"]) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = await import("../game/OsrsClient");
    const { WorldMapController } = await import("../game/worldMap/WorldMapController");
    return { OsrsClient, WorldMapController };
}

function textureCache() {
    const freed: string[] = [];
    return {
        freed,
        evictUrl: (url: string) => freed.push(url),
        evictTextureKey: (key: string) => freed.push(key),
    };
}

/** A renderer as the client has it in game, and one with no widget canvas. */
function renderers() {
    const widgets = textureCache();
    const scene = textureCache();
    return [
        {
            label: "separate widget canvas",
            renderer: { canvas: {}, getWidgetsGLCanvas: () => ({ __textureCache: widgets }) },
            cache: widgets,
        },
        { label: "no widget canvas", renderer: { canvas: { __textureCache: scene } }, cache: scene },
    ];
}

test("a dropped minimap picture frees its texture", async () => {
    const { OsrsClient } = await load();
    for (const { label, renderer, cache } of renderers()) {
        const client: any = Object.create(OsrsClient.prototype);
        client.renderer = renderer;
        const url = URL.createObjectURL(new Blob(["minimap"]));
        client.releaseMinimapImageUrl(url);
        assert.deepEqual(cache.freed, [url], label);
    }
});

test("cleared world map tiles free their textures", async () => {
    const { WorldMapController } = await load();
    for (const { label, renderer, cache } of renderers()) {
        const controller = new WorldMapController({
            getRenderer: () => renderer,
            getCs2Vm: () => undefined,
            getWidgetManager: () => undefined,
            clearHostRenderCaches: () => {},
        } as any);
        controller.worldMapImageTiles.set(1, { key: "worldmap:1", bytes: 4 } as any);
        controller.clearWorldMapImages();
        assert.deepEqual(cache.freed, ["worldmap:1"], label);
    }
});

/** The real texture cache over a stub GL, with images that load only when the test says so. */
async function realCache() {
    await load();
    const { TextureCache } = await import("../widgets/gl/texture-cache");
    const images: any[] = [];
    const globals = globalThis as any;
    const saved = { Image: globals.Image, document: globals.document };
    globals.Image = class { width = 1; height = 1; constructor() { images.push(this); } };
    globals.document = { createElement: () => ({ getContext: () => ({ drawImage: () => {} }) }) };
    const textures = new Set<string>();
    const cache: any = new TextureCache({
        getTexture: (key: string) => (textures.has(key) ? {} : undefined),
        createTextureFromCanvas: (key: string) => textures.add(key),
        deleteTexture: (key: string) => textures.delete(key),
    } as any, {} as any);
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    return { cache, images, textures, settle, restore: () => Object.assign(globals, saved) };
}

test("evicting url textures keeps nothing for them", async () => {
    const { cache, images, textures, settle, restore } = await realCache();
    try {
        for (let i = 0; i < 100; i++) {
            const url = `blob:${i}`;
            cache.getTextureFromUrl(url);
            images[i].onload();
            await settle();
            cache.evictUrl(url);
        }
        cache.evictUrl("blob:never-loaded");
        assert.equal(textures.size, 0);
        for (const [name, value] of Object.entries(cache)) {
            if (value instanceof Map || value instanceof Set) assert.equal(value.size, 0, name);
        }
    } finally {
        restore();
    }
});

test("a load that finishes after its eviction leaves the newer load alone", async () => {
    const { cache, images, textures, settle, restore } = await realCache();
    try {
        cache.getTextureFromUrl("blob:tile");
        cache.evictUrl("blob:tile");
        cache.getTextureFromUrl("blob:tile");
        images[0].onload();
        await settle();
        assert.equal(textures.size, 0);
        assert.equal(cache.getLoadedImage("blob:tile"), undefined);
        cache.getTextureFromUrl("blob:tile");
        assert.equal(images.length, 2, "the newer load is still pending");
        images[1].onload();
        await settle();
        assert.equal(textures.size, 1);
        assert.equal(cache.getLoadedImage("blob:tile"), images[1]);
    } finally {
        restore();
    }
});
