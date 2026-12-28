import assert from "node:assert/strict";
import test from "node:test";

import { Opcodes } from "../rs/cs2/Opcodes";
import {
    getWorldMapMenuEntriesAt,
    updateWorldMapIconHover,
    type WorldMapIconDeps,
} from "../game/worldMap/WorldMapIconInteraction";

/** The map drawn at (100, 50), 400 by 300, with an icon inside it and one cut off by its right edge. */
function setUp() {
    const ran: Array<[event: string, element: number]> = [];
    const names: Record<number, string> = { [15 - 512]: "enter", [16 - 512]: "leave", [17 - 512]: "over" };
    const icon = (elementId: number, x0: number) =>
        ({ elementId, category: 0, coord1: elementId, coord2: 0, x0, y0: 100, x1: x0 + 30, y1: 115 });
    const state: any = {
        worldMapState: { currentEvent: undefined, setCurrentEvent(event: unknown) { this.currentEvent = event; } },
        worldMapViewport: {
            x: 100, y: 50, width: 400, height: 300, displayX: 0, displayY: 0, pixelsPerTileX: 1, pixelsPerTileY: 1,
        },
        renderedWorldMapIcons: [icon(1, 200), icon(2, 490)],
        hoveredWorldMapIcons: new Map(),
    };
    const deps: WorldMapIconDeps = {
        loadClientScriptIfExists: (id) => names[id]
            ? { id, instructions: [Opcodes.WORLDMAP_ELEMENT], intOperands: [0] } as any : null,
        loadMapElement: () => ({ ops: ["Focus on"], targetName: "Somewhere" }),
        runCs2Script: (script) => ran.push([names[script.id], state.worldMapState.currentEvent.element]),
        invalidateAllWidgets: () => {},
    };
    return {
        state,
        hover: (x: number, y: number) => {
            ran.length = 0;
            updateWorldMapIconHover(state, deps, x, y);
            return ran.slice();
        },
        options: (x: number, y: number) => getWorldMapMenuEntriesAt(state, deps, x, y).map((entry) => entry.option),
    };
}

test("an icon on the map gets its tooltip", () => {
    const map = setUp();
    assert.deepEqual(map.hover(210, 105), [["enter", 1]]);
    assert.deepEqual(map.hover(211, 105), [["over", 1]]);
    assert.deepEqual(map.options(210, 105), ["Focus on", "Cancel"]);
    assert.deepEqual(map.hover(495, 105), [["enter", 2], ["leave", 1]], "the visible part of a cut-off icon");
});

test("the part of an icon beyond the map's edge has no tooltip and no menu", () => {
    const map = setUp();
    assert.deepEqual(map.hover(499, 105), [["enter", 2]]);
    assert.deepEqual(map.hover(500, 105), [["leave", 2]], "leaving the map ends the tooltip");
    assert.deepEqual(map.hover(510, 105), []);
    assert.deepEqual(map.options(510, 105), []);
});

test("no map drawn, no tooltip", () => {
    const map = setUp();
    map.state.worldMapViewport = undefined;
    assert.deepEqual(map.hover(210, 105), []);
});
