import assert from "node:assert/strict";
import { ResourceLedger, createResourceLedger } from "../game/performance/ResourceLedger";

const ledger = new ResourceLedger({ gpuBytes: 100, cpuBytes: 80, workerBytes: 60, idbBytes: 40 });
const scene = ledger.reserve("scene", "sceneTargets", 60);
assert.ok(scene);
assert.equal(ledger.usage("sceneTargets"), 60);
assert.equal(ledger.pressure(), "ok");

const texture = ledger.reserve("atlas", "textures", 30);
assert.ok(texture, "GPU kinds share one pool");
assert.equal(ledger.poolUsageBytes("gpu"), 90);
assert.equal(ledger.pressure(), "soft", "90% is soft pressure");

assert.equal(ledger.reserve("too-big", "textures", 20), undefined, "the hard ceiling denies the reservation");
assert.equal(ledger.poolUsageBytes("gpu"), 90, "a denied reservation changes nothing");

ledger.release(texture);
assert.equal(ledger.poolUsageBytes("gpu"), 60);
assert.equal(ledger.reserve("fits", "textures", 40)?.bytes, 40);
assert.equal(ledger.pressure(), "hard", "100% is hard pressure");

ledger.release(scene);
const worker = ledger.reserve("worker", "workerCache", 55);
assert.ok(worker);
assert.equal(ledger.poolUsageBytes("worker"), 55);
assert.equal(ledger.pressure(), "soft", "the worker pool is measured independently");
ledger.release(worker);

const policyLedger = createResourceLedger({
    gpuMemoryCeiling: 128,
    cpuCacheCeiling: 64,
    idbCacheCeiling: 32,
    workerCacheTotalBytes: 16,
});
assert.deepEqual(policyLedger.ceilings, {
    gpuBytes: 128, cpuBytes: 64, workerBytes: 16, idbBytes: 32,
});
const snapshot = policyLedger.snapshot();
assert.deepEqual(snapshot.pools.gpu, { used: 0, ceiling: 128, pressure: "ok" });
assert.equal(snapshot.reservations.length, 0);

console.log("resource ledger: shared GPU pool, denial, release and pool pressure");
