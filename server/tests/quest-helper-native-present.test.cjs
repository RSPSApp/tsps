const assert = require("node:assert/strict");
const { test } = require("node:test");
const { present } = require("../plugins/quests/questhelper/native/Present.js");

const ref = ref => ({ ref });
const graph = {
  name: "Example", sourceCommit: "abc", panels: [ref(6)], items: [ref(2)],
  nodes: [
    { type: "steps.NpcStep", text: ["Talk."], npcID: 7, alternateNpcIDs: [8, 7, -1],
      maxRoamRange: 48, definedPoint: ref(1), widgetsToHighlight: [ref(3)] },
    { type: "steps.tools.DefinedPoint", worldPoint: [3212, 3246, 0] },
    { type: "requirements.item.ItemRequirement", name: "Coins", id: 995, alternateItems: [8890],
      quantity: 2, highlightInInventory: true },
    { type: "steps.widget.WidgetHighlight", interfaceID: 19660816, childChildId: -1,
      checkChildren: true, itemIdRequirement: 1925 },
    { type: "steps.choice.DialogChoiceSteps", choices: [ref(5)] },
    { type: "steps.choice.DialogChoiceStep", groupId: 219, childId: 1, choice: "Yes.", shouldNumber: true },
    { type: "panel.PanelDetails", header: "Start", steps: [ref(0), ref(8)], requirements: [ref(2)] },
    { type: "steps.ConditionalStep", choices: ref(4), requirements: [ref(2)] },
    { type: "steps.ItemStep", text: ["Take."], substeps: [ref(9)], requirements: [ref(2)], choices: ref(4) },
    { type: "steps.ObjectStep", objectID: 20, alternateObjectIDs: [21], markedTiles: [ref(1)] },
  ],
};
const request = { session: "s", sequence: 1, questKey: "example", snapshot: { inventory: [{ id: 8890, quantity: 2 }] } };

test("selected NPC inherits parent choices and inventory hints, highlights its own shop widget and panel", () => {
  const { activeStep, sections, panels } = present(graph, 0, request, { path: [7, 0] });
  assert.deepEqual(activeStep.mapPoint, { x: 3212, y: 3246, plane: 0 });
  assert.deepEqual(activeStep.targets, [{ kind: "npc", ...activeStep.mapPoint, id: 7, ids: [7, 8], roam: 48 }]);
  assert.deepEqual(activeStep.choiceRules, [{ groupId: 219, childId: 1, number: true, text: "Yes." }]);
  assert.deepEqual(activeStep.inventoryHighlights, [995, 8890]);
  assert.equal(activeStep.widgetHighlights[0].itemId, 1925);
  assert.deepEqual(panels, [{ title: "Start", text: ["Talk.", "Take."] }]);
  assert.deepEqual(sections[0].steps.map(s => s.active), [true, false]);
  assert.equal(sections[0].requirements[0].met, true);
});

test("item and object targets keep distinct protocol shapes and unsupported steps defer", () => {
  const item = present(graph, 8, { ...request, snapshot: { inventory: [] } }).activeStep;
  assert.deepEqual(item.targets, [{ kind: "item", ids: [995, 8890] }]);
  assert.equal(item.requirements[0].met, false);
  assert.deepEqual(item.dialogueChoices, [{ text: "Yes." }]);
  const object = present(graph, 9, request);
  assert.equal(object.sections[0].steps[1].active, true);
  assert.deepEqual(object.activeStep.targets, [
    { kind: "object", id: 20, ids: [20, 21] },
    { kind: "tile", marked: true, x: 3212, y: 3246, plane: 0 },
  ]);
  assert.equal(present(graph, 7, request), undefined);
});

test("floating panel includes the current step and colours the inherited requirement", () => {
  const panel = inventory => present(graph, 0, { ...request, snapshot: { inventory } }, { path: [7, 0] }).overlayPanel;
  const lines = panel([]);
  assert.deepEqual(lines.map(line => line.left), ["Example", "", "Talk.", "Requirements:", "2 x Coins"]);
  assert.equal(lines.at(-1).state, "fail");
  assert.equal(panel(request.snapshot.inventory).at(-1).state, "pass");
});
