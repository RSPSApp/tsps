import assert from "node:assert/strict";

// PicoGL expects a browser global when SceneRaycaster imports WebGLMapSquare.
(globalThis as any).self = globalThis;
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");

// A finite fog height (HD's default, Distant World's ring) draws circular fog of radius fogEnd
// (shaders/includes/fog.glsl). The hover cutoff used the unlimited-height rounded square, so
// scenery in the square's corners stayed hoverable under full fog.
const PLAYER = { x: 3200, y: 3200 };
const DRAW = 25;
const CORNER = { tileX: 3219, tileY: 3219 }; // about 27 tiles away diagonally, inside the square
const EDGE = { tileX: 3222, tileY: 3200 }; // 22 tiles along an axis, inside both
const DECK = { tileX: 9000, tileY: 9000 }; // another boat's deck tile, drawn at the corner

function hover(fogShape?: { fogEnd: number; fogHeight: number; fogBaseHeight: number }, y = 0, tiles = [CORNER, EDGE]) {
    const picker = new SceneRaycaster(
        { visibleMapCount: 0, visibleMaps: [] },
        {
            renderDistance: DRAW,
            clientPlugins: { gpuSettings: () => undefined, hdEnabled: () => false },
            controlledPlayerServerId: 1,
            playerEcs: {
                size: () => 0,
                getIndexForServerId: () => 0,
                getX: () => PLAYER.x * 128 + 64,
                getY: () => PLAYER.y * 128 + 64,
                getWorldViewId: () => -1,
            },
            worldViewManager: {
                isWorldEntityTile: (x: number) => x >= 9000,
                findWorldViewAt: () => ({ id: 5, isTopLevel: () => false }),
            },
        },
    );
    if (fogShape) picker.fogShapeProvider = () => fogShape;
    picker.deckToWorldProvider = () => ({ x: CORNER.tileX * 128 + 64, y: CORNER.tileY * 128 + 64 });
    // Straight down from 10 tiles up: a hit's t puts it at height y.
    picker.collectDeckNpcHits = (_ray: unknown, _max: number, hits: any[]) => {
        for (const tile of tiles) hits.push({ ...tile, t: 10 + y, interactType: 1 });
    };
    return picker
        .raycast({ origin: [PLAYER.x + 0.5, -10, PLAYER.y + 0.5], direction: [0, 1, 0] })
        .map((hit: any) => `${hit.tileX},${hit.tileY}`);
}

const corner = `${CORNER.tileX},${CORNER.tileY}`;
const edge = `${EDGE.tileX},${EDGE.tileY}`;

assert.deepEqual(hover().sort(), [corner, edge].sort(), "unlimited-height fog: the rounded square keeps the corner");
assert.deepEqual(
    hover({ fogEnd: DRAW, fogHeight: 0, fogBaseHeight: 0 }).sort(),
    [corner, edge].sort(),
    "a fog height of 0 is the stock square",
);
assert.deepEqual(hover({ fogEnd: DRAW, fogHeight: 16, fogBaseHeight: 0 }), [edge], "the ring fogs the corner fully");
assert.deepEqual(
    hover({ fogEnd: DRAW, fogHeight: 16, fogBaseHeight: 0 }, -12).sort(),
    [corner, edge].sort(),
    "above the ring's full fog (60% of its height) the corner is still drawn",
);
// Boat decks are never fogged in any shader (isWorldEntityDraw), so a deck drawn beyond the ring
// is still hoverable; an ordinary tile at the same spot is not.
const deck = `${DECK.tileX},${DECK.tileY}`;
assert.deepEqual(
    hover({ fogEnd: DRAW, fogHeight: 16, fogBaseHeight: 0 }, 0, [DECK, CORNER]),
    [deck],
    "the ring keeps another boat's deck drawn beyond it",
);
assert.deepEqual(hover(undefined, 0, [DECK]), [deck], "the square keeps that deck too");
console.log("scene-raycaster-fog-ring: ok");
