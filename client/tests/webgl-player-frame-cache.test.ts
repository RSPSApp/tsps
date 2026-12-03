import assert from "node:assert/strict";
import { test } from "node:test";

import { Model } from "../rs/model/Model";
import { interpolationKey, type ActorInterpolation } from "../rs/model/seq/FrameInterpolation";

(globalThis as any).self ??= globalThis;
const { PlayerRenderer } = require("../render/player/PlayerRenderer");

function harness() {
    const baseModel = Object.assign(new Model(), {
        verticesCount: 4, usedVertexCount: 4, faceCount: 2,
        verticesX: new Int32Array([0, 128, 0, 128]),
        verticesY: new Int32Array([0, 0, -128, -128]),
        verticesZ: new Int32Array(4),
        indices1: new Int32Array([0, 0]),
        indices2: new Int32Array([1, 2]),
        indices3: new Int32Array([2, 3]),
        faceColors1: new Int32Array([100, 200]),
        faceColors2: new Int32Array([100, 200]),
        faceColors3: new Int32Array([100, 200]),
        faceAlphas: new Int8Array([0, -128]),
    });
    const buffer = (itemSize = 24) => ({ itemSize, gl: { disableVertexAttribArray() {}, vertexAttribI4ui() {} }, byteLength: 4096, data() {}, delete() {} });
    const fluent: any = new Proxy({}, { get: () => () => fluent });
    const heights = new Map<number, number>();
    const renderer = {
        app: {
            createInterleavedBuffer: buffer, createIndexBuffer: buffer,
            createVertexArray: () => fluent, createDrawCall: () => fluent,
        },
        playerProgram: {}, playerProgramOpaque: {}, playerSlotBuffer: {},
        playerInterleavedBuffer: buffer(), playerIndexBuffer: buffer(),
        playerInterleavedBufferAlpha: buffer(), playerIndexBufferAlpha: buffer(),
        osrsClient: {
            textureLoader: {}, seqTypeLoader: { load: () => ({}) },
            playerEcs: {
                getIndexForServerId: () => undefined,
                setAnimatedHeight: (pid: number, height: number) => heights.set(pid, height),
            },
        },
    };
    const player: any = new PlayerRenderer(renderer);
    let builds = 0;
    player.applySequenceTransformationsToModel = (model: Model, ...args: any[]) => {
        builds++;
        model.verticesY[2] -= (args[7]?.base?.alpha ?? 0) * 64;
        return true;
    };
    const build = (key: string, interpolation: ActorInterpolation, target = "cacheOnly", pid = 1) =>
        player.dynamicUpdateBuffersFor(baseModel, 64, 0, 808, 0, key, pid, "idle",
            undefined, undefined, target, interpolation);
    return { player, build, heights, builds: () => builds };
}

test("WebGL CPU player poses reach the GPU frame cache under the render group's interpolation key", () => {
    const { player, build, builds } = harness();
    const interpolation = { base: { next: 1, alpha: 0.5 } };
    // This is the key constructed by both opaque and alpha render-group collection.
    const key = `appearance|808|0${interpolationKey(interpolation)}`;
    const counts = build(key, interpolation);
    assert.ok(counts.countOpaque > 0 && counts.countAlpha > 0);
    const geometry = player.getPlayerGpuGeometry(key);
    assert.ok(geometry, "the lookup immediately after cacheOnly must find the completed pose");
    assert.equal(geometry.opaque.count, counts.countOpaque);
    assert.equal(geometry.alpha.count, counts.countAlpha);
    assert.equal(player.getPlayerGpuGeometry(key), geometry);
    assert.equal(builds(), 1);
    player.cleanupAppearanceCache();
});

test("WebGL opaque, alpha and other players reuse CPU poses without conflating interpolation samples", () => {
    const { player, build, builds, heights } = harness();
    const first = { base: { next: 1, alpha: 0.25 }, overlay: { next: 2, alpha: 0.75 } };
    const second = { ...first, base: { next: 1, alpha: 0.5 } };
    const firstKey = `appearance|808|0${interpolationKey(first)}|819|1`;
    const secondKey = `appearance|808|0${interpolationKey(second)}|819|1`;
    build(firstKey, first, "opaqueOnly");
    const firstHeight = heights.get(1);
    build(secondKey, second, "opaqueOnly");
    assert.notEqual(firstHeight, heights.get(1), "different samples retain different animated heights");
    build(firstKey, first, "alphaOnly", 2);
    assert.equal(builds(), 2, "the alpha pass and another player must reuse the completed CPU pose");
    assert.equal(firstHeight, heights.get(2));
    const firstGeometry = player.getPlayerGpuGeometry(firstKey);
    const secondGeometry = player.getPlayerGpuGeometry(secondKey);
    assert.ok(firstGeometry && secondGeometry);
    assert.notEqual(firstGeometry, secondGeometry, "different interpolation samples need distinct GPU geometry");
    player.geomCache.clear();
    assert.equal(player.getPlayerGpuGeometry(firstKey), firstGeometry,
        "CPU cache eviction must not force an already uploaded animation frame to rebuild");
    player.cleanupAppearanceCache();
});
