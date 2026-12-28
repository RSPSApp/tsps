import { Model } from "../../rs/model/Model";
import { SceneTileModel } from "../../rs/scene/SceneTileModel";
import { hdAuthoredMaterialProfile } from "../../game/plugins/hd/HdFaceOverrides";

/** Faces whose corners all lie this close to their model's ground are floor, as main.vert.glsl's GROUND_SNAP_RANGE. */
const FLOOR_RANGE = 4;
/** Ground this far over a face still loses to the depth bias floor decorations are drawn with. */
const COVERED = 0.25;
const EPSILON = 1e-6;
/** How far rounding to whole units can move a corner off the ground triangle it was cut to. */
const ROUNDING = Math.SQRT1_2 + EPSILON;

/** Whether a loc's faces may be cut: 117 HD's authored materials lay their texture by whole faces. */
export function canFitFloorDecoration(hdFaceProfile: number | undefined): boolean {
    return hdFaceProfile === undefined || hdAuthoredMaterialProfile(hdFaceProfile) === undefined;
}

/** A corner of a cut face: place, height, height in the uncontoured model, and its share of each source corner. */
type Corner = [x: number, z: number, y: number, modelY: number, a: number, b: number, c: number];
/** Keeps the side of a vertical plane where `x * nx + z * nz >= d`. */
type Side = [nx: number, nz: number, d: number];
/** A drawn ground triangle in the model's space: its inner sides from above, and its height `x * px + z * pz + p`. */
type GroundTriangle = { sides: [Side, Side, Side]; px: number; pz: number; p: number };

/** A lit colour between three: ModelData keeps the light level from bit 17 up, over the 16-bit HSL it gives. */
function blendColor(first: number, second: number, third: number, a: number, b: number, c: number): number {
    const light = Math.round((first >> 17) * a + (second >> 17) * b + (third >> 17) * c);
    const hsl = Math.round((first & 0xffff) * a + (second & 0xffff) * b + (third & 0xffff) * c);
    return (light << 17) | hsl;
}

const distance = ([nx, nz, d]: Side, x: number, z: number) => x * nx + z * nz - d;
const groundY = ({ px, pz, p }: GroundTriangle, x: number, z: number) => x * px + z * pz + p;
const isOver = ({ sides: [a, b, c] }: GroundTriangle, x: number, z: number, margin = EPSILON) =>
    distance(a, x, z) >= -margin && distance(b, x, z) >= -margin && distance(c, x, z) >= -margin;

/** The parts of a convex polygon on the kept side and beyond it, corners in the same order. */
function split(polygon: Corner[], side: Side): [kept: Corner[], beyond: Corner[]] {
    const kept: Corner[] = [], beyond: Corner[] = [];
    let before = distance(side, polygon[0][0], polygon[0][1]);
    for (let i = 0; i < polygon.length; i++) {
        const from = polygon[i], to = polygon[(i + 1) % polygon.length];
        const after = distance(side, to[0], to[1]);
        if (before >= -EPSILON) kept.push(from);
        if (before <= EPSILON) beyond.push(from);
        if ((before > EPSILON && after < -EPSILON) || (before < -EPSILON && after > EPSILON)) {
            const t = before / (before - after);
            const cut = from.map((value, axis) => value + (to[axis] - value) * t) as Corner;
            kept.push(cut);
            beyond.push(cut);
        }
        before = after;
    }
    return [kept, beyond];
}

/** The tile's drawn ground, in the space of a model at `x`, `z` and `height`. */
function groundTriangles(tile: SceneTileModel, x: number, z: number, height: number): GroundTriangle[] {
    const ground: GroundTriangle[] = [];
    for (const { vertices } of tile.faces) {
        const [a, b, c] = vertices.map((vertex) => ({ x: vertex.x - x, y: vertex.y - height, z: vertex.z - z }));
        const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
        if (area === 0) continue;
        const px = ((b.y - a.y) * (c.z - a.z) - (c.y - a.y) * (b.z - a.z)) / area;
        const pz = ((c.y - a.y) * (b.x - a.x) - (b.y - a.y) * (c.x - a.x)) / area;
        const winding = Math.sign(area);
        const side = (from: typeof a, to: typeof a): Side => {
            const length = Math.hypot(to.x - from.x, to.z - from.z) * winding;
            const nx = (from.z - to.z) / length, nz = (to.x - from.x) / length;
            return [nx, nz, from.x * nx + from.z * nz];
        };
        ground.push({ sides: [side(a, b), side(b, c), side(c, a)], px, pz, p: a.y - a.x * px - a.z * pz });
    }
    return ground;
}

/** Cuts a face along the ground's triangles; what lies past the tile's drawn ground stays in the last pieces. */
function cutFace(face: Corner[], ground: GroundTriangle[]): { over: Corner[][]; triangles: GroundTriangle[]; past: Corner[][] } {
    const over: Corner[][] = [], triangles: GroundTriangle[] = [];
    let past = [face];
    for (const triangle of ground) {
        const outside: Corner[][] = [];
        for (let polygon of past) {
            for (const side of triangle.sides) {
                const [kept, beyond] = split(polygon, side);
                // An edge along the side belongs to both parts, without an area of its own beyond it.
                if (beyond.length > 2 && beyond.some((corner) => distance(side, corner[0], corner[1]) < -EPSILON)) outside.push(beyond);
                polygon = kept;
                if (polygon.length < 3) break;
            }
            if (polygon.length < 3) continue;
            over.push(polygon);
            triangles.push(triangle);
        }
        past = outside;
        if (past.length === 0) break;
    }
    return { over, triangles, past };
}

/**
 * The OSRS client paints a tile's floor decoration over its ground, so the ground never covers it.
 * With a depth buffer it does: a contoured model takes the smooth height between the tile's corners
 * at its own vertices, while the ground is folded along a diagonal, so on an uneven tile the ground
 * comes through the Stronghold of Security's patterned floor. Where the tile's drawn ground lies
 * over a floor-level face, this cuts those faces along the ground's triangles and lifts the covered
 * corners onto it. A decoration no ground covers is returned as it is.
 *
 * `x`, `z` and `height` place the model in the scene, in the units of the tile's vertices.
 */
export function fitFloorDecoration(model: Model, x: number, z: number, height: number, tile: SceneTileModel | undefined): Model {
    if (!tile || tile.isFloorHole || tile.faces.length === 0) return model;
    const { verticesX, verticesY, verticesZ, indices1, indices2, indices3, faceColors1, faceColors2, faceColors3, uvs } = model;
    const heights = model.contourVerticesY ?? verticesY;
    const ground = groundTriangles(tile, x, z, height);
    const isFloor = (face: number) => faceColors3[face] !== -2 &&
        Math.abs(verticesY[indices1[face]]) <= FLOOR_RANGE &&
        Math.abs(verticesY[indices2[face]]) <= FLOOR_RANGE &&
        Math.abs(verticesY[indices3[face]]) <= FLOOR_RANGE;
    // A face with every corner over the planes of all the triangles is over the ground, however it folds.
    const { verticesCount } = model;
    const mayBeUnder = new Uint8Array(verticesCount);
    let anyUnder = false;
    for (const { px, pz, p } of ground) {
        for (let v = 0; v < verticesCount; v++) {
            if (heights[v] <= verticesX[v] * px + verticesZ[v] * pz + p + COVERED) continue;
            mayBeUnder[v] = 1;
            anyUnder = true;
        }
    }
    if (!anyUnder) return model;
    const corner = (v: number, at: number): Corner =>
        [verticesX[v], verticesZ[v], heights[v], verticesY[v], Number(at === 0), Number(at === 1), Number(at === 2)];
    const whole = (face: number) => [corner(indices1[face], 0), corner(indices2[face], 1), corner(indices3[face], 2)];

    /** The ground triangle a face lies wholly over, which needs no cut. */
    const triangleUnder = (face: number) => {
        const a = indices1[face], b = indices2[face], c = indices3[face];
        for (const triangle of ground) {
            if (isOver(triangle, verticesX[a], verticesZ[a]) && isOver(triangle, verticesX[b], verticesZ[b]) &&
                isOver(triangle, verticesX[c], verticesZ[c])) return triangle;
        }
        return undefined;
    };

    let covered = false;
    for (let face = 0; face < model.faceCount && !covered; face++) {
        if (!mayBeUnder[indices1[face]] && !mayBeUnder[indices2[face]] && !mayBeUnder[indices3[face]]) continue;
        if (!isFloor(face)) continue;
        const { over, triangles } = cutFace(whole(face), ground);
        covered = over.some((polygon, i) => polygon.some(([px, pz, py]) => py > groundY(triangles[i], px, pz) + COVERED));
    }
    if (!covered) return model;

    // Every floor face over a fold is cut, so neighbours keep the corners they share.
    const cut = new Map<number, Corner[][]>();
    let faceCount = model.faceCount;
    for (let face = 0; face < model.faceCount; face++) {
        if (!isFloor(face) || triangleUnder(face)) continue;
        const { over, past } = cutFace(whole(face), ground);
        const pieces = past.length ? over.concat(past) : over;
        cut.set(face, pieces);
        faceCount--;
        for (const polygon of pieces) faceCount += polygon.length - 2;
    }

    const addedX: number[] = [], addedY: number[] = [], addedZ: number[] = [], addedHeights: number[] = [];
    const added = new Map<number, number>();
    /** The vertex for a corner. The packed vertices hold whole units, so the ground is met at the rounded place. */
    const vertexFor = ([px, pz, py, modelY]: Corner): number => {
        const vx = Math.round(px), vz = Math.round(pz), ownY = Math.round(modelY);
        let top = Infinity;
        for (const triangle of ground) if (isOver(triangle, vx, vz, ROUNDING)) top = Math.min(top, groundY(triangle, vx, vz));
        // Keep the model's own layers apart: a face over the model's ground stays that far over it.
        const vy = top === Infinity ? Math.round(py) : Math.floor(Math.min(py, top + Math.min(modelY, 0)) + EPSILON);
        const key = (((vx + 8192) * 16384 + vz + 8192) * 65536 + vy + 32768) * 16 + ownY + 8;
        let index = added.get(key);
        if (index === undefined) {
            added.set(key, index = verticesCount + addedX.length);
            addedX.push(vx);
            addedY.push(ownY);
            addedZ.push(vz);
            addedHeights.push(vy);
        }
        return index;
    };

    // Source vertices the floor faces share are lifted once.
    const fittedVertex = new Int32Array(verticesCount).fill(-1);
    const fit = (v: number) => fittedVertex[v] >= 0 ? fittedVertex[v] : (fittedVertex[v] = vertexFor(corner(v, 0)));

    const sources = new Int32Array(faceCount);
    const indices = [new Int32Array(faceCount), new Int32Array(faceCount), new Int32Array(faceCount)];
    const colors = [new Int32Array(faceCount), new Int32Array(faceCount), new Int32Array(faceCount)];
    const fittedUvs = uvs && new Float32Array(faceCount * 6);
    let next = 0;
    for (let face = 0; face < model.faceCount; face++) {
        const pieces = cut.get(face);
        if (!pieces) {
            const floor = isFloor(face);
            sources[next] = face;
            indices[0][next] = floor ? fit(indices1[face]) : indices1[face];
            indices[1][next] = floor ? fit(indices2[face]) : indices2[face];
            indices[2][next] = floor ? fit(indices3[face]) : indices3[face];
            colors[0][next] = faceColors1[face];
            colors[1][next] = faceColors2[face];
            colors[2][next] = faceColors3[face];
            if (uvs) for (let i = 0; i < 6; i++) fittedUvs![next * 6 + i] = uvs[face * 6 + i];
            next++;
            continue;
        }
        const faceColors = [faceColors1[face], faceColors2[face], faceColors3[face]];
        const flatShaded = faceColors[2] === -1;
        for (const polygon of pieces) {
            const vertices = polygon.map(vertexFor);
            for (let i = 1; i + 1 < polygon.length; i++) {
                // Rounded to whole units, a sliver can lose a corner.
                if (vertices[0] === vertices[i] || vertices[i] === vertices[i + 1] || vertices[i + 1] === vertices[0]) continue;
                sources[next] = face;
                for (let at = 0; at < 3; at++) {
                    const from = at === 0 ? 0 : i + at - 1;
                    const [, , , , a, b, c] = polygon[from];
                    indices[at][next] = vertices[from];
                    colors[at][next] = flatShaded ? faceColors[at] : blendColor(faceColors[0], faceColors[1], faceColors[2], a, b, c);
                    if (uvs) for (let axis = 0; axis < 2; axis++) {
                        const uv = face * 6 + axis;
                        fittedUvs![next * 6 + at * 2 + axis] = uvs[uv] * a + uvs[uv + 2] * b + uvs[uv + 4] * c;
                    }
                }
                next++;
            }
        }
    }

    const extended = (values: Int32Array | Float32Array, more: number[]) => {
        const out = new Int32Array(verticesCount + more.length);
        out.set(values.subarray(0, verticesCount));
        out.set(more, verticesCount);
        return out;
    };
    const bySource = <T extends Int8Array | Uint8Array | Int16Array | Uint16Array>(values: T): T => {
        if (!values) return values;
        const picked = new (values.constructor as new (length: number) => T)(next);
        for (let face = 0; face < next; face++) picked[face] = values[sources[face]];
        return picked;
    };
    // Everything else is the placement's own model.
    const fitted: Model = Object.assign(Object.create(Object.getPrototypeOf(model)), model);
    fitted.verticesCount = fitted.usedVertexCount = verticesCount + addedX.length;
    fitted.verticesX = extended(verticesX, addedX);
    fitted.verticesZ = extended(verticesZ, addedZ);
    // A contoured model keeps its own heights beside the placed ones, for the copies the shader places.
    fitted.verticesY = extended(verticesY, model.contourVerticesY ? addedY : addedHeights);
    if (model.contourVerticesY) fitted.contourVerticesY = extended(model.contourVerticesY, addedHeights);
    fitted.faceCount = next;
    [fitted.indices1, fitted.indices2, fitted.indices3] = indices.map((values) => values.subarray(0, next));
    [fitted.faceColors1, fitted.faceColors2, fitted.faceColors3] = colors.map((values) => values.subarray(0, next));
    if (fittedUvs) fitted.uvs = fittedUvs.subarray(0, next * 6);
    fitted.faceColors = bySource(model.faceColors);
    fitted.faceRenderTypes = model.faceRenderTypes && bySource(model.faceRenderTypes);
    fitted.faceRenderPriorities = bySource(model.faceRenderPriorities);
    fitted.faceRenderLayers = model.faceRenderLayers && bySource(model.faceRenderLayers);
    fitted.faceDecalRanks = model.faceDecalRanks && bySource(model.faceDecalRanks);
    fitted.faceAlphas = bySource(model.faceAlphas);
    fitted.textureCoords = bySource(model.textureCoords);
    fitted.faceTextures = model.faceTextures && bySource(model.faceTextures);
    fitted.boundsType = 0;
    return fitted;
}
