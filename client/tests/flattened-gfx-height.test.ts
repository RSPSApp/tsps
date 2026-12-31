import "./browser-self";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
const { GfxRenderer } = require("../render/gfx/GfxRenderer");
const { WebGPUActors } = require("../render/webgpu/actors/WebGPUActors");
const { ACTOR_FLOOR_CLEARANCE } = require("../game/scene/ActorHeight");

// OSRS lifts a graphic to where it is attached, then flattens it with its NPC, lift and all
// (ActorSpotAnim.getModelInternal). The shaders flatten the model alone, so the height each
// renderer draws a graphic at has to shrink with it.
const flattenedNpcs = new Set<number>();
const osrsClient = { worldViewManager: { flattenedNpcs, getWorldViewByOverlayMapId() {} }, npcEcs: { getRotation: () => 0 } };
const inst = { spotId: 1, startTimeMs: 0, anchor: "offset", yOffsetTiles: 200 / 128 };

/** The heights above the floor's clearance a graphic is drawn at: on NPC 1, and on player 1. */
const drawn: Record<string, () => { npc: number; player: number }> = {
    WebGL: () => {
        const heights: number[] = [];
        const call: any = new Proxy({}, { get: (_, name) => (...args: any[]) => {
            if (name === "uniform" && args[0] === "u_modelYOffset") heights.push(args[1]);
            return call;
        } });
        const renderer: any = {
            osrsClient, npcProgram: call, configureDrawCall: () => call, app: call,
        };
        const gfx: any = Object.create(GfxRenderer.prototype);
        Object.assign(gfx, {
            renderer, reusableGroupsMap: new Map(), reusableYOffsetMap: new Map(), frameOffsetCache: new Map([[1, null]]),
            cache: { smoothingCycle: () => 0, getFrameCount: () => 1 }, gpuCache: { getOrCreate: () => ({ drawCall: {} }) },
            mgr: {
                getAttachedNpcsForMap: () => [{ inst, ecsId: 1, slot: 0 }], getAttachedPlayersForMap: () => [{ inst, pid: 1, slot: 0 }],
            },
        });
        const map = { renderPosX: 0, renderPosY: 0 };
        gfx.renderMapPass(map, {}, "opaque", { npc: 0 });
        gfx.renderMapPass(map, {}, "opaque", { player: 0 });
        return { npc: heights[0] - ACTOR_FLOOR_CLEARANCE, player: heights[1] - ACTOR_FLOOR_CLEARANCE };
    },
    WebGPU: () => {
        const heights: number[] = [];
        const actors: any = Object.create(WebGPUActors.prototype);
        Object.assign(actors, {
            renderer: { osrsClient },
            gfx: {
                frameIndexByAge: () => 0, frameCycleFor: () => 0,
                manager: { getAttachedNpcsForMap: () => [{ inst, ecsId: 1 }], getAttachedPlayersForMap: () => [{ inst, pid: 1 }] },
            },
            pushSpotGeometry: (...args: any[]) => heights.push(args[6]),
        });
        actors.packMapAttachedGfx({ npcByEcsId: new Map([[1, 0]]), playerByPid: new Map([[1, 1]]) }, {});
        return { npc: heights[0] - ACTOR_FLOOR_CLEARANCE, player: heights[1] - ACTOR_FLOOR_CLEARANCE };
    },
};

for (const [renderer, heights] of Object.entries(drawn)) {
    test(`${renderer}: a raised graphic comes down with the NPC lying flat under a boat`, () => {
        flattenedNpcs.clear();
        assert.deepEqual(heights(), { npc: 200, player: 200 });
        flattenedNpcs.add(1);
        assert.deepEqual(heights(), { npc: 2, player: 200 }, "a hundredth, and only the NPC's");
        flattenedNpcs.clear();
        assert.deepEqual(heights(), { npc: 200, player: 200 }, "up again");
    });
}
