import { mat4 } from "gl-matrix";

import { isFlyer, riderOf, type Seated } from "./Air";

/** Who is aboard the world entity with this number, when it flies. One person sits on what flies. */
export function riderAboard(host: any, entity: number | undefined): number | undefined {
    if (entity === undefined || entity < 0 || !isFlyer(host.worldEntityOverlays?.get(entity)?.configId ?? 0)) return undefined;
    const players = host.osrsClient.playerEcs;
    for (const player of players.getAllActiveIndices()) if (players.getWorldViewId(player) === entity) return player;
    return undefined;
}

/**
 * What somebody aboard is drawn with: the move of the deck as the camera sees it (`u_worldEntityTransform`), and in it that of their seat.
 * `body` is for the player, `feet` for what is drawn at the feet of somebody who stands on the deck. Nothing: they don't ride.
 */
export function rideMove(host: any, player: number | undefined, which: keyof Pick<Seated, "body" | "feet">): Float32Array | undefined {
    const client = host.osrsClient, players = client.playerEcs, ride = riderOf(client, player, host);
    if (!ride) return undefined;
    const entity = players.getWorldViewId(player), animator = host.worldEntityAnimator;
    const move = animator?.getTransform(entity), deck = animator?.getMovement(entity), view = client.camera?.viewMatrix;
    if (!move || !deck || !view) return undefined;
    const x = players.getX(player) / 128, z = players.getY(player) / 128;
    const seat = mat4.fromTranslation(mat4.create(), [x, 0, z]);
    mat4.multiply(seat, seat, ride[which] as mat4);
    mat4.translate(seat, seat, [-x, 0, -z]);
    // move = view * deck * view⁻¹, and the seat comes before the deck.
    const before = mat4.multiply(mat4.create(), view, deck), after = mat4.invert(mat4.create(), before);
    if (!after) return undefined;
    const out = mat4.multiply(before, before, seat);
    return mat4.multiply(out, mat4.multiply(out, out, after), move) as Float32Array;
}
