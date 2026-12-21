import assert from "node:assert/strict";
import { ChatMessageType } from "../common/chat/ChatMessageType";
import { stampBroadcastArrival } from "../game/chat/broadcastArrival";
import { CHAT_LASTBROADCAST_TIME } from "../runelite/api/gameval/VarClientID";

const stamps: Array<[number, number]> = [];
const setVarcInt = (id: number, value: number) => {
    stamps.push([id, value]);
};

stampBroadcastArrival(ChatMessageType.BROADCAST, setVarcInt, 4200);
assert.deepEqual(stamps, [[CHAT_LASTBROADCAST_TIME, 4200]], "type 14 stamps varc 55 to the client clock");

stamps.length = 0;
stampBroadcastArrival(0, setVarcInt, 4300);
stampBroadcastArrival(undefined, setVarcInt, 4400);
stampBroadcastArrival(ChatMessageType.TRADE_REQUEST, setVarcInt, 4500);
assert.deepEqual(stamps, [], "other chat types leave the broadcast timer alone");

console.log("broadcast-arrival ok");
