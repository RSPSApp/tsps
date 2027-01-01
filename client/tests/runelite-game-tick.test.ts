import assert from "node:assert/strict";
import { test } from "node:test";
import { createNpcSyncState, encodeNpcSync, encodeTick, encodeWelcome } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { decodeBatchedServerPackets } from "../network/packet/ServerBinaryDecoder";
import { processServerMessages } from "../network/serverConnection/handlers/dispatch";
import { subscribeNpcInfo, subscribeNpcSpecificEffects } from "../network/serverConnection/subscriptions/sync";
import { subscribeTick, subscribeTickEnd } from "../network/serverConnection/timing";
import { GameTick } from "../runelite/api/events/GameTick";
import { RuneLite } from "../runelite/client/RuneLite";
import { ClientImpl } from "../runelite/impl/ClientImpl";

const order: string[] = [];
const take = () => order.splice(0);
const api = new ClientImpl({} as never);
const client = { loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} } };
RuneLite.start(client as never, false).eventBus.subscribe(GameTick, () => order.push(`GameTick ${api.getTickCount()}`));
subscribeTick((tick) => order.push(`tick ${tick}`));
subscribeNpcInfo(() => order.push(`npcs ${api.getTickCount()}`));

subscribeNpcSpecificEffects(() => order.push("effect"));

const npcState = createNpcSyncState();
const tick = (number: number) => encodeTick(number, 0);
const npcs = (number: number) => encodeNpcSync(number, { x: 3200, y: 3200, level: 0 }, [], npcState);
/** An animation only this player sees on an NPC: the server sends it after the NPC update. */
const effect = Uint8Array.from([24, 0, 7, 1, 44, 255]);
/** The packets of one server message, as the connection takes them. */
const receive = (...packets: Uint8Array[]) => {
    const { messages, stalled } = decodeBatchedServerPackets(Buffer.concat(packets));
    assert.equal(stalled, false);
    assert.equal(messages.length, packets.length);
    processServerMessages(messages);
};

test("GameTick comes once, after everything in the tick's message", () => {
    receive(tick(5), npcs(5), effect);
    assert.deepEqual(take(), ["tick 5", "npcs 4", "effect", "GameTick 4"]);
    receive(npcs(5));
    assert.deepEqual(take(), ["npcs 5"], "the count went up after it, and there is no second one");
});

test("a tick split over two messages ends after the NPC update", () => {
    receive(tick(6));
    assert.deepEqual(take(), ["tick 6"]);
    receive(npcs(6));
    assert.deepEqual(take(), ["npcs 5", "GameTick 5"]);
});

test("a tick without an NPC update ends at the next one", () => {
    receive(tick(7));
    receive(tick(8), npcs(8));
    assert.deepEqual(take(), ["tick 7", "GameTick 6", "tick 8", "npcs 7", "GameTick 7"]);
});

test("one listener's error doesn't keep the tick from the others", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const stop = [subscribeTickEnd(() => { throw new Error("a fault"); }), subscribeTickEnd(() => order.push("after"))];
    receive(tick(9), npcs(9));
    for (const end of stop) end();
    assert.deepEqual(take(), ["tick 9", "npcs 8", "GameTick 8", "after"]);
    assert.equal(errors.mock.callCount(), 1);
});

test("an error in a packet still ends the tick", () => {
    const stop = subscribeNpcSpecificEffects(() => { throw new Error("a fault"); });
    assert.throws(() => receive(tick(10), npcs(10), effect), /a fault/);
    stop();
    assert.deepEqual(take(), ["tick 10", "npcs 9", "effect", "GameTick 9"]);
});

test("a tick the connection cut off doesn't end in the next session", (t) => {
    t.mock.method(console, "log", () => {});
    receive(tick(11));
    receive(encodeWelcome(600, 0));
    receive(tick(1), npcs(1));
    assert.deepEqual(take(), ["tick 11", "tick 1", "npcs 0", "GameTick 0"]);
});
