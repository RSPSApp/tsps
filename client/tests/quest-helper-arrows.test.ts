import { strict as assert } from "node:assert";
import { clearHintArrow, setHintArrowNpc } from "../game/HintArrow";
import {
    QuestHelperMinimapArrowOverlay, QuestHelperWorldArrowOverlay, minimapArrowLines, ringLine, worldArrow, worldArrowTips,
} from "../game/plugins/questhelper/QuestHelperArrows";

// RuneLite's DirectionArrow, measured by hand from drawWorldArrow / drawArrow / drawWorldArrowHead.
const cyan: [number, number, number, number] = [0, 1, 1, 1];
const [outline, outlineHead, fill, fillHead] = worldArrow(100, 100, cyan, 1);
assert.deepEqual([outline.color, outlineHead.color, fill.color, fillHead.color], [[0, 0, 0, 1], [0, 0, 0, 1], cyan, cyan], "black first, then the colour on top");
const box = (points: [number, number][]) => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
assert.deepEqual(box(outline.points), [95.5, 82.5, 104.5, 104.5], "a 13px line 9px wide with square caps");
assert.deepEqual(box(fill.points), [97, 84, 103, 103], "the colour is 3px thinner");
const round = (points: [number, number][]) => points.map(([x, y]) => [Math.round(x), Math.round(y)]);
assert.deepEqual(round(outlineHead.points), [[100, 110], [89, 95], [111, 95]], "the head points down at the target");
assert.deepEqual(round(fillHead.points), [[100, 108], [91, 97], [109, 97]], "and its coloured head is 2px smaller");
const ring = ringLine([500, 500], [500, 400], 1);
assert.deepEqual([ring.x1, ring.y1, ring.x2, ring.y2].map(Math.round), [500, 445, 500, 435], "a far target's minimap arrow sits 55-65px out, pointing away from the player");

// A flat scene seen from above: 32 device px per tile, north up, height lifts the point.
const geom: any = {
    tileHeight: () => 0,
    worldToScreen: (x: number, h: number, y: number) => [500 + (x - 3200) * 32, 500 - (y - 3200) * 32 + h * 32],
    npcModelPoints: () => [[3203, -2, 3204], [3204, -2, 3205], [3203, 0, 3205], [3204, 0, 3204]],
    locsAtTile: (x: number, y: number, plane: number) => [{ id: 500, tileX: x, tileY: y, plane, shape: 10, rotation: 0 }],
    locModelPoints: (loc: any) => [[[loc.tileX, -1, loc.tileY], [loc.tileX + 1, 0, loc.tileY + 1]]],
    npcHeight: () => 256,
};
const snapshot: any = {
    localPlayer: { x: 3200, y: 3200, plane: 0 }, plane: 0, baseX: 3152, baseY: 3152,
    npcs: [{ id: 7, index: 42, ecsIndex: 3, x: 3203, y: 3204, plane: 0, name: "Cook" }],
    objects: [{ id: 500, x: 3206, y: 3201, plane: 0, type: 10, orientation: 0 }],
    groundItems: [{ id: 1944, quantity: 1, x: 3201, y: 3202, plane: 0 }, { id: 1944, quantity: 1, x: 3202, y: 3203, plane: 0 }],
};
const tileStep: any = { targets: [{ kind: "tile", x: 3202, y: 3201, plane: 0 }] };
const tileTip = [500 + 2.5 * 32, Math.floor(500 - 1.5 * 32 - 30 / 4), 0];
assert.deepEqual(worldArrowTips(tileStep, snapshot, geom, undefined), [tileTip], "a tile step's arrow points at the tile's middle, 30 units up");
assert.deepEqual(worldArrowTips({ ...tileStep, hideWorldArrow: true }, snapshot, geom, undefined), [], "unless the step hides it");
assert.deepEqual(worldArrowTips({ targets: [{ kind: "tile", x: 3200, y: 3200, plane: 0, marked: true }] }, snapshot, geom, undefined), [], "marked tiles get no arrow");
assert.deepEqual(worldArrowTips({ targets: [{ kind: "tile", x: 3202, y: 3201, plane: 1 }] }, snapshot, geom, undefined), [], "nor does a point on another floor");

const npcStep: any = { targets: [{ kind: "npc", id: 7, x: 3210, y: 3210, plane: 0 }] };
assert.deepEqual(worldArrowTips(npcStep, snapshot, geom, undefined), [[500 + 3.5 * 32, 500 - 5 * 32 - 2 * 32, 15]], "an NPC's arrow sits 15px above its hull");
setHintArrowNpc(42);
assert.deepEqual(worldArrowTips(npcStep, snapshot, geom, undefined), [], "an NPC the game's hint arrow points at gets no second arrow");
clearHintArrow();
assert.deepEqual(worldArrowTips({ targets: [{ kind: "npc", id: 8, x: 3202, y: 3201, plane: 0 }] }, snapshot, geom, undefined), [tileTip], "with no NPC loaded it points at the step's tile");

const objectStep: any = { targets: [{ kind: "object", id: 500, x: 3206, y: 3201, plane: 0 }] };
assert.deepEqual(worldArrowTips(objectStep, snapshot, geom, undefined), [[500 + 6.5 * 32, 500 - 2 * 32 - 32, 20]], "an object's arrow sits 20px above its clickbox");
assert.deepEqual(worldArrowTips({ ...objectStep, hideWorldArrow: true }, snapshot, geom, undefined), [], "unless the step hides it");
assert.deepEqual(worldArrowTips({ targets: [{ kind: "object", id: 999, x: 3202, y: 3201, plane: 0 }] }, snapshot, geom, undefined), [], "with no object loaded there is no arrow, as ObjectStep has no tile fallback");

const itemStep: any = { targets: [{ kind: "item", ids: [1944], x: 3190, y: 3190, plane: 0 }], hideWorldArrow: true };
assert.equal(worldArrowTips(itemStep, snapshot, geom, undefined).length, 2, "an item step points at every item on the ground, hidden arrow or not");

// The minimap: 4 device px per tile, the player in the middle.
const minimap: any = { drawnAt: 0, plane: 0, scale: 1, worldToMinimap: (x: number, y: number) => [600 + (x - 3200.5) * 4, 100 - (y - 3200.5) * 4] };
const near = minimapArrowLines(tileStep, snapshot, minimap, geom, undefined);
assert.deepEqual(near, [{ x1: 608, y1: 78, x2: 608, y2: 88 }], "a near target gets an arrow pointing down at it, 8px above");
const [farLine] = minimapArrowLines({ targets: [{ kind: "tile", x: 3200, y: 3230, plane: 0 }] }, snapshot, minimap, geom, undefined);
assert.deepEqual([farLine.x1, farLine.y1, farLine.x2, farLine.y2].map(Math.round), [600, 45, 600, 35], "a target 16+ tiles away gets an arrow on the ring, pointing its way");
const [upstairs] = minimapArrowLines({ targets: [{ kind: "tile", x: 3202, y: 3201, plane: 1 }] }, snapshot, minimap, geom, undefined);
assert.deepEqual([Math.hypot(upstairs.x1 - 600, upstairs.y1 - 100), Math.hypot(upstairs.x2 - 600, upstairs.y2 - 100)].map(Math.round), [55, 65], "a target on another floor is pointed at from the ring");
assert.deepEqual(minimapArrowLines({ targets: [{ kind: "npc", id: 7 }] }, snapshot, minimap, geom, undefined), [], "a step without a point has no map point, so no minimap arrow");
assert.equal(minimapArrowLines(npcStep, snapshot, minimap, geom, undefined)[0].y2, 100 - 4 * 4 - 8, "an NPC step points at the NPC itself");
setHintArrowNpc(42);
assert.deepEqual(minimapArrowLines(npcStep, snapshot, minimap, geom, undefined), [], "unless the game's hint arrow already does");
clearHintArrow();
assert.deepEqual(worldArrowTips({ ...npcStep, hideWorldArrow: true }, snapshot, geom, undefined), [], "an NPC step can hide its world arrow");
assert.equal(minimapArrowLines({ ...npcStep, hideWorldArrow: true }, snapshot, minimap, geom, undefined).length, 1, "but hiding the world arrow keeps the minimap one");
assert.deepEqual(minimapArrowLines(objectStep, snapshot, minimap, geom, undefined), [{ x1: 624, y1: 78, x2: 624, y2: 88 }], "an object step points at the object's middle on the minimap");
// QuestPerspective.getMinimapPoint: no ring arrow across the surface/underground split.
const mapped: any = { worldMapState: { currentArea: { containsPosition: (_x: number, y: number) => y < 6400 } } };
assert.deepEqual(minimapArrowLines({ targets: [{ kind: "tile", x: 3205, y: 9600, plane: 0 }] }, snapshot, minimap, geom, mapped), [], "a dungeon target seen from the surface gets no ring arrow");
assert.equal(minimapArrowLines({ targets: [{ kind: "tile", x: 3200, y: 3230, plane: 0 }] }, snapshot, minimap, geom, mapped).length, 1, "a far surface target still does");

// Flashing: the world arrow shows for two game ticks of four; the minimap arrow too, unless its flash is off.
let render = 0;
const settings = { targetOverlayColor: 0xff00ffff, showMiniMapArrow: true, haveMinimapArrowFlash: true, showWorldMapPoint: true };
const client: any = { sceneGeometry: geom, minimapGeometry: minimap };
const source: any = { active: () => true, step: () => tileStep, snapshot: () => snapshot, client: () => client, settings: () => settings, overlayPanel: () => undefined };
const world = new QuestHelperWorldArrowOverlay(source, () => settings, () => render);
const mini = new QuestHelperMinimapArrowOverlay(source, () => settings, () => render);
minimap.drawnAt = performance.now();
const shown = () => [render = 0, 1, 2, 3].map((r) => { render = r; return [world.signature() !== "", mini.signature() !== ""]; });
assert.deepEqual(shown(), [[true, true], [true, true], [false, false], [false, false]], "both flash two ticks on, two off");
settings.haveMinimapArrowFlash = false;
assert.deepEqual(shown().map(([, m]) => m), [true, true, true, true], "the minimap arrow stays with its flash off");
settings.showWorldMapPoint = false;
assert.deepEqual(shown().map(([, m]) => m), [false, false, false, false], "and needs the world map point, as upstream's minimap arrow hangs off it");
settings.showMiniMapArrow = false;
assert.deepEqual(shown().map(([w]) => w), [false, false, false, false], "Display arrows off hides the world arrow too");
settings.showMiniMapArrow = true;
const colours: number[][] = [];
render = 0; world.signature();
world.draw({ renderer: { drawPolygon: (_: unknown, rgba: number[]) => colours.push(rgba) } } as any);
assert.deepEqual(colours, [[0, 0, 0, 1], [0, 0, 0, 1], cyan, cyan], "drawn in the target colour, cyan by default, over black");
// At UI scale 2 the lift doubles with the arrow, as RuneLite's stretched frame does: 15 game px above the hull.
const hullTop = 500 - 5 * 32 - 2 * 32;
const scaled: number[][][] = [];
source.step = () => npcStep; render = 0; world.signature();
world.draw({ overlayTextScale: () => ({ x: 2, y: 2 }), renderer: { drawPolygon: (points: number[][]) => scaled.push(points) } } as any);
assert.equal(Math.max(...scaled.flat().map(([, y]) => y)), hullTop - 10, "the NPC arrow's head ends 10px above the hull at scale 2, not inside it");
console.log("Quest Helper arrows passed");
