import { strict as assert } from "node:assert";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { HUB_PLUGINS, isStandalone, prepareHubPlugins } from "@runelite/client/plugins/hub";
import { fetchHubRelease, fetchPackage, packageLoader, verifyPackage, verifyRelease } from "@runelite/client/plugins/hubRelease";

async function main() {
    assert.equal(isStandalone({}), true);
    assert.equal(isStandalone({ mode: "required" }), false);
    assert.equal(isStandalone({ mode: "optional" }), false);
    const bytes = new TextEncoder().encode("plugin");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    await verifyPackage(bytes.buffer, sha256);
    await assert.rejects(verifyPackage(bytes.slice(1).buffer, sha256), /hash mismatch/);

    const stored = new Map<string, Response>();
    const cache = {
        match: async (key: string) => stored.get(key)?.clone(),
        put: async (key: string, value: Response) => { stored.set(key, value); },
    } as Cache;
    const downloads: string[] = [];
    globalThis.fetch = async url => {
        downloads.push(String(url));
        return new Response(String(url).endsWith("b.mjs") ? "changed" : "plugin");
    };
    const changed = createHash("sha256").update("changed").digest("hex");
    await fetchPackage("v1/a.mjs", sha256, false, cache);
    await fetchPackage("v2/a.mjs", sha256, false, cache);
    await fetchPackage("v2/b.mjs", changed, false, cache);
    assert.deepEqual(downloads, ["v1/a.mjs", "v2/b.mjs"]);
    const first = [...stored.keys()][0];
    stored.set(first, new Response("corrupt"));
    await fetchPackage("v3/a.mjs", sha256, false, cache);
    assert.equal(await stored.get(first)!.text(), "plugin");
    assert.equal(downloads.length, 3);

    const item = { id: "test", configKey: "test", directory: "test", entry: "TestPlugin",
        name: "Test", description: "", version: "1", author: "", tags: [], keywords: [],
        icon: false, hasConfig: false, deps: [] as string[], sha256 };
    const data = { api: 1, build: "a".repeat(40), revision: "b".repeat(40), plugins: [item] };
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const key = publicKey.export({ format: "jwk" });
    const signature = sign("sha256", Buffer.from(JSON.stringify(data)), {
        key: privateKey, dsaEncoding: "ieee-p1363",
    }).toString("base64");
    await verifyRelease(data, signature, key);
    await assert.rejects(verifyRelease({ ...data, plugins: [] }, signature, key), /signature/);
    assert.throws(() => packageLoader([{ ...item, id: "../other" }], "", false), /Invalid/);
    assert.throws(() => packageLoader([{ ...item, deps: ["plugin:missing"] }], "", false), /Unsupported/);

    Object.assign(globalThis, { window: { location: new URL("https://rsps.app"), localStorage: { getItem: () => null } } });
    let requests = 0;
    globalThis.fetch = async () => { requests++; throw new Error("offline"); };
    await prepareHubPlugins();
    assert.equal(requests, 1);
    assert.deepEqual(HUB_PLUGINS, [], "offline startup has no bundled plugins");
    const load = packageLoader([item], "https://example.com", false);
    await assert.rejects(load(item), /offline/);
    globalThis.fetch = async () => new Response("corrupted");
    await assert.rejects(load(item), /hash mismatch/);

    // After one online start the saved catalogue and packages work without GitHub.
    const storage = new Map<string, Response>([["https://raw.example/old.mjs", new Response("old")]]);
    Object.assign(globalThis, { caches: { open: async () => ({
        keys: async () => [...storage.keys()].map(url => ({ url })),
        match: async (url: string) => storage.get(url)?.clone(),
        put: async (url: string, value: Response) => { storage.set(url, value); },
        delete: async (request: { url: string }) => storage.delete(request.url),
    }) } });
    const offline = async () => { throw new Error("offline"); };
    globalThis.fetch = offline;
    await assert.rejects(fetchHubRelease(key), /offline/, "nothing is saved before the first online start");

    const signed = JSON.stringify({ data, signature });
    const legacyPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const legacyKey = legacyPair.publicKey.export({ format: "jwk" });
    const legacySigned = JSON.stringify({ data, signature: sign("sha256", Buffer.from(JSON.stringify(data)), {
        key: legacyPair.privateKey, dsaEncoding: "ieee-p1363",
    }).toString("base64") });
    globalThis.fetch = async () => new Response(legacySigned);
    await assert.rejects(fetchHubRelease(key, legacyKey), /signature/, "legacy key cannot sign unified releases");
    globalThis.fetch = async url => String(url).includes("/tsps-plugins/")
        ? new Response(null, { status: 404 }) : new Response(signed);
    await assert.rejects(fetchHubRelease(key, legacyKey), /signature/, "new key cannot sign legacy releases");
    globalThis.fetch = async url => String(url).includes("/tsps-plugins/")
        ? new Response(null, { status: 404 }) : new Response(legacySigned);
    const legacy = await fetchHubRelease(key, legacyKey);
    assert.match(legacy.base, /\/tsps-client-plugins\//);
    await legacy.keep(true);
    globalThis.fetch = offline;
    assert.equal((await fetchHubRelease(key, legacyKey)).base, legacy.base);
    const savedUrl = [...storage.keys()].find(url => url.endsWith("release.json"))!;
    storage.set(savedUrl, new Response(legacySigned));
    assert.equal((await fetchHubRelease(key, legacyKey)).base, legacy.base, "pre-migration saves have no origin flag");
    globalThis.fetch = async () => new Response(signed);
    assert.match((await fetchHubRelease(key)).base, /\/tsps-plugins\//);
    globalThis.fetch = async url => new Response(String(url).endsWith("release.json") ? signed : "plugin");
    await fetchPackage("https://example.com/test.mjs", sha256, false, await caches.open(""));
    await (await fetchHubRelease(key)).keep(true);
    assert.equal(storage.has("https://raw.example/old.mjs"), false, "obsolete packages are still removed");

    globalThis.fetch = offline;
    const saved = await fetchHubRelease(key);
    assert.deepEqual(saved.plugins, data.plugins);
    assert.equal(saved.revision, data.revision);
    await fetchPackage("https://example.com/test.mjs", sha256, false, await caches.open(""));

    // A new release whose plugin cannot be loaded leaves the saved catalogue and its package in place.
    const next = { ...data, revision: "d".repeat(40), plugins: [{ ...item, id: "ground-marker", sha256: changed }] };
    const nextSigned = JSON.stringify({ data: next, signature: sign("sha256", Buffer.from(JSON.stringify(next)), {
        key: privateKey, dsaEncoding: "ieee-p1363",
    }).toString("base64") });
    globalThis.fetch = async url => {
        if (String(url).endsWith("release.json")) return new Response(nextSigned);
        throw new Error("offline");
    };
    await prepareHubPlugins(key);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(HUB_PLUGINS.length, 1);
    globalThis.fetch = offline;
    const kept = await fetchHubRelease(key);
    assert.equal(kept.revision, data.revision);
    await fetchPackage("https://example.com/test.mjs", sha256, false, await caches.open(""));

    // A start from the saved catalogue does not remove what another tab has just downloaded.
    const other = "https://raw.example/new.mjs";
    storage.set(other, new Response("new"));
    await kept.keep(true);
    assert.ok(storage.has(other));

    globalThis.fetch = async () => new Response(JSON.stringify({ data: { ...data, plugins: [] }, signature }));
    assert.deepEqual((await fetchHubRelease(key)).plugins, data.plugins, "a bad catalogue does not replace the saved one");

    const [savedKey] = [...storage.keys()].filter(url => url.endsWith("release.json"));
    storage.set(savedKey, new Response(JSON.stringify({ unified: true, data: { ...data, revision: "c".repeat(40) }, signature })));
    globalThis.fetch = offline;
    await assert.rejects(fetchHubRelease(key), /signature/, "a changed saved catalogue is refused");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
