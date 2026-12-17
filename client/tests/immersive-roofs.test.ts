import "./browser-self";
import assert from "node:assert/strict";
import { ImmersiveRoofsPlugin } from "../game/plugins/immersiveroofs/ImmersiveRoofsPlugin";
import { findCutawayTiles } from "../game/plugins/immersiveroofs/RoofFootprints";
import type { RoofTile } from "../game/roof/RoofVisibility";
import { TILE_FLAG_UNDER_ROOF } from "../game/scene/TileRenderFlags";
import { RoofCutaway, roofRangeVisible } from "../render/RoofCutaway";
import { newDrawRange } from "../render/DrawRange";
import { computeFrameRoofPlaneLimit } from "../render/render/camera/roof";

const flag = TILE_FLAG_UNDER_ROOF;
const tiles = new Set(["63,10,0", "64,10,0", "64,11,0", "66,10,0", "65,12,0", "64,11,1", "64,12,1", "70,10,1"]);
const tileFlags = (x: number, y: number, plane: number) => tiles.has(`${x},${y},${plane}`) ? flag : 0;
const find = (playerTile?: RoofTile, hover?: RoofTile, playerPlane = 0) =>
    findCutawayTiles({ playerTile, playerPlane, hoverTile: () => hover, tileFlags, columnGeometryAt: () => ({ surfacePlanes: 0, attachmentPlanes: 0 }) });
const plugin = new ImmersiveRoofsPlugin();
const openSky = { playerPlane: 0, hoverTile: () => undefined, tileFlags, columnGeometryAt: () => ({ surfacePlanes: 0, attachmentPlanes: 0 }) };
assert.equal(plugin.roofCutaway(openSky), undefined, "a disabled plugin leaves stock roof handling active");
assert.equal(plugin.roofCutawayEnabled(), false, "stock geometry is the default");
plugin.setEnabledState(true);
assert.equal(plugin.roofCutawayEnabled(), true, "enabling the plugin requests per-tile geometry");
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
    columnGeometryAt: (x, y) => ({ surfacePlanes: x === eaves.x && y === eaves.y ? 2 : 0, attachmentPlanes: 0 }),
}), [...find(a), eaves], "an eave can select its building and hides with the rest of the roof");

// Edgeville jail uses indoor flags on the room, but its plane-1 walls and
// plane-2 battlements are anchored on the surrounding tiles, with no roof locs.
const jailInside = (x: number, y: number) => x >= 3107 && x <= 3111 && y >= 3511 && y <= 3517;
const jailBoundary = (x: number, y: number) =>
    (x === 3112 && y >= 3510 && y <= 3518) ||
    ((y === 3510 || y === 3518) && x >= 3107 && x <= 3111) ||
    (x === 3106 && (y === 3511 || y === 3517));
const jail = {
    ...openSky,
    playerTile: { x: 3109, y: 3514, plane: 0 },
    tileFlags: (x: number, y: number, plane: number) => plane === 0 && jailInside(x, y) ? flag : 0,
    columnGeometryAt: (x: number, y: number) => ({
        surfacePlanes: jailInside(x, y) ? 6 : 0, attachmentPlanes: jailBoundary(x, y) ? 6 : 0,
    }),
};
const jailCutaway = findCutawayTiles(jail);
for (let x = 3106; x <= 3112; x++) for (let y = 3510; y <= 3518; y++) {
    if (jailInside(x, y) || jailBoundary(x, y)) {
        assert.ok(jailCutaway.some(tile => tile.x === x && tile.y === y && tile.plane === 0),
            `hide upper floors and their walls at ${x},${y}`);
    }
}
assert.ok(!jailCutaway.some(tile => tile.x === 3113),
    "leave unrelated geometry beyond the building visible");
const hoveredJail = findCutawayTiles({
    ...jail,
    playerTile: undefined,
    hoverTile: () => ({ x: 3112, y: 3514, plane: 2 }),
});
assert.deepEqual(new Set(hoveredJail.map(tile => JSON.stringify(tile))),
    new Set(jailCutaway.map(tile => JSON.stringify(tile))), "hovering an upper perimeter wall opens the entire jail");

// Multiple storeys may project several tiles beyond the footprint below.
// Only connected surfaces can grow the cutaway; walls are attached afterwards.
const projecting = {
    ...openSky,
    playerTile: { x: 0, y: 0, plane: 0 },
    tileFlags: (x: number, y: number, plane: number) =>
        y === 0 && ((plane === 0 && (x === 0 || x === 8)) || (plane === 1 && x >= 1 && x <= 3)) ? flag : 0,
    columnGeometryAt: (x: number, y: number) => ({
        surfacePlanes: y === 0 ? (x >= 0 && x <= 3 ? 2 : 0) | (x >= 3 && x <= 6 ? 4 : 0) |
            (x === 8 ? 4 : 0) : 0,
        attachmentPlanes: x === 5 && y >= 1 && y <= 3 ? 4 : 0,
    }),
};
const selected = findCutawayTiles(projecting);
const has = (tiles: RoofTile[], x: number, y: number, plane = 0) =>
    tiles.some(tile => tile.x === x && tile.y === y && tile.plane === plane);
assert.ok(has(selected, 6, 0), "follow the overlapping upper floors beyond the lower footprint");
assert.ok(has(selected, 5, 1), "hide attachments on the remote upper floor");
assert.ok(!has(selected, 5, 2), "an attachment cannot pull in a chain of unrelated scenery");
assert.ok(!has(selected, 8, 0), "a separate building remains visible");
assert.deepEqual(new Set(findCutawayTiles({ ...projecting, playerTile: undefined,
    hoverTile: () => ({ x: 6, y: 0, plane: 2 }) }).map(tile => JSON.stringify(tile))),
    new Set(selected.map(tile => JSON.stringify(tile))), "hovering a projecting upper surface finds the building below");
const upstairs = findCutawayTiles({ ...projecting, playerTile: { x: 2, y: 0, plane: 1 }, playerPlane: 1,
    hoverTile: () => ({ x: 0, y: 0, plane: 0 }) });
assert.ok(!upstairs.some(tile => tile.plane === 0), "hovering the lower storey must preserve the player's own floor");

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

// Both renderers use selectRoofCutaway before applying their stock roof limit.
// A native Hide roofs preference must take precedence over the plugin.
let hookCalls = 0;
const roofHost: any = {
    maxLevel: 3,
    mapManager: manager,
    roofCutaway: cutaway,
    getPlayerTileXY: () => a,
    getCameraTileXY: () => a,
    getPlayerBasePlane: () => 0,
    getPlayerRawPlane: () => 0,
    getControlledPlayerWorldViewId: () => -1,
    getCameraPitchRs: () => 350,
    getRoofTargetTile: () => a,
    osrsClient: {
        isLoggedIn: () => true,
        getCameraTargetPosition: () => undefined,
        roofsHidden: false,
        clientPlugins: { roofCutaway: () => { hookCalls++; return plugin.roofCutaway(openSky); } },
    },
};
assert.equal(computeFrameRoofPlaneLimit(roofHost), 3);
assert.equal(hookCalls, 1);
cutaway.update(manager, find(a));
roofHost.osrsClient.roofsHidden = true;
assert.equal(computeFrameRoofPlaneLimit(roofHost), 0, "Hide roofs keeps the stock plane cutoff even with the plugin on");
assert.equal(hookCalls, 1, "the plugin is bypassed when Hide roofs is on");
assert.equal(cutaway.getMask(left), undefined, "the stock setting clears the previous local mask");
roofHost.osrsClient.roofsHidden = false;
assert.equal(computeFrameRoofPlaneLimit(roofHost), 3, "turning the native setting off restores the plugin");

// Immersive Roofs receives the same logical plane as stock roof culling, even
// when the height/render-plane helper has promoted the player onto a bridge.
roofHost.getPlayerRawPlane = () => 1;
roofHost.getPlayerBasePlane = () => 2;
roofHost.osrsClient.controlledPlayerServerId = 1;
roofHost.osrsClient.playerEcs = {
    getIndexForServerId: () => 0, getX: () => a.x * 128 + 64, getY: () => a.y * 128 + 64,
    getLevel: () => 1, getWorldViewId: () => -1,
};
roofHost.osrsClient.clientPlugins.roofCutaway = (context: any) => {
    assert.equal(context.playerTile.plane, 1);
    assert.equal(context.playerPlane, 1);
    return [];
};
assert.equal(computeFrameRoofPlaneLimit(roofHost), 3);

console.log("immersive roofs: ok");
