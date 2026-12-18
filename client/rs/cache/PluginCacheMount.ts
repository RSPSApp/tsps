import type { VisualFileReader } from "../../common/cache/VisualFile";
import { CacheFiles } from "./CacheFiles";
import { CacheSystem } from "./CacheSystem";
import { MemoryStore } from "./store/MemoryStore";

/** Portable across the main thread and geometry workers. Buffers may be shared. */
export interface PluginCacheMount { format: "dat2"; identity: string; files: CacheFiles }

export function openPluginCaches(mounts?: ReadonlyMap<string, PluginCacheMount>): {
    readFile: VisualFileReader;
    readNamedFile(cache: string, index: number, name: string, file: number): Int8Array | undefined;
} | undefined {
    if (!mounts?.size) return undefined;
    const systems = new Map<string, CacheSystem>();
    const getSystem = (cache: string): CacheSystem => {
        const mount = mounts.get(cache);
        if (!mount || mount.format !== "dat2") throw new Error("Plugin cache is not installed: " + cache);
        let system = systems.get(cache);
        if (!system) {
            const store = MemoryStore.fromFiles(mount.files);
            system = new CacheSystem(CacheSystem.loadIndicesFromStore("dat2", store), store, "dat2");
            systems.set(cache, system);
        }
        return system;
    };
    return {
        readFile(reference) {
            const data = getSystem(reference.cache).getIndex(reference.index).getFile(reference.archive, reference.file)?.data;
            if (!data) throw new Error(`Missing native cache file ${reference.cache}/${reference.index}/${reference.archive}/${reference.file}`);
            return data;
        },
        readNamedFile(cache, indexId, name, file) {
            const index = getSystem(cache).getIndex(indexId);
            const archive = index.getArchiveId(name);
            return archive < 0 ? undefined : index.getFile(archive, file)?.data;
        },
    };
}

export function pluginCacheFileReader(mounts?: ReadonlyMap<string, PluginCacheMount>): VisualFileReader | undefined {
    return openPluginCaches(mounts)?.readFile;
}
