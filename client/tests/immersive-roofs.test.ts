import assert from "node:assert/strict";
import { ImmersiveRoofsPlugin } from "../game/plugins/immersiveroofs/ImmersiveRoofsPlugin";
import { findCutawayTiles } from "../game/plugins/immersiveroofs/RoofFootprints";
import type { RoofTile } from "../game/roof/RoofVisibility";
import { TILE_FLAG_UNDER_ROOF } from "../game/scene/TileRenderFlags";
import { RoofCutaway, roofRangeVisible } from "../render/RoofCutaway";
import { newDrawRange } from "../render/DrawRange";

const flag = TILE_FLAG_UNDER_ROOF;
const tiles = new Set(["63,10,0", "64,10,0", "64,11,0", "66,10,0", "65,12,0", "64,11,1", "64,12,1", "70,10,1"]);
const tileFlags = (x: number, y: number, plane: number) => tiles.has(`${x},${y},${plane}`) ? flag : 0;
const find = (playerTile?: RoofTile, hover?: RoofTile, playerPlane = 0) =>
    findCutawayTiles({ playerTile, playerPlane, hoverTile: () => hover, tileFlags, roofModelAt: () => false });
const plugin = new ImmersiveRoofsPlugin();
const openSky = { playerPlane: 0, hoverTile: () => undefined, tileFlags, roofModelAt: () => false };
assert.equal(plugin.roofCutaway(openSky), undefined, "a disabled plugin leaves stock roof handling active");
plugin.setEnabledState(true);
assert.deepEqual(plugin.roofCutaway(openSky), [], "an enabled plugin overrides stock hiding in open sky");

const a = { x: 63, y: 10, plane: 0 };
const b = { x: 66, y: 10, plane: 0 };

assert.deepEqual(find(), [], "outside and off scene leaves every roof visible");
assert.deepEqual(find(a), [a, { x: 64, y: 10, plane: 0 }, { x: 64, y: 11, plane: 0 }],
    "a roof crosses a square seam but stops at open tiles and diagonal neighbours");
assert.deepEqual(find(undefined, { ...b, plane: 1 }), [b], "hovering the upper geometry hides its roof");
assert.deepEqual(new Set(find(a, { ...b, plane: 1 })), new Set([...find(a), b]),
    "the player and cursor may uncover two different buildings");
assert.deepEqual(find(a, { ...a, plane: 1 }), find(a), "the same roof is selected only once");
assert.deepEqual(find({ x: 64, y: 11, plane: 1 }), [
    { x: 64, y: 11, plane: 1 }, { x: 64, y: 12, plane: 1 },
], "standing upstairs preserves that storey's floor");
assert.deepEqual(find(undefined, { x: 70, y: 10, plane: 2 }), [{ x: 70, y: 10, plane: 1 }],
    "hover skips an uncovered lower storey");

assert.deepEqual(find(undefined, { ...b, plane: 1 }, 1), [b],
    "hovering a lower building from upstairs still uncovers its ground floor");

const eaves = { x: 63, y: 9, plane: 0 };
assert.deepEqual(findCutawayTiles({
    ...openSky,
    hoverTile: () => eaves,
    roofModelAt: (x, y) => x === eaves.x && y === eaves.y,
}), [...find(a), eaves], "an eave can select its building and hides with the rest of the roof");

const map = (mapX: number) => ({
    mapX, mapY: 0, canRender: () => true, delete() {},
});
const left = map(0);
const right = map(1);
const manager = {
    getMapForWorldTile: (x: number) => x < 64 ? left : right,
} as any;
const cutaway = new RoofCutaway<typeof left>();
cutaway.update(manager, find(a, { ...b, plane: 1 }));
assert.equal(cutaway.getMask(left)?.planes[10 * 64 + 63], 1);
assert.equal(cutaway.getMask(right)?.planes[10 * 64], 1);
assert.equal(cutaway.getMask(right)?.planes[10 * 64 + 2], 1);
assert.equal(cutaway.getMask(right)?.planes[10 * 64 + 1], 0);

const range = newDrawRange(0, 18);
range.roofTile = [0, 10];
const neighbour = newDrawRange(72, 24);
neighbour.roofTile = [1, 10];
const hidden = cutaway.getMask(right);
assert.equal(roofRangeVisible(range, 0, 3, hidden), true, "keep the floor and walls below the roof");
assert.equal(roofRangeVisible(range, 1, 3, hidden), false, "skip the complete selected upper-plane range");
assert.equal(roofRangeVisible(neighbour, 1, 3, hidden), true, "keep the neighbouring roof range");
assert.equal(roofRangeVisible(neighbour, 1, 0, hidden), false, "stock plane cutoff remains authoritative");

const revision = cutaway.revision;
cutaway.update(manager, find(a, { ...b, plane: 1 }));
assert.equal(cutaway.revision, revision, "a stationary cutaway keeps its shadow revision");
cutaway.update(manager, find(a));
assert.equal(cutaway.getMask(right)?.planes[10 * 64 + 2], 0, "the hovered roof returns when the pointer leaves");
cutaway.update(manager, undefined);
assert.equal(cutaway.getMask(left), undefined);
assert.equal(cutaway.getMask(right), undefined);

console.log("immersive roofs: ok");
