import { WebRtcGameSocket } from "../network/serverConnection/connection/WebRtcGameSocket";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { test } from "node:test";
import { handleInboundUi } from "../network/serverConnection/handlers/inboundUi";
import { interfacePreload, prefetchInterfaces, resetInterfacePreload } from "../widgets/custom/InterfacePreload";
import { clearCustomInterfaces, getCustomInterface } from "../common/gamemode/GamemodeContentStore";
import { waitForAssets } from "../custom/PluginAssets";
import { fetchInterfaceDefinition, fetchLoginScreenAppearance } from "../network/serverConnection/contentApi";
import { state } from "../network/serverConnection/state";

test("preload once, reuse verified layouts, and never serve another world's group", async t => {
    const saved = new Map<string, Response>();
    const original = { fetch, caches: globalThis.caches, url: state.lastUrl };
    t.after(() => {
        resetInterfacePreload();
        clearCustomInterfaces();
        state.lastUrl = original.url;
        Object.assign(globalThis, { fetch: original.fetch, caches: original.caches });
    });
    state.lastUrl = "ws://localhost:43727";
    Object.assign(globalThis, { caches: { open: async () => ({
        match: async (key: string) => saved.get(key)?.clone(),
        put: async (key: string, response: Response) => saved.set(key, response),
    }) } });
    const confirmInterfacePack = (hash: string) => handleInboundUi({
        type: "gamemode_data", payload: { gamemodeId: "server", datasets: [{ key: "interfacePack", rows: [hash] }] },
    });
    const groupId = 31006;
    const bytes = deflateSync(JSON.stringify([{ groupId, widgets: [], title: "Pouches" }]));
    const hash = createHash("sha256").update(bytes).digest("hex");
    let downloads = 0, lookups = 0;
    globalThis.fetch = async url => {
        const path = new URL(String(url)).pathname;
        if (path === "/api/login-screen") return Response.json({ interfacePack: hash });
        if (path === "/api/interfaces/preload/" + hash) {
            downloads++;
            return Response.json(bytes.toString("base64"));
        }
        assert.equal(path, "/api/interfaces/" + groupId);
        lookups++;
        return Response.json({ groupId, widgets: [], title: "Other world" });
    };
    for (let i = 0; i < 2; i++) {
        resetInterfacePreload();
        clearCustomInterfaces();
        await fetchLoginScreenAppearance(new AbortController().signal);
        const progress: number[] = [];
        await waitForAssets(value => progress.push(value), interfacePreload());
        assert.equal(progress[0], 0);
        assert.equal(waitForAssets(() => {}, interfacePreload()), undefined);
        confirmInterfacePack(hash);
        assert.equal((await fetchInterfaceDefinition(groupId)).title, "Pouches");
        assert.equal(downloads, 1);
        assert.equal(lookups, 0);
    }
    clearCustomInterfaces();
    handleInboundUi({ type: "gamemode_data", payload: { gamemodeId: "server", datasets: [
        { key: "interfacePack", rows: [hash] },
        { key: "customInterfaces", rows: [{ groupId: 31007, title: "Other layout" }] },
    ] } });
    assert.equal(getCustomInterface(31007)?.title, "Other layout");
    assert.equal((await fetchInterfaceDefinition(groupId)).title, "Pouches");
    assert.equal(lookups, 0);
    const changed = deflateSync(JSON.stringify([{ groupId, widgets: [], title: "Changed" }]));
    const nextHash = createHash("sha256").update(changed).digest("hex");
    await prefetchInterfaces(nextHash, async () => changed.toString("base64"));
    confirmInterfacePack(nextHash);
    assert.equal((await fetchInterfaceDefinition(groupId)).title, "Changed");
    assert.equal(saved.size, 1, "changing layouts replaces the cached pack");
    confirmInterfacePack("b".repeat(64));
    assert.equal((await fetchInterfaceDefinition(groupId)).title, "Other world");
    assert.equal(lookups, 1);

    resetInterfacePreload();
    clearCustomInterfaces();
    saved.clear();
    let finish!: (data: string) => void;
    const slow = new Promise<string>(resolve => { finish = resolve; });
    const pending = prefetchInterfaces(hash, () => slow);
    await waitForAssets(() => {}, interfacePreload());
    resetInterfacePreload();
    clearCustomInterfaces();
    finish(bytes.toString("base64"));
    await pending;
    confirmInterfacePack(hash);
    assert.equal((await fetchInterfaceDefinition(groupId)).title, "Other world");
});

test("browser worlds reuse the login content channel until the optional pack finishes", async t => {
    const config = state.webRtcConfig;
    t.after(() => {
        resetInterfacePreload();
        clearCustomInterfaces();
        state.webRtcConfig = config;
    });
    state.webRtcConfig = { signalUrl: "wss://relay.example", worldId: "test", iceServers: [] };
    t.mock.method(globalThis, "fetch", async () => Response.json({ worlds: [] }));
    t.mock.method(WebRtcGameSocket.prototype as any, "start", async () => {});
    const bytes = deflateSync(JSON.stringify([{ groupId: 31006, widgets: [], title: "WebRTC" }]));
    const hash = createHash("sha256").update(bytes).digest("hex");
    const requests: string[] = [];
    let finish!: (value: string) => void;
    const transfer = new Promise<string>(resolve => { finish = resolve; });
    t.mock.method(WebRtcGameSocket.prototype, "fetchContent", async function(this: WebRtcGameSocket, path: string) {
        requests.push(path);
        return path === "/api/login-screen" ? { interfacePack: hash } : transfer;
    });
    const close = t.mock.method(WebRtcGameSocket.prototype, "close");
    await fetchLoginScreenAppearance(new AbortController().signal);
    assert.equal(close.mock.callCount(), 0);
    finish(bytes.toString("base64"));
    await waitForAssets(() => {}, interfacePreload());
    assert.deepEqual(requests, ["/api/login-screen", "/api/interfaces/preload/" + hash]);
    assert.equal(close.mock.callCount(), 1);
});
