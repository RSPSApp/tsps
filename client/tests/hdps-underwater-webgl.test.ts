import assert from "node:assert/strict";
import { test } from "node:test";
import { getWaterColumnTexture } from "../render/water/WaterColumnTextures";
import type { LocGeometryData } from "../render/loader/SdMapData";

function geometry(): LocGeometryData {
    return {
        vertices: new Uint8Array(60), indices: new Uint32Array([0, 1, 2]),
        ...Object.fromEntries(["", "Alpha", "Lod", "LodAlpha", "Interact", "InteractAlpha", "InteractLod", "InteractLodAlpha"]
            .flatMap(suffix => [[`modelTextureData${suffix}`, new Uint16Array(64)],
                [`drawRanges${suffix}`, suffix === "" || suffix === "Alpha" ? [[0, 3, 1]] : []],
                [`drawRanges${suffix}Planes`, new Uint8Array(1)]])),
    } as unknown as LocGeometryData;
}

test("WebGL underwater refresh replaces map columns and releases every geometry resource", async () => {
    // PicoGL's UMD entry expects the browser global even when all GPU operations are mocked.
    (globalThis as any).self ??= globalThis;
    const { WebGLMapSquare } = await import("../render/WebGLMapSquare");
    const created: Array<{ byteLength: number; deleted: number; delete(): void }> = [];
    const calls: any[] = [];
    const resource = (byteLength = 0) => {
        const value = { byteLength, deleted: 0, delete() { this.deleted++; } };
        created.push(value);
        return value;
    };
    const app = {
        gl: { vertexAttribI4ui() {} },
        createTexture2D: () => resource(),
        createInterleavedBuffer: (_stride: number, data: Uint8Array) => resource(data.byteLength),
        createIndexBuffer: (_type: number, data: Uint32Array) => resource(data.byteLength),
        createVertexArray: () => Object.assign(resource(), {
            vertexAttributeBuffer() { return this; }, indexBuffer() { return this; },
        }),
        createDrawCall: () => {
            const call = { uniformBlock() { return this; }, uniform() { return this; }, texture() { return this; },
                drawRanges() { return this; } };
            calls.push(call);
            return call;
        },
    };
    const map = Object.assign(Object.create(WebGLMapSquare.prototype), {
        mapX: 50, mapY: 50, renderPosX: 50, renderPosY: 50, borderSize: 6,
        heightMapTexture: {}, waterMaskTexture: {},
    }) as any;
    const refresh = (enabled = true) => map.refreshUnderwaterGeometry(app, {}, {}, {}, {}, {}, {}, {
        underwater: enabled ? { geometry: geometry(), background: geometry(), columns: new Float32Array(16), columnSize: 2 } : undefined,
    }, 1);
    refresh();
    const firstResources = [...created];
    const firstCalls = [...calls];
    const firstDraws = map.getUnderwaterDraws();
    assert.deepEqual(firstDraws.map((draw: any) => [draw.background, draw.alpha]), [[true, true], [false, false], [false, true]]);
    assert.equal(firstResources.length, 23, "two geometry groups and one shared RGBA32F column texture");
    assert.equal(firstCalls.length, 16);
    assert.ok(firstCalls.every(call => getWaterColumnTexture(call) === firstResources[0]));
    refresh();
    assert.ok(firstResources.every(value => value.deleted === 1));
    assert.ok(firstCalls.every(call => getWaterColumnTexture(call) === undefined));
    assert.equal(firstDraws.length, 0);
    assert.notEqual(getWaterColumnTexture(calls.at(-1)), firstResources[0]);
    refresh(false);
    assert.equal(map.getUnderwaterDraws(), undefined);
    assert.ok(created.every(value => value.deleted === 1));
    assert.ok(calls.every(call => getWaterColumnTexture(call) === undefined));
});
