/** An unchanged file inside a separately installed plugin cache. */
export interface VisualFileReference {
    cache: string;
    index: number;
    archive: number;
    file: number;
    byteOrder?: "big" | "little";
}
export type VisualBytes = string | VisualFileReference;
export type VisualFileReader = (reference: VisualFileReference) => Int8Array;

export function visualBytes(data: VisualBytes, read?: VisualFileReader): Int8Array {
    if (typeof data !== "string") {
        if (!read) throw new Error("The plugin's native cache is not mounted");
        if (!Number.isSafeInteger(data.index) || data.index < 0 || data.index > 254 ||
            !Number.isSafeInteger(data.archive) || data.archive < 0 ||
            !Number.isSafeInteger(data.file) || data.file < 0) throw new Error("Invalid visual cache reference");
        return read(data);
    }
    const raw = atob(data), result = new Int8Array(raw.length);
    for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i);
    return result;
}
