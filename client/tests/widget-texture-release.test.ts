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
