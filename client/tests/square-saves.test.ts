import assert from "node:assert/strict";
import { test } from "node:test";

import { SquareSaves } from "../game/worker/SquareSaves";

const square = (size = 64) => ({
    data: { vertices: new Uint8Array(size - 4).fill(7), indices: new Int32Array(1) }, reads: [],
}) as any;

function setup(t: any, limitBytes: number) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const written: [string, any][] = [];
    const saves = new SquareSaves(async (key, entry) => { written.push([key, entry]); });
    saves.limitBytes = limitBytes;
    const idle = async () => {
        t.mock.timers.tick(SquareSaves.IDLE_MS);
        for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    return { saves, written, keys: () => written.map(([key]) => key), idle };
}

test("a square is stored when the worker is idle, from a copy the renderer can't empty", async (t) => {
    const { saves, written, keys, idle } = setup(t, 1 << 20);
    const entry = square();
    saves.buildStarted();
    await saves.save("a|1", entry);
    structuredClone(entry.data.vertices, { transfer: [entry.data.vertices.buffer] });
    assert.equal(entry.data.vertices.length, 0, "the buffers went to the renderer");
    saves.buildStarted();
    saves.buildEnded();
    await idle();
    assert.deepEqual(keys(), [], "not while another square is being built");
    saves.buildEnded();
    await idle();
    assert.deepEqual(keys(), ["a|1"]);
    assert.deepEqual([...written[0][1].data.vertices.slice(0, 2)], [7, 7]);
    assert.equal(written[0][1].data.vertices.length, 60);
});

test("a copy that can't be made costs the save, not the square", async (t) => {
    const { saves, keys, idle } = setup(t, 1 << 20);
    const entry = square();
    entry.data.uncloneable = () => {};
    await saves.save("a|1", entry);
    await idle();
    assert.deepEqual(keys(), []);
    await saves.save("a|1", square());
    await idle();
    assert.deepEqual(keys(), ["a|1"], "the next build of it is stored");
});

test("waiting squares are stored one at a time, a new build in between comes first", async (t) => {
    const { saves, keys, idle } = setup(t, 1 << 20);
    await saves.save("a|1", square());
    await saves.save("a|2", square());
    await idle();
    assert.deepEqual(keys(), ["a|1"]);
    saves.buildStarted();
    await idle();
    assert.deepEqual(keys(), ["a|1"]);
    saves.buildEnded();
    await idle();
    assert.deepEqual(keys(), ["a|1", "a|2"]);
});

test("a square read again while it waits is stored first", async (t) => {
    const { saves, keys, idle } = setup(t, 1 << 20);
    await saves.save("a|1", square());
    await saves.settle("a|other");
    assert.deepEqual(keys(), []);
    await saves.settle("a|1");
    assert.deepEqual(keys(), ["a|1"]);
    await idle();
    assert.deepEqual(keys(), ["a|1"], "once");
});

test("past the memory limit a square is stored before it is handed over, a changed one not at all", async (t) => {
    const { saves, keys, idle } = setup(t, 100);
    await saves.save("a|1", square(80));
    await saves.save("a|2", square(80));
    assert.deepEqual(keys(), ["a|2"]);
    await saves.save("a|3~changed", square(80));
    await idle();
    assert.deepEqual(keys(), ["a|2", "a|1"]);
    await saves.save("a|4", square(80));
    assert.deepEqual(keys(), ["a|2", "a|1"], "a stored square makes room again");
});

test("a newer changed build of a square takes the place of the one still waiting", async (t) => {
    const { saves, keys, idle } = setup(t, 100);
    await saves.save("a|1~tree", square(80));
    await saves.save("a|1~stump", square(80));
    await idle();
    assert.deepEqual(keys(), ["a|1~stump"]);
});
