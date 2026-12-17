import assert from "node:assert/strict";

import { WorkerPaletteSync } from "../ui/ScreenBrightness";
import { RenderDataWorkerPool } from "../game/worker/RenderDataWorkerPool";

// The minimap and the world map are drawn in the map workers, which keep their own palette.
// Natively both come from the current palette, so a brightness change reaches the workers and
// what they drew is dropped. A slider drag sends only the value it settles on.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
    const sent: number[] = [];
    let redraws = 0;
    const sync = new WorkerPaletteSync(async (gamma) => { sent.push(gamma); }, () => { redraws++; }, 5);

    sync.seed(0.8);
    sync.request(0.8);
    await wait(20);
    assert.deepEqual(sent, [], "the brightness the workers started with is not sent again");

    sync.request(0.75);
    sync.request(0.7);
    sync.request(0.6);
    await wait(20);
    assert.deepEqual(sent, [0.6], "a drag sends the value it settles on");
    assert.equal(redraws, 1, "the minimap and world map images are dropped once");

    sync.request(0.9);
    sync.request(0.6);
    await wait(20);
    assert.deepEqual(sent, [0.6], "back on the sent value: nothing to do");

    // The pool hands the brightness to every worker and drops the world map tiles they drew.
    const calls: string[] = [];
    const pool: any = Object.create(RenderDataWorkerPool.prototype);
    pool.cancelWorldMapTiles = (clear: boolean) => { calls.push(`cancelWorldMapTiles:${clear}`); };
    pool.runAll = async (task: (w: any) => any) => {
        for (const id of [0, 1]) await task({ setPaletteBrightness: (gamma: number) => calls.push(`worker${id}:${gamma}`) });
    };
    await pool.setPaletteBrightness(0.6);
    assert.deepEqual(calls, ["cancelWorldMapTiles:true", "worker0:0.6", "worker1:0.6"]);
    assert.equal(pool.paletteBrightness, 0.6, "kept for workers initialised later");

    console.log("worker-palette-sync: ok");
}

void main();
