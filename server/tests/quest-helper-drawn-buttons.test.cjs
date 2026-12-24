"use strict";

// A helper that draws a box over a puzzle's button (makeWidgetOverlayHint) reaches a guide run without a client as that button.
const test = require("node:test");
const assert = require("node:assert/strict");
const { addDrawnButtons, drawnButtons } = require("../plugins/quests/questhelper/DrawnButtons.QuestHelper");

/** What the bridge records for graphics.draw(widget.getBounds()). */
const box = ({ x, y, width, height }) => ({ kind: "path", stroke: "#00ffffff", path: [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map((values, i) => ({ op: i ? "L" : "M", values })).concat({ op: "Z", values: [] }) });
const at = (widgets, id) => widgets.find((widget) => widget.id === id);

test("a box drawn on a button, or on a child of one, is read back as that button", () => {
  const widgets = addDrawnButtons([{ id: 253 << 16, modelId: 24126 }], (group) => group === 253 || group === 624);
  assert.deepEqual(at(widgets, 253 << 16).modelId, 24126, "what it had stays");
  const lever = (253 << 16) | 14, grid = (624 << 16) | 2;
  assert.deepEqual(drawnButtons([box(at(widgets, lever).bounds), box(at(widgets, lever).bounds)]), [{ kind: "drawn", id: (253 << 16) | 8 }], "the lever over the picture boxed (rsprox 242/920159)");
  assert.deepEqual(drawnButtons([box(at(widgets, grid).children[7].bounds)]), [{ kind: "drawn", id: grid, child: 7 }]);
  assert.equal(at(widgets, (588 << 16) | 3), undefined, "a shut puzzle sends nothing");
  assert.deepEqual(drawnButtons([{ kind: "text", text: "3" }, box({ x: 40, y: 60, width: 5, height: 5 })]), []);
});

test("a puzzle's children say which model they have (the bridge refuses a guide that asks and is told nothing)", () => {
  const widgets = addDrawnButtons([], (group) => group === 624 || group === 838);
  // TheForsakenTower.java, powerPuzzleVisible: WidgetModelRequirement(624, 2, 0, 36246).
  assert.equal(at(widgets, (624 << 16) | 2).children[0].modelId, 36246);
  assert.equal(at(widgets, (838 << 16) | 32).children[0].modelId, -1);
});

test("two tiles joined by an arrow are one to drag onto the other", () => {
  const squares = (838 << 16) | 32, { children } = at(addDrawnButtons([], (group) => group === 838), squares);
  const line = { kind: "path", path: [{ op: "M", values: [5, 5] }, { op: "L", values: [9, 9] }] };
  assert.deepEqual(drawnButtons([box(children[4].bounds), box(children[47].bounds), line]), [{ kind: "drag", id: squares, child: 4, to: { id: squares, child: 47 } }]);
});
