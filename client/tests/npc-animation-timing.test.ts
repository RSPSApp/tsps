import assert from "node:assert/strict";
import { test } from "node:test";

import { NpcEcs } from "../game/ecs/NpcEcs";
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

test("an NPC's animations sound from it, on both renderers", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const { stepNpcSequenceTrack } = await import("../render/render/anim/npc2");
    const seq = new SeqType(1, { game: "oldschool", revision: 241 } as any);
    seq.frameIds = [1, 2, 3];
    seq.frameLengths = [1, 1, 1];
    seq.frameSounds = new Map([[1, [{ id: 5, loops: 1, location: 3 }]]]) as any;
    const type = { getMovementSeqSet: () => ({ idle: 1, walk: 1 }) } as any;
    for (const backend of ["WebGL", "WebGPU"]) {
        const ecs = new NpcEcs(), sounds: any[] = [];
        const client = {
            npcEcs: ecs, playerEcs: {}, npcTypeLoader: { load: () => type }, seqTypeLoader: { load: () => seq }, clientPlugins: {},
            handleSeqFrameSounds: (_seq: unknown, frame: number, context: any) => { if (frame === 1) sounds.push(context); },
        } as any;
        const id = ecs.createNpc(50, 53, 1, 1, 320, 448, 0, 0, 0, 0);
        ecs.setServerMapping(id, 4);
        ecs.setSequenceId(id, 1);
        const map = { mapX: 50, mapY: 53, npcEntityIds: [id], npcIdleFrames: [], npcWalkFrames: [], npcIdleFrameLengths: [], npcWalkFrameLengths: [] } as any;
        if (backend === "WebGPU") updateNpcClientAnimations(client, map, 2);
        else {
            const host = { osrsClient: client, mapManager: { visibleMapCount: 1, visibleMaps: [map] }, getEffectiveNpcType: () => type,
                shouldRenderNpcOwnershipFromMap: () => true, resolveNpcMovementSequenceIds: () => ({ movementSeqId: 1, idleSeqId: 1, walkSeqId: 1 }) } as any;
            host.stepNpcSequenceTrack = stepNpcSequenceTrack.bind(undefined, host);
            _ecsUpdateNpcClient(host, map, 2);
        }
        const from = { position: { x: 3200 * 128 + 320, y: 3392 * 128 + 448, z: 0 }, isLocalPlayer: false, source: { npcSlot: id } };
        assert.deepEqual(sounds, [from, from], `${backend}: its movement's and its action's`);
    }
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

test("Kalphite Guardian walk animation continues across idle gaps and loops via frameStep in WebGL and WebGPU", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const { stepNpcSequenceTrack } = await import("../render/render/anim/npc2");
    const { resolveNpcMovementSequenceIds } = await import("../render/render/anim/npc");
    const cache = { game: "oldschool", revision: 242 } as const;

    const idleSeq = new SeqType(6219, cache as any);
    idleSeq.frameIds = Array.from({ length: 16 }, (_, i) => 100 + i);
    idleSeq.frameLengths = new Array(16).fill(4);
    idleSeq.frameStep = 16;

    const walkSeq = new SeqType(6222, cache as any);
    walkSeq.frameIds = Array.from({ length: 16 }, (_, i) => 200 + i);
    walkSeq.frameLengths = new Array(16).fill(3);
    walkSeq.frameStep = 8;

    const kalphite = new NpcType(959, cache as any);
    kalphite.idleSeqId = 6219;
    kalphite.walkSeqId = 6222;

    const seqs = new Map<number, SeqType>([
        [6219, idleSeq],
        [6222, walkSeq],
    ]);

    const runTrace = (backend: "webgl" | "webgpu") => {
        const ecs = new NpcEcs();
        // Face east (1536) so clipped walk steps move at full speed 4 (32 cycles per tile).
        const npc = ecs.createNpc(50, 50, 959, 1, 320, 320, 0, 1536, 2, 2, 32);
        ecs.setServerMapping(npc, 1);

        const client = {
            npcEcs: ecs,
            playerEcs: {},
            npcTypeLoader: { load: () => kalphite },
            seqTypeLoader: { load: (id: number) => seqs.get(id) },
            clientPlugins: {},
        } as any;

        const webglMap = {
            mapX: 50,
            mapY: 50,
            npcEntityIds: [] as number[],
            npcIdleFrames: [],
            npcWalkFrames: [],
            npcIdleFrameLengths: [],
            npcWalkFrameLengths: [],
            getRenderBaseTileX: () => 3200,
            getRenderBaseTileY: () => 3200,
            getLocalTileSpan: () => 64,
        };
        const host = {
            osrsClient: client,
            mapManager: { visibleMapCount: 1, visibleMaps: [webglMap] },
            getEffectiveNpcType: () => kalphite,
            shouldRenderNpcOwnershipFromMap: () => true,
            shouldRenderNpcFromMap: () => true,
        } as any;
        host.resolveNpcMovementSequenceIds = resolveNpcMovementSequenceIds.bind(undefined, host);
        host.stepNpcSequenceTrack = stepNpcSequenceTrack.bind(undefined, host);

        const webgpuMap = { mapX: 50, mapY: 50 } as any;
        const trace: Array<{ seq: number; frame: number; tick: number; loops: number }> = [];
        let nextX = 320;
        for (let c = 0; c < 99; c++) {
            if (c === 0 || c === 33 || c === 66) {
                nextX += 128;
                ecs.enqueueStep(npc, nextX, 320, 4);
            }
            ecs.updateClient(1);
            if (backend === "webgl") {
                _ecsUpdateNpcClient(host, webglMap as any, 1);
            } else {
                updateNpcClientAnimations(client, webgpuMap, 1);
            }
            trace.push({
                seq: ecs.getMovementSeqId(npc),
                frame: ecs.getMovementFrameIndex(npc),
                tick: ecs.getMovementAnimTick(npc),
                loops: ecs.getMovementLoopCount(npc),
            });
        }
        return trace;
    };

    const webglTrace = runTrace("webgl");
    const webgpuTrace = runTrace("webgpu");
    assert.deepEqual(webglTrace, webgpuTrace, "WebGL and WebGPU must step movement frames identically");

    const idleGapIndices = webglTrace
        .map((entry, idx) => (entry.seq === 6219 ? idx : -1))
        .filter((idx) => idx >= 0);
    assert.ok(idleGapIndices.length >= 2, "must exercise idle gaps between steps");
    for (const idx of idleGapIndices) {
        assert.ok(webglTrace[idx].frame >= 8, `idle gap at cycle ${idx} must not reset frame to 0`);
        if (idx + 1 < webglTrace.length) {
            assert.ok(
                webglTrace[idx + 1].frame >= 8,
                `resuming walk after idle gap at cycle ${idx + 1} must not reset frame to 0`,
            );
        }
    }

    const walkFrames = new Set(webglTrace.filter((e) => e.seq === 6222).map((e) => e.frame));
    for (let f = 11; f <= 15; f++) {
        assert.ok(walkFrames.has(f), `walk animation must continue through frame ${f}`);
    }

    const firstLoopWrap = webglTrace.findIndex(
        (entry, idx) => idx > 0 && webglTrace[idx - 1].frame === 15 && entry.frame === 8,
    );
    assert.ok(firstLoopWrap > 0, "walk animation must wrap from frame 15 to frame 8 via frameStep=8");
    for (let i = firstLoopWrap; i < webglTrace.length; i++) {
        assert.ok(
            webglTrace[i].frame >= 8 && webglTrace[i].frame <= 15,
            `after wrapping via frameStep=8, cycle ${i} must stay in loop range 8..15 (got ${webglTrace[i].frame})`,
        );
    }
});

test("switching from a longer movement sequence to a shorter one bounds-resets cleanly in WebGL and WebGPU", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const { stepNpcSequenceTrack } = await import("../render/render/anim/npc2");
    const { resolveNpcMovementSequenceIds } = await import("../render/render/anim/npc");
    const cache = { game: "oldschool", revision: 242 } as const;

    const longSeq = new SeqType(100, cache as any);
    longSeq.frameIds = Array.from({ length: 16 }, (_, i) => i + 1);
    longSeq.frameLengths = new Array(16).fill(3);

    const shortSeq = new SeqType(101, cache as any);
    shortSeq.frameIds = [1, 2, 3, 4];
    shortSeq.frameLengths = [3, 3, 3, 3];

    const shortSkeletalSeq = new SeqType(102, cache as any);
    shortSkeletalSeq.skeletalId = 55;
    shortSkeletalSeq.skeletalStart = 0;
    shortSkeletalSeq.skeletalEnd = 4;

    const shortStepSeq = new SeqType(103, cache as any);
    shortStepSeq.frameIds = [1, 2, 3, 4];
    shortStepSeq.frameLengths = [3, 3, 3, 3];
    shortStepSeq.frameStep = 10;
    shortStepSeq.looping = true;
    shortStepSeq.maxLoops = 99;

    const seqs = new Map<number, SeqType>([
        [100, longSeq],
        [101, shortSeq],
        [102, shortSkeletalSeq],
        [103, shortStepSeq],
    ]);

    for (const backend of ["webgl", "webgpu"] as const) {
        for (const targetSeqId of [101, 102, 103]) {
            let currentIdle = 100;
            const npcType = {
                id: 959,
                getMovementSeqSet: () => ({ idle: currentIdle, walk: currentIdle }),
            } as any;
            const ecs = new NpcEcs();
            const npc = ecs.createNpc(50, 50, 959, 1, 320, 320, 0, 0, 2, 2, 32);
            ecs.setServerMapping(npc, 1);
            ecs.setMovementSeqId(npc, 100);
            ecs.setMovementFrameIndex(npc, 12);
            ecs.setMovementAnimTick(npc, 2);
            ecs.setMovementLoopCount(npc, 3);

            const client = {
                npcEcs: ecs,
                playerEcs: {},
                npcTypeLoader: { load: () => npcType },
                seqTypeLoader: { load: (id: number) => seqs.get(id) },
                clientPlugins: {},
            } as any;
            const webglMap = {
                mapX: 50,
                mapY: 50,
                npcEntityIds: [] as number[],
                npcIdleFrames: [],
                npcWalkFrames: [],
                npcIdleFrameLengths: [],
                npcWalkFrameLengths: [],
                getRenderBaseTileX: () => 3200,
                getRenderBaseTileY: () => 3200,
                getLocalTileSpan: () => 64,
            };
            const host = {
                osrsClient: client,
                mapManager: { visibleMapCount: 1, visibleMaps: [webglMap] },
                getEffectiveNpcType: () => npcType,
                shouldRenderNpcOwnershipFromMap: () => true,
                shouldRenderNpcFromMap: () => true,
            } as any;
            host.resolveNpcMovementSequenceIds = resolveNpcMovementSequenceIds.bind(undefined, host);
            host.stepNpcSequenceTrack = stepNpcSequenceTrack.bind(undefined, host);

            currentIdle = targetSeqId;
            if (backend === "webgl") {
                _ecsUpdateNpcClient(host, webglMap as any, 1);
            } else {
                updateNpcClientAnimations(client, { mapX: 50, mapY: 50 } as any, 1);
            }

            assert.equal(ecs.getMovementSeqId(npc), targetSeqId);
            if (targetSeqId === 101) {
                // Matches PlayerAnimController.stepMovementFrameSequence: OOB frame with frameStep <= 0
                // resets frame, animTick, and loopCount to 0.
                assert.equal(ecs.getMovementFrameIndex(npc), 0, `${backend}: OOB frame resets to 0`);
                assert.equal(ecs.getMovementAnimTick(npc), 0, `${backend}: OOB frame resets animTick to 0`);
                assert.equal(ecs.getMovementLoopCount(npc), 0, `${backend}: OOB frame resets loopCount to 0`);
            } else if (targetSeqId === 102) {
                // Matches PlayerAnimController.stepMovementCachedSequence: OOB skeletal resets to 0.
                assert.equal(ecs.getMovementFrameIndex(npc), 0, `${backend}: OOB skeletal resets to 0`);
                assert.equal(ecs.getMovementAnimTick(npc), 0, `${backend}: skeletal animTick is 0`);
                assert.equal(ecs.getMovementLoopCount(npc), 0, `${backend}: skeletal stale loopCount resets`);
            } else {
                // Matches PlayerAnimController: OOB frame with frameStep=10 subtracts frameStep (12-10=2)
                // and increments loopCount when looping is true.
                assert.equal(ecs.getMovementFrameIndex(npc), 2, `${backend}: OOB frameStep wraps 12-10=2`);
                assert.equal(ecs.getMovementAnimTick(npc), 3, `${backend}: animTick advances in place`);
                assert.equal(ecs.getMovementLoopCount(npc), 4, `${backend}: looping loopCount increments`);
            }
        }
    }
});

test("switching to a hidden/cleared movement sequence (-1) resets movement state in WebGL and WebGPU", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const { stepNpcSequenceTrack } = await import("../render/render/anim/npc2");
    const { resolveNpcMovementSequenceIds } = await import("../render/render/anim/npc");
    const cache = { game: "oldschool", revision: 242 } as const;

    const idleSeq = new SeqType(808, cache as any);
    idleSeq.frameIds = [1, 2, 3, 4, 5, 6];
    idleSeq.frameLengths = [2, 2, 2, 2, 2, 2];

    for (const backend of ["webgl", "webgpu"] as const) {
        const visibleMorph = { id: 7967, getMovementSeqSet: () => ({ idle: 808, walk: 808 }) };
        let visible: any = visibleMorph;
        const baseMorph = {
            id: 7980,
            transforms: [7967],
            transform: () => visible,
            getMovementSeqSet: () => ({ idle: 808, walk: 808 }),
        };

        const ecs = new NpcEcs();
        const npc = ecs.createNpc(50, 50, 7980, 1, 320, 320, 0, 0, 2, 2, 32);
        ecs.setServerMapping(npc, 1);

        const client = {
            npcEcs: ecs,
            playerEcs: {},
            npcTypeLoader: { load: () => baseMorph },
            seqTypeLoader: { load: (id: number) => (id === 808 ? idleSeq : undefined) },
            varManager: {},
            basTypeLoader: {},
            clientPlugins: {},
        } as any;
        const webglMap = {
            mapX: 50,
            mapY: 50,
            npcEntityIds: [] as number[],
            npcIdleFrames: [],
            npcWalkFrames: [],
            npcIdleFrameLengths: [],
            npcWalkFrameLengths: [],
            getRenderBaseTileX: () => 3200,
            getRenderBaseTileY: () => 3200,
            getLocalTileSpan: () => 64,
        };
        const host = {
            osrsClient: client,
            mapManager: { visibleMapCount: 1, visibleMaps: [webglMap] },
            getEffectiveNpcType: () => visible,
            shouldRenderNpcOwnershipFromMap: () => true,
            shouldRenderNpcFromMap: () => true,
        } as any;
        host.resolveNpcMovementSequenceIds = resolveNpcMovementSequenceIds.bind(undefined, host);
        host.stepNpcSequenceTrack = stepNpcSequenceTrack.bind(undefined, host);

        const stepOnce = () => {
            if (backend === "webgl") {
                _ecsUpdateNpcClient(host, webglMap as any, 1);
            } else {
                updateNpcClientAnimations(client, { mapX: 50, mapY: 50 } as any, 1);
            }
        };

        // Advance into a non-zero frame, tick, and loop count while visible.
        stepOnce();
        stepOnce();
        stepOnce();
        ecs.setMovementLoopCount(npc, 2);
        assert.equal(ecs.getMovementSeqId(npc), 808);
        assert.ok(ecs.getMovementFrameIndex(npc) > 0);
        assert.ok(ecs.getMovementAnimTick(npc) > 0);

        // Hide the morph so movementSeqId becomes -1.
        visible = undefined;
        stepOnce();
        assert.equal(ecs.getMovementSeqId(npc), -1, `${backend}: hidden morph clears movementSeqId`);
        assert.equal(ecs.getMovementFrameIndex(npc), 0, `${backend}: hidden morph resets frameIndex`);
        assert.equal(ecs.getMovementAnimTick(npc), 0, `${backend}: hidden morph resets animTick`);
        assert.equal(ecs.getMovementLoopCount(npc), 0, `${backend}: hidden morph resets loopCount`);

        // Subsequent cycles while hidden must stay 0 and never advance.
        stepOnce();
        assert.equal(ecs.getMovementFrameIndex(npc), 0, `${backend}: hidden morph stays at frame 0`);
        assert.equal(ecs.getMovementAnimTick(npc), 0, `${backend}: hidden morph stays at tick 0`);
        assert.equal(ecs.getMovementLoopCount(npc), 0, `${backend}: hidden morph stays at loop 0`);
    }
});

test("WebGL uses full movementSeqType.frameLengths when map walk lengths hold a 1-frame placeholder", async () => {
    const { _ecsUpdateNpcClient } = await import("../render/render/tick3");
    const { stepNpcSequenceTrack } = await import("../render/render/anim/npc2");
    const { resolveNpcMovementSequenceIds } = await import("../render/render/anim/npc");
    const cache = { game: "oldschool", revision: 242 } as const;

    const npcType = new NpcType(959, cache as any);
    npcType.idleSeqId = 10;
    npcType.walkSeqId = 20;

    const walkSeq = new SeqType(20, cache as any);
    walkSeq.frameIds = [1, 2, 3];
    let lengthReads = 0;
    walkSeq.frameLengths = new Proxy([2, 5, 1], {
        get: (target, key, receiver) => {
            if (typeof key === "string" && /^\d+$/.test(key)) lengthReads++;
            return Reflect.get(target, key, receiver);
        },
        set: () => { throw new Error("shared frame timings must remain unchanged"); },
    });

    const ecs = new NpcEcs();
    const npc = ecs.createNpc(50, 50, 959, 1, 320, 320, 0, 1536, 2, 2, 32);
    ecs.setServerMapping(npc, 1);
    ecs.enqueueStep(npc, 448, 320, 4);

    // Map batch contains a 1-frame baseAnim placeholder and 1-element length array [2].
    const map = {
        mapX: 50,
        mapY: 50,
        npcEntityIds: [npc],
        npcIdleFrames: [{ frames: [{}] }],
        npcWalkFrames: [{ frames: [{}] }],
        npcIdleFrameLengths: [[2]],
        npcWalkFrameLengths: [[2]],
        getRenderBaseTileX: () => 3200,
        getRenderBaseTileY: () => 3200,
        getLocalTileSpan: () => 64,
    };
    const host = {
        osrsClient: {
            npcEcs: ecs,
            playerEcs: {},
            npcTypeLoader: { load: () => npcType },
            seqTypeLoader: { load: (id: number) => (id === 20 ? walkSeq : undefined) },
            clientPlugins: {},
        },
        mapManager: { visibleMapCount: 1, visibleMaps: [map] },
        getEffectiveNpcType: () => npcType,
        shouldRenderNpcOwnershipFromMap: () => true,
        shouldRenderNpcFromMap: () => true,
    } as any;
    host.resolveNpcMovementSequenceIds = resolveNpcMovementSequenceIds.bind(undefined, host);
    host.stepNpcSequenceTrack = stepNpcSequenceTrack.bind(undefined, host);

    const frames: number[] = [];
    for (let c = 0; c < 9; c++) {
        ecs.updateClient(1);
        _ecsUpdateNpcClient(host, map as any, 1);
        frames.push(ecs.getMovementFrameIndex(npc));
    }
    // Real lengths [2, 5, 1]: frame 0 (2 cycles), frame 1 (5 cycles), frame 2 (1 cycle), wrap to 0.
    assert.deepEqual(
        frames,
        [0, 0, 1, 1, 1, 1, 1, 2, 0],
        "must step with full [2, 5, 1] lengths instead of repeating placeholder [2]",
    );
    assert.equal(lengthReads, 9, "must share walkSeq.frameLengths without per-cycle array copies (1 read per cycle)");
});
