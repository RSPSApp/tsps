import assert from "node:assert/strict";

(globalThis as any).self = globalThis;
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");

// Ratcatchers mansion's window (1823) has only a type-4 model, but its corner
// placements use shape 8. Picking must use the same models and offsets as rendering.
const windowType = { id: 1823, sizeX: 1, sizeY: 1, isInteractive: 0 };
const wallType = { id: 10339, decorDisplacement: 21 };
for (let level = 0; level < 4; level++) {
    for (const wallPresent of [false, true]) {
        for (let shape = 4; shape <= 8; shape++) {
            for (let rotation = 0; rotation < 4; rotation++) {
                for (const faceDistances of [[3, 2], [undefined, 2], [3, undefined], [undefined, undefined]]) {
                    const packed = shape | (rotation << 6);
                    const picker = new SceneRaycaster({}, {
                        locTypeLoader: { load: (id: number) => id === 1823 ? windowType : wallType },
                        groundItems: { getStacksAt: () => undefined },
                    });
                    picker.getResolvedLocType = (id: number) => id === 1823 ? windowType : undefined;
                    // The editor deliberately includes scenery without menu actions.
                    picker.isLocTypeInteractive = () => true;
                    picker.sampleHeightAt = (_x: number, _z: number, plane: number) => {
                        assert.equal(plane, level);
                        return -level * 3;
                    };
                    picker.animatedLocAt = () => undefined;
                    picker.getMapLocalTile = (_map: unknown, x: number, y: number) => ({ x: x - 2816, y: y - 5056 });
                    const map = {
                        id: 11343, interactionPlane: -1,
                        getRenderBaseTileX: () => 2816, getRenderBaseTileY: () => 5056,
                        getLocalTileSpan: () => 64,
                        getLocIdsAtLocal: (plane: number, x: number, y: number) =>
                            plane === level && x === 15 && y === 29 ? (wallPresent ? [10339, 1823] : [1823]) : [],
                        getLocTypeRotsAtLocal: () => wallPresent ? [rotation << 6, packed] : [packed],
                    };
                    const calls: number[][] = [];
                    picker.intersectLocModel = (_ray: unknown, _max: number, _loc: unknown,
                        type: number, turn: number, x: number, z: number, height: number) => {
                        assert.equal(height, -level * 3);
                        calls.push([type, turn, x, z]);
                        // Match a definition that cannot load models of types 5..8.
                        return type === 4 ? faceDistances[calls.length - 1] : undefined;
                    };
                    const hits: any[] = [];
                    picker.collectTileHits(map, {}, 2831, 5085, 50, hits, undefined, undefined, level);
                    const diagonal = shape === 6 || shape === 8;
                    const displacement = shape === 5 ? (wallPresent ? 21 : 16) :
                        diagonal ? (wallPresent ? 10 : 8) : 0;
                    const x = 2831 * 128 + 64 + displacement * (diagonal ? [1, -1, -1, 1] : [1, 0, -1, 0])[rotation];
                    const z = 5085 * 128 + 64 + displacement * (diagonal ? [-1, -1, 1, 1] : [0, -1, 0, 1])[rotation];
                    const turn = shape <= 5 ? rotation : shape === 7 ? ((rotation + 2) & 3) + 4 : rotation + 4;
                    const expected = [[4, turn, x, z]];
                    // SceneLocs draws the opposite face without the first face's offset.
                    if (shape === 8) expected.push([4, ((rotation + 2) & 3) + 4, 2831 * 128 + 64, 5085 * 128 + 64]);
                    assert.deepEqual(calls, expected, `shape ${shape}, rotation ${rotation}, wall ${wallPresent}`);
                    const distances = faceDistances.slice(0, shape === 8 ? 2 : 1).filter((t): t is number => t !== undefined);
                    assert.equal(hits.length, distances.length ? 1 : 0);
                    if (hits.length) {
                        assert.equal(hits[0].t, Math.min(...distances));
                        assert.equal(hits[0].interactId, 1823);
                        assert.equal(hits[0].locLevel, level);
                        assert.equal(hits[0].locTypeRot, packed, "retain the placed shape for editor operations");
                    }
                }
            }
        }
    }
}
console.log("Wall decoration picking matches rendered faces, rotations and offsets");
