import { strict as assert } from "node:assert";
import { test } from "node:test";

test("WebGL loc refresh invalidates cached scene reads", async () => {
    Object.assign(globalThis, { self: globalThis });
    const { WebGLMapSquare } = await import("../render/WebGLMapSquare");
    const map = Object.assign(Object.create(WebGLMapSquare.prototype), {
        collisionMaps: [], locDataChangedListeners: new Set(), sceneDataVersion: Symbol(),
        tileLocOffsetsByLevel: [], tileLocIdsByLevel: [], tileLocTypeRotByLevel: [],
        locIdsAtLocalBuffer: [], locTypeRotsAtLocalBuffer: [],
    });
    const version = map.sceneDataVersion;
    map.refreshLocSceneMetadata({
        collisionDatas: [], tileLocOffsetsByLevel: [Uint32Array.of(0, 1)],
        tileLocIdsByLevel: [Int32Array.of(101)], tileLocTypeRotByLevel: [Uint8Array.of(10)],
    });
    assert.notEqual(map.sceneDataVersion, version);
});
