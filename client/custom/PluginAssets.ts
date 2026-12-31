import { encodeBase64, decodeBase64, inflateBounded } from "../common/network/ChunkedPluginMessages";
import { isPluginPreview, RAW_HUB, verifiedDownload } from "../runelite/client/plugins/hubRelease";

const limit = 64 * 1024 * 1024;
type Pack = { bytes?: Uint8Array; pending?: Promise<void>; progress: number };
const packs = new Map<string, Pack>();
let selection = new AbortController();

async function download(hash: string, pack: Pack, signal: AbortSignal) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid plugin asset hash");
    const preview = isPluginPreview();
    const url = (preview ? "/plugin-preview/cache/" : RAW_HUB + "/cache-v1/") + hash + ".bin";
    const cache = !preview && typeof caches !== "undefined" ? await caches.open("tsps-plugin-assets-v1").catch(() => undefined) : undefined;
    const bytes = await verifiedDownload(url, hash, cache, () => readPack(url, pack, signal));
    if (bytes.byteLength > limit) throw new Error("Oversized asset pack");
    pack.bytes = new Uint8Array(bytes);
}

async function readPack(url: string, pack: { progress: number }, signal: AbortSignal, maxBytes = limit) {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]), credentials: "omit" });
    if (!response.ok || !response.body) throw new Error("Asset pack unavailable");
    const reader = response.body.getReader();
    const total = Number(response.headers.get("content-length"));
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes || total > maxBytes) {
            await reader.cancel();
            throw new Error("Oversized asset pack");
        }
        chunks.push(value);
        if (total > 0) pack.progress = Math.min(0.99, size / total);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
    return bytes.buffer;
}

function getPack(hash: string): Pack {
    let pack = packs.get(hash);
    if (!pack) {
        pack = { progress: 0 };
        packs.set(hash, pack);
    }
    if (!pack.bytes && !pack.pending) {
        pack.progress = 0;
        const current = pack;
        current.pending = download(hash, current, selection.signal).finally(() => { current.pending = undefined; });
    }
    return pack;
}

// The login screen may precede a world restart. Only use the snapshot the game socket confirms.
type InterfacePack = { hash: string; progress: number; definitions?: Map<number, any>; pending?: Promise<void> };
let interfaces: InterfacePack | undefined;
let confirmedHash: string | undefined;

export function confirmInterfacePack(hash?: string): void {
    confirmedHash = hash;
}

export function preloadedInterface(id: number) {
    if (interfaces && interfaces.hash === confirmedHash) return interfaces.definitions?.get(id);
}

export function prefetchInterfaces(hash: unknown, source: string | ((path: string) => Promise<unknown>)) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return;
    const path = "/api/interfaces/preload/" + hash;
    const pack: InterfacePack = { hash, progress: 0 };
    interfaces = pack;
    const signal = selection.signal;
    pack.pending = (async () => {
        const cache = typeof caches !== "undefined" ? await caches.open("tsps-interfaces-v1").catch(() => undefined) : undefined;
        const bytes = await verifiedDownload(path, hash, cache, async () => {
            signal.throwIfAborted();
            const data = typeof source === "string"
                ? JSON.parse(new TextDecoder().decode(await readPack(source + path, pack, signal, 3_000_000)))
                : await source(path);
            if (typeof data !== "string" || data.length > 3_000_000) throw new Error("Invalid interface pack");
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

export function resetAssetPacks(): void {
    interfaces = undefined;
    confirmedHash = undefined;
    selection.abort();
    selection = new AbortController();
    packs.clear();
}

export function prefetchAssetPacks(hashes: unknown): void {
    if (!Array.isArray(hashes)) return;
    for (const hash of hashes) {
        if (typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash)) {
            // A failed prefetch gets another attempt at login.
            void getPack(hash).pending?.catch(() => {});
        }
    }
}

export function waitForAssets(progress: (percent: number) => void): Promise<void> | undefined {
    const snapshot = interfaces;
    const pending = snapshot?.pending;
    if (!pending && ![...packs.values()].some(pack => !pack.bytes)) return;
    const signal = selection.signal;
    const required = [...packs.keys()].map(getPack);
    // Interface loading is optional. Keep fetching in the background on a slow link.
    let done = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const preload = pending && Promise.race([
        pending,
        new Promise<void>(resolve => { timeout = setTimeout(resolve, 750); }),
    ]).then(() => { done = true; });
    const update = () => {
        const loaded = required.reduce((sum, p) => sum + (p.bytes ? 1 : p.progress), 0);
        const extra = pending && snapshot ? (done ? 1 : snapshot.progress) : 0;
        progress(Math.floor(100 * (loaded + extra) / (required.length + Number(!!pending))));
    };
    update();
    const timer = setInterval(update, 100);
    return Promise.all([preload, ...required.map(p => p.pending)]).then(() => signal.throwIfAborted()).finally(() => {
        clearInterval(timer);
        clearTimeout(timeout);
    });
}

function slice(bytes: Uint8Array, [offset, length]: [number, number]) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1 || offset + length > bytes.length)
        throw new Error("Invalid plugin asset range");
    return encodeBase64(bytes.subarray(offset, offset + length));
}

// Login mappings are authoritative even when the selected world restarted during prefetch.
export async function resolveAssetRows(rows: any[], sprites: (id: number, data: string) => void) {
    const signal = selection.signal;
    const required = new Map(rows.map(row => [row.hash ?? row.pack, getPack(row.hash ?? row.pack)]));
    await Promise.all([...required.values()].map(pack => pack.pending));
    signal.throwIfAborted();
    const models = [], animations = [];
    for (const row of rows) {
        const bytes = required.get(row.hash ?? row.pack)!.bytes!;
        if (row.kind === "seq") {
            const { pack, mapRanges, ...seq } = row;
            seq.frames = row.frames.map((range: [number, number]) => slice(bytes, range));
            if (mapRanges) seq.framemaps = Object.fromEntries(Object.keys(mapRanges).map(id => [id, slice(bytes, mapRanges[id])]));
            animations.push(seq);
        } else {
            for (const asset of row.assets) {
                if (!Number.isInteger(asset.id) || (asset.kind === "sprite"
                    ? asset.id < 2500000 || asset.id > 2599999
                    : asset.kind !== "model" || asset.id < 5000000 || asset.id > 5999999))
                    throw new Error("Invalid plugin asset ID");
                const data = slice(bytes, asset.range);
                if (asset.kind === "sprite") sprites(asset.id, data);
                else if (asset.kind === "model") models.push({ id: asset.id, data });
            }
        }
    }
    return [...(models.length ? [{ key: "customModels", rows: models }] : []),
        ...(animations.length ? [{ key: "customAnimations", rows: animations }] : [])];
}
