// Run after `yarn build`: node --test --test-concurrency=1 tests/volf-exchange-and-graveyard-ferry.test.cjs
//
// Issue #8587 (Part 2): Fremennik warrior Rellekka <-> The Graveyard boat ferry (NPCs 16773/16943 via
// Ferries/ferries.json) and Volf Olafson's Sunken treasure -> Marks of Grace exchange (NPC 16983 Talk-to
// and Exchange-all, plus Sunken treasure Inspect in VolfOlafson.plugin.js). Played by a real Player through
// client clicks in helpers/scenario.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const VOLF_ID = 16983;
const WARRIOR_RELLEKKA = 16773;
const WARRIOR_GRAVEYARD = 16943;
const SUNKEN_TREASURE = 35033;
const MARK_OF_GRACE = 11849;

const spawns = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-spawns.json"), "utf8"));

const at = (s) => {
  const l = s.player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};

const currentDialog = (s) => s.player.getDialogueManager().getCurrent();

async function waitFor(s, fn, max = 25) {
  for (let i = 0; i < max && !fn(); i++) await s.ticks(1);
  return fn();
}

// The quest is not implemented yet. Only the successful route tests supply its answer.
function completeGraveyard(t) {
  const emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, "emitCustomEvent", function (name, event) {
    if (name === "quest:is-complete" && event.key === "the_graveyard") event.complete = true;
    else return emit.call(this, name, event);
  });
}

test("without The Graveyard neither ferry nor Volf's exchange is available", async t => {
  const s = await scenario(t, { at: [2669, 3661, 0], inventory: [[SUNKEN_TREASURE, 3]] });
  const voyages = require("../plugins/world/ferries/Voyages.Ferries");
  for (const route of ["graveyard-out", "graveyard-back"]) assert.equal(voyages.travel(s.player, route), false);
  s.sdk.client.read.getNearbyNpcs();
  const volf = spawnFromTable(t, VOLF_ID);
  await s.ticks(1);
  s.sdk.client.write.interactNpc(volf.getIndex(), "Exchange-all");
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "StatementDialogue"));
  assert.match(currentDialog(s).getText(), /complete The Graveyard/);
  assert.equal(s.player.getInventory().getAmount(SUNKEN_TREASURE), 3);
  assert.equal(s.player.getInventory().getAmount(MARK_OF_GRACE), 0);
});

function spawnFromTable(t, id) {
  const row = spawns.find((entry) => entry.id === id);
  assert.ok(row, `npc-spawns.json contains NPC ${id}`);
  const npc = PluginManager.spawnNpc({ id: row.id, x: row.x, y: row.y, z: row.level ?? 0, wanderRadius: 0 });
  t.after(() => PluginManager.removeNpc(npc));
  return npc;
}

for (const [dock, npcId, tile] of [
  ["Rellekka", WARRIOR_RELLEKKA, [2632, 3703, 0]],
  ["The Graveyard", WARRIOR_GRAVEYARD, [2757, 3970, 0]],
]) {
  test(`locked warrior at ${dock} explains the requirement instead of offering travel`, async t => {
    const s = await scenario(t, { at: tile });
    s.sdk.client.read.getNearbyNpcs();
    const warrior = spawnFromTable(t, npcId);
    const message = t.mock.method(s.player, "sendMessage");
    await s.ticks(1);

    s.sdk.client.write.talkToNpc(warrior.getIndex());
    assert.ok(await waitFor(s, () => message.mock.callCount() || currentDialog(s)));
    if (currentDialog(s)?.constructor?.name === "NpcDialogue") {
      s.sdk.client.write.continueDialog();
      await waitFor(s, () => s.sdk.client.read.getDialog()?.kind === "options");
    }

    assert.notEqual(s.sdk.client.read.getDialog()?.kind, "options", "the locked trip must never be offered");
    assert.ok(message.mock.calls.some(call => /complete The Graveyard/.test(call.arguments[0])));
    assert.deepEqual(at(s), tile);
  });
}

test("Fremennik warrior ferries the player between Rellekka and The Graveyard via Talk-to", async (t) => {
  completeGraveyard(t);
  const s = await scenario(t, { at: [2632, 3703, 0] });
  s.sdk.client.read.getNearbyNpcs();
  const warriorRellekka = spawnFromTable(t, WARRIOR_RELLEKKA);
  const warriorGraveyard = spawnFromTable(t, WARRIOR_GRAVEYARD);
  await s.ticks(1);

  // Talk-to at Rellekka -> No keeps player in Rellekka.
  s.sdk.client.write.talkToNpc(warriorRellekka.getIndex());
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "NpcDialogue"), "warrior greets at Rellekka");
  s.sdk.client.write.continueDialog();
  assert.ok(await waitFor(s, () => s.sdk.client.read.getDialog()?.kind === "options"), "Travel to Weissmere? menu");
  s.sdk.client.actions.clickDialogByText(/^No\.$/);
  await s.ticks(2);
  s.sdk.client.write.continueDialog();
  await s.ticks(2);
  assert.deepEqual(at(s), [2632, 3703, 0], "declining stays in Rellekka");

  // Talk-to at Rellekka -> Yes transports to The Graveyard.
  s.sdk.client.write.talkToNpc(warriorRellekka.getIndex());
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "NpcDialogue"));
  s.sdk.client.write.continueDialog();
  assert.ok(await waitFor(s, () => s.sdk.client.read.getDialog()?.kind === "options"));
  s.sdk.client.actions.clickDialogByText(/^Yes\.$/);
  assert.ok(await waitFor(s, () => at(s)[0] === 2757 && at(s)[1] === 3970, 20), "arrived at The Graveyard");
  await s.ticks(6); // let fade finish

  // Talk-to at The Graveyard -> Yes returns to Rellekka.
  s.sdk.client.write.talkToNpc(warriorGraveyard.getIndex());
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "NpcDialogue"), "warrior greets at The Graveyard");
  s.sdk.client.write.continueDialog();
  assert.ok(await waitFor(s, () => s.sdk.client.read.getDialog()?.kind === "options"));
  s.sdk.client.actions.clickDialogByText(/^Yes\.$/);
  assert.ok(await waitFor(s, () => at(s)[0] === 2632 && at(s)[1] === 3703, 20), "returned to Rellekka");
});

test("Volf Olafson Talk-to exchanges Sunken treasure 1:1 for Marks of Grace and handles carrying none", async (t) => {
  completeGraveyard(t);
  // Without sunken treasure: skips exchange option.
  const empty = await scenario(t, { at: [2669, 3661, 0] });
  empty.sdk.client.read.getNearbyNpcs();
  const volfEmpty = spawnFromTable(t, VOLF_ID);
  await empty.ticks(1);
  empty.sdk.client.write.talkToNpc(volfEmpty.getIndex());
  assert.ok(await waitFor(empty, () => currentDialog(empty)?.constructor?.name === "PlayerDialogue"));
  empty.sdk.client.write.continueDialog();
  assert.ok(await waitFor(empty, () => currentDialog(empty)?.constructor?.name === "NpcDialogue"));
  empty.sdk.client.write.continueDialog();
  assert.ok(await waitFor(empty, () => currentDialog(empty)?.getText?.() === "Nothing. Just saying hello."));

  // With sunken treasure: full transcript -> Mark of Grace item box -> Sure -> 1:1 exchange + double-item box.
  const s = await scenario(t, { at: [2669, 3661, 0], inventory: [[SUNKEN_TREASURE, 7]] });
  s.sdk.client.read.getNearbyNpcs();
  const volf = spawnFromTable(t, VOLF_ID);
  await s.ticks(1);
  s.sdk.client.write.talkToNpc(volf.getIndex());
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "PlayerDialogue"));
  s.sdk.client.write.continueDialog(); // Hey, Volf.
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "NpcDialogue"));
  s.sdk.client.write.continueDialog(); // Hello, ...
  assert.ok(await waitFor(s, () => s.sdk.client.read.getDialog()?.kind === "options"));
  s.sdk.client.actions.clickDialogByText(/^I found some treasure at the Graveyard/);
  // Advance through player/NPC lines to the Mark of Grace item box (F95MOA).
  let sawMarkBox = false;
  for (let i = 0; i < 8; i++) {
    await s.ticks(1);
    const cur = currentDialog(s);
    if (cur?.constructor?.name === "ItemStatementDialogue") {
      sawMarkBox = true;
      s.sdk.client.write.continueDialog();
      break;
    }
    if (cur) s.sdk.client.write.continueDialog();
  }
  assert.equal(sawMarkBox, true, "shows Mark of Grace item box during dialogue");
  // Advance to "Sure." / "No thanks."
  assert.ok(await waitFor(s, () => s.sdk.client.read.getDialog()?.kind === "options" || (currentDialog(s) && (s.sdk.client.write.continueDialog(), false))));
  s.sdk.client.actions.clickDialogByText(/^Sure\.$/);
  await s.ticks(1);
  s.sdk.client.write.continueDialog(); // Sure. Let's see...
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "DoubleItemStatementDialogue"), "double-item exchange box shown");
  assert.equal(currentDialog(s).getText(), "You exchange 7 sunken treasure for 7 marks of grace.");
  assert.equal(s.player.getInventory().getAmount(SUNKEN_TREASURE), 0);
  assert.equal(s.player.getInventory().getAmount(MARK_OF_GRACE), 7);
});

test("Volf Olafson Exchange-all works even with a full 28-slot inventory and refuses when carrying none", async (t) => {
  completeGraveyard(t);
  // Full 28-slot inventory: 27 filler items + 1 stack of Sunken treasure, 0 Marks of Grace.
  const filler = Array.from({ length: 27 }, () => ["Bronze dagger", 1]);
  const s = await scenario(t, { at: [2669, 3661, 0], inventory: [...filler, [SUNKEN_TREASURE, 1]] });
  s.sdk.client.read.getNearbyNpcs();
  const volf = spawnFromTable(t, VOLF_ID);
  await s.ticks(1);
  assert.equal(s.player.getInventory().getFreeSlots(), 0);
  s.sdk.client.write.interactNpc(volf.getIndex(), "Exchange-all");
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "DoubleItemStatementDialogue"));
  assert.equal(currentDialog(s).getText(), "You exchange 1 sunken treasure for 1 mark of grace.");
  assert.equal(s.player.getInventory().getAmount(SUNKEN_TREASURE), 0);
  assert.equal(s.player.getInventory().getAmount(MARK_OF_GRACE), 1);

  // Second Exchange-all with 0 sunken treasure shows refusal box.
  s.sdk.client.write.continueDialog();
  await s.ticks(1);
  s.sdk.client.write.interactNpc(volf.getIndex(), "Exchange-all");
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "StatementDialogue"));
  assert.equal(currentDialog(s).getText(), "You don't have any sunken treasure to exchange.");
});

test("Volf Olafson caps exchange at actual Mark of Grace inventory capacity and preserves treasure when full", async (t) => {
  completeGraveyard(t);
  const MAX_STACK = 2147483647;
  // Near-cap Mark of Grace stack: only 2 fit, so only 2 sunken treasure are debited (leaving 3).
  const s = await scenario(t, { at: [2669, 3661, 0], inventory: [[SUNKEN_TREASURE, 5], [MARK_OF_GRACE, MAX_STACK - 2]] });
  s.sdk.client.read.getNearbyNpcs();
  const volf = spawnFromTable(t, VOLF_ID);
  await s.ticks(1);
  s.sdk.client.write.interactNpc(volf.getIndex(), "Exchange-all");
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "DoubleItemStatementDialogue"));
  assert.equal(currentDialog(s).getText(), "You exchange 2 sunken treasure for 2 marks of grace.");
  assert.equal(s.player.getInventory().getAmount(SUNKEN_TREASURE), 3);
  assert.equal(s.player.getInventory().getAmount(MARK_OF_GRACE), MAX_STACK);

  // At cap (0 room): refuses and preserves remaining 3 sunken treasure.
  s.sdk.client.write.continueDialog();
  await s.ticks(1);
  s.sdk.client.write.interactNpc(volf.getIndex(), "Exchange-all");
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "StatementDialogue"));
  assert.equal(currentDialog(s).getText(), "You don't have enough inventory space for any more marks of grace.");
  assert.equal(s.player.getInventory().getAmount(SUNKEN_TREASURE), 3);
  assert.equal(s.player.getInventory().getAmount(MARK_OF_GRACE), MAX_STACK);
});

test("Sunken treasure Inspect shows the Wiki item statement box", async (t) => {
  const s = await scenario(t, { at: [2669, 3661, 0], inventory: [[SUNKEN_TREASURE, 3]] });
  s.sdk.client.write.useItem(0, "Inspect");
  assert.ok(await waitFor(s, () => currentDialog(s)?.constructor?.name === "ItemStatementDialogue"));
  assert.equal(
    currentDialog(s).getText(),
    "Treasure recovered from an underwater cavern at the Graveyard north-east of Rellekka. Perhaps Volf would be interested in it?"
  );
});
