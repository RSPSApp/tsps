import assert from "node:assert/strict";
import { test } from "node:test";
import { createNpcSyncState, encodeNpcSync, encodeTick } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { handleAuthTickMessage } from "../network/serverConnection/handlers/authTick";
import { handleInboundSync } from "../network/serverConnection/handlers/inboundSync";
import { subscribeNpcInfo } from "../network/serverConnection/subscriptions/sync";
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

const npcState = createNpcSyncState();
const sendTick = (tick: number) => handleAuthTickMessage(decodeServerPacket(encodeTick(tick, 0)));
const sendNpcs = (tick: number) => handleInboundSync(decodeServerPacket(encodeNpcSync(tick, { x: 3200, y: 3200, level: 0 }, [], npcState)));

test("GameTick comes after the tick's NPC update, once", () => {
    sendTick(5);
    assert.deepEqual(take(), ["tick 5"]);
    sendNpcs(5);
    assert.deepEqual(take(), ["npcs 4", "GameTick 4"], "the count goes up after it");
    sendNpcs(5);
    assert.deepEqual(take(), ["npcs 5"], "no second one");
});

test("a tick without an NPC update ends at the next one", () => {
    sendTick(6);
    sendTick(7);
    sendNpcs(7);
    assert.deepEqual(take(), ["tick 6", "GameTick 5", "tick 7", "npcs 6", "GameTick 6"]);
});

test("one listener's error doesn't keep the tick from the others", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const stop = [subscribeTickEnd(() => { throw new Error("a fault"); }), subscribeTickEnd(() => order.push("after"))];
    sendTick(8);
    sendNpcs(8);
    sendTick(9);
    assert.deepEqual(take(), ["tick 8", "npcs 7", "GameTick 7", "after", "tick 9"]);
    assert.equal(errors.mock.callCount(), 1);
    for (const end of stop) end();
});
