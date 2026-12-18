import { HD_WIREFRAME } from "../../game/plugins/hd/HdWireframe";
import type { SdMapData } from "../loader/SdMapData";
import { ACTOR_VERTEX_STRIDE } from "./ActorNormals";
import { packTriangleCorners } from "./TriangleCorners";
import { VertexBuffer } from "./VertexBuffer";

type Geometry = { vertices: Uint8Array; indices: Int32Array };
const prepared = new WeakSet<object>();

export function prepareTriangleCorners(data: Geometry, stride = VertexBuffer.STRIDE): void {
    if (!HD_WIREFRAME || prepared.has(data)) return;
    const { vertices, indices } = packTriangleCorners(data.vertices, data.indices, stride);
    data.vertices = vertices;
    data.indices = indices;
    prepared.add(data);
}

export function prepareMapTriangleCorners(data: Pick<SdMapData, "vertices" | "indices"> & Partial<SdMapData>): void {
    if (!HD_WIREFRAME || prepared.has(data)) return;
    prepareTriangleCorners(data, data.vertexStride);
    if (data.loc) prepareTriangleCorners(data.loc, data.loc.vertexStride);
    if (data.doorVertices && data.doorIndices) {
        const { vertices, indices } = packTriangleCorners(data.doorVertices, data.doorIndices, data.vertexStride ?? VertexBuffer.STRIDE);
        data.doorVertices = vertices;
        data.doorIndices = indices;
    }
    if (data.npcVertices && data.npcIndices) {
        const { vertices, indices } = packTriangleCorners(data.npcVertices, data.npcIndices, data.npcVertexStride ?? ACTOR_VERTEX_STRIDE);
        data.npcVertices = vertices;
        data.npcIndices = indices;
    }
}
