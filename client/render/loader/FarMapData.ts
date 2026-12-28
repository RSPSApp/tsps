import type { DrawRange } from "../DrawRange";
import { VertexBuffer } from "../buffer/VertexBuffer";
import type { LocGeometryData, SdMapData } from "./SdMapData";

/** Retain only vertices and indices addressed by the far draw lists. Offsets are byte offsets. */
export function compactFarGeometry(vertices: Uint8Array, indices: Int32Array,
    lists: readonly DrawRange[][], stride = VertexBuffer.STRIDE): { vertices: Uint8Array; indices: Int32Array; ranges: DrawRange[][] } {
    // Typed arrays sized up front and a byte copy per vertex, not a Map, growing arrays and a
    // subarray per vertex: those were a large share of the garbage a map square's build made.
    const vertexCount = Math.floor(vertices.length / stride);
    let indexBound = 0;
    for (const list of lists) for (const range of list) indexBound += range[1];
    const remap = new Int32Array(vertexCount).fill(-1);
    const sourceVertices = new Int32Array(vertexCount);
    const packedIndices = new Int32Array(indexBound);
    let sourceCount = 0, packedCount = 0;
    const blendedOffsets = new Map<string, number>();
    const ranges = lists.map(list => list.map(range => {
        const next = Object.assign([0, range[1], range[2]], range) as DrawRange;
        const key = range.hdBlendSlot === undefined ? undefined : `${range[0]}:${range[1]}`;
        const previous = key === undefined ? undefined : blendedOffsets.get(key);
        next[0] = previous ?? packedCount * 4;
        if (previous !== undefined) return next;
        if (key !== undefined) blendedOffsets.set(key, next[0]);
        for (let i = range[0] / 4; i < range[0] / 4 + range[1]; i++) {
            const source = indices[i];
            let target = remap[source];
            if (target === -1) {
                target = sourceCount;
                remap[source] = target;
                sourceVertices[sourceCount++] = source;
            }
            packedIndices[packedCount++] = target;
        }
        return next;
    }));
    const packedVertices = new Uint8Array(sourceCount * stride);
    for (let target = 0; target < sourceCount; target++) {
        const from = sourceVertices[target] * stride, to = target * stride;
        for (let b = 0; b < stride; b++) packedVertices[to + b] = vertices[from + b];
    }
    return {
        vertices: packedVertices,
        indices: packedCount === indexBound ? packedIndices : packedIndices.slice(0, packedCount),
        ranges,
    };
}

function compactGroup(group: LocGeometryData): void {
    const packed = compactFarGeometry(group.vertices, group.indices, [group.drawRangesLod, group.drawRangesLodAlpha], group.vertexStride);
    group.vertices = packed.vertices;
    group.indices = packed.indices;
    group.drawRanges = group.drawRangesLod = packed.ranges[0];
    group.drawRangesAlpha = group.drawRangesLodAlpha = packed.ranges[1];
    group.modelTextureData = group.modelTextureDataLod;
    group.modelTextureDataAlpha = group.modelTextureDataLodAlpha;
    group.drawRangesPlanes = group.drawRangesLodPlanes;
    group.drawRangesAlphaPlanes = group.drawRangesLodAlphaPlanes;
    group.drawRangesInteract = group.drawRangesInteractAlpha = group.drawRangesInteractLod = group.drawRangesInteractLodAlpha = [];
    group.modelTextureDataInteract = group.modelTextureDataInteractAlpha = group.modelTextureDataInteractLod = group.modelTextureDataInteractLodAlpha = new Uint16Array(64);
}

/** Far squares keep ground/height metadata, but no full meshes, animation frames or pick meshes. */
export function compactFarMap(data: SdMapData): SdMapData {
    const terrain = { ...data } as unknown as LocGeometryData;
    compactGroup(terrain);
    for (const key of ["vertices", "indices", "drawRanges", "drawRangesAlpha", "drawRangesLod", "drawRangesLodAlpha",
        "modelTextureData", "modelTextureDataAlpha", "modelTextureDataLod", "modelTextureDataLodAlpha",
        "drawRangesPlanes", "drawRangesAlphaPlanes", "drawRangesLodPlanes", "drawRangesLodAlphaPlanes",
        "drawRangesInteract", "drawRangesInteractAlpha", "drawRangesInteractLod", "drawRangesInteractLodAlpha",
        "modelTextureDataInteract", "modelTextureDataInteractAlpha", "modelTextureDataInteractLod", "modelTextureDataInteractLodAlpha"] as const) {
        (data as unknown as Record<string, unknown>)[key] = terrain[key];
    }
    compactGroup(data.loc);
    // Doors and their animations are foreground detail. The static horizon cannot promise their live state.
    data.doorVertices = new Uint8Array(0); data.doorIndices = new Int32Array(0);
    for (const key of Object.keys(data)) {
        if (key.startsWith("doorDrawRanges")) (data as unknown as Record<string, unknown>)[key] = key.endsWith("Planes") ? new Uint8Array(0) : [];
        if (key.startsWith("doorModelTextureData")) (data as unknown as Record<string, unknown>)[key] = new Uint16Array(64);
    }
    data.farOnly = true;
    data.objSurfaceHeights = undefined;
    data.roofLocPlanes = undefined;
    data.tileLocOffsetsByLevel = []; data.tileLocIdsByLevel = []; data.tileLocTypeRotByLevel = [];
    data.locsAnimated = []; data.npcs = [];
    data.npcVertices = new Uint8Array(0); data.npcIndices = new Int32Array(0);
    data.terrainPickTileOffsets = new Uint32Array(0);
    data.terrainPickVertices = new Float32Array(0);
    data.terrainPickPlanes = new Uint8Array(0);
    data.minimapTerrain = []; data.minimapPlacements = []; data.minimapIcons = []; data.worldMapIcons = [];
    return data;
}

/** Deduplicate aliased far/full arrays when transferring ownership out of a worker. */
export function mapTransferables(data: SdMapData): ArrayBuffer[] {
    const buffers = new Set<ArrayBuffer>();
    const seen = new Set<object>();
    const visit = (value: unknown): void => {
        if (!value || typeof value !== "object" || seen.has(value)) return;
        seen.add(value);
        if (ArrayBuffer.isView(value)) { if (value.buffer instanceof ArrayBuffer) buffers.add(value.buffer); }
        else if (value instanceof Map) for (const entry of value.values()) visit(entry);
        else if (Array.isArray(value)) value.forEach(visit);
        else for (const entry of Object.values(value)) visit(entry);
    };
    visit(data);
    return [...buffers];
}
