import { strict as assert } from "node:assert";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { HUB_PLUGINS, prepareHubPlugins } from "@runelite/client/plugins/hub";
import { packageLoader, verifyPackage, verifyRelease } from "@runelite/client/plugins/hubRelease";

async function main() {
    const bytes = new TextEncoder().encode("plugin");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    await verifyPackage(bytes.buffer, sha256);
    await assert.rejects(verifyPackage(bytes.slice(1).buffer, sha256), /hash mismatch/);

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
}

main().catch(error => { console.error(error); process.exitCode = 1; });
