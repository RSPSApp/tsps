/** A ZIP source backed by Blob slices so importing a cache never expands it all into memory. */
type Entry = { path: string; method: number; flags: number; size: number; compressedSize: number; offset: number };
const decode = new TextDecoder("utf-8", { fatal: true });

export class PluginAssetZip {
    private constructor(private readonly blob: Blob, private readonly directoryOffset: number,
        private readonly entries: ReadonlyMap<string, Entry>) {}

    static async open(blob: Blob, signal?: AbortSignal): Promise<PluginAssetZip> {
        signal?.throwIfAborted();
        const tailOffset = Math.max(0, blob.size - 65557);
        const bytes = new Uint8Array(await blob.slice(tailOffset).arrayBuffer());
        const tail = new DataView(bytes.buffer);
        let end = bytes.length - 22;
        for (; end >= 0; end--) {
            if (tail.getUint32(end, true) === 0x06054b50 && end + 22 + tail.getUint16(end + 20, true) === bytes.length) break;
        }
        if (end < 0) throw new Error("Select a valid cache ZIP file.");
        const count = tail.getUint16(end + 10, true);
        const length = tail.getUint32(end + 12, true), offset = tail.getUint32(end + 16, true);
        if (tail.getUint16(end + 4, true) || tail.getUint16(end + 6, true) || tail.getUint16(end + 8, true) !== count ||
            !count || count > 8192 || length > 2 * 1024 * 1024 || offset + length !== tailOffset + end) {
            throw new Error("Unsupported cache ZIP directory.");
        }
        const directory = new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
        const view = new DataView(directory.buffer);
        const entries = new Map<string, Entry>();
        let at = 0;
        for (let i = 0; i < count; i++) {
            if (at + 46 > directory.length || view.getUint32(at, true) !== 0x02014b50) throw new Error("Invalid cache ZIP entry.");
            const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true);
            const compressedSize = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true);
            const nameLength = view.getUint16(at + 28, true);
            const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
            if (next > directory.length || view.getUint16(at + 34, true) || flags & 0x41 || (method !== 0 && method !== 8) ||
                size === 0xffffffff || compressedSize === 0xffffffff) throw new Error("Unsupported cache ZIP entry.");
            const path = decode.decode(directory.subarray(at + 46, at + 46 + nameLength));
            if (!/^[a-zA-Z0-9._/-]+$/.test(path) || path.replace(/\/$/, "").split("/").some(part => !part || part === "." || part === "..") ||
                entries.has(path)) throw new Error("Invalid or duplicate cache ZIP path.");
            entries.set(path, { path, flags, method, size, compressedSize, offset: view.getUint32(at + 42, true) });
            at = next;
        }
        if (at !== directory.length) throw new Error("Invalid cache ZIP directory size.");
        signal?.throwIfAborted();
        return new PluginAssetZip(blob, offset, entries);
    }

    size(path: string): number | undefined { return this.entries.get(path)?.size; }

    async *read(path: string, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
        signal?.throwIfAborted();
        const entry = this.entries.get(path);
        if (!entry || entry.offset + 30 > this.directoryOffset) throw new Error("Cache ZIP is missing " + path);
        const header = new DataView(await this.blob.slice(entry.offset, entry.offset + 30).arrayBuffer());
        if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(6, true) !== entry.flags ||
            header.getUint16(8, true) !== entry.method) throw new Error("Invalid cache ZIP file header.");
        const nameLength = header.getUint16(26, true), extraLength = header.getUint16(28, true);
        const start = entry.offset + 30 + nameLength + extraLength;
        if (start + entry.compressedSize > this.directoryOffset ||
            decode.decode(await this.blob.slice(entry.offset + 30, entry.offset + 30 + nameLength).arrayBuffer()) !== path) {
            throw new Error("Invalid cache ZIP file bounds.");
        }
        const compressed = this.blob.slice(start, start + entry.compressedSize).stream();
        const stream = entry.method === 8 ? compressed.pipeThrough(new DecompressionStream("deflate-raw")) : compressed;
        const reader = stream.getReader();
        const abort = () => { void reader.cancel(signal?.reason).catch(() => {}); };
        signal?.addEventListener("abort", abort, { once: true });
        let received = 0;
        try {
            for (;;) {
                signal?.throwIfAborted();
                const next = await reader.read();
                signal?.throwIfAborted();
                if (next.done) break;
                received += next.value.length;
                if (received > entry.size) throw new Error("Cache ZIP file exceeds its declared size.");
                yield next.value;
            }
            if (received !== entry.size) throw new Error("Cache ZIP file is truncated.");
        } finally {
            signal?.removeEventListener("abort", abort);
            await reader.cancel().catch(() => {});
        }
    }
}
