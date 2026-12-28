/**
 * The native client moves actors every frame; here movement runs on the 20 ms client cycle and
 * a frame is drawn part of the way from the last cycle's position to this one's. The follow
 * camera's focal point eases every frame too, as natively, so the two stay together.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { NpcEcs } from "../game/ecs/NpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { clientCycleFraction, glideOffset } from "../game/ecs/RenderGlide";
import { easeFollowFocal, type FollowFocalState } from "../render/FollowFocal";

const TILE = (t: number) => t * 128 + 64;

function standingPlayer(): { ecs: PlayerEcs; i: number } {
    const ecs = new PlayerEcs();
    const i = ecs.allocatePlayer(1);
    const e = ecs as any;
    e.x[i] = e.prevX[i] = e.srvNextX[i] = e.srvLastX[i] = TILE(10);
    e.y[i] = e.prevY[i] = e.srvNextY[i] = e.srvLastY[i] = TILE(10);
    e.rotation[i] = e.targetRot[i] = 1536;
    e.srvT[i] = 1;
    ecs.updateClient(2);
    return { ecs, i };
}

// --- A walking player is drawn between the last cycle's position and this one's.
{
    const { ecs, i } = standingPlayer();
    ecs.setServerPos(i, TILE(11), TILE(10), 1, 1536);
    ecs.updateClient(3);
    const now = ecs.getX(i);
    ecs.updateClient(1);
    const next = ecs.getX(i);
    assert.equal(next - now, 4, "a walk step is four units a cycle");

    ecs.setRenderFraction(0);
    assert.equal(ecs.getX(i), now, "a frame at the start of the cycle shows the last cycle's position");
    ecs.setRenderFraction(0.5);
    assert.equal(ecs.getX(i), now + 2, "halfway through the cycle the player is halfway along the step");
    assert.equal(ecs.getY(i), TILE(10), "an axis that did not move stays");
    ecs.setRenderFraction(1);
    assert.equal(ecs.getX(i), next, "outside a frame the position is the cycle's");

    // The path drawn over frames is the cycle path: never ahead of it, never off it.
    for (let cycle = 0; cycle < 40; cycle++) {
        const before = ecs.getX(i);
        ecs.updateClient(1);
        const after = ecs.getX(i);
        for (const fraction of [0, 0.25, 0.5, 0.75, 0.99]) {
            ecs.setRenderFraction(fraction);
            const drawn = ecs.getX(i);
            assert.ok(drawn >= before && drawn <= after, `cycle ${cycle} fraction ${fraction}: ${before} <= ${drawn} <= ${after}`);
        }
        ecs.setRenderFraction(1);
    }

    // Arrived: one cycle later the drawn position rests, at any fraction.
    assert.equal(ecs.getX(i), TILE(11));
    ecs.setRenderFraction(0);
    assert.equal(ecs.getX(i), TILE(11), "a player that stopped is drawn where it stands");
    ecs.setRenderFraction(1);
}

// --- A teleport is not glided.
{
    const { ecs, i } = standingPlayer();
    ecs.teleport(i, 40, 40);
    ecs.setRenderFraction(0.3);
    assert.equal(ecs.getX(i), TILE(40), "a frame before the next cycle shows the destination");
    ecs.setRenderFraction(1);
    ecs.updateClient(1);
    ecs.setRenderFraction(0.3);
    assert.equal(ecs.getX(i), TILE(40));
    assert.equal(ecs.getY(i), TILE(40));
    ecs.setRenderFraction(1);
}

// --- NPCs glide the same way, in every position the renderers read.
{
    const ecs = new NpcEcs();
    const npc = ecs.createNpc(50, 53, 1, 1, 320, 320, 0, 0, 2, 2, 32);
    ecs.setServerMapping(npc, 4);
    ecs.enqueueStep(npc, 448, 320, 4);
    ecs.updateClient(3);
    const now = ecs.getX(npc);
    ecs.updateClient(1);
    const next = ecs.getX(npc);
    assert.ok(next > now, "the NPC is walking east");
    ecs.setRenderFraction(0.5);
    const half = now + Math.trunc((next - now) / 2);
    assert.equal(ecs.getX(npc), half, "local x");
    assert.equal(ecs.getWorldX(npc), (50 << 13) + half, "world x");
    assert.equal(ecs.getLocalXForMap(npc, 50), half, "x for a map square");
    assert.equal(ecs.getY(npc), 320);
    ecs.setRenderFraction(1);
    assert.equal(ecs.getX(npc), next);

    ecs.updateClient(100);
    ecs.setRenderFraction(0);
    assert.equal(ecs.getX(npc), 448, "an NPC that stopped is drawn where it stands");
    ecs.setRenderFraction(1);

    // A fresh NPC in a reused slot starts where it spawned.
    const spawned = ecs.createNpc(50, 53, 1, 1, 1000, 1000, 0, 0, 7, 7, 32);
    ecs.setRenderFraction(0.5);
    assert.equal(ecs.getX(spawned), 1000);
    ecs.setRenderFraction(1);
}

// --- Crossing into the next map square: local x wraps, the drawn position does not jump.
{
    const ecs = new NpcEcs() as any;
    const npc = ecs.createNpc(50, 53, 1, 1, 8188, 320, 0, 0, 63, 2, 32);
    ecs.setServerMapping(npc, 5);
    ecs.updateClient(2);
    ecs.mapId[npc] = (51 << 8) | 53;
    ecs.x[npc] = 0; // four units east of 8188 in square 50
    ecs.updateClient(1);
    ecs.setRenderFraction(0.5);
    assert.equal(ecs.getWorldX(npc), (51 << 13) - 2, "halfway across the edge");
    ecs.setRenderFraction(1);
    assert.equal(ecs.getWorldX(npc), 51 << 13);
}

// --- An NPC with no server id is covered too: once moved, it rests where it is.
{
    const ecs = new NpcEcs();
    const crew = ecs.createNpc(50, 53, 1, 1, 320, 320, 0, 0, 2, 2, 32);
    ecs.updateClient(1);
    ecs.setXY(crew, 340, 320);
    ecs.updateClient(1);
    ecs.setRenderFraction(0.5);
    assert.equal(ecs.getX(crew), 330, "glides to where it was put");
    ecs.setRenderFraction(1);
    ecs.updateClient(1);
    ecs.setRenderFraction(0);
    assert.equal(ecs.getX(crew), 340, "and then rests there");
    ecs.setRenderFraction(1);
}

// --- After the ECS is reset (every login) ids come from the free list, not the counter. The
// previous position must still be refreshed each cycle: left at the spawn tile, a wandering
// NPC was pulled toward it between cycles and stuttered.
{
    const ecs = new NpcEcs();
    ecs.reset();
    const npc = ecs.createNpc(50, 53, 1, 1, 320, 320, 0, 0, 2, 2, 32);
    ecs.setServerMapping(npc, 9);
    ecs.enqueueStep(npc, 448, 320, 4);
    ecs.updateClient(5);
    const before = ecs.getX(npc);
    ecs.updateClient(1);
    const after = ecs.getX(npc);
    assert.ok(after > before && after - before <= 16, "walking east");
    ecs.setRenderFraction(0);
    assert.equal(ecs.getX(npc), before, "drawn from the last cycle's position, not from its spawn");
    ecs.setRenderFraction(1);
}

// --- The helpers.
assert.equal(glideOffset(100, 116, 0.25), -12);
assert.equal(glideOffset(116, 100, 0.25), 12);
assert.equal(glideOffset(100, 116, 1), 0);
assert.equal(glideOffset(100, 200, 0.5), 0, "more than a running step away is a teleport");
assert.equal(clientCycleFraction(42.75), 0.75);
assert.equal(clientCycleFraction(42), 0);
assert.equal(clientCycleFraction(Number.NaN), 1);

// --- The follow camera's focal point eases by frame time, 1/16 of the distance per cycle.
{
    const state: FollowFocalState = {
        followCamFocalXSub: 0, followCamFocalZSub: 0, followCamFocalLastClientCycle: -1, followCamFocalInitialized: false,
    };
    assert.equal(easeFollowFocal(state, 1000, 2000, 10.5), 0);
    assert.deepEqual([state.followCamFocalXSub, state.followCamFocalZSub], [1000, 2000], "starts at the player");

    assert.equal(easeFollowFocal(state, 1160, 2000, 11.5), 1, "one cycle began");
    assert.equal(state.followCamFocalXSub, 1010, "a sixteenth of 160 units in one cycle");

    const before = state.followCamFocalXSub;
    assert.equal(easeFollowFocal(state, 1160, 2000, 11.75), 0, "a frame inside the same cycle");
    assert.ok(Math.abs(state.followCamFocalXSub - (before + (1160 - before) / 64)) < 1e-9, "a quarter cycle moves a quarter as far");

    // Walking at 4 units a cycle the focal point settles 64 units behind and moves smoothly.
    let target = 1160;
    let cycle = 11.75;
    let last = state.followCamFocalXSub;
    for (let frame = 0; frame < 2000; frame++) {
        target += 1; // a 144 Hz-like frame: a quarter of a cycle
        cycle += 0.25;
        easeFollowFocal(state, target, 2000, cycle);
        assert.ok(state.followCamFocalXSub >= last, "never moves back");
        last = state.followCamFocalXSub;
    }
    assert.ok(Math.abs(target - state.followCamFocalXSub - 64) < 1, `settles 64 units behind (${target - state.followCamFocalXSub})`);

    easeFollowFocal(state, target + 600, 2000, cycle + 1);
    assert.equal(state.followCamFocalXSub, target + 600, "more than 500 units away it jumps");
    assert.equal(easeFollowFocal(state, 0, 0, cycle + 100), 1, "after a stall it starts over");
    assert.deepEqual([state.followCamFocalXSub, state.followCamFocalZSub], [0, 0]);
}

// --- Both renderers use it, and every frame sets the fraction and puts it back.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
for (const path of ["../render/render/camera2.ts", "../render/webgpu/camera.ts"]) {
    assert.match(read(path), /easeFollowFocal\((host|renderer), px, py, followClock\)/, path);
    assert.match(read(path), /followClock = worldViewId >= 0 \? (host\.)?osrsClient\.getFrameCycle\(\) : getClientCycleFloat\(\)/, path);
}
const gameRenderer = read("../game/GameRenderer.ts");
// The method bodies are cut at their closing brace (4-space indent) so other code around the calls,
// such as the frame recorder's block in onRenderStart, does not matter.
const methodBody = (source: string, name: string): string => {
    const match = new RegExp(`${name}\\(\\): void \\{\\r?\\n([\\s\\S]*?)\\r?\\n    \\}`).exec(source);
    assert.ok(match, `${name} is found`);
    return match[1];
};
const renderStart = methodBody(gameRenderer, "onRenderStart");
assert.match(renderStart, /playerEcs\.setRenderFraction\(fraction\);/);
assert.match(renderStart, /npcEcs\.setRenderFraction\(fraction\);/);
const renderEnd = methodBody(gameRenderer, "onRenderEnd");
assert.match(renderEnd, /playerEcs\.setRenderFraction\(1\);/);
assert.match(renderEnd, /npcEcs\.setRenderFraction\(1\);/);
assert.match(read("../game/render/Renderer.ts"), /this\.onRenderStart\(\);\s*try \{\s*this\.render\(time, deltaTime, resized\);\s*\} finally \{\s*this\.onRenderEnd\(\);/);

console.log("actor-frame-glide: ok");
