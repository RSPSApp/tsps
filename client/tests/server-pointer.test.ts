import assert from "node:assert/strict";

(globalThis as any).self = globalThis;
import { emitPluginMessage } from "../network/serverConnection/domain/pluginMessages";
import { clearClickCross, currentClickCross } from "../ui/ClickCross";
import { directionIndex, distanceIndex, mousePath, pathPosition } from "../ui/pointer/MousePath";
import { advanceServerPointer, handlePointerMessage, pointerShape, resetServerPointer, resolvePointerTarget, setPointerHost } from "../ui/pointer/ServerPointer";
import recorded from "../ui/pointer/mousePaths.json";

/**
 * The server pointer: a cursor the server moves along recorded human mouse paths to what it
 * clicks, with the click cross where it lands.
 */

// --- The recording: every distance has a path for each of the eight directions.
assert.deepEqual(recorded.directions, ["E", "NE", "N", "NW", "W", "SW", "S", "SE"]);
for (const byDirection of recorded.paths) {
    assert.equal(byDirection.length, 8);
    for (const paths of byDirection) assert.ok(paths.length >= 1 && paths.every((path: number[]) => path.length % 3 === 0 && path.length > 0));
}

// --- Directions are the screen's (y grows downwards); distances pick the first bucket that covers them.
assert.deepEqual([directionIndex(10, 0), directionIndex(10, -10), directionIndex(0, -10), directionIndex(-10, 0), directionIndex(0, 10), directionIndex(10, 10)], [0, 1, 2, 4, 6, 7]);
assert.deepEqual([distanceIndex(5, [12, 18, 500]), distanceIndex(13, [12, 18, 500]), distanceIndex(9000, [12, 18, 500])], [0, 1, 2]);

// --- A path starts near its start, ends on the target exactly, never goes back in time and is not a straight line.
const fixed = () => 0.5;
const from = { x: 100, y: 100 }, to = { x: 400, y: 260 };
const path = mousePath(from, to, { random: fixed });
assert.deepEqual([path.at(-1)!.x, path.at(-1)!.y], [400, 260]);
assert.ok(path.length > 20, "a recorded path has many samples");
assert.ok(path.every((point, i) => i === 0 || point.at >= path[i - 1].at));
assert.ok(path.at(-1)!.at > 250 && path.at(-1)!.at < 1200, `a human-length move (${path.at(-1)!.at} ms)`);
const offLine = (p: { x: number; y: number }) => Math.abs((to.y - from.y) * (p.x - from.x) - (to.x - from.x) * (p.y - from.y)) / Math.hypot(to.x - from.x, to.y - from.y);
assert.ok(Math.max(...path.map(offLine)) > 1, "it wanders off the straight line");
assert.ok(Math.max(...path.map(offLine)) < 150, "but not across the screen");

// --- `within` squeezes a long move into the time there is.
const squeezed = mousePath(from, to, { random: fixed, within: 200 });
assert.ok(Math.abs(squeezed.at(-1)!.at - 200) < 0.001);
assert.deepEqual(squeezed.map((p) => [p.x, p.y]), path.map((p) => [p.x, p.y]), "the same path, only faster");

// --- Between samples the cursor is on the way from one to the next.
const half = pathPosition([{ x: 10, y: 0, at: 100 }, { x: 10, y: 20, at: 200 }], { x: 0, y: 0 }, 50);
assert.deepEqual(half, { x: 5, y: 0, done: false });
assert.deepEqual(pathPosition([{ x: 10, y: 0, at: 100 }], { x: 0, y: 0 }, 100), { x: 10, y: 0, done: true });

// --- Targets: an interface component or its item slot, a world point, an NPC.
const slot = { uid: 99, _absX: 600, _absY: 300, _absWidth: 36, _absHeight: 32 };
const inventory = { uid: (149 << 16) | 0, _absX: 560, _absY: 210, _absWidth: 180, _absHeight: 250, children: [undefined, undefined, undefined, slot] };
let hidden = false;
const widgets = { getWidgetByUid: (uid: number) => (uid === inventory.uid ? inventory : undefined), isEffectivelyHidden: () => hidden };
const client = {
    inputManager: { mouseX: 50, mouseY: 60 },
    sceneGeometry: { tileHeight: () => -1, worldToScreen: (x: number, height: number, y: number) => (x < 0 ? undefined : [x * 2, y * 2 + height]) as [number, number] | undefined },
    npcEcs: { getEcsIdForServer: (index: number) => (index === 7 ? 3 : undefined), getMapId: () => (50 << 8) | 50, getX: () => 128 * 10, getY: () => 128 * 20, getLevel: () => 0 },
};
resetServerPointer(fixed);
setPointerHost({ client, widgets });
assert.deepEqual(resolvePointerTarget({ kind: "widget", uid: inventory.uid, child: 3 }), { x: 618, y: 316 }, "the middle of the item's slot");
assert.deepEqual(resolvePointerTarget({ kind: "widget", uid: inventory.uid }), { x: 650, y: 335 });
assert.equal(resolvePointerTarget({ kind: "widget", uid: 12345 }), undefined, "an interface that is not open");
assert.deepEqual(resolvePointerTarget({ kind: "tile", x: 100.5, y: 200.5, plane: 0, up: 0.5 }), { x: 201, y: 399.5 });
assert.equal(resolvePointerTarget({ kind: "tile", x: -1, y: 0, plane: 0 }), undefined, "off screen");
assert.deepEqual(resolvePointerTarget({ kind: "npc", index: 7 }), { x: (50 * 64 + 10) * 2, y: (50 * 64 + 20) * 2 - 1.5 });
assert.equal(resolvePointerTarget({ kind: "npc", index: 8 }), undefined, "an NPC this client does not see");

// --- A move starts at the player's mouse, travels over time and ends with the click cross on the target.
clearClickCross();
resetServerPointer(fixed);
emitPluginMessage({ channel: "pointer", data: { op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 }, colour: "red" } } as any);
const start = advanceServerPointer(performance.now());
assert.ok(start && Math.hypot(start.x - 50, start.y - 60) < 40, "it starts from the mouse");
resetServerPointer(fixed);
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 } }, 1000);
assert.deepEqual(advanceServerPointer(1000), { x: 50, y: 60 });
const midway = advanceServerPointer(1300)!;
assert.ok(midway.x > 60 && midway.x < 618, "part of the way there");
assert.equal(currentClickCross(1300), undefined, "no cross before it lands");
assert.deepEqual(advanceServerPointer(5000), { x: 618, y: 316 });
assert.deepEqual(currentClickCross(5000), { x: 618, y: 316, frame: 4 }, "a red cross where it landed");

// --- The next move starts where the last one ended; `within` makes it arrive in time for the click.
handlePointerMessage({ op: "move", target: { kind: "tile", x: 100.5, y: 200.5, plane: 0 }, colour: "yellow", within: 500 }, 6000);
assert.deepEqual(advanceServerPointer(6000), { x: 618, y: 316 });
assert.deepEqual(advanceServerPointer(6501), { x: 201, y: 400 });
assert.equal(currentClickCross(6501)?.frame, 0, "yellow for a walk");

// --- A target that is not on screen leaves the cursor where it is; moves never pile up.
handlePointerMessage({ op: "move", target: { kind: "npc", index: 8 } }, 7000);
assert.deepEqual(advanceServerPointer(9000), { x: 201, y: 400 });
for (let i = 0; i < 6; i++) handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 } }, 10000);
assert.deepEqual(advanceServerPointer(14000), { x: 618, y: 316 }, "six clicks at once still end on the last target soon after");

// --- A hidden interface is no target; hide takes the cursor away.
hidden = true;
assert.equal(resolvePointerTarget({ kind: "widget", uid: inventory.uid, child: 3 }), undefined);
handlePointerMessage({ op: "hide" }, 15000);
assert.equal(advanceServerPointer(15000), undefined);

// --- Sometimes, a moment after a click, the cursor wanders off near by, without a click; a new click cancels that.
hidden = false;
let roll = 0.1;
resetServerPointer(() => roll);
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 } }, 20000);
const landed = advanceServerPointer(23000)!;
clearClickCross();
roll = 0.6;
assert.deepEqual(advanceServerPointer(23100), landed, "it rests a moment first");
const wandered = advanceServerPointer(26000)!;
const strayed = Math.hypot(wandered.x - landed.x, wandered.y - landed.y);
assert.ok(strayed >= 18 && strayed <= 110, `near by (${strayed} px)`);
assert.equal(currentClickCross(26000), undefined, "a wander is not a click");
assert.deepEqual(advanceServerPointer(40000), wandered, "and it wanders once");
roll = 0.1;
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 } }, 41000);
const again = advanceServerPointer(44000)!;
handlePointerMessage({ op: "move", target: { kind: "tile", x: 100.5, y: 200.5, plane: 0 } }, 44010);
roll = 0.6;
assert.deepEqual(advanceServerPointer(50000), { x: 201, y: 400 }, "the next click wins over the wander");
assert.notDeepEqual(again, { x: 201, y: 400 });

// --- A tile outside the game view is clicked on the minimap; one inside it, in the world.
const camera = { viewportXOffset: 0, viewportYOffset: 0, viewportWidth: 500, viewportHeight: 500 };
const minimapGeometry = {
    worldToMinimap: (x: number, y: number) => (x > 5000 ? undefined : [900 + x / 100, 50 + y / 100]) as [number, number] | undefined,
    projectMarker: (x: number, _y: number) => (x > 9000 ? undefined : { x: 980, y: 60, edge: true, angle: 0 }),
};
setPointerHost({ client: { ...client, camera, minimapGeometry }, widgets });
resetServerPointer(fixed);
assert.deepEqual(resolvePointerTarget({ kind: "tile", x: 100.5, y: 200.5, plane: 0 }), { x: 201, y: 400 }, "in view: the tile itself");
assert.deepEqual(resolvePointerTarget({ kind: "tile", x: 300.5, y: 200.5, plane: 0 }), { x: 903.005, y: 52.005 }, "out of view: its place on the minimap");
assert.deepEqual(resolvePointerTarget({ kind: "tile", x: 6000, y: 200, plane: 0 }), { x: 980, y: 60 }, "beyond the minimap: its edge that way");
assert.equal(resolvePointerTarget({ kind: "tile", x: 9500, y: 200, plane: 0 }), undefined, "no minimap to click");
assert.equal(resolvePointerTarget({ kind: "tile", x: 300.5, y: 200.5, plane: 0 }, true), undefined, "something to hover is never sought on the minimap");

// --- Hover: the cursor goes and waits over what comes next, with no click; out of view it stays where it is.
clearClickCross();
handlePointerMessage({ op: "hover", target: { kind: "tile", x: 100.5, y: 200.5, plane: 0 } }, 60000);
assert.deepEqual(advanceServerPointer(63000), { x: 201, y: 400 });
assert.equal(currentClickCross(63000), undefined, "hovering is not clicking");
handlePointerMessage({ op: "hover", target: { kind: "tile", x: 300.5, y: 200.5, plane: 0 } }, 64000);
assert.deepEqual(advanceServerPointer(67000), { x: 201, y: 400 });

// --- Idle: asked to, the cursor shifts a little every few seconds while nothing is clicked; else it rests.
roll = 0.6;
resetServerPointer(() => roll);
handlePointerMessage({ op: "move", target: { kind: "tile", x: 100.5, y: 200.5, plane: 0 }, idle: true }, 70000);
const rested = advanceServerPointer(73000)!;
assert.deepEqual(rested, { x: 201, y: 400 });
assert.deepEqual(advanceServerPointer(78000), rested, "not at once");
advanceServerPointer(82000);
const shifted = advanceServerPointer(90000)!;
const shift = Math.hypot(shifted.x - rested.x, shifted.y - rested.y);
assert.ok(shift >= 8 && shift <= 70, `a small shift (${shift} px)`);
advanceServerPointer(96000);
assert.notDeepEqual(advanceServerPointer(104000), shifted, "and again later");
resetServerPointer(() => roll);
handlePointerMessage({ op: "move", target: { kind: "tile", x: 100.5, y: 200.5, plane: 0 } }, 110000);
advanceServerPointer(113000);
assert.deepEqual(advanceServerPointer(160000), { x: 201, y: 400 }, "without idle it stays put");
setPointerHost({ client, widgets });

// --- A move with an id says when the cursor has arrived, at the recorded speed: the server clicks then.
const said: any[] = [];
resetServerPointer(fixed, (data) => said.push(data));
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 }, id: 7 }, 200000);
const whole = mousePath({ x: 50, y: 60 }, { x: 618, y: 316 }, { random: fixed }).at(-1)!.at;
assert.ok(whole > 520, `a long move takes the hand's own time (${whole} ms)`);
advanceServerPointer(200000 + whole - 20);
assert.deepEqual(said, [], "not before it is there");
advanceServerPointer(200000 + whole + 1);
assert.deepEqual(said, [{ op: "arrived", id: 7 }]);
handlePointerMessage({ op: "move", target: { kind: "widget", uid: 12345 }, id: 8 }, 210000);
assert.deepEqual(said.at(-1), { op: "arrived", id: 8 }, "a target that cannot be gone to answers at once");
for (const id of [9, 10, 11, 12]) handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 }, id }, 220000);
advanceServerPointer(230000);
assert.deepEqual(said.slice(2).map((data) => data.id).sort((a, b) => a - b), [9, 10, 11, 12], "dropped or made, every move answers");

// --- An inventory slot behind another side tab: the cursor clicks the Inventory tab, which opens, then the slot.
const button = { uid: (161 << 16) | 62, actions: ["Inventory"], _absX: 1100, _absY: 380, _absWidth: 40, _absHeight: 40 };
const undrawn = { uid: 98, x: 100, y: 44, width: 36, height: 32 };
let tab = 1;
const opened: number[] = [];
const tabbed = {
    client: { ...client, varManager: { getVarcInt: () => tab }, switchToTab: (next: number) => { tab = next; opened.push(next); } },
    widgets: {
        rootInterface: 161,
        getWidgetByUid: (uid: number) => (uid === button.uid ? button : uid === inventory.uid ? { ...inventory, children: Object.assign([], { 3: slot, 27: undrawn }) } : undefined),
        isEffectivelyHidden: (uid: number) => uid === inventory.uid && tab !== 3,
    },
};
said.length = 0;
resetServerPointer(fixed, (data) => said.push(data));
setPointerHost(tabbed);
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 }, within: 500, id: 20 }, 300000);
advanceServerPointer(300400);
assert.deepEqual(opened, [], "the tab opens when the cursor gets to it");
assert.deepEqual(advanceServerPointer(300501), { x: 1120, y: 400 }, "on the Inventory tab");
assert.deepEqual([opened, said], [[3], []], "opened; the slot's click still waits");
advanceServerPointer(300700);
assert.deepEqual(advanceServerPointer(301300), { x: 618, y: 316 }, "then the slot");
assert.deepEqual(said, [{ op: "arrived", id: 20 }]);
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 } }, 302000);
advanceServerPointer(305000);
assert.deepEqual(opened, [3], "an open tab is left alone");
assert.deepEqual(resolvePointerTarget({ kind: "widget", uid: inventory.uid, child: 27 }), { x: 678, y: 270 }, "a slot not drawn yet: its place in the inventory");
tab = 1;
handlePointerMessage({ op: "move", target: { kind: "widget", uid: inventory.uid, child: 3 } }, 310000);
handlePointerMessage({ op: "hide" }, 310050);
advanceServerPointer(315000);
assert.deepEqual(opened, [3], "a run that ends on the way opens nothing");
setPointerHost({ client, widgets });

// --- The arrow's tip is the cursor position, scaled with the interface.
assert.deepEqual(pointerShape({ x: 10, y: 20 }, { x: 2, y: 2 }, { x: 2, y: 2 })[0], [20, 40]);
assert.deepEqual(pointerShape({ x: 10, y: 20 }, { x: 2, y: 2 }, { x: 2, y: 2 })[1], [20, 70]);
console.log("server pointer ok");
