import assert from "node:assert/strict";
import { test } from "node:test";
import { createNpcSyncState, encodeNpcSync, encodeTick } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { decodeServerPacket } from "../network/packet/ServerBinaryDecoder";
import { handleAuthTickMessage } from "../network/serverConnection/handlers/authTick";
import { handleInboundSync } from "../network/serverConnection/handlers/inboundSync";
import { subscribeNpcInfo } from "../network/serverConnection/subscriptions/sync";
import { getCurrentTick, subscribeTick } from "../network/serverConnection/timing";
import { GameTick } from "../runelite/api/events/GameTick";
import { RuneLite } from "../runelite/client/RuneLite";

const order: string[] = [];
const take = () => order.splice(0);
const client = { loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} } };
RuneLite.start(client as never, false).eventBus.subscribe(GameTick, () => order.push(`GameTick ${getCurrentTick()}`));
subscribeTick((tick) => order.push(`tick ${tick}`));
subscribeNpcInfo(() => order.push("npcs"));

const npcState = createNpcSyncState();
const sendTick = (tick: number) => handleAuthTickMessage(decodeServerPacket(encodeTick(tick, 0)));
const sendNpcs = (tick: number) => handleInboundSync(decodeServerPacket(encodeNpcSync(tick, { x: 3200, y: 3200, level: 0 }, [], npcState)));

test("GameTick comes after the tick's NPC update, once", () => {
    sendTick(5);
    assert.deepEqual(take(), ["tick 5"]);
    sendNpcs(5);
    assert.deepEqual(take(), ["npcs", "GameTick 5"]);
    sendNpcs(5);
    assert.deepEqual(take(), ["npcs"], "no second one");
});

test("a tick without an NPC update ends at the next one", () => {
    sendTick(6);
    sendTick(7);
    sendNpcs(7);
    assert.deepEqual(take(), ["tick 6", "GameTick 6", "tick 7", "npcs", "GameTick 7"]);
});
