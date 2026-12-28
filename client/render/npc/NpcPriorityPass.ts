import { ACTOR_VERTEX_STRIDE } from "../buffer/ActorNormals";
import type { DynamicNpcFrameGeometry } from "./DynamicNpcAnimLoader";

export function usesNpcPriorityPass(npcTypeId: number): boolean {
    // The lizard and its opaque tray share one cache model and rely on painter order.
    return npcTypeId === 6011;
}

/** A face's render priority as SceneBuffer packs it into an actor vertex. */
function vertexPriority(vertices: DataView, vertex: number): number {
    return (vertices.getUint32(vertex * ACTOR_VERTEX_STRIDE + 8, true) >>> 6) & 7;
}

const mixedPriorities = new WeakMap<Int32Array, boolean>();

/**
 * Whether an actor mesh's faces span more than one render priority. The OSRS client paints such
 * a model's higher priorities over its lower ones whatever their depth: a translucent mesh like
 * this needs the painter pass, as depth alone keeps an outer shell in front of the layers inside.
 * `facePriorities` (one per triangle) gives the cache priorities; without it the vertex's banded
 * priority is read.
 */
export function hasMixedPriorities(vertices: Uint8Array, indices: Int32Array, facePriorities?: Uint8Array): boolean {
    let mixed = mixedPriorities.get(indices);
    if (mixed !== undefined) return mixed;
    mixed = false;
    if (indices.length > 0) {
        const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength);
        const priorityOf = (face: number) => facePriorities?.[face] ?? vertexPriority(view, indices[face * 3]);
        const first = priorityOf(0);
        for (let face = 1; face < indices.length / 3; face++) {
            if (priorityOf(face) !== first) {
                mixed = true;
                break;
            }
        }
    }
    mixedPriorities.set(indices, mixed);
    return mixed;
}

/** View-space Z direction in model space, after the actor shader's Y rotation. */
function viewDirection(viewMatrix: ArrayLike<number>, rotation: number): [number, number, number] {
    const angle = rotation * Math.PI / 1024;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    return [
        viewMatrix[2] * cos - viewMatrix[10] * sin,
        viewMatrix[6],
        viewMatrix[2] * sin + viewMatrix[10] * cos,
    ];
}

/** What the painter's order needs of a mesh, whatever the camera: each face's corner sums and priority. */
type PainterFaces = { x: Float64Array; y: Float64Array; z: Float64Array; priorities: Uint8Array };

const painterFaces = new WeakMap<Int32Array, PainterFaces>();

function getPainterFaces(vertices: Uint8Array, indices: Int32Array, facePriorities?: Uint8Array): PainterFaces {
    const cached = painterFaces.get(indices);
    if (cached) return cached;
    const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength);
    const count = indices.length / 3;
    const faces: PainterFaces = {
        x: new Float64Array(count),
        y: new Float64Array(count),
        z: new Float64Array(count),
        priorities: new Uint8Array(count),
    };
    for (let face = 0; face < count; face++) {
        for (let corner = 0; corner < 3; corner++) {
            const offset = indices[face * 3 + corner] * ACTOR_VERTEX_STRIDE;
            const fraction = view.getUint32(offset + 16, true);
            faces.x[face] += (view.getUint32(offset, true) >>> 17) + (fraction & 1023) / 1024;
            faces.y[face] += (view.getUint32(offset + 4, true) & 32767) + ((fraction >>> 10) & 1023) / 1024;
            faces.z[face] += (view.getUint32(offset + 8, true) >>> 17) + ((fraction >>> 20) & 1023) / 1024;
        }
        faces.priorities[face] = facePriorities?.[face] ?? vertexPriority(view, indices[face * 3]);
    }
    painterFaces.set(indices, faces);
    return faces;
}

/** Orders `faces` by one byte of `keys`, lowest first; faces with the same byte keep their order. */
function orderByByte(faces: Uint32Array, keys: Uint32Array, shift: number): Uint32Array {
    const starts = new Uint32Array(257);
    for (const key of keys) starts[((key >>> shift) & 255) + 1]++;
    for (let i = 1; i < 257; i++) starts[i] += starts[i - 1];
    const ordered = new Uint32Array(faces.length);
    for (const face of faces) ordered[starts[(keys[face] >>> shift) & 255]++] = face;
    return ordered;
}

/**
 * The OSRS painter's order for one actor mesh: priority groups lowest first, each drawn from far
 * to near. Translation is constant across faces, so only the camera's direction matters. Owners
 * of one mesh that face different ways each need their own order every frame, so faces are put in
 * order by byte: depth in 65536 steps across the mesh, then priority.
 */
export function sortPainterIndices(
    vertices: Uint8Array,
    indices: Int32Array,
    viewMatrix: ArrayLike<number>,
    rotation: number,
    facePriorities?: Uint8Array,
): Int32Array {
    const [viewX, viewY, viewZ] = viewDirection(viewMatrix, rotation);
    const { x, y, z, priorities } = getPainterFaces(vertices, indices, facePriorities);
    const depths = new Float64Array(priorities.length);
    let min = Infinity;
    let max = -Infinity;
    for (let face = 0; face < depths.length; face++) {
        const depth = (depths[face] = viewX * x[face] - viewY * y[face] + viewZ * z[face]);
        if (depth < min) min = depth;
        if (depth > max) max = depth;
    }
    const scale = max > min ? 65535 / (max - min) : 0;
    const keys = new Uint32Array(depths.length);
    let faces: Uint32Array = new Uint32Array(depths.length);
    for (let face = 0; face < keys.length; face++) {
        keys[face] = (priorities[face] << 16) | Math.round((depths[face] - min) * scale);
        faces[face] = face;
    }
    for (const shift of [0, 8, 16]) faces = orderByByte(faces, keys, shift);
    const sorted = new Int32Array(indices.length);
    for (let i = 0; i < faces.length; i++) {
        const offset = faces[i] * 3;
        sorted[i * 3] = indices[offset];
        sorted[i * 3 + 1] = indices[offset + 1];
        sorted[i * 3 + 2] = indices[offset + 2];
    }
    return sorted;
}

const sortedIndices = new WeakMap<Int32Array, { key: string; indices: Int32Array }>();

/**
 * A mesh's painter order for this camera, cached until the camera or the actor turns. `key`
 * names the result for the GPU geometry cache.
 */
export function getPainterIndices(
    baseKey: string,
    vertices: Uint8Array,
    indices: Int32Array,
    viewMatrix: ArrayLike<number>,
    rotation: number,
    facePriorities?: Uint8Array,
): { key: string; indices: Int32Array } {
    const [viewX, viewY, viewZ] = viewDirection(viewMatrix, rotation);
    const key = `${baseKey}|priority:${viewX},${viewY},${viewZ}`;
    const cached = sortedIndices.get(indices);
    if (cached?.key === key) return cached;
    const result = { key, indices: sortPainterIndices(vertices, indices, viewMatrix, rotation, facePriorities) };
    sortedIndices.set(indices, result);
    return result;
}

const sortedGeometry = new WeakMap<DynamicNpcFrameGeometry, DynamicNpcFrameGeometry>();

export function getNpcPriorityGeometry(
    geometry: DynamicNpcFrameGeometry,
    viewMatrix: ArrayLike<number>,
    rotation: number,
): DynamicNpcFrameGeometry {
    const sorted = getPainterIndices(geometry.key, geometry.opaqueVertices, geometry.opaqueIndices, viewMatrix, rotation);
    const cached = sortedGeometry.get(geometry);
    if (cached?.key === sorted.key) return cached;
    const result = { ...geometry, key: sorted.key, opaqueIndices: sorted.indices };
    sortedGeometry.set(geometry, result);
    return result;
}
