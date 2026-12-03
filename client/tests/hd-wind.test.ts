import assert from "node:assert/strict";
import { test } from "node:test";

import { HdWind, HD_WIND_ACTOR_LIMIT, hdWindMode } from "../game/plugins/hd/HdWind";
import { hdWindFlags } from "../game/plugins/hd/HdWindProfiles";
import { InteractType } from "../render/InteractType";
import { environmentAt } from "../render/render/environment";

(globalThis as any).self = globalThis;
const { ContourGroundType, SceneBuffer, createModelInfoTextureData } =
    require("../render/buffer/SceneBuffer") as typeof import("../render/buffer/SceneBuffer");

const openWorld = {
    instanceActive: false, instanceTemplateChunks: null, instanceRegionX: 0, instanceRegionY: 0,
    getPlayerRawPlane: () => 0,
};
const overworldWind = { speed: 15, strength: 50, angle: 40, ceiling: 1280 };

test("117 HD packs authored animation displacement without changing scenery picking", () => {
    assert.equal(hdWindFlags(1276) & 7, 4); // Tree.
    assert.equal(hdWindFlags(14896) & 7, 1); // Flax.
    assert.equal(hdWindFlags(1162) & 7, 1); // Bullrushes.
    assert.equal(hdWindFlags(205), 0); // Lamp.

    const scene = new SceneBuffer({} as any, new Map(), 3, false, true);
    for (const [x, y, z] of [[0, 0, 0], [8, -256, 16], [-8, 0, -16]]) {
        scene.indices.push(scene.vertexBuf.addVertex(x, y, z, 0, 255, 0, 0, -1));
    }
    const frame = new Int32Array([0, 3]);
    const loc = {
        sceneX: 128, sceneZ: 256, level: 0, heightOffset: 0, priority: 0, lowDetail: false,
        contourGround: ContourGroundType.NONE, interactType: InteractType.LOC, interactId: 14896,
        entity: { seqId: 1, seqRandomStart: false, rotation: 0 },
    };
    scene.addLocAnimated({ anim: { frames: [frame], framesAlpha: [frame] } } as any, loc as any);
    const flags = hdWindFlags(loc.interactId);
    for (const commands of [scene.drawCommands, scene.drawCommandsAlpha, scene.drawCommandsLod, scene.drawCommandsLodAlpha]) {
        const texture = createModelInfoTextureData(commands);
        assert.deepEqual([...texture.slice(0, 4)], [1, flags, 256, 0]);
        const range = scene.createDrawRange(commands[0]);
        assert.ok(range.bounds && range.bounds[0] < -1 && range.bounds[3] > 3, "animated culling must include sway");
    }
    for (const commands of [scene.drawCommandsInteract, scene.drawCommandsInteractAlpha,
        scene.drawCommandsInteractLod, scene.drawCommandsInteractLodAlpha]) {
        const texture = createModelInfoTextureData(commands);
        assert.deepEqual([...texture.slice(0, 4)], [1, 0, 0, 0]);
        assert.equal(texture[6] >> 4 & 3, InteractType.LOC);
        assert.equal(texture[7], loc.interactId);
    }
});

test("117 HD collects the nearest same-plane characters independently of wind", () => {
    const wind = new HdWind();
    const options = { windDisplacement: true, characterDisplacement: false };
    const host = {
        playerPosUni: [25, 30],
        getPlayerRawPlane: () => 1,
        osrsClient: {
            controlledPlayerServerId: 10,
            playerEcs: {
                getIndexForServerId: () => 0,
                size: () => 1,
                getWorldViewId: () => -1,
            },
            npcEcs: {
                forEachActive: (callback: (id: number) => void) => {
                    for (let id = 60; id >= 0; id--) callback(id);
                },
                isLinked: (id: number) => id !== 1,
                getLevel: (id: number) => id === 2 ? 0 : 1,
                getWorldViewId: (id: number) => id === 3 ? 7 : -1,
                getWorldX: (id: number) => id === 4 ? 80 * 128 : 25 * 128 + id,
                getWorldY: () => 30 * 128,
                getSize: () => 1,
            },
        },
    } as unknown as Parameters<HdWind["update"]>[0];
    wind.update(host, options, 0, overworldWind);
    assert.ok(wind.params[1] > 0);
    assert.equal(wind.params[3], 0);
    wind.update(host, options, 1_000, overworldWind);
    assert.ok(wind.params[0] > 0);
    assert.equal(hdWindMode(options), 1);

    options.windDisplacement = false;
    options.characterDisplacement = true;
    wind.update(host, options, 2_000, overworldWind);
    assert.equal(wind.params[1], 0);
    assert.equal(wind.params[3], HD_WIND_ACTOR_LIMIT);
    assert.equal(hdWindMode(options), 2);
    assert.deepEqual([...wind.actors.slice(0, 4)], [25, 30, Math.fround(1.33 * 1.25), 1]);
    assert.equal(wind.actors[8], 25 + 5 / 128);
    assert.equal(wind.actors[(HD_WIND_ACTOR_LIMIT - 1) * 4], 25 + 52 / 128);

    options.characterDisplacement = false;
    wind.update(host, options, 3_000, overworldWind);
    assert.equal(wind.params[1], 0);
    assert.equal(wind.params[3], 0);
});

test("wind follows the selected quest and seasonal environment profiles", () => {
    let quest = 127;
    let season: "SUMMER" | "WINTER" = "SUMMER";
    const host = {
        ...openWorld,
        osrsClient: {
            clientPlugins: { hdSettings: () => ({ seasonalTheme: season, seasonalHemisphere: "NORTHERN" as const }) },
            varManager: { getVarbit: () => quest, getVarp: () => 0 },
        },
    };

    const morytaniaWind = () => environmentAt(host, 3494, 3488).wind;
    assert.deepEqual(morytaniaWind(), { speed: 7, strength: 26, angle: 40, ceiling: 1280 });
    quest = 128;
    assert.deepEqual(morytaniaWind(), overworldWind);
    quest = 178;
    assert.equal(morytaniaWind()?.strength, 26);

    assert.equal(environmentAt(host, 3222, 3218).wind?.strength, 50);
    season = "WINTER";
    assert.deepEqual(environmentAt(host, 3222, 3218).wind, { speed: 10, strength: 30, angle: 40, ceiling: 1280 });
    assert.equal(environmentAt(host, 2008, 4762).wind, undefined);
});

test("wind blends profile changes and snaps after long moves or instant areas", () => {
    const wind = new HdWind();
    const options = { windDisplacement: true, characterDisplacement: false };
    const host = { ...openWorld, playerPosUni: [25, 30], osrsClient: {} };
    const calm = { ...overworldWind, strength: 10, angle: 0 };
    wind.update(host, options, 0, calm);
    wind.update(host, options, 100, overworldWind);
    assert.equal(wind.params[1], 10 / 128);
    wind.update(host, options, 1600, overworldWind);
    assert.equal(wind.params[1], 30 / 128);
    assert.equal(wind.params[2], Math.fround(20 * Math.PI / 180));
    wind.update(host, options, 3100, overworldWind);
    assert.equal(wind.params[1], 50 / 128);

    host.playerPosUni[0] += 41;
    wind.update(host, options, 3200, calm);
    assert.equal(wind.params[1], 10 / 128);
    wind.update(host, options, 3300, overworldWind, true);
    assert.equal(wind.params[1], 50 / 128);
    wind.update(host, options, 3400, calm);
    assert.equal(wind.params[1], 10 / 128);
});
