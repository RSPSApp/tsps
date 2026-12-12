import assert from "node:assert/strict";
import { MapManager } from "../game/MapManager";
import { getMapSquareId } from "../rs/map/MapFileIndex";

function square(id: number, bytes: number) {
    return {
        mapX: id >> 8,
        mapY: id & 0xff,
        geometryGpuBytes: bytes,
        deleted: false,
        canRender: () => true,
        delete() { this.deleted = true; },
    };
}

const manager = new MapManager(1, () => {});
const nearId = getMapSquareId(10, 10);
const farId = getMapSquareId(20, 10);
const gridId = getMapSquareId(11, 10);
const near = square(nearId, 80);
const far = square(farId, 80);
const visible = square(gridId, 80);
for (const map of [near, far, visible]) manager.mapSquares.set(getMapSquareId(map.mapX, map.mapY), map as any);
(manager as any).gridMapIdSet = new Set([gridId]);
(manager as any).viewX = 10 * 64 + 32;
(manager as any).viewZ = 10 * 64 + 32;
(manager as any).lastGeometryTrimAt = performance.now() - 5_000;
manager.setMaxResidentGeometryBytes(200);

(manager as any).trimGeometryBudget();
assert.equal(manager.mapSquares.has(nearId), true, "the nearer warm square stays");
assert.equal(manager.mapSquares.has(farId), false, "the farther warm square is evicted");
assert.equal(manager.mapSquares.has(gridId), true, "target-grid geometry is never evicted");
assert.equal((far as any).deleted, true, "eviction calls delete");

const tight = new MapManager(1, () => {});
const onlyVisible = square(getMapSquareId(12, 12), 999);
tight.mapSquares.set(getMapSquareId(12, 12), onlyVisible as any);
(tight as any).gridMapIdSet = new Set([getMapSquareId(12, 12)]);
tight.setMaxResidentGeometryBytes(10);
(tight as any).lastGeometryTrimAt = performance.now() - 5_000;
(tight as any).trimGeometryBudget();
assert.equal(tight.mapSquares.size, 1, "visible geometry survives a ceiling it cannot fit under");

console.log("map geometry budget: warm squares evicted farthest-first, visible/target squares kept");
