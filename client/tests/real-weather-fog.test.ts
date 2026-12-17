import assert from "node:assert/strict";
import { test } from "node:test";
import { CollisionFlag } from "../common/CollisionFlag";
import { weatherFogColor } from "../game/plugins/realweather/WeatherFogOptics";
import { fogBarrierAt } from "../game/plugins/realweather/WeatherFogTerrain";
import { FAR_MIST_SIZE, WeatherMistDistance } from "../game/plugins/realweather/WeatherMistDistance";
import { WeatherMistFluid } from "../game/plugins/realweather/webgl/WeatherMistFluid";
import { OBJECT_TOP_RESOLUTION } from "../render/loader/WeatherObjectTopData";

test("extinction tint reaches the same display color after 117 HD's filmic tone curve", () => {
    for (const clock of [{ night: 0, twilight: 0 }, { night: 1, twilight: 0 }, { night: 0.25, twilight: 1 }]) {
        const display = weatherFogColor(clock, { lighting: true }, false);
        const hdr = weatherFogColor(clock, { lighting: true }, true, 0.6);
        for (let i = 0; i < 3; i++) {
            const x = hdr[i] * 0.6;
            const mapped = ((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)) ** (1 / 2.2);
            assert.ok(Math.abs(mapped - display[i]) < 1e-6);
        }
    }
});

test("shallow fog respects the occupied part of a tile and crosses open water", () => {
    const wall = { getCollisionFlag: () => CollisionFlag.WALL_EAST };
    assert.equal(fogBarrierAt(wall, 0, 0.95, 0.4, 0), 1);
    assert.equal(fogBarrierAt(wall, 0, 0.4, 0.4, 0), 0);

    const width = OBJECT_TOP_RESOLUTION;
    const row = Math.floor(0.5 * width) * width;
    const cells = new Uint32Array([row + Math.floor(0.25 * width), row + Math.floor(0.5 * width)]);
    const basin = {
        getCollisionFlag: () => CollisionFlag.OBJECT,
        weatherObjectTops: {
            width, cells, samples: new Float32Array([-0.35, 0, 0, 0.8, -0.05, 0, 0, -1]),
            terrainWaterTiles: new Uint8Array(),
        },
    };
    assert.equal(fogBarrierAt(basin, 0, 0.25, 0.5, 0), 1);
    assert.equal(fogBarrierAt(basin, 0, 0.5, 0.5, 0), 0);
    assert.equal(fogBarrierAt(basin, 0, 0.99, 0.03, 0), 0);
});

test("shallow mist settles with a clear actor path and accumulated shoulders", () => {
    const grid = 64;
    const fluid = new WeatherMistFluid(grid, 0.5, 12);
    fluid.sync(3200, 3200, (_x, _z, ground, i) => { ground[i + 1] = 1; }, true);
    const rest = fluid.pixels.slice();
    fluid.step(1 / 30, []);
    assert.deepEqual(fluid.pixels, rest);

    for (let i = 0; i < 60; i++) {
        const x = 3196 + i * 0.08;
        fluid.step(1 / 30, [{ x, z: 3200, fromX: x - 0.08, fromZ: 3200, speed: 2.4 }]);
    }
    const density = (x: number, z: number) => fluid.pixels[(z * grid + x) * 4];
    const lane = Array.from({ length: 8 }, (_, i) => density(24 + i, 31));
    const shoulder = Array.from({ length: 8 }, (_, i) => density(24 + i, 29));
    assert.ok(lane.reduce((sum, value) => sum + value, 0) / lane.length < 114);
    assert.ok(shoulder.reduce((sum, value) => sum + value, 0) / shoulder.length > 131);
    const disturbance = () => fluid.pixels.reduce((sum, pixel, i) => sum + (i % 4 === 0 ? Math.abs(pixel - 128) : 0), 0);
    const wake = disturbance();
    for (let i = 0; i < 150; i++) fluid.step(1 / 30, []);
    assert.ok(disturbance() < wake * 0.45);
});

test("an actor wake stays on its side of a closed height break", () => {
    const grid = 64;
    const fluid = new WeatherMistFluid(grid, 0.5, 12);
    fluid.sync(3200, 3200, (_x, z, ground, i) => {
        ground[i] = z > 3200 ? 1.4 : 0;
        ground[i + 1] = 1;
    }, true);
    const deck = fluid.pixels.slice(grid ** 2 * 2);
    for (let i = 0; i < 25; i++) {
        const x = 3198 + i * 0.08;
        fluid.step(1 / 30, [{ x, z: 3199.85, fromX: x - 0.08, fromZ: 3199.85, speed: 2.4 }]);
    }
    assert.deepEqual(fluid.pixels.slice(grid ** 2 * 2), deck);
});

test("newly visible terrain receives its resting mist without an actor update", () => {
    const fluid = new WeatherMistFluid(32, 0.5, 8);
    fluid.sync(3200, 3200, (x, _z, ground, i) => { ground[i + 1] = Number(x < 3200); }, true);
    const before = fluid.pixels.slice();
    fluid.sync(3200, 3200, (_x, _z, ground, i) => { ground[i + 1] = 1; }, false);
    assert.deepEqual(fluid.pixels, before);
});

test("distant mist retains the fade of overlapping terrain when the player moves", () => {
    const atlas = new WeatherMistDistance();
    const makeMap = (mapX: number) => ({
        mapX, mapY: 50, borderSize: 0, heightMapSize: 64,
        heightMapData: new Int16Array(64 * 64 * 4).fill(20),
        canRender: () => true, delete: () => {},
        getRenderBaseWorldX: () => mapX * 64,
        getRenderBaseWorldY: () => 3200,
        getTileRenderFlag: () => 0,
    });
    const loaded = new Map([[50, makeMap(50)]]);
    const maps = { getMap: (x: number, z: number) => z === 50 ? loaded.get(x) : undefined };
    const get = (x: number, z: number) => {
        const [ox, oz, cell] = atlas.region;
        const i = (Math.floor((z - oz) / cell) * FAR_MIST_SIZE + Math.floor((x - ox) / cell)) * 2;
        return [...atlas.data.subarray(i, i + 2)];
    };

    atlas.update(maps, 3210, 3220, 0, 154, 1000);
    assert.deepEqual(get(3234, 3234), [-1.25, 2]);
    assert.deepEqual(get(3298, 3234), [0, 0]);
    const previousOrigin = atlas.region[0];
    loaded.set(51, makeMap(51));
    atlas.update(maps, 3235, 3220, 0, 154, 2000);
    assert.notEqual(atlas.region[0], previousOrigin);
    assert.deepEqual(get(3234, 3234), [-1.25, 2]);
    assert.deepEqual(get(3298, 3234), [-1.25, 3]);
});
