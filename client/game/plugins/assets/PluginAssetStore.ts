import { parsePluginAssetManifest, type PluginAssetManifest, type PluginAssetOffer } from "../../../common/plugins/PluginAssets";
import { PluginAssetZip } from "./PluginAssetZip";

export interface PluginAssetStorage {
    get(pluginId: string, key: string): Promise<Uint8Array | undefined>;
    put(pluginId: string, key: string, bytes: Uint8Array): Promise<void>;
    remove(pluginId: string): Promise<void>;
}
export type PluginAssetProgress = { received: number; total: number; file: string };
export type ResolvedPluginAssets = { manifest: PluginAssetManifest; sha256: string };
const prefix = "rsps-plugin-assets:";
const encoder = new TextEncoder(), decoder = new TextDecoder();

/** Reserve ownership before waiting, so superseded downloads cannot outlive a removal. */
export class PluginStoreOperations {
    private readonly active = new Map<string, { controller: AbortController; done: Promise<void> }>();
    async run(id: string, action: (signal: AbortSignal) => Promise<void>, signal?: AbortSignal): Promise<void> {
        signal?.throwIfAborted();
        const previous = this.active.get(id), controller = new AbortController();
        const abort = () => controller.abort(signal?.reason);
        signal?.addEventListener("abort", abort, { once: true });
        const task = { controller, done: Promise.resolve() };
        task.done = Promise.resolve().then(async () => {
            await previous?.done.catch(() => {});
            await action(controller.signal);
        });
        this.active.set(id, task);
        previous?.controller.abort();
        try { await task.done; }
        finally {
            signal?.removeEventListener("abort", abort);
            if (this.active.get(id) === task) this.active.delete(id);
        }
    }
}

export async function pluginAssetDigest(bytes: Uint8Array): Promise<string> {
    const hash = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export class BrowserPluginAssetStorage implements PluginAssetStorage {
    constructor(private readonly namespace = prefix) {}
    private url(key: string): string { return new URL("/__plugin_assets__/" + encodeURIComponent(key), globalThis.location.origin).href; }
    async get(id: string, key: string): Promise<Uint8Array | undefined> {
        const response = await (await caches.open(this.namespace + id)).match(this.url(key));
        return response ? new Uint8Array(await response.arrayBuffer()) : undefined;
    }
    async put(id: string, key: string, bytes: Uint8Array): Promise<void> {
        await (await caches.open(this.namespace + id)).put(this.url(key), new Response(bytes as Uint8Array<ArrayBuffer>));
    }
    async remove(id: string): Promise<void> { await caches.delete(this.namespace + id); }
}

/** Persist verified cache packs independently of the stock game cache. */
export class PluginAssetStore {
    private readonly operations = new PluginStoreOperations();
    private readonly listeners = new Map<string, Set<(installed: boolean) => void>>();
    constructor(private readonly storage: PluginAssetStorage = new BrowserPluginAssetStorage()) {}

    subscribe(pluginId: string, listener: (installed: boolean) => void): () => void {
        let listeners = this.listeners.get(pluginId);
        if (!listeners) this.listeners.set(pluginId, listeners = new Set());
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
            if (!listeners.size) this.listeners.delete(pluginId);
        };
    }

    private notify(pluginId: string, installed: boolean): void {
        for (const listener of this.listeners.get(pluginId) ?? []) {
            try { listener(installed); }
            catch (error) { console.error("Plugin asset change listener failed", error); }
        }
    }

    async installed(assets: ResolvedPluginAssets): Promise<boolean> {
        return (await this.current(assets.manifest.pluginId))?.sha256 === assets.sha256;
    }

    async importZip(offer: PluginAssetOffer, file: Blob, signal?: AbortSignal,
        progress?: (value: PluginAssetProgress) => void): Promise<ResolvedPluginAssets> {
        if (!/^[a-f0-9]{64}$/.test(offer.manifestSha256)) throw new Error("Invalid asset manifest checksum");
        let installed: ResolvedPluginAssets | undefined;
        await this.operations.run(offer.pluginId, async activeSignal => {
            const zip = await PluginAssetZip.open(file, activeSignal);
            const size = zip.size("manifest.json");
            if (!size || size > 1024 * 1024) throw new Error("Cache ZIP must contain manifest.json at its root.");
            const bytes = new Uint8Array(size);
            let at = 0;
            for await (const part of zip.read("manifest.json", activeSignal)) { bytes.set(part, at); at += part.length; }
            const sha256 = await pluginAssetDigest(bytes);
            if (sha256 !== offer.manifestSha256) throw new Error("Cache ZIP is for a different asset release.");
            const manifest = parsePluginAssetManifest(JSON.parse(decoder.decode(bytes)), offer.pluginId);
            // Check all entries before writing chunks. Existing installations stay active on failure.
            for (const row of manifest.files) {
                if (zip.size(row.path) !== row.size) throw new Error("Cache ZIP has a missing or incorrect file: " + row.path);
            }
            await offer.validate?.(manifest, async file => {
                const data = new Uint8Array(file.size);
                let offset = 0;
                for await (const part of zip.read(file.path, activeSignal)) {
                    data.set(part, offset);
                    offset += part.length;
                }
                if (offset !== file.size || await pluginAssetDigest(data) !== file.sha256) {
                    throw new Error("Cache ZIP file checksum mismatch: " + file.path);
                }
                return data;
            });
            let received = 0;
            for (const row of manifest.files) {
                let index = 0, filled = 0, buffer = new Uint8Array(row.chunks[0].size);
                for await (const part of zip.read(row.path, activeSignal)) {
                    for (let offset = 0; offset < part.length;) {
                        const length = Math.min(buffer.length - filled, part.length - offset);
                        buffer.set(part.subarray(offset, offset + length), filled);
                        offset += length;
                        filled += length;
                        if (filled === buffer.length) {
                            const chunk = row.chunks[index];
                            if (await pluginAssetDigest(buffer) !== chunk.sha256) throw new Error("Cache ZIP chunk checksum mismatch: " + row.path);
                            activeSignal.throwIfAborted();
                            await this.storage.put(manifest.pluginId, "chunk:" + chunk.sha256, buffer);
                            received += buffer.length;
                            progress?.({ received, total: manifest.bytes, file: row.path });
                            index++;
                            filled = 0;
                            buffer = new Uint8Array(row.chunks[index]?.size ?? 0);
                        }
                    }
                }
                if (filled || index !== row.chunks.length) throw new Error("Cache ZIP file is incomplete: " + row.path);
            }
            const assets = { manifest, sha256 };
            await this.commit(assets, activeSignal);
            installed = assets;
        }, signal);
        return installed!;
    }

    private async commit(assets: ResolvedPluginAssets, signal: AbortSignal): Promise<void> {
        const id = assets.manifest.pluginId;
        const bytes = encoder.encode(JSON.stringify(assets));
        signal.throwIfAborted();
        // The current record publishes the verified pack in one write.
        await this.storage.put(id, "current", bytes);
        this.notify(id, true);
    }

    async current(pluginId: string): Promise<ResolvedPluginAssets | undefined> {
        if (!/^[a-z][a-z0-9-]{0,63}$/.test(pluginId)) throw new Error("Invalid plugin asset owner");
        const bytes = await this.storage.get(pluginId, "current");
        if (!bytes) return undefined;
        const assets = JSON.parse(decoder.decode(bytes)) as ResolvedPluginAssets;
        parsePluginAssetManifest(assets.manifest, pluginId);
        if (typeof assets.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(assets.sha256)) throw new Error("Invalid installed asset manifest checksum");
        return assets;
    }

    async readRange(assets: ResolvedPluginAssets, filePath: string, offset: number, length: number): Promise<Uint8Array> {
        const file = assets.manifest.files.find(file => file.path === filePath);
        if (!file || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > file.size) {
            throw new Error("Invalid plugin asset range");
        }
        const result = new Uint8Array(length), end = offset + length;
        for (const chunk of file.chunks) {
            const from = Math.max(offset, chunk.offset), to = Math.min(end, chunk.offset + chunk.size);
            if (from >= to) continue;
            const bytes = await this.storage.get(assets.manifest.pluginId, "chunk:" + chunk.sha256);
            if (!bytes || bytes.length !== chunk.size || await pluginAssetDigest(bytes) !== chunk.sha256) throw new Error("Plugin asset chunk is missing or damaged");
            result.set(bytes.subarray(from - chunk.offset, to - chunk.offset), from - offset);
        }
        return result;
    }

    async remove(pluginId: string): Promise<void> {
        if (!/^[a-z][a-z0-9-]{0,63}$/.test(pluginId)) throw new Error("Invalid plugin asset owner");
        return this.operations.run(pluginId, async () => {
            await this.storage.remove(pluginId);
            this.notify(pluginId, false);
        });
    }

    async *fileChunks(assets: ResolvedPluginAssets, filePath: string): AsyncGenerator<{ offset: number; bytes: Uint8Array }> {
        const file = assets.manifest.files.find(file => file.path === filePath);
        if (!file) throw new Error("Unknown plugin asset file");
        for (const chunk of file.chunks) {
            const bytes = await this.storage.get(assets.manifest.pluginId, "chunk:" + chunk.sha256);
            if (!bytes || bytes.length !== chunk.size || await pluginAssetDigest(bytes) !== chunk.sha256) throw new Error("Plugin asset chunk is missing or damaged");
            yield { offset: chunk.offset, bytes };
        }
    }
}

export const pluginAssetStore = new PluginAssetStore();
