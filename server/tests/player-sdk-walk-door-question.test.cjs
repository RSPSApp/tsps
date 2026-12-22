// Run from server/: node --test tests/player-sdk-walk-door-question.test.cjs
//
// A door or gate whose click asks a question: the Tree Gnome Stronghold's main gate, where Femi asks a first-time visitor
// to lift her boxes (GrandTree.Quest femiAtGate, on `stronghold-gate:enter`) and keeps the gate shut until she is answered.
// walkTo closed her question and clicked again, then gave the gate up and looked for another way (a 37 Agility shortcut
// that needs the quest). With `stopOnQuestion`, the walk stops with the question, as a transport's question already does
// (`dialogue`); the script answers it and walks on. Without it, walkTo is unchanged.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const OUTSIDE = [2461, 3378, 0];
const INSIDE = { x: 2461, y: 3390 };
// The gate's own inside tile (areas/GrandTree GATE_NORTH_ROW): where its plugin sets the player down. walkTo itself does not
// get there yet: the planner takes this wide gate for a plain door, counts it crossed on the near side and walks back to it
// while the gate's plugin is still walking the player through (a separate fix). So the answered gate is clicked as a player does.
const THROUGH = { x: 2461, y: 3385 };
const GATE = { id: 190, x: 2459, y: 3383 };

test("walkTo with stopOnQuestion stops at Femi's question; answered, the gate lets the player through", async (t) => {
  const bot = await scenario(t, { at: OUTSIDE });
  const { result } = await bot.run(async (sdk) => {
    const asked = await sdk.client.actions.walkTo(INSIDE.x, INSIDE.y, 0, { stopOnQuestion: true, timeoutTicks: 120 });
    const answered = await sdk.client.actions.navigateDialog(["Okay then."], { timeoutTicks: 40 });
    // Her boxes: the player is walked to them and its clicks are dropped while it lifts them (Scenes.GrandTree femiBoxes,
    // 9 ticks), then she thanks it again. A player waits for that, as the script does.
    await sdk.client.actions.waitForTicks(12);
    await sdk.client.actions.navigateDialog([], { timeoutTicks: 20 });
    sdk.client.write.interactLoc(GATE.x, GATE.y, GATE.id, "Open");
    const through = await sdk.client.actions.waitForCondition(() => sdk.client.read.getPlayer().y >= THROUGH.y, 30).then(() => true, () => false);
    const me = sdk.client.read.getPlayer();
    return { asked, answered: answered.success, through, dialog: sdk.client.read.getDialog(), at: { x: me.x, y: me.y } };
  }, { maxTicks: 400 });
  assert.equal(result.asked.success, false);
  assert.equal(result.asked.reason, "dialogue", JSON.stringify(result.asked).slice(0, 300));
  assert.match(result.asked.message, /asks a question: answer it, then walk on/);
  assert.ok(result.asked.dialog.options.includes("Okay then."), JSON.stringify(result.asked.dialog));
  assert.ok(result.answered);
  assert.ok(result.through, "answered, the gate lets the player through: " + JSON.stringify(result));
  assert.equal(result.dialog, null, "Femi does not ask again");
  assert.deepEqual(result.at, THROUGH);
});

test("walkTo without stopOnQuestion is unchanged: it never stops with a door's question", async (t) => {
  const bot = await scenario(t, { at: OUTSIDE });
  const { result } = await bot.run(async (sdk) => sdk.client.actions.walkTo(INSIDE.x, INSIDE.y, 0, { timeoutTicks: 120 }), { maxTicks: 400 });
  assert.notEqual(result.reason, "dialogue", JSON.stringify(result).slice(0, 300));
});
