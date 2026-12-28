import assert from "node:assert/strict";
import { test } from "node:test";

import { MapManager } from "../game/MapManager";
import { getMapSquareId } from "../rs/map/MapFileIndex";
import { EarlySceneLoads } from "../render/EarlySceneLoads";

const input = (mapX: number, changes: object = {}): any => ({
    mapX, mapY: 53, maxLevel: 3, loadNpcs: false, smoothTerrain: true, minimizeDrawCalls: false,
    persistentCache: true, minimapLevel: 0, loadedTextureIds: new Set(), ...changes,
});
const vars = (varbit = 1): any => ({ getVarbit: () => varbit, getVarp: () => 0 });

function started(t: any, ...squares: any[]) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const loads = new EarlySceneLoads();
    const signals: AbortSignal[] = [];
    loads.start(squares, async (square, signal) => {
        signals.push(signal);
        if (square.fails) throw new Error("build failed");
        return { mapX: square.mapX, varReads: [[0, 9, 1]] } as any;
    });
    return { loads, signals };
}

test("the square built during the cast is handed out once", async (t) => {
    const { loads } = started(t, input(50), input(51));
    // The minimap floor and uploaded textures are no part of the geometry.
    const taken = loads.take(input(50, { minimapLevel: 1, loadedTextureIds: new Set([4]) }), vars());
    assert.equal((await taken)?.mapX, 50);
    assert.equal(loads.take(input(50), vars()), undefined);
    assert.equal(loads.size, 1);
    assert.equal(loads.take(input(49), vars()), undefined, "a square nobody prepared");
});

test("a square that would now be built differently is not used", async (t) => {
    const changed = { locOverrides: new Map([["3210,3410,0,1", { newId: 2 }]]) };
    const { loads, signals } = started(t, input(50), input(51), input(52), input(53));
    assert.equal(loads.take(input(50, changed), vars()), undefined, "the server changed a loc there on arrival");
    assert.equal(signals[0].aborted, true);
    assert.equal(loads.take(input(51, { hdMaterials: true }), vars()), undefined, "117 HD was switched on");
    const unplaced = { locOverrides: new Map([["?,3410,0,1", { newId: 2 }]]) };
    assert.equal(loads.take(input(53, unplaced), vars()), undefined, "a change whose tile is unknown may be anywhere");
    assert.equal(await loads.take(input(52), vars(2)), undefined, "a varbit it was built with has another value");
});

test("whoever took a square can still cancel its build", async (t) => {
    const { loads, signals } = started(t, input(50), input(51));
    const landing = new AbortController();
    void loads.take(input(50), vars(), landing.signal);
    loads.clear();
    assert.deepEqual(signals.map((signal) => signal.aborted), [false, true], "taken, so no longer cleared with the rest");
    landing.abort();
    assert.equal(signals[0].aborted, true);
});

test("a failed early build is built again, without an error", async (t) => {
    const { loads } = started(t, input(50, { fails: true }));
    assert.equal(await loads.take(input(50), vars()), undefined);
});

test("another teleport, a cancelled one and a session's end free the squares", (t) => {
    const { loads, signals } = started(t, input(50), input(51));
    loads.start([input(60)], async () => undefined);
    assert.ok(signals.every((signal) => signal.aborted));
    assert.equal(loads.size, 1);
    t.mock.timers.tick(EarlySceneLoads.KEEP_MS);
    assert.equal(loads.size, 0, "the player never landed");
    loads.start([input(60)], async () => undefined);
    loads.clear();
    assert.equal(loads.size, 0);
});

test("the squares to prepare are the ones the landing waits for, nearest first", () => {
    const maps = new MapManager<any>(4, () => {});
    const names = (x: number, y: number) => maps.squaresToPrepare(x, y, 25).map(({ mapX, mapY }) => `${mapX},${mapY}`);
    // Once exactly these are there, the landing's own check lets the scene show.
    for (const [x, y] of [[3213.5, 3424.5], [3264.5, 3264.5], [3232.5, 3232.5]]) {
        const landing = new MapManager<any>(4, () => {});
        const camera = { getPosX: () => x, getPosZ: () => y } as any;
        landing.update(x, y, camera, 0, 3, Math.floor(x) - 48, Math.floor(y) - 48, 0, 25);
        const squares = landing.squaresToPrepare(x, y, 25);
        for (const { mapX, mapY } of squares) {
            assert.equal(landing.isSceneReady(1), false, `${x},${y} waits for ${mapX},${mapY}`);
            landing.addMap(mapX, mapY, { mapX, mapY, canRender: () => true, delete() {} });
        }
        landing.update(x, y, camera, 1, 3, Math.floor(x) - 48, Math.floor(y) - 48, 0, 25);
        assert.equal(landing.isSceneReady(2), true, `${x},${y} waits for nothing else`);
    }
    const corner = names(3264.5, 3264.5);
    assert.deepEqual(new Set(corner), new Set(["50,50", "50,51", "51,50", "51,51"]));
    assert.equal(names(3213.5, 3424.5)[0], "50,53", "Varrock square itself comes first");
    maps.addMap(51, 51, { mapX: 51, mapY: 51, canRender: () => true, delete() {} });
    assert.ok(!names(3264.5, 3264.5).includes("51,51"), "a resident square needs no build");
    maps.mapSquares.get(getMapSquareId(51, 51)).farOnly = true;
    assert.ok(names(3264.5, 3264.5).includes("51,51"), "its distant version is not enough up close");
});
