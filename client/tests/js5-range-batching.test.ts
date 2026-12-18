import assert from "node:assert/strict";
import { Js5RangeClient, type RangeBatchReport } from "../rs/cache/js5/Js5RangeClient";
import { SparseDat2 } from "../rs/cache/store/SparseDat2";
import { SparseMemoryStore } from "../rs/cache/store/SparseMemoryStore";
import { PresenceBitset } from "../rs/cache/js5/PresenceBitset";

async function main() {
    const index = new ArrayBuffer(18);
    const idx = new DataView(index);
    for (const [id, sector] of [[0, 1], [1, 400], [2, 401]]) {
        idx.setUint8(id * 6 + 2, 1);
        idx.setUint8(id * 6 + 4, sector >> 8);
        idx.setUint8(id * 6 + 5, sector & 255);
    }
    const store = new SparseMemoryStore(new SparseDat2(600 * 520, false), [index], PresenceBitset.forSectorCount(600, false));
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async (_url, options) => {
        requests++;
        const range = (options!.headers as Record<string, string>).Range;
        const [, start, end] = /bytes=(\d+)-(\d+)/.exec(range)!;
        return new Response(new Uint8Array(Number(end) - Number(start) + 1), {
            status: 206,
            headers: { "Content-Range": `bytes ${start}-${end}/${store.dat2.byteLength}` },
        });
    };
    try {
        const client = new Js5RangeClient("https://example.test/cache", store);
        const batchReports: RangeBatchReport[] = [];
        client.onBatch((report) => batchReports.push(report));
        await Promise.all([client.requestGroup(0, 0), client.requestGroup(0, 1)]);
        assert.equal(requests, 1, "groups in one fetch block share a single HTTP request");
        assert.equal(batchReports.length, 1, "one completed batch is reported");
        assert.equal(batchReports[0].bytes, 512 * 520);
        assert.equal(batchReports[0].groups, 1);
        assert.equal(batchReports[0].pending, 1);
        assert.equal(batchReports[0].downloadedBytes, 512 * 520);
        assert.ok(batchReports[0].elapsedMs >= 0);
        assert.deepEqual(client.getProgress(), { pending: 0, active: 0, downloadedBytes: 512 * 520 });
        await client.requestGroup(0, 1);
        assert.equal(requests, 1, "the warmed block prevents a later request");
    } finally {
        globalThis.fetch = originalFetch;
    }
    console.log("JS5 range batching tests passed");
}
void main();
