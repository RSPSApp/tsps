import type { VertexNormal } from "./VertexNormal";
import type { FaceNormal } from "./FaceNormal";

/** Native GPU lighting inputs, retained independently of OSRS's baked palette colours. */
export interface NativeModelLighting {
    /** Three corner words per face. Signed XYZ retain a shared exponent and eight magnitude bits. */
    normals: Uint32Array;
    /** Native mesh ambient before sun lighting, one byte per face for merged models. */
    ambient: Uint8Array;
    /** Opt in stock faces alongside the existing native replacement faces. */
    trackActorPose?: boolean;
}

/** A shared exponent preserves both direction and magnitude, including normals longer than one. */
export function packNativeNormal(x: number, y: number, z: number): number {
    const maximum = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    if (!Number.isFinite(maximum)) return 0;
    if (maximum === 0) return 1 << 27; // A valid zero normal differs from missing lighting data.
    const exponent = Math.max(-15, Math.min(16, Math.ceil(Math.log2(maximum))));
    const scale = 255 / 2 ** exponent;
    const component = (value: number) => Math.min(255, Math.round(Math.abs(value) * scale)) | (value < 0 ? 256 : 0);
    return (component(x) | (component(y) << 9) | (component(z) << 18) | ((exponent + 15) << 27)) >>> 0;
}

export function unpackNativeNormal(word: number): [number, number, number] {
    const scale = 2 ** ((word >>> 27) - 15) / 255;
    const component = (shift: number) => ((word >>> shift) & 255) * scale * (((word >>> shift) & 256) ? -1 : 1);
    return [component(0), component(9), component(18)];
}

/** Hd.m uploads smooth 3/contrast/count and flat 3/(contrast+contrast/2) normals. */
export function bakeNativeModelLighting(ambient: number, contrast: number,
    indices: readonly ArrayLike<number>[], types: ArrayLike<number> | undefined,
    normals: readonly VertexNormal[], merged: readonly (VertexNormal | undefined)[] | undefined,
    faces: readonly (FaceNormal | undefined)[] | undefined): NativeModelLighting {
    const count = indices[0].length;
    const result: NativeModelLighting = { normals: new Uint32Array(count * 3), ambient: new Uint8Array(count) };
    result.ambient.fill(Math.max(0, Math.min(255, ambient)));
    for (let face = 0; face < count; face++) {
        const flat = types?.[face] === 1 ? faces?.[face] : undefined;
        for (let corner = 0; corner < 3; corner++) {
            const vertex = indices[corner][face];
            const normal = flat ?? merged?.[vertex] ?? normals[vertex];
            if (!normal) continue;
            const divisor = flat ? contrast + Math.trunc(contrast / 2) : contrast * (normal as VertexNormal).magnitude;
            const scale = divisor > 0 ? 3 / divisor : 0;
            result.normals[face * 3 + corner] = packNativeNormal(normal.x * scale, normal.y * scale, normal.z * scale);
        }
    }
    return result;
}
