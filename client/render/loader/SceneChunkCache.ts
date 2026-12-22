import type { SceneFragment } from "../buffer/SceneBuffer";

type Chunk = {
    /** Every input the chunk's packing read. Squares stored by older builds have a string, which never matches. */
    signature: Float64Array | string;
    fragment: SceneFragment;
    vertexByteOffset: number;
    vertexOffset: number;
    indexOffset: number;
};

let defaultMaxSquares = 4;
let defaultMaxBytes = 128 << 20;

/** The Performance preset sets these before workers build scenery. */
export function setSceneChunkCacheLimits(maxSquares: number, maxBytes: number): void {
    defaultMaxSquares = Math.max(1, maxSquares | 0);
    defaultMaxBytes = Math.max(0, maxBytes | 0);
}

/**
 * What a worker keeps of the scenery it packed for a map square, per 8x8-tile chunk. A loc-only
 * rebuild (one tree felled) changes one chunk and would otherwise pack every model in the square
 * again; a chunk whose models and positions are unchanged reuses its packed fragment instead.
 *
 * An entry is the chunk's signature (every input the packing reads) and its output, so a reuse
 * is the same geometry that packing would give. The newest squares are kept, within a byte limit.
 */
export class SceneChunkCache {
    private readonly squares = new Map<number, Map<number, Chunk>>();
    private bytes = 0;

    constructor(
        private readonly maxSquares = defaultMaxSquares,
        private readonly maxBytes = defaultMaxBytes,
    ) {}

    /** The square's chunks as stored by the last build of it. */
    chunksOf(squareId: number): ReadonlyMap<number, Chunk> | undefined {
        return this.squares.get(squareId);
    }

    /** IndexedDB clones shared buffer views once, rather than storing another copy of the mesh. */
    geometryView(squareId: number, vertices: Uint8Array, indices: Int32Array): Map<number, Chunk> | undefined {
        const chunks = this.squares.get(squareId);
        if (!chunks) return undefined;
        const result = new Map<number, Chunk>();
        for (const [key, chunk] of chunks) {
            const fragment = chunk.fragment;
            const vertexBytes = chunk.vertexByteOffset, indexCount = chunk.indexOffset;
            if (vertexBytes + fragment.vertexBytes.length > vertices.length ||
                indexCount + fragment.indices.length > indices.length) return undefined;
            result.set(key, { ...chunk, fragment: {
                ...fragment,
                vertexBytes: vertices.subarray(vertexBytes, vertexBytes + fragment.vertexBytes.length),
                indices: indices.subarray(indexCount, indexCount + fragment.indices.length),
                indexBase: chunk.vertexOffset,
            } });
        }
        return result;
    }

    /** Replaces a square's chunks with the ones its latest build used (older ones are gone). */
    store(squareId: number, chunks: Map<number, Chunk>): void {
        const previous = this.squares.get(squareId);
        if (previous) this.bytes -= SceneChunkCache.size(previous);
        this.squares.delete(squareId);
        const size = SceneChunkCache.size(chunks);
        if (size > this.maxBytes) return;
        this.squares.set(squareId, chunks);
        this.bytes += size;
        for (const id of this.squares.keys()) {
            if (this.squares.size <= this.maxSquares && this.bytes <= this.maxBytes) break;
            if (id === squareId) continue;
            this.bytes -= SceneChunkCache.size(this.squares.get(id)!);
            this.squares.delete(id);
        }
    }

    /** Whether a square of this many bytes could be stored at all. */
    fits(bytes: number): boolean {
        return bytes <= this.maxBytes;
    }

    /** Drops a square's chunks, as storing chunks too big to keep does. */
    forget(squareId: number): void {
        const previous = this.squares.get(squareId);
        if (previous) this.bytes -= SceneChunkCache.size(previous);
        this.squares.delete(squareId);
    }

    clear(): void {
        this.squares.clear();
        this.bytes = 0;
    }

    private static size(chunks: Map<number, Chunk>): number {
        let size = 0;
        const buffers = new Set<ArrayBufferLike>();
        for (const chunk of chunks.values()) {
            buffers.add(chunk.fragment.vertexBytes.buffer);
            buffers.add(chunk.fragment.indices.buffer);
            size += typeof chunk.signature === "string" ? chunk.signature.length * 2 : chunk.signature.byteLength;
        }
        for (const buffer of buffers) size += buffer.byteLength;
        return size;
    }
}
