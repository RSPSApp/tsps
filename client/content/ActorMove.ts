import { mat4 } from "gl-matrix";

import { deckOf, raisedDeck, transformOf, type ActorPoint, type ActorRef } from "./Hooks";

/**
 * What an actor aboard a deck is drawn with: the move of the deck as the camera sees it (`u_worldEntityTransform`), and in it that of the actor. `body` is for
 * their model, `feet` for what is drawn at the feet of somebody who stands on the deck. Both renderers ask it for each actor. Nothing: as the renderer has it.
 */
export function actorMove(host: any, actor: ActorRef, point: ActorPoint): Float32Array | undefined {
    const client = host.osrsClient, deck = deckOf(client, actor);
    if (deck < 0) return undefined;
    const animator = host.worldEntityAnimator, move = animator?.getTransform(deck), own = transformOf(host, actor);
    if (!own) return raisedDeck(deck) ? move : undefined;
    const place = animator?.getMovement(deck), view = client.camera?.viewMatrix;
    if (!move || !place || !view) return undefined;
    const from = actor.kind === "player" ? client.playerEcs : undefined, npcs = client.npcEcs, map = from ? 0 : npcs.getMapId(actor.index);
    const x = from ? from.getX(actor.index) / 128 : (map >> 8) * 64 + npcs.getX(actor.index) / 128, z = from ? from.getY(actor.index) / 128 : (map & 255) * 64 + npcs.getY(actor.index) / 128;
    const seat = mat4.fromTranslation(mat4.create(), [x, 0, z]);
    mat4.multiply(seat, seat, own[point] as mat4);
    mat4.translate(seat, seat, [-x, 0, -z]);
    // move = view * place * view⁻¹, and the actor's own move comes before that of the deck.
    const before = mat4.multiply(mat4.create(), view, place), after = mat4.invert(mat4.create(), before);
    if (!after) return undefined;
    const out = mat4.multiply(before, before, seat);
    return mat4.multiply(out, mat4.multiply(out, out, after), move) as Float32Array;
}
