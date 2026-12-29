import "./browser-self";
import assert from "node:assert/strict";
import { test } from "node:test";

import { ACTOR_FLOOR_CLEARANCE, npcHeightOffset, packActorLift, playerHeightOffset, sequenceHeightOffset } from "../game/scene/ActorHeight";
import { packNpcActorData, packPlayerActorData } from "../render/webgpu/actors/actorPacking";

// OSRS stands an actor on the ground, lifted by the height offset of the animation it shows
// (Actor.getAnimationHeightOffset): its walk or stand, unless an animation plays over a stand.
// Every actor used to be lifted by 10 units whatever it did.
const STAND = 808, WALK = 819, PLAIN = 1, SIT = 4838, IDLE_NPC = 21;
const offsets: Record<number, number> = { [STAND]: 8, [WALK]: 7, [PLAIN]: 0, [SIT]: -3, [IDLE_NPC]: 5 };
const seqTypes = { load: (id: number) => ({ verticalOffset: offsets[id] }) };

const player = (action: number, movement: number, delay = 0) => ({
    getAnimSeqId: () => action, getAnimSeqDelay: () => delay, getAnimMovementSeqId: () => movement, getAnimSeq: () => STAND,
});

test("a player is lifted by the animation it shows", () => {
    assert.equal(playerHeightOffset(player(-1, STAND), seqTypes, 0), 8);
    assert.equal(playerHeightOffset(player(-1, WALK), seqTypes, 0), 7);
    assert.equal(playerHeightOffset(player(PLAIN, STAND), seqTypes, 0), 0, "an animation over a stand");
    assert.equal(playerHeightOffset(player(PLAIN, WALK), seqTypes, 0), 7, "its walk, while it moves");
    assert.equal(playerHeightOffset(player(PLAIN, STAND, 3), seqTypes, 0), 8, "not before the animation starts");
    assert.equal(playerHeightOffset(player(SIT, STAND), seqTypes, 0), -3);
});

test("an NPC is too, resolving its walk only when it has none yet", () => {
    let resolved = 0;
    const resolve = () => (resolved++, { movementSeqId: IDLE_NPC, idleSeqId: IDLE_NPC });
    const npc = (action: number, movement: number) => ({ getSeqId: () => action, getSeqDelay: () => 0, getMovementSeqId: () => movement });
    assert.equal(npcHeightOffset(npc(-1, IDLE_NPC), seqTypes, 1, resolve), 5);
    assert.equal(resolved, 0);
    assert.equal(npcHeightOffset(npc(PLAIN, IDLE_NPC), seqTypes, 1, resolve), 0);
    assert.equal(npcHeightOffset(npc(-1, -1), seqTypes, 1, resolve), 5);
});

test("a sequence that is not loaded yet is asked for again", () => {
    let type: { verticalOffset: number } | undefined;
    const loader = { load: () => type };
    assert.equal(sequenceHeightOffset(loader, 7), 0);
    type = { verticalOffset: 15 };
    assert.equal(sequenceHeightOffset(loader, 7), 15);
});

test("the actor data carries the lift, less the clearance every draw adds", () => {
    const data = new Uint16Array(16);
    let next = 0;
    const writer: any = { data, alloc: () => next++ };
    const map: any = { getRenderBaseTileX: () => 0, getRenderBaseTileY: () => 0, getLocalTileSpan: () => 64, getTileRenderFlag: () => 0, isBridgeSurface: () => false };
    const place = { getX: () => 64, getY: () => 64, getWorldX: () => 64, getWorldY: () => 64, getLevel: () => 0, getRotation: () => 0, getServerId: () => 1,
        getColorOverride: () => ({ amount: 0, startCycle: 0, endCycle: 0 }) };
    const client: any = {
        seqTypeLoader: seqTypes, npcTypeLoader: { load: () => undefined }, worldViewManager: { flattenedNpcs: new Set() },
        playerEcs: { ...place, ...player(-1, STAND) },
        npcEcs: { ...place, getSeqId: () => -1, getSeqDelay: () => 0, getMovementSeqId: () => IDLE_NPC, getNpcTypeId: () => 1 },
    };
    packPlayerActorData(client, writer, map, 0, 0);
    packNpcActorData(client, writer, map, 1);
    const lift = (index: number) => ((data[index * 8 + 7] << 16) >> 16) + ACTOR_FLOOR_CLEARANCE;
    assert.equal(lift(0), 8);
    assert.equal(lift(1), 5);
    assert.equal(packActorLift(0), 0x10000 - ACTOR_FLOOR_CLEARANCE);
});
