import assert from "node:assert/strict";
import { test } from "node:test";

import { NpcEcs } from "../game/ecs/NpcEcs";
import { NpcType } from "../rs/config/npctype/NpcType";
import { SeqType } from "../rs/config/seqtype/SeqType";
import { encodeInteractionIndex, NO_INTERACTION } from "../rs/interaction/InteractionIndex";
import { updateNpcClientAnimations } from "../render/webgpu/actors/actorPacking";
import { computeFacingRotation } from "../game/utils/rotation";

const PLAYER_FACING = computeFacingRotation(-128, 0);

function webgpuFacing(interactionIndex: number): number {
    const ecs = new NpcEcs();
    const type = new NpcType(1, { game: "oldschool", revision: 243 } as any);
    type.idleSeqId = 1;
    type.walkSeqId = 1;
    const seq = new SeqType(1, { game: "oldschool", revision: 243 } as any);
    seq.frameIds = [1];
    seq.frameLengths = [100];
    const client = {
        npcEcs: ecs,
        playerEcs: {
            getIndexForServerId: (id: number) => id === 7 ? 0 : undefined,
            getX: () => (50 << 13) + 21 * 128,
            getY: () => (50 << 13) + 20 * 128,
        },
        npcTypeLoader: { load: () => type },
        seqTypeLoader: { load: () => seq },
    } as any;
    const npc = ecs.createNpc(50, 50, 1, 1, 20 * 128, 20 * 128, 0, 0, 0, 0, 2047);
    ecs.setServerMapping(npc, 1);
    ecs.setInteractionIndex(npc, interactionIndex);
    ecs.setTargetRot(npc, 1479);
    ecs.setRotation(npc, 1479);
    updateNpcClientAnimations(client, { mapX: 50, mapY: 50, npcEntityIds: [npc] } as any, 1);
    return ecs.getTargetRot(npc);
}

test("the production WebGPU renderer gives player interaction priority over tile facing", () => {
    assert.equal(webgpuFacing(encodeInteractionIndex("player", 7)), PLAYER_FACING);
    assert.equal(webgpuFacing(NO_INTERACTION), 1479, "no interaction preserves the special's tile target");
});

test("the production WebGL renderer uses the same interaction priority", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const ecs = new NpcEcs();
    const type = new NpcType(1, { game: "oldschool", revision: 243 } as any);
    type.idleSeqId = 1;
    type.walkSeqId = 1;
    const seq = new SeqType(1, { game: "oldschool", revision: 243 } as any);
    seq.frameIds = [1];
    seq.frameLengths = [100];
    const client = {
        npcEcs: ecs,
        playerEcs: {
            getIndexForServerId: (id: number) => id === 7 ? 0 : undefined,
            getX: () => (50 << 13) + 21 * 128,
            getY: () => (50 << 13) + 20 * 128,
        },
        npcTypeLoader: { load: () => type },
        seqTypeLoader: { load: () => seq },
        clientPlugins: {},
    } as any;
    const npc = ecs.createNpc(50, 50, 1, 1, 20 * 128, 20 * 128, 0, 0, 0, 0, 2047);
    ecs.setServerMapping(npc, 1);
    ecs.setInteractionIndex(npc, encodeInteractionIndex("player", 7));
    ecs.setTargetRot(npc, 1479);
    ecs.setRotation(npc, 1479);
    const map = {
        mapX: 50, mapY: 50, npcEntityIds: [npc],
        npcIdleFrames: [], npcWalkFrames: [], npcIdleFrameLengths: [], npcWalkFrameLengths: [],
    } as any;
    const host = {
        osrsClient: client,
        mapManager: { visibleMaps: [map] },
        shouldRenderNpcOwnershipFromMap: () => true,
        resolveNpcMovementSequenceIds: () => ({ movementSeqId: 1, idleSeqId: 1, walkSeqId: 1 }),
        stepNpcSequenceTrack: (frameIndex: number, animTick: number, loopCount: number) => ({ frameIndex, animTick, loopCount, frameAdvanced: false }),
    } as any;
    _ecsUpdateNpcClient(host, map, 1);
    assert.equal(ecs.getTargetRot(npc), PLAYER_FACING);

    ecs.setInteractionIndex(npc, NO_INTERACTION);
    ecs.setTargetRot(npc, 1479);
    _ecsUpdateNpcClient(host, map, 1);
    assert.equal(ecs.getTargetRot(npc), 1479, "clearing interaction leaves the tile target unchanged");
});
