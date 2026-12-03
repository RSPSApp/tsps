import PicoGL, { type VertexArray, type VertexBuffer } from "picogl";
import { ACTOR_AUTHORED_MATERIAL_OFFSET, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, ACTOR_NATIVE_NORMAL_OFFSET, ACTOR_VERTEX_STRIDE } from "./buffer/ActorNormals";
import { VertexBuffer as PackedVertexBuffer } from "./buffer/VertexBuffer";

/** Keep initial actor uploads and buffer-growth rebinds on the same integer layout. */
export function bindActorVertexBuffer(array: VertexArray, buffer: VertexBuffer, positionComponents: 3 | 4 = 4): VertexArray {
    array.vertexAttributeBuffer(0, buffer, {
        type: PicoGL.UNSIGNED_INT, size: positionComponents, stride: ACTOR_VERTEX_STRIDE, integer: true as any,
    });
    for (const [location, offset] of [
        [3, 16],
        [4, ACTOR_NATIVE_NORMAL_OFFSET],
        [5, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET],
        [PackedVertexBuffer.AUTHORED_MATERIAL_LOCATION, ACTOR_AUTHORED_MATERIAL_OFFSET],
    ]) {
        array.vertexAttributeBuffer(location, buffer, {
            type: PicoGL.UNSIGNED_INT, size: 1, stride: ACTOR_VERTEX_STRIDE, offset, integer: true as any,
        });
    }
    return array;
}
