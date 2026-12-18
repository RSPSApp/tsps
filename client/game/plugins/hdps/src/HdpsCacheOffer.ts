import { parsePluginAssetArchive, type PluginAssetOffer } from "../../../../common/plugins/PluginAssets";
import type { VisualAssetBundle } from "../../../../common/cache/VisualAssetBundle";
import type { CacheInfo } from "../../../../rs/cache/CacheInfo";
import { CacheFiles } from "../../../../rs/cache/CacheFiles";
import { pluginAssetStore } from "../../assets/PluginAssetStore";

const DEFAULT_CACHE_DIGEST = "2288827997463c2eecad02f3f6b97efb5be7eee9bb1d181ae53dc65604f90a37";
let cacheInfo: CacheInfo | undefined;
let assetsReady = false;
let assetVersion = 0;

export function hdpsCacheOffer(): PluginAssetOffer {
    let archive = {};
    try {
        archive = parsePluginAssetArchive({ downloadUrl: process.env.REACT_APP_HDPS_CACHE_ZIP_URL || undefined });
    } catch {
        // An invalid optional download address must not stop local ZIP imports.
    }
    return {
        pluginId: "hdps",
        manifestSha256: process.env.REACT_APP_HDPS_CACHE_SHA256 || DEFAULT_CACHE_DIGEST,
        archive,
        validate: validateHdpsCache,
    };
}

const validateHdpsCache: NonNullable<PluginAssetOffer["validate"]> = async (manifest, read) => {
    const files = manifest.files;
    const translations = files.find(file => file.path === "translations.json.gz");
    if (!translations || translations.size > 32 * 1024 * 1024 ||
        !files.some(file => file.path === "cache/" + CacheFiles.DAT2_FILE_NAME) ||
        !files.some(file => file.path === "cache/" + CacheFiles.META_FILE_NAME)) {
        throw new Error("The HDPS cache is incomplete");
    }
    const bytes = await read(translations);
    const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
    const bundle = await new Response(stream).json() as Pick<VisualAssetBundle, "format" | "target">;
    if (!cacheInfo || bundle.format !== 1 || bundle.target?.game !== cacheInfo.game ||
        bundle.target.revision !== cacheInfo.revision || bundle.target.cacheName !== cacheInfo.name) {
        throw new Error("The HDPS cache targets a different OSRS cache");
    }
};

pluginAssetStore.subscribe("hdps", installed => {
    assetVersion++;
    assetsReady = installed;
});

export function hdpsCacheReady(): boolean {
    return assetsReady;
}

/** Check the committed cache before startup applies a saved plugin preference. */
export async function prepareHdpsCache(info: CacheInfo): Promise<void> {
    cacheInfo = info;
    assetsReady = false;
    const version = ++assetVersion;
    try {
        const pack = await pluginAssetStore.current("hdps");
        if (!pack) return;
        await validateHdpsCache(pack.manifest, file => pluginAssetStore.readRange(pack, file.path, 0, file.size));
        if (version === assetVersion) assetsReady = true;
    } catch {
        // An invalid or stale installed cache keeps HDPS off until a compatible import.
    }
}
