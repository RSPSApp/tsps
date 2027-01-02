import { type Model, computeTextureCoords } from "../../../rs/model/Model";

/**
 * The texture on each corner of an outline's triangles, for the see-through parts of leaves and the
 * like: texture U, V and id (-1 without one), three values a point. Kept beside the points, as most
 * outlines don't need it and it is then never worked out.
 */
type Points = ReadonlyArray<readonly [number, number, number]>;
type Source = () => Float32Array | undefined;

const sources = new WeakMap<Points, Source>();

/** `faces` names the model's face of each triangle in `points`. */
export function rememberCutouts(points: Points, model: Model, faces: readonly number[]): void {
    const { faceTextures } = model;
    if (!faceTextures || !faces.some((face) => faceTextures[face] >= 0)) return;
    sources.set(points, once(() => {
        const coords = model.uvs ?? computeTextureCoords(model);
        if (!coords) return undefined;
        const out = new Float32Array(points.length * 3);
        faces.forEach((face, triangle) => {
            for (let corner = 0; corner < 3; corner++) {
                const at = (triangle * 3 + corner) * 3;
                out[at] = coords[face * 6 + corner * 2];
                out[at + 1] = coords[face * 6 + corner * 2 + 1];
                out[at + 2] = faceTextures[face];
            }
        });
        return out;
    }));
}

/** The same for points made by joining `parts`. */
export function joinCutouts(points: Points, parts: readonly Points[]): void {
    if (!parts.some((part) => sources.has(part))) return;
    sources.set(points, once(() => {
        const out = new Float32Array(points.length * 3).fill(-1);
        let at = 0;
        for (const part of parts) {
            const values = cutoutsOf(part);
            if (values) out.set(values, at);
            at += part.length * 3;
        }
        return out;
    }));
}

export function cutoutsOf(points: Points): Float32Array | undefined {
    return sources.get(points)?.();
}

function once(make: Source): Source {
    let made: { value: Float32Array | undefined } | undefined;
    return () => (made ??= { value: make() }).value;
}
