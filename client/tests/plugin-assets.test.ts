import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolveAssetRows, prefetchAssetPacks, resetAssetPacks, waitForAssets } from "../custom/PluginAssets";

async function run() {
    const bytes = Buffer.from("modelpngframe");
    const hash = createHash("sha256").update(bytes).digest("hex");
    const cached = new Map<string, Response>();
    Object.assign(globalThis, { caches: { open: async () => ({
        match: async (key: string) => cached.get(key)?.clone(),
        put: async (key: string, response: Response) => cached.set(key, response),
        delete: async (key: string) => cached.delete(key),
    }) } });
    let requests = 0;
    globalThis.fetch = async url => {
        assert.equal(String(url), "https://raw.githubusercontent.com/RSPSApp/tsps-plugins/cache-v1/" + hash + ".bin");
        requests++;
        return new Response(bytes);
    };
    prefetchAssetPacks([hash, hash, "../escape"]);
    const progress: number[] = [];
    await waitForAssets(value => progress.push(value));
    assert.equal(progress[0], 0);
    assert.equal(waitForAssets(() => {}), undefined);
    const rows = [{ hash, assets: [{ kind: "model", id: 5000000, range: [0, 5] }, { kind: "sprite", id: 2500000, range: [5, 3] }] },
        { kind: "seq", id: 60000, pack: hash, frames: [[8, 5]], mapRanges: { 1: [0, 5] } }];
    const images: string[] = [];
    const result = await resolveAssetRows(rows, (_, data) => images.push(data));
    assert.deepEqual(images, [btoa("png")]);
    assert.deepEqual(result[0].rows, [{ id: 5000000, data: btoa("model") }]);
    assert.deepEqual(result[1].rows, [{ id: 60000, kind: "seq", frames: [btoa("frame")], framemaps: { 1: btoa("model") } }]);
    resetAssetPacks();
    prefetchAssetPacks([hash]);
    await waitForAssets(() => {});
    assert.equal(requests, 1, "another world reuses verified bytes");
    await assert.rejects(resolveAssetRows([{ hash, assets: [{ kind: "model", id: 5000000, range: [0, 999] }] }], () => {}), /range/);
    cached.clear();
    const good = globalThis.fetch;
    globalThis.fetch = async () => new Response("corrupt");
    resetAssetPacks();
    prefetchAssetPacks([hash]);
    await assert.rejects(waitForAssets(() => {})!, /hash mismatch/);
    globalThis.fetch = good;
    await waitForAssets(() => {});
    assert.equal(requests, 2, "login retries a failed prefetch");
    const pending = resolveAssetRows(rows, () => assert.fail("used old sprite"));
    resetAssetPacks();
    await assert.rejects(pending, /abort/i);
}
run().catch(error => { console.error(error); process.exitCode = 1; });
