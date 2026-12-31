import assert from "node:assert/strict";
import { test } from "node:test";

import { appendPlayerOverheadText } from "../render/render/overlays3";
import { shouldRenderPlayerIndex, shouldShowPlayerOverheads } from "../render/render/tick2";

// Of players standing on one tile OSRS draws one, yet shows the chat, head icons, hits and health
// bar of each (Client.drawActorOverlays asks only for a name whether the player was drawn). The
// WebGL renderer dropped the chat and icons of those it did not draw; WebGPU did not.
const chat = { text: "hello", color: 0, effect: 0, duration: 150, remaining: 150 };
const host: any = {
    osrsClient: {
        controlledPlayerServerId: 1,
        varManager: { getVarp: () => 0 },
        playerEcs: {
            getIndexForServerId: (id: number) => id - 1, getServerIdForIndex: (index: number) => index + 1,
            getX: () => 3200 * 128 + 64, getY: () => 3200 * 128 + 64, getLevel: () => 0, getWorldViewId: () => -1,
            getIsHidden: (index: number) => index === 2, getOverheadChat: () => chat,
        },
    },
    isPlayerSceneTileMarkerCandidate: () => true,
    ensureActorTileSelectionForFrame() {},
    getActorTileSelectionKey: () => 1,
    frameWinningActorByTile: new Map([[1, { kind: "player", id: 0, priority: 5 }]]),
    shouldRenderPlayerIndex: (index: number) => shouldRenderPlayerIndex(host, index),
    acquireOverheadTextEntry: () => ({}), makeActorGroupKey: () => 1, mapOverheadColor: () => 0xffff00,
    computeOverheadAlpha: () => 1, resolvePlayerLogicalHeightTiles: () => 1,
};
const chatShown = (index: number) => {
    const out: any[] = [];
    appendPlayerOverheadText(host, index, out, 10, 1);
    return out.length === 1;
};

test("every player of a stack shows its overheads, though one is drawn", () => {
    assert.deepEqual([0, 1].map((index) => shouldRenderPlayerIndex(host, index)), [true, false]);
    assert.deepEqual([0, 1].map((index) => shouldShowPlayerOverheads(host, index)), [true, true]);
    assert.deepEqual([0, 1].map(chatShown), [true, true]);
});

test("a hidden player shows none", () => {
    assert.equal(shouldShowPlayerOverheads(host, 2), false);
    assert.equal(chatShown(2), false);
});

test("a passenger's chat still shows while their boat is flattened", () => {
    // OSRS queues the text before it asks whether the boat is (Client.drawActorOverlays).
    const BOAT = 3000;
    const identity = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const aboard: any = {
        ...host, worldEntityAnimator: { getMovement: () => identity, getTransform: () => identity },
        osrsClient: {
            ...host.osrsClient, playerEcs: { ...host.osrsClient.playerEcs, getWorldViewId: () => BOAT },
            worldViewManager: { isFlattened: (id: number) => id === BOAT },
        },
    };
    const out: any[] = [];
    appendPlayerOverheadText(aboard, 0, out, 10, 1);
    assert.deepEqual(out.map(({ text }) => text), ["hello"]);
});
