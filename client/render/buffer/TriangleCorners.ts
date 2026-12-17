/** Give each triangle three different vertex IDs modulo three. The draw ranges,
 * face order and winding are preserved so the renderer can interpolate the
 * three corner weights without a geometry shader. */
export function packTriangleCorners<T extends Uint8Array | Uint32Array>(
    vertices: Uint8Array,
    indices: Int32Array,
    stride: number,
    labels?: T,
): { vertices: Uint8Array; indices: Int32Array; labels?: T } {
    let needsRemap = false;
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] % 3, b = indices[i + 1] % 3, c = indices[i + 2] % 3;
        if (a === b || b === c || c === a) {
            needsRemap = true;
            break;
        }
    }
    if (!needsRemap) return { vertices, indices, labels };

    // Use an existing copy of the vertex when its corner is available. Distinct
    // corners are only duplicated when shared vertices otherwise conflict.
    const vertexCount = vertices.byteLength / stride;
    const copies = new Int32Array(vertexCount * 3);
    copies.fill(-1);
    const sources = new Int32Array(copies.length);
    const next = [0, 1, 2];
    const remapped = new Int32Array(indices.length);
    const corners = new Int8Array(3);
    for (let i = 0; i < indices.length; i += 3) {
        let used = 0;
        corners.fill(-1);
        for (let j = 0; j < 3; j++) {
            const source = indices[i + j] * 3;
            for (let corner = 0; corner < 3; corner++) {
                if ((used & (1 << corner)) || copies[source + corner] < 0) continue;
                corners[j] = corner;
                used |= 1 << corner;
                break;
            }
        }
        for (let j = 0; j < 3; j++) {
            const source = indices[i + j];
            let corner = corners[j];
            if (corner < 0) {
                for (let candidate = 0; candidate < 3; candidate++) {
                    if (!(used & (1 << candidate)) && (corner < 0 || next[candidate] < next[corner])) {
                        corner = candidate;
                    }
                }
                used |= 1 << corner;
            }
            const slot = source * 3 + corner;
            let index = copies[slot];
            if (index < 0) {
                index = next[corner];
                next[corner] += 3;
                sources[index] = source;
                copies[slot] = index;
            }
            remapped[i + j] = index;
        }
    }
    const count = Math.max(...next) - 2;
    const packed = new Uint8Array(count * stride);
    const packedLabels = (labels instanceof Uint32Array ? new Uint32Array(count) : labels && new Uint8Array(count)) as T | undefined;
    for (let index = 0; index < count; index++) {
        const source = sources[index];
        const offset = source * stride;
        packed.set(vertices.subarray(offset, offset + stride), index * stride);
        if (packedLabels && labels) packedLabels[index] = labels[source];
    }
    return { vertices: packed, indices: remapped, labels: packedLabels };
}
