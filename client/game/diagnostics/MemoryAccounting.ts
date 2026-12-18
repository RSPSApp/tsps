/**
 * Tracks WebAssembly.Memory buffers created through WebAssembly.instantiate/instantiateStreaming
 * (wasm-gzip, wasm-bz2, ogg-vorbis, xxhash-wasm, etc). Queries read the live buffer size.
 */

const wasmMemories = new Set<WebAssembly.Memory>();

function isMemoryLike(value: unknown): value is WebAssembly.Memory {
    if (!value || typeof value !== "object") return false;
    try {
        return (value as WebAssembly.Memory).buffer instanceof ArrayBuffer;
    } catch {
        return false;
    }
}

export function registerWasmMemory(memory: unknown): void {
    if (isMemoryLike(memory)) wasmMemories.add(memory);
}

export function wasmMemoryBytes(): number {
    let total = 0;
    for (const memory of wasmMemories) {
        try {
            total += memory.buffer.byteLength;
        } catch {
            wasmMemories.delete(memory);
        }
    }
    return total;
}

export function resetWasmMemoryTracking(): void {
    wasmMemories.clear();
}

function registerInstantiated(value: unknown): void {
    if (!value || typeof value !== "object") return;
    const result = value as { instance?: { exports?: Record<string, unknown> }; exports?: Record<string, unknown> };
    const exports = result.instance?.exports ?? result.exports;
    if (exports && isMemoryLike(exports.memory)) registerWasmMemory(exports.memory);
}

/** Patches WebAssembly instantiation once so every retained module memory is measurable. */
/** Snapshot helper for audio systems that expose estimated retained byte counts. */
export function audioBufferBytes(buffer: AudioBuffer | null | undefined): number {
    if (!buffer) return 0;
    try {
        return Math.max(0, buffer.length) * Math.max(1, buffer.numberOfChannels) * 4;
    } catch {
        return 0;
    }
}

export function instrumentWebAssembly(): () => void {
    if (typeof WebAssembly === "undefined") return () => {};
    const w = WebAssembly as unknown as {
        instantiate: (...args: unknown[]) => unknown;
        instantiateStreaming?: (...args: unknown[]) => unknown;
    };
    const originalInstantiate = w.instantiate;
    const originalStreaming = w.instantiateStreaming;
    const wrap = (original: (...args: unknown[]) => unknown) =>
        function (this: unknown, ...args: unknown[]) {
            const result = original.apply(WebAssembly, args);
            if (result && typeof (result as Promise<unknown>).then === "function") {
                return (result as Promise<unknown>).then((value) => {
                    registerInstantiated(value);
                    return value;
                });
            }
            registerInstantiated(result);
            return result;
        };
    try {
        w.instantiate = wrap(originalInstantiate);
        if (typeof originalStreaming === "function") w.instantiateStreaming = wrap(originalStreaming);
    } catch {}
    return () => {
        try {
            w.instantiate = originalInstantiate;
            if (typeof originalStreaming === "function") w.instantiateStreaming = originalStreaming;
        } catch {}
    };
}
