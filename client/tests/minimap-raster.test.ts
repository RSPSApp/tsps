import assert from "node:assert/strict";
import { test } from "node:test";

import { MinimapFloorStore } from "../game/scene/MinimapFloorStore";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { LocModelLoader } from "../rs/config/loctype/LocModelLoader";
import { MinimapImageRenderer } from "../rs/map/MinimapImageRenderer";
import { LocLoadType, SceneBuilder } from "../rs/scene/SceneBuilder";
import { IndexedSprite } from "../rs/sprite/IndexedSprite";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { MinimapRenderer } from "../widgets/gl/MinimapRenderer";
import { MinimapRaster, type MinimapRasterMap } from "../widgets/gl/minimapRaster";

const WHITE = 0xffeeeeee, RED = 0xff0000ee, CLEAR = 0xff010000;
const rgb = (r: number, g: number, b: number) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
const none = { walls: new Uint8Array(), sprites: new Int16Array() };

function solid(baseX: number, color: number, placements: Partial<MinimapRasterMap> = {}): MinimapRasterMap {
    const terrain = new Uint32Array(64 * 64 * 2);
    for (let i = 0; i < terrain.length; i += 2) terrain[i] = color & 0xffffff;
    return { baseX, baseY: 0, size: 64, terrain, ...none, ...placements };
}

function sprite(width: number, height: number, trim = [0, 0, width, height], color = 0xffffff): IndexedSprite {
    const [x, y, w, h] = trim;
    return Object.assign(new IndexedSprite(), { width, height, xOffset: x, yOffset: y, subWidth: w, subHeight: h,
        pixels: new Uint8Array(w * h).fill(1), palette: Int32Array.of(0, color) });
}

const view = (x: number, y: number, zoom: number) =>
    ({ fineX: x * 128, fineY: y * 128, zoom, maskWidth: 152, maskHeight: 152 });
const GROUND = rgb(1, 2, 3);
const painted = (raster: MinimapRaster) => raster.pixels.filter((pixel) => pixel !== GROUND && pixel !== CLEAR).length;

test("neighbouring squares share one edge at every zoom, and an unmoved view is not redrawn", () => {
    const raster = new MinimapRaster(), maps = [solid(0, GROUND), solid(64, rgb(4, 5, 6))];
    for (let zoom = 2; zoom <= 8; zoom += 0.25) {
        for (let i = -8; i <= 8; i++) {
            raster.update(maps, undefined, view(64 + i / 8, 32, zoom));
            const row = [...raster.pixels.subarray(84 * raster.side, 85 * raster.side)];
            const edge = row.indexOf(rgb(4, 5, 6));
            assert.ok(edge > 0 && row.slice(0, edge).every((pixel) => pixel === GROUND) &&
                row.slice(edge, -8).every((pixel) => pixel === rgb(4, 5, 6)), `zoom ${zoom}, offset ${i}/8 has no gap`);
            assert.equal(raster.update(maps, undefined, view(64 + i / 8, 32, zoom)), false);
        }
    }
});

test("a one-pixel wall is whole at every zoom", () => {
    // North edges along a row: the picture used to be shrunk after drawing, which lost about half of them.
    const walls = Uint8Array.from(Array.from({ length: 64 }, (_, x) => [x, 32, 0, 1]).flat());
    const raster = new MinimapRaster(), maps = [solid(0, GROUND, { walls })];
    for (let zoom = 2; zoom <= 8; zoom += 0.25) {
        for (let i = 0; i < 16; i++) {
            raster.update(maps, undefined, view(32, 32 + i / 16, zoom));
            for (let x = 70; x < 98; x++) {
                let count = 0;
                for (let y = 0; y < raster.side; y++) if (raster.pixels[y * raster.side + x] === WHITE) count++;
                assert.equal(count, 1, `zoom ${zoom}, offset ${i}/16, column ${x}`);
            }
        }
    }
});

test("walls on one tile overwrite only their own pixels, in the client's order", () => {
    const at = (walls: number[]) => {
        const raster = new MinimapRaster();
        raster.update([solid(0, GROUND, { walls: Uint8Array.from(walls) })], undefined, view(32, 32, 2));
        const i = 82 * 168 + 84;
        return [0, 1, 168, 169].map((offset) => raster.pixels[i + offset]);
    };
    const corner = [32, 32, 2, 0], diagonal = [32, 32, 9, 5], upperPost = [32, 32, 3, 8];
    assert.deepEqual(at([...upperPost, ...diagonal, ...corner]), [WHITE, WHITE, WHITE, RED]);
    assert.deepEqual(at([...diagonal, ...corner]), [RED, WHITE, WHITE, RED]);
    assert.deepEqual(at([]), [GROUND, GROUND, GROUND, GROUND]);
});

test("a neighbour's copy of a tree stands in for a missing square but cannot bring back a felled one", () => {
    const raster = new MinimapRaster(), atlas = [sprite(8, 8)];
    const west = solid(0, GROUND, { sprites: Int16Array.of(0, 64, 32, 1, 1, 1) });
    const east = solid(64, GROUND, { sprites: Int16Array.of(0, 0, 32, 1, 1, 1) });
    const draw = (...maps: MinimapRasterMap[]) => { raster.update(maps, atlas, view(64, 32, 2)); return painted(raster); };
    assert.equal(draw(west), 16);
    assert.equal(draw(west, east), 16);
    assert.equal(draw(west, { ...east, sprites: new Int16Array() }), 0);
    assert.equal(draw(west, east), 16, "the regrown tree is drawn over the same ground");
});

test("sprites keep their trimmed offset and arrive when the cache has them", () => {
    const raster = new MinimapRaster(), atlas = [sprite(9, 8, [1, 2, 7, 5])];
    const maps = [solid(0, GROUND, { sprites: Int16Array.of(0, 32, 32, 1, 1, 1) })];
    raster.update(maps, undefined, view(32, 32, 4));
    assert.equal(painted(raster), 0);
    assert.ok(raster.update(maps, atlas, view(32, 32, 4)));
    assert.equal(painted(raster), 35);
    const at = [...raster.pixels.keys()].filter((i) => raster.pixels[i] === 0xffffffff);
    const xs = at.map((i) => i % raster.side), ys = at.map((i) => Math.floor(i / raster.side));
    // The tile's west edge is x 84 and its south edge y 84. The 7 x 5 part is centred on the tile,
    // then the whole 9 x 8 frame is drawn from there, one pixel further east and two south.
    assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [84, 90, 81, 85]);
});

test("map icons keep whole interface pixels from the middle of the minimap", () => {
    let quad: number[] = [];
    const gl: any = new Proxy({
        getShaderParameter: () => true, getProgramParameter: () => true,
        createShader: () => ({}), createProgram: () => ({}), createTexture: () => ({}),
        bufferData: (_: number, data: any) => { if (data instanceof Float32Array) quad = [...data]; },
    }, { get: (object: any, key) => object[key] ?? (() => null) });
    const renderer = new MinimapRenderer(gl, new Float32Array(16));
    const place = (fineX: number, fineY: number, yaw: number, scale = 1) => {
        const mask: any = { tex: {}, x: 10, y: 20, width: 152 * scale, height: 152 * scale,
            spriteWidth: 152, spriteHeight: 152, scale, pixelsPerTile: 2 };
        renderer.begin(10 + 76 * scale, 20 + 76 * scale, 76 * scale, yaw, scale, mask);
        quad = [];
        renderer.drawIcon({ tex: {} as any, w: 15, h: 15 }, fineX, fineY);
        return quad.length ? [quad[0], quad[1], quad[4] - quad[0]] : undefined;
    };
    // 200/128 of a tile at 2 px is 3.125 px; the icon's own middle is pixel 7.
    assert.deepEqual(place(200, 200, 0), [10 + 76 + 3 - 7, 20 + 76 - 3 - 7, 15]);
    assert.deepEqual(place(200, 200, 0, 1.5), [10 + 108, 20 + 99, 22.5], "72 and 66 px, to the nearest screen pixel");
    for (let yaw = 0; yaw < 2048; yaw += 31) {
        const [left, top] = place(1000, -700, yaw)!;
        assert.ok(Number.isInteger(left) && Number.isInteger(top), `yaw ${yaw}`);
    }
    assert.equal(place(128 * 41, 0, 0), undefined, "beyond the minimap's 80 px");
});

test("a door build replaces walls, keeps the ground, and a late floor keeps the newer door", () => {
    const store = new MinimapFloorStore(2);
    const placements = (rotation: number) => ({ walls: Uint8Array.of(1, 1, 0, rotation), sprites: new Int16Array() });
    const ground = new Uint32Array(8192), upper = new Uint32Array(8192);
    store.install({ mapX: 50, mapY: 50, minimapTerrain: [ground], minimapPlacements: [placements(0), placements(0)] });
    assert.equal(store.get(50, 50, 1), undefined, "a floor without ground is not ready");
    store.install({ mapX: 50, mapY: 50, minimapTerrain: [], minimapPlacements: [placements(1), placements(1)] });
    assert.equal(store.get(50, 50, 0)!.terrain, ground);
    assert.equal(store.get(50, 50, 0)!.walls[3], 1);
    store.install({ mapX: 50, mapY: 50, minimapTerrain: [undefined, upper], minimapPlacements: [undefined as any, placements(0)] }, true);
    assert.equal(store.get(50, 50, 1)!.terrain, upper);
    assert.equal(store.get(50, 50, 1)!.walls[3], 1);
    store.install({ mapX: 51, mapY: 50, minimapTerrain: [ground], minimapPlacements: [placements(0)] });
    store.get(50, 50, 0);
    store.install({ mapX: 52, mapY: 50, minimapTerrain: [ground], minimapPlacements: [placements(0)] });
    assert.ok(store.get(50, 50, 0), "the square drawn last stays");
    assert.equal(store.get(51, 50, 0), undefined);
});

test("walls and plain ground from the cache match the world map's picture, pixel for pixel", () => {
    const info = loadCacheList(loadCacheInfos()).latest, cache = loadCache(info);
    const factory = getCacheLoaderFactory(info, CacheSystem.fromFiles(info, cache.files));
    const types = factory.getLocTypeLoader();
    const models = new LocModelLoader(types, factory.getModelLoader(), factory.getTextureLoader(),
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
    const builder = new SceneBuilder(info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
        factory.getOverlayTypeLoader(), types, models, cache.xteas);
    const renderer = new MinimapImageRenderer(types, []); // no sprites in either
    for (const [mapX, mapY] of [[50, 50], [48, 52]]) {
        const scene = builder.buildScene(mapX * 64 - 6, mapY * 64 - 6, 76, 76, true, LocLoadType.NO_MODELS);
        for (let level = 0; level < 4; level++) {
            const picture = renderer.renderMinimap(scene, level);
            const floor = { terrain: renderer.renderTerrain(scene, level, 6), ...renderer.collectPlacements(scene, level, 6) };
            const raster = new MinimapRaster();
            // A 240-pixel mask draws a 256-pixel picture: exactly this square at 4 pixels per tile.
            raster.update([{ baseX: 0, baseY: 0, size: 64, ...floor }], undefined,
                { fineX: 4096, fineY: 4096, zoom: 4, maskWidth: 240, maskHeight: 240 });
            assert.equal(raster.side, 256);
            let compared = 0;
            for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
                const pixel = raster.pixels[y * 256 + x];
                const tiles = [level, Math.min(3, level + 1)].map((plane) => scene.tiles[plane][(x >> 2) + 6][63 - (y >> 2) + 6]);
                // The client cuts shaped tiles, and shows the ground under a deck, its own way.
                const special = tiles.some((tile) => tile?.linkedBelow || (tile?.tileModel?.shape ?? 0) > 1);
                if (special && pixel !== WHITE && pixel !== RED) continue;
                compared++;
                // Black and "nothing here" are both black; the client clears to RGB 1.
                const expected = (picture[(y + 24) * 304 + x + 24] & 0xffffff) || 1;
                const actual = ((pixel & 0xff) << 16) | (pixel & 0xff00) | ((pixel >> 16) & 0xff);
                assert.equal(actual || 1, expected, `${mapX},${mapY} floor ${level}, pixel ${x},${y}`);
            }
            assert.ok(compared > 50_000, `${mapX},${mapY} floor ${level}: ${compared} pixels compared`);
        }
    }
});
