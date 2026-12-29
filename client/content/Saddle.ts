import { mat4, quat, vec3 } from "gl-matrix";

import { getNpcGeometryRequest } from "../render/webgpu/actors/actorPacking";
import type { Seated } from "./Air";

// How the back of a mount moves. Nothing is written down for each movement: the client has the mount's model in the pose of this moment, so
// the few points of it round the saddle say how that place moved and turned since the pose that it stands in. That holds for every movement
// it has, now and later, and for the steps between two frames.

/**
 * A place on the back, in 1/128 tile: ahead of the middle of the mount, and up from its feet, in the first frame of how it stands. Without
 * `up` the model says how high the back is there.
 */
export interface Saddle {
    ahead: number;
    up?: number;
    /** To its left, for a place that isn't in the middle. */
    aside?: number;
}

/** The same for a pose, that always says how high. */
export type Seat = Saddle & { up: number };

/** What the back did: it turned round `from`, which is now at `to` (tiles, up is negative and ahead is negative z, as in a model). */
export interface Moved {
    from: vec3;
    to: vec3;
    turn: quat;
    /** How far up the saddle is, in 1/128 tile. */
    up: number;
}

const TILE = 128;
/** Points of the model this near to the saddle belong to it; the sides count less far, as the wings begin there. */
const NEAR = 60, NARROW = 1.5, FEWEST = 6;
const KEPT = 2000;
/** Somebody who sits has their feet, as if they stood up in the seat, this far under what they sit on. */
const SIT = 60;

type Points = [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>];
interface Back {
    model: object;
    picks: number[];
    first: Float64Array;
    up: number;
    from: vec3;
    known: Map<string, Moved>;
}
const backs = new Map<string, Back>();

function middle(points: Points, picks: number[]): vec3 {
    const sum = [0, 1, 2].map((axis) => picks.reduce((total, i) => total + points[axis][i], 0) / picks.length);
    return vec3.fromValues(sum[0], sum[1], sum[2]);
}
const spread = (points: Points, picks: number[], round: vec3) => Float64Array.from(picks.flatMap((i) => [0, 1, 2].map((axis) => points[axis][i] - round[axis])));

/** How high the model is above this place: 0 where there is nothing. */
export function topAt({ verticesX: x, verticesY: y, verticesZ: z, indices1, indices2, indices3, faceCount }: any, atX: number, atZ: number): number {
    let top = 0;
    for (let face = 0; face < faceCount; face++) {
        const a = indices1[face], b = indices2[face], c = indices3[face];
        const bx = x[b] - x[a], bz = z[b] - z[a], cx = x[c] - x[a], cz = z[c] - z[a], size = bx * cz - cx * bz;
        if (!size) continue;
        const u = ((atX - x[a]) * cz - cx * (atZ - z[a])) / size, v = (bx * (atZ - z[a]) - (atX - x[a]) * bz) / size;
        if (u >= 0 && v >= 0 && u + v <= 1) top = Math.max(top, -(y[a] + u * (y[b] - y[a]) + v * (y[c] - y[a])));
    }
    return top;
}

/**
 * The turn that takes the points `first` nearest to `now`, both seen from their middle: it turns a little further each time, the way that
 * the points still pull it (Müller et al., "A robust method to extract the rotational part of deformations").
 */
export function turnBetween(first: ArrayLike<number>, now: ArrayLike<number>): quat {
    const turn = quat.create(), step = quat.create(), a = vec3.create(), b = vec3.create(), cross = vec3.create();
    for (let round = 0; round < 60; round++) {
        const pull = vec3.create();
        let along = 0;
        for (let i = 0; i < first.length; i += 3) {
            vec3.transformQuat(a, vec3.set(a, first[i], first[i + 1], first[i + 2]), turn);
            vec3.set(b, now[i], now[i + 1], now[i + 2]);
            vec3.add(pull, pull, vec3.cross(cross, a, b));
            along += vec3.dot(a, b);
        }
        vec3.scale(pull, pull, 1 / (Math.abs(along) + 1e-9));
        const angle = vec3.length(pull);
        if (angle < 1e-6) break;
        quat.setAxisAngle(step, vec3.scale(pull, pull, 1 / angle), angle);
        quat.normalize(turn, quat.multiply(turn, step, turn));
    }
    return turn;
}

/**
 * How the back of this NPC moved since it stands still, or nothing while its model isn't there yet. `host` is the renderer. `form`: the
 * number of an NPC with the same model that the place was measured on, when this one stands in another way.
 */
export function movedBack(host: any, npc: number, saddle: Saddle, form?: number): Moved | undefined {
    const client = host.osrsClient, loader = host.dynamicNpcAnimLoader ?? host.actors?.dynamicNpcLoader;
    if (!loader) return undefined;
    const request = getNpcGeometryRequest(client, npc);
    const type = loader.getResolvedNpcType(request[0]), stands = form === undefined ? type : loader.getResolvedNpcType(form), idle = stands?.idleSeqId ?? -1;
    if (idle < 0 || request[1] < 0) return undefined;
    // This also asks for the frames that aren't there yet.
    const source = loader.getGpuPoseSource(...request), still = source && loader.getGpuPoseSource(form ?? request[0], idle, 0);
    if (!still) return undefined;
    const pose = (of: any, ...now: any[]) => loader.getModelLoader().getModel(of, ...now);
    const pointsOf = (model: any): Points => [model.verticesX, model.verticesY, model.verticesZ];
    const aside = saddle.aside ?? 0, name = `${type.id}:${form}:${saddle.up}:${saddle.ahead}:${aside}`;
    let back = backs.get(name);
    if (back?.model !== still.baseModel) {
        const model = pose(stands, idle, 0, -1, -1, undefined, true);
        if (!model) return undefined;
        const points = pointsOf(model), up = saddle.up ?? topAt(model, aside, -saddle.ahead) - SIT;
        const far = Array.from(points[0], (x, i) => Math.hypot((x - aside) * NARROW, points[1][i] + up, points[2][i] + saddle.ahead));
        const order = far.map((_, i) => i).sort((a, b) => far[a] - far[b]);
        const picks = order.slice(0, Math.max(FEWEST, far.filter((away) => away < NEAR).length));
        const from = middle(points, picks);
        back = { model: still.baseModel, picks, up, from, first: spread(points, picks, from), known: new Map() };
        backs.set(name, back);
    }
    const { picks, from, first, known, up } = back!;
    let moved = known.get(source.key);
    if (!moved) {
        const model = pose(type, request[1], source.frameId, request[3] ?? -1, source.overlayFrameId, source.interpolation, true);
        if (!model) return undefined;
        const points = pointsOf(model);
        const to = middle(points, picks), scaled = (at: vec3) => vec3.scale(vec3.create(), at, 1 / TILE);
        moved = { up, from: scaled(from), to: scaled(to), turn: turnBetween(first, spread(points, picks, to)) };
        if (known.size >= KEPT) known.clear();
        known.set(source.key, moved);
    }
    return moved;
}

/** That as a move, or a part of it: 0 is as the mount stands still, 1 all of it. */
export function moveOf({ from, to, turn }: Pick<Moved, "from" | "to" | "turn">, part = 1): mat4 {
    const some = part === 1 ? turn : quat.slerp(quat.create(), quat.create(), turn, part);
    const place = vec3.lerp(vec3.create(), from, to, part);
    const move = mat4.fromRotationTranslation(mat4.create(), some, place);
    return mat4.translate(move, move, vec3.negate(vec3.create(), from));
}

/**
 * Where a place on an NPC's model is now, such as its mouth, seen from its feet in tiles (up is negative, ahead is negative z). `spot` is that
 * place with `up`, `form` as for `movedBack`. `pointOf` of Air.ts says where in the world that is.
 */
export function spotNow(host: any, npc: number, spot: Required<Saddle>, form?: number): vec3 | undefined {
    const moved = movedBack(host, npc, spot, form);
    return moved && vec3.transformMat4(vec3.create(), [spot.aside / TILE, -spot.up / TILE, -spot.ahead / TILE], moveOf(moved));
}

/**
 * Where somebody in a saddle is. `sits`: how far up and ahead (1/128 tile) their pose has them of somebody who stands. `saddle`: where the
 * back of this mount is, if that is somewhere else. `aside`: how far to the left they still are while they climb on, in tiles.
 */
export function seatedOn(moved: Moved | undefined, sits: Seat, saddle: Saddle, aside = 0, part = 1): Seated {
    const body = moved ? moveOf(moved, part) : mat4.create();
    mat4.translate(body, body, [0, -((saddle.up ?? moved?.up ?? sits.up) - sits.up) / TILE, -(saddle.ahead - sits.ahead) / TILE]);
    return { body, feet: mat4.translate(mat4.create(), body, [aside, -sits.up / TILE, -sits.ahead / TILE]) };
}
