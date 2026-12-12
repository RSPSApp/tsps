export interface PluginAssetChunk { offset: number; size: number; sha256: string }
export interface PluginAssetFile { path: string; size: number; sha256: string; chunks: PluginAssetChunk[] }
export interface PluginAssetManifest {
    format: 1;
    pluginId: string;
    version: string;
    label: string;
    bytes: number;
    files: PluginAssetFile[];
}
export interface PluginAssetArchive { downloadUrl?: string }
export interface PluginAssetOffer {
    pluginId: string;
    manifestSha256: string;
    archive: PluginAssetArchive;
    validate?: (manifest: PluginAssetManifest, read: (file: PluginAssetFile) => Promise<Uint8Array>) => Promise<void>;
}

export function parsePluginAssetArchive(value: unknown): PluginAssetArchive {
    const archive = value as PluginAssetArchive;
    if (!archive || typeof archive !== "object" || Array.isArray(archive)) throw new Error("Invalid cache ZIP offer");
    if (archive.downloadUrl !== undefined) {
        if (typeof archive.downloadUrl !== "string" || archive.downloadUrl.length > 4096) throw new Error("Invalid cache ZIP download URL");
        const url = new URL(archive.downloadUrl);
        if (url.protocol !== "https:" || url.username || url.password) throw new Error("Cache ZIP downloads require HTTPS");
    }
    return { ...(archive.downloadUrl ? { downloadUrl: archive.downloadUrl } : {}) };
}

const DIGEST = /^[a-f0-9]{64}$/;
const ID = /^[a-z][a-z0-9-]{0,63}$/;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

/** Validate complete chunk coverage before making any large asset requests. */
export function parsePluginAssetManifest(input: unknown, expectedPluginId: string): PluginAssetManifest {
    const manifest = input as PluginAssetManifest;
    if (!ID.test(expectedPluginId) || manifest?.format !== 1 || manifest.pluginId !== expectedPluginId ||
        typeof manifest.version !== "string" || !/^[a-zA-Z0-9._-]{1,128}$/.test(manifest.version) ||
        typeof manifest.label !== "string" || manifest.label.length > 200 || !positive(manifest.bytes) ||
        !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 4096) throw new Error("Invalid plugin asset manifest");
    const paths = new Set<string>();
    let total = 0;
    for (const file of manifest.files) {
        if (typeof file.path !== "string" || !/^[a-zA-Z0-9._/-]+$/.test(file.path) ||
            file.path.split("/").some(part => !part || part === "." || part === "..") ||
            paths.has(file.path) || !positive(file.size) || !DIGEST.test(file.sha256) ||
            !Array.isArray(file.chunks) || !file.chunks.length || file.chunks.length > 65536) throw new Error("Invalid plugin asset file");
        paths.add(file.path);
        let offset = 0;
        for (const chunk of file.chunks) {
            if (chunk.offset !== offset || !positive(chunk.size) || chunk.size > 4 * 1024 * 1024 || !DIGEST.test(chunk.sha256)) {
                throw new Error("Invalid plugin asset chunk coverage");
            }
            offset += chunk.size;
        }
        if (offset !== file.size) throw new Error("Incomplete plugin asset file");
        total += file.size;
    }
    if (!Number.isSafeInteger(total) || total !== manifest.bytes) throw new Error("Incorrect plugin asset size");
    return manifest;
}
