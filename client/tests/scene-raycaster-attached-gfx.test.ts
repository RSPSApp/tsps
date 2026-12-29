import "./browser-self";
import assert from "node:assert/strict";
import { test } from "node:test";

import { Ray } from "../game/math/Raycast";
import { SceneRaycaster } from "../game/scene/SceneRaycaster";
import { attachedGfxMeshes } from "../render/gfx/AttachedGfxPick";
import { SpotAnimType } from "../rs/config/spotanimtype/SpotAnimType";
import { ByteBuffer } from "../rs/io/ByteBuffer";

// OSRS draws an actor's graphics under the actor's own tag, so a click on one is a click on the
// actor, unless the graphic's config has opcode 10 (SpotAnimationDefinition.isClickable).
const spot = (id: number, bytes: number[]) => {
    const type = new SpotAnimType(id, { game: "oldschool", revision: 243 } as any);
    type.decode(new ByteBuffer(Int8Array.from(bytes)));
    return type;
};
const types = new Map([[1, spot(1, [0])], [2, spot(2, [10, 0])]]);
// A flame 1.5 to 2 tiles north of where its actor stands.
const model: any = {
    verticesX: [-32, 32, 0], verticesY: [0, 0, -128], verticesZ: [192, 192, 256],
    faceCount: 1, indices1: [0], indices2: [1], indices3: [2], faceColors3: [1],
};
const meshes = (spotId: number, visualToken?: string) => attachedGfxMeshes(
    { getActorInstances: () => [{ spotId, visualToken, startCycle: 0, anchor: "ground" }], getActorFrame: () => ({ frame: 0, cycle: 0 }) } as any,
    { getModel: () => model, pickPoints: new Map() } as any,
    { load: (id: number) => types.get(id) } as any, "npc", 42);

function hits(kind: "npc" | "player", tileY: number, graphics: ReturnType<typeof meshes>, rotation = 0,
    { tileX = 10.5, heading = -1, flat = false, ray: aim = undefined as Ray | undefined } = {}) {
    const deck = heading < 0 ? -1 : 3;
    const place = { getLevel: () => 0, getWorldViewId: () => deck, getRotation: () => rotation };
    const client: any = {
        npcTypeLoader: { load: (id: number) => ({ id, modelIds: [1] }) },
        npcEcs: {
            ...place, queryByMap: () => (kind === "npc" ? [1] : []), isActive: () => true, isLinked: () => true, getMapId: () => 7,
            getWorldX: () => 10 * 128 + 64, getWorldY: () => 10 * 128 + 64, getSize: () => 1, getNpcTypeId: () => 5, getServerId: () => 42,
        },
        seqTypeLoader: { load: () => ({ verticalOffset: 0 }) },
        worldViewManager: {
            isFlattened: () => false, flattenedNpcs: new Set(flat ? [1] : []), getWorldView: () => ({ overlayMapId: 7 }),
            getWorldEntity: () => ({ position: { orientation: heading } }),
        },
        playerEcs: {
            ...place, size: () => 1, getIsHidden: () => false, getX: () => 10 * 128 + 64, getY: () => 10 * 128 + 64,
            getServerIdForIndex: () => 42, getDefaultHeightTiles: () => 1.5,
        },
    };
    const map: any = { id: 7, mapX: 0, mapY: 0 };
    const raycaster: any = new SceneRaycaster({ getMapForWorldTile: () => map, visibleMapCount: 1, visibleMaps: [map] } as any, client);
    raycaster.sampleHeightAt = () => 0;
    raycaster.attachedGfxProvider = () => graphics;
    const out: any[] = [];
    const ray = aim ?? new Ray([tileX, -10, tileY], [0, 1, 0]);
    raycaster.deckToWorldProvider = (_: number, x: number, y: number) => ({ x, y });
    client.npcEcs.forEachActive = (visit: (id: number) => void) => visit(1);
    if (kind === "npc" && deck >= 0) raycaster.collectDeckNpcHits(ray, 100, out);
    else if (kind === "npc") raycaster.collectNpcHitsForMap(map, ray, 100, out, 0);
    else raycaster.collectPlayerHits(ray, 100, out);
    return out.length;
}

for (const kind of ["npc", "player"] as const) {
    test(`a graphic is clicked as the ${kind} it is on`, () => {
        assert.equal(hits(kind, 10.5, undefined), 1, "the actor itself");
        assert.equal(hits(kind, 12.3, undefined), 0, "nothing there without the graphic");
        assert.equal(hits(kind, 12.3, meshes(1)), 1);
        assert.equal(hits(kind, 12.3, meshes(1), 1024), 0, "it turns with the actor");
        assert.equal(hits(kind, 12.3, meshes(2)), 0, "its config says no");
        assert.equal(hits(kind, 12.3, meshes(1, "plugin")), 0, "a plugin's visual is not the actor's");
    });

    test(`a graphic on a ${kind} aboard turns with the deck`, () => {
        // The deck transform (worldEntityMotion.ts) takes the flame from north to east at a quarter turn.
        const east = { tileX: 12.3, heading: 512 };
        assert.equal(hits(kind, 10.5, meshes(1), 0, east), 1);
        assert.equal(hits(kind, 12.3, meshes(1), 0, { heading: 512 }), 0);
        assert.equal(hits(kind, 12.3, meshes(1), 1536, { heading: 512 }), 1, "its own turn added to the deck's");
        assert.equal(hits(kind, 12.3, meshes(1), 0, { heading: 0 }), 1);
    });
}

test("a graphic on an NPC lying flat under a boat is as flat", () => {
    const ray = new Ray([0, -0.6, 12.3], [1, 0, 0]);
    assert.equal(hits("npc", 0, meshes(1), 0, { ray }), 1, "through the standing flame");
    assert.equal(hits("npc", 0, meshes(1), 0, { ray, flat: true }), 0);
});
