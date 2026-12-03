import { CacheFiles } from "../../../rs/cache/CacheFiles";
import type { PluginCacheMount } from "../../../rs/cache/PluginCacheMount";
import { PluginAssetStore, type ResolvedPluginAssets } from "./PluginAssetStore";

/** Assemble the installed cache once. Shared buffers prevent one full copy per geometry worker. */
export async function mountPluginCache(store: PluginAssetStore, assets: ResolvedPluginAssets,
    options: { prefix?: string; shared?: boolean; signal?: AbortSignal } = {}): Promise<PluginCacheMount> {
    const prefix = options.prefix ?? "cache/";
    const shared = options.shared ?? (typeof SharedArrayBuffer !== "undefined" && globalThis.crossOriginIsolated === true);
    if (!await store.installed(assets)) throw new Error("Download plugin assets before mounting the cache");
    const files = new Map<string, ArrayBuffer>();
    for (const file of assets.manifest.files) {
        options.signal?.throwIfAborted();
        if (!file.path.startsWith(prefix)) continue;
        const name = file.path.slice(prefix.length);
        if (!/^main_file_cache\.(?:dat2|idx\d+)$/.test(name)) continue;
        const buffer = (shared ? new SharedArrayBuffer(file.size) : new ArrayBuffer(file.size)) as ArrayBuffer;
        const view = new Uint8Array(buffer);
        for await (const chunk of store.fileChunks(assets, file.path)) {
            options.signal?.throwIfAborted();
            view.set(chunk.bytes, chunk.offset);
        }
        files.set(name, buffer);
    }
    if (!files.has(CacheFiles.DAT2_FILE_NAME) || !files.has(CacheFiles.META_FILE_NAME)) throw new Error("Plugin cache is incomplete");
    return { format: "dat2", identity: assets.sha256, files: new CacheFiles(files) };
}
