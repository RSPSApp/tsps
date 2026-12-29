import "./browser-self";
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildNpcModelHighlightTriangles, buildNpcPickTriangles } from "../render/render/interact/highlight2";

// OSRS flattens the model itself (NPC.getModelInternal), so a kraken under a boat is clicked and
// outlined as the flat shape it is drawn as, not where it would have stood.
const model = {
    verticesCount: 3, verticesX: [-64, 64, 0], verticesY: [0, 0, -400], verticesZ: [0, 0, 32],
    faceCount: 1, indices1: [0], indices2: [1], indices3: [2],
};
function host(flattened: number[]): any {
    return {
        mapManager: { getMapForWorldTile: () => undefined }, getInteractNpcModelLoader: () => ({ getModel: () => model }), resolveNpcMovementSequenceIds: () => ({ movementSeqId: -1, idleSeqId: -1 }),
        buildModelTrianglePoints: (_: unknown, point: (i: number) => { y: number }) => [0, 1, 2].map((i) => point(i).y),
        osrsClient: {
            worldViewManager: { flattenedNpcs: new Set(flattened) },
            seqTypeLoader: { load: () => undefined }, varManager: {},
            npcTypeLoader: { load: (id: number) => ({ id, modelIds: [1], size: 1 }) },
            npcEcs: {
                isActive: () => true, isLinked: () => true, getNpcTypeId: () => 15206, getServerId: () => 30, getMapId: () => 0, getX: () => 64,
                getY: () => 64, getLevel: () => 0, getRotation: () => 0, getSize: () => 1, getSeqId: () => -1, getSeqDelay: () => 0,
                getMovementSeqId: () => -1, getFrameIndex: () => 0, getMovementFrameIndex: () => 0, getWorldViewId: () => -1,
            },
        },
    };
}
const target: any = { kind: "npc", ecsId: 1, serverId: 30, npcTypeId: 15206, plane: 0 };
const heights = (flattened: number[]) => {
    const flat = buildNpcPickTriangles(host(flattened), target)!;
    const pick = [flat.points[1], flat.points[4], flat.points[7]];
    const outline = buildNpcModelHighlightTriangles(host(flattened), target) as unknown as number[];
    outline.forEach((y, i) => assert.ok(Math.abs(y - pick[i]) < 1e-5, "outline and click agree"));
    return [(pick[0] - pick[2]) * 128, pick[0] * 128];
};

test("a standing NPC keeps its height, a flattened one a hundredth of it, five units up", () => {
    const [tall, feet] = heights([]);
    const [flat, base] = heights([1]);
    assert.equal(Math.round(tall), 400);
    assert.equal(Math.round(flat), 4);
    assert.equal(Math.round(feet - base), 5);
});
