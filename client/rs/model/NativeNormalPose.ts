import type { Model } from "./Model";
import { packNativeNormal, unpackNativeNormal } from "./NativeModelLighting";

type CornerIndex = { offsets: Uint32Array; corners: Uint32Array };
const cornerIndices = new WeakMap<Uint32Array, CornerIndex>();

/** Row-major inverse-transpose, including the determinant sign for reflected poses. */
export function nativeNormalMatrix(m: ArrayLike<number>, output = new Float64Array(9)): Float64Array {
    const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
    const cofactors = output;
    cofactors.set([e * i - f * h, f * g - d * i, d * h - e * g,
        c * h - b * i, a * i - c * g, b * g - a * h,
        b * f - c * e, c * d - a * f, a * e - b * d]);
    const determinant = a * cofactors[0] + b * cofactors[1] + c * cofactors[2];
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-20) return cofactors.fill(0);
    for (let axis = 0; axis < 9; axis++) cofactors[axis] /= determinant;
    return cofactors;
}

/** CPU counterpart of native main.vert's normal transform. Corners retain flat-face seams. */
export class NativeNormalPose {
    private readonly vectors: Float32Array;
    private readonly words: Uint32Array;
    private readonly dirty: Uint8Array;
    private readonly index: CornerIndex;
    private readonly linearScratch = new Float64Array(9);
    private readonly normalScratch = new Float64Array(9);

    constructor(model: Model, copy?: NativeNormalPose) {
        if (copy) {
            this.vectors = copy.vectors.slice();
            this.words = copy.words.slice();
            this.dirty = copy.dirty.slice();
            this.index = copy.index;
            return;
        }
        const source = model.nativeLighting!.normals;
        const stock = model.nativeLighting!.trackActorPose;
        this.words = source.slice();
        this.vectors = new Float32Array(source.length * 3);
        this.dirty = new Uint8Array(source.length);
        for (let corner = 0; corner < source.length; corner++) {
            this.vectors.set(unpackNativeNormal(source[corner]), corner * 3);
        }
        let index = cornerIndices.get(source);
        if (!index) {
            const offsets = new Uint32Array(model.verticesCount + 1);
            const faces = [model.indices1, model.indices2, model.indices3];
            for (let face = 0; face < model.faceCount; face++) {
                if (!stock && (model.faceDepthPriorities?.[face] ?? -1) < 0) continue;
                for (let corner = 0; corner < 3; corner++) {
                    if (source[face * 3 + corner] !== 0) offsets[faces[corner][face] + 1]++;
                }
            }
            for (let vertex = 1; vertex < offsets.length; vertex++) offsets[vertex] += offsets[vertex - 1];
            const corners = new Uint32Array(offsets[offsets.length - 1]);
            const cursors = offsets.slice();
            for (let face = 0; face < model.faceCount; face++) {
                if (!stock && (model.faceDepthPriorities?.[face] ?? -1) < 0) continue;
                for (let corner = 0; corner < 3; corner++) {
                    const at = face * 3 + corner;
                    if (source[at] !== 0) corners[cursors[faces[corner][face]]++] = at;
                }
            }
            cornerIndices.set(source, index = { offsets, corners });
        }
        this.index = index;
    }

    getWord(face: number, corner: number): number {
        const at = face * 3 + corner;
        if (this.dirty[at]) {
            const offset = at * 3;
            this.words[at] = packNativeNormal(this.vectors[offset], this.vectors[offset + 1], this.vectors[offset + 2]);
            this.dirty[at] = 0;
        }
        return this.words[at];
    }

    /** Model.transformVertex converts Y/Z signs around its column-major skinning matrix. */
    transformSkeletalVertex(vertex: number, m: ArrayLike<number>): void {
        const linear = this.linearScratch;
        linear[0] = m[0]; linear[1] = -m[4]; linear[2] = -m[8];
        linear[3] = -m[1]; linear[4] = m[5]; linear[5] = m[9];
        linear[6] = -m[2]; linear[7] = m[6]; linear[8] = m[10];
        this.transformVertex(vertex, nativeNormalMatrix(linear, this.normalScratch));
    }

    transformVertex(vertex: number, normalMatrix: ArrayLike<number>): void {
        const { offsets, corners } = this.index;
        const vectors = this.vectors;
        for (let at = offsets[vertex]; at < offsets[vertex + 1]; at++) {
            const corner = corners[at], offset = corner * 3;
            const x = vectors[offset], y = vectors[offset + 1], z = vectors[offset + 2];
            const nx = normalMatrix[0] * x + normalMatrix[1] * y + normalMatrix[2] * z;
            const ny = normalMatrix[3] * x + normalMatrix[4] * y + normalMatrix[5] * z;
            const nz = normalMatrix[6] * x + normalMatrix[7] * y + normalMatrix[8] * z;
            const length = Math.hypot(nx, ny, nz);
            const scale = length > 1e-20 && Number.isFinite(length) ? Math.hypot(x, y, z) / length : 0;
            vectors[offset] = nx * scale;
            vectors[offset + 1] = ny * scale;
            vectors[offset + 2] = nz * scale;
            this.dirty[corner] = 1;
        }
    }
}
