import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import JSZip from "jszip";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parsePluginAssetManifest } from "../common/plugins/PluginAssets";
import { PluginAssetStore, pluginAssetDigest, type PluginAssetStorage } from "../game/plugins/assets/PluginAssetStore";
import { hdpsCacheOffer, prepareHdpsCache } from "../game/plugins/hdps/src/HdpsCacheOffer";
import { PluginAssetsPanel } from "../runelite/client/ui/plugin/PluginAssetsPanel";

class Storage implements PluginAssetStorage {
    data = new Map<string, Uint8Array>();
    async get(id: string, key: string) { return this.data.get(id + "/" + key); }
    async put(id: string, key: string, bytes: Uint8Array) { this.data.set(id + "/" + key, bytes.slice()); }
    async remove(id: string) {
        for (const key of this.data.keys()) if (key.startsWith(id + "/")) this.data.delete(key);
    }
}

async function fixture() {
    const pluginId = "hdps";
    const path = "cache/main_file_cache.dat2";
    const data = Uint8Array.of(1, 2, 3, 4, 5, 6);
    const chunks = await Promise.all([0, 3].map(async offset => ({
        offset, size: 3, sha256: await pluginAssetDigest(data.slice(offset, offset + 3)),
    })));
    const manifest = { format: 1 as const, pluginId, version: "cache-v1", label: "Native cache", bytes: data.length,
        files: [{ path, size: data.length, sha256: await pluginAssetDigest(data), chunks }] };
    const sha256 = await pluginAssetDigest(new TextEncoder().encode(JSON.stringify(manifest)));
    const offer = { pluginId, manifestSha256: sha256, archive: {} };
    const storage = new Storage();
    const store = new PluginAssetStore(storage);
    const zip = async (file = data, zipManifest: unknown = manifest, include = true) => {
        const entries = new JSZip().file("manifest.json", JSON.stringify(zipManifest));
        if (include) entries.file(path, file);
        const bytes = await entries.generateAsync({ type: "uint8array", compression: "DEFLATE" });
        return new Blob([bytes]);
    };
    return { data, path, manifest, sha256, offer, storage, store, zip };
}

test("ZIP import verifies chunk data offline and persists only the plugin's cache", async () => {
    const f = await fixture();
    const progress: number[] = [];
    const changes: boolean[] = [];
    f.store.subscribe("hdps", installed => changes.push(installed));
    const installed = await f.store.importZip(f.offer, await f.zip(), undefined, event => progress.push(event.received));
    assert.equal(installed.sha256, f.sha256);
    assert.deepEqual(await new PluginAssetStore(f.storage).current("hdps"), installed);
    assert.deepEqual(await f.store.readRange(installed, f.path, 2, 3), f.data.slice(2, 5));
    assert.equal(progress.at(-1), f.data.length);
    await f.storage.put("other-plugin", "chunk", Uint8Array.of(9));
    await f.store.remove("hdps");
    assert.equal(await f.store.installed(installed), false);
    assert.deepEqual(await f.storage.get("other-plugin", "chunk"), Uint8Array.of(9));
    assert.deepEqual(changes, [true, false]);
});

test("a failed installation preserves the active pack and can be retried", async () => {
    const f = await fixture();
    const installed = await f.store.importZip(f.offer, await f.zip());
    const manifest = { ...f.manifest, version: "cache-v2" };
    const sha256 = await pluginAssetDigest(new TextEncoder().encode(JSON.stringify(manifest)));
    const offer = { ...f.offer, manifestSha256: sha256 };
    const zip = await f.zip(f.data, manifest);
    const put = f.storage.put.bind(f.storage);
    f.storage.put = async (id, key, bytes) => {
        if (key === "current") throw new Error("Cache storage is full");
        await put(id, key, bytes);
    };
    const changes: boolean[] = [];
    f.store.subscribe("hdps", ready => changes.push(ready));
    await assert.rejects(f.store.importZip(offer, zip), /storage is full/);
    assert.equal((await f.store.current("hdps"))?.sha256, installed.sha256);
    assert.deepEqual(changes, []);
    f.storage.put = put;
    const replacement = await f.store.importZip(offer, zip);
    assert.equal(replacement.sha256, sha256);
    assert.equal(await f.store.installed(replacement), true);
    assert.deepEqual(changes, [true]);
});

test("asset manifests reject traversal, overlapping chunks, incorrect owners and misleading sizes", async () => {
    const { manifest } = await fixture();
    for (const path of ["../secret", "/absolute", "cache//file", "https://host/file", "cache/./file"]) {
        assert.throws(() => parsePluginAssetManifest({ ...manifest, files: [{ ...manifest.files[0], path }] }, "hdps"), /Invalid/);
    }
    assert.throws(() => parsePluginAssetManifest({ ...manifest, pluginId: "other" }, "hdps"), /Invalid/);
    assert.throws(() => parsePluginAssetManifest({ ...manifest, bytes: 8 }, "hdps"), /size/);
    assert.throws(() => parsePluginAssetManifest({ ...manifest, files: [{ ...manifest.files[0],
        chunks: manifest.files[0].chunks.map(chunk => ({ ...chunk, offset: 0 })) }] }, "hdps"), /coverage/);
});

test("removal waits for queued imports and cannot be undone by superseded work", async () => {
    const f = await fixture(), zip = await f.zip();
    let release!: () => void, entered!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const put = f.storage.put.bind(f.storage);
    let first = true;
    f.storage.put = async (id, key, bytes) => {
        if (first && key.startsWith("chunk:")) {
            first = false;
            entered();
            await held;
        }
        await put(id, key, bytes);
    };
    const a = f.store.importZip(f.offer, zip);
    await waiting;
    const b = f.store.importZip(f.offer, zip);
    const c = f.store.importZip(f.offer, zip);
    const removed = f.store.remove("hdps");
    const finished = Promise.allSettled([a, b, c, removed]);
    release();
    const result = await finished;
    assert.deepEqual(result.map(row => row.status), ["rejected", "rejected", "rejected", "fulfilled"]);
    assert.equal(await f.store.current("hdps"), undefined);
    assert.equal(f.storage.data.size, 0);
});

test("bad, wrong-release, incomplete, corrupt and cancelled ZIP imports preserve the active cache", async () => {
    const f = await fixture();
    const installed = await f.store.importZip(f.offer, await f.zip());
    await assert.rejects(f.store.importZip(f.offer, new Blob(["invalid"])), /valid cache ZIP/);
    await assert.rejects(f.store.importZip(f.offer, await f.zip(f.data, { ...f.manifest, version: "other" })), /different asset release/);
    await assert.rejects(f.store.importZip(f.offer, await f.zip(f.data, f.manifest, false)), /missing or incorrect file/);
    await assert.rejects(f.store.importZip(f.offer, await f.zip(Uint8Array.of(0, 2, 3, 4, 5, 6))), /checksum/);
    const abort = new AbortController();
    await assert.rejects(f.store.importZip(f.offer, await f.zip(), abort.signal, () => abort.abort()), /abort/i);
    assert.equal((await f.store.current("hdps"))?.sha256, installed.sha256);
    assert.deepEqual(await f.store.readRange(installed, f.path, 0, f.data.length), f.data);
});

test("cache ZIP controls allow import when a download is unavailable", async () => {
    const f = await fixture();
    const markup = renderToStaticMarkup(createElement(PluginAssetsPanel, { pluginId: "hdps", offer: f.offer }));
    assert.match(markup, /Import cache/);
    assert.match(markup, /disabled=""[^>]*>Download cache/);
    assert.match(markup, /has not configured a cache download/);
});

test("an invalid cache download URL keeps the import offer and manifest checksum", () => {
    const before = process.env.REACT_APP_HDPS_CACHE_ZIP_URL;
    try {
        process.env.REACT_APP_HDPS_CACHE_ZIP_URL = "ftp://legacy.example/cache.zip";
        const offer = hdpsCacheOffer();
        assert.equal(offer.archive.downloadUrl, undefined);
        assert.match(offer.manifestSha256, /^[a-f0-9]{64}$/);
    } finally {
        if (before === undefined) delete process.env.REACT_APP_HDPS_CACHE_ZIP_URL;
        else process.env.REACT_APP_HDPS_CACHE_ZIP_URL = before;
    }
});

test("HDPS rejects a signed pack for a different stock cache before publishing it", async () => {
    const f = await fixture();
    const stock = { game: "oldschool", revision: 242, name: "test-stock", size: 0, environment: "live", timestamp: "" } as const;
    await prepareHdpsCache(stock);
    const current = await f.store.importZip(f.offer, await f.zip());
    const translationFile = (revision: number) => gzipSync(JSON.stringify({ format: 1,
        target: { game: stock.game, revision, cacheName: stock.name } }));
    const createVerifiedZip = async (revision: number) => {
        const contents = new Map([
            ["translations.json.gz", translationFile(revision)],
            ["cache/main_file_cache.dat2", f.data],
            ["cache/main_file_cache.idx255", f.data],
        ]);
        const files = await Promise.all([...contents].map(async ([path, data]) => {
            const sha256 = await pluginAssetDigest(data);
            return { path, size: data.length, sha256, chunks: [{ offset: 0, size: data.length, sha256 }] };
        }));
        const bytes = files.reduce((sum, file) => sum + file.size, 0);
        const manifest = JSON.stringify({ ...f.manifest, version: "replacement", files, bytes });
        const zip = new JSZip().file("manifest.json", manifest);
        for (const [path, data] of contents) zip.file(path, data);
        const manifestSha256 = await pluginAssetDigest(new TextEncoder().encode(manifest));
        return {
            offer: { ...hdpsCacheOffer(), manifestSha256 },
            blob: new Blob([await zip.generateAsync({ type: "uint8array" })]),
        };
    };
    const incompatible = await createVerifiedZip(241);
    await assert.rejects(f.store.importZip(incompatible.offer, incompatible.blob), /targets a different OSRS cache/);
    assert.equal((await f.store.current("hdps"))?.sha256, current.sha256);
    const compatible = await createVerifiedZip(242);
    const replacement = await f.store.importZip(compatible.offer, compatible.blob);
    assert.equal((await f.store.current("hdps"))?.sha256, replacement.sha256);
});
