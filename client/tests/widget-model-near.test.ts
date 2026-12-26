import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { Model2DRenderer } from "../ui/model/Model2DRenderer";

// The smoke overlay (smokeoverlay 313, opened in the Smoke Dungeon and the Smoke Devil Dungeon) is
// model 29229 with animation 1921: a sheet 30 units deep that script 872 draws at zooms from 64 (a
// view 334 high) down to 4 (1500 high), so 34-94 units from the camera. Interface models have no
// 50-unit near cut (the scene\'s): cut at 50, the sheet vanished whole on any view over ~1000 high,
// leaving only the overlay\'s grey gradient.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const renderer: any = new Model2DRenderer(
    factory.getObjTypeLoader(),
    factory.getModelLoader(),
    factory.getTextureLoader(),
    factory.getSeqTypeLoader(),
    factory.getSeqFrameLoader(),
    undefined as any,
);

/** A canvas stand-in for node: the renderer only sizes it and puts the pixels in. */
function canvas(): any {
    const surface: any = {
        width: 0,
        height: 0,
        getContext: () => ({
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData(image: { data: Uint8ClampedArray }) { surface.pixels = image.data.slice(); },
        }),
    };
    return surface;
}
(globalThis as any).document = { createElement: () => canvas() };

const SMOKE_MODEL = 29229;
const SMOKE_SEQ = 1921;
const smoke = factory.getModelLoader().getModel(SMOKE_MODEL)!.light(factory.getTextureLoader(), 64, 768, -50, -10, -50);
const widget = { width: 1600, height: 900 };

/** Script 872\'s zoom for a view `height` high: 64 - sqrt(h - 334) * 60 / sqrt(1166), h in 334-1500. */
function zoomFor(height: number): number {
    const h = Math.min(1500, Math.max(334, height));
    return 64 - Math.floor((Math.floor(Math.sqrt(h - 334)) * 60) / Math.floor(Math.sqrt(1500 - 334)));
}

let previous = 0;
for (const height of [334, 700, 1000, 1310, 1500]) {
    const zoom2d = zoomFor(height);
    const frame = renderer.applySequence(smoke, SMOKE_SEQ, 60);
    const drawn = renderer.renderModelExtents(frame, { xan2d: 0, yan2d: 0, zan2d: 0, zoom2d, offsetX2d: 0, offsetY2d: 0 }, SMOKE_MODEL, canvas(), widget);
    let painted = 0;
    const pixels: Uint8ClampedArray | undefined = drawn?.canvas?.pixels;
    if (pixels) for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) painted++;
    assert.ok(painted > 100000, `a view ${height} high (zoom ${zoom2d}) draws the smoke: ${painted} pixels`);
    assert.ok(painted >= previous, `closer, it covers more (${painted} after ${previous})`);
    previous = painted;
}
console.log("widget-model-near: ok");
