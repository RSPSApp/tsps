import type { SdMapData } from "./loader/SdMapData";
import { ACTOR_VERTEX_STRIDE } from "./buffer/ActorNormals";
import { VertexBuffer } from "./buffer/VertexBuffer";
import { getPerformancePolicy } from "../game/performance/PerformancePolicy";

type GeometrySource = { data: Uint8Array | Int32Array; stride: number; index: boolean };

/** Geometry only: textures and publication still finish together after these copies complete. */
export function mapGeometrySources(data: Partial<SdMapData>, npcs = false): GeometrySource[] {
    const sources: GeometrySource[] = [];
    const add = (vertices: Uint8Array | undefined, indices: Int32Array | undefined, stride = VertexBuffer.STRIDE) => {
        if (!vertices?.byteLength || !indices?.byteLength) return;
        sources.push({ data: vertices, stride, index: false }, { data: indices, stride: 4, index: true });
    };
    add(data.vertices, data.indices, data.vertexStride);
    add(data.doorVertices, data.doorIndices, data.vertexStride);
    add(data.loc?.vertices, data.loc?.indices, data.loc?.vertexStride);
    if (npcs) add(data.npcVertices, data.npcIndices, ACTOR_VERTEX_STRIDE);
    return sources;
}

/** What one frame may spend on new squares: bytes and time per square's copy, and time over all of them. */
export type MapUploadBudget = { bytes: number; copyMs: number; applyMs: number };

/**
 * A frame that draws the scene copies little, so that walking stays smooth. While the last scene is
 * held after a teleport (SceneFrameHold) nothing moves, and the copy is all the player waits for.
 */
export function mapUploadBudget(sceneHeld: boolean): MapUploadBudget {
    return sceneHeld
        ? { bytes: getPerformancePolicy().heldMapUploadBytes, copyMs: 12, applyMs: 16 }
        : MapGeometryUpload.DRAWN_FRAME;
}

export class MapGeometryUpload<T> {
    static readonly CHUNK_BYTES = 256 * 1024;
    static readonly FRAME_BYTES = 2 * 1024 * 1024;
    static readonly DRAWN_FRAME: MapUploadBudget = { bytes: MapGeometryUpload.FRAME_BYTES, copyMs: 2, applyMs: 4 };
    private sourceIndex = 0;
    private offset = 0;
    private readonly buffers = new Map<ArrayBufferView, T>();

    constructor(
        private readonly sources: GeometrySource[],
        private readonly create: (source: GeometrySource) => T,
        private readonly write: (buffer: T, bytes: Uint8Array, offset: number) => void,
        private readonly release: (buffer: T) => void,
    ) {}

    step(budget: MapUploadBudget = MapGeometryUpload.DRAWN_FRAME): boolean {
        const start = performance.now();
        let copied = 0;
        while (this.sourceIndex < this.sources.length) {
            const remaining = Math.floor((budget.bytes - copied) / 4) * 4;
            if (remaining === 0) break;
            const source = this.sources[this.sourceIndex];
            let buffer = this.buffers.get(source.data);
            if (!buffer) {
                buffer = this.create(source);
                this.buffers.set(source.data, buffer);
            }
            const size = Math.min(MapGeometryUpload.CHUNK_BYTES, remaining, source.data.byteLength - this.offset);
            this.write(buffer, new Uint8Array(source.data.buffer, source.data.byteOffset + this.offset, size), this.offset);
            this.offset += size;
            copied += size;
            if (this.offset === source.data.byteLength) {
                this.sourceIndex++;
                this.offset = 0;
            }
            if (copied >= budget.bytes || performance.now() - start >= budget.copyMs) break;
        }
        return this.sourceIndex === this.sources.length;
    }

    take(): Map<ArrayBufferView, T> {
        if (this.sourceIndex !== this.sources.length) throw new Error("Map geometry upload is incomplete");
        const result = new Map(this.buffers);
        this.buffers.clear();
        this.sources.length = 0;
        return result;
    }

    dispose(): void {
        for (const buffer of this.buffers.values()) this.release(buffer);
        this.buffers.clear();
        this.sources.length = 0;
    }
}
