import { encodeBase64 } from "../common/network/ChunkedPluginMessages";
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

async function readPack(url: string, pack: Pack, signal: AbortSignal) {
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
        if (size > limit || total > limit) {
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

export function resetAssetPacks(): void {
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
    if (![...packs.values()].some(pack => !pack.bytes)) return;
    const signal = selection.signal;
    const required = [...packs.keys()].map(getPack);
    const update = () => progress(Math.floor(100 * required.reduce((sum, p) => sum + (p.bytes ? 1 : p.progress), 0) / required.length));
    update();
    const timer = setInterval(update, 100);
    return Promise.all(required.map(p => p.pending)).then(() => signal.throwIfAborted()).finally(() => clearInterval(timer));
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
