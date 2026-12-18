import PicoGL, { type VertexArray, type VertexBuffer } from "picogl";
import { actorMaterialOffset, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, ACTOR_NATIVE_NORMAL_OFFSET,
    NATIVE_ACTOR_VERTEX_STRIDE, type ActorVertexStride } from "./buffer/ActorNormals";
import { VertexBuffer as PackedVertexBuffer } from "./buffer/VertexBuffer";

/** Initial uploads and buffer-growth rebinds use the interleaved buffer's byte stride. */
export function bindActorVertexBuffer(array: VertexArray, buffer: VertexBuffer, positionComponents: 3 | 4 = 4): VertexArray {
    const stride = buffer.itemSize as ActorVertexStride;
    array.vertexAttributeBuffer(0, buffer, {
        type: PicoGL.UNSIGNED_INT, size: positionComponents, stride, integer: true as any,
    });
    const bindWord = (location: number, offset: number) => array.vertexAttributeBuffer(location, buffer, {
        type: PicoGL.UNSIGNED_INT, size: 1, stride, offset, integer: true as any,
    });
    bindWord(3, 16);
    bindWord(PackedVertexBuffer.AUTHORED_MATERIAL_LOCATION, actorMaterialOffset(stride));
    if (stride === NATIVE_ACTOR_VERTEX_STRIDE) {
        bindWord(4, ACTOR_NATIVE_NORMAL_OFFSET);
        bindWord(5, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET);
    } else {
        // A compact VAO can run the HDPS program during a live asset change. WebGL's default
        // generic attributes are floats, so explicitly supply unsigned zeros for the native words.
        const gl = buffer.gl as WebGL2RenderingContext;
        for (const location of [4, 5]) {
            gl.disableVertexAttribArray(location);
            gl.vertexAttribI4ui(location, 0, 0, 0, 0);
        }
    }
    return array;
}
