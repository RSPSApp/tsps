import assert from "node:assert/strict";
import { test } from "node:test";

// PicoGL expects a browser global when SceneRaycaster imports WebGLMapSquare.
(globalThis as any).self = globalThis;
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");

// A ship's hull is a nameless loc a level below its deck. OSRS gives a hit on it the ship's own tag
// (FloatProjection.resolveTag), whatever the level; a deck loc is only clicked on the deck's level.
const HULL = 59508, HELM = 59598, DECK_LEVEL = 1;
const types: Record<number, any> = {
    [HULL]: { id: HULL, name: "null", sizeX: 3, sizeY: 8, actions: [], isInteractive: 0 },
    [HELM]: { id: HELM, name: "Helm", sizeX: 1, sizeY: 1, actions: ["Navigate"], isInteractive: 1 },
};

function hits(pickHull: boolean): Array<[number, boolean]> {
    const raycaster = new SceneRaycaster({}, { locTypeLoader: { load: (id: number) => types[id] }, varManager: {},
        groundItems: { getStacksAt: () => undefined } });
    raycaster.sampleHeightAt = () => 0;
    raycaster.rayMissesLocFootprint = () => false;
    raycaster.intersectLocModel = () => 5;
    raycaster.getMapLocalTile = (_map: unknown, x: number, y: number) => ({ x, y });
    raycaster.pickHull = pickHull;
    const map = {
        id: 1, interactionPlane: DECK_LEVEL, getRenderBaseTileX: () => 0, getRenderBaseTileY: () => 0, getLocalTileSpan: () => 104,
        getLocIdsAtLocal: (level: number, x: number, y: number) => (x !== 50 || y !== 51 ? [] : level === 0 ? [HULL, HELM] : level === DECK_LEVEL ? [HELM] : []),
        getLocTypeRotsAtLocal: () => [10, 10],
    };
    const found: any[] = [];
    raycaster.collectTileHits(map, {}, 50, 51, 50, found, undefined, undefined, DECK_LEVEL);
    return found.map((hit) => [hit.interactId, hit.hull === true]);
}

test("a ship with a menu is clicked by its hull, below its deck", () => {
    assert.deepEqual(hits(true), [[HULL, true], [HELM, false]]);
});

test("the hull of a boat with none is not clicked", () => {
    assert.deepEqual(hits(false), [[HELM, false]]);
});
