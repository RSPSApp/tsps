import { decodeBase64, inflateBounded } from "../../common/network/ChunkedPluginMessages";
import { getConfirmedInterfaceHash } from "../../common/gamemode/GamemodeContentStore";
import { verifiedDownload } from "../../runelite/client/plugins/hubRelease";
import { readPack } from "../../custom/readPack";

// The login screen may precede a world restart. Only use the snapshot the game socket confirms.
type InterfacePack = { hash: string; progress: number; definitions?: Map<number, any>; pending?: Promise<void> };
let interfaces: InterfacePack | undefined;
let selection = new AbortController();

export function resetInterfacePreload(): void {
    selection.abort();
    selection = new AbortController();
    interfaces = undefined;
}

export function interfacePreload() {
    return interfaces;
}

export function preloadedInterface(id: number) {
    if (interfaces && interfaces.hash === getConfirmedInterfaceHash()) return interfaces.definitions?.get(id);
}

export function prefetchInterfaces(hash: unknown, source: string | ((path: string) => Promise<unknown>)) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return;
    const path = "/api/interfaces/preload/" + hash;
    const pack: InterfacePack = { hash, progress: 0 };
    interfaces = pack;
    const signal = selection.signal;
    pack.pending = (async () => {
        const cache = typeof caches !== "undefined" ? await caches.open("tsps-interfaces-v1").catch(() => undefined) : undefined;
        // One slot across worlds. verifiedDownload checks the advertised hash even on a cache hit.
        const bytes = await verifiedDownload("/api/interfaces/preload/current", hash, cache, async () => {
            signal.throwIfAborted();
            const data = typeof source === "string"
                ? JSON.parse(new TextDecoder().decode(await readPack(source + path, pack, signal, 3_000_000)))
                : await source(path);
            if (typeof data !== "string" || data.length > 3_000_000) throw new Error("Invalid interface pack");
            signal.throwIfAborted();
            return decodeBase64(data).buffer;
        });
        signal.throwIfAborted();
        const rows = JSON.parse(new TextDecoder().decode(inflateBounded(new Uint8Array(bytes), 16 * 1024 * 1024)));
        if (!Array.isArray(rows)) throw new Error("Invalid interface definitions");
        pack.definitions = new Map(rows.map(row => {
            if (!Number.isInteger(row?.groupId) || !Array.isArray(row.widgets)) throw new Error("Invalid interface group");
            return [row.groupId, row];
        }));
    })().catch(error => {
        if (!signal.aborted) console.warn("[interfaces] Preload failed, using individual requests", error);
    }).finally(() => { pack.pending = undefined; });
    return pack.pending;
}
