import assert from "node:assert/strict";
import { test } from "node:test";

import { NpcEcs } from "../game/ecs/NpcEcs";
import { visualSequenceId } from "../common/cache/VisualAssetBundle";
import { NpcType } from "../rs/config/npctype/NpcType";
import { SeqType } from "../rs/config/seqtype/SeqType";
import { updateDeckNpcClientAnimations, updateNpcClientAnimations } from "../render/webgpu/actors/actorPacking";

test("crowded NPCs share frame timings while movement loops and actions finish independently", () => {
    const ecs = new NpcEcs();
    const seq = new SeqType(1, { game: "oldschool", revision: 241 } as any);
    seq.frameIds = [1, 2, 3];
    let timingReads = 0;
    seq.frameLengths = new Proxy([0, 2, 1], {
        get: (target, key, receiver) => {
            if (typeof key === "string" && /^\d+$/.test(key)) timingReads++;
            return Reflect.get(target, key, receiver);
        },
        set: () => { throw new Error("shared frame timings must remain unchanged"); },
    });
    const client = {
        npcEcs: ecs,
        playerEcs: {},
        npcTypeLoader: { load: () => ({ getMovementSeqSet: () => ({ idle: 1, walk: 1 }) }) },
        seqTypeLoader: { load: () => seq },
    } as any;
    const ids = Array.from({ length: 64 }, (_, i) => {
        const id = ecs.createNpc(50, 50, 1, 1, 64, 64, 0, 0, 0, 0);
        ecs.setServerMapping(id, i + 1);
        ecs.setSequenceId(id, 1);
        return id;
    });
    const map = { mapX: 50, mapY: 50 } as any;
    updateNpcClientAnimations(client, map, 3);
    for (const id of ids) {
        assert.equal(ecs.getMovementFrameIndex(id), 2);
        assert.equal(ecs.getFrameIndex(id), 2);
    }
    updateNpcClientAnimations(client, map, 1);
    for (const id of ids) {
        assert.equal(ecs.getMovementFrameIndex(id), 0, "movement loops");
        assert.equal(ecs.getSeqId(id), -1, "the completed action stops");
    }
    assert.equal(timingReads, ids.length * 4 * 2, "read only the current movement/action frame per cycle");
    assert.deepEqual(seq.frameLengths, [0, 2, 1], "zero-length frames retain their timing");
});

test("disabled animation smoothing skips per-NPC sequence resolution", async () => {
    (globalThis as any).self = globalThis;
    const { isNpcAnimationSmoothed } = await import("../render/render/anim/npc2");
    let sequenceReads = 0;
    const host = {
        osrsClient: { clientPlugins: { smoothsNpcs: () => false } },
        dynamicNpcAnimLoader: { isReady: () => true },
        resolveNpcMovementSequenceIds: () => { sequenceReads++; },
    } as any;
    for (let id = 1; id <= 256; id++) assert.equal(isNpcAnimationSmoothed(host, id), false);
    assert.equal(sequenceReads, 0);
});

test("NPCs aboard a boat turn and animate like any other, once a client tick (WebGPU)", () => {
    const ecs = new NpcEcs();
    const seq = new SeqType(1, { game: "oldschool", revision: 241 } as any);
    seq.frameIds = [1, 2, 3];
    seq.frameLengths = [1, 1, 1];
    const client = {
        npcEcs: ecs,
        playerEcs: {},
        npcTypeLoader: { load: () => ({ getMovementSeqSet: () => ({ idle: 1, walk: 1 }) }) },
        seqTypeLoader: { load: () => seq },
    } as any;
    // A crewmate on a deck: deck coordinates (map 150,150), the boat's world view.
    const crew = ecs.createNpc(150, 150, 1, 1, 64, 64, 0, 0, 0, 0, 32);
    ecs.setServerMapping(crew, 7);
    ecs.setWorldViewId(crew, 3000);
    ecs.setTargetRot(crew, 512);
    // The per-map pass leaves them alone: no map square holds deck tiles.
    updateNpcClientAnimations(client, { mapX: 150, mapY: 150 } as any, 4);
    assert.equal(ecs.getRotation(crew), 0);
    updateDeckNpcClientAnimations(client, 4);
    assert.equal(ecs.getRotation(crew), 128, "turned 32 a client tick towards where they face");
});

test("a WebGL NPC turns and walks while rendered before its asynchronous map batch arrives", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const { addUnbatchedNpcRenderData } = await import("../render/render/draw");
    const { stepNpcSequenceTrack } = await import("../render/render/anim/npc2");
    const { resolveNpcMovementSequenceIds } = await import("../render/render/anim/npc");
    const ecs = new NpcEcs();
    const cache = { game: "oldschool", revision: 242 } as const;
    const type = new NpcType(1, cache as any);
    type.idleSeqId = 1;
    type.walkSeqId = 2;
    const seq = new SeqType(2, cache as any);
    seq.frameIds = [1, 2, 3, 4, 5, 6];
    seq.frameLengths = [1, 1, 1, 1, 1, 1];
    const npc = ecs.createNpc(50, 53, type.id, 1, 320, 320, 0, 0, 2, 2, 32);
    ecs.setServerMapping(npc, 4);
    ecs.enqueueStep(npc, 448, 320, 4);
    ecs.updateClient(5);
    const map = {
        mapX: 50, mapY: 53, npcEntityIds: [] as number[],
        npcIdleFrames: [], npcWalkFrames: [], npcIdleFrameLengths: [], npcWalkFrameLengths: [],
        getRenderBaseTileX: () => 3200, getRenderBaseTileY: () => 3392, getLocalTileSpan: () => 64,
    };
    const host = {
        osrsClient: {
            npcEcs: ecs, playerEcs: {}, npcTypeLoader: { load: () => type },
            seqTypeLoader: { load: () => seq }, clientPlugins: {},
        },
        mapManager: { visibleMapCount: 1, visibleMaps: [map] },
        getEffectiveNpcType: () => type,
        shouldRenderNpcOwnershipFromMap: () => true,
        shouldRenderNpcFromMap: () => true,
        unifiedActorData: true, loadNpcs: true, unbatchedNpcRenderEntries: [],
        actorRenderCount: 0, actorRenderData: new Uint16Array(8),
    } as any;
    host.resolveNpcMovementSequenceIds = resolveNpcMovementSequenceIds.bind(undefined, host);
    host.stepNpcSequenceTrack = stepNpcSequenceTrack.bind(undefined, host);

    _ecsUpdateNpcClient(host, map as any, 5);
    addUnbatchedNpcRenderData(host);
    assert.ok(ecs.getX(npc) > 320, "the authoritative movement already translates the model");
    assert.equal(host.unbatchedNpcRenderEntries[0].ecsId, npc, "the fallback draw path already shows the model");
    assert.equal(ecs.getMovementSeqId(npc), 2, "the drawn NPC must play its walk sequence before the batch arrives");
    assert.ok(ecs.getMovementFrameIndex(npc) > 0, "its walk pose advances");
    assert.equal(host.actorRenderData[2] >> 2, 2048 - 5 * 32, "the fallback packs the new facing");

    const previousMap = { ...map, mapX: 49, npcEntityIds: [npc] };
    host.mapManager.visibleMaps.push(previousMap);
    host.mapManager.visibleMapCount++;
    const before = ecs.getRotation(npc);
    _ecsUpdateNpcClient(host, map as any, 1);
    _ecsUpdateNpcClient(host, previousMap as any, 1);
    assert.equal(ecs.getRotation(npc), before - 32, "the neighbouring batch advances the same actor only once");
});

test("a server sequence steps only through the client cycles after the one it arrived in", async () => {
    const { setClientCycleProvider } = await import("../network/ServerConnection");
    const ecs = new NpcEcs();
    const seq = new SeqType(2, { game: "oldschool", revision: 241 } as any);
    seq.frameIds = [1, 2];
    seq.frameLengths = [3, 3];
    const client = {
        npcEcs: ecs,
        playerEcs: {},
        npcTypeLoader: { load: () => ({ getMovementSeqSet: () => ({ idle: 1, walk: 1 }) }) },
        seqTypeLoader: { load: () => seq },
    } as any;
    (ecs as any).seqTypeLoader = client.seqTypeLoader;
    const id = ecs.createNpc(50, 50, 1, 1, 64, 64, 0, 0, 0, 0);
    ecs.setServerMapping(id, 1);
    const map = { mapX: 50, mapY: 50 } as any;
    try {
        // A render frame covering cycles 101..105; the sequence arrived during cycle 103.
        ecs.handleServerSequence(id, 2, 0, 103);
        setClientCycleProvider(() => 105);
        updateNpcClientAnimations(client, map, 5);
        assert.equal(ecs.getFrameIndex(id), 0, "stepped twice (104, 105): still on its first frame");
        assert.equal(ecs.getAnimTick(id), 2);
        // It lasts its full 3 + 3 + 1 cycles from arrival, not cut short by the earlier ones.
        setClientCycleProvider(() => 109);
        updateNpcClientAnimations(client, map, 4);
        assert.equal(ecs.getSeqId(id), 2, "still playing at 109");
        setClientCycleProvider(() => 110);
        updateNpcClientAnimations(client, map, 1);
        assert.equal(ecs.getSeqId(id), -1, "done after 7 cycles");
    } finally {
        setClientCycleProvider(undefined);
    }
});

test("NPC movement uses the visible morph's sequences in WebGL and WebGPU", async () => {
    const { resolveNpcMovementSequenceIds: webgl } = await import("../render/render/anim/npc");
    const { resolveNpcMovementSequenceIds: webgpu } = await import("../render/webgpu/actors/actorPacking");
    const normal = { getMovementSeqSet: () => ({ idle: 808, walk: 819 }) };
    const colin = { getMovementSeqSet: () => ({ idle: 808, walk: 819 }) };
    let visible: any = colin;
    const base = { transforms: [7967], transform: () => visible, getMovementSeqSet: () => ({ idle: 808, walk: 808 }) };
    const client = { npcTypeLoader: { load: (id: number) => id === 7980 ? base : normal }, varManager: {}, basTypeLoader: {} } as any;
    const host = { osrsClient: client, getEffectiveNpcType: (id: number) => id === 7980 ? visible : normal } as any;
    const ecs = { getNpcTypeId: () => 7980, getMovementOverrides: () => ({}), getPathLengthLike: () => 1, getCurrentStepRot: () => undefined } as any;
    for (const resolve of [() => webgl(host, ecs, 1), () => webgpu(client, ecs, 1)]) {
        assert.equal(resolve().movementSeqId, 819, "visible Colin walks using his own sequence");
        visible = undefined;
        assert.equal(resolve().movementSeqId, -1, "hidden morph has no sequence");
        visible = colin;
    }
    ecs.getNpcTypeId = () => 5;
    assert.equal(webgl(host, ecs, 1).movementSeqId, 819, "ordinary NPC remains unchanged");
    assert.equal(webgpu(client, ecs, 1).movementSeqId, 819, "ordinary NPC remains unchanged");
});

test("a morph with no idle or walk animates from the parent the server spawned", async () => {
    const { resolveNpcMovementSequenceIds: webgl } = await import("../render/render/anim/npc");
    const { resolveNpcMovementSequenceIds: webgpu } = await import("../render/webgpu/actors/actorPacking");
    const bare = { getMovementSeqSet: () => ({ idle: -1, walk: -1 }) };
    const parent = { transforms: [7284], transform: () => bare, getMovementSeqSet: () => ({ idle: 808, walk: 819 }) };
    const client = { npcTypeLoader: { load: () => parent }, varManager: {}, basTypeLoader: {} } as any;
    const host = { osrsClient: client, getEffectiveNpcType: () => bare } as any;
    const ecs = { getNpcTypeId: () => 3500, getMovementOverrides: () => ({}), getPathLengthLike: () => 1, getCurrentStepRot: () => undefined } as any;
    assert.equal(webgl(host, ecs, 1).movementSeqId, 819, "Gertrude walks with the parent's sequence");
    assert.equal(webgpu(client, ecs, 1).movementSeqId, 819, "Gertrude walks with the parent's sequence");
});

test("both gameplay renderers animate each visible native mesh with its own idle and walk", async () => {
    const { resolveNpcMovementSequenceIds: webgl } = await import("../render/render/anim/npc");
    const { resolveNpcMovementSequenceIds: webgpu } = await import("../render/webgpu/actors/actorPacking");
    const info = { game: "oldschool", revision: 242 } as any;
    const hand = new NpcType(448, info), child = new NpcType(3501, info), plainMorph = new NpcType(3502, info);
    hand.idleSeqId = 1588;
    hand.walkSeqId = 1589;
    hand.visualIdleSequenceId = visualSequenceId(9128);
    hand.visualWalkSequenceId = visualSequenceId(9129);
    child.idleSeqId = 2331;
    child.walkSeqId = 12042;
    child.visualIdleSequenceId = visualSequenceId(7158);
    child.visualWalkSequenceId = visualSequenceId(7160);
    let visible = hand, spawned = hand, steps = 0, overrides: Record<string, number> = {};
    hand.transforms = [child.id];
    hand.transform = () => visible;
    const client = { npcTypeLoader: { load: () => spawned }, basTypeLoader: {} } as any;
    const host = { osrsClient: client, getEffectiveNpcType: () => visible } as any;
    const ecs = {
        getNpcTypeId: () => spawned.id, getMovementOverrides: () => overrides,
        getPathLengthLike: () => steps, getCurrentStepRot: () => undefined,
        getRotation: () => 0, getTargetRot: () => 0,
    } as any;
    for (const resolve of [() => webgl(host, ecs, 1), () => webgpu(client, ecs, 1)]) {
        visible = spawned = hand;
        steps = 0; overrides = {};
        assert.equal(resolve().movementSeqId, visualSequenceId(9128));
        visible = child; // A visible morph selects its own translated rig rather than the spawn rig.
        assert.equal(resolve().movementSeqId, visualSequenceId(7158));
        steps = 1;
        assert.equal(resolve().movementSeqId, visualSequenceId(7160));
        overrides = { walk: 3210 };
        assert.equal(resolve().movementSeqId, 3210, "a packet movement override keeps its explicit sequence");
        overrides = {};
        visible = plainMorph;
        assert.equal(resolve().movementSeqId, 1589, "a vanilla morph inherits only the canonical spawn movement");
    }
    assert.equal(hand.idleSeqId, 1588);
    assert.equal(child.walkSeqId, 12042);
});
